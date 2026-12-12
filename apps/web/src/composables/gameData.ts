import { shallowRef } from 'vue';
import { allSpecies, type GameData, type Species } from '@pokecatch/core';

const data = shallowRef<GameData | null>(null);
const error = shallowRef<string | null>(null);
let loading: Promise<void> | null = null;

/** Game data extracted by `npm run extract` (data/web/game.json, served as /game.json). Loaded once. */
export function useGameData() {
  // Revalidate each load: the app's code is versioned by file name, the data isn't, so a cached copy could lag behind it.
  loading ??= fetch(`${import.meta.env.BASE_URL}game.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`game.json: HTTP ${r.status}. Run \`npm run extract\` first.`))))
    .then((d: GameData) => {
      data.value = d;
    })
    .catch((e: Error) => {
      error.value = e.message;
    });
  return { data, error };
}

export function speciesById(d: GameData): Map<number, Species> {
  return new Map(allSpecies(d).map((s) => [s.id, s]));
}

/** Sprites come from the game's own site, loaded lazily by the browser; nothing is copied into this repo. */
export function spriteUrl(id: number, shiny = false): string {
  return `https://pokecatch-online.app/assets/pokemon/${shiny ? 'shiny/' : ''}${id}.png`;
}

/**
 * The game's art (`assets/pokemon/art/`), as on its Pokémon card: animated, or its still frame. Exists up to No. 721
 * and for forms (ids from 10000: Megas, Rotom forms, event Pokémon…); fall back to spriteUrl on error.
 */
export function artUrl(id: number, shiny = false, still = false): string {
  if (id > 721 && id < 10000) return spriteUrl(id, shiny);
  return `https://pokecatch-online.app/assets/pokemon/art/${shiny ? 'shiny/' : ''}${still ? `still/${id}.png` : `${id}.gif`}`;
}

/** An item's icon on the game's site (the Link Cable has its own, as in the game). */
export function itemUrl(key: string): string {
  return key === 'link-cable'
    ? 'https://pokecatch-online.app/assets/ui/link-cable.svg'
    : `https://pokecatch-online.app/assets/items/${key}.png`;
}
