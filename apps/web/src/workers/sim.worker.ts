// Heavy event simulations off the main thread: team suggestions, current-team estimates and level-up picks. The many
// small estimates inside them go to the helper threads through the page (composables/pool.ts), so they run in parallel.
import {
  allSpecies,
  batched,
  candyBench,
  candyMargins,
  candyReasons,
  candyScore,
  chapterActions,
  candyEstimator,
  fighter,
  levelUpPicks,
  estimateLegend,
  legendRoles,
  outclassedAt100,
  planLegend,
  suggestBlocTeam,
  suggestCandyTeam,
  type BlocEstimate,
  type Candidate,
  type CandyStretchRunner,
  type GameData,
  type LegendMember,
  type LegendSetup,
  type StatContext,
  type TypeKey,
} from '@pokecatch/core';
import type { HelperJob } from './jobs.ts';
import type { SimRequest, SimResponse, WireCandidate, WireLegendSetup } from './simTypes.ts';

let data: GameData | null = null;
/** Helper threads the page may run. */
let threads = 1;

let jobSeq = 0;
const waiting = new Map<number, { ok: (r: unknown[]) => void; ko: (e: Error) => void }>();
/** Runs jobs on the page's helper threads. */
const helperJobs = (jobs: HelperJob[]) =>
  new Promise<unknown[]>((ok, ko) => {
    const jid = ++jobSeq;
    waiting.set(jid, { ok, ko });
    self.postMessage({ jid, jobs });
  });
const helperJob = batched(helperJobs);

/** Candy Factory stretches on the helper threads, each split into slices of sims (about 3 per thread in all). */
function candyRunner(type: string, dexMax: number): CandyStretchRunner {
  return async (list) => {
    const total = list.reduce((n, j) => n + j.sims, 0);
    const chunk = Math.max(2, Math.ceil(total / (3 * threads)));
    const parts = list.flatMap((j, k) => {
      const out: { k: number; job: HelperJob }[] = [];
      for (let s0 = 0; s0 < j.sims; s0 += chunk)
        out.push({
          k,
          job: { kind: 'candyStretch', team: j.team.map(wire), type, dexMax, from: j.from, s0, s1: Math.min(j.sims, s0 + chunk) },
        });
      return out;
    });
    const res = (await helperJobs(parts.map((p) => p.job))) as number[][];
    const sums = list.map(() => [] as number[]);
    parts.forEach((p, i) => res[i].forEach((v, x) => (sums[p.k][x] = (sums[p.k][x] ?? 0) + v)));
    return sums;
  };
}
const byId = () => new Map(allSpecies(data!).map((s) => [s.id, s]));

function hydrate(list: WireCandidate[]): Candidate[] {
  const m = byId();
  return list.filter((c) => m.has(c.id)).map((c) => ({ sp: m.get(c.id)!, ctx: c.ctx as StatContext, key: c.key }));
}
const wire = (c: Candidate): WireCandidate => ({ id: c.sp.id, ctx: c.ctx, key: c.key });

function legendSetup(d: GameData, s: WireLegendSetup): LegendSetup {
  const zone = d.rules.legend?.zones.find((z) => z.id === s.zone);
  if (!zone) throw new Error(`Unknown legend zone ${s.zone}`);
  return { zone, foe: s.foe, tier: s.tier, weather: s.weather, night: s.night };
}

/** A hand-edited team, scored with the same runs and seed as the planner's final estimates. */
function runLegendCheck(d: GameData, req: Extract<SimRequest, { kind: 'legendCheck' }>): SimResponse {
  const setup = legendSetup(d, req.setup);
  const shiny = new Set(req.team.filter((c) => c.shiny).map((c) => c.key));
  const team: LegendMember[] = hydrate(req.team).map((c) => ({ ...c, shiny: shiny.has(c.key) }));
  const estimate = estimateLegend(d, setup, team, 400, 11);
  return { kind: 'legendCheck', estimate, roles: legendRoles(d, setup, team, estimate) };
}

