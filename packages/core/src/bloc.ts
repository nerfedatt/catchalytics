// Pokéblock boss, ported from the game's `BlocBoss` (`bossAt`, `plan`). The fight is a timed damage race:
// - Each team member hits on its own clock (first at 0.3 + i·HIT_S/n s, then every HIT_S·(0.92–1.08) s) with the move
//   the game picks against the boss's types, and lands a special (×SPECIAL_X) every SPECIAL_S s.
// - The boss strikes every BOSS_S s (÷1.2 when it likes Speed), cycling through its 3 moves from a random start:
//   spread moves hit everyone at ×SPREAD_X, others one random standing member.
// - Damage past the boss's HP carries into the next step (higher level, then ranks). The fight ends at RIPOSTE_S s or
//   when the whole team is KO'd. No accuracy, crits 1/16 ×1.5, rolls 0.85–1.
// We run it with our own random numbers (never the game's seed, which comes from the day and the team).
import { battleHp, gameMove } from './battle.ts';
import { fittingTop, teamFits } from './forms.ts';
import { eliteRank, type LegendTier } from './legend.ts';
import { battleStats, type StatContext } from './stats.ts';
import type { BlocRules, BlocStep, GameData, Species, Stats, TypeKey } from './types.ts';

/** Taste of the day: one liked stat, or the weekend's "all" (every flavour drops, on the MULTI ladder). */
export type BlocTaste = 'atk' | 'def' | 'spa' | 'spd' | 'spe' | string;

export const BLOC_TASTES: { key: BlocTaste; flavor: string }[] = [
  { key: 'atk', flavor: 'Spicy' },
  { key: 'def', flavor: 'Sour' },
  { key: 'spa', flavor: 'Dry' },
  { key: 'spd', flavor: 'Bitter' },
  { key: 'spe', flavor: 'Sweet' },
];

export const blocRules = (d: GameData): BlocRules => {
  if (!d.rules.bloc) throw new Error('game.json has no Pokéblock rules: run `npm run extract`.');
  return d.rules.bloc;
};
export const isMultiTaste = (d: GameData, taste: BlocTaste) => taste === blocRules(d).MULTI.TASTE;
export const blocSteps = (d: GameData, taste: BlocTaste): BlocStep[] =>
  isMultiTaste(d, taste) ? blocRules(d).MULTI.STEPS : blocRules(d).STEPS;

export interface BlocBossState {
  id: number;
  level: number;
  rank: number;
  types: TypeKey[];
  stats: Omit<Stats, 'hp'>;
  hp: number;
}

/** The boss at one step (`bossAt`): base stats scaled to a 560 total, its level and rank, the liked stat ×1.2, HP ×200. */
export function blocBossAt(d: GameData, sp: Species, step: number, taste: BlocTaste): BlocBossState {
  const R = blocRules(d);
  const st = blocSteps(d, taste)[step];
  const bst = Object.values(sp.stats).reduce((a, b) => a + b, 0);
  const w = R.BST / bst,
    lv = st.lv,
    rk = d.rules.rankStat ** (st.r ?? 0);
  const stat = (k: keyof Stats) => Math.floor((Math.floor((2 * sp.stats[k] * w * lv) / 100) + 5) * rk * (k === taste ? 1 + R.LIKE : 1));
  const hp = Math.floor((Math.floor((2 * sp.stats.hp * w * lv) / 100) + lv + 10) * rk);
  return {
    id: sp.id,
    level: lv,
    rank: st.r ?? 0,
    types: sp.types,
    stats: { atk: stat('atk'), def: stat('def'), spa: stat('spa'), spd: stat('spd'), spe: stat('spe') },
    hp: Math.round(hp * R.HP_K * (st.hp ?? 1)),
  };
}

/** One of your Pokémon in the fight. */
export interface BlocMember {
  sp: Species;
  ctx: StatContext;
  /** Optional label (uid) to tie results back. */
  key?: string;
}

const typeProduct = (d: GameData, attack: TypeKey, def: TypeKey[]) => def.reduce((m, t) => m * (d.typeChart[attack]?.[t] ?? 1), 1);
const dmgFormula = (level: number, power: number, atk: number, def: number) =>
  Math.floor(Math.floor((Math.floor((2 * level) / 5 + 2) * power * atk) / Math.max(1, def)) / 50) + 2;

