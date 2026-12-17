import { computed, ref, watch, type Ref } from 'vue';
import {
  listedSpecies,
  gradeScale,
  legendMatchups,
  letter,
  megaRaidMatchups,
  metaGrade,
  metaMatchups,
  type MetaGrade,
  matchupId,
  matchups,
  DEFAULT_MATCHUP_OPTIONS,
  type MatchupOptions,
  scoreIn,
  shinyBonusByRegion,
  statContextOf,
  type GameData,
  type Matchup,
  type SaveMon,
  type ScoreDetail,
  type Species,
  type StatContext,
} from '@pokecatch/core';
import { useSave } from './save.ts';

export interface RankRow {
  species: Species;
  /** Species grade at Lv100, rank 0 (with the shiny bonus in shiny mode). */
  grade: number;
  letter: string;
  bestMove: string | null;
  /** Your best copy in this mode (normal or shiny), if owned. */
  mine: SaveMon | null;
  /** Grade of your copy: its level, rank, shiny bonus and taste. */
  myGrade: number | null;
}

const scaleCache = new Map<string, (raw: number) => number>();
/** Grade scale of a matchup (median fully evolved non-legendary = 100). Costly, so cached per game build. */
export function scaleFor(data: GameData, mu: Matchup): (raw: number) => number {
  const key = `${data.build}|${matchupId(mu)}`;
  let s = scaleCache.get(key);
  if (!s) scaleCache.set(key, (s = gradeScale(data, mu)));
  return s;
}

const gradeCache = new Map<string, Map<number, { grade: number; bestMove: string | null }>>();
/** Every listed species' grade in a matchup at Lv100, rank 0, with this shiny bonus (the Rankings page's grades). */
export function speciesGrades(data: GameData, mu: Matchup, shinyBonus: number) {
  const key = `${data.build}|${matchupId(mu)}|${shinyBonus}`;
  let out = gradeCache.get(key);
  if (!out) {
    const g = scaleFor(data, mu);
    out = new Map(
      listedSpecies(data).map((s) => {
        const d = scoreIn(data, s, mu, { level: 100, rank: 0, shinyBonus });
        return [s.id, { grade: g(d.score), bestMove: d.bestMove }];
      }),
    );
    gradeCache.set(key, out);
  }
  return out;
}

/** The Overall page's Meta tab: not a fight of its own, so it's never passed to `scoreIn`. */
export const META_KEY = 'meta';
const META: Matchup = { key: META_KEY, label: 'Meta', group: 'general', foes: [] };

const metaCache = new Map<string, Map<number, { grade: number; bestMove: string | null; meta: MetaGrade }>>();
/**
 * Every listed species' Meta grade at Lv100, rank 0 (see core/meta.ts), from the cached grades of each boss. The move
 * shown is the one it uses against the most bosses.
 */
export function metaSpeciesGrades(data: GameData, list: Matchup[], shinyBonus: number) {
  const key = `${data.build}|${list.map(matchupId).join(',')}|${shinyBonus}`;
  let out = metaCache.get(key);
  if (!out) {
    const per = new Map(list.map((m) => [m.key, speciesGrades(data, m, shinyBonus)]));
    out = new Map(
      listedSpecies(data).map((s) => {
        const votes = new Map<string, number>();
        const meta = metaGrade(list, (m) => {
          const g = per.get(m.key)!.get(s.id)!;
          if (g.bestMove) votes.set(g.bestMove, (votes.get(g.bestMove) ?? 0) + 1);
          return g.grade;
        });
        const bestMove = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
        return [s.id, { grade: meta.grade, bestMove, meta }];
      }),
    );
    metaCache.set(key, out);
  }
  return out;
}

/** Without a save, shiny mode assumes a flat +10% shiny bonus. */
export const GENERIC_SHINY_BONUS = 0.1;

export function useShinyBonus(data: Ref<GameData | null>) {
  const { save } = useSave();
  return computed(() => (save.value && data.value ? shinyBonusByRegion(save.value, data.value) : null));
}

/** Underground options: reference floor and the regions you've finished (wild pool). Kept in this browser. */
const OPTS_KEY = 'pctk.underground';
const underOpts = ref<Required<MatchupOptions>>({ ...DEFAULT_MATCHUP_OPTIONS, ...JSON.parse(localStorage.getItem(OPTS_KEY) ?? '{}') });
watch(underOpts, (v) => localStorage.setItem(OPTS_KEY, JSON.stringify(v)), { deep: true });
export const useUndergroundOptions = () => underOpts;

export function useRankings(data: Ref<GameData | null>, matchupKey: Ref<string>, shiny: Ref<boolean>) {
  const { owned } = useSave();
  const all = computed(() => {
    if (!data.value) return [];
    const [overall, ...rest] = matchups(data.value, underOpts.value);
    return [overall, META, ...rest];
  });
  const metaList = computed(() => (data.value ? metaMatchups(data.value, underOpts.value) : []));
  const matchup = computed(() => all.value.find((m) => m.key === matchupKey.value) ?? all.value[0]);
  const bonus = useShinyBonus(data);

  const rows = computed<RankRow[]>(() => {
    const d = data.value,
      mu = matchup.value;
    if (!d || !mu) return [];
    const isMeta = mu.key === META_KEY;
    const generic = isMeta
      ? metaSpeciesGrades(d, metaList.value, shiny.value ? GENERIC_SHINY_BONUS : 0)
      : speciesGrades(d, mu, shiny.value ? GENERIC_SHINY_BONUS : 0);
    const mineMap = shiny.value ? owned.value?.shiny : owned.value?.normal;
    const gradeAt = (s: Species, ctx: StatContext) =>
      isMeta
        ? metaGrade(metaList.value, (m) => scaleFor(d, m)(scoreIn(d, s, m, ctx).score)).grade
        : scaleFor(d, mu)(scoreIn(d, s, mu, ctx).score);
    return listedSpecies(d).map((s) => {
      const base = generic.get(s.id)!;
      const mine = mineMap?.get(s.id) ?? null;
      const myGrade = mine && bonus.value ? gradeAt(s, statContextOf(mine, bonus.value)) : null;
      return { species: s, grade: base.grade, letter: letter(base.grade), bestMove: base.bestMove, mine, myGrade };
    });
  });

  return { matchups: all, matchup, rows, bonus, metaList };
}

export interface MatchupGrade {
  matchup: Matchup;
  grade: number;
  detail: ScoreDetail;
  mine: { grade: number; detail: ScoreDetail } | null;
}

/** Groups shown in the Pokémon detail card (Candy types and Shiny raid bosses are too many to grade on every open). */
const DETAIL_GROUPS = new Set(['general', 'underground', 'bloc']);

/** Grades of one species in the detail card's matchups (legend bosses included), plus your copy's when given. */
export function allGrades(data: GameData, sp: Species, ctx: StatContext, mineCtx: StatContext | null): MatchupGrade[] {
  return [
    ...matchups(data, underOpts.value).filter((mu) => DETAIL_GROUPS.has(mu.group)),
    ...megaRaidMatchups(data),
    ...legendMatchups(data),
  ].map((mu) => {
    const scale = scaleFor(data, mu);
    const detail = scoreIn(data, sp, mu, ctx);
    const md = mineCtx ? scoreIn(data, sp, mu, mineCtx) : null;
    return { matchup: mu, grade: scale(detail.score), detail, mine: md ? { grade: scale(md.score), detail: md } : null };
  });
}
