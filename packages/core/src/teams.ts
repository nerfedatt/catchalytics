// Team suggestions for the daily events, from your own Pokémon, using the event engines (bloc.ts, candy.ts) and
// our matchup scores (scoring.ts). Everything runs on our own random numbers.
import { fittingTop, teamFits } from './forms.ts';
import { battleEff, cleanStatus, fighter, fightKit, simTrainer, trainerSlots, type Fighter, type FightKit, type Member } from './battle.ts';
import { candyLevel, candyMult, candyPool, candyRank, candyRules, candyFoes } from './candy.ts';
import { scoreIn, type Matchup } from './scoring.ts';
import type { StatContext } from './stats.ts';
import type { GameData, Species, TypeKey } from './types.ts';
import { foeFighter, mulberry32 } from './underground.ts';

/** One of your Pokémon as a candidate: species, battle context (level, rank, shiny, taste) and its save uid. */
export interface Candidate {
  sp: Species;
  ctx: StatContext;
  /** A team takes one shiny and one normal Pokémon of a species. */
  shiny: boolean;
  key: string;
  /** Borrowed from a friend: one per team. */
  lent?: boolean;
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
  const g = candyChain(candyRules(d).STEP, skipBelow);
  let r = g.next();
  while (!r.done) r = g.next(candyStretchCounts(d, team, type, dexMax, r.value, 0, sims).map((x) => x / sims));
  return r.value;
}

/** What fights against a Candy Factory type share: the foes, and the kit that remembers matchups. */
interface CandyHall {
  key: string;
  pool: Species[];
  foeAt: (sp: Species, floor: number) => Fighter;
  kit: FightKit;
  /** The current sim's fight stream, drawn through `rand`. */
  stream: () => number;
  rand: () => number;
  /** Your fighters it has seen. */
  seen: Set<Fighter>;
}
const halls = new WeakMap<GameData, CandyHall>();
/** Most of your fighters a hall remembers before starting over, so a long session doesn't pile them up. */
const HALL_MAX = 400;

/** The hall for this type, kept between calls: a search plays the same Pokémon against the same foes over and over. */
function candyHall(d: GameData, type: TypeKey, dexMax: number, team: Fighter[]): CandyHall {
  const key = `${type}|${dexMax}`;
  let h = halls.get(d);
  if (!h || h.key !== key || h.seen.size > HALL_MAX) {
    const foes = new Map<Species, Fighter[]>();
    const rand = () => hall.stream();
    const hall: CandyHall = {
      key,
      pool: candyPool(d, type, dexMax),
      foeAt: (sp, floor) => {
        let of = foes.get(sp);
        if (!of) foes.set(sp, (of = []));
        return (of[floor] ??= foeFighter(d, sp, { level: candyLevel(d, floor), rank: candyRank(d, floor), statMult: candyMult(d, floor) }));
      },
      kit: fightKit(d, d.rules.battle.enemyDamage.trainer ?? 0.9, rand),
      stream: rand,
      rand,
      seen: new Set(),
    };
    halls.set(d, (h = hall));
  }
  for (const f of team) h.seen.add(f);
  return h;
}

/**
 * Sims `s0`..`s1 - 1` of the stretch starting at floor `from`, from full HP: how many cleared 0..STEP-1 fight floors.
 * Sim `s` always draws the same foes, double battles and fight stream, so a stretch's sims can be split over threads and summed.
 */
export function candyStretchCounts(
  d: GameData,
  team: Fighter[],
  type: TypeKey,
  dexMax: number,
  from: number,
  s0: number,
  s1: number,
): number[] {
  const c = candyRules(d);
  const hall = candyHall(d, type, dexMax, team);
  const { pool, kit, foeAt, rand } = hall;
  const n = c.STEP - 1;
  const counts = new Array<number>(n + 1).fill(0);
  for (let s = s0; s < s1; s++) {
    const foeRand = mulberry32(4241 + from * 7919 + s * 104729);
    hall.stream = mulberry32(9173 + from * 6007 + s * 130363);
    const foes = Array.from({ length: n * c.SIZE }, () => pool[Math.floor(foeRand() * pool.length)]);
    const slots = Array.from({ length: n }, () => trainerSlots(d, c.SIZE, foeRand));
    const members: Member[] = team.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
    let cleared = 0,
      alive = true;
    for (let fl = from; fl < from + n && alive; fl++) {
      const at = fl - from;
      const floorFoes = foes.slice(at * c.SIZE, (at + 1) * c.SIZE).map((sp) => foeAt(sp, fl));
      alive = simTrainer(d, kit, members, floorFoes, slots[at], rand);
      if (alive) cleared++;
    }
    counts[cleared]++;
  }
  return counts;
}