export interface BlocResult {
  /** Highest step reached (0 = still on the first). */
  step: number;
  /** HP share left on the current step. */
  pct: number;
  /** Total damage dealt. */
  dmg: number;
  /** Damage per member. */
  dmgBy: number[];
  /** Seconds each member stayed up (RIPOSTE_S when never KO'd). */
  upFor: number[];
  allKo: boolean;
}

/** One simulated fight. `rand` is our own generator. */
/**
 * Where you are in the adventure when you start a Pokéblock fight. The game computes your team's stats there as in any
 * fight (`statsOf`, `maxHp`): levels count up to a zone's or event's cap, ranks above an Elite zone's or League's
 * tier count ×ELITE.OVER, and inside a zone (but a Mega challenge) the HP boost is lost. The damage formula keeps the
 * real level. Code `BlocBoss.plan`, checked on build 34dfb8a4eb (2026-12-22).
 */
export interface FightPlace {
  /** Level cap of the zone or event. */
  level?: number;
  /** Elite zone or League tier. */
  tier?: number;
  /** Inside a zone that isn't a Mega challenge: no HP boost. */
  noHpBoost?: boolean;
}

/** The fight place from the save's adventure state; empty when nothing caps your team. */
export function fightPlaceOf(adv: SaveAdvPlace | null | undefined): FightPlace {
  const level = adv?.event?.level ?? adv?.zone?.level;
  const tier = adv?.zone?.elite || adv?.league?.tier;
  return {
    ...(level ? { level } : {}),
    ...(tier ? { tier } : {}),
    ...(adv?.zone && !adv.zone.mch ? { noHpBoost: true } : {}),
  };
}

/** The parts of the save's `adv` that set the fight place. */
export interface SaveAdvPlace {
  zone?: { level?: number; elite?: number; mch?: boolean } | null;
  event?: { level?: number } | null;
  league?: { tier?: number } | null;
}

