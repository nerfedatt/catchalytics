import type { RegionKey } from './types.ts';

/** National dex ranges per region, in game order. Colours are the game's own (REGIONS[].color). */
export const REGIONS: { key: RegionKey; name: string; from: number; to: number; color: string }[] = [
  { key: 'kanto', name: 'Kanto', from: 1, to: 151, color: '#e3353b' },
  { key: 'johto', name: 'Johto', from: 152, to: 251, color: '#c9a227' },
  { key: 'hoenn', name: 'Hoenn', from: 252, to: 386, color: '#2f9e6e' },
  { key: 'sinnoh', name: 'Sinnoh', from: 387, to: 493, color: '#6f7fd8' },
  { key: 'unova', name: 'Unova', from: 494, to: 649, color: '#4a5260' },
  { key: 'kalos', name: 'Kalos', from: 650, to: 721, color: '#3b6fe0' },
];

export function regionOf(id: number): RegionKey {
  const base = baseSpeciesId(id);
  return (REGIONS.find((r) => base >= r.from && base <= r.to) ?? REGIONS[0]).key;
}

/**
 * Forms use ids like 49313 (Arceus Ghost) or 64801: the species id times 100 plus a form number.
 * Megas use 70000 + species·10 + n (70061 is Mega Charizard X). Event Pokémon (90025…) aren't arithmetic:
 * look them up in `GameData.forms` (`base`).
 */
export function baseSpeciesId(id: number): number {
  if (id >= 70000 && id < 80000) return Math.floor((id - 70000) / 10);
  return id >= 10000 ? Math.floor(id / 100) : id;
}
