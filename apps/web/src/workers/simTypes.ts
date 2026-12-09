import type { BlocEstimate, CandyFloorEstimate, StatContext } from '@pokecatch/core';

/** A candidate sent to the worker: species id, battle context and save uid. */
export interface WireCandidate {
  id: number;
  ctx: StatContext;
  key: string;
}

export type SimRequest =
  | { kind: 'bloc'; pool: WireCandidate[]; current: WireCandidate[]; boss: number; taste: string }
  | { kind: 'candy'; pool: WireCandidate[]; current: WireCandidate[]; type: string; dexMax: number };

export interface WirePick {
  after: WireCandidate;
  replaces: string | null;
  gain: number;
  what: string;
}

export type SimResponse =
  | { kind: 'bloc'; team: WireCandidate[]; estimate: BlocEstimate; current: BlocEstimate | null; picks: WirePick[] }
  | { kind: 'candy'; team: WireCandidate[]; estimate: CandyFloorEstimate; current: CandyFloorEstimate | null; picks: WirePick[] };
