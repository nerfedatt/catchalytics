import { gameMove } from './battle.ts';
import { scoreIn, type Matchup } from './scoring.ts';
import type { StatContext } from './stats.ts';
import type { GameData, Species, StatKey } from './types.ts';

/** Stats a taste can like or hate (HP never). */
export const TASTE_STATS: StatKey[] = ['atk', 'def', 'spa', 'spd', 'spe'];

/** "Already slow": base Speed in the bottom quarter of fully evolved, non-legendary species (55 or less today). */
export function slowSpeedCut(data: GameData): number {
  const s = data.species
    .filter((x) => x.final && !x.legendary && !x.mythical)
    .map((x) => x.stats.spe)
    .sort((a, b) => a - b);
  return s[Math.floor(s.length / 4)] ?? 55;
}

export interface TastePair {
  like: StatKey;
  hate: StatKey;
  grade: number;
}

export interface TastePlan extends TastePair {
  /** Grade with no taste. */
  g0: number;
  /** Every allowed pair, best first. */
  pairs: TastePair[];
}

/**
 * Best taste by our grade: every (liked at +20%, hated at −20%) pair is graded on the given context, taste removed.
 * Your rules: Speed is hated only on slow Pokémon (and always on them, unless Speed is the like); the main attack stat
 * wins a near-tie (within 1 grade point); on an exact tie the hate goes to the attack stat it doesn't use.
 */
export function bestTaste(
  data: GameData,
  sp: Species,
  mu: Matchup,
  ctx: StatContext,
  scale: (raw: number) => number,
  slowCut = slowSpeedCut(data),
): TastePlan {
  const c0: StatContext = { ...ctx, taste: undefined };
  const g = (taste: StatContext['taste']) => scale(scoreIn(data, sp, mu, { ...c0, taste }).score);
  const unused: StatKey = data.moves[gameMove(data, sp, 100) ?? '']?.cat === 'spec' ? 'atk' : 'spa';
  const main: StatKey = unused === 'atk' ? 'spa' : 'atk';
  const slow = sp.stats.spe <= slowCut;
  const pairs: TastePair[] = [];
  for (const like of TASTE_STATS)
    for (const hate of TASTE_STATS) {
      if (hate === like || (slow && like !== 'spe' ? hate !== 'spe' : hate === 'spe')) continue;
      pairs.push({ like, hate, grade: g({ [like]: 1.2, [hate]: 0.8 }) });
    }
  const EPS = 1e-9;
  pairs.sort((a, b) => b.grade - a.grade || (a.hate === unused ? -1 : b.hate === unused ? 1 : 0));
  const top = pairs.find((p) => p.like === main && p.grade >= pairs[0].grade - 1 - EPS) ?? pairs[0];
  return { ...top, g0: g({}), pairs };
}
