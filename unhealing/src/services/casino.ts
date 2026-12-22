import type { Wallet } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { UserError } from '../utils/errors.js';
import { getSettings, updateSection } from '../config/settings.js';
import { applyDelta, lockWallet, cooldownLeft, humanDuration } from './economy.js';
import { bjDeal, bjSettle, dealerPlay, handValue, isBlackjack, coinflip, slots, roulette, type BjState, type RouletteBet, type Side, type Rng, secureRng } from '../casino/logic.js';

export const BJ_TIMEOUT_MS = 3 * 60_000;
const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);

/** Validate limits against a locked wallet and register the wager. Throws UserError on any violation. */
async function reserveWager(tx: Tx, w: Wallet, guildId: string, wager: bigint) {
  const c = (await getSettings(guildId)).casino;
  if (!c.enabled) throw new UserError('The casino is disabled on this server.');
  if (w.breakUntil && w.breakUntil > new Date()) throw new UserError(`You are on a gambling break for another ${humanDuration(w.breakUntil.getTime() - Date.now())}.`);
  if (wager < BigInt(c.minBet) || wager > BigInt(c.maxBet)) throw new UserError(`Bets must be between ${c.minBet} and ${c.maxBet} Shards.`);
  const left = cooldownLeft(w.lastBetAt, c.cooldownSec / 60);
  if (left > 0) throw new UserError(`Slow down: wait ${humanDuration(left)} before your next bet.`);
  if (wager > w.balance) throw new UserError('Insufficient Shards.');
  const today = dayKey();
  const used = w.wagerDay === today ? w.wageredToday : 0n;
  if (used + wager > BigInt(c.dailyWagerLimit)) throw new UserError(`Daily wagering limit of ${c.dailyWagerLimit} Shards reached.`);
  await tx.wallet.update({ where: { id: w.id }, data: { lastBetAt: new Date(), wageredToday: used + wager, wagerDay: today } });
}

async function playInstant(guildId: string, userId: string, game: string, wager: bigint, resolve: () => { payout: bigint; outcome: string }) {
  const s = await getSettings(guildId);
  return prisma.$transaction(async (tx) => {
    const w = await lockWallet(tx, guildId, userId, s.economy.startingBalance);
    await reserveWager(tx, w, guildId, wager);
    const { payout, outcome } = resolve();
    const net = payout - wager;
    const balance = await applyDelta(tx, w, net, net > 0n ? 'CASINO_WIN' : 'CASINO_LOSS', { note: `${game}: ${outcome}` });
    const rec = await tx.casinoGame.create({ data: { guildId, userId, game, wager, payout, status: 'SETTLED', outcome, settledAt: new Date() } });
    return { gameId: rec.id, payout, net, balance, outcome };
  });
}

export function playCoinflip(g: string, u: string, wager: bigint, choice: Side, rng: Rng = secureRng) {
  let result: Side = 'heads';
  return playInstant(g, u, 'coinflip', wager, () => {
    const r = coinflip(choice, wager, rng); result = r.result;
    return { payout: r.payout, outcome: `${choice} -> ${r.result}` };
  }).then((r) => ({ ...r, result }));
}
export function playSlots(g: string, u: string, wager: bigint, rng: Rng = secureRng) {
  let symbols: string[] = [];
  return playInstant(g, u, 'slots', wager, () => {
    const r = slots(wager, rng); symbols = r.symbols;
    return { payout: r.payout, outcome: r.symbols.join(' ') };
  }).then((r) => ({ ...r, symbols }));
}
export function playRoulette(g: string, u: string, wager: bigint, bet: RouletteBet, rng: Rng = secureRng) {
  let number = 0, color = 'green';
  return playInstant(g, u, 'roulette', wager, () => {
    const r = roulette(bet, wager, rng); number = r.number; color = r.color;
    return { payout: r.payout, outcome: `${bet.kind === 'number' ? bet.number : bet.kind} -> ${r.number} ${r.color}` };
  }).then((r) => ({ ...r, number, color }));
}

// ---------------- Blackjack (persisted) ----------------

export interface BjView { id: string; state: BjState; wager: bigint; status: 'ACTIVE' | 'SETTLED'; result?: string; payout?: bigint; balance?: bigint }

