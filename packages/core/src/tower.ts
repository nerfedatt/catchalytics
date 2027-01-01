// Battle Tower, after the game's `Tower` (`levelOf`, `ranksOf`, `poolOf`, `newRun`, `team`):
// - Your whole PC climbs, Pokémon on an Underground expedition too (not the Day Care), one copy per species (the
//   strongest), at its real level. No heal between floors; a run ends when nobody who can fight is left standing.
// - The team is always the 6 strongest standing (total battle stats): the next one joins as soon as one faints.
// - Each floor has 3 foes of the floor's two types: Lv50 +1.5 a floor up to Lv100 (floor 35), then ranks, then more
//   strength with no cap once all three are rank V. Every 10th floor is a boss: 3 foes among the 8 strongest species.
// - The two types change every 10 floors. The 9 pairs of a week use each type once; past floor 90 they are drawn again.
// The week's types come from the game's own screen (the extension). Where they aren't known (past floor 90, or without
// the extension), any pair is as likely as another: nothing here works out the game's draws.
import { cleanStatus, duel, simFight, type Fighter, type Member } from './battle.ts';
import { teamClassOf } from './forms.ts';
import { STAT_KEYS } from './stats.ts';
import type { GameData, Species, Stats, TowerRules, TypeKey } from './types.ts';
import { foeFighter, mulberry32 } from './underground.ts';

export const towerRules = (d: GameData): TowerRules => {
  if (!d.rules.tower) throw new Error('game.json has no Battle Tower rules: run `npm run extract`.');
  return d.rules.tower;
};

export const towerBoss = (d: GameData, floor: number) => floor % towerRules(d).BOSS_EVERY === 0;

/** Level of a floor before the boss's extra levels: what decides who can fight there. */
export function towerBaseLevel(d: GameData, floor: number): number {
  const r = towerRules(d);
  return Math.min(r.LEVEL_MAX, Math.floor(r.LEVEL_START + (floor - 1) * r.LEVEL_STEP));
}

/** Foe level on a floor. */
export function towerLevel(d: GameData, floor: number): number {
  const r = towerRules(d);
  return Math.min(r.LEVEL_MAX, towerBaseLevel(d, floor) + (towerBoss(d, floor) ? r.BOSS_LEVEL : 0));
}

/** Rank points of a floor: along the curve, then on at its last slope for ever. None (bosses included) up to its first floor. */
export function towerRankPoints(d: GameData, floor: number): number {
  const { CURVE, BOSS } = towerRules(d).RANKS;
  if (floor <= CURVE[0][0]) return 0;
  let i = CURVE.findIndex(([f]) => f >= floor);
  if (i < 0) i = CURVE.length - 1;
  const [f0, p0] = CURVE[i - 1],
    [f1, p1] = CURVE[i];
  return Math.max(0, Math.floor(p0 + ((floor - f0) * (p1 - p0)) / (f1 - f0))) + (towerBoss(d, floor) ? BOSS : 0);
}

/** The foes' ranks on a floor, and their strength once every rank is reached (1 = none). */
export function towerRanks(d: GameData, floor: number): { ranks: number[]; statMult: number } {
  const r = towerRules(d);
  const points = towerRankPoints(d, floor);
  const full = r.SIZE * d.rules.rankMax;
  const n = Math.min(points, full);
  return {
    ranks: Array.from({ length: r.SIZE }, (_, i) => Math.floor(n / r.SIZE) + (i < n % r.SIZE ? 1 : 0)),
    statMult: 1 + r.RANKS.OVER_PT * Math.max(0, points - full),
  };
}

/** Each foe's own strength on top of the floor's: the first ones are shiny from floor 201 on (one more each step). */
export function towerShinyMults(d: GameData, floor: number): number[] {
  const { SHINY, SIZE } = towerRules(d);
  const n = (SHINY?.FLOORS ?? []).filter((f) => floor >= f).length;
  return Array.from({ length: SIZE }, (_, i) => (SHINY && i < n ? 1 + SHINY.STAT / 100 : 1));
}

const bst = (s: Species) => STAT_KEYS.reduce((a, k) => a + s.stats[k], 0);

/** Species a floor's foes come from: either type, fully evolved, no legendary, mythical or baby. Bosses: the 8 strongest. */
export function towerPool(d: GameData, types: readonly TypeKey[], boss = false): Species[] {
  const { MAX_DEX, BOSS_TOP } = towerRules(d);
  const pool = d.species.filter(
    (s) =>
      s.id <= MAX_DEX &&
      !s.legendary &&
      !s.mythical &&
      !s.baby &&
      s.types.some((t) => types.includes(t)) &&
      !(s.evo ?? []).some((e) => e.to <= MAX_DEX),
  );
  return boss ? [...pool].sort((a, b) => bst(b) - bst(a)).slice(0, BOSS_TOP) : pool;
}

