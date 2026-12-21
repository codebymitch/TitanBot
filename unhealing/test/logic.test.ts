import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coinflip, slotMultiplier, rouletteMultiplier, roulette, handValue, bjSettle, shuffledDeck, bjDeal, dealerPlay, isBlackjack, type BjState } from '../src/casino/logic.js';
import { hierarchyError } from '../src/services/moderation.js';
import { WindowCounter, suspiciousLink, gainedDangerous, DANGEROUS_PERMS } from '../src/services/security.js';
import { pickWinners, parseDuration } from '../src/services/giveaway.js';
import { checkedAdd, parseAmount, MAX_BALANCE } from '../src/services/economy.js';
import { renderTemplate } from '../src/services/community.js';
import { levelFromXp, xpForLevel } from '../src/services/leveling.js';
import { loadEnv } from '../src/config/env.js';
import { coerce } from '../src/commands/admin.js';
import { PermissionFlagsBits as P } from 'discord.js';

const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

test('slots: exact RTP is 96% and odds match published values', () => {
  let total = 0n, triple = 0, pair = 0, none = 0;
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) for (let c = 0; c < 5; c++) {
    const m = slotMultiplier([a, b, c]); total += m;
    if (m === 12n) triple++; else if (m === 1n) pair++; else none++;
  }
  assert.deepEqual([triple, pair, none], [5, 60, 60]);
  assert.equal(total, 120n); // 120 / 125 = 96%
});

test('roulette: single-zero RTP 97.30% for every bet type', () => {
  const bets = [{ kind: 'red' }, { kind: 'black' }, { kind: 'odd' }, { kind: 'even' }, { kind: 'number', number: 17 }, { kind: 'number', number: 0 }] as const;
  for (const b of bets) {
    const returned = sum(Array.from({ length: 37 }, (_, n) => rouletteMultiplier(b, n)));
    assert.equal(returned, b.kind === 'number' ? 36n : 36n, b.kind); // 2x on 18 pockets or 36x on 1 pocket = 36
  }
  assert.equal(rouletteMultiplier({ kind: 'red' }, 0), 0n);
  assert.equal(rouletteMultiplier({ kind: 'even' }, 0), 0n);
  assert.throws(() => roulette({ kind: 'number', number: 37 }, 10n));
});

test('coinflip pays exactly 2x on win and 0 on loss', () => {
  assert.equal(coinflip('heads', 50n, () => 0).payout, 100n);
  assert.equal(coinflip('heads', 50n, () => 1).payout, 0n);
});

test('blackjack hand values and aces', () => {
  assert.equal(handValue([0, 12]).total, 21);            // A K
  assert.equal(handValue([0, 0, 8]).total, 21);          // A A 9
  assert.equal(handValue([0, 12, 12]).total, 21);        // A K K = 21 (ace as 1)
  assert.equal(handValue([12, 11, 5]).total, 26);
  assert.ok(isBlackjack([0, 12]));
  assert.ok(!isBlackjack([5, 4, 9]));
});

test('blackjack settlement and payouts', () => {
  const st = (player: number[], dealer: number[]): BjState => ({ deck: [], player, dealer });
  assert.deepEqual(bjSettle(st([0, 12], [5, 6]), 100n), { result: 'blackjack', payout: 250n });
  assert.equal(bjSettle(st([0, 12], [0, 11]), 100n).result, 'push');
  assert.equal(bjSettle(st([12, 11, 5], [5, 6]), 100n).result, 'bust');
  assert.equal(bjSettle(st([9, 8], [9, 5]), 100n).payout, 200n);   // 20 v 16... dealer 10+6
  assert.equal(bjSettle(st([9, 7], [9, 7]), 100n).payout, 100n);   // push
  assert.equal(bjSettle(st([9, 5], [9, 7, 0]), 100n).result, 'lose'); // 16 v 19
  assert.equal(bjSettle(st([9, 7], [9, 5, 12]), 100n).result, 'win'); // dealer 26 busts
  assert.equal(bjSettle(st([0, 12], [0, 11]), 101n).payout, 101n);
  assert.equal(bjSettle(st([0, 12], [5, 6]), 101n).payout, 252n);  // 3:2 rounded down
});