async function settleBlackjack(tx: Tx, gameId: string, guildId: string, userId: string, state: BjState, wager: bigint, w: Wallet) {
  const { result, payout } = bjSettle(state, wager);
  // Atomic guard: only the transaction that flips ACTIVE -> SETTLED may pay out.
  const flipped = await tx.casinoGame.updateMany({
    where: { id: gameId, status: 'ACTIVE' },
    data: { status: 'SETTLED', payout, outcome: result, state: state as any, settledAt: new Date() },
  });
  if (flipped.count !== 1) throw new UserError('This game is already finished.');
  if (payout > 0n) await applyDelta(tx, w, payout, 'CASINO_WIN', { note: `blackjack ${result}` });
  await tx.scheduledTask.deleteMany({ where: { kind: 'BJ_TIMEOUT', refId: gameId } });
  return { result, payout };
}

export async function startBlackjack(guildId: string, userId: string, wager: bigint, rng: Rng = secureRng): Promise<BjView> {
  const s = await getSettings(guildId);
  return prisma.$transaction(async (tx) => {
    const w = await lockWallet(tx, guildId, userId, s.economy.startingBalance);
    const open = await tx.casinoGame.findFirst({ where: { guildId, userId, game: 'blackjack', status: 'ACTIVE' } });
    if (open) throw new UserError('You already have a blackjack game in progress.');
    await reserveWager(tx, w, guildId, wager);
    await applyDelta(tx, w, -wager, 'CASINO_LOSS', { note: 'blackjack stake' });
    const state = bjDeal(rng);
    const game = await tx.casinoGame.create({ data: { guildId, userId, game: 'blackjack', wager, status: 'ACTIVE', state: state as any } });
    if (isBlackjack(state.player) || isBlackjack(state.dealer)) {
      const r = await settleBlackjack(tx, game.id, guildId, userId, state, wager, w);
      return { id: game.id, state, wager, status: 'SETTLED', result: r.result, payout: r.payout, balance: w.balance };
    }
    await tx.scheduledTask.create({ data: { kind: 'BJ_TIMEOUT', refId: game.id, runAt: new Date(Date.now() + BJ_TIMEOUT_MS) } });
    return { id: game.id, state, wager, status: 'ACTIVE', balance: w.balance };
  });
}

/** `userId` null means the system (timeout) acts, which always stands. */
export async function blackjackAct(gameId: string, userId: string | null, action: 'hit' | 'stand'): Promise<BjView> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "CasinoGame" WHERE id = ${gameId} FOR UPDATE`;
    if (!rows[0]) throw new UserError('Game not found.');
    const game = await tx.casinoGame.findUniqueOrThrow({ where: { id: gameId } });
    if (userId && game.userId !== userId) throw new UserError('This is not your game.');
    if (game.status !== 'ACTIVE') throw new UserError('This game is already finished.');
    const state = game.state as unknown as BjState;
    const s = await getSettings(game.guildId);
    const w = await lockWallet(tx, game.guildId, game.userId, s.economy.startingBalance);
    if (action === 'hit' && userId) {
      state.player.push(state.deck.pop()!);
      const t = handValue(state.player).total;
      if (t < 21) {
        await tx.casinoGame.update({ where: { id: gameId }, data: { state: state as any } });
        return { id: gameId, state, wager: game.wager, status: 'ACTIVE' as const };
      }
      if (t === 21) dealerPlay(state);
    } else {
      dealerPlay(state);
    }
    // bust: dealer need not draw; settlement handles it
    const r = await settleBlackjack(tx, gameId, game.guildId, game.userId, state, game.wager, w);
    return { id: gameId, state, wager: game.wager, status: 'SETTLED' as const, result: r.result, payout: r.payout, balance: w.balance };
  });
}

export const getBlackjack = (id: string) => prisma.casinoGame.findUnique({ where: { id } });

export async function takeBreak(guildId: string, userId: string, hours: number) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 30) throw new UserError('Break must be between 1 hour and 30 days.');
  const s = await getSettings(guildId);
  const until = new Date(Date.now() + hours * 3_600_000);
  await prisma.$transaction(async (tx) => {
    const w = await lockWallet(tx, guildId, userId, s.economy.startingBalance);
    // A break can be extended but never shortened.
    if (w.breakUntil && w.breakUntil > until) throw new UserError('You already have a longer break active.');
    await tx.wallet.update({ where: { id: w.id }, data: { breakUntil: until } });
  });
  return until;
}

export const casinoHistory = (guildId: string, userId: string, take = 10) =>
  prisma.casinoGame.findMany({ where: { guildId, userId }, orderBy: { createdAt: 'desc' }, take });

export { updateSection };
