// Forms (Megas, Primals, Rotom, Arceus plates, Unown letters, event Pokémon…) live in `GameData.forms`, apart from
// the 721 species, so pools, dex counts and shiny bonuses keep working on species only.
import { baseSpeciesId } from './regions.ts';
import type { GameData, Species } from './types.ts';

/** Species and every form, for looking up a Pokémon by its id. */
export function allSpecies(d: GameData): Species[] {
  return [...d.species, ...(d.forms ?? [])];
}

/** Species plus the forms worth their own entry (Megas, Primals, forms with their own stats or types, event Pokémon). */
export function listedSpecies(d: GameData): Species[] {
  return [...d.species, ...(d.forms ?? []).filter((f) => !f.cosmetic)];
}

/** The entry a Pokémon with this id uses: its own form if known, else its base species. */
export function speciesOf(byId: Map<number, Species>, id: number): Species | undefined {
  return byId.get(id) ?? byId.get(baseSpeciesId(id));
}

/** The id a Pokémon is listed under: its form when that form has its own entry, else its base species. */
export function listedIdOf(d: GameData): (id: number) => number {
  const forms = new Map((d.forms ?? []).map((f) => [f.id, f]));
  return (id) => {
    const f = forms.get(id);
    return f ? (f.cosmetic ? f.base! : id) : baseSpeciesId(id);
  };
}
