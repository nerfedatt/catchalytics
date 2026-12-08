import { shallowRef } from 'vue';
import type { GameData, Species } from '@pokecatch/core';

const data = shallowRef<GameData | null>(null);
const error = shallowRef<string | null>(null);
let loading: Promise<void> | null = null;

/** Game data extracted by `npm run extract` (data/web/game.json, served as /game.json). Loaded once. */
export function useGameData() {
  loading ??= fetch(`${import.meta.env.BASE_URL}game.json`)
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
  return new Map(d.species.map((s) => [s.id, s]));
}

/** Sprites come from the game's own site, loaded lazily by the browser; nothing is copied into this repo. */
export function spriteUrl(id: number, shiny = false): string {
  return `https://pokecatch-online.app/assets/pokemon/${shiny ? 'shiny/' : ''}${id}.png`;
}
