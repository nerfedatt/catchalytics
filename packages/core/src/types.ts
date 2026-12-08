// Shapes of the game data we extract (see apps/cli/src/extract.mjs) and of the slim file the web app loads.

export type StatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type Stats = Record<StatKey, number>;
export type TypeKey = string;

export interface Move {
  name: string;
  type: TypeKey;
  power: number;
  acc: number;
  cat: 'phys' | 'spec' | 'status';
}

/** One species as the game's POKEDEX stores it (only the fields we use). */
export interface RawSpecies {
  id: number;
  name: string;
  key: string;
  types: TypeKey[];
  stats: Stats;
  captureRate: number;
  legendary: boolean;
  mythical: boolean;
  baby?: boolean;
  learn: [number, string][];
}

export type RegionKey = 'kanto' | 'johto' | 'hoenn' | 'sinnoh' | 'unova' | 'kalos';

export interface Tier {
  key: string;
  label: string;
  color: string;
}

/** A species in the slim data file: what the dashboard needs, nothing more. */
export interface Species {
  id: number;
  name: string;
  nameFr: string;
  types: TypeKey[];
  stats: Stats;
  bst: number;
  legendary: boolean;
  mythical: boolean;
  baby: boolean;
  region: RegionKey;
  /** Index into `tiers` (0 common … 3 legendary). */
  tier: number;
  /** True when nothing evolves from it. */
  final: boolean;
  /** Damaging moves it can use by Lv100. */
  moves: string[];
}

export interface Theme {
  key: string;
  name: string;
  types: TypeKey[];
}

export interface BlocBoss {
  id: number;
  moves: string[];
}

export interface GameData {
  version: string;
  build: string;
  extractedAt: string;
  types: Record<TypeKey, { name: string; color: string }>;
  typeChart: Record<TypeKey, Record<TypeKey, number>>;
  tiers: Tier[];
  species: Species[];
  moves: Record<string, Move>;
  rules: {
    rankStat: number;
    rankMax: number;
    themeBonus: number;
    shinyDexMax: number;
    shinyDexSteps: number;
    themes: Theme[];
    blocBosses: BlocBoss[];
  };
}
