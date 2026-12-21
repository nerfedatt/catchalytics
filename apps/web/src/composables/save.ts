import { computed, shallowRef } from 'vue';
import { allMons, listedIdOf, ownedSpecies, parseSave, type MonPlace, type RawSave } from '@pokecatch/core';
import { requestExtensionSave } from './extension.ts';
import { useGameData } from './gameData.ts';
import { copyLater, fromPasted, toSaveCode } from './saveCode.ts';

// The save only ever lives in this browser (localStorage). Nothing is uploaded anywhere.
const KEY = 'pctk.save';
const save = shallowRef<RawSave | null>(null);
const loadedAt = shallowRef<number | null>(null);
/** The loaded save as text, for "Copy for phone" (kept here too when it was too big for localStorage). */
let saveText: string | null = null;

try {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    save.value = parseSave(raw);
    saveText = raw;
    loadedAt.value = Number(localStorage.getItem(`${KEY}.at`)) || null;
  }
} catch {
  localStorage.removeItem(KEY);
}

function setSave(text: string) {
  save.value = parseSave(text); // throws on anything that isn't a save
  saveText = text;
  loadedAt.value = Date.now();
  try {
    localStorage.setItem(KEY, text);
    localStorage.setItem(`${KEY}.at`, String(loadedAt.value));
  } catch {
    /* too big to remember: still usable this session */
  }
}

/** Where each Pokémon is (PC, Day Care, Underground, trade), by uid. One map for every page. */
const places = computed(() => new Map<string, MonPlace>(save.value ? allMons(save.value).map((x) => [x.mon.uid, x.where]) : []));

/** Save time as the game wrote it (ms), for comparing two copies. */
const savedAt = (s: RawSave | null) => Number(s?.updatedAt) || 0;

/**
 * On start: if the extension holds a newer save than the one remembered here, load it. Silent when there's no
 * extension or nothing newer.
 */
export async function syncFromExtension() {
  const r = await requestExtensionSave();
  if (!r?.text) return;
  try {
    const next = parseSave(r.text);
    if (!save.value || savedAt(next) > savedAt(save.value)) setSave(r.text);
  } catch {
    /* not a save: ignore */
  }
}

export function useSave() {
  const { data } = useGameData();
  const owned = computed(() => (save.value ? ownedSpecies(save.value, data.value ? listedIdOf(data.value) : undefined) : null));
  return {
    save,
    owned,
    places,
    loadedAt,
    /** Pasted text: the save JSON or a save code. */
    async loadText(text: string) {
      if (!text.trim()) throw new Error('Nothing to load: paste the save or a save code first.');
      setSave(await fromPasted(text));
    },
    /** Reads the clipboard (the phone asks first). */
    async loadClipboard() {
      let text: string;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        throw new Error("Can't read the clipboard here: use Paste save and paste it into the box.");
      }
      if (!text.trim()) throw new Error('The clipboard is empty. Copy the save code or the save first.');
      setSave(await fromPasted(text));
    },
    /** Copies the loaded save as a save code, to paste into Catchalytics on a phone. */
    async copyForPhone() {
      if (!saveText) throw new Error('Load a save first.');
      await copyLater(toSaveCode(saveText));
    },
    async loadFile(file: File) {
      setSave(await fromPasted(await file.text()));
    },
    /** From the Catchalytics extension, which reads the save on the game's page in this browser. */
    async loadExtension() {
      const r = await requestExtensionSave();
      if (!r) throw new Error('The Catchalytics extension did not answer. Is it installed and enabled for this page?');
      if (!r.text) throw new Error(r.error ?? "The extension has no save yet: open Poke'Catch once in this browser.");
      setSave(r.text);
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
      saveText = null;
      localStorage.removeItem(KEY);
      localStorage.removeItem(`${KEY}.at`);
    },
  };
}

export { gameDay } from '@pokecatch/core';
