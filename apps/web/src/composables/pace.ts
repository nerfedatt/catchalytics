import { computed, ref, watch, type Ref } from 'vue';
import { allSpecies, lapPace, speciesOf, statContextOf, type GameData, type LapPace } from '@pokecatch/core';
import type { WireCandidate } from '../workers/simTypes.ts';
import { useShinyBonus } from './rankings.ts';
import { useSave } from './save.ts';
import { simulate } from './sim.ts';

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
  /** The chapter being played (`adv.chapter`). */
  chapter?: number;
}
export interface Pace {
  msPerKo: number;
  speed: number;
  /** Measured from your saves (KOs and hours between them), or the default. */
  kos?: number;
  hours?: number;
  measured: boolean;
  /** The chapter the pace was measured in. */
  chapter: number;
}

const KEY = 'pctk.paceSnaps2';
/** Measured on a real save (2026-12-12, speed ×4, Lv100 team, looping Heat Badge): 1,777 KOs in 2.1 h. ×1 is 2.5× slower (SPEED_PACE). */
const DEFAULT_CHAPTER = 34;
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
        const ch = Number((s?.adv as { chapter?: number } | undefined)?.chapter);
        if (Number.isFinite(ch)) snap.chapter = ch;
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
      if (kos >= MIN_KOS && dt > 0)
        return { msPerKo: dt / kos, speed, kos, hours: dt / 3600_000, measured: true, chapter: last.chapter ?? DEFAULT_CHAPTER };
    }
    return { msPerKo: DEFAULT_MS[speed] ?? DEFAULT_MS[4], speed, measured: false, chapter: DEFAULT_CHAPTER };
  });
}

export interface TeamPace extends LapPace {
  /** Your team's mean actions per KO in each chapter (the lap sim). */
  actions: (number | null)[];
}

const lapCache = new Map<string, (number | null)[]>();

/**
 * Per-chapter ms per KO for your current team: the lap sim (actions a KO takes against each chapter's foes, run in the
 * worker, cached by team) plus the steps that aren't attacks, calibrated on your measured pace. Null until it's done.
 */
export function useTeamPace(data: Ref<GameData | null>) {
  const { save } = useSave();
  const bonus = useShinyBonus(data);
  const pace = usePace();
  const actions = ref<(number | null)[] | null>(null);
  const team = computed<WireCandidate[]>(() => {
    const d = data.value,
      s = save.value,
      b = bonus.value;
    if (!d || !s || !b) return [];
    const byId = new Map(allSpecies(d).map((x) => [x.id, x]));
    return (s.team ?? []).flatMap((uid) => {
      const m = s.mons.find((x) => x.uid === uid);
      const sp = m && speciesOf(byId, m.id);
      return m && sp ? [{ id: sp.id, ctx: statContextOf(m, b), key: m.uid }] : [];
    });
  });
  let run = 0;
  watch(
    [data, team],
    async ([d, t]) => {
      const id = ++run;
      if (!d || !t.length) return void (actions.value = null);
      const key = JSON.stringify(t.map((c) => [c.id, c.ctx]));
      const hit = lapCache.get(key);
      if (hit) return void (actions.value = hit);
      actions.value = null;
      const r = await simulate(d, { kind: 'lap', team: t }).catch(() => null);
      if (id !== run || r?.kind !== 'lap') return;
      lapCache.set(key, r.actions);
      actions.value = r.actions;
    },
    { immediate: true },
  );
  const teamPace = computed<TeamPace | null>(() => {
    const d = data.value,
      a = actions.value,
      p = pace.value;
    if (!d || !a) return null;
    return { ...lapPace(d, a, { msPerKo: p.msPerKo, speed: p.speed, chapter: p.chapter }), actions: a };
  });
  return { pace, teamPace, simulating: computed(() => !!team.value.length && !actions.value) };
}
