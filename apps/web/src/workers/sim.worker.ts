// Heavy event simulations off the main thread: team suggestions, current-team estimates and level-up picks. This thread
// only coordinates: the searches and estimates go to the helper threads through the page (composables/pool.ts), so they
// run in parallel and one long search never holds up the other pages' requests.
import {
  allSpecies,
  batched,
  candyBench,
  candyMargins,
  candyReasons,
  chapterActions,
  candyEstimator,
  candyFinal,
  fighter,
  levelUpPicks,
  outclassedAt100,
  suggestCandyTeam,
  type BlocEstimate,
  type Candidate,
  type CandyStretchRunner,
  type GameData,
  type StatContext,
  type TypeKey,
  type UpgradePick,
} from '@pokecatch/core';
import { slice, type BlocTeamResult, type HelperJob } from './jobs.ts';
import type { SimRequest, SimResponse, WireCandidate, WirePick } from './simTypes.ts';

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
    const chunk = Math.max(4, Math.ceil(total / (3 * threads)));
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
/** Candy Factory scores around floor 75, over the helper threads. */
async function candyScoresOf(list: Candidate[], type: string, dexMax: number): Promise<number[]> {
  const parts = Math.max(1, Math.min(threads, Math.ceil(list.length / 20)));
  const jobs = Array.from({ length: parts }, (_, i): HelperJob => ({
    kind: 'candyScores',
    list: slice(list, i, parts).map(wire),
    type,
    dexMax,
  }));
  return ((await helperJobs(jobs)) as number[][]).flat();
}
/** The places of the `n` lowest values. */
const lowest = (values: number[], n: number) =>
  values
    .map((v, i) => [v, i] as const)
    .sort((a, b) => a[0] - b[0])
    .slice(0, n)
    .map(([, i]) => i);
const wirePicks = (picks: UpgradePick[]): WirePick[] =>
  picks.map((p) => ({ after: wire(p.after), replaces: p.replaces, gain: p.gain, what: p.what }));
const byId = () => new Map(allSpecies(data!).map((s) => [s.id, s]));

function hydrate(list: WireCandidate[]): Candidate[] {
  const m = byId();
  return list.filter((c) => m.has(c.id)).map((c) => ({ sp: m.get(c.id)!, ctx: c.ctx as StatContext, shiny: !!c.shiny, key: c.key }));
}
const wire = (c: Candidate): WireCandidate => ({
  id: c.sp.id,
  ctx: c.ctx,
  key: c.key,
  ...(c.shiny ? { shiny: true } : {}),
});

async function run(req: SimRequest): Promise<SimResponse> {
  const d = data!;
  if (req.kind === 'legend' || req.kind === 'legendCheck') return (await helperJob({ kind: 'legend', req })) as SimResponse;
  // Same sims and seed as suggestBlocTeam's and suggestCandyTeam's final estimates, so the numbers compare.
  if (req.kind === 'blocCheck')
    return {
      kind: 'blocCheck',
      estimate: (await helperJob({ kind: 'bloc', team: req.team, boss: req.boss, taste: req.taste, sims: 120, seed: 7 })) as BlocEstimate,
    };
  if (req.kind === 'candyCheck')
    return {
      kind: 'candyCheck',
      estimate: await candyFinal(hydrate(req.team), candyEstimator(d, candyRunner(req.type as TypeKey, req.dexMax))),
    };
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
    const current = hydrate(req.current);
    const curP = current.length
      ? (helperJob({
          kind: 'bloc',
          team: current.map(wire),
          boss: req.boss,
          taste: req.taste,
          sims: 120,
          seed: 7,
        }) as Promise<BlocEstimate>)
      : null;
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
    const found = (await helperJob({
      kind: 'blocTeam',
      pool: req.pool,
      current: req.current,
      boss: req.boss,
      taste: req.taste,
    })) as BlocTeamResult;
    return { kind: 'bloc', team: found.team, estimate: found.estimate, current: await curP, here: await hereP };
  }
  if (req.kind === 'blocMore') {
    const pool = hydrate(req.pool);
    const bloc = (t: Candidate[], sims: number, seed: number) =>
      helperJob({ kind: 'bloc', team: t.map(wire), boss: req.boss, taste: req.taste, sims, seed }) as Promise<BlocEstimate>;
    // Level-up picks: the 12 strongest under Lv100 (solo damage at Lv100), tried in place of the 3 weakest members.
    // Skipped when you already own the same species at Lv100 that's at least as strong.
    const low = pool.filter((c) => c.ctx.level < 100 && !outclassedAt100(c, pool));
    const solo = (await helperJob({
      kind: 'blocSolo',
      list: low.map((c) => ({ ...wire(c), ctx: { ...c.ctx, level: 100 } })),
      boss: req.boss,
      taste: req.taste,
    })) as number[];
    const under = low
      .map((c, i) => ({ c, v: solo[i] }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 12)
      .map((x) => x.c);
    const picks = await levelUpPicks(d, hydrate(req.team), (t) => bloc(t, 16, 11).then((e) => e.progress), under, {
      slots: lowest(req.dmgBy, 3),
      confirm: (t) => bloc(t, 64, 11).then((e) => e.progress),
    });
    return { kind: 'blocMore', picks: wirePicks(picks) };
  }
  const pool = hydrate(req.pool);
  const type = req.type as TypeKey;
  const est = candyEstimator(d, candyRunner(type, req.dexMax));
  if (req.kind === 'candy') {
    const current = hydrate(req.current);
    // The suggestion and the current team's estimate side by side.
    const [sug, cur] = await Promise.all([
      suggestCandyTeam(d, pool, type, req.dexMax, est, current),
      current.length ? candyFinal(current, est) : null,
    ]);
    return { kind: 'candy', team: sug.team.map(wire), estimate: sug.estimate, current: cur };
  }
  const team = hydrate(req.team);
  // Level-up picks: the 8 best under Lv100, scored at Lv100, tried in place of the 2 lowest-scoring members.
  const low = pool.filter((c) => c.ctx.level < 100 && !outclassedAt100(c, pool));
  const up = low.map((c): Candidate => ({ ...c, ctx: { ...c.ctx, level: 100 } }));
  const scores = await candyScoresOf([...team, ...up, ...pool], type, req.dexMax);
  const upAt = team.length,
    poolAt = upAt + up.length;
  const under = low
    .map((c, k) => ({ c, v: scores[upAt + k] }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 8)
    .map((x) => x.c);
  const order = pool
    .map((c, k) => ({ k: c.key, v: scores[poolAt + k] }))
    .sort((a, b) => b.v - a.v)
    .map((x) => x.k);
  // Quick 12-sim pass, then a 100-sim check: a pick must still gain 0.25 floors.
  const picks = await levelUpPicks(d, team, (t) => est(t, 12).then((e) => e.expected), under, {
    slots: lowest(scores.slice(0, upAt), 2),
    minGain: 0.25,
    confirm: (t) => est(t, 100).then((e) => e.expected),
  });
  return { kind: 'candyMore', picks: wirePicks(picks), order };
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
