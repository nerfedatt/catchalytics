<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { eventExtraRegions, eventRunsToday, type CandyFloorEstimate } from '@pokecatch/core';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { live } from '../composables/extension.ts';
import { useUndergroundOptions } from '../composables/rankings.ts';
import { gameDay, useSave } from '../composables/save.ts';
import { simulate, useCandidates, usePoolOptions } from '../composables/sim.ts';
import { badgeBg } from '../ui.ts';
import type { SimResponse } from '../workers/simTypes.ts';
import PoolOptions from './PoolOptions.vue';
import TeamGrid from './TeamGrid.vue';

const { data } = useGameData();
const { save } = useSave();
const { free, byUid, freeByUid } = useCandidates(data, 60);
const pool = usePoolOptions();
const opts = useUndergroundOptions();

const last = computed(() => save.value?.candy?.last ?? null);
const today = gameDay();
const runsToday = computed(() => (save.value ? eventRunsToday(save.value, 'candy', today) : 0));
const extra = computed(() => (save.value && data.value ? eventExtraRegions(data.value, save.value, 'candy') : []));
const perDay = computed(() => 1 + extra.value.length);
/** Today's type as the game shows it, read by the extension. */
const liveType = computed(() => (live.value.candy?.day === today ? live.value.candy.type : null));
const type = ref<string>(liveType.value ?? (last.value?.day === today ? last.value.type : null) ?? last.value?.type ?? 'normal');
watch(liveType, (t) => {
  if (t) type.value = t;
});
const types = computed(() => Object.entries(data.value?.types ?? {}).map(([k, t]) => ({ key: k, name: t.name, color: t.color })));

