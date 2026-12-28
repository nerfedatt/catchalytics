import { computed, ref, toRaw, watch, type Ref } from 'vue';
import {
  allMons,
  allSpecies,
  BUSY_PLACES,
  speciesOf,
  statContextOf,
  undominated,
  type GameData,
  type MonPlace,
  type SaveMon,
  type Species,
  type StatContext,
} from '@pokecatch/core';
import type { HelperJob } from '../workers/jobs.ts';
import type { SimRequest, SimResponse, WireCandidate } from '../workers/simTypes.ts';
// Inlined, like the helper threads (see pool.ts).
import SimWorker from '../workers/sim.worker.ts?worker&inline';
import { POOL_SIZE, runJobs } from './pool.ts';
import { useShinyBonus } from './rankings.ts';
import { useSave } from './save.ts';

let worker: Worker | null = null;
let sentData: GameData | null = null;
let seq = 0;
const pending = new Map<number, { ok: (r: SimResponse) => void; ko: (e: Error) => void }>();

/** Runs an event simulation in the background worker, which spreads its estimates over the helper threads. */
export function simulate(data: GameData, req: SimRequest): Promise<SimResponse> {
  if (!worker) {
    const w = new SimWorker();
    worker = w;
    // A dead worker answers nothing: fail what waits on it, and start a fresh one on the next request.
    w.onerror = (e) => {
      e.preventDefault();
      w.terminate();
      if (worker !== w) return;
      worker = null;
      sentData = null;
      const lost = [...pending.values()];
      pending.clear();
      for (const p of lost) p.ko(new Error(e.message || 'The simulator stopped. Reload the page.'));
    };
    w.onmessage = (e: MessageEvent<{ id: number; res?: SimResponse; error?: string; jid?: number; jobs?: HelperJob[] }>) => {
      const { jid, jobs } = e.data;
      if (jid != null) {
        runJobs(sentData!, jobs!).then(
          (results) => w.postMessage({ jid, results }),
          (err: Error) => w.postMessage({ jid, error: err.message }),
        );
        return;
      }
      const p = pending.get(e.data.id);
      pending.delete(e.data.id);
      if (e.data.error) p?.ko(new Error(e.data.error));
      else p?.ok(e.data.res!);
    };
  }
  const raw = toRaw(data);
  if (sentData !== raw) {
    worker.postMessage({ init: raw, threads: POOL_SIZE });
    sentData = raw;
  }
  const id = ++seq;
  return new Promise((ok, ko) => {
    pending.set(id, { ok, ko });
    worker!.postMessage({ id, req: JSON.parse(JSON.stringify(req)) });
  });
}

export interface OwnedMon {
  mon: SaveMon;
  sp: Species;
  where: MonPlace;
  wire: WireCandidate;
  /** Weighed at Lv100 instead of its level ("Level-ups" or "Rank-ups" pool option). */
  potential?: boolean;
  /** Weighed at rank V instead of its rank ("Rank-ups" pool option). */
  rankUp?: boolean;
}

/**
 * Who team suggestions may pick, on every page (kept in this browser):
 * - `busy`: also Pokémon in the Day Care or on an Underground expedition, as if you took them back first;
 * - `levelUp`: Pokémon below Lv100 weighed at Lv100 (same rank, shiny and taste), as if you levelled them first;
 * - `rankUp`: every Pokémon weighed at rank V and Lv100 (same shiny and taste), as if you ranked it up and levelled it back.
 */
export interface PoolOptions {
  busy: boolean;
  levelUp: boolean;
  rankUp: boolean;
}
const POOL_KEY = 'pctk.pool';
const poolOpts = ref<PoolOptions>({ busy: false, levelUp: false, rankUp: false, ...JSON.parse(localStorage.getItem(POOL_KEY) ?? '{}') });
watch(poolOpts, (v) => localStorage.setItem(POOL_KEY, JSON.stringify(v)), { deep: true });
export const usePoolOptions = () => poolOpts;

