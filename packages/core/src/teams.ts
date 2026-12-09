// Team suggestions for the daily events, from your own Pokémon, using the event engines (bloc.ts, candy.ts) and
// our matchup scores (scoring.ts). Everything runs on our own random numbers.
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
  const rand = mulberry32(4241 + team.reduce((s, f) => s + f.sp.id * 31 + f.stats.atk, 0));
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
      const members: Member[] = team.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
      let cleared = 0,
        alive = true;
      for (let fl = from; fl < from + n && alive; fl++) {
        for (let i = 0; i < c.SIZE && alive; i++)
          alive = simFight(d, members, foeAt(pool[Math.floor(rand() * pool.length)], fl), trainer, rand).survived;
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

/** Best Candy Factory team: the top scorers against the pool around floor 75, then single swaps that raise the expected floor. */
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
  const short = scored.slice(0, size + 5).map((x) => x.c);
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
  let team = short.slice(0, size);
  let best = est(team).expected;
  const bench = short.slice(size);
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
      const t2 = team.slice();
      t2[j] = b;
      const v = est(t2).expected;
      if (v > val + 0.3) {
        val = v;
        swap = j;
      }
    }
    if (swap >= 0) {
      team[swap] = b;
      best = val;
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
 * Level-ups worth doing for an event: each shortlisted Pokémon below Lv100 is tried at Lv100 (same rank), as itself
 * when already in the team, else in place of the members at `slots` (the weakest, to keep it fast). Best gains first.
 */
export function levelUpPicks(
  team: Candidate[],
  measure: (t: Candidate[]) => number,
  shortlist: Candidate[],
  slots: number[] = team.map((_, i) => i),
  top = 5,
): UpgradePick[] {
  const base = measure(team);
  const picks: UpgradePick[] = [];
  for (const c of shortlist) {
    if (c.ctx.level >= 100) continue;
    const up: Candidate = { ...c, ctx: { ...c.ctx, level: 100 } };
    const at = team.findIndex((t) => t.key === c.key);
    let bestGain = 0,
      replaces: string | null = null;
    if (at >= 0) {
      const t2 = team.slice();
      t2[at] = up;
      bestGain = measure(t2) - base;
    } else {
      for (const j of slots) {
        const t2 = team.slice();
        t2[j] = up;
        const g = measure(t2) - base;
        if (g > bestGain) {
          bestGain = g;
          replaces = team[j].key;
        }
      }
    }
    if (bestGain >= 0.005) picks.push({ after: up, before: c, replaces, gain: bestGain, what: `Lv${c.ctx.level} → Lv100` });
  }
  return picks.sort((a, b) => b.gain - a.gain).slice(0, top);
}
