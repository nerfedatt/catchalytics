<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { eventExtraRegions, eventRunsToday, type CandyFloorEstimate, type SlotMargin, type TeamReason } from '@pokecatch/core';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { simulate, useCandidates, usePoolOptions } from '../composables/sim.ts';
import { poolOptions, slotOptions, useTeamEdit } from '../composables/teamEdit.ts';
import { useToday, useTodayCandy } from '../composables/today.ts';
import { badgeBg, roman, type PixelOption } from '../ui.ts';
import type { SimResponse, WireCandidate } from '../workers/simTypes.ts';
import PixelSelect from './PixelSelect.vue';
import PoolOptions from './PoolOptions.vue';
import TeamGrid, { type TeamChip } from './TeamGrid.vue';

const { data } = useGameData();
const { save } = useSave();
const { free, byUid, freeByUid } = useCandidates(data, 60);
const pool = usePoolOptions();
const opts = useUndergroundOptions();

const last = computed(() => save.value?.candy?.last ?? null);
const today = useToday();
const runsToday = computed(() => (save.value ? eventRunsToday(save.value, 'candy', today.value) : 0));
const extra = computed(() => (save.value && data.value ? eventExtraRegions(data.value, save.value, 'candy') : []));
const perDay = computed(() => 1 + extra.value.length);
/** Today's type: as the game shows it (read by the extension), or from a run in the save dated today. */
const todays = useTodayCandy();
const type = ref<string>(todays.value?.type ?? last.value?.type ?? 'normal');
// Only when the day or its type changes, so reloading the save keeps a type picked by hand.
watch(
  () => (todays.value ? `${today.value}|${todays.value.type}` : ''),
  () => {
    if (todays.value) type.value = todays.value.type;
  },
);
const types = computed(() => Object.entries(data.value?.types ?? {}).map(([k, t]) => ({ key: k, name: t.name, color: t.color })));

const current = computed(() => (save.value?.eventTeams?.candy ?? []).map((u) => byUid.value.get(u)).filter((x) => !!x));
const res = shallowRef<Extract<SimResponse, { kind: 'candy' }> | null>(null);
// ---- Hand edits: swap members and re-check, like the Underground bays ----
// A saved Pokémon now busy still shows (from byUid), as it is.
const wiresOf = (uids: string[]) =>
  uids.map((uid) => freeByUid.value.get(uid)?.wire ?? byUid.value.get(uid)?.wire).filter((w): w is WireCandidate => !!w);
const {
  edit,
  edited,
  offSuggestion,
  saved,
  result: check,
  checking,
  error: checkError,
  optimize,
  save: saveTeam,
  setSlot,
  recheck,
} = useTeamEdit(
  () => res.value?.team,
  async (uids) => {
    const d = data.value;
    if (!d) return null;
    const r = await simulate(d, { kind: 'candyCheck', team: wiresOf(uids), type: type.value, dexMax: opts.value.dexMax });
    return r.kind === 'candyCheck' ? r.estimate : null;
  },
  () => `candy:${type.value}`,
);
/** What the team shown scores: the check (an edit or a saved team) once it's back, else the suggestion's own estimate. */
const shown = computed(() => (offSuggestion.value ? check.value : (res.value?.estimate ?? null)));
/** With a saved team, the team search is skipped (only the saved team is checked); dropping it runs the search again. */
watch(
  () => !!saved.value,
  (has) => {
    if (!has && !res.value) void run();
  },
);
const teamTitle = computed(() => (edited.value ? 'Your edited team' : saved.value ? 'Your saved team' : 'Suggested team'));
/** Why each member is there: asked once the team is in (a few seconds of extra runs), so the team shows first. */
const why = shallowRef<Extract<SimResponse, { kind: 'candyWhy' }> | null>(null);
const whyBusy = ref(false);
const busy = ref(false);
const error = ref('');
let runId = 0;
async function explain(id: number, team: SimResponse & { kind: 'candy' }) {
  const d = data.value;
  if (!d) return;
  whyBusy.value = true;
  try {
    const r = await simulate(d, {
      kind: 'candyWhy',
      pool: free.value.map((x) => x.wire),
      team: team.team,
      current: current.value.map((x) => x!.wire),
      type: type.value,
      dexMax: opts.value.dexMax,
    });
    if (id === runId && r.kind === 'candyWhy') why.value = r;
  } catch {
    /* the reasons are extras: the team stands without them */
  } finally {
    if (id === runId) whyBusy.value = false;
  }
}
/** Level-ups that help and the order of the team pickers: asked once the team is in, so the team shows first. */
const more = shallowRef<Extract<SimResponse, { kind: 'candyMore' }> | null>(null);
async function findMore(id: number, r: Extract<SimResponse, { kind: 'candy' }>) {
  const d = data.value;
  if (!d) return;
  try {
    const m = await simulate(d, {
      kind: 'candyMore',
      pool: free.value.map((x) => x.wire),
      team: r.team,
      type: type.value,
      dexMax: opts.value.dexMax,
    });
    if (id === runId && m.kind === 'candyMore') more.value = m;
  } catch {
    /* extras: the team stands without them */
  }
}
async function run() {
  const d = data.value;
  if (!d || !free.value.length) return;
  const id = ++runId;
  if (saved.value) {
    res.value = null;
    busy.value = false;
    recheck();
    return;
  }
  busy.value = true;
  error.value = '';
  why.value = null;
  more.value = null;
  try {
    const r = await simulate(d, {
      kind: 'candy',
      pool: free.value.map((x) => x.wire),
      current: current.value.map((x) => x!.wire),
      type: type.value,
      dexMax: opts.value.dexMax,
    });
    if (id !== runId) return;
    if (r.kind === 'candy') {
      res.value = r;
      void explain(id, r);
      void findMore(id, r);
    }
  } catch (e) {
    if (id === runId) error.value = (e as Error).message;
  } finally {
    if (id === runId) busy.value = false;
  }
}
watch(
  [type, () => opts.value.dexMax, () => free.value.length, () => pool.value.busy, () => pool.value.levelUp, () => pool.value.rankUp],
  run,
  {
    immediate: true,
  },
);

