<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  bestStart,
  estimateRun,
  fighter,
  foeRanks,
  geodeValues,
  letter,
  startFloorHint,
  teamFits,
  themeOf,
  type RunEstimate,
  type SaveMon,
} from '@pokecatch/core';
import { itemUrl, speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { live } from '../composables/extension.ts';
import type { Bay, UnderMon } from '../composables/underPlan.ts';
import { badgeBg, gradeColor, roman, type PixelOption } from '../ui.ts';
import PixelSelect from './PixelSelect.vue';
import PlaceIcon from './PlaceIcon.vue';

const props = defineProps<{
  bay: Bay;
  available: UnderMon[];
  dexMax: number;
  /** uids picked in the other bays */ elsewhere: Set<string>;
  /** Your best Underground floor (`under.best`): the game offers start floors up to it. */
  bestFloor: number;
  /** Mega Evolution open: Supreme geodes can drop. */
  mega: boolean;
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
        label: `${m.mon.shiny ? '✦ ' : ''}${m.sp.name}${m.mon.rank ? ' ' + roman(m.mon.rank) : ''} · Lv${m.mon.level}${m.potential ? ' ⇡100' : ''}${g ? ` · ${letter(g)} ${Math.round(g)}` : ''}${PLACE[m.where] ?? ''}${props.elsewhere.has(m.mon.uid) ? ' · other bay' : ''}`,
        img: spriteUrl(m.mon.id, !!m.mon.shiny),
      };
    }),
);
const PLACE: Partial<Record<UnderMon['where'], string>> = { daycare: ' · Day Care', underground: ' · Underground' };
/** Slot `i`'s choices: what the other slots rule out (a 2nd Mega, a 2nd Arceus or Kyurem…) is greyed out. */
const optionsFor = (i: number): PixelOption<string>[] => {
  const d = data.value;
  const others = members.value.filter((_, j) => j !== i);
  if (!d || !others.length) return options.value;
  return options.value.map((o) => {
    const m = byUid.value.get(o.value);
    return m && !teamFits(d, others, m.sp) ? { ...o, label: `${o.label} · team rule`, disabled: true } : o;
  });
};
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

/** Start floors to compare: the usual ones you've unlocked (the game only offers starts up to your best floor). */
const starts = computed(() => {
  const all = data.value?.rules.underground.startFloors ?? [75, 100, 150];
  const open = all.filter((s) => s >= 75 && (!props.bestFloor || s <= props.bestFloor));
  return open.length ? open : [Math.max(1, ...all.filter((s) => s <= props.bestFloor))];
});
function simulateRuns() {
  const d = data.value,
    th = theme.value;
  if (!d || !th) return;
  busy.value = true;
  setTimeout(() => {
    const fs = fighters();
    runs.value = starts.value.map((s) => estimateRun(d, fs, th, s, props.dexMax, 120, 400, props.mega));
    busy.value = false;
  }, 10);
}
const best = computed(() => (runs.value ? bestStart(runs.value) : undefined));
const recFloor = computed(() => best.value?.start ?? hint.value?.floor ?? null);
const bonusAt = (s: number) => (data.value?.rules.underground.startBonus?.[s] ?? 1).toFixed(2).replace(/0$/, '');

// A running expedition: our own estimate of where it ends (never the game's worked-out result).
const runEst = shallowRef<RunEstimate | null>(null);
watch(
  () => props.bay.running,
  (r) => {
    runEst.value = null;
    const d = data.value,
      th = theme.value;
    if (!r || r.done || !d || !th || !r.members.length) return;
    window.setTimeout(
      () => {
        runEst.value = estimateRun(
          d,
          r.members.map((m) => fighter(d, m.sp, m.ctx)),
          th,
          r.from,
          props.dexMax,
          120,
          400,
          props.mega,
        );
      },
      200 + props.bay.index * 300,
    );
  },
  { immediate: true },
);

const spName = (id: number) => (data.value ? speciesById(data.value).get(id)?.name : '') ?? '';
const passed = (f: number) => hint.value?.checks[f]?.filter((g) => g.won).length ?? 0;
const guardRank = (f: number) => (data.value ? foeRanks(data.value, f).high : 0);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => Math.round(x).toLocaleString('en-US');

