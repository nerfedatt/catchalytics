// Season meta: how a Pokémon does against the endgame content the game has right now (legend bosses, Mega raids,
// Underground biomes, Pokéblock bosses), instead of every type equally. It moves whenever the game adds bosses.
// Like the old PokeCatch Scorer's Bosses tab: each boss's grade goes through a bounded curve (so one crushed boss
// can't carry the average), contents are averaged first, then weighted equally.
import { legendMatchups, megaRaidMatchups } from './legend.ts';
import { matchups, type Matchup, type MatchupGroup, type MatchupOptions } from './scoring.ts';
import type { GameData } from './types.ts';

export type MetaContent = Extract<MatchupGroup, 'legend' | 'mega' | 'underground' | 'bloc'>;

export const META_CONTENTS: { key: MetaContent; label: string }[] = [
  { key: 'legend', label: 'Legend bosses' },
  { key: 'mega', label: 'Mega raids' },
  { key: 'underground', label: 'Underground' },
  { key: 'bloc', label: 'Pokéblock bosses' },
];

/** Every matchup the meta counts, grouped by content. */
export function metaMatchups(d: GameData, opts: MatchupOptions = {}): Matchup[] {
  const inMeta = new Set<MatchupGroup>(META_CONTENTS.map((c) => c.key));
  return [...legendMatchups(d), ...megaRaidMatchups(d), ...matchups(d, opts).filter((m) => inMeta.has(m.group))];
}

/** The old scorer's curve exponent: twice the median maps to 150, half to 50. */
const K = Math.log2(3);

/** Grade (median 100) → 0–200: 200·xᵏ / (xᵏ + 100ᵏ). */
export const metaCurve = (g: number): number => (g <= 0 ? 0 : 200 / (1 + (100 / g) ** K));

/** 0–200 → grade (median 100), the curve's inverse, so the meta reads on the same scale as every other grade. */
export const metaUncurve = (c: number): number => {
  const x = Math.min(Math.max(c, 0), 199.9);
  return x <= 0 ? 0 : 100 * (x / (200 - x)) ** (1 / K);
};

export interface MetaGrade {
  /** On the usual grade scale (median 100). */
  grade: number;
  /** Each content's own grade (same scale) and its boss count. */
  parts: { key: MetaContent; label: string; grade: number; n: number }[];
}

/**
 * Combines one Pokémon's grades in the meta's matchups: curved, averaged per content, then the contents equally
 * (a content with no matchup is left out), and mapped back to the usual scale.
 */
export function metaGrade(list: Matchup[], gradeOf: (mu: Matchup) => number): MetaGrade {
  const parts = META_CONTENTS.flatMap((c) => {
    const mus = list.filter((m) => m.group === c.key);
    if (!mus.length) return [];
    const curved = mus.reduce((a, m) => a + metaCurve(gradeOf(m)), 0) / mus.length;
    return [{ ...c, curved, n: mus.length }];
  });
  const mean = parts.reduce((a, p) => a + p.curved, 0) / (parts.length || 1);
  return {
    grade: metaUncurve(mean),
    parts: parts.map(({ curved, ...p }) => ({ ...p, grade: metaUncurve(curved) })),
  };
}
