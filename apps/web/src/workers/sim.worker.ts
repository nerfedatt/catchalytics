// Heavy event simulations off the main thread: team suggestions, current-team estimates and level-up picks.
import {
  allSpecies,
  candyBench,
  candyMargins,
  candyReasons,
  candyScore,
  chapterActions,
  estimateBloc,
  estimateCandyFloor,
  fighter,
  levelUpPicks,
  legendRoles,
  outclassedAt100,
  planLegend,
  suggestBlocTeam,
  suggestCandyTeam,
  type Candidate,
  type GameData,
  type LegendMember,
  type LegendSetup,
  type StatContext,
  type TypeKey,
} from '@pokecatch/core';
import type { SimRequest, SimResponse, WireCandidate } from './simTypes.ts';

let data: GameData | null = null;
const byId = () => new Map(allSpecies(data!).map((s) => [s.id, s]));

function hydrate(list: WireCandidate[]): Candidate[] {
  const m = byId();
  return list.filter((c) => m.has(c.id)).map((c) => ({ sp: m.get(c.id)!, ctx: c.ctx as StatContext, key: c.key }));
}
const wire = (c: Candidate): WireCandidate => ({ id: c.sp.id, ctx: c.ctx, key: c.key });

function runLegend(d: GameData, req: Extract<SimRequest, { kind: 'legend' }>): SimResponse {
  const zone = d.rules.legend?.zones.find((z) => z.id === req.setup.zone);
  if (!zone) throw new Error(`Unknown legend zone ${req.setup.zone}`);
  const setup: LegendSetup = { zone, foe: req.setup.foe, tier: req.setup.tier, weather: req.setup.weather, night: req.setup.night };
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

function run(req: SimRequest): SimResponse {
  const d = data!;
  if (req.kind === 'legend') return runLegend(d, req);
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
    return {
      kind: 'candyWhy',
      reasons: candyReasons(d, team, type, req.dexMax),
      margins: candyMargins(d, team, bench, type, req.dexMax).margins,
      currentReasons: current.length ? candyReasons(d, current, type, req.dexMax) : [],
      currentMargins: current.length ? candyMargins(d, current, curAlts, type, req.dexMax).margins : [],
    };
  }
  if (req.kind === 'bloc') {
    const pool = hydrate(req.pool);
    const boss = byId().get(req.boss)!;
    const sug = suggestBlocTeam(d, pool, boss, req.taste);
    const current = hydrate(req.current);
    const cur = current.length ? estimateBloc(d, current, boss, req.taste, 120, 7) : null;
    // Level-up picks: the 12 strongest under Lv100 (solo damage at Lv100), tried in place of the 3 weakest members.
    // Skipped when you already own the same species at Lv100 that's at least as strong.
    const under = pool
      .filter((c) => c.ctx.level < 100 && !outclassedAt100(c, pool))
      .map((c) => ({ c, v: estimateBloc(d, [{ ...c, ctx: { ...c.ctx, level: 100 } }], boss, req.taste, 3).dmg }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 12)
      .map((x) => x.c);
    const weakest = sug.estimate.dmgBy
      .map((v, i) => [v, i] as const)
      .sort((a, b) => a[0] - b[0])
      .slice(0, 3)
      .map(([, i]) => i);
    const picks = levelUpPicks(d, sug.team, (t) => estimateBloc(d, t, boss, req.taste, 16, 11).progress, under, {
      slots: weakest,
      confirm: (t) => estimateBloc(d, t, boss, req.taste, 64, 11).progress,
    });
    return {
      kind: 'bloc',
      team: sug.team.map(wire),
      estimate: sug.estimate,
      current: cur,
      picks: picks.map((p) => ({ after: wire(p.after), replaces: p.replaces, gain: p.gain, what: p.what })),
    };
  }
  const pool = hydrate(req.pool);
  const type = req.type as TypeKey;
  const sug = suggestCandyTeam(d, pool, type, req.dexMax);
  const current = hydrate(req.current);
  const est = (t: Candidate[], sims: number) =>
    estimateCandyFloor(
      d,
      t.map((c) => fighter(d, c.sp, c.ctx)),
      type,
      req.dexMax,
      sims,
    );
  const cur = current.length ? est(current, 40) : null;
  const scoreAt100 = (c: Candidate) => candyScore(d, { ...c, ctx: { ...c.ctx, level: 100 } }, type, 75, req.dexMax);
  const under = pool
    .filter((c) => c.ctx.level < 100 && !outclassedAt100(c, pool))
    .map((c) => ({ c, v: scoreAt100(c) }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 8)
    .map((x) => x.c);
  const scores = sug.team.map((c) => candyScore(d, c, type, 75, req.dexMax));
  const weakest = scores
    .map((v, i) => [v, i] as const)
    .sort((a, b) => a[0] - b[0])
    .slice(0, 2)
    .map(([, i]) => i);
  // Quick 12-sim pass, then a 100-sim check: a pick must still gain 0.25 floors.
  const picks = levelUpPicks(d, sug.team, (t) => est(t, 12).expected, under, {
    slots: weakest,
    minGain: 0.25,
    confirm: (t) => est(t, 100).expected,
  });
  return {
    kind: 'candy',
    team: sug.team.map(wire),
    estimate: sug.estimate,
    current: cur,
    picks: picks.map((p) => ({ after: wire(p.after), replaces: p.replaces, gain: p.gain, what: p.what })),
  };
}

self.onmessage = (e: MessageEvent<{ id: number; init?: GameData; req?: SimRequest }>) => {
  const { id, init, req } = e.data;
  if (init) {
    data = init;
    return;
  }
  try {
    self.postMessage({ id, res: run(req!) });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message });
  }
};