// What the game's Underground screen last showed for this bay (through the extension), if read since this run set off.
const liveBay = computed(() => {
  const u = live.value.under,
    r = props.bay.running;
  if (!u || !r || u.at < r.startedAt) return null;
  return u.bays.find((b) => b.bay === props.bay.index) ?? null;
});
const liveTime = computed(() =>
  live.value.under ? new Date(live.value.under.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
);
const GEODES = ['Common', 'Uncommon', 'Rare', 'Legendary', 'Supreme'];
const itemLabel = (key: string) => {
  const [kind, id] = key.split(':');
  if (kind === 'geode') return `${GEODES[Number(id)] ?? ''} geode`;
  if (kind === 'plate') return `${id} plate`;
  if (kind === 'fossil') return `Fossil (${spName(Number(id))})`;
  if (id === 'event-shard') return 'Shards';
  return data.value?.itemNames[id] ?? id;
};
const itemIcon = (key: string) => {
  const [kind, id] = key.split(':');
  return kind === 'item' ? itemUrl(id) : kind === 'plate' ? itemUrl(`plate-${id}`) : itemUrl('old-amber');
};
/** The bag's gem value so far: shards plus geodes, priced like the estimate. */
const bagGems = computed(() => {
  const d = data.value,
    b = liveBay.value;
  if (!d || !b) return 0;
  const geo = geodeValues(d);
  return b.items.reduce((a, it) => {
    const [kind, id] = it.key.split(':');
    return a + (it.key === 'item:event-shard' ? it.n : kind === 'geode' ? it.n * (geo[Number(id)] ?? 0) : 0);
  }, 0);
});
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
      <p class="muted">
        {{ bay.running.done ? 'Run over: take it back in the game.' : `On an expedition, started at floor ${bay.running.from}.` }}
      </p>
      <div class="slots">
        <div v-for="m in bay.running.mons" :key="m.uid" class="slot">
          <img :src="spriteUrl(m.id, !!m.shiny)" alt="" />
          <b>{{ m.shiny ? '✦' : '' }}{{ spName(m.id) }}</b>
          <small class="muted">Lv{{ m.level }}{{ m.rank ? ` R${m.rank}` : '' }}</small>
        </div>
      </div>
      <div class="result">
        <div v-if="liveBay" class="row">
          <span
            >{{ bay.running.done ? 'Ended on' : 'Now on' }} floor <b class="gold">{{ liveBay.floor ?? '?' }}</b></span
          >
          <small class="muted">· as shown in the game at {{ liveTime }}</small>
        </div>
        <div v-if="liveBay && (liveBay.money || liveBay.items.length)" class="row bag">
          <small class="muted lbl">Bag</small>
          <span v-if="liveBay.money" class="money">{{ num(liveBay.money) }} ₽</span>
          <span v-for="it in liveBay.items" :key="it.key" class="it" :title="itemLabel(it.key)"
            ><img :src="it.icon ?? itemIcon(it.key)" alt="" /><b v-if="it.n > 1">{{ it.n }}</b></span
          >
          <small v-if="bagGems" class="muted">· {{ num(bagGems) }} gem value so far</small>
        </div>
        <div v-if="!bay.running.done" class="row">
          <template v-if="runEst">
            <span
              >Estimated end: floor <b class="gold">{{ runEst.median }}</b>
              <small class="muted">({{ runEst.p25 }}–{{ runEst.p75 }})</small></span
            >
            <small class="muted">· about {{ num(runEst.gems) }} gem value</small>
          </template>
          <span v-else class="muted">Estimating where it ends…</span>
        </div>
        <small v-if="!bay.running.done" class="muted"
          >Estimate: our own simulation of this team from floor {{ bay.running.from }}.<template v-if="!liveBay">
            Open the game's Underground screen with the extension on to see the current floor and bag here.</template
          ></small
        >
      </div>
    </div>
    <template v-else>
      <p v-if="bay.skipped && !team.length" class="muted">
        Left out: fewer expeditions left today than free bays, and the other bays' themes suit your Pokémon better. Pick a team to send one
        here anyway.
      </p>
      <p v-else-if="!bay.recommended.length && !team.length" class="muted">No expedition left today for this bay.</p>
      <div class="slots">
        <div v-for="i in 3" :key="i" class="slot">
          <template v-if="members[i - 1]">
            <button
              class="mon"
              :class="{ busy: members[i - 1].where !== 'pc' }"
              :title="`Open ${members[i - 1].sp.name}`"
              @click="emit('open', members[i - 1].mon)"
            >
              <PlaceIcon v-if="members[i - 1].where !== 'pc'" class="where" :where="members[i - 1].where" />
              <img :src="spriteUrl(members[i - 1].mon.id, !!members[i - 1].mon.shiny)" alt="" />
              <b>{{ members[i - 1].mon.shiny ? '✦' : '' }}{{ members[i - 1].sp.name }}</b>
              <small class="muted"
                >Lv{{ members[i - 1].mon.level }}{{ members[i - 1].mon.rank ? ` R${members[i - 1].mon.rank}` : ''
                }}<span v-if="members[i - 1].potential" class="up" title="Weighed at Lv100: level it up first"> ⇡100</span></small
              >
              <small v-if="members[i - 1].grade[bay.theme]" :style="{ color: gradeColor(letter(members[i - 1].grade[bay.theme])) }"
                >{{ letter(members[i - 1].grade[bay.theme]) }} {{ Math.round(members[i - 1].grade[bay.theme]) }}</small
              >
            </button>
          </template>
          <div v-else class="mon empty">+</div>
          <PixelSelect
            :model-value="team[i - 1] ?? ''"
            :options="optionsFor(i - 1)"
            placeholder="Pick…"
            searchable
            big
            class="swap"
            @update:model-value="(u: string) => setSlot(i - 1, u)"
          />
        </div>
      </div>

      <div v-if="members.length" class="result">
        <div v-if="recFloor" class="row">
          <span
            >Recommended start floor: <b class="gold">{{ recFloor }}</b></span
          >
          <small v-if="best" class="muted"
            >· the most expected gem value (geodes at the shop's gem prices, plus shards). Not the deepest floor: loot only counts from the
            start floor on, so a lower start adds floors of loot, while a higher one multiplies it (×{{ bonusAt(best.start) }} from
            {{ best.start }}).</small
          >
          <small v-else class="muted"
            >· from the guard check: the highest start whose guards this team beats at least half the time. Run the estimate to weigh the
            rewards.</small
          >
        </div>
        <template v-if="hint">
          <div v-for="f in [100, 150]" :key="f" class="row gl">
            <small class="muted lbl">Guards at {{ f }} · rank {{ roman(guardRank(f)) }} ×2</small>
            <img
              v-for="g in hint.checks[f]"
              :key="g.id"
              :src="spriteUrl(g.id)"
              :class="{ lost: !g.won, shaky: g.won && g.winRate < 0.9 }"
              :title="`${spName(g.id)}: survives ${pct(g.winRate)}`"
              alt=""
            />
            <small :class="passed(f) === hint.checks[f].length ? 'ok' : 'bad'">{{ passed(f) }}/{{ hint.checks[f].length }}</small>
          </div>
        </template>
        <div v-else class="row muted">Checking the guards…</div>
        <div v-for="r in runs ?? []" :key="r.start" class="row run" :class="{ top: r.start === best?.start }">
          <span class="from">From {{ r.start }}</span>
          <span
            >ends ~<b>{{ r.median }}</b> <small class="muted">({{ r.p25 }}–{{ r.p75 }})</small></span
          >
          <span
            >· <b>{{ num(r.gems) }}</b> gem value</span
          >
          <span :class="{ bad: r.earlyWipe >= 0.1 }">· {{ pct(r.earlyWipe) }} wipe within 10 floors</span>
        </div>
        <div class="row foot">
          <small class="muted">{{
            hint ? 'Guards: grey = loses, amber ring = wins under 90% of the time. Hover for the odds.' : ''
          }}</small>
          <span class="grow" />
          <button class="btn small" :disabled="busy" @click="simulateRuns">
            {{ busy ? 'Simulating…' : runs ? 'Run again' : 'Run estimate' }}
          </button>
        </div>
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
  grid-template-columns: repeat(3, minmax(0, 1fr));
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
  position: relative;
}
.mon.busy {
  border-style: dashed;
}
.mon .where {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 32px;
  height: 32px;
}
.mon .up {
  color: var(--green);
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
  flex-direction: column;
  gap: 6px;
  font-size: var(--fs-sm);
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}
.gl {
  gap: 1px;
}
.gl .lbl {
  width: 150px;
}
.run .from {
  width: 80px;
  color: var(--muted);
}
.run.top {
  padding: 2px 6px;
  margin: 0 -6px;
  border-radius: var(--r-sm, 6px);
  background: color-mix(in srgb, var(--yellow) 14%, transparent);
}
.run.top .from {
  color: var(--yellow);
}
.bag .lbl {
  width: 40px;
}
.bag .money {
  color: var(--yellow);
  margin-right: 4px;
}
.bag .it {
  position: relative;
  display: inline-flex;
}
.bag .it img {
  width: 28px;
  height: 28px;
  object-fit: contain;
  image-rendering: pixelated;
}
.bag .it b {
  position: absolute;
  right: -2px;
  bottom: -4px;
  font-size: var(--fs-micro);
  text-shadow: 0 1px 2px #000;
}
.foot {
  margin-top: 2px;
}
.gl img.shaky {
  outline: 1px solid #f0a020;
  border-radius: 4px;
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
