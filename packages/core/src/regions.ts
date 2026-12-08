import type { RegionKey } from './types.ts';

/** National dex ranges per region, in game order. */
export const REGIONS: { key: RegionKey; name: string; from: number; to: number }[] = [
  { key: 'kanto', name: 'Kanto', from: 1, to: 151 },
  { key: 'johto', name: 'Johto', from: 152, to: 251 },
  { key: 'hoenn', name: 'Hoenn', from: 252, to: 386 },
  { key: 'sinnoh', name: 'Sinnoh', from: 387, to: 493 },
  { key: 'unova', name: 'Unova', from: 494, to: 649 },
  { key: 'kalos', name: 'Kalos', from: 650, to: 721 },
];

export function regionOf(id: number): RegionKey {
  const base = baseSpeciesId(id);
  return (REGIONS.find((r) => base >= r.from && base <= r.to) ?? REGIONS[0]).key;
}

/** Forms use ids like 49313 (Arceus Ghost) or 64801: the species id times 100 plus a form number. */
export function baseSpeciesId(id: number): number {
  return id >= 10000 ? Math.floor(id / 100) : id;
}