/** Short name of a Pokémon in a chip: shiny star, rank and level when below 100. */
const short = (uid: string | null) => {
  const x = uid ? byUid.value.get(uid) : undefined;
  if (!x) return '?';
  return `${x.mon.shiny ? '✦' : ''}${x.sp.name}${x.mon.rank ? ' ' + roman(x.mon.rank) : ''}${x.mon.level < 100 ? ` Lv${x.mon.level}` : ''}`;
};
/** What a member is worth: the floors lost if its best replacement took the slot (as on the Legendary Bosses page). */
function marginChip(m: SlotMargin | undefined): TeamChip | null {
  if (!m?.alt) return null;
  const alt = short(m.alt),
    f = Math.abs(m.delta).toFixed(1);
  if (m.delta >= 0.5)
    return {
      label: `+${f} floors`,
      tip: `Its best replacement, ${alt}, would clear ${f} floors less (≈${m.value.toFixed(1)})`,
      tone: 'good',
    };
  if (m.delta <= -0.5)
    return { label: `${alt} +${f}`, tip: `${alt} in its place may clear ${f} floors more (≈${m.value.toFixed(1)})`, tone: 'warn' };
  return { label: 'Swappable', tip: `${alt} does about as well (≈${m.value.toFixed(1)} floors)`, tone: 'info' };
}
const chips = (margin: SlotMargin | undefined, reasons: TeamReason[] | undefined): TeamChip[] => {
  const mc = marginChip(margin);
  return [...(mc ? [mc] : []), ...(reasons ?? [])];
};
const fl = (e: CandyFloorEstimate | null) => (e ? `Floor ${e.median} · ≈${e.expected.toFixed(1)}` : '–');
/** Every Pokémon you could put in a slot, best here first (the worker's Candy score of each). */
const swapOptions = computed<PixelOption<string>[]>(() => {
  const rank = new Map((more.value?.order ?? []).map((k, i) => [k, i]));
  return poolOptions(free.value, (x) => -(rank.get(x.mon.uid) ?? Infinity));
});
const optionsFor = (i: number) => slotOptions(data.value, swapOptions.value, edit.value, i, freeByUid.value);
const suggested = computed(() => {
  const r = res.value;
  if (!r && !offSuggestion.value) return [];
  const inCurrent = new Set(current.value.map((x) => x!.mon.uid));
  const w = offSuggestion.value ? null : why.value;
  return (offSuggestion.value || !r ? wiresOf(edit.value) : r.team)
    .map((m, i) => ({ x: byUid.value.get(m.key), i }))
    .filter((y) => !!y.x)
    .map(({ x, i }) => ({
      mon: x!.mon,
      sp: x!.sp,
      tag: inCurrent.has(x!.mon.uid) ? undefined : 'New',
      potential: freeByUid.value.get(x!.mon.uid)?.potential,
      rankUp: freeByUid.value.get(x!.mon.uid)?.rankUp,
      chips: w ? chips(w.margins[i], w.reasons[i]) : undefined,
    }));
});
/** The search keeps your current team when nothing beats it. */
const sameAsCurrent = computed(
  () =>
    !!res.value &&
    current.value.length === res.value.team.length &&
    res.value.team.every((m) => current.value.some((x) => x!.mon.uid === m.key)),
);
/** Your team in the game may use Pokémon the options leave out (busy ones): the suggestion can't match it then. */
const currentLeftOut = computed(() => current.value.filter((x) => !freeByUid.value.has(x!.mon.uid)).map((x) => x!.sp.name));
const inSuggested = computed(() => new Set(res.value?.team.map((m) => m.key) ?? []));
const currentCards = computed(() =>
  current.value.map((x, i) => ({
    mon: x!.mon,
    sp: x!.sp,
    tag: res.value && !inSuggested.value.has(x!.mon.uid) ? 'Out' : undefined,
    tagTone: 'warn' as const,
    chips: why.value ? chips(why.value.currentMargins[i], why.value.currentReasons[i]) : undefined,
  })),
);
const lastMatch = computed(() => (last.value && last.value.type === type.value ? last.value : null));
const nameOf = (uid: string | null) => (uid ? (byUid.value.get(uid)?.sp.name ?? '?') : '');
</script>

