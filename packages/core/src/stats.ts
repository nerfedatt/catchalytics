import type { Stats, StatKey } from './types.ts';

export const STAT_KEYS: StatKey[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

/** Everything that changes a Pokémon's battle stats on top of its species. */
export interface StatContext {
  level: number;
  rank: number;
  /** Shiny bonus as a fraction (0 … 0.2), from the region's shiny dex. */
  shinyBonus: number;
  /** Per-stat taste multipliers (1 = neutral). HP is never affected. */
  taste?: Partial<Record<StatKey, number>>;
  /** Extra multiplier on every stat, HP included (Underground floors and guards: `statMult`). */
  statMult?: number;
}

export const DEFAULT_CONTEXT: StatContext = { level: 100, rank: 0, shinyBonus: 0 };

/** Same formula as the game: floor((floor(2·base·L/100) + 5) · mult · taste), HP gets +L+10 and no taste. */
export function battleStats(base: Stats, ctx: StatContext, rankStat = 1.15): Stats {
  const L = Math.min(100, ctx.level);
  const mult = (1 + ctx.shinyBonus) * (ctx.statMult ?? 1) * rankStat ** ctx.rank;
  const out = {} as Stats;
  for (const k of STAT_KEYS) {
    const core = Math.floor((2 * base[k] * L) / 100);
    out[k] = k === 'hp' ? Math.floor((core + L + 10) * mult) : Math.floor((core + 5) * mult * (ctx.taste?.[k] ?? 1));
  }
  return out;
}

/** Taste effect of a fed level (0 … 25) as a fraction: concave curve capped at +20%. Game: TASTES.eff. */
export function tasteEffect(level: number, max = 25, cap = 0.2, lin = 0.4): number {
  const m = Math.min(Math.max(level || 0, 0), max) / max;
  return cap * ((1 - lin) * (1 - (1 - m) ** 2) + lin * m);
}
