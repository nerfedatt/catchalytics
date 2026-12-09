// XP to level up, after the game's `xpForNext` (see docs/GAME-RULES.md §7):
// floor((⌊0.8·L^2.4 + 10⌋) · g^(L − 10) · 3 · regionXP · rankXp^rank), g = CONFIG.XP_LEVEL_GROWTH.
// Candies give base XP × 0.6 × regionXP, so counted in candies the region factor cancels out: we use regionXP = 1.
import type { GameData, XpRules } from './types.ts';

const xpRules = (d: GameData): XpRules => {
  if (!d.rules.xp) throw new Error('game.json has no XP rules: run `npm run extract`.');
  return d.rules.xp;
};

/** XP from `level` to `level + 1` at `rank`, at region factor 1. */
export function xpForNext(d: GameData, level: number, rank = 0): number {
  const x = xpRules(d);
  return Math.floor(Math.floor(0.8 * level ** 2.4 + 10) * x.levelGrowth ** (level - x.growthFrom) * x.scale * x.rankXp ** rank);
}

/** XP from `from` to `to` at `rank`, at region factor 1. */
export function xpBetween(d: GameData, from: number, to: number, rank = 0): number {
  let s = 0;
  for (let l = Math.max(1, from); l < to; l++) s += xpForNext(d, l, rank);
  return s;
}

/** The same XP in candies of one kind (`exp-candy-big`, `exp-candy-xl`, …). */
export function candiesFor(d: GameData, xp: number, candy = 'exp-candy-big'): number {
  const x = xpRules(d);
  return xp / ((x.candies[candy] ?? 1e6) * x.candyMult);
}
