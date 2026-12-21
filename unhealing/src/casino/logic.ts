import { randomInt } from 'node:crypto';

export type Rng = (maxExclusive: number) => number;
export const secureRng: Rng = (n) => randomInt(n);

// ---- Coinflip: payout multiplier (total returned incl. stake) 2x on win ----
export type Side = 'heads' | 'tails';
export function coinflip(choice: Side, wager: bigint, rng: Rng = secureRng) {
  const result: Side = rng(2) === 0 ? 'heads' : 'tails';
  const payout = result === choice ? wager * 2n : 0n;
  return { result, payout };
}

// ---- Slots: 3 independent reels, 5 equally likely symbols ----
export const SLOT_SYMBOLS = ['💎', '7️⃣', '🔔', '🍒', '🍋'] as const;
export const SLOT_TRIPLE = 12n;
export const SLOT_PAIR = 1n;
export function slotMultiplier(reels: readonly number[]): bigint {
  const [a, b, c] = reels;
  if (a === b && b === c) return SLOT_TRIPLE;
  if (a === b || b === c || a === c) return SLOT_PAIR;
  return 0n;
}
export function slots(wager: bigint, rng: Rng = secureRng) {
  const reels = [rng(5), rng(5), rng(5)];
  return { reels, symbols: reels.map((r) => SLOT_SYMBOLS[r]!), payout: wager * slotMultiplier(reels) };
}

// ---- European roulette (single zero) ----
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export type RouletteBet = { kind: 'red' | 'black' | 'odd' | 'even' } | { kind: 'number'; number: number };
export function rouletteColor(n: number): 'red' | 'black' | 'green' { return n === 0 ? 'green' : RED.has(n) ? 'red' : 'black'; }
export function rouletteMultiplier(bet: RouletteBet, n: number): bigint {
  if (bet.kind === 'number') return bet.number === n ? 36n : 0n;
  if (n === 0) return 0n;
  switch (bet.kind) {
    case 'red': return rouletteColor(n) === 'red' ? 2n : 0n;
    case 'black': return rouletteColor(n) === 'black' ? 2n : 0n;
    case 'odd': return n % 2 === 1 ? 2n : 0n;
    case 'even': return n % 2 === 0 ? 2n : 0n;
  }
}
export function roulette(bet: RouletteBet, wager: bigint, rng: Rng = secureRng) {
  if (bet.kind === 'number' && !(Number.isInteger(bet.number) && bet.number >= 0 && bet.number <= 36)) throw new Error('number out of range');
  const n = rng(37);
  return { number: n, color: rouletteColor(n), payout: wager * rouletteMultiplier(bet, n) };
}

// ---- Blackjack ----
export type Card = number; // 0..51, rank = c % 13 (0 = Ace), suit = floor(c / 13)
export const SUITS = ['♠', '♥', '♦', '♣'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardLabel = (c: Card) => `${RANKS[c % 13]}${SUITS[Math.floor(c / 13)]}`;

export function shuffledDeck(rng: Rng = secureRng): Card[] {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = d.length - 1; i > 0; i--) { const j = rng(i + 1); [d[i], d[j]] = [d[j]!, d[i]!]; }
  return d;
}
export function handValue(hand: readonly Card[]): { total: number; soft: boolean } {
  let total = 0, aces = 0;
  for (const c of hand) { const r = c % 13; if (r === 0) { aces++; total += 11; } else total += Math.min(r + 1, 10); }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}
export const isBlackjack = (h: readonly Card[]) => h.length === 2 && handValue(h).total === 21;

export interface BjState { deck: Card[]; player: Card[]; dealer: Card[] }
export type BjResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export function bjDeal(rng: Rng = secureRng): BjState {
  const deck = shuffledDeck(rng);
  return { player: [deck.pop()!, deck.pop()!], dealer: [deck.pop()!, deck.pop()!], deck };
}
/** Dealer draws until 17 or more (stands on all 17s, including soft 17). */
export function dealerPlay(s: BjState): void {
  while (handValue(s.dealer).total < 17) s.dealer.push(s.deck.pop()!);
}
export function bjSettle(s: BjState, wager: bigint): { result: BjResult; payout: bigint } {
  const p = handValue(s.player).total, d = handValue(s.dealer).total;
  const pbj = isBlackjack(s.player), dbj = isBlackjack(s.dealer);
  if (pbj && dbj) return { result: 'push', payout: wager };
  if (pbj) return { result: 'blackjack', payout: (wager * 5n) / 2n }; // 3:2, rounded down
  if (dbj) return { result: 'lose', payout: 0n };
  if (p > 21) return { result: 'bust', payout: 0n };
  if (d > 21 || p > d) return { result: 'win', payout: wager * 2n };
  if (p === d) return { result: 'push', payout: wager };
  return { result: 'lose', payout: 0n };
}

export const ODDS_TEXT = [
  '**Coinflip** — win pays 2× (stake included). 50.00% win. RTP 100%.',
  '**Slots** — 3 reels, 5 symbols, equal odds. Three of a kind 12× (4.00%), exactly two 1× (48.00%), none 0× (48.00%). RTP 96.00%.',
  '**Roulette** (single zero, 37 pockets) — red/black/odd/even pay 2× (48.65%), single number pays 36× (2.70%). RTP 97.30%.',
  '**Blackjack** — dealer stands on all 17s, natural pays 3:2, win 2×, push returns stake. No splits or doubling.',
  '*Payout multipliers include your original stake. Shards are virtual and have no cash value.*',
].join('\n');
