// Small, independent pieces of the heavy sims, run by the helper threads (helper.worker.ts, composables/pool.ts):
// Candy Factory stretches, Pokéblock team searches and estimates, legend fight plans, slices of the Ranking page's Meta grades, grade scales, and the
// Underground guard checks and run estimates, and Battle Tower runs and upgrade gains.
import {
  allSpecies,
  blocFight,
  candyScores,
  candyStretchCounts,
  estimateBloc,
  estimateFight,
  estimateLegend,
  estimateRun,
  fighter,
  gradeMedian,
  legendRoles,
  legendZone,
  listedSpecies,
  matchupId,
  matchups,
  metaGrade,
  metaMatchups,
  planLegend,
  planTaste,
  scaleFromMedian,
  scoreIn,
  simTowerRuns,
  startFloorHint,
  suggestBlocTeam,
  themeOf,
  towerModel,
  type BlocEstimate,
  type Candidate,
  type FightPlace,
  type Fighter,
  type GameData,
  type LegendMember,
  type LegendSetup,
  type MatchupOptions,
  type RunEstimate,
  type Species,
  type StatContext,
  type StatKey,
  type TastePlan,
  type TowerStage,
  type TypeKey,
} from '@pokecatch/core';
import type { SimRequest, SimResponse, WireCandidate, WireLegendSetup } from './simTypes.ts';

export interface BlocTeamResult {
  team: WireCandidate[];
  estimate: BlocEstimate;
}
type LegendRequest = Extract<SimRequest, { kind: 'legend' | 'legendCheck' }>;

export interface MetaRequest {
  opts: MatchupOptions;
  /** Species grades at Lv100 R0 with this shiny bonus, when not already kept. */
  shinyBonus: number | null;
  /** Your copies to grade: a cache key, the species and its battle context. */
  copies: { key: string; id: number; ctx: StatContext }[];
}
export interface MetaResponse {
  /** [species id, grade, best move] for every listed species. */
  species: [number, number, string | null][] | null;
  copies: Record<string, number>;
}

/** A taste plan by the Meta grade, with the grade the taste in the context gives now. */
export type MetaTaste = TastePlan & { current: number };

export type HelperJob =
  /** Sims `s0`..`s1 - 1` of a Candy Factory stretch: counts per fight floors cleared. */
  | { kind: 'candyStretch'; team: WireCandidate[]; type: string; dexMax: number; from: number; s0: number; s1: number }
  | { kind: 'bloc'; team: WireCandidate[]; boss: number; taste: string; sims: number; seed: number; place?: FightPlace }
  /** Candy Factory scores of a list against the foes around floor 75. */
  | { kind: 'candyScores'; list: WireCandidate[]; type: string; dexMax: number }
  /** The Pokéblock team search over a whole pool. */
  | { kind: 'blocTeam'; pool: WireCandidate[]; current: WireCandidate[]; boss: number; taste: string }
  /** Each Pokémon's damage alone against a Pokéblock boss (3 fights). */
  | { kind: 'blocSolo'; list: WireCandidate[]; boss: number; taste: string }
  /** A legend fight's team plan, or the check of a hand-edited team. */
  | { kind: 'legend'; req: LegendRequest }
  /** Grade medians of the Meta matchups in slice `part` of `parts`: [matchup id, median]. */
  | { kind: 'metaScales'; opts: MatchupOptions; part: number; parts: number }
  /** Meta grades: listed species in slice `part` of `parts` (when `shinyBonus` is set), and `copies`. */
  | { kind: 'meta'; req: MetaRequest; medians: [string, number][]; part: number; parts: number }
  /** Best taste of one Pokémon by its Meta grade, and its grade with the taste it has. `keep`: see `bestTaste`. */
  | { kind: 'metaTaste'; opts: MatchupOptions; id: number; ctx: StatContext; keep?: StatKey; medians: [string, number][] }
  /** Grade median of one matchup (by `matchupId`) among `matchups(d, opts)`. */
  | { kind: 'median'; opts: MatchupOptions; id: string }
  /** Underground guard check of a team in a theme. */
  | { kind: 'underHint'; team: WireCandidate[]; theme: string }
  /** Underground run estimate of a team in a theme from a start floor. */
  | { kind: 'underRun'; team: WireCandidate[]; theme: string; start: number; dexMax: number; mega: boolean; runs?: number; seed?: number }
  /** Battle Tower runs `r0`..`r1 - 1` of a box: the last floor cleared in each. */
  | { kind: 'towerRuns'; box: WireCandidate[]; stages: TowerStage[]; r0: number; r1: number }
  /**
   * Battle Tower floors gained by each change to the box, one at a time: the box entry with the same key becomes `ups[i]`
   * (or `ups[i]` joins the box when it isn't there).
   */
  | { kind: 'towerGains'; box: WireCandidate[]; stages: TowerStage[]; ups: WireCandidate[] };