/** Ten floors of the week's climb, as the game's screen shows them. */
export interface TowerStage {
  from: number;
  to: number;
  types: TypeKey[];
}
const stageTypes = (stages: readonly TowerStage[], floor: number) =>
  stages.find((s) => floor >= s.from && floor <= s.to && s.types.length)?.types ?? null;

/** What the Tower orders your Pokémon by: the total of the battle stats. */
export const towerStrength = (s: Stats) => STAT_KEYS.reduce((a, k) => a + s[k], 0);

/** The copies that climb, strongest first: one per species, and one per family with standalone forms (Arceus…). */
export function towerClimbers<T extends { f: Pick<Fighter, 'sp' | 'stats'> }>(d: GameData, box: readonly T[]): T[] {
  const seen = new Set<string | number>();
  return [...box]
    .sort((a, b) => towerStrength(b.f.stats) - towerStrength(a.f.stats))
    .filter(({ f }) => {
      const k = f.sp.mega ? f.sp.id : (teamClassOf(d, f.sp) ?? f.sp.id);
      return !seen.has(k) && !!seen.add(k);
    });
}

/** Who can fight on a floor, in the order they're sent: those far above its level last, the lowest level first. */
function lineUp<T extends { f: Fighter }>(d: GameData, climbers: readonly T[], floor: number): T[] {
  const r = towerRules(d);
  const lv = towerBaseLevel(d, floor);
  const ok = climbers.filter((c) => c.f.level >= lv - r.MARGIN);
  const over = ok.filter((c) => c.f.level > lv + r.ABOVE);
  if (!over.length) return ok;
  over.sort((a, b) => a.f.level - b.f.level || towerStrength(a.f.stats) - towerStrength(b.f.stats));
  return [...ok.filter((c) => c.f.level <= lv + r.ABOVE), ...over];
}

const trainerDamage = (d: GameData) => d.rules.battle.enemyDamage.trainer ?? 0.9;
/** Team size (`CONFIG.TEAM_SIZE`). */
const teamSize = (d: GameData) => d.rules.raid?.TEAM_SIZE ?? 6;
const MAX_FLOOR = 400;

function foeCache(d: GameData) {
  const cache = new Map<string, Fighter>();
  return (sp: Species, level: number, rank: number, statMult: number) => {
    const key = `${sp.id}|${level}|${rank}|${statMult.toFixed(2)}`;
    let f = cache.get(key);
    if (!f) cache.set(key, (f = foeFighter(d, sp, { level, rank, statMult })));
    return f;
  };
}

/**
 * Whole runs from floor 1, fight by fight, with our own random numbers: the last floor cleared in runs `r0`..`r1 - 1`.
 * Every fight is 1v1 (the game makes some of them 2v2). Run `r` always meets the same foes.
 */
export function simTowerRuns(d: GameData, box: Fighter[], stages: readonly TowerStage[], r0: number, r1: number): number[] {
  const rules = towerRules(d);
  const climbers = towerClimbers(
    d,
    box.map((f) => ({ f })),
  );
  const foeOf = foeCache(d);
  const pools = new Map<string, Species[]>();
  const poolOf = (types: TypeKey[], boss: boolean) => {
    const k = `${types.join('|')}|${boss}`;
    if (!pools.has(k)) pools.set(k, towerPool(d, types, boss));
    return pools.get(k)!;
  };
  const tns = new Map<Fighter, Map<Fighter, number>>();
  const allTypes = Object.keys(d.types);
  const ends: number[] = [];
  for (let run = r0; run < r1; run++) {
    const foeRand = mulberry32(6163 + run * 104729);
    const fightRand = mulberry32(7907 + run * 130363);
    const members: Member[] = climbers.map(({ f }) => ({ f, hp: f.hp, st: cleanStatus() }));
    let pairs: TypeKey[] = [];
    let floor = 1;
    climb: for (; floor <= MAX_FLOOR; floor++) {
      const at = Math.floor((floor - 1) / rules.THEME_FLOORS) % (allTypes.length / 2);
      if ((floor - 1) % rules.THEME_FLOORS === 0 && (at === 0 || !pairs.length)) pairs = drawWithout(allTypes, allTypes.length, foeRand);
      const boss = towerBoss(d, floor);
      const pool = poolOf(stageTypes(stages, floor) ?? pairs.slice(2 * at, 2 * at + 2), boss);
      const { ranks, statMult } = towerRanks(d, floor);
      const level = towerLevel(d, floor);
      const shiny = towerShinyMults(d, floor);
      const line = lineUp(d, members, floor);
      const foes = drawWithout(pool, rules.SIZE, foeRand);
      for (let i = 0; i < foes.length; i++) {
        const foe = foeOf(foes[i], level, ranks[i], statMult * shiny[i]);
        let known = tns.get(foe);
        if (!known) tns.set(foe, (known = new Map()));
        const tn = (f: Fighter) => {
          let v = known.get(f);
          if (v == null) known.set(f, (v = duel(d, f, foe).tn));
          return v;
        };
        // A stall lost on HP ends the run too.
        if (!simFight(d, line, foe, trainerDamage(d), fightRand, { slots: teamSize(d), tn }).won) break climb;
      }
    }
    ends.push(floor - 1);
  }
  return ends;
}

