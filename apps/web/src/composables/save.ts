import { computed, shallowRef } from 'vue';
import { ownedSpecies, parseSave, type RawSave } from '@pokecatch/core';

// The save only ever lives in this browser (localStorage). Nothing is uploaded anywhere.
const KEY = 'pctk.save';
const save = shallowRef<RawSave | null>(null);
const loadedAt = shallowRef<number | null>(null);

try {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    save.value = parseSave(raw);
    loadedAt.value = Number(localStorage.getItem(`${KEY}.at`)) || null;
  }
} catch {
  localStorage.removeItem(KEY);
}

function setSave(text: string) {
  save.value = parseSave(text); // throws on anything that isn't a save
  loadedAt.value = Date.now();
  try {
    localStorage.setItem(KEY, text);
    localStorage.setItem(`${KEY}.at`, String(loadedAt.value));
  } catch {
    /* too big to remember: still usable this session */
  }
}

export function useSave() {
  const owned = computed(() => (save.value ? ownedSpecies(save.value) : null));
  return {
    save,
    owned,
    loadedAt,
    loadText: setSave,
    async loadFile(file: File) {
      setSave(await file.text());
    },
    /** Dev server only: private/save.json written by `npm run save:export`. */
    async loadLocal() {
      const r = await fetch('/local-save.json');
      if (!r.ok) throw new Error(await r.text());
      setSave(await r.text());
    },
    clear() {
      save.value = null;
      loadedAt.value = null;
      localStorage.removeItem(KEY);
      localStorage.removeItem(`${KEY}.at`);
    },
  };
}

/** The game's day key: days roll over at midnight Paris time. */
export function gameDay(t = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(t);
}
