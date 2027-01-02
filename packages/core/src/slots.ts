// Game Corner slot machine: what a budget buys on average, and how far luck can move it.
// Works from the game's payout table only: three reels, every stop equally likely, five lines. It never reads the save,
// the account's seed or the spin counters, so it can't know a real spin: the answer is the same for every player.
// - A spin's possible wins are counted over every stop of the three reels (20³).
// - The total of n spins is that distribution added to itself n times, worked out exactly with a Fourier transform.
import type { SlotRules } from './types.ts';

export interface SlotOdds {
  /** Chance of each win, in coins at ×1 (index = coins). */
  chance: number[];
  /** Average coins a spin at ×1, and their spread (standard deviation). */
  mean: number;
  sd: number;
  /** Chance of a jackpot a spin, and the coins it pays at ×1. */
  jackpot: number;
  jackpotPay: number;
  /** Pokédollars per coin on average, the same for every bet. */
  perCoin: number;
}

export function slotOdds(r: SlotRules): SlotOdds {
  const counts: number[] = [];
  const size = r.reels.map((x) => x.length);
  const at = (reel: number, stop: number) => r.reels[reel][stop % size[reel]];
  for (let a = 0; a < size[0]; a++)
    for (let b = 0; b < size[1]; b++)
      for (let c = 0; c < size[2]; c++) {
        let win = 0;
        for (const [x, y, z] of r.lines) {
          const s = at(0, a + x);
          if (s !== at(1, b + y)) continue;
          win += s === at(2, c + z) ? r.pays[s] : (r.pairs[s] ?? 0);
        }
        counts[win] = (counts[win] ?? 0) + 1;
      }
  const total = size[0] * size[1] * size[2];
  const chance = Array.from(counts, (n) => (n ?? 0) / total);
  const mean = chance.reduce((t, p, v) => t + p * v, 0);
  const jackpotPay = Math.max(...Object.values(r.pays));
  return {
    chance,
    mean,
    sd: Math.sqrt(chance.reduce((t, p, v) => t + p * (v - mean) ** 2, 0)),
    jackpot: chance.reduce((t, p, v) => t + (v >= jackpotPay ? p : 0), 0),
    jackpotPay,
    perCoin: r.price / mean,
  };
}

/** In-place radix-2 Fourier transform (length a power of two). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    for (let k = 0; k < half; k++) {
      const cos = Math.cos((-2 * Math.PI * k) / len),
        sin = Math.sin((-2 * Math.PI * k) / len);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const x = re[j] * cos - im[j] * sin,
          y = re[j] * sin + im[j] * cos;
        re[j] = re[i] - x;
        im[j] = im[i] - y;
        re[i] += x;
        im[i] += y;
      }
    }
  }
}

/** Past this many spins the total is a bell curve to within a fraction of a percent. */
const EXACT_MAX = 20_000;

/** Chance that a standard bell curve ends below z (Abramowitz & Stegun 26.2.17). */
function bell(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - tail : tail;
}

export interface SlotTotal {
  /** Chance to win at least this many coins. */
  atLeast(coins: number): number;
  /** The coins that this share of runs stays at or below. */
  quantile(share: number): number;
}

