// Candy Factory, after the game's `CandyRun` (`floorOf`, `levelOf`, `rankOf`, `statMultOf`, `poolOf`, `cleared`):
// - The type of the day comes from the server. Every floor is a trainer with 6 foes drawn from that type's pool.
// - Foe level follows CURVE (Lv80 on floor 1 to Lv100 on floor 56), ranks start at floor 60 (+1 every 5, max V),
//   then foes gain +4% per floor once every rank is reached (floor 80).
// - Floors divisible by 5 are candy stops: no fight, and a camp (full heal, statuses cleared).
// - Pool: fully evolved, non-legendary, non-baby species of the type up to the regions you've finished (at least
//   Kanto); the whole type when fewer than 6 qualify.
// - A floor is one battle against the 6 foes, 30% of them two against two. A stall lost on HP ends the run.
// Fights use the trainer model (battle.ts `simTrainer`), with our own random numbers.
import { cleanStatus, fightKit, simTrainer, trainerSlots, type Fighter, type Member } from './battle.ts';
import { foeFighter, mulberry32, type FoeSpec } from './underground.ts';
import type { CandyRules, GameData, Species, TypeKey } from './types.ts';

export const candyRules = (d: GameData): CandyRules => {
  if (!d.rules.candy) throw new Error('game.json has no Candy Factory rules: run `npm run extract`.');
  return d.rules.candy;
};

/** Foe level on a floor (`levelOf`). */
export function candyLevel(d: GameData, floor: number): number {
  const c = candyRules(d).CURVE;
  for (let i = 1; i < c.length; i++) {
    const [f0, l0] = c[i - 1],
      [f1, l1] = c[i];
    if (floor <= f1) return Math.min(100, Math.floor(l0 + ((l1 - l0) * (floor - f0)) / (f1 - f0)));
  }
  return 100;
}

/** Foe rank on a floor (`rankOf`). */
export function candyRank(d: GameData, floor: number): number {
  const c = candyRules(d);
  return floor < c.RANK_FROM ? 0 : Math.min(d.rules.rankMax, 1 + Math.floor((floor - c.RANK_FROM) / c.RANK_EVERY));
}

/** Foe strength on a floor (`statMultOf`): +OVER_AFTER per floor past the last rank step. */
export function candyMult(d: GameData, floor: number): number {
  const c = candyRules(d);
  return 1 + c.OVER_AFTER * Math.max(0, floor - (c.RANK_FROM + (d.rules.rankMax - 1) * c.RANK_EVERY));
}

/** Foe pool of a type (`poolOf`) for the regions you've finished. */
export function candyPool(d: GameData, type: TypeKey, dexMax: number): Species[] {
  const max = Math.max(151, dexMax);
  const ok = (s: Species) => s.id <= max && !s.legendary && !s.mythical && !s.baby && s.types.includes(type);
  const final = d.species.filter((s) => ok(s) && !(s.evo ?? []).some((e) => e.to <= max));
  if (final.length >= candyRules(d).SIZE) return final;
  const all = d.species.filter(ok);
  // The game moves on to the next region bound when nothing qualifies.
  if (!all.length && max < 493)
    return candyPool(
      d,
      type,
      [251, 386, 493].find((b) => b > max)!,
    );
  return all;
}

/** The foes around one floor, for scoring: the whole pool at that floor's level, rank and strength. */
export function candyFoes(d: GameData, type: TypeKey, floor: number, dexMax: number): FoeSpec[] {
  const pool = candyPool(d, type, dexMax);
  const level = candyLevel(d, floor),
    rank = candyRank(d, floor),
    statMult = candyMult(d, floor);
  return pool.map((s) => ({ id: s.id, level, rank, statMult, guard: false, weight: 1 / pool.length }));
}

export interface CandyEstimate {
  /** Last floor cleared: 25th, 50th and 75th percentile. */
  p25: number;
  median: number;
  p75: number;
}

const trainerDamage = (d: GameData) => d.rules.battle.enemyDamage.trainer ?? 0.9;

/** Monte Carlo of whole runs from floor 1 (our own foe draws and fights). */
export function estimateCandyRun(d: GameData, team: Fighter[], type: TypeKey, dexMax: number, runs = 60, maxFloor = 200): CandyEstimate {
  const c = candyRules(d);
  const pool = candyPool(d, type, dexMax);
  const rand = mulberry32(9157 + team.reduce((s, f) => s + f.sp.id * 31 + f.stats.atk, 0));
  const kit = fightKit(d, trainerDamage(d), rand);
  const cache = new Map<string, Fighter>();
  const foeAt = (sp: Species, floor: number) => {
    const level = candyLevel(d, floor),
      rank = candyRank(d, floor),
      statMult = candyMult(d, floor);
    const key = `${sp.id}|${level}|${rank}|${statMult}`;
    let f = cache.get(key);
    if (!f) cache.set(key, (f = foeFighter(d, sp, { level, rank, statMult })));
    return f;
  };
  const ends: number[] = [];
  for (let r = 0; r < runs; r++) {
    const members: Member[] = team.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
    let floor = 1,
      alive = true;
    for (; floor <= maxFloor && alive; floor++) {
      if (floor % c.STEP === 0) {
        if (floor % c.CAMP === 0)
          for (const m of members) {
            m.hp = m.f.hp;
            m.st = cleanStatus();
          }
        continue;
      }
      const foes = Array.from({ length: c.SIZE }, () => foeAt(pool[Math.floor(rand() * pool.length)], floor));
      alive = simTrainer(d, kit, members, foes, trainerSlots(d, c.SIZE, rand), rand);
    }
    // `floor` is one past the floor where the team fell; the last cleared floor is two below.
    ends.push(alive ? maxFloor : floor - 2);
  }
  ends.sort((a, b) => a - b);
  const q = (p: number) => ends[Math.min(ends.length - 1, Math.floor(p * ends.length))];
  return { p25: q(0.25), median: q(0.5), p75: q(0.75) };
}
