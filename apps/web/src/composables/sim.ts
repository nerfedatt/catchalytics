import { computed, toRaw, type Ref } from 'vue';
import { allMons, allSpecies, speciesOf, statContextOf, type GameData, type MonPlace, type SaveMon, type Species } from '@pokecatch/core';
import type { SimRequest, SimResponse, WireCandidate } from '../workers/simTypes.ts';
import { useShinyBonus } from './rankings.ts';
import { useSave } from './save.ts';

let worker: Worker | null = null;
let sentData: GameData | null = null;
let seq = 0;
const pending = new Map<number, { ok: (r: SimResponse) => void; ko: (e: Error) => void }>();

/** Runs an event simulation in the background worker. */
export function simulate(data: GameData, req: SimRequest): Promise<SimResponse> {
  if (!worker) {
    worker = new Worker(new URL('../workers/sim.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; res?: SimResponse; error?: string }>) => {
      const p = pending.get(e.data.id);
      pending.delete(e.data.id);
      if (e.data.error) p?.ko(new Error(e.data.error));
      else p?.ok(e.data.res!);
    };
  }
  const raw = toRaw(data);
  if (sentData !== raw) {
    worker.postMessage({ id: 0, init: raw });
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
}

/** Your Pokémon that can join an event team: not away (Underground, Day Care, trade), from `minLevel`. */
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
  const free = computed(() => all.value.filter((x) => x.where === 'pc' && x.mon.level >= minLevel));
  const byUid = computed(() => new Map(all.value.map((x) => [x.mon.uid, x])));
  return { all, free, byUid };
}
