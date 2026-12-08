import { shallowRef } from 'vue';

/**
 * Reference grades from the old PokeCatch Scorer (Bobastic/PokeCatchScorer), pulled by `npm run scorer` into
 * data/web/scorer.json. Grades are its own (0–200, 100 = median); we only re-rank and filter them.
 */
export interface RefGrades {
  /** Offense, defense and speed grades per Pokémon (index into `pokemon`); missing ones don't apply. */
  o?: number[];
  d?: number[];
  s?: number[];
}
export interface RefPokemon {
  id: string;
  name: string;
  /** Pokédex number; forms are id × 100 + n (e.g. 47901). */
  dex: number;
  types: string[];
  rarity: 'common' | 'uncommon' | 'rare' | 'legendary';
}
export interface RefBoss extends RefGrades {
  id: string;
  region?: string;
}
export interface RefBiome extends RefGrades {
  id: string;
  name: string;
  types: string[];
  best?: number[];
  teams?: number[][];
}
export interface RefTrainer extends RefGrades {
  region: string;
  name: string;
  types: string[];
  champion: boolean;
  team: number[];
}
export interface ScorerRef {
  source: string;
  built: string;
  version: string;
  pulledAt: string;
  pokemon: RefPokemon[];
  regions: [string, number][];
  bosses: RefBoss[];
  biomes: RefBiome[];
  tower: RefGrades & { opponents: number };
  league: RefTrainer[];
  chasm: RefGrades & { name: string; leader: string; rank: number; opponents: number; actions: number[] };
  en: Record<string, string>;
}

const state = shallowRef<ScorerRef | null>(null);
const error = shallowRef<string | null>(null);
let loading: Promise<void> | null = null;

export function useScorerRef() {
  loading ??= fetch(`${import.meta.env.BASE_URL}scorer.json`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`scorer.json: HTTP ${r.status}. Run \`npm run scorer\` first.`))))
    .then((d: ScorerRef) => void (state.value = d))
    .catch((e: Error) => void (error.value = e.message));
  return { ref: state, error };
}

/** The scorer's own value of one fight: the mean of the grades it has (`value`). */
export function valueOf(m: RefGrades, i: number): number {
  const ks = (['o', 'd', 's'] as const).filter((k) => m[k]);
  return ks.length ? ks.reduce((a, k) => a + (m[k]![i] ?? 0), 0) / ks.length : 0;
}

/** Grades averaged over a list of fights (`mean`). */
export function meanGrades(list: RefGrades[], n: number): RefGrades {
  const out: RefGrades = {};
  for (const k of ['o', 'd', 's'] as const) {
    if (!list[0]?.[k]) continue;
    out[k] = Array.from({ length: n }, (_, i) => list.reduce((a, m) => a + (m[k]![i] ?? 0), 0) / list.length);
  }
  return out;
}

/** Base species of a scorer Pokémon (forms are dex × 100 + n). */
export const refBaseDex = (dex: number): number => (dex > 1000 ? Math.floor(dex / 100) : dex);

/** The scorer's tabs, in its order. */
export const REF_TABS = ['overall', 'bosses', 'biomes', 'tower', 'league', 'chasm'] as const;
export type RefTab = (typeof REF_TABS)[number];
export const REF_FIELDS = ['bosses', 'biomes', 'tower', 'league', 'chasm'] as const;
export type RefField = (typeof REF_FIELDS)[number];
export const REF_DEFAULT_FIELDS: RefField[] = ['bosses', 'biomes', 'tower'];
export const REF_LABELS: Record<RefTab, string> = {
  overall: 'Overall',
  bosses: 'Bosses',
  biomes: 'Underground',
  tower: 'Tower',
  league: 'League',
  chasm: 'Giant Chasm Carry',
};