export function simulateBloc(
  d: GameData,
  team: BlocMember[],
  boss: Species,
  taste: BlocTaste,
  rand: () => number,
  place: FightPlace = {},
): BlocResult {
  const R = blocRules(d);
  const steps = blocSteps(d, taste);
  const n = team.length;
  let step = 0,
    cur = blocBossAt(d, boss, 0, taste),
    left = cur.hp,
    total = 0;
  const mem = team.map((t) => {
    const lv = Math.min(100, t.ctx.level);
    // Stats where the fight starts (see FightPlace); the damage formula keeps the real level.
    const statLv = place.level ? Math.min(t.ctx.level, place.level) : t.ctx.level;
    const rank = place.tier ? eliteRank(d, t.ctx.rank, place.tier as LegendTier) : t.ctx.rank;
    const st = battleStats(t.sp.stats, { ...t.ctx, level: statLv, rank }, d.rules.rankStat);
    const key = gameMove(d, t.sp, lv, boss.types);
    const m = key ? d.moves[key] : null;
    const b = d.rules.battle;
    const hp = place.noHpBoost
      ? Math.floor(st.hp * Math.min(b.hpLevelMax, 1 + (b.hpLevelScale * statLv) / 100))
      : battleHp(d, st.hp, statLv);
    return {
      st,
      lv,
      m,
      cat: m?.cat === 'spec' ? ('spa' as const) : ('atk' as const),
      stab: m && t.sp.types.includes(m.type) ? 1.5 : 1,
      hp,
      ko: null as number | null,
      dmg: 0,
    };
  });
  const bossInterval = R.BOSS_S / (taste === 'spe' ? 1 + R.LIKE : 1);
  const bossMoves = d.rules.blocBosses.find((b) => b.id === boss.id)?.moves ?? [];
  let bossAt = bossInterval,
    mi = Math.floor(rand() * Math.max(1, bossMoves.length));
  const clock = mem.map((_, i) => ({ hit: 0.3 + (i * R.HIT_S) / n, sp: R.SPECIAL_S * (0.35 + (0.65 * i) / n) }));

  const strike = (i: number, mult: number) => {
    const a = mem[i];
    if (!a.m) return;
    const def = a.cat === 'atk' ? cur.stats.def : cur.stats.spd;
    const crit = rand() < 1 / 16,
      roll = 0.85 + 0.15 * rand();
    const dmg = Math.round(
      dmgFormula(a.lv, a.m.power, a.st[a.cat], def) *
        a.stab *
        Math.max(0.25, typeProduct(d, a.m.type, cur.types)) *
        roll *
        (crit ? 1.5 : 1) *
        mult *
        R.TEAM_K,
    );
    total += dmg;
    a.dmg += dmg;
    let rest = dmg;
    while (rest >= left && step < steps.length - 1) {
      rest -= left;
      step++;
      cur = blocBossAt(d, boss, step, taste);
      left = cur.hp;
    }
    left = Math.max(0, left - rest);
  };

  for (let guard = 0; guard < 20000; guard++) {
    const up = mem.filter((m) => m.ko == null);
    if (!up.length) break;
    let t = bossAt,
      who = -1,
      what = 'boss' as 'boss' | 'hit' | 'sp';
    mem.forEach((m, i) => {
      if (m.ko != null) return;
      if (clock[i].sp < t) {
        t = clock[i].sp;
        who = i;
        what = 'sp';
      }
      if (clock[i].hit < t) {
        t = clock[i].hit;
        who = i;
        what = 'hit';
      }
    });
    if (t >= R.RIPOSTE_S) break;
    if (what === 'hit') {
      strike(who, 1);
      clock[who].hit = t + R.HIT_S * (0.92 + 0.16 * rand());
    } else if (what === 'sp') {
      strike(who, R.SPECIAL_X);
      clock[who].sp = t + R.SPECIAL_S;
      clock[who].hit = Math.max(clock[who].hit, t + 1);
    } else {
      const key = bossMoves[mi++ % bossMoves.length];
      const mv = key ? d.moves[key] : null;
      if (mv && mv.power > 0) {
        const spread = R.SPREAD.includes(key);
        const atk = mv.cat === 'spec' ? cur.stats.spa : cur.stats.atk;
        const stab = boss.types.includes(mv.type) ? 1.5 : 1;
        const targets = spread ? up : [up[Math.floor(rand() * up.length)]];
        for (const tg of targets) {
          const def = mv.cat === 'spec' ? tg.st.spd : tg.st.def;
          const mon = team[mem.indexOf(tg)];
          const dmg = Math.round(
            dmgFormula(cur.level, mv.power, atk, def) *
              stab *
              typeProduct(d, mv.type, mon.sp.types) *
              (0.85 + 0.15 * rand()) *
              (spread ? R.SPREAD_X : 1) *
              R.BOSS_K,
          );
          tg.hp = Math.max(0, tg.hp - dmg);
          if (!tg.hp) tg.ko = t;
        }
      }
      bossAt = t + bossInterval;
    }
  }
  return {
    step,
    pct: left / cur.hp,
    dmg: total,
    dmgBy: mem.map((m) => m.dmg),
    upFor: mem.map((m) => m.ko ?? R.RIPOSTE_S),
    allKo: mem.every((m) => m.ko != null),
  };
}

/** Blocks for reaching steps 1..step: [flavour key or 'rainbow', count]. On "all" days the flavours rotate. */
export function blocLoot(d: GameData, taste: BlocTaste, step: number): { taste: number; rainbow: number } {
  const steps = blocSteps(d, taste).slice(1, step + 1);
  return { taste: steps.reduce((a, s) => a + (s.g ?? 0), 0), rainbow: steps.reduce((a, s) => a + (s.rb ?? 0), 0) };
}

export interface BlocEstimate {
  /** Mean progress: step + share of the current step's HP taken. */
  progress: number;
  stepMedian: number;
  stepP25: number;
  stepP75: number;
  dmg: number;
  dmgBy: number[];
  upFor: number[];
}

/**
 * A Pokémon's grade score against a Pokéblock boss: its damage alone in the real timed fight (`estimateBloc`, fixed
 * seed), so the boss's stats, moves and strike-backs count. With no taste, the mean over the five daily tastes.
 * Square-rooted like the other matchups' sqrt(offense × bulk).
 */
