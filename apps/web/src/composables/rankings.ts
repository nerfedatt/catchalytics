import { computed, ref, watch, type Ref } from 'vue';
import {
  allMons,
  listedIdOf,
  listedSpecies,
  undominated,
  gradeMedian,
  scaleFromMedian,
  legendMatchups,
  letter,
  megaRaidMatchups,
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
  type StatKey,
} from '@pokecatch/core';
import type { MetaTaste } from '../workers/jobs.ts';
import { metaGrades, metaMedians } from './meta.ts';
import { runJobs } from './pool.ts';
import { useSave } from './save.ts';

export interface RankRow {
  species: Species;
  /** Species grade at Lv100, rank 0 (with the shiny bonus in shiny mode). */
  grade: number;
  letter: string;
  bestMove: string | null;
  /** Your copy in this mode (normal or shiny) that grades best as it is now, if owned. */
  mine: SaveMon | null;
  /** Grade of your copy: its level, rank, shiny bonus and taste. */
  myGrade: number | null;
  /**
   * Your best copy's grade once levelled to 100 (same rank, shiny and taste), when that beats `myGrade`. Fights weigh
   * levels (×1.06 per level of gap on damage dealt and taken), so a ranked copy below Lv100 grades far under its stats.
   */
  potential: number | null;
  potentialMon: SaveMon | null;
}

/**
 * Grade medians by matchup id, for one game build and scoring model: kept across visits, since each costs ~200 ms to
 * work out. Bump SCORING when a matchup's scores change (2: legend and Mega raid bosses scored on the real fight; 3: Pokéblock bosses too, and chapter Mega raid weather).
 */
const MEDIANS_KEY = 'pctk.gradeMedians';
const SCORING = 3;
const medianTag = (data: GameData) => `${data.build}|${SCORING}`;
let medians: { build: string; m: Record<string, number> } = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(MEDIANS_KEY) ?? 'null');
    return v && typeof v.build === 'string' && v.m && typeof v.m === 'object' ? v : { build: '', m: {} };
  } catch {
    return { build: '', m: {} };
  }
})();
const mediansOf = (data: GameData) => {
  if (medians.build !== medianTag(data)) medians = { build: medianTag(data), m: {} };
  return medians.m;
};
const keepMedians = () => {
  try {
    localStorage.setItem(MEDIANS_KEY, JSON.stringify(medians));
  } catch {
    // Storage full or blocked: they're worked out again next time.
  }
};

/** Grade scale of a matchup (median fully evolved non-legendary = 100). Costly, so kept per game build. */
export function scaleFor(data: GameData, mu: Matchup): (raw: number) => number {
  const m = mediansOf(data),
    id = matchupId(mu);
  if (m[id] == null) {
    m[id] = gradeMedian(data, mu);
    keepMedians();
  }
  return scaleFromMedian(m[id]);
}

/** Works out the grade scales still missing on the helper threads, so `scaleFor` doesn't hold up the page. */
export async function prepareScales(data: GameData, mus: Matchup[], opts: MatchupOptions): Promise<void> {
  const m = mediansOf(data);
  const ids = [...new Set(mus.map(matchupId))].filter((id) => m[id] == null);
  if (!ids.length) return;
  const res = await runJobs(
    data,
    ids.map((id) => ({ kind: 'median' as const, opts, id })),
  );
  const now = mediansOf(data);
  ids.forEach((id, i) => (now[id] = res[i]));
  keepMedians();
}

/** Which grade tastes are judged by, on the detail card and in Power-Ups' Taste boost: one choice, kept in this browser. */
const TASTE_BY_KEY = 'pctk.tasteBy';
export const tasteBy = ref<'overall' | 'meta'>(localStorage.getItem(TASTE_BY_KEY) === 'meta' ? 'meta' : 'overall');
watch(tasteBy, (v) => localStorage.setItem(TASTE_BY_KEY, v));