/** The coins won over `n` spins at ×1. */
export function slotTotal(odds: SlotOdds, n: number): SlotTotal {
  if (n <= 0) return { atLeast: (c) => (c <= 0 ? 1 : 0), quantile: () => 0 };
  const mean = n * odds.mean,
    sd = Math.sqrt(n) * odds.sd;
  const search = (share: number, below: (c: number) => number, max: number) => {
    let lo = 0,
      hi = max;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (below(mid) >= share) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  if (n > EXACT_MAX) {
    const below = (c: number) => bell((c + 0.5 - mean) / sd);
    return {
      atLeast: (c) => (c <= 0 ? 1 : 1 - below(Math.ceil(c) - 1)),
      // Found from the curve, not by halving whole numbers: totals can pass 32 bits.
      quantile: (share) => {
        let lo = -8,
          hi = 8;
        for (let i = 0; i < 50; i++) {
          const mid = (lo + hi) / 2;
          if (bell(mid) >= share) hi = mid;
          else lo = mid;
        }
        return Math.max(0, Math.round(mean + hi * sd));
      },
    };
  }
  const top = odds.chance.length - 1;
  const need = Math.min(n * top, Math.ceil(mean + 12 * sd + 4 * top)) + 1;
  let size = 2;
  while (size < need || size <= top) size <<= 1;
  const re = new Float64Array(size),
    im = new Float64Array(size);
  re.set(odds.chance);
  fft(re, im);
  // Each frequency to the power n; conjugated, so that the same transform brings it back.
  for (let k = 0; k < size; k++) {
    const r = Math.hypot(re[k], im[k]) ** n,
      a = -n * Math.atan2(im[k], re[k]);
    re[k] = r * Math.cos(a);
    im[k] = r * Math.sin(a);
  }
  fft(re, im);
  const below = new Float64Array(size);
  let sum = 0;
  for (let c = 0; c < size; c++) below[c] = sum += Math.max(0, re[c] / size);
  return {
    atLeast: (c) => (c <= 0 ? 1 : Math.ceil(c) > size ? 0 : Math.min(1, Math.max(0, 1 - below[Math.ceil(c) - 1]))),
    quantile: (share) => search(share, (c) => below[c], size - 1),
  };
}

export interface SlotAsk {
  /** Money in hand, and the part never to touch. */
  money: number;
  keep: number;
  /** Coins wanted (0 = no goal). */
  goal: number;
  /** The most spins you'd sit through. */
  maxSpins: number;
}

export interface SlotBet {
  mult: number;
  /** Price of a spin. */
  price: number;
  /** Spins the budget pays for, and what they cost. */
  spins: number;
  spent: number;
  /** Coins on average; 1 run in 10 ends at or below `low`, 1 in 10 at or above `high`. */
  mean: number;
  low: number;
  high: number;
  /** Chance of at least one jackpot, and what one pays. */
  jackpot: number;
  jackpotPay: number;
  /** Chance to reach the coin goal before the budget runs out. */
  goal: number | null;
  /** More spins than you'd sit through. */
  tooLong: boolean;
}

export interface SlotPlan {
  budget: number;
  bets: SlotBet[];
  /** Steadiest bet, best bet for the goal, and biggest bet that still hits a jackpot more often than not (`mult`). */
  safe: number | null;
  goal: number | null;
  jackpot: number | null;
}

export function slotPlan(r: SlotRules, odds: SlotOdds, ask: SlotAsk): SlotPlan {
  const budget = Math.max(0, ask.money - ask.keep);
  const bets = r.mults.map((mult): SlotBet => {
    const price = r.price * mult,
      spins = Math.floor(budget / price);
    const total = slotTotal(odds, spins);
    return {
      mult,
      price,
      spins,
      spent: spins * price,
      // Same product order for every bet, so that equal averages round alike.
      mean: spins * mult * odds.mean,
      low: total.quantile(0.1) * mult,
      high: total.quantile(0.9) * mult,
      jackpot: 1 - (1 - odds.jackpot) ** spins,
      jackpotPay: odds.jackpotPay * mult,
      goal: ask.goal > 0 ? total.atLeast(ask.goal / mult) : null,
      tooLong: spins > ask.maxSpins,
    };
  });
  const playable = bets.filter((b) => b.spins > 0);
  // Every bet takes too long: the biggest one is the closest to what you asked.
  const fits = playable.some((b) => !b.tooLong) ? playable.filter((b) => !b.tooLong) : playable.slice(-1);
  // From the smallest bet up: on a tie the steadier one stays.
  const best = (score: (b: SlotBet) => number) =>
    fits.reduce<SlotBet | null>((a, b) => (!a || score(b) > score(a) + 0.005 ? b : a), null)?.mult ?? null;
  return {
    budget,
    bets,
    safe: fits[0]?.mult ?? null,
    goal: ask.goal > 0 ? best((b) => b.goal ?? 0) : null,
    jackpot: fits.filter((b) => b.jackpot >= 0.5).at(-1)?.mult ?? best((b) => b.jackpot),
  };
}