<template>
  <div class="opts">
    <span class="lbl"
      >Type of the day<small v-if="todays?.type === type" class="muted from">
        · {{ todays.from === 'game' ? 'from the game' : "from today's run" }}</small
      ></span
    >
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
  <p v-if="!todays" class="warn-box">
    ⚠ Today's type isn't known yet, so this may be an earlier day's. Open the game's Event tab with the extension on, then load your save
    again, or pick the type here.
  </p>
  <div class="opts"><PoolOptions /></div>
  <p class="muted note">
    The game's rules (CandyRun): 6 foes of the type per floor, Lv80 on floor 1 to Lv100 on floor 56, ranks from floor 60, +4% per floor from
    80, a full heal every 5 floors, 3 floors in 10 fought two against two. Fights use our battle model with our own random numbers. Regions
    finished: set on the Ranking tab. The foes of each floor are set for the day, so a second run meets the same ones: after a loss to a bad
    floor, expect much the same again unless you change the team.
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
  <p v-else-if="busy && !res" class="muted">Simulating…</p>
  <p v-if="error || checkError" class="bad">{{ error || checkError }}</p>

  <template v-if="res || saved">
    <div class="tiles">
      <div class="tile">
        <small class="muted">{{ teamTitle }}</small>
        <template v-if="shown">
          <b>{{ fl(shown) }}</b>
          <small class="muted">median last floor cleared · expected</small>
          <small v-if="offSuggestion && res" class="muted"
            >{{ shown.expected - res.estimate.expected >= 0 ? '+' : '' }}{{ (shown.expected - res.estimate.expected).toFixed(1) }} floors vs
            the suggestion</small
          >
        </template>
        <b v-else class="muted">Simulating…</b>
      </div>
      <div v-if="res" class="tile">
        <small class="muted">Your current team</small>
        <b>{{ fl(res.current) }}</b>
        <small v-if="res.current && sameAsCurrent" class="good">Nothing we tried beats it</small>
        <small v-else-if="res.current" class="muted"
          >{{ res.estimate.expected - res.current.expected >= 0 ? '+' : ''
          }}{{ (res.estimate.expected - res.current.expected).toFixed(1) }} floors with the suggestion</small
        >
        <small v-if="res.current && currentLeftOut.length" class="muted"
          >Uses {{ currentLeftOut.join(', ') }}, which the options above leave out of suggestions</small
        >
      </div>
      <div v-if="lastMatch" class="tile">
        <small class="muted">Your last real {{ lastMatch.type }} run ({{ lastMatch.day }})</small>
        <b>Floor {{ lastMatch.floor }}</b>
        <small class="muted">from floor {{ lastMatch.from }}</small>
      </div>
    </div>
    <h4 v-if="shown">{{ teamTitle }}: chance to clear each 4-floor stretch</h4>
    <div v-if="shown" class="stretches">
      <div
        v-for="s in shown.stretches"
        :key="s.from"
        class="st"
        :title="`Floors ${s.from}–${s.from + 3}: cleared ${Math.round(s.clear * 100)}%`"
      >
        <div class="stbar"><span :style="{ height: `${s.clear * 100}%` }" /></div>
        <small class="muted">{{ s.from }}</small>
      </div>
    </div>
    <div class="teamhead">
      <h4>
        {{ teamTitle }} <span v-if="busy || checking" class="muted">· updating…</span
        ><span v-else-if="whyBusy && !offSuggestion" class="muted">· weighing each pick…</span>
      </h4>
      <span class="teambtns">
        <button
          class="btn"
          :disabled="!edit.length || (!!saved && !edited)"
          title="Show this team next time for this boss, instead of searching"
          @click="saveTeam"
        >
          💾 Save team
        </button>
        <button class="btn" :disabled="!edited && !saved" title="Back to the suggested team (drops a saved one)" @click="optimize">
          ⚡ Optimize
        </button>
      </span>
    </div>
    <p class="muted note">
      Chips say why each Pokémon is there (hover for details). <b>+N floors</b> is what the team loses if its best replacement took the
      slot; <b>Swappable</b> means a rival does about as well. On your current team, a name with <b>+N</b> would do better in that slot, and
      <b>Out</b> marks who the suggestion leaves out. Pick another Pokémon under any card to test it; <b>💾 Save team</b> shows it next time
      for this type (no search), <b>⚡ Optimize</b> goes back to the suggestion.
    </p>
    <TeamGrid :members="suggested">
      <template #below="{ index }">
        <PixelSelect
          :model-value="edit[index]"
          :options="optionsFor(index)"
          searchable
          big
          @update:model-value="(v: string) => setSlot(index, v)"
        />
      </template>
    </TeamGrid>
    <template v-if="res && more?.picks.length">
      <h4>Level-ups that help</h4>
      <ul class="picks">
        <li v-for="p in more.picks" :key="p.after.key">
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
.teamhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 16px 0 8px;
}
.teamhead h4 {
  margin: 0;
}
.teambtns {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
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
