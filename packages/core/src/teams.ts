// Team suggestions for the daily events, from your own Pokémon, using the event engines (bloc.ts, candy.ts) and
// our matchup scores (scoring.ts). Everything runs on our own random numbers.
import { fittingTop, teamFits } from './forms.ts';
import { cleanStatus, fighter, simFight, type Fighter, type Member } from './battle.ts';
import { candyLevel, candyMult, candyPool, candyRank, candyRules, candyFoes } from './candy.ts';
import { scoreIn, type Matchup } from './scoring.ts';
import type { StatContext } from './stats.ts';
import type { GameData, Species, TypeKey } from './types.ts';
import { foeFighter, mulberry32 } from './underground.ts';

/** One of your Pokémon as a candidate: species, battle context (level, rank, shiny, taste) and its save uid. */
export interface Candidate {
  sp: Species;
  ctx: StatContext;
  key: string;
}

// ---------------------------------------------------------------- Candy Factory

export interface CandyFloorEstimate {
  /** Expected last floor cleared. */
  expected: number;
  /** Floor where half the runs have ended. */
  median: number;
  /** Chance to clear each 4-floor stretch (start floor → share). */
  stretches: { from: number; clear: number }[];
}

/**
 * Candy Factory run estimate. Every 5th floor is a camp (full heal), so each stretch of 4 fight floors is independent:
 * we simulate each stretch from full HP and chain the odds. Stretches before `skipBelow` are assumed cleared when the
 * stretch at `skipBelow` is cleared at least 98% of the time (they're far easier).
 * Random numbers don't depend on the team: sim `s` of a stretch always meets the same foes and starts the same fight
 * stream, so two teams are compared on the same draws and small gains aren't just noise.
 */
export function estimateCandyFloor(
  d: GameData,
  team: Fighter[],
  type: TypeKey,
  dexMax: number,
  sims = 24,
  skipBelow = 41,
): CandyFloorEstimate {
  const c = candyRules(d);
  const pool = candyPool(d, type, dexMax);
  const trainer = d.rules.battle.enemyDamage.trainer ?? 0.9;
  const cache = new Map<string, Fighter>();
  const foeAt = (sp: Species, floor: number) => {
    const key = `${sp.id}|${floor}`;
    let f = cache.get(key);
    if (!f)
      cache.set(key, (f = foeFighter(d, sp, { level: candyLevel(d, floor), rank: candyRank(d, floor), statMult: candyMult(d, floor) })));
    return f;
  };
  /** Distribution of fight floors cleared in the stretch starting at `from` (0..STEP-1). */
  const stretch = (from: number): number[] => {
    const n = c.STEP - 1;
    const dist = new Array(n + 1).fill(0);
    for (let s = 0; s < sims; s++) {
      const foeRand = mulberry32(4241 + from * 7919 + s * 104729);
      const fightRand = mulberry32(9173 + from * 6007 + s * 130363);
      const foes = Array.from({ length: n * c.SIZE }, () => pool[Math.floor(foeRand() * pool.length)]);
      const members: Member[] = team.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
      let cleared = 0,
        alive = true;
      for (let fl = from; fl < from + n && alive; fl++) {
        for (let i = 0; i < c.SIZE && alive; i++)
          alive = simFight(d, members, foeAt(foes[(fl - from) * c.SIZE + i], fl), trainer, fightRand).survived;
        if (alive) cleared++;
      }
      dist[cleared] += 1 / sims;
    }
    return dist;
  };
  const stretches: { from: number; clear: number }[] = [];
  let reach = 1,
    ended = 0,
    expected = 0,
    median = -1,
    from = 1;
  const first = stretch(skipBelow);
  if (first[c.STEP - 1] >= 0.98) from = skipBelow;
  for (; from < 400 && reach > 0.003; from += c.STEP) {
    const dist = from === skipBelow ? first : stretch(from);
    const clear = dist[c.STEP - 1];
    stretches.push({ from, clear });
    for (let k = 0; k < c.STEP - 1; k++) {
      const p = reach * dist[k];
      expected += p * (from - 1 + k);
      ended += p;
      if (median < 0 && ended >= 0.5) median = from - 1 + k;
    }
    reach *= clear;
  }
  expected += reach * (from - 1);
  if (median < 0) median = from - 1;
  return { expected, median, stretches };
}

