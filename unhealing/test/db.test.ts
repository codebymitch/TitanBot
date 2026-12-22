import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/db.js';
import { updateSection } from '../src/config/settings.js';
import * as eco from '../src/services/economy.js';
import * as casino from '../src/services/casino.js';

const G = `test-${Date.now()}`;
let dbUp = false;

before(async () => {
  try { await prisma.$queryRaw`SELECT 1`; dbUp = true; } catch { console.warn('DB unavailable: integration tests skipped'); return; }
  await updateSection(G, 'casino', { cooldownSec: 0, maxBet: 100000, dailyWagerLimit: 1000000 });
});
after(async () => {
  if (dbUp) {
    await prisma.$transaction([
      prisma.economyTransaction.deleteMany({ where: { guildId: G } }), prisma.casinoGame.deleteMany({ where: { guildId: G } }),
      prisma.scheduledTask.deleteMany({ where: { kind: 'BJ_TIMEOUT' } }), prisma.wallet.deleteMany({ where: { guildId: G } }), prisma.guildConfig.deleteMany({ where: { guildId: G } }),
    ]);
  }
  await prisma.$disconnect();
});

const ledgerSum = async (u: string) => (await prisma.economyTransaction.findMany({ where: { guildId: G, userId: u } })).reduce((a, t) => a + t.amount, 0n);
const t = (name: string, fn: () => Promise<void>) => test(name, async (c) => { if (!dbUp) return c.skip('no database'); await fn(); });

t('new wallet starts at 500 and ledger matches', async () => {
  const w = await eco.getWallet(G, 'u1');
  assert.equal(w.balance, 500n);
  assert.equal(await ledgerSum('u1'), 500n);
});

t('daily reward: 10 concurrent claims pay exactly once', async () => {
  const res = await Promise.allSettled(Array.from({ length: 10 }, () => eco.claimDaily(G, 'u2')));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await eco.getWallet(G, 'u2')).balance, 750n);
});

t('work cooldown enforced, reward in range', async () => {
  const r = await eco.claimWork(G, 'u3');
  assert.ok(r.amount >= 50n && r.amount <= 150n);
  await assert.rejects(eco.claimWork(G, 'u3'), /again in/);
});

t('concurrent transfers cannot overspend or go negative', async () => {
  await eco.getWallet(G, 'rich'); await eco.getWallet(G, 'poor');
  const res = await Promise.allSettled(Array.from({ length: 20 }, () => eco.transfer(G, 'rich', 'poor', 100)));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 5);
  assert.equal((await eco.getWallet(G, 'rich')).balance, 0n);
  assert.equal((await eco.getWallet(G, 'poor')).balance, 1000n);
});

t('opposite concurrent transfers do not deadlock and conserve currency', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, n) => (n % 2 ? eco.transfer(G, 'x1', 'x2', 10) : eco.transfer(G, 'x2', 'x1', 10))));
  const a = await eco.getWallet(G, 'x1'), b = await eco.getWallet(G, 'x2');
  assert.equal(a.balance + b.balance, 1000n);
});

t('transfer to self and invalid amounts rejected', async () => {
  await assert.rejects(eco.transfer(G, 'u1', 'u1', 5), /yourself/);
  await assert.rejects(eco.transfer(G, 'u1', 'u9', 0), /positive/);
  await assert.rejects(eco.transfer(G, 'u1', 'u9', 10_000), /Insufficient/);
});

t('casino: coinflip conserves currency (ledger sum == balance) over many bets', async () => {
  await eco.getWallet(G, 'gam');
  let played = 0;
  for (let n = 0; n < 30; n++) {
    try { await casino.playCoinflip(G, 'gam', 10n, 'heads'); played++; } catch (e) { assert.match(String(e), /Insufficient/); break; }
  }
  const w = await eco.getWallet(G, 'gam');
  assert.equal(await ledgerSum('gam'), w.balance);
  assert.ok(w.balance >= 0n && played > 0);
});

t('casino: wager above balance rejected, limits enforced, break blocks', async () => {
  await assert.rejects(casino.playSlots(G, 'lim', 100000n), /Insufficient/);
  await assert.rejects(casino.playSlots(G, 'lim', 1n), /Bets must be/);
  await casino.takeBreak(G, 'lim', 1);
  await assert.rejects(casino.playSlots(G, 'lim', 10n), /break/);
});

