import { ref } from 'vue';
import { BLOC_TASTES, towerWeek, type GameData, type TowerStage, type WorldBossTile } from '@pokecatch/core';

// Talks to the Catchalytics browser extension, when it's installed. Its content script on this page answers
// window messages from this origin only. The save stays in this browser.
const PAGE = 'catchalytics-page';
const EXT = 'catchalytics-ext';

/** True once the extension has answered on this page. */
export const extensionPresent = ref(false);

/** What the extension read on the game's home screen (shown to you there already). */
export interface LiveData {
  candy?: { day: string; type: string };
  bloc?: { day: string; name: string; item: string | null };
  raid?: { day: string; id: number; canReroll: boolean };
  /** The Underground screen's expeditions as last shown in the game: floor so far and bag. `at`: when read (ms). */
  under?: { at: number; bays: LiveUnderBay[] };
  /** The World Boss tile as last shown in the game. */
  wb?: WorldBossTile;
  /** Friends' Pokémon listed in the game's team picker today. `by`: "Lent by …" as the game words it. */
  lend?: { day: string; mons: LentMon[] };
  /** The Battle Tower's climb as last shown in the game, and the week it was for. */
  tower?: { week: string; stages: TowerStage[] };
}

export interface LentMon {
  uid: string;
  id: number;
  shiny: boolean;
  level: number;
  rank: number;
  by: string;
  locked: boolean;
}

export interface LiveUnderBay {
  bay: number;
  /** `run` under way; `done` / `ko` over. */
  state: string;
  floor: number | null;
  money: number;
  /** Tooltip key (`item:rare-candy`, `geode:2`, `item:event-shard`, `plate:fire`, `fossil:138`), count, icon URL. */
  items: { key: string; n: number; icon: string | null }[];
}

const setLive = (v: unknown) => {
  if (!v || typeof v !== 'object') return;
  live.value = v as LiveData;
  localStorage.setItem('pctk.live', JSON.stringify(live.value));
};

/** The latest live data from the extension, kept for this browser. */
export const live = ref<LiveData>(readLive());
function readLive(): LiveData {
  try {
    return JSON.parse(localStorage.getItem('pctk.live') ?? '{}') as LiveData;
  } catch {
    return {};
  }
}

export interface ExtensionSave {
  /** The raw `gachamon-save-v1` text, or null when the extension has none yet. */
  text: string | null;
  /** When the extension read it from the game's page (ms). */
  at: number;
  error?: string;
  live?: LiveData | null;
}

const fromExtension = (e: MessageEvent) => e.source === window && e.origin === location.origin && e.data?.source === EXT;

window.addEventListener('message', (e) => {
  if (fromExtension(e) && e.data.type === 'hello') extensionPresent.value = true;
  if (fromExtension(e) && e.data.type === 'live') setLive(e.data.live);
});
window.postMessage({ source: PAGE, type: 'ping' }, location.origin);

/** Asks the extension for the latest save (it re-reads an open game tab first). Null when no extension answers. */
export function requestExtensionSave(timeout = 4000): Promise<ExtensionSave | null> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (v: ExtensionSave | null) => {
      clearTimeout(timer);
      window.removeEventListener('message', on);
      resolve(v);
    };
    const on = (e: MessageEvent) => {
      if (!fromExtension(e) || e.data.type !== 'save' || e.data.id !== id) return;
      extensionPresent.value = true;
      const { text, at, error } = e.data;
      setLive(e.data.live);
      done({ text: typeof text === 'string' ? text : null, at: Number(at) || 0, error: typeof error === 'string' ? error : undefined });
    };
    const timer = setTimeout(() => done(null), timeout);
    window.addEventListener('message', on);
    window.postMessage({ source: PAGE, type: 'get-save', id }, location.origin);
  });
}

/** This week's Battle Tower climb from the extension. Null when it hasn't read this week's. */
export function liveClimb(d: GameData | null): TowerStage[] | null {
  const t = live.value.tower;
  if (!d || !t || t.week !== towerWeek()) return null;
  const stages = t.stages.filter((s) => s.types.length && s.types.every((k) => k in d.types));
  return stages.length ? stages : null;
}

/** Today's Pokéblock boss and taste from the extension, matched to the game's boss list. Null when unknown or not today. */
export function liveBloc(d: GameData | null, day: string): { id: number; taste: string | null } | null {
  const b = live.value.bloc;
  if (!d || !b || b.day !== day) return null;
  const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const name = fold(b.name);
  const boss = (d.rules.blocBosses ?? [])
    .map((x) => d.species.find((s) => s.id === x.id))
    .find((s) => s && (fold(s.name) === name || fold(s.nameFr ?? '') === name));
  if (!boss) return null;
  const flavor = /^taste-(\w+)$/.exec(b.item ?? '')?.[1];
  const taste = flavor
    ? (BLOC_TASTES.find((t) => t.flavor.toLowerCase() === flavor)?.key ?? null)
    : b.item === 'mystery-candy'
      ? (d.rules.bloc?.MULTI.TASTE ?? 'all')
      : null;
  return { id: boss.id, taste };
}
