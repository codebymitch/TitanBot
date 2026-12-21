import { randomInt } from 'node:crypto';
import type { Wallet, TxType } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { UserError } from '../utils/errors.js';
import { getSettings, type EconomySettings } from '../config/settings.js';

export const MAX_BALANCE = 1_000_000_000_000_000n; // 1e15, far below Postgres bigint max
export const MAX_AMOUNT = 1_000_000_000n;           // largest single amount a user may specify

export function checkedAdd(balance: bigint, delta: bigint): bigint {
  const next = balance + delta;
  if (next < 0n) throw new UserError('Insufficient Shards.');
  if (next > MAX_BALANCE) throw new UserError('That would exceed the maximum balance.');
  return next;
}

export function parseAmount(raw: number | bigint): bigint {
  const v = BigInt(raw);
  if (v <= 0n) throw new UserError('Amount must be positive.');
  if (v > MAX_AMOUNT) throw new UserError('Amount is too large.');
  return v;
}

export function cooldownLeft(last: Date | null, minutes: number, now = new Date()): number {
  if (!last) return 0;
  return Math.max(0, last.getTime() + minutes * 60_000 - now.getTime());
}

export function humanDuration(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return [h && `${h}h`, m && `${m}m`, (sec || (!h && !m)) && `${sec}s`].filter(Boolean).join(' ');
}

/** Create the wallet if missing (recording the START grant once), then lock the row for this transaction. */
export async function lockWallet(tx: Tx, guildId: string, userId: string, startingBalance: number): Promise<Wallet> {
  const created = await tx.wallet.createMany({
    data: [{ guildId, userId, balance: BigInt(startingBalance) }], skipDuplicates: true,
  });
  if (created.count === 1 && startingBalance > 0) {
    await tx.economyTransaction.create({
      data: { guildId, userId, type: 'START', amount: BigInt(startingBalance), balance: BigInt(startingBalance), note: 'Starting balance' },
    });
  }
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Wallet" WHERE "guildId" = ${guildId} AND "userId" = ${userId} FOR UPDATE`;
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: rows[0]!.id } });
  return wallet;
}

/** Apply a signed delta to a locked wallet and record the ledger entry. Returns the new balance. */
export async function applyDelta(
  tx: Tx, wallet: Wallet, delta: bigint, type: TxType,
  extra: { counterpartyId?: string; note?: string } = {},
): Promise<bigint> {
  const next = checkedAdd(wallet.balance, delta);
  await tx.wallet.update({ where: { id: wallet.id }, data: { balance: next } });
  await tx.economyTransaction.create({
    data: { guildId: wallet.guildId, userId: wallet.userId, type, amount: delta, balance: next, ...extra },
  });
  wallet.balance = next;
  return next;
}

export async function getWallet(guildId: string, userId: string): Promise<Wallet> {
  const s = (await getSettings(guildId)).economy;
  return prisma.$transaction((tx) => lockWallet(tx, guildId, userId, s.startingBalance));
}

export async function claimDaily(guildId: string, userId: string) {
  const s = (await getSettings(guildId)).economy;
  return prisma.$transaction(async (tx) => {
    const w = await lockWallet(tx, guildId, userId, s.startingBalance);
    const left = cooldownLeft(w.lastDailyAt, s.dailyCooldownMin);
    if (left > 0) throw new UserError(`Daily reward available in ${humanDuration(left)}.`);
    await tx.wallet.update({ where: { id: w.id }, data: { lastDailyAt: new Date() } });
    const balance = await applyDelta(tx, w, BigInt(s.dailyReward), 'DAILY', { note: 'Daily reward' });
    return { amount: BigInt(s.dailyReward), balance };
  });
}

export function rollWork(s: EconomySettings, rng: (min: number, max: number) => number = (a, b) => randomInt(a, b + 1)): number {
  const lo = Math.min(s.workMin, s.workMax), hi = Math.max(s.workMin, s.workMax);
  return rng(lo, hi);
}

export async function claimWork(guildId: string, userId: string) {
  const s = (await getSettings(guildId)).economy;
  return prisma.$transaction(async (tx) => {
    const w = await lockWallet(tx, guildId, userId, s.startingBalance);
    const left = cooldownLeft(w.lastWorkAt, s.workCooldownMin);
    if (left > 0) throw new UserError(`You can work again in ${humanDuration(left)}.`);
    const amount = BigInt(rollWork(s));
    await tx.wallet.update({ where: { id: w.id }, data: { lastWorkAt: new Date() } });
    const balance = await applyDelta(tx, w, amount, 'WORK', { note: 'Work' });
    return { amount, balance };
  });
}

export async function transfer(guildId: string, fromId: string, toId: string, rawAmount: number | bigint) {
  if (fromId === toId) throw new UserError('You cannot pay yourself.');
  const amount = parseAmount(rawAmount);
  const s = (await getSettings(guildId)).economy;
  return prisma.$transaction(async (tx) => {
    // Lock in a stable order so concurrent opposite transfers cannot deadlock.
    const [first, second] = fromId < toId ? [fromId, toId] : [toId, fromId];
    const a = await lockWallet(tx, guildId, first, s.startingBalance);
    const b = await lockWallet(tx, guildId, second, s.startingBalance);
    const from = first === fromId ? a : b, to = first === fromId ? b : a;
    await applyDelta(tx, from, -amount, 'TRANSFER_OUT', { counterpartyId: toId });
    await applyDelta(tx, to, amount, 'TRANSFER_IN', { counterpartyId: fromId });
    return { amount, fromBalance: from.balance, toBalance: to.balance };
  });
}

export async function adminAdjust(guildId: string, userId: string, mode: 'grant' | 'remove' | 'set', rawAmount: number, adminId: string) {
  const s = (await getSettings(guildId)).economy;
  const amount = mode === 'set' ? BigInt(rawAmount) : parseAmount(rawAmount);
  if (amount < 0n || amount > MAX_AMOUNT) throw new UserError('Invalid amount.');
  return prisma.$transaction(async (tx) => {
    const w = await lockWallet(tx, guildId, userId, s.startingBalance);
    const delta = mode === 'grant' ? amount : mode === 'remove' ? -(amount > w.balance ? w.balance : amount) : amount - w.balance;
    const type: TxType = mode === 'grant' ? 'ADMIN_GRANT' : mode === 'remove' ? 'ADMIN_REMOVE' : 'ADMIN_SET';
    return applyDelta(tx, w, delta, type, { counterpartyId: adminId, note: `by ${adminId}` });
  });
}

export const leaderboard = (guildId: string, take = 10) =>
  prisma.wallet.findMany({ where: { guildId }, orderBy: { balance: 'desc' }, take });

export const history = (guildId: string, userId: string, take = 10) =>
  prisma.economyTransaction.findMany({ where: { guildId, userId }, orderBy: { createdAt: 'desc' }, take });