t('casino: concurrent bets cannot spend the same Shards twice', async () => {
  await eco.getWallet(G, 'conc');
  const res = await Promise.allSettled(Array.from({ length: 20 }, () => casino.playRoulette(G, 'conc', 100n, { kind: 'number', number: 0 }, () => 5)));
  const ok = res.filter((r) => r.status === 'fulfilled').length;
  assert.equal(ok, 5); // 500 / 100, all lose with rng fixed at 5
  assert.equal((await eco.getWallet(G, 'conc')).balance, 0n);
});

t('blackjack: stake debited once, concurrent stand settles exactly once', async () => {
  await eco.getWallet(G, 'bj');
  const v = await casino.startBlackjack(G, 'bj', 100n);
  if (v.status === 'SETTLED') { // natural: payout already applied once
    const w = await eco.getWallet(G, 'bj');
    assert.equal(w.balance, 500n - 100n + v.payout!);
    return;
  }
  assert.equal((await eco.getWallet(G, 'bj')).balance, 400n);
  await assert.rejects(casino.startBlackjack(G, 'bj', 50n), /already have/);
  await assert.rejects(casino.blackjackAct(v.id, 'someone-else', 'stand'), /not your game/);
  const res = await Promise.allSettled(Array.from({ length: 8 }, () => casino.blackjackAct(v.id, 'bj', 'stand')));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1);
  const g = await prisma.casinoGame.findUniqueOrThrow({ where: { id: v.id } });
  assert.equal(g.status, 'SETTLED');
  const w = await eco.getWallet(G, 'bj');
  assert.equal(w.balance, 400n + g.payout);
  assert.equal(await ledgerSum('bj'), w.balance);
  await assert.rejects(casino.blackjackAct(v.id, null, 'stand'), /already finished/); // timeout after settle cannot pay again
});

t('admin adjust never produces negative balance', async () => {
  await eco.getWallet(G, 'adm');
  assert.equal(await eco.adminAdjust(G, 'adm', 'remove', 100000, 'a'), 0n);
  assert.equal(await eco.adminAdjust(G, 'adm', 'set', 42, 'a'), 42n);
  assert.equal(await ledgerSum('adm'), 42n);
});

t('dedupe: an event key is claimed exactly once, even concurrently', async () => {
  const { claimEvent } = await import('../src/services/dedupe.js');
  const key = `test-${Date.now()}`;
  const res = await Promise.all(Array.from({ length: 10 }, () => claimEvent(key)));
  assert.equal(res.filter(Boolean).length, 1);
  await prisma.processedEvent.deleteMany({ where: { key } });
});

t('text command and slash share business logic: balance via prefix path reads the same wallet', async () => {
  const { PrefixContext, resolveOptions } = await import('../src/commands/prefix/adapter.js');
  const { runCommand } = await import('../src/commands/run.js');
  const { parseCommand } = await import('../src/commands/prefix/parser.js');
  const { buildCommand } = await import('../src/commands/index.js');
  const groups = buildCommand().toJSON().options as any[];
  const sent: any[] = [];
  const user: any = { id: 'prefix-user', bot: false, send: async (p: any) => { sent.push(p); return { id: 'dm' }; } };
  const msg: any = {
    id: 'm', guildId: G, author: user, guild: { id: G, roles: { cache: new Map() }, channels: { cache: new Map() } },
    member: { id: user.id, permissions: { has: () => false } }, channel: { permissionsFor: () => ({ has: () => false }), sendTyping: async () => undefined },
    client: { users: { fetch: async () => user } }, reply: async (p: any) => { sent.push(p); return { id: 'r', edit: async (q: any) => q }; },
  };
  const parsed = parseCommand('economy balance', groups);
  const sub = groups.find((g) => g.name === 'economy').options.find((s: any) => s.name === 'balance');
  await runCommand(new PrefixContext(msg, await resolveOptions(msg, sub, parsed)).asCtx(), 'economy', 'balance');
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent[0].embeds[0].toJSON()), /500/);
  assert.equal((await eco.getWallet(G, 'prefix-user')).balance, 500n);
  await prisma.economyTransaction.deleteMany({ where: { guildId: G, userId: 'prefix-user' } });
});
