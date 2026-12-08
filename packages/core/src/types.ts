// Shapes of the game data we extract (see apps/cli/src/extract.ts) and of the slim file the web app loads.

export type StatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type Stats = Record<StatKey, number>;
export type TypeKey = string;

export interface Move {
  name: string;
  type: TypeKey;
  /** In the slim file: the power the game fights with (signature powers, overrides, multi-hit averages). */
  power: number;
  /** In the slim file: the game's accuracy, which comes from power (CONFIG.ACC_CURVE). */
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
  /** Damaging moves from the game's runtime learnset (pre-evolution moves included): [level, move], by level, up to Lv100. */
  learn: [number, string][];
}

export interface Theme {
  key: string;
  name: string;
  /** The foes' types (there's no stat bonus for your Pokémon of these types since v0.4.82). */
  types: TypeKey[];
  /** Guard pool: the 10 highest-BST fully evolved non-legendary Sinnoh species with a theme type. */
  guards: number[];
  /** Wild pool by the last dex number of the regions you've finished (151, 251, 386, 493, 649, 721). */
  wild: Record<string, number[]>;
}

/** Underground floor rules (CONFIG.UNDERGROUND), see core/underground.ts. */
export interface UndergroundRules {
  lv0: number;
  step: number;
  guardEvery: number;
  guardMult: number;
  /** Foe ranks: from floor `from`, +1 every `every` floors up to `max`; after that +`after` strength per floor. */
  ranks: { from: number; every: number; after: number; max: number };
  startFloors: number[];
}

/** Battle constants (CONFIG). */
export interface BattleRules {
  levelGap: number;
  /** Mean damage roll the game uses for its own matchup estimate. */
  rollMean: number;
  /** Foes' damage multiplier by fight kind (Underground fights are "trainer"). */
  enemyDamage: Record<string, number>;
  /** Battle max HP = stat HP × min(hpLevelMax, 1 + hpLevelScale·L/100) × hpBoost. */
  hpLevelMax: number;
  hpLevelScale: number;
  hpBoost: number;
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
    shinyDexMax: number;
    shinyDexSteps: number;
    themes: Theme[];
    blocBosses: BlocBoss[];
    /** Type effectiveness is clamped to this range in battle. */
    typeEffMin: number;
    typeEffMax: number;
    underground: UndergroundRules;
    battle: BattleRules;
  };
}