function drawWithout<T>(list: readonly T[], n: number, rand: () => number): T[] {
  const a = [...list];
  const m = Math.min(n, a.length);
  for (let i = 0; i < m; i++) {
    const j = i + Math.floor(rand() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, m);
}

/** Species that stand for the foes of floors whose types aren't known. */
const UNKNOWN_SAMPLE = 48;

/**
 * The same run without any luck, to compare two boxes: each foe costs the Pokémon that fights it a share of its HP
 * (rounds to KO it over rounds it survives), averaged over every foe the floor can have. Gives a fraction of a floor,
 * so even one Pokémon among hundreds shows its worth. Keep one per climb: matchups are remembered between boxes.
 */
export function towerModel(d: GameData, stages: readonly TowerStage[]) {
  const slots = teamSize(d);
  const foeOf = foeCache(d);
  const foeMult = trainerDamage(d);
  type Weighted = { sp: Species; w: number }[];
  const even = (pool: Species[]): Weighted => pool.map((sp) => ({ sp, w: 1 / pool.length }));
  /** Every pair of types equally likely, cut down to an even sample. */
  const unknown = (boss: boolean): Weighted => {
    const types = Object.keys(d.types);
    const w = new Map<Species, number>();
    let total = 0;
    for (let i = 0; i < types.length; i++)
      for (let j = i + 1; j < types.length; j++) {
        const pool = towerPool(d, [types[i], types[j]], boss);
        for (const sp of pool) w.set(sp, (w.get(sp) ?? 0) + 1 / pool.length);
        total++;
      }
    const list = [...w]
      .map(([sp, x]) => ({ sp, w: x / total }))
      .sort((a, b) => a.sp.types[0].localeCompare(b.sp.types[0]) || a.sp.id - b.sp.id);
    const picked = new Map<Species, number>();
    let i = 0,
      sum = list[0].w;
    for (let k = 0; k < UNKNOWN_SAMPLE; k++) {
      while ((k + 0.5) / UNKNOWN_SAMPLE > sum && i < list.length - 1) sum += list[++i].w;
      picked.set(list[i].sp, (picked.get(list[i].sp) ?? 0) + 1 / UNKNOWN_SAMPLE);
    }
    return [...picked].map(([sp, x]) => ({ sp, w: x }));
  };
  const pools = new Map<string, Weighted>();
  const poolOf = (floor: number): Weighted => {
    const types = stageTypes(stages, floor),
      boss = towerBoss(d, floor);
    const k = `${types?.join('|')}|${boss}`;
    if (!pools.has(k)) pools.set(k, types ? even(towerPool(d, types, boss)) : unknown(boss));
    return pools.get(k)!;
  };
  const known = new Map<Fighter, Map<Fighter, { tn: number; cost: number }>>();
  const match = (f: Fighter, foe: Fighter) => {
    let m = known.get(f);
    if (!m) known.set(f, (m = new Map()));
    let v = m.get(foe);
    if (!v) {
      const x = duel(d, f, foe);
      m.set(foe, (v = { tn: x.tn, cost: Math.min(20, (x.kill * foeMult) / x.die) }));
    }
    return v;
  };
  /** The floor where this box falls, as a fraction: 120.4 clears 120 floors and 40% of the next. */
  return (box: readonly Fighter[]): number => {
    const climbers = towerClimbers(
      d,
      box.map((f) => ({ f, life: 1 })),
    );
    for (let floor = 1; floor <= MAX_FLOOR; floor++) {
      const line = lineUp(d, climbers, floor);
      const pool = poolOf(floor);
      const { ranks, statMult } = towerRanks(d, floor);
      const level = towerLevel(d, floor);
      let on = line.filter((c) => c.life > 0).slice(0, slots);
      let done = 0;
      const shiny = towerShinyMults(d, floor);
      for (const [i, rank] of ranks.entries())
        for (const { sp, w } of pool) {
          const foe = foeOf(sp, level, rank, statMult * shiny[i]);
          let left = w;
          while (left > 0) {
            let best: (typeof on)[number] | null = null,
              bv: { tn: number; cost: number } | null = null;
            for (const c of on) {
              const v = match(c.f, foe);
              if (!bv || v.tn > bv.tn) {
                best = c;
                bv = v;
              }
            }
            if (!best || !bv) return floor - 1 + done / ranks.length;
            const can = best.life / bv.cost;
            const did = Math.min(left, can);
            done += did;
            left -= did;
            if (can <= did) {
              best.life = 0;
              on = line.filter((c) => c.life > 0).slice(0, slots);
            } else best.life -= did * bv.cost;
          }
        }
    }
    return MAX_FLOOR;
  };
}
