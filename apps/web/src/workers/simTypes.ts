import type {
  BlocEstimate,
  CandyFloorEstimate,
  FightPlace,
  LegendEstimate,
  LegendRole,
  LegendTier,
  SlotMargin,
  StatContext,
  TeamReason,
} from '@pokecatch/core';

/** A candidate sent to the worker: species id, battle context and save uid (`shiny` counts in the team rules and legend zones). */
export interface WireCandidate {
  id: number;
  ctx: StatContext;
  key: string;
  shiny?: boolean;
}

/** Where a legend fight happens: zone, boss (its form), tier, arena weather and night. */
export interface WireLegendSetup {
  zone: number;
  foe: number;
  tier: LegendTier;
  weather: string | null;
  night: boolean;
  /** Arceus Elite: the week's forms and multipliers. */
  trio?: number[];
  hpx?: number[];
}

export type SimRequest =
  /** `place`: where you are in the adventure, when it caps your team (the current team is also estimated from there). */
  | { kind: 'bloc'; pool: WireCandidate[]; current: WireCandidate[]; boss: number; taste: string; place?: FightPlace }
  | { kind: 'candy'; pool: WireCandidate[]; current: WireCandidate[]; type: string; dexMax: number }
  /** What comes after a suggested team, asked once it's shown: level-ups that help it, and for Candy the pool's order. */
  | { kind: 'blocMore'; pool: WireCandidate[]; team: WireCandidate[]; dmgBy: number[]; boss: number; taste: string }
  | { kind: 'candyMore'; pool: WireCandidate[]; team: WireCandidate[]; type: string; dexMax: number }
  /** Why each Candy Factory member is there (or not): reasons and margins for the suggested and the current team. */
  | { kind: 'candyWhy'; pool: WireCandidate[]; team: WireCandidate[]; current: WireCandidate[]; type: string; dexMax: number }
  | { kind: 'legend'; pool: WireCandidate[]; current: WireCandidate[]; setup: WireLegendSetup }
  /** One team's win rate in a legend fight, for a team you edited by hand. */
  | { kind: 'legendCheck'; team: WireCandidate[]; setup: WireLegendSetup }
  /** A hand-edited Pokéblock or Candy Factory team, scored like the suggestion's final estimate. */
  | { kind: 'blocCheck'; team: WireCandidate[]; boss: number; taste: string }
  | { kind: 'candyCheck'; team: WireCandidate[]; type: string; dexMax: number }
  | { kind: 'lap'; team: WireCandidate[] };

export interface WirePick {
  after: WireCandidate;
  replaces: string | null;
  gain: number;
  what: string;
}

export type SimResponse =
  | { kind: 'lap'; actions: (number | null)[] }
  | {
      kind: 'bloc';
      team: WireCandidate[];
      estimate: BlocEstimate;
      current: BlocEstimate | null;
      /** The current team fighting from `place`. */
      here: BlocEstimate | null;
    }
  | { kind: 'blocMore'; picks: WirePick[] }
  | {
      kind: 'candy';
      team: WireCandidate[];
      estimate: CandyFloorEstimate;
      current: CandyFloorEstimate | null;
    }
  | {
      kind: 'candyMore';
      picks: WirePick[];
      /** The whole pool (save uids), best first by its Candy score here: the order of the team pickers. */
      order: string[];
    }
  | { kind: 'candyWhy'; reasons: TeamReason[][]; margins: SlotMargin[]; currentReasons: TeamReason[][]; currentMargins: SlotMargin[] }
  | {
      kind: 'legend';
      team: WireCandidate[];
      estimate: LegendEstimate;
      roles: LegendRole[][];
      /** Per suggested member: its best replacement (save uid), that team's win rate, and the win rate the swap loses. */
      margins: { alt: string | null; win: number; delta: number }[];
      /** The best team on paper, without fights. */
      paper: WireCandidate[];
      paperEstimate: LegendEstimate;
      current: LegendEstimate | null;
      currentRoles: LegendRole[][] | null;
    }
  | { kind: 'legendCheck'; estimate: LegendEstimate; roles: LegendRole[][] }
  | { kind: 'blocCheck'; estimate: BlocEstimate }
  | { kind: 'candyCheck'; estimate: CandyFloorEstimate };
