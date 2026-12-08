import { computed, type Ref } from 'vue';
import {
  baseSpeciesId,
  gradeScale,
  letter,
  matchups,
  scoreIn,
  shinyBonusByRegion,
  statContextOf,
  type GameData,
  type Matchup,
  type SaveMon,
  type Species,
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

const gradeCache = new Map<string, Map<number, { grade: number; bestMove: string | null }>>();

function speciesGrades(data: GameData, mu: Matchup, shinyBonus: number) {
  const key = `${data.build}|${mu.key}|${shinyBonus}`;
  let out = gradeCache.get(key);
  if (!out) {
    const g = gradeScale(data, mu);
    out = new Map(
      data.species.map((s) => {
        const d = scoreIn(data, s, mu, { level: 100, rank: 0, shinyBonus });
        return [s.id, { grade: g(d.score), bestMove: d.bestMove }];
      }),
    );
    gradeCache.set(key, out);
  }
  return out;
}

export function useRankings(data: Ref<GameData | null>, matchupKey: Ref<string>, shiny: Ref<boolean>) {
  const { save, owned } = useSave();
  const all = computed(() => (data.value ? matchups(data.value) : []));
  const matchup = computed(() => all.value.find((m) => m.key === matchupKey.value) ?? all.value[0]);
  const bonus = computed(() => (save.value && data.value ? shinyBonusByRegion(save.value, data.value) : null));

  const rows = computed<RankRow[]>(() => {
    const d = data.value,
      mu = matchup.value;
    if (!d || !mu) return [];
    // Without a save, shiny mode assumes the old flat +10%.
    const generic = speciesGrades(d, mu, shiny.value ? 0.1 : 0);
    const scale = gradeScale(d, mu);
    const mineMap = shiny.value ? owned.value?.shiny : owned.value?.normal;
    return d.species.map((s) => {
      const base = generic.get(s.id)!;
      const mine = mineMap?.get(baseSpeciesId(s.id)) ?? null;
      const myGrade = mine && bonus.value ? scale(scoreIn(d, s, mu, statContextOf(mine, bonus.value)).score) : null;
      return { species: s, grade: base.grade, letter: letter(base.grade), bestMove: base.bestMove, mine, myGrade };
    });
  });

  return { matchups: all, matchup, rows };
}
