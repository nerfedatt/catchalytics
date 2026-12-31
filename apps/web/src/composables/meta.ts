import { shallowRef } from 'vue';
import type { GameData, MatchupOptions, StatContext } from '@pokecatch/core';
import { slice, type MetaRequest, type MetaResponse } from '../workers/jobs.ts';
import { POOL_SIZE, runJobs } from './pool.ts';

/** Bump when the Meta grade changes, so kept results are dropped (2: legend and Mega raid bosses scored on the real fight; 3: Pokéblock bosses and chapter Mega raid weather). */
const META_VERSION = 3;
const STORE_KEY = 'pctk.meta';
/** Copies kept at most (oldest dropped first). */
const MAX_COPIES = 3000;

interface Store {
  /** Game build and META_VERSION the results belong to. */
  stamp: string;
  /** By `floor|dexMax|shinyBonus`: [species id, grade, best move]. */
  species: Record<string, [number, number, string | null][]>;
  /** By `floor|dexMax|species id|context`: your copy's grade. */
  copies: Record<string, number>;
}

const empty = (stamp: string): Store => ({ stamp, species: {}, copies: {} });
function load(stamp: string): Store {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Store | null;
    return s?.stamp === stamp ? s : empty(stamp);
  } catch {
    return empty(stamp);
  }
}
/** Option sets kept at most (oldest dropped first). */
const MAX_SPECIES = 6;
const trim = (o: Record<string, unknown>, max: number) => {
  const keys = Object.keys(o);
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) delete o[k];
};
function persist(s: Store) {
  trim(s.copies, MAX_COPIES);
  trim(s.species, MAX_SPECIES);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    // Storage full: the results stay in memory for this visit.
  }
}

/** Results computed so far (this build), kept in this browser: reading it makes a computed depend on new results. */
const store = shallowRef<Store | null>(null);
const storeFor = (d: GameData) => {
  const stamp = `${d.build}|${META_VERSION}`;
  if (store.value?.stamp !== stamp) store.value = load(stamp);
  return store.value!;
};

/** Keys being computed, so a request isn't sent twice. */
const inFlight = new Set<string>();
/** Grade medians per game data and options: the first step of every species' grade, computed once. */
const medians = new WeakMap<GameData, Map<string, Promise<[string, number][]>>>();

/** Grade medians of every Meta matchup, by matchup id: worked out once, on the helper threads. */
export function metaMedians(d: GameData, opts: MatchupOptions): Promise<[string, number][]> {
  const byOpts = medians.get(d) ?? new Map<string, Promise<[string, number][]>>();
  medians.set(d, byOpts);
  const ok = JSON.stringify(opts);
  let m = byOpts.get(ok);
  if (!m) {
    const parts = POOL_SIZE * 2;
    m = runJobs(
      d,
      Array.from({ length: parts }, (_, part) => ({ kind: 'metaScales' as const, opts, part, parts })),
    ).then((r) => r.flat());
    byOpts.set(ok, m);
    m.catch(() => byOpts.delete(ok));
  }
  return m;
}

/** Grades on the helper threads: the matchup medians first, then species and copies in slices. */
async function ask(d: GameData, req: MetaRequest): Promise<MetaResponse | null> {
  try {
    const parts = POOL_SIZE * 2;
    const med = await metaMedians(d, req.opts);
    const speciesJobs =
      req.shinyBonus == null
        ? []
        : Array.from({ length: parts }, (_, part) => ({ kind: 'meta' as const, req: { ...req, copies: [] }, medians: med, part, parts }));
    const copyParts = Math.min(parts, req.copies.length);
    const copyJobs = Array.from({ length: copyParts }, (_, part) => ({
      kind: 'meta' as const,
      req: { ...req, shinyBonus: null, copies: slice(req.copies, part, copyParts) },
      medians: med,
      part: 0,
      parts: 1,
    }));
    const res = await runJobs(d, [...speciesJobs, ...copyJobs]);
    return {
      species: req.shinyBonus == null ? null : res.slice(0, speciesJobs.length).flatMap((r) => r.species ?? []),
      copies: Object.assign({}, ...res.map((r) => r.copies)),
    };
  } catch (err) {
    console.error('Meta grades:', (err as Error).message);
    return null;
  }
}

export const speciesKey = (o: Required<MatchupOptions>, shinyBonus: number) => `${o.floor}|${o.dexMax}|${shinyBonus}`;
export const copyKey = (o: Required<MatchupOptions>, id: number, ctx: StatContext) => `${o.floor}|${o.dexMax}|${id}|${JSON.stringify(ctx)}`;

/**
 * The Meta grades for these options: species at Lv100 R0 with `shinyBonus`, and your copies. Returns what's kept
 * (null species while computing) and asks the worker for anything missing; the store updates when it answers.
 */
export function metaGrades(d: GameData, opts: Required<MatchupOptions>, shinyBonus: number, copies: { id: number; ctx: StatContext }[]) {
  const s = storeFor(d);
  const sk = speciesKey(opts, shinyBonus);
  const needSpecies = !s.species[sk] && !inFlight.has(sk);
  const missing = copies
    .map((c) => ({ ...c, key: copyKey(opts, c.id, c.ctx) }))
    .filter((c) => s.copies[c.key] == null && !inFlight.has(c.key));
  if (needSpecies || missing.length) {
    const keys = [...(needSpecies ? [sk] : []), ...missing.map((c) => c.key)];
    keys.forEach((k) => inFlight.add(k));
    void ask(d, { opts, shinyBonus: needSpecies ? shinyBonus : null, copies: missing }).then((res) => {
      keys.forEach((k) => inFlight.delete(k));
      const cur = storeFor(d);
      if (!res || cur.stamp !== s.stamp) return;
      const next: Store = { ...cur, species: { ...cur.species }, copies: { ...cur.copies, ...res.copies } };
      if (res.species) next.species[sk] = res.species;
      persist(next);
      store.value = next;
    });
  }
  return { species: s.species[sk] ?? null, copy: (id: number, ctx: StatContext) => s.copies[copyKey(opts, id, ctx)] ?? null };
}