export function blocScore(
  d: GameData,
  fight: { boss: number; taste?: string },
  sp: Species,
  ctx: StatContext,
): { score: number; offense: number; bulk: number; bestMove: string | null } {
  const boss = d.species.find((s) => s.id === fight.boss);
  if (!boss) return { score: 0, offense: 0, bulk: 0, bestMove: null };
  const tastes = fight.taste ? [fight.taste] : BLOC_TASTES.map((t) => t.key);
  let dmg = 0,
    up = 0;
  for (const t of tastes) {
    const e = estimateBloc(d, [{ sp, ctx }], boss, t, fight.taste ? 4 : 2, 1);
    dmg += e.dmg / tastes.length;
    up += (e.upFor[0] ?? 0) / tastes.length;
  }
  // Shown as damage per second and seconds up; the score is the total.
  return { score: Math.sqrt(dmg), offense: dmg / Math.max(1, up), bulk: up, bestMove: gameMove(d, sp, ctx.level, boss.types) };
}

/** Monte Carlo over `sims` fights with our own seeds. */
export function estimateBloc(
  d: GameData,
  team: BlocMember[],
  boss: Species,
  taste: BlocTaste,
  sims = 60,
  seed = 1,
  place: FightPlace = {},
): BlocEstimate {
  let rnd = seed >>> 0 || 1;
  const rand = () => {
    rnd = (rnd + 0x6d2b79f5) | 0;
    let t = Math.imul(rnd ^ (rnd >>> 15), 1 | rnd);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const stepsSeen: number[] = [];
  let prog = 0,
    dmg = 0;
  const dmgBy = team.map(() => 0),
    upFor = team.map(() => 0);
  for (let i = 0; i < sims; i++) {
    const r = simulateBloc(d, team, boss, taste, rand, place);
    stepsSeen.push(r.step);
    prog += r.step + (1 - r.pct);
    dmg += r.dmg;
    r.dmgBy.forEach((x, j) => (dmgBy[j] += x / sims));
    r.upFor.forEach((x, j) => (upFor[j] += x / sims));
  }
  stepsSeen.sort((a, b) => a - b);
  const q = (p: number) => stepsSeen[Math.min(sims - 1, Math.floor(p * sims))];
  return { progress: prog / sims, stepMedian: q(0.5), stepP25: q(0.25), stepP75: q(0.75), dmg: dmg / sims, dmgBy, upFor };
}

/**
 * Suggested team: the `size` members that push the boss furthest. Starts from each candidate's damage when fighting
 * with the strongest others, then swaps members in and out while the simulated progress improves, team rules kept.
 */
export function suggestBlocTeam<M extends BlocMember>(
  d: GameData,
  pool: M[],
  boss: Species,
  taste: BlocTaste,
  size = blocRules(d).TEAM,
  sims = 24,
): { team: M[]; estimate: BlocEstimate } {
  if (pool.length <= size && fittingTop(d, pool, size).bench.length === 0)
    return { team: pool, estimate: estimateBloc(d, pool, boss, taste, sims * 2) };
  // 1) Solo value: damage over a full fight when it stays up (no boss pressure), times how long it survives in a mixed team.
  const solo = pool.map((m) => estimateBloc(d, [m], boss, taste, 4).dmg);
  const order = pool.map((_, i) => ({ i, sp: pool[i].sp })).sort((a, b) => solo[b.i] - solo[a.i]);
  const top = fittingTop(d, order, size);
  const shortlist = [...top.team, ...top.bench].slice(0, size + 10).map((x) => x.i);
  const team = top.team.map((x) => x.i);
  const fits = (c: number, out: number) =>
    teamFits(
      d,
      team.filter((_, j) => j !== out).map((i) => pool[i]),
      pool[c].sp,
    );
  let best = estimateBloc(
    d,
    team.map((i) => pool[i]),
    boss,
    taste,
    sims,
  ).progress;
  // 2) Swap pass: try each bench candidate in place of each member.
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    for (const c of shortlist) {
      if (team.includes(c)) continue;
      let bestSwap = -1,
        bestVal = best;
      for (let j = 0; j < team.length; j++) {
        if (!fits(c, j)) continue;
        const t2 = team.slice();
        t2[j] = c;
        const v = estimateBloc(
          d,
          t2.map((i) => pool[i]),
          boss,
          taste,
          sims,
        ).progress;
        if (v > bestVal + 1e-3) {
          bestVal = v;
          bestSwap = j;
        }
      }
      if (bestSwap >= 0) {
        team[bestSwap] = c;
        best = bestVal;
        improved = true;
      }
    }
    if (!improved) break;
  }
  const out = team.map((i) => pool[i]);
  return { team: out, estimate: estimateBloc(d, out, boss, taste, sims * 3, 7) };
}