/** Chains stretch odds into a run estimate: yields the next stretch's start floor and takes its distribution back. */
function* candyChain(step: number, skipBelow: number): Generator<number, CandyFloorEstimate, number[]> {
  const stretches: { from: number; clear: number }[] = [];
  let reach = 1,
    ended = 0,
    expected = 0,
    median = -1,
    from = 1;
  const first = yield skipBelow;
  if (first[step - 1] >= 0.98) from = skipBelow;
  for (; from < 400 && reach > 0.003; from += step) {
    const dist = from === skipBelow ? first : yield from;
    const clear = dist[step - 1];
    stretches.push({ from, clear });
    for (let k = 0; k < step - 1; k++) {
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

/** A stretch to simulate for `candyEstimator`: all `sims` of the stretch from floor `from`. */
export interface CandyStretchJob {
  team: Candidate[];
  from: number;
  sims: number;
}
/** Runs stretch jobs (the web app spreads them over threads): per job, its counts as `candyStretchCounts` gives them. */
export type CandyStretchRunner = (jobs: CandyStretchJob[]) => Promise<number[][]>;
/** A Candy Factory run estimate (as `estimateCandyFloor`), computed by a runner. */
export type CandyEstimator = (team: Candidate[], sims: number, skipBelow?: number) => Promise<CandyFloorEstimate>;

/**
 * Collects calls made in one go (until the next macrotask) into one `run`: estimates started together, for instance
 * with `Promise.all`, reach the runner as one batch it can spread out.
 */
export function batched<J, R>(run: (jobs: J[]) => Promise<R[]>): (job: J) => Promise<R> {
  let queue: { job: J; ok: (r: R) => void; ko: (e: unknown) => void }[] = [];
  const flush = () => {
    const q = queue;
    queue = [];
    run(q.map((x) => x.job)).then(
      (r) => q.forEach((x, i) => x.ok(r[i])),
      (e) => q.forEach((x) => x.ko(e)),
    );
  };
  return (job) =>
    new Promise<R>((ok, ko) => {
      if (!queue.length) setTimeout(flush, 0);
      queue.push({ job, ok, ko });
    });
}

/** Candy Factory estimates through `run`: the same results as `estimateCandyFloor`, the stretches batched across calls. */
export function candyEstimator(d: GameData, run: CandyStretchRunner): CandyEstimator {
  const step = candyRules(d).STEP;
  const stretch = batched(run);
  return async (team, sims, skipBelow = 41) => {
    const g = candyChain(step, skipBelow);
    let r = g.next();
    while (!r.done) r = g.next((await stretch({ team, from: r.value, sims })).map((x) => x / sims));
    return r.value;
  };
}

/** A runner on this thread, for scripts and tests. */
export function localCandyRunner(d: GameData, type: TypeKey, dexMax: number): CandyStretchRunner {
  const fighters = new Map<Candidate, Fighter>();
  const of = (c: Candidate) => {
    let f = fighters.get(c);
    if (!f) fighters.set(c, (f = fighter(d, c.sp, c.ctx)));
    return f;
  };
  return async (jobs) => jobs.map((j) => candyStretchCounts(d, j.team.map(of), type, dexMax, j.from, 0, j.sims));
}

/** Score of one candidate against the Candy Factory pool around `floor` (our matchup score, higher is better). */
export function candyScore(d: GameData, c: Candidate, type: TypeKey, floor: number, dexMax: number): number {
  return scoreIn(d, c.sp, candyMatchup(d, type, floor, dexMax), c.ctx).score;
}

/** `candyScore` for a whole list: the foes are set up once. */
export function candyScores(d: GameData, list: Candidate[], type: TypeKey, floor: number, dexMax: number): number[] {
  const mu = candyMatchup(d, type, floor, dexMax);
  return list.map((c) => scoreIn(d, c.sp, mu, c.ctx).score);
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
  const scores = candyScores(d, pre, type, 75, dexMax);
  return pre.map((c, i) => ({ c, s: scores[i] })).sort((a, b) => b.s - a.s);
}

/** Sims behind the numbers shown: with 40, a run estimate could be off by half a floor. */
const CANDY_FINAL_SIMS = 160;

/** The last stretches a team always clears need no sims: where to start so that only the floors that matter are run. */
function candySkip(e: CandyFloorEstimate): number {
  const lead = e.stretches.findIndex((s) => s.clear < 0.99);
  return Math.max(41, e.stretches[(lead < 0 ? e.stretches.length : lead) - 2]?.from ?? 41);
}

/** The estimate to show for a Candy Factory team. Every team shown goes through it, so the numbers compare. */
export async function candyFinal(team: Candidate[], est: CandyEstimator): Promise<CandyFloorEstimate> {
  return est(team, CANDY_FINAL_SIMS, candySkip(await est(team, 12)));
}

/**
 * Best Candy Factory team, never worse than `current` (your team in the game) when the pool can field it.
 * Starting points: the top scorers against the pool around floor 75, `current`, and the top scorers without a member
 * that keeps good ones out (White Kyurem bars both Reshiram and Black Kyurem: one swap at a time never gets there).
 * From the best two, each round tries the bench in place of the lowest-scoring members with the quick estimate, checks
 * the best few with the steady one, and keeps the best that still gains `minGain` floors; rounds go on until none does.
 * Team rules kept (`teamFits`: one per species and shininess, one Mega, one Arceus…).
 */
export async function suggestCandyTeam(
  d: GameData,
  pool: Candidate[],
  type: TypeKey,
  dexMax: number,
  est: CandyEstimator,
  current: Candidate[] = [],
): Promise<TeamSuggestion<CandyFloorEstimate>> {
  const size = candyRules(d).TEAM;
  const scored = candyBench(d, pool, type, dexMax);
  const ranked = scored.map((x) => x.c);
  const scoreOf = new Map(scored.map((x) => [x.c.key, x.s]));
  const top = fittingTop(d, ranked, size).team;
  const without = (t: Candidate[], j: number) => t.filter((_, i) => i !== j);

  // Your current team as the pool weighs it (Lv100 with level-ups…), when the pool can field all of it.
  const byKey = new Map(pool.map((c) => [c.key, c]));
  const mine = current.map((c) => byKey.get(c.key)).filter((c): c is Candidate => !!c);
  const fieldable = mine.length === size && mine.every((c, i) => teamFits(d, without(mine, i), c));
  const blockers = top.filter((m, j) =>
    ranked.slice(0, size + 4).some((c) => !top.includes(c) && !teamFits(d, top, c) && teamFits(d, without(top, j), c)),
  );
  const starts = [
    top,
    ...(fieldable ? [mine] : []),
    ...blockers.slice(0, 3).map(
      (m) =>
        fittingTop(
          d,
          ranked.filter((c) => c !== m),
          size,
        ).team,
    ),
  ];

  const skip = candySkip(await est(top, 12));
  const quick = (t: Candidate[]) => est(t, 12, skip).then((e) => e.expected);
  const steadyOf = (t: Candidate[]) => est(t, 60, skip).then((e) => e.expected);
  const minGain = 0.3;
  const climb = async (start: Candidate[], startValue: number): Promise<Candidate[]> => {
    let team = start,
      steady = startValue,
      best = await quick(team);
    for (;;) {
      const bench = ranked.filter((c) => !team.includes(c)).slice(0, 8);
      // Only the lowest-scoring members are swap targets, to keep this fast.
      const weakest = team
        .map((c, j) => [scoreOf.get(c.key) ?? 0, j] as const)
        .sort((x, y) => x[0] - y[0])
        .slice(0, 3)
        .map(([, j]) => j);
      const trials = bench.flatMap((b) =>
        weakest.filter((j) => teamFits(d, without(team, j), b)).map((j) => team.map((c, i) => (i === j ? b : c))),
      );
      const quickVals = await Promise.all(trials.map(quick));
      const hopeful = trials
        .map((t, i) => ({ t, v: quickVals[i] }))
        .filter((x) => x.v > best + minGain)
        .sort((x, y) => y.v - x.v)
        .slice(0, 3);
      if (!hopeful.length) return team;
      const steadyVals = await Promise.all(hopeful.map((x) => steadyOf(x.t)));
      const k = steadyVals.indexOf(Math.max(...steadyVals));
      if (steadyVals[k] <= steady + minGain) return team;
      ({ t: team, v: best } = hopeful[k]);
      steady = steadyVals[k];
    }
  };
  const startVals = await Promise.all(starts.map(steadyOf));
  const best = starts
    .map((t, i) => ({ t, v: startVals[i] }))
    .sort((x, y) => y.v - x.v)
    .slice(0, 2);
  const found = await Promise.all(best.map((x) => climb(x.t, x.v)));
  // Your team first: it's kept on a tie.
  const last = [...(fieldable ? [mine] : []), ...found];
  const finals = await Promise.all(last.map((t) => candyFinal(t, est)));
  let k = 0;
  finals.forEach((e, i) => {
    if (e.expected > finals[k].expected + (fieldable && k === 0 ? 0.1 : 0)) k = i;
  });
  return { team: [...last[k]], estimate: finals[k] };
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
export async function candyMargins(
  d: GameData,
  team: Candidate[],
  alts: Candidate[],
  est: CandyEstimator,
  sims = 16,
  tries = 3,
): Promise<{ base: number; margins: SlotMargin[] }> {
  // Start where the team still clears every stretch (an alternative that can't falls back to floor 1 by itself).
  const first = (await est(team, sims)).stretches;
  const lead = first.findIndex((s) => s.clear < 0.99);
  const skip = Math.max(41, first[(lead < 0 ? first.length : lead) - 1]?.from ?? 41);
  const value = (t: Candidate[]) => est(t, sims, skip).then((e) => e.expected);
  const inTeam = new Set(team.map((c) => c.key));
  const slotAlts = team.map((_, i) => {
    const rest = team.filter((__, j) => j !== i);
    return alts.filter((a) => !inTeam.has(a.key) && teamFits(d, rest, a)).slice(0, tries);
  });
  const [base, ...vals] = await Promise.all([
    value(team),
    ...slotAlts.flatMap((list, i) => list.map((c) => value(team.map((m, j) => (j === i ? c : m))))),
  ]);
  let at = 0;
  const margins = slotAlts.map((list): SlotMargin => {
    let alt: Candidate | null = null,
      v = -Infinity;
    for (const c of list) {
      const x = vals[at++];
      if (x > v) [alt, v] = [c, x];
    }
    return alt ? { alt: alt.key, value: v, delta: base - v } : { alt: null, value: base, delta: 0 };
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
  confirm?: (t: Candidate[]) => Promise<number>;
}

/**
 * Level-ups worth doing for an event: each shortlisted Pokémon below Lv100 is tried at Lv100 (same rank), as itself
 * when already in the team, else in place of the members at `slots` (the weakest, to keep it fast), team rules
 * kept. Best gains first.
 */
export async function levelUpPicks(
  d: GameData,
  team: Candidate[],
  measure: (t: Candidate[]) => Promise<number>,
  shortlist: Candidate[],
  opts: LevelUpOptions = {},
): Promise<UpgradePick[]> {
  const { slots = team.map((_, i) => i), top = 5, minGain = 0.005, confirm } = opts;
  // Every trial at once, so a runner can spread them out.
  const tries = shortlist
    .filter((c) => c.ctx.level < 100)
    .map((c) => {
      const up: Candidate = { ...c, ctx: { ...c.ctx, level: 100 } };
      const at = team.findIndex((t) => t.key === c.key);
      const swaps =
        at >= 0
          ? [{ j: at, replaces: null as string | null }]
          : slots
              .filter((j) =>
                teamFits(
                  d,
                  team.filter((_, i) => i !== j),
                  c,
                ),
              )
              .map((j) => ({ j, replaces: team[j].key as string | null }));
      return { c, up, swaps: swaps.map((x) => ({ ...x, t: team.map((m, i) => (i === x.j ? up : m)) })) };
    });
  const [base, steadyBase, ...vals] = await Promise.all([
    measure(team),
    confirm?.(team) ?? 0,
    ...tries.flatMap((x) => x.swaps.map((w) => measure(w.t))),
  ]);
  let at = 0;
  const found = tries.flatMap((x) => {
    let bestGain = 0,
      best: (typeof x.swaps)[number] | null = null;
    for (const w of x.swaps) {
      const g = vals[at++] - base;
      if (g > bestGain || (w.replaces === null && !best)) [bestGain, best] = [g, w];
    }
    return best && bestGain >= minGain ? [{ ...x, gain: bestGain, w: best }] : [];
  });
  const steady = confirm ? await Promise.all(found.map((x) => confirm(x.w.t))) : null;
  return found
    .map((x, i): UpgradePick => ({
      after: x.up,
      before: x.c,
      replaces: x.w.replaces,
      gain: steady ? steady[i] - steadyBase : x.gain,
      what: `Lv${x.c.ctx.level} → Lv100`,
    }))
    .filter((p) => p.gain >= minGain)
    .sort((p, q) => q.gain - p.gain)
    .slice(0, top);
}
