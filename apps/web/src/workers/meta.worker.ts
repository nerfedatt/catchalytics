// The Ranking page's Meta grades off the main thread: ~100 bosses and biomes for every species (Underground duels
// are most of the cost), plus your copies. The page keeps the results (composables/meta.ts).
import {
  gradeScale,
  listedSpecies,
  matchupId,
  metaGrade,
  metaMatchups,
  scoreIn,
  type GameData,
  type Matchup,
  type MatchupOptions,
  type Species,
  type StatContext,
} from '@pokecatch/core';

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

let data: GameData | null = null;
const scales = new Map<string, (raw: number) => number>();
const scaleOf = (mu: Matchup) => {
  let s = scales.get(matchupId(mu));
  if (!s) scales.set(matchupId(mu), (s = gradeScale(data!, mu)));
  return s;
};

function run(req: MetaRequest): MetaResponse {
  const d = data!;
  const list = metaMatchups(d, req.opts);
  const gradeOf = (sp: Species, ctx: StatContext) => {
    const votes = new Map<string, number>();
    const meta = metaGrade(list, (m) => {
      const r = scoreIn(d, sp, m, ctx);
      if (r.bestMove) votes.set(r.bestMove, (votes.get(r.bestMove) ?? 0) + 1);
      return scaleOf(m)(r.score);
    });
    return { grade: meta.grade, move: [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
  };
  const all = listedSpecies(d);
  const byId = new Map(all.map((s) => [s.id, s]));
  const species =
    req.shinyBonus == null
      ? null
      : all.map((s): [number, number, string | null] => {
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

self.onmessage = (e: MessageEvent<{ id: number; init?: GameData; req?: MetaRequest }>) => {
  const { id, init, req } = e.data;
  if (init) {
    data = init;
    scales.clear();
    return;
  }
  try {
    self.postMessage({ id, res: run(req!) });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message });
  }
};