function runLegend(d: GameData, req: Extract<SimRequest, { kind: 'legend' }>): SimResponse {
  const setup = legendSetup(d, req.setup);
  const shiny = new Set([...req.pool, ...req.current].filter((c) => c.shiny).map((c) => c.key));
  const toMember = (list: WireCandidate[]): LegendMember[] => hydrate(list).map((c) => ({ ...c, shiny: shiny.has(c.key) }));
  const cur = toMember(req.current);
  const plan = planLegend(d, setup, toMember(req.pool), cur);
  const back = (t: LegendMember[]): WireCandidate[] => t.map((m) => ({ ...wire(m), ...(m.shiny ? { shiny: true } : {}) }));
  return {
    kind: 'legend',
    team: back(plan.team),
    estimate: plan.estimate,
    roles: legendRoles(d, setup, plan.team, plan.estimate),
    margins: plan.margins.map((m) => ({ alt: m.alt?.key ?? null, win: m.win, delta: m.delta })),
    game: back(plan.game),
    gameEstimate: plan.gameEstimate,
    current: plan.current,
    currentRoles: plan.current ? legendRoles(d, setup, cur, plan.current) : null,
  };
}

async function run(req: SimRequest): Promise<SimResponse> {
  const d = data!;
  if (req.kind === 'legend') return runLegend(d, req);
  if (req.kind === 'legendCheck') return runLegendCheck(d, req);
  // Same sims and seed as suggestBlocTeam's and suggestCandyTeam's final estimates, so the numbers compare.
  if (req.kind === 'blocCheck')
    return {
      kind: 'blocCheck',
      estimate: (await helperJob({ kind: 'bloc', team: req.team, boss: req.boss, taste: req.taste, sims: 72, seed: 7 })) as BlocEstimate,
    };
  if (req.kind === 'candyCheck')
    return { kind: 'candyCheck', estimate: await candyEstimator(d, candyRunner(req.type as TypeKey, req.dexMax))(hydrate(req.team), 40) };
  if (req.kind === 'lap')
    return {
      kind: 'lap',
      actions: chapterActions(
        d,
        hydrate(req.team).map((c) => fighter(d, c.sp, c.ctx)),
      ),
    };
  if (req.kind === 'candyWhy') {
    const type = req.type as TypeKey;
    const team = hydrate(req.team),
      current = hydrate(req.current);
    const bench = candyBench(d, hydrate(req.pool), type, req.dexMax).map((x) => x.c);
    // The current team's alternatives: the suggestion's picks first, so "why not" names what replaces it.
    const inCurrent = new Set(current.map((c) => c.key));
    const curAlts = [...team.filter((c) => !inCurrent.has(c.key)), ...bench];
    const est = candyEstimator(d, candyRunner(type, req.dexMax));
    const [margins, currentMargins] = await Promise.all([
      candyMargins(d, team, bench, est),
      current.length ? candyMargins(d, current, curAlts, est) : null,
    ]);
    return {
      kind: 'candyWhy',
      reasons: candyReasons(d, team, type, req.dexMax),
      margins: margins.margins,
      currentReasons: current.length ? candyReasons(d, current, type, req.dexMax) : [],
      currentMargins: currentMargins?.margins ?? [],
    };
  }
  if (req.kind === 'bloc') {
    const pool = hydrate(req.pool);
    const boss = byId().get(req.boss)!;
    const sug = suggestBlocTeam(d, pool, boss, req.taste);
    const current = hydrate(req.current);
    const bloc = (t: Candidate[], sims: number, seed: number) =>
      helperJob({ kind: 'bloc', team: t.map(wire), boss: req.boss, taste: req.taste, sims, seed }) as Promise<BlocEstimate>;
    const curP = current.length ? bloc(current, 120, 7) : null;
    const hereP =
      current.length && req.place
        ? (helperJob({
            kind: 'bloc',
            team: current.map(wire),
            boss: req.boss,
            taste: req.taste,
            sims: 120,
            seed: 7,
            place: req.place,
          }) as Promise<BlocEstimate>)
        : null;
    // Level-up picks: the 12 strongest under Lv100 (solo damage at Lv100), tried in place of the 3 weakest members.
    // Skipped when you already own the same species at Lv100 that's at least as strong.
    const low = pool.filter((c) => c.ctx.level < 100 && !outclassedAt100(c, pool));
    const solo = await Promise.all(low.map((c) => bloc([{ ...c, ctx: { ...c.ctx, level: 100 } }], 3, 1)));
    const under = low
      .map((c, i) => ({ c, v: solo[i].dmg }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 12)
      .map((x) => x.c);
    const weakest = sug.estimate.dmgBy
      .map((v, i) => [v, i] as const)
      .sort((a, b) => a[0] - b[0])
      .slice(0, 3)
      .map(([, i]) => i);
    const picks = await levelUpPicks(d, sug.team, (t) => bloc(t, 16, 11).then((e) => e.progress), under, {
      slots: weakest,
      confirm: (t) => bloc(t, 64, 11).then((e) => e.progress),
    });
    return {
      kind: 'bloc',
      team: sug.team.map(wire),
      estimate: sug.estimate,
      current: await curP,
      here: await hereP,
      picks: picks.map((p) => ({ after: wire(p.after), replaces: p.replaces, gain: p.gain, what: p.what })),
    };
  }
  const pool = hydrate(req.pool);
  const type = req.type as TypeKey;
  const est = candyEstimator(d, candyRunner(type, req.dexMax));
  const current = hydrate(req.current);
  // The suggestion and the current team's estimate side by side.
  const [sug, cur] = await Promise.all([suggestCandyTeam(d, pool, type, req.dexMax, est), current.length ? est(current, 40) : null]);
  const scoreAt100 = (c: Candidate) => candyScore(d, { ...c, ctx: { ...c.ctx, level: 100 } }, type, 75, req.dexMax);
  const under = pool
    .filter((c) => c.ctx.level < 100 && !outclassedAt100(c, pool))
    .map((c) => ({ c, v: scoreAt100(c) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 8)
    .map((x) => x.c);
  const scores = sug.team.map((c) => candyScore(d, c, type, 75, req.dexMax));
  const order = pool
    .map((c) => ({ k: c.key, v: candyScore(d, c, type, 75, req.dexMax) }))
    .sort((a, b) => b.v - a.v)
    .map((x) => x.k);
  const weakest = scores
    .map((v, i) => [v, i] as const)
    .sort((a, b) => a[0] - b[0])
    .slice(0, 2)
    .map(([, i]) => i);
  // Quick 12-sim pass, then a 100-sim check: a pick must still gain 0.25 floors.
  const picks = await levelUpPicks(d, sug.team, (t) => est(t, 12).then((e) => e.expected), under, {
    slots: weakest,
    minGain: 0.25,
    confirm: (t) => est(t, 100).then((e) => e.expected),
  });
  return {
    kind: 'candy',
    team: sug.team.map(wire),
    estimate: sug.estimate,
    current: cur,
    picks: picks.map((p) => ({ after: wire(p.after), replaces: p.replaces, gain: p.gain, what: p.what })),
    order,
  };
}

self.onmessage = (
  e: MessageEvent<{ id?: number; init?: GameData; threads?: number; req?: SimRequest; jid?: number; results?: unknown[]; error?: string }>,
) => {
  const { id, init, req, jid } = e.data;
  if (jid != null) {
    const w = waiting.get(jid);
    waiting.delete(jid);
    if (e.data.error != null) w?.ko(new Error(e.data.error));
    else w?.ok(e.data.results!);
    return;
  }
  if (init) {
    data = init;
    threads = e.data.threads ?? 1;
    return;
  }
  // Requests run side by side: each waits on the helper threads, not on the others.
  run(req!).then(
    (res) => self.postMessage({ id, res }),
    (err: Error) => self.postMessage({ id, error: err.message }),
  );
};