export interface HelperJobResult {
  candyStretch: number[];
  candyScores: number[];
  bloc: BlocEstimate;
  blocTeam: BlocTeamResult;
  blocSolo: number[];
  legend: SimResponse;
  metaScales: [string, number][];
  meta: MetaResponse;
  metaTaste: MetaTaste;
  median: number;
  underHint: ReturnType<typeof startFloorHint>;
  underRun: RunEstimate;
  towerRuns: number[];
  towerGains: number[];
}

/** Contiguous slice `part` of `parts` of a list. */
export const slice = <T>(list: T[], part: number, parts: number): T[] =>
  list.slice(Math.floor((part * list.length) / parts), Math.floor(((part + 1) * list.length) / parts));

const wire = (c: Candidate): WireCandidate => ({
  id: c.sp.id,
  ctx: c.ctx,
  key: c.key,
  ...(c.shiny ? { shiny: true } : {}),
});

function legendSetup(d: GameData, s: WireLegendSetup): LegendSetup {
  const zone = legendZone(d, s.zone);
  if (!zone) throw new Error(`Unknown legend zone ${s.zone}`);
  return { ...s, zone };
}

/** Job runner for one thread: keeps the species map and fighters between jobs. */
export function jobRunner(d: GameData) {
  const byId = new Map(allSpecies(d).map((s) => [s.id, s]));
  const fighters = new Map<string, Fighter>();
  const hydrate = (list: WireCandidate[]): Candidate[] =>
    list.filter((c) => byId.has(c.id)).map((c) => ({ sp: byId.get(c.id)!, ctx: c.ctx, shiny: !!c.shiny, key: c.key }));
  const fighterOf = (c: WireCandidate) => {
    const k = `${c.id}|${JSON.stringify(c.ctx)}`;
    let f = fighters.get(k);
    if (!f) fighters.set(k, (f = fighter(d, byId.get(c.id)!, c.ctx)));
    return f;
  };

  function legend(req: LegendRequest): SimResponse {
    const setup = legendSetup(d, req.setup);
    const members = (list: WireCandidate[]): LegendMember[] => hydrate(list);
    // A hand-edited team: the same runs and seed as the planner's final estimates.
    if (req.kind === 'legendCheck') {
      const team = members(req.team);
      const estimate = estimateLegend(d, setup, team, 400, 11);
      return { kind: 'legendCheck', estimate, roles: legendRoles(d, setup, team, estimate) };
    }
    const cur = members(req.current);
    const plan = planLegend(d, setup, members(req.pool), cur);
    const back = (t: LegendMember[]): WireCandidate[] => t.map(wire);
    return {
      kind: 'legend',
      team: back(plan.team),
      estimate: plan.estimate,
      roles: legendRoles(d, setup, plan.team, plan.estimate),
      margins: plan.margins.map((m) => ({ alt: m.alt?.key ?? null, win: m.win, delta: m.delta })),
      paper: back(plan.paper),
      paperEstimate: plan.paperEstimate,
      current: plan.current,
      currentRoles: plan.current ? legendRoles(d, setup, cur, plan.current) : null,
    };
  }

  function meta(job: Extract<HelperJob, { kind: 'meta' }>): MetaResponse {
    const { req } = job;
    const medians = new Map(job.medians);
    const list = metaMatchups(d, req.opts);
    const gradeOf = (sp: Species, ctx: StatContext) => {
      const votes = new Map<string, number>();
      const g = metaGrade(list, (m) => {
        const r = scoreIn(d, sp, m, ctx);
        if (r.bestMove) votes.set(r.bestMove, (votes.get(r.bestMove) ?? 0) + 1);
        return scaleFromMedian(medians.get(matchupId(m)) ?? gradeMedian(d, m))(r.score);
      });
      return { grade: g.grade, move: [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
    };
    const species =
      req.shinyBonus == null
        ? null
        : slice(listedSpecies(d), job.part, job.parts).map((s): [number, number, string | null] => {
            const g = gradeOf(s, { level: 100, rank: 0, shinyBonus: req.shinyBonus! });
            return [s.id, g.grade, g.move];
          });
    const copies: Record<string, number> = {};
    for (const c of req.copies) {
      const sp = byId.get(c.id);
      if (sp) copies[c.key] = gradeOf(sp, c.ctx).grade;
    }
    return { species, copies };
  }

  return function run<K extends HelperJob['kind']>(job: Extract<HelperJob, { kind: K }>): HelperJobResult[K] {
    const j = job as HelperJob;
    let out: HelperJobResult[HelperJob['kind']];
    if (j.kind === 'candyStretch')
      out = candyStretchCounts(d, j.team.filter((c) => byId.has(c.id)).map(fighterOf), j.type as TypeKey, j.dexMax, j.from, j.s0, j.s1);
    else if (j.kind === 'candyScores') out = candyScores(d, hydrate(j.list), j.type as TypeKey, 75, j.dexMax);
    else if (j.kind === 'bloc') out = estimateBloc(d, hydrate(j.team), byId.get(j.boss)!, j.taste, j.sims, j.seed, j.place);
    else if (j.kind === 'blocTeam') {
      const r = suggestBlocTeam(d, hydrate(j.pool), byId.get(j.boss)!, j.taste, hydrate(j.current));
      out = { team: r.team.map(wire), estimate: r.estimate };
    } else if (j.kind === 'blocSolo') {
      const fight = blocFight(d, byId.get(j.boss)!, j.taste);
      out = hydrate(j.list).map((m) => estimateFight(fight, [m], 3).dmg);
    } else if (j.kind === 'legend') out = legend(j.req);
    else if (j.kind === 'metaScales')
      out = slice(metaMatchups(d, j.opts), j.part, j.parts).map((m): [string, number] => [matchupId(m), gradeMedian(d, m)]);
    else if (j.kind === 'metaTaste') {
      const sp = byId.get(j.id);
      if (!sp) throw new Error(`No species ${j.id}`);
      const med = new Map(j.medians);
      const list = metaMatchups(d, j.opts);
      const scales = new Map(list.map((m) => [m, scaleFromMedian(med.get(matchupId(m)) ?? gradeMedian(d, m))]));
      const grade = (taste: StatContext['taste']) =>
        metaGrade(list, (m) => scales.get(m)!(scoreIn(d, sp, m, { ...j.ctx, taste }).score)).grade;
      out = { ...planTaste(d, sp, grade, j.keep), current: grade(j.ctx.taste) };
    } else if (j.kind === 'median') {
      const mu = matchups(d, j.opts).find((m) => matchupId(m) === j.id);
      if (!mu) throw new Error(`No matchup ${j.id}`);
      out = gradeMedian(d, mu);
    } else if (j.kind === 'underHint' || j.kind === 'underRun') {
      const th = themeOf(d, j.theme);
      if (!th) throw new Error(`No theme ${j.theme}`);
      const team = j.team.filter((c) => byId.has(c.id)).map(fighterOf);
      out =
        j.kind === 'underHint'
          ? startFloorHint(d, team, th)
          : estimateRun(d, team, th, j.start, j.dexMax, j.runs ?? 120, 400, j.mega, j.seed);
    } else if (j.kind === 'towerRuns') out = simTowerRuns(d, j.box.filter((c) => byId.has(c.id)).map(fighterOf), j.stages, j.r0, j.r1);
    else if (j.kind === 'towerGains') {
      const wires = j.box.filter((c) => byId.has(c.id));
      const box = wires.map(fighterOf);
      const at = new Map(wires.map((c, i) => [c.key, i]));
      const floorOf = towerModel(d, j.stages);
      const base = floorOf(box);
      out = j.ups.map((u) => {
        const next = [...box];
        next[at.get(u.key) ?? next.length] = fighterOf(u);
        return floorOf(next) - base;
      });
    } else out = meta(j);
    return out as HelperJobResult[K];
  };
}