const current = computed(() => (save.value?.eventTeams?.candy ?? []).map((u) => byUid.value.get(u)).filter((x) => !!x));
const res = shallowRef<Extract<SimResponse, { kind: 'candy' }> | null>(null);
const busy = ref(false);
const error = ref('');
async function run() {
  const d = data.value;
  if (!d || !free.value.length) return;
  busy.value = true;
  error.value = '';
  try {
    const r = await simulate(d, {
      kind: 'candy',
      pool: free.value.map((x) => x.wire),
      current: current.value.map((x) => x!.wire),
      type: type.value,
      dexMax: opts.value.dexMax,
    });
    if (r.kind === 'candy') res.value = r;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
watch([type, () => opts.value.dexMax, () => free.value.length, () => pool.value.busy, () => pool.value.levelUp], run, {
  immediate: true,
});

const fl = (e: CandyFloorEstimate | null) => (e ? `Floor ${e.median} · ≈${e.expected.toFixed(1)}` : '–');
const suggested = computed(() => {
  const r = res.value;
  if (!r) return [];
  const inCurrent = new Set(current.value.map((x) => x!.mon.uid));
  return r.team
    .map((w) => byUid.value.get(w.key))
    .filter((x) => !!x)
    .map((x) => ({
      mon: x!.mon,
      sp: x!.sp,
      tag: inCurrent.has(x!.mon.uid) ? undefined : 'New',
      potential: freeByUid.value.get(x!.mon.uid)?.potential,
    }));
});
const currentCards = computed(() => current.value.map((x) => ({ mon: x!.mon, sp: x!.sp })));
const lastMatch = computed(() => (last.value && last.value.type === type.value ? last.value : null));
const nameOf = (uid: string | null) => (uid ? (byUid.value.get(uid)?.sp.name ?? '?') : '');
</script>

<template>
  <div class="opts">
    <span class="lbl">Type of the day<small v-if="liveType" class="muted from"> · from the game</small></span>
    <button
      v-for="t in types"
      :key="t.key"
      class="chip solid"
      :class="{ on: type === t.key, dim: type !== t.key }"
      :style="{ '--c': badgeBg(t.color) }"
      @click="type = t.key"
    >
      {{ t.name }}
    </button>
  </div>
  <div class="opts"><PoolOptions /></div>
  <p class="muted note">
    The game's rules (CandyRun): 6 foes of the type per floor, Lv80 on floor 1 to Lv100 on floor 56, ranks from floor 60, +4% per floor from
    80, a full heal every 5 floors. Fights use our Underground battle model with our own random numbers. Regions finished: set on the
    Ranking tab.
    <template v-if="perDay > 1"
      >{{ perDay }} runs a day (one more for the {{ extra.join(', ') }} League), each paying its rewards in full.</template
    >
    <template v-if="runsToday"
      >Today: {{ runsToday }}/{{ perDay }} run{{ perDay > 1 ? 's' : ''
      }}<template v-if="last?.day === today">, the last one {{ last?.type }} to floor {{ last?.floor }}</template
      >.</template
    >
  </p>

  <p v-if="!save" class="muted">Load your save to get a team.</p>
  <p v-else-if="busy && !res" class="muted">Simulating… (a few seconds)</p>
  <p v-if="error" class="bad">{{ error }}</p>

  <template v-if="res">
    <div class="tiles">
      <div class="tile">
        <small class="muted">Suggested team</small>
        <b>{{ fl(res.estimate) }}</b>
        <small class="muted">median last floor cleared · expected</small>
      </div>
      <div class="tile">
        <small class="muted">Your current team</small>
        <b>{{ fl(res.current) }}</b>
        <small v-if="res.current" class="muted"
          >{{ res.estimate.expected - res.current.expected >= 0 ? '+' : ''
          }}{{ (res.estimate.expected - res.current.expected).toFixed(1) }} floors with the suggestion</small
        >
      </div>
      <div v-if="lastMatch" class="tile">
        <small class="muted">Your last real {{ lastMatch.type }} run ({{ lastMatch.day }})</small>
        <b>Floor {{ lastMatch.floor }}</b>
        <small class="muted">from floor {{ lastMatch.from }}</small>
      </div>
    </div>
    <h4>Suggested team: chance to clear each 4-floor stretch</h4>
    <div class="stretches">
      <div
        v-for="s in res.estimate.stretches"
        :key="s.from"
        class="st"
        :title="`Floors ${s.from}–${s.from + 3}: cleared ${Math.round(s.clear * 100)}%`"
      >
        <div class="stbar"><span :style="{ height: `${s.clear * 100}%` }" /></div>
        <small class="muted">{{ s.from }}</small>
      </div>
    </div>
    <h4>Suggested team <span v-if="busy" class="muted">· updating…</span></h4>
    <TeamGrid :members="suggested" />
    <template v-if="res.picks.length">
      <h4>Level-ups that help</h4>
      <ul class="picks">
        <li v-for="p in res.picks" :key="p.after.key">
          <img :src="spriteUrl(p.after.id)" alt="" />
          <b>{{ nameOf(p.after.key) }}</b> {{ p.what }}
          <span class="good">+{{ p.gain.toFixed(1) }} floors</span>
          <span v-if="p.replaces" class="muted">in place of {{ nameOf(p.replaces) }}</span>
        </li>
      </ul>
    </template>
    <template v-if="currentCards.length">
      <h4>Your current team <small class="muted">(set in the game)</small></h4>
      <TeamGrid :members="currentCards" />
    </template>
  </template>
</template>

<style scoped>
.opts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin: 14px 0 6px;
}
.lbl {
  margin-right: 6px;
}
.note {
  font-size: var(--fs-caption);
  line-height: 1.3;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
  gap: 10px;
  margin: 10px 0 4px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 2px solid var(--line);
  background: var(--panel-2);
}
.tile b {
  font-weight: 400;
  font-size: var(--fs-title-sm);
}
.stretches {
  display: flex;
  gap: 6px;
  align-items: flex-end;
  margin: 12px 0 0;
}
.st {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.stbar {
  position: relative;
  width: 22px;
  height: 46px;
  border-radius: var(--r-xs);
  background: var(--sunken);
  border: 2px solid var(--line);
  overflow: hidden;
}
.stbar span {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  background: linear-gradient(0deg, #17733a, #b8f53a);
}
h4 {
  margin: 16px 0 8px;
  font-weight: 400;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
  font-size: var(--fs-caption);
}
.picks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.picks li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.picks img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.picks b {
  font-weight: 400;
}
.good {
  color: var(--green);
}
.bad {
  color: #ff7a7a;
}
</style>
