import type { TypeKey } from './types.ts';

export type TypeChart = Record<TypeKey, Record<TypeKey, number>>;

/** Damage multiplier of an attack type against a defender's types (missing entries are ×1). */
export function effectiveness(chart: TypeChart, attack: TypeKey, defender: TypeKey[]): number {
  return defender.reduce((m, t) => m * (chart[attack]?.[t] ?? 1), 1);
}