test('dealer stands on 17 including soft 17', () => {
  const s: BjState = { deck: [9, 9, 9], player: [], dealer: [0, 5] }; // soft 17
  dealerPlay(s);
  assert.equal(s.dealer.length, 2);
  const h: BjState = { deck: [4, 4], player: [], dealer: [9, 4] }; // 16 -> draws a 5 -> 21
  dealerPlay(h);
  assert.equal(handValue(h.dealer).total >= 17, true);
});

test('deck is a valid permutation and deal is consistent', () => {
  const d = shuffledDeck();
  assert.equal(new Set(d).size, 52);
  const s = bjDeal();
  assert.equal(new Set([...s.deck, ...s.player, ...s.dealer]).size, 52);
});

test('moderation hierarchy rules', () => {
  const base = { actorId: 'a', targetId: 't', ownerId: 'o', botId: 'b', actorPos: 10, targetPos: 5, botPos: 20 };
  assert.equal(hierarchyError(base), null);
  assert.ok(hierarchyError({ ...base, targetPos: 10 }));          // equal to actor
  assert.ok(hierarchyError({ ...base, targetPos: 25, actorPos: 30 })); // above bot
  assert.ok(hierarchyError({ ...base, targetId: 'o' }));          // owner
  assert.ok(hierarchyError({ ...base, targetId: 'a' }));          // self
  assert.equal(hierarchyError({ ...base, actorId: 'o', actorPos: 0, targetPos: 5 }), null); // owner outranks
});

test('window counter slides', () => {
  const w = new WindowCounter();
  assert.equal(w.hit('k', 1000, 0), 1);
  assert.equal(w.hit('k', 1000, 500), 2);
  assert.equal(w.hit('k', 1000, 1600), 1); // earlier hits expired
  assert.equal(w.hit('other', 1000, 1600), 1);
});

test('link detection and permission escalation', () => {
  assert.match(suspiciousLink('free nitro at http://evil.com/x', ['evil.com'])!, /denylisted/);
  assert.match(suspiciousLink('see 192.168.1.1/login', [])!, /IP/);
  assert.match(suspiciousLink('https://xn--pple-43d.com', [])!, /punycode/);
  assert.equal(suspiciousLink('hello https://github.com/foo', ['evil.com']), null);
  assert.equal(suspiciousLink('notevil.com', ['evil.com']), null);
  assert.deepEqual(gainedDangerous(0n, P.Administrator), [P.Administrator]);
  assert.deepEqual(gainedDangerous(P.Administrator, P.Administrator), []);
  assert.deepEqual(gainedDangerous(0n, P.SendMessages), []);
  assert.ok(DANGEROUS_PERMS.length > 5);
});

test('giveaway winner sampling has no duplicates', () => {
  for (let n = 0; n < 200; n++) {
    const w = pickWinners(['a', 'b', 'c', 'd', 'e'], 3);
    assert.equal(new Set(w).size, 3);
  }
  assert.equal(pickWinners(['a'], 3).length, 1);
  assert.equal(pickWinners([], 3).length, 0);
  assert.equal(parseDuration('2h'), 7_200_000);
  assert.throws(() => parseDuration('soon'));
  assert.throws(() => parseDuration('1s'));
});

test('economy guards', () => {
  assert.equal(checkedAdd(10n, -10n), 0n);
  assert.throws(() => checkedAdd(10n, -11n), /Insufficient/);
  assert.throws(() => checkedAdd(MAX_BALANCE, 1n), /maximum/);
  assert.throws(() => parseAmount(0));
  assert.throws(() => parseAmount(-5));
  assert.throws(() => parseAmount(2n ** 62n));
});

test('misc: templates, levels, env, coerce', () => {
  assert.equal(renderTemplate('Hi {user} #{count} {nope}', { user: '<@1>', username: 'u', server: 's', count: 5 }), 'Hi <@1> #5 {nope}');
  assert.equal(levelFromXp(xpForLevel(7)), 7);
  assert.equal(levelFromXp(xpForLevel(7) - 1), 6);
  const base = { DISCORD_TOKEN: 'x'.repeat(30), DATABASE_URL: 'postgresql://a/b' };
  assert.throws(() => loadEnv({ ...base }), /DISCORD_CLIENT_ID/);
  assert.equal(loadEnv({ ...base, CLIENT_ID: '123456789012345678' }).DISCORD_CLIENT_ID, '123456789012345678');
  assert.equal(coerce('<#123456789012345678>'), '123456789012345678');
  assert.equal(coerce('true'), true);
  assert.equal(coerce('12'), 12);
  assert.equal(coerce('none'), null);
});
