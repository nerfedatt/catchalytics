import { gameMove } from './battle.ts';
import { scoreIn, type Matchup } from './scoring.ts';
import type { StatContext } from './stats.ts';
import type { GameData, Species, StatKey } from './types.ts';

/** Stats a taste can like or hate (HP never). */
export const TASTE_STATS: StatKey[] = ['atk', 'def', 'spa', 'spd', 'spe'];

export interface TastePair {
  like: StatKey;
  hate: StatKey;
  grade: number;
}

export interface TastePlan extends TastePair {
  /** Grade with no taste. */
  g0: number;
  /** Every pair, best first. */
  pairs: TastePair[];
  /** Best pair that likes a different stat than the pick, to show how close the call is. */
  next?: TastePair;
}

/** Hates this close in grade count as a tie: a lower Attack only softens self-hits in confusion. */
const HATE_NOISE = 0.5;

/** Hate preference on a tie: Speed (only turn order, no grade counts it), then the unused attack stat. */
const HATE_TIE: StatKey[] = ['spe', 'atk', 'spa', 'def', 'spd'];

/**
 * Best taste by our grade: every (liked at +20%, hated at −20%) pair is graded on the given context, taste removed.
 * No grade counts Speed, so hating it is free (your rule, 2026-12-16: hate Speed on any Pokémon). The main attack stat
 * wins a near-tie (within 1 grade point). On a tie the hate stays your copy's, else goes to Speed, then to the
 * attack stat it doesn't use.
 */
export function bestTaste(
  data: GameData,
  sp: Species,
  mu: Matchup,
  ctx: StatContext,
  scale: (raw: number) => number,
  /** Your copy's hated stat: kept on a tie, since a reroll costs a rainbow block for nothing. */
  keep?: StatKey,
): TastePlan {
  return planTaste(data, sp, (taste) => scale(scoreIn(data, sp, mu, { ...ctx, taste }).score), keep);
}

/** `bestTaste` with any grade, e.g. the Meta one: `g` grades the Pokémon with that taste (none when undefined). */
export function planTaste(data: GameData, sp: Species, g: (taste: StatContext['taste']) => number, keep?: StatKey): TastePlan {
  const unused: StatKey = data.moves[gameMove(data, sp, 100) ?? '']?.cat === 'spec' ? 'atk' : 'spa';
  const main: StatKey = unused === 'atk' ? 'spa' : 'atk';
  const tie = (k: StatKey) => (k === keep ? -1 : k === unused ? 0.5 : HATE_TIE.indexOf(k));
  const pairs: TastePair[] = [];
  for (const like of TASTE_STATS)
    for (const hate of TASTE_STATS) if (hate !== like) pairs.push({ like, hate, grade: g({ [like]: 1.2, [hate]: 0.8 }) });
  pairs.sort((a, b) => b.grade - a.grade || tie(a.hate) - tie(b.hate));
  // Same liked stat within HATE_NOISE: the hate is picked by preference, not by the grade.
  const settle = (p: TastePair) =>
    pairs.filter((q) => q.like === p.like && q.grade >= p.grade - HATE_NOISE).sort((a, b) => tie(a.hate) - tie(b.hate))[0];
  const top = settle(pairs.find((p) => p.like === main && p.grade >= pairs[0].grade - 1 - 1e-9) ?? pairs[0]);
  const other = pairs.find((p) => p.like !== top.like);
  const next = other && settle(other);
  return { ...top, g0: g(undefined), pairs, next };
}
