import { computed, watch } from 'vue';
import { useSave } from './save.ts';

// Your adventure pace: ms per foe knocked out, heals, item finds, catches and other steps included. The game moves one step per action
// (ACTION_MS ÷ the speed's pace), so a lap's length depends on how many actions its fights take; the save keeps no laps
// per chapter. We measure it instead: each save loaded here is kept as a snapshot (time played + away, KOs), and
// two snapshots at the same speed give time over KOs (per KO, not per fight: a League fight is 3 to 6 KOs). Kept in
// this browser only.

interface Snap {
  /** Save time (ms). */
  at: number;
  /** Foes knocked out (`stats.ko`). */
  ko: number;
  /** playMs + awayMs. */
  t: number;
  speed: number;
}
export interface Pace {
  msPerKo: number;
  speed: number;
  /** Measured from your saves (KOs and hours between them), or the default. */
  kos?: number;
  hours?: number;
  measured: boolean;
}

const KEY = 'pctk.paceSnaps2';
/** Measured on a real save (2026-12-12, speed ×4, Lv100 team): 1,777 KOs in 2.1 h. ×1 is 2.5× slower (SPEED_PACE). */
const DEFAULT_MS: Record<number, number> = { 4: 4240, 1: 4240 * 2.5 };
const MIN_KOS = 200;
const MAX_GAP = 3 * 24 * 3600_000;

const read = (): Snap[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

let watching = false;
export function usePace() {
  const { save } = useSave();
  if (!watching) {
    watching = true;
    watch(
      save,
      (s) => {
        const st = (s as { stats?: { ko?: number; playMs?: number; awayMs?: number } } | null)?.stats;
        const at = Number(s?.updatedAt) || 0;
        if (!st?.ko || !at) return;
        const snap: Snap = {
          at,
          ko: st.ko,
          t: (st.playMs ?? 0) + (st.awayMs ?? 0),
          speed: Number((s?.adv as { speed?: number } | undefined)?.speed) || 1,
        };
        const list = read().filter((x) => x.at !== snap.at);
        list.push(snap);
        list.sort((a, b) => a.at - b.at);
        localStorage.setItem(KEY, JSON.stringify(list.slice(-40)));
      },
      { immediate: true },
    );
  }
  return computed<Pace>(() => {
    void save.value;
    const list = read();
    const last = list[list.length - 1];
    const speed = last?.speed ?? 4;
    // The furthest-back snapshot at the same speed, within 3 days, with enough KOs in between.
    for (const a of list) {
      if (!last || a === last || a.speed !== last.speed || last.at - a.at > MAX_GAP) continue;
      const kos = last.ko - a.ko,
        dt = last.t - a.t;
      if (kos >= MIN_KOS && dt > 0) return { msPerKo: dt / kos, speed, kos, hours: dt / 3600_000, measured: true };
    }
    return { msPerKo: DEFAULT_MS[speed] ?? DEFAULT_MS[4], speed, measured: false };
  });
}
