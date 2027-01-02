import type { TypeKey } from './types.ts';

export type TypeChart = Record<TypeKey, Record<TypeKey, number>>;

/** Damage multiplier of an attack type against a defender's types (missing entries are ×1). */
export function effectiveness(chart: TypeChart, attack: TypeKey, defender: TypeKey[]): number {
  const row = chart[attack];
  let m = 1;
  if (row) for (const t of defender) m *= row[t] ?? 1;
  return m;
}