const metaTastes = new Map<string, Promise<MetaTaste>>();
/** Best taste by the Meta grade, on a helper thread (~0.4 s: every taste in every Meta matchup). Kept for this visit. */
export function metaTaste(data: GameData, id: number, ctx: StatContext, keep?: StatKey): Promise<MetaTaste> {
  const opts = { ...underOpts.value };
  const key = JSON.stringify([data.build, opts, id, ctx, keep]);
  let p = metaTastes.get(key);
  if (!p) {
    p = metaMedians(data, opts)
      .then((medians) => runJobs(data, [{ kind: 'metaTaste' as const, opts, id, ctx, keep, medians }]))
      .then(([r]) => r);
    metaTastes.set(key, p);
    p.catch(() => metaTastes.delete(key));
  }
  return p;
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

/**
 * One ranking page's rows. The Meta tab's grades come from a background worker and are kept in this browser
 * (composables/meta.ts): `metaLoading` while they're computed. `prefetchMeta` starts them before the tab is opened.
 */
export function useRankings(data: Ref<GameData | null>, matchupKey: Ref<string>, shiny: Ref<boolean>, prefetchMeta = false) {
  const { save } = useSave();
  const all = computed(() => {
    if (!data.value) return [];
    const [overall, ...rest] = matchups(data.value, underOpts.value);
    return [overall, META, ...rest];
  });
  const matchup = computed(() => all.value.find((m) => m.key === matchupKey.value) ?? all.value[0]);
  const bonus = useShinyBonus(data);
  /** Your copies in this mode by listed id: those no other copy matches on rank and level (the rest can't grade higher). */
  const copiesOf = computed(() => {
    const d = data.value,
      s = save.value;
    const out = new Map<number, SaveMon[]>();
    if (!d || !s) return out;
    const keyOf = listedIdOf(d);
    const mons = allMons(s)
      .map((x) => x.mon)
      .filter((m) => !!m.shiny === shiny.value);
    for (const m of undominated(
      mons,
      (x) => x,
      (x) => keyOf(x.id),
    )) {
      const k = keyOf(m.id);
      out.set(k, [...(out.get(k) ?? []), m]);
    }
    return out;
  });
  /** Contexts to grade per copy: as it is, and at Lv100 when below it. */
  const at100 = (c: StatContext): StatContext => ({ ...c, level: 100 });
  /** Best copy now, and the best grade one could reach at Lv100 when that's higher. */
  const pickCopies = (list: SaveMon[], b: NonNullable<typeof bonus.value>, gradeOf: (ctx: StatContext) => number | null) => {
    let mine: SaveMon | null = null,
      myGrade: number | null = null,
      potential: number | null = null,
      potentialMon: SaveMon | null = null;
    for (const m of list) {
      const ctx = statContextOf(m, b);
      const g = gradeOf(ctx);
      if (g != null && (myGrade == null || g > myGrade)) [mine, myGrade] = [m, g];
      const p = m.level < 100 ? gradeOf(at100(ctx)) : null;
      if (p != null && (potential == null || p > potential)) [potentialMon, potential] = [m, p];
    }
    if (!mine) mine = list[0] ?? null;
    if (potential != null && myGrade != null && potential < myGrade + 0.5) [potential, potentialMon] = [null, null];
    return { mine, myGrade, potential, potentialMon };
  };

  const meta = computed(() => {
    const d = data.value;
    if (!d || (matchupKey.value !== META_KEY && !prefetchMeta)) return null;
    const b = bonus.value;
    const copies = b
      ? listedSpecies(d).flatMap((s) =>
          (copiesOf.value.get(s.id) ?? []).flatMap((mon) => {
            const ctx = statContextOf(mon, b);
            return [{ id: s.id, ctx }, ...(mon.level < 100 ? [{ id: s.id, ctx: at100(ctx) }] : [])];
          }),
        )
      : [];
    return metaGrades(d, underOpts.value, shiny.value ? GENERIC_SHINY_BONUS : 0, copies);
  });
  const metaLoading = computed(() => matchupKey.value === META_KEY && !meta.value?.species);

  const rows = computed<RankRow[]>(() => {
    const d = data.value,
      mu = matchup.value;
    if (!d || !mu) return [];
    const b = bonus.value;
    if (mu.key === META_KEY) {
      const m = meta.value;
      if (!m?.species) return [];
      const byId = new Map(m.species.map(([id, grade, move]) => [id, { grade, move }]));
      return listedSpecies(d).flatMap((s) => {
        const base = byId.get(s.id);
        if (!base) return [];
        const list = copiesOf.value.get(s.id) ?? [];
        const own = b
          ? pickCopies(list, b, (ctx) => m.copy(s.id, ctx))
          : { mine: list[0] ?? null, myGrade: null, potential: null, potentialMon: null };
        return [{ species: s, grade: base.grade, letter: letter(base.grade), bestMove: base.move, ...own }];
      });
    }
    const generic = speciesGrades(d, mu, shiny.value ? GENERIC_SHINY_BONUS : 0);
    const scale = scaleFor(d, mu);
    return listedSpecies(d).map((s) => {
      const base = generic.get(s.id)!;
      const list = copiesOf.value.get(s.id) ?? [];
      const own = b
        ? pickCopies(list, b, (ctx) => scale(scoreIn(d, s, mu, ctx).score))
        : { mine: list[0] ?? null, myGrade: null, potential: null, potentialMon: null };
      return { species: s, grade: base.grade, letter: letter(base.grade), bestMove: base.bestMove, ...own };
    });
  });

  return { matchups: all, matchup, rows, bonus, metaLoading };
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
