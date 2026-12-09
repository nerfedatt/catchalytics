<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { estimateRun, fighter, letter, startFloorHint, themeOf, type RunEstimate, type SaveMon } from '@pokecatch/core';
import { speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import type { Bay, UnderMon } from '../composables/underPlan.ts';
import { badgeBg, gradeColor, roman, type PixelOption } from '../ui.ts';
import PixelSelect from './PixelSelect.vue';

const props = defineProps<{
  bay: Bay;
  available: UnderMon[];
  dexMax: number;
  /** uids picked in the other bays */ elsewhere: Set<string>;
}>();
const team = defineModel<string[]>({ required: true });
const emit = defineEmits<{ open: [mon: SaveMon] }>();
const { data } = useGameData();

const theme = computed(() => (data.value ? themeOf(data.value, props.bay.theme) : null));
const color = computed(() => badgeBg(data.value?.types[theme.value?.types[0] ?? 'normal']?.color));
const byUid = computed(() => new Map(props.available.map((m) => [m.mon.uid, m])));
const members = computed(() => team.value.map((u) => byUid.value.get(u)).filter((m): m is UnderMon => !!m));

const options = computed<PixelOption<string>[]>(() =>
  [...props.available]
    .sort((a, b) => (b.grade[props.bay.theme] ?? 0) - (a.grade[props.bay.theme] ?? 0))
    .map((m) => {
      const g = m.grade[props.bay.theme] ?? 0;
      return {
        value: m.mon.uid,
        label: `${m.mon.shiny ? '✦ ' : ''}${m.sp.name}${m.mon.rank ? ' ' + roman(m.mon.rank) : ''} · Lv${m.mon.level}${g ? ` · ${letter(g)} ${Math.round(g)}` : ''}${props.elsewhere.has(m.mon.uid) ? ' · other bay' : ''}`,
        img: spriteUrl(m.mon.id, !!m.mon.shiny),
      };
    }),
);
const setSlot = (i: number, uid: string) => {
  const next = [...team.value];
  next[i] = uid;
  team.value = next.filter(Boolean);
};
const optimize = () => (team.value = [...props.bay.recommended]);
const usePreset = () => (team.value = props.bay.preset.filter((u) => byUid.value.has(u)));
const isRecommended = computed(() => team.value.join() === props.bay.recommended.join());

// Guard check on every change (after a short pause), run estimate on demand.
const hint = shallowRef<ReturnType<typeof startFloorHint> | null>(null);
const runs = shallowRef<RunEstimate[] | null>(null);
const busy = ref(false);
let timer = 0;
const fighters = () => {
  const d = data.value;
  return d ? members.value.map((m) => fighter(d, m.sp, m.ctx)) : [];
};
watch(
  [team, theme],
  () => {
    hint.value = null;
    runs.value = null;
    clearTimeout(timer);
    if (!members.value.length || !theme.value || props.bay.running) return;
    timer = window.setTimeout(
      () => {
        if (data.value && theme.value) hint.value = startFloorHint(data.value, fighters(), theme.value);
      },
      300 + props.bay.index * 150,
    );
  },
  { immediate: true },
);
onUnmounted(() => clearTimeout(timer));
function simulateRuns() {
  const d = data.value,
    th = theme.value;
  if (!d || !th) return;
  busy.value = true;
  setTimeout(() => {
    const fs = fighters();
    runs.value = [75, 100, 150].map((s) => estimateRun(d, fs, th, s, props.dexMax));
    busy.value = false;
  }, 10);
}
const spName = (id: number) => (data.value ? speciesById(data.value).get(id)?.name : '') ?? '';
const passed = (f: number) => hint.value?.checks[f]?.filter((g) => g.won).length ?? 0;
</script>

<template>
  <section class="bay" :style="{ '--c': color }">
    <header>
      <b>Bay {{ bay.index + 1 }} · {{ theme?.name ?? bay.theme }}</b>
      <span class="types muted">{{ theme?.types.join(' · ') }}</span>
      <span class="grow" />
      <template v-if="!bay.running">
        <button v-if="bay.preset.length" class="btn small" title="Your preset team for this bay in the game" @click="usePreset">
          Preset
        </button>
        <button class="btn small" :class="{ primary: !isRecommended }" :disabled="!bay.recommended.length" @click="optimize">
          ⚡ Optimize
        </button>
      </template>
    </header>

    <div v-if="bay.running" class="running">
      <p class="muted">On an expedition now.</p>
      <div class="slots">
        <div v-for="m in bay.running" :key="m.uid" class="slot">
          <img :src="spriteUrl(m.id, !!m.shiny)" alt="" />
          <b>{{ m.shiny ? '✦' : '' }}{{ spName(m.id) }}</b>
          <small class="muted">Lv{{ m.level }}{{ m.rank ? ` R${m.rank}` : '' }}</small>
        </div>
      </div>
    </div>
    <template v-else>
      <p v-if="!bay.recommended.length && !team.length" class="muted">No expedition left today for this bay.</p>
      <div class="slots">
        <div v-for="i in 3" :key="i" class="slot">
          <template v-if="members[i - 1]">
            <button class="mon" :title="`Open ${members[i - 1].sp.name}`" @click="emit('open', members[i - 1].mon)">
              <img :src="spriteUrl(members[i - 1].mon.id, !!members[i - 1].mon.shiny)" alt="" />
              <b>{{ members[i - 1].mon.shiny ? '✦' : '' }}{{ members[i - 1].sp.name }}</b>
              <small class="muted"
                >Lv{{ members[i - 1].mon.level }}{{ members[i - 1].mon.rank ? ` R${members[i - 1].mon.rank}` : '' }}</small
              >
              <small v-if="members[i - 1].grade[bay.theme]" :style="{ color: gradeColor(letter(members[i - 1].grade[bay.theme])) }"
                >{{ letter(members[i - 1].grade[bay.theme]) }} {{ Math.round(members[i - 1].grade[bay.theme]) }}</small
              >
            </button>
          </template>
          <div v-else class="mon empty">+</div>
          <PixelSelect
            :model-value="team[i - 1] ?? ''"
            :options="options"
            placeholder="Pick…"
            searchable
            big
            class="swap"
            @update:model-value="(u: string) => setSlot(i - 1, u)"
          />
        </div>
      </div>

      <div v-if="members.length" class="result">
        <template v-if="hint">
          <span
            >Start floor <b class="gold">{{ hint.floor }}</b></span
          >
          <span v-for="f in [100, 150]" :key="f" class="gl">
            <small class="muted">Guards {{ f }}</small>
            <img
              v-for="g in hint.checks[f]"
              :key="g.id"
              :src="spriteUrl(g.id)"
              :class="{ lost: !g.won }"
              :title="`${spName(g.id)}: survives ${Math.round(g.winRate * 100)}%`"
              alt=""
            />
            <small :class="passed(f) === hint.checks[f].length ? 'ok' : 'bad'">{{ passed(f) }}/{{ hint.checks[f].length }}</small>
          </span>
        </template>
        <span v-else class="muted">Checking the guards…</span>
        <span class="grow" />
        <button v-if="!runs" class="btn small" :disabled="busy" @click="simulateRuns">{{ busy ? 'Simulating…' : 'Run estimate' }}</button>
        <span v-for="r in runs ?? []" :key="r.start" class="run"
          >from {{ r.start }} → <b>{{ r.median }}</b> <small class="muted">({{ r.p25 }}–{{ r.p75 }})</small></span
        >
      </div>
    </template>
  </section>
</template>

<style scoped>
.bay {
  border: 2px solid var(--c);
  border-radius: var(--r-md);
  background: linear-gradient(180deg, color-mix(in srgb, var(--c) 18%, var(--panel)), var(--panel) 40%);
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
}
header b {
  font-size: 18px;
}
.types {
  text-transform: capitalize;
  font-size: var(--fs-caption);
}
.grow {
  flex: 1;
}
.slots {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.slot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.mon {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-height: 132px;
  padding: 6px;
  border: 2px solid var(--line);
  border-radius: var(--r-md);
  background: var(--panel-2);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.running .slot {
  align-items: center;
}
button.mon:hover {
  border-color: var(--yellow);
}
.mon.empty {
  justify-content: center;
  color: var(--muted);
  font-size: 28px;
  cursor: default;
}
.slot img {
  width: 80px;
  height: 80px;
  margin: -10px 0 -8px;
  object-fit: contain;
  image-rendering: pixelated;
}
.slot b {
  font-size: var(--fs-sm);
  text-align: center;
}
.swap {
  width: 100%;
}
.result {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: var(--fs-sm);
}
.gl {
  display: inline-flex;
  align-items: center;
  gap: 1px;
}
.gl img {
  width: 26px;
  height: 26px;
  object-fit: contain;
}
.gl img.lost {
  filter: grayscale(1) brightness(0.6);
  outline: 1px solid #e3393f;
  border-radius: 4px;
}
.ok {
  color: #4cd37a;
}
.bad {
  color: #ff6b6b;
}
.run b {
  color: var(--yellow);
}
</style>