/** The pool for team suggestions from your Pokémon (`all`), with the pool options applied. */
export function suggestionPool<T extends { mon: SaveMon; sp: Species; where: MonPlace }>(
  all: T[],
  minLevel: number,
  opts: PoolOptions,
): T[] {
  const here = all.filter((x) => x.where === 'pc' || (opts.busy && BUSY_PLACES.includes(x.where)));
  if (!opts.levelUp && !opts.rankUp) return here.filter((x) => x.mon.level >= minLevel);
  // Low copies (eggs, hatchlings) join only when no other copy matches them on rank, level and shininess, as weighed
  // (with rank-ups, every copy is a rank V at Lv100): otherwise they add nothing but time. The usual pool stays whole,
  // so two bays can still each take a copy of one species.
  const weighed = new Map(here.map((x) => [x, opts.rankUp ? { ...x.mon, rank: RANK_MAX, level: 100 } : x.mon]));
  const low = new Set(
    undominated(
      here,
      (x) => weighed.get(x)!,
      (x) => x.sp.id,
    ).filter((x) => x.mon.level < minLevel),
  );
  return here.filter((x) => x.mon.level >= minLevel || low.has(x));
}

/** The top rank: "Include rank-ups" weighs every Pokémon at it. */
export const RANK_MAX = 5;

/**
 * A pool entry as the options weigh it: rank V and Lv100 with rank-ups, Lv100 with level-ups. `potential` and `rankUp`
 * say what it would take.
 */
export function weighedCtx(mon: SaveMon, ctx: StatContext, opts: PoolOptions): { ctx: StatContext; potential?: true; rankUp?: true } {
  const rankUp = opts.rankUp && (mon.rank ?? 0) < RANK_MAX;
  const potential = (opts.levelUp || opts.rankUp) && mon.level < 100;
  if (!rankUp && !potential) return { ctx };
  return {
    ctx: { ...ctx, level: 100, ...(rankUp ? { rank: RANK_MAX } : {}) },
    ...(potential || rankUp ? { potential: true as const } : {}),
    ...(rankUp ? { rankUp: true as const } : {}),
  };
}

/** Your Pokémon that can join an event team: in the PC (or busy, with that option), from `minLevel` (or any, with level-/rank-ups). */
export function useCandidates(data: Ref<GameData | null>, minLevel = 30) {
  const { save } = useSave();
  const bonus = useShinyBonus(data);
  const all = computed<OwnedMon[]>(() => {
    const d = data.value,
      s = save.value,
      b = bonus.value;
    if (!d || !s || !b) return [];
    const byId = new Map(allSpecies(d).map((x) => [x.id, x]));
    return allMons(s)
      .map(({ mon, where }) => ({ mon, where, sp: speciesOf(byId, mon.id) }))
      .filter((x): x is { mon: SaveMon; where: MonPlace; sp: Species } => !!x.sp)
      .map((x) => ({ ...x, wire: { id: x.sp.id, ctx: statContextOf(x.mon, b), key: x.mon.uid, ...(x.mon.shiny ? { shiny: true } : {}) } }));
  });
  const free = computed<OwnedMon[]>(() =>
    suggestionPool(all.value, minLevel, poolOpts.value).map((x) => {
      const w = weighedCtx(x.mon, x.wire.ctx, poolOpts.value);
      return w.ctx === x.wire.ctx ? x : { ...x, potential: w.potential, rankUp: w.rankUp, wire: { ...x.wire, ctx: w.ctx } };
    }),
  );
  const byUid = computed(() => new Map(all.value.map((x) => [x.mon.uid, x])));
  /** Pool entries by uid: suggested teams come back as uids, and a member weighed at Lv100 must be shown as such. */
  const freeByUid = computed(() => new Map(free.value.map((x) => [x.mon.uid, x])));
  return { all, free, byUid, freeByUid };
}
