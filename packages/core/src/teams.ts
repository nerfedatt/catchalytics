// Team suggestions for the daily events, from your own Pokémon, using the event engines (bloc.ts, candy.ts) and
// our matchup scores (scoring.ts). Everything runs on our own random numbers.
import { fittingTop, teamFits } from './forms.ts';
import { battleEff, cleanStatus, fighter, simFight, type Fighter, type Member } from './battle.ts';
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
  return scoreIn(d, c.sp, candyMatchup(d, type, floor, dexMax), c.ctx).score;
}

/** The Candy Factory foe pool around `floor` as a matchup (their level, rank and strength there). */
export function candyMatchup(d: GameData, type: TypeKey, floor: number, dexMax: number): Matchup {
  return { key: `candy:${type}`, label: type, group: 'candy', foes: [[type]], foeMons: candyFoes(d, type, floor, dexMax), floor, dexMax };
}

export interface TeamSuggestion<E> {
  team: Candidate[];
  estimate: E;
}

/**
 * Your Pokémon ranked for a Candy Factory type: our matchup score around floor 75, best first. A cheap pre-filter (battle
 * stat total times the best type edge) keeps the `keep` likeliest before the costly scoring.
 */
export function candyBench(d: GameData, pool: Candidate[], type: TypeKey, dexMax: number, keep = 60): { c: Candidate; s: number }[] {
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
    .slice(0, keep)
    .map((x) => x.c);
  return pre.map((c) => ({ c, s: candyScore(d, c, type, 75, dexMax) })).sort((a, b) => b.s - a.s);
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
  const scored = candyBench(d, pool, type, dexMax);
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

/** One reason on a team card: a short label, its explanation on hover, and whether it speaks for or against the pick. */
export interface TeamReason {
  label: string;
  tip: string;
  tone: 'good' | 'warn' | 'info';
}

/** What a member is worth: the expected floor with its best alternative in its slot instead, and the floors that costs. */
export interface SlotMargin {
  /** The best alternative's key, or null when none fits the team rules. */
  alt: string | null;
  /** Expected last floor with the alternative in this slot. */
  value: number;
  /** Floors lost by the swap: negative when the alternative does better. */
  delta: number;
}

/**
 * Each member's margin: for every slot, the first `tries` alternatives that fit the team rules take its place and the
 * best of them is kept. Every estimate meets the same foes and fight draws, so a small gap is the team, not noise.
 */
export function candyMargins(
  d: GameData,
  team: Candidate[],
  alts: Candidate[],
  type: TypeKey,
  dexMax: number,
  sims = 16,
  tries = 3,
): { base: number; margins: SlotMargin[] } {
  const fighters = new Map<string, Fighter>();
  const f = (c: Candidate) => {
    let x = fighters.get(c.key);
    if (!x) fighters.set(c.key, (x = fighter(d, c.sp, c.ctx)));
    return x;
  };
  // Start where the team still clears every stretch (an alternative that can't falls back to floor 1 by itself).
  const first = estimateCandyFloor(d, team.map(f), type, dexMax, sims).stretches;
  const lead = first.findIndex((s) => s.clear < 0.99);
  const skip = Math.max(41, first[(lead < 0 ? first.length : lead) - 1]?.from ?? 41);
  const est = (t: Candidate[]) => estimateCandyFloor(d, t.map(f), type, dexMax, sims, skip).expected;
  const base = est(team);
  const inTeam = new Set(team.map((c) => c.key));
  const margins = team.map((_, i): SlotMargin => {
    const rest = team.filter((__, j) => j !== i);
    let alt: Candidate | null = null,
      value = -Infinity;
    for (const c of alts.filter((a) => !inTeam.has(a.key) && teamFits(d, rest, a.sp)).slice(0, tries)) {
      const t2 = team.slice();
      t2[i] = c;
      const v = est(t2);
      if (v > value) [alt, value] = [c, v];
    }
    return alt ? { alt: alt.key, value, delta: base - value } : { alt: null, value: base, delta: 0 };
  });
  return { base, margins };
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

/**
 * Why each member fits a Candy Factory type, from our duels against the whole foe pool around `floor`: who hits
 * hardest and lasts longest in the team, super effective or resisted attacks, the foes that hit it hard (each foe picks
 * its best move against it, so a type immunity only stops that one type), and a level below 100 (every level under
 * the foes' costs ×1.06 on damage dealt and taken).
 */
export function candyReasons(d: GameData, team: Candidate[], type: TypeKey, dexMax: number, floor = 75): TeamReason[][] {
  const mu = candyMatchup(d, type, floor, dexMax);
  const det = team.map((c) => scoreIn(d, c.sp, mu, c.ctx));
  const topOff = Math.max(...det.map((x) => x.offense)),
    topBulk = Math.max(...det.map((x) => x.bulk));
  const name = (id?: number) => d.species.find((s) => s.id === id)?.name ?? '?';
  const moveName = (k: string | null) => (k ? (d.moves[k]?.name ?? k) : '–');
  return team.map((c, i) => {
    const x = det[i];
    const n = x.perFoe.length || 1;
    const out: TeamReason[] = [];
    if (x.offense === topOff)
      out.push({
        label: 'Hardest hitter',
        tip: `Best damage in this team against the ${cap(type)} foes (${moveName(x.bestMove)})`,
        tone: 'good',
      });
    if (x.bulk === topBulk) out.push({ label: 'Bulkiest', tip: `Lasts longest in this team against the foes' best moves`, tone: 'good' });
    const myEff = x.perFoe.map((p) => (p.move && d.moves[p.move] ? battleEff(d, d.moves[p.move].type, p.foe) : 1));
    const se = myEff.filter((e) => e >= 2).length,
      res = myEff.filter((e) => e < 1).length;
    if (se / n >= 0.4)
      out.push({
        label: 'Super effective',
        tip: `Its moves hit ${se} of ${n} foes ×2 or more (mostly ${moveName(x.bestMove)})`,
        tone: 'good',
      });
    else if (res / n >= 0.5) out.push({ label: 'Resisted', tip: `${res} of ${n} foes resist its best move against them`, tone: 'warn' });
    const hits = x.perFoe
      .map((p) => {
        const m = p.foeMove ? d.moves[p.foeMove] : undefined;
        return { p, m, e: m && m.power > 0 ? battleEff(d, m.type, c.sp.types) : 1 };
      })
      .filter((h) => h.m && h.e >= 2)
      .sort((a, b) => b.e - a.e);
    const list = hits
      .slice(0, 5)
      .map((h) => `${name(h.p.foeId)} (${h.m!.name} ×${h.e})`)
      .join(', ');
    const dayEff = battleEff(d, type, c.sp.types);
    if (dayEff < 1)
      out.push({
        label: dayEff === 0 ? `Immune: ${cap(type)}` : `Resists ${cap(type)}`,
        tip: `${cap(type)} moves ${dayEff === 0 ? "can't touch it" : `only hit it ×${dayEff}`}, but each foe picks its best move against it: ${
          hits.length ? `${hits.length} of ${n} still hit it ×2 or more` : 'none has a super effective one'
        }`,
        tone: hits.length / n >= 0.15 ? 'info' : 'good',
      });
    const worst = hits[0]?.e ?? 0;
    if (hits.length / n >= 0.15 || worst >= 4)
      out.push({
        label: `Weak to ${hits.length} foe${hits.length > 1 ? 's' : ''}`,
        tip: `Hit ×2 or more by ${hits.length} of ${n} foes: ${list}`,
        tone: 'warn',
      });
    if (c.ctx.level < 100)
      out.push({
        label: `Lv${c.ctx.level}`,
        tip: `Foes here are Lv${candyLevel(d, floor)}: every level below theirs costs ×${d.rules.battle.levelGap} on damage dealt and on damage taken`,
        tone: 'warn',
      });
    return out;
  });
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
