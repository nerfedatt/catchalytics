import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { worldBossState, type TypeKey } from '@pokecatch/core';
import type { PixelOption } from '../ui.ts';
import { live } from './extension.ts';
import { useGameData } from './gameData.ts';
import { useSave } from './save.ts';

// The World Boss's state, and the raid's three types (second shield and Arceus Elite). They come from the game's server:
// read from its tile (extension) or your save when they're there, else picked by hand and kept until the next edition.
const KEY = 'pctk.arceus';

interface Picked {
  /** The edition they're for (its start). */
  start: number;
  types: TypeKey[];
}
const picked = ref<Picked>(read());
function read(): Picked {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Picked | null;
    if (v && Array.isArray(v.types)) return v;
  } catch {
    // Not ours or broken: start over.
  }
  return { start: 0, types: [] };
}

export function useWorldBoss() {
  const { data } = useGameData();
  const { save } = useSave();
  const now = ref(Date.now());
  let timer = 0;
  onMounted(() => (timer = window.setInterval(() => (now.value = Date.now()), 30_000)));
  onBeforeUnmount(() => clearInterval(timer));

  const state = computed(() => (data.value && save.value ? worldBossState(data.value, save.value, live.value.wb, now.value) : null));
  /** Your Arceus Elite progress in this edition (it starts over each raid). */
  const elite = computed(() => {
    const e = save.value?.elite?.['493'];
    return e && state.value?.n != null && e.ed === state.value.n ? e : undefined;
  });
  /** The types the game told us. */
  const known = computed<TypeKey[]>(() => {
    const all = Object.keys(data.value?.types ?? {});
    const seen = [...(state.value?.second?.types ?? []), ...(elite.value?.picks?.find((p) => p.ed === state.value?.n)?.of ?? [])];
    return [...new Set(seen.filter((t): t is TypeKey => !!t && all.includes(t)))].slice(0, 3);
  });
  /** The three slots, '' where the type isn't known yet. */
  const types = computed<TypeKey[]>(() => {
    const mine = picked.value.start === state.value?.start ? picked.value.types.filter((t) => !t || !known.value.includes(t)) : [];
    return [0, 1, 2].map((i) => known.value[i] ?? mine[i - known.value.length] ?? '');
  });
  function setType(i: number, t: TypeKey) {
    if (!state.value || i < known.value.length) return;
    const next = types.value.map((x, k) => (k === i ? t : x));
    picked.value = { start: state.value.start, types: next.slice(known.value.length) };
    localStorage.setItem(KEY, JSON.stringify(picked.value));
  }
  /** Slot i's choices: every type not in another slot. */
  const typeOptions = (i: number): PixelOption<TypeKey>[] => [
    { value: '', label: 'Type?' },
    ...Object.entries(data.value?.types ?? {})
      .filter(([k]) => !types.value.some((t, j) => j !== i && t === k))
      .map(([k, t]) => ({ value: k, label: t.name })),
  ];
  return { now, state, elite, known, types, setType, typeOptions };
}