/** Score of one candidate against the Candy Factory pool around `floor` (our matchup score, higher is better). */
export function candyScore(d: GameData, c: Candidate, type: TypeKey, floor: number, dexMax: number): number {
  const mu: Matchup = {
    key: `candy:${type}`,
    label: type,
    group: 'candy',
    foes: [[type]],
    foeMons: candyFoes(d, type, floor, dexMax),
    floor,
    dexMax,
  };
  return scoreIn(d, c.sp, mu, c.ctx).score;
}

export interface TeamSuggestion<E> {
  team: Candidate[];
  estimate: E;
}

/**
 * Best Candy Factory team: the top scorers against the pool around floor 75, then single swaps that raise the expected
 * floor. A swap found with the quick estimate is kept only if it still gains `minGain` floors with the steady one.
 * Team rules kept (`teamFits`: one Mega, one Arceus, one Kyurem…).
 */
export function suggestCandyTeam(
  d: GameData,
  pool: Candidate[],
  type: TypeKey,
  dexMax: number,
  onProgress?: (p: number) => void,
): TeamSuggestion<CandyFloorEstimate> {
  const size = candyRules(d).TEAM;
  // Cheap pre-filter: battle stat total (level, rank, shiny, taste) times the best type edge on the pool's type.
  const proxy = (c: Candidate) => {
    const f = fighter(d, c.sp, c.ctx);
    const st = f.stats;
    const edge = Math.max(
      ...c.sp.learn
        .filter(([lv]) => lv <= c.ctx.level)
        .map(([, k]) => d.moves[k])
        .filter(Boolean)
        .map((m) => (d.typeChart[m.type]?.[type] ?? 1) * (c.sp.types.includes(m.type) ? 1.5 : 1)),
      1,
    );
    return (f.hp + st.atk + st.def + st.spa + st.spd + st.spe) * Math.sqrt(edge);
  };
  const pre = pool
    .map((c) => ({ c, v: proxy(c) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 60)
    .map((x) => x.c);
  const scored = pre.map((c) => ({ c, s: candyScore(d, c, type, 75, dexMax) })).sort((a, b) => b.s - a.s);
  const top = fittingTop(
    d,
    scored.map((x) => x.c),
    size,
  );
  const short = [...top.team, ...top.bench.slice(0, 5)];
  const scoreOf = new Map(scored.map((x) => [x.c.key, x.s]));
  const fighters = new Map(short.map((c) => [c.key, fighter(d, c.sp, c.ctx)]));
  const est = (t: Candidate[], sims = 12) =>
    estimateCandyFloor(
      d,
      t.map((c) => fighters.get(c.key)!),
      type,
      dexMax,
      sims,
    );
  const minGain = 0.3,
    steadySims = 60;
  let team = top.team;
  let best = est(team).expected;
  let steady = est(team, steadySims).expected;
  const bench = short.slice(team.length);
  let done = 0;
  for (const b of bench) {
    let swap = -1,
      val = best;
    // Only the two lowest-scoring members are swap targets, to keep this fast.
    const weakest = team
      .map((c, j) => [scoreOf.get(c.key) ?? 0, j] as const)
      .sort((x, y) => x[0] - y[0])
      .slice(0, 2)
      .map(([, j]) => j);
    for (const j of weakest) {
      if (
        !teamFits(
          d,
          team.filter((_, i) => i !== j),
          b.sp,
        )
      )
        continue;
      const t2 = team.slice();
      t2[j] = b;
      const v = est(t2).expected;
      if (v > val + 0.3) {
        val = v;
        swap = j;
      }
    }
    if (swap >= 0) {
      const t2 = team.slice();
      t2[swap] = b;
      const v = est(t2, steadySims).expected;
      if (v > steady + minGain) {
        team = t2;
        best = val;
        steady = v;
      }
    }
    onProgress?.(++done / bench.length);
  }
  team = [...team];
  return { team, estimate: est(team, 40) };
}

// ---------------------------------------------------------------- Upgrades

export interface UpgradePick {
  /** The candidate after the upgrade. */
  after: Candidate;
  before: Candidate;
  /** Team member it replaces (key), or null when it's already in the team. */
  replaces: string | null;
  /** Gain in the event's measure (Pokéblock: steps; Candy Factory: floors). */
  gain: number;
  what: string;
}

/**
 * True when you already own the same species at Lv100 that's at least as strong as `c` would be at Lv100: same or
 * higher rank and shiny bonus, and no taste boost of `c` that the other lacks. Leveling `c` then gains nothing.
 */
export function outclassedAt100(c: Candidate, owned: Candidate[]): boolean {
  return owned.some(
    (o) =>
      o.key !== c.key &&
      o.sp.id === c.sp.id &&
      o.ctx.level >= 100 &&
      o.ctx.rank >= c.ctx.rank &&
      o.ctx.shinyBonus >= c.ctx.shinyBonus &&
      Object.entries(c.ctx.taste ?? {}).every(([k, v]) => (v ?? 1) <= (o.ctx.taste?.[k as keyof typeof c.ctx.taste] ?? 1)),
  );
}

export interface LevelUpOptions {
  /** Team slots tried for a Pokémon not in the team (default: all). */
  slots?: number[];
  /** Most picks returned. */
  top?: number;
  /** Least gain worth showing, in the measure's unit. */
  minGain?: number;
  /** A slower, steadier measure: a pick is kept only if it still gains `minGain` with it. */
  confirm?: (t: Candidate[]) => number;
}

/**
 * Level-ups worth doing for an event: each shortlisted Pokémon below Lv100 is tried at Lv100 (same rank), as itself
 * when already in the team, else in place of the members at `slots` (the weakest, to keep it fast), team rules
 * kept. Best gains first.
 */
export function levelUpPicks(
  d: GameData,
  team: Candidate[],
  measure: (t: Candidate[]) => number,
  shortlist: Candidate[],
  opts: LevelUpOptions = {},
): UpgradePick[] {
  const { slots = team.map((_, i) => i), top = 5, minGain = 0.005, confirm } = opts;
  const base = measure(team);
  const steadyBase = confirm?.(team) ?? 0;
  const picks: UpgradePick[] = [];
  for (const c of shortlist) {
    if (c.ctx.level >= 100) continue;
    const up: Candidate = { ...c, ctx: { ...c.ctx, level: 100 } };
    const at = team.findIndex((t) => t.key === c.key);
    let bestGain = 0,
      bestTeam: Candidate[] | null = null,
      replaces: string | null = null;
    if (at >= 0) {
      bestTeam = team.slice();
      bestTeam[at] = up;
      bestGain = measure(bestTeam) - base;
    } else {
      for (const j of slots) {
        if (
          !teamFits(
            d,
            team.filter((_, i) => i !== j),
            c.sp,
          )
        )
          continue;
        const t2 = team.slice();
        t2[j] = up;
        const g = measure(t2) - base;
        if (g > bestGain) {
          bestGain = g;
          bestTeam = t2;
          replaces = team[j].key;
        }
      }
    }
    if (bestGain < minGain || !bestTeam) continue;
    if (confirm) bestGain = confirm(bestTeam) - steadyBase;
    if (bestGain >= minGain) picks.push({ after: up, before: c, replaces, gain: bestGain, what: `Lv${c.ctx.level} → Lv100` });
  }
  return picks.sort((a, b) => b.gain - a.gain).slice(0, top);
}
