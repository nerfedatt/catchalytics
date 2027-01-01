<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  bestStart,
  foeRanks,
  gamePick,
  geodeValues,
  letter,
  teamFits,
  themeOf,
  type RunEstimate,
  type SaveMon,
  type StatContext,
  type UnderLogEntry,
} from '@pokecatch/core';
import { itemUrl, speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { live } from '../composables/extension.ts';
import { runJobs } from '../composables/pool.ts';
import { startFloorsFor, type Bay, type UnderMon } from '../composables/underPlan.ts';
import type { HelperJobResult } from '../workers/jobs.ts';
import type { WireCandidate } from '../workers/simTypes.ts';
import { badgeBg, gradeColor, roman, type PixelOption } from '../ui.ts';
import PixelSelect from './PixelSelect.vue';
import PlaceIcon from './PlaceIcon.vue';
import UnderPastRuns from './UnderPastRuns.vue';

const props = defineProps<{
  bay: Bay;
  available: UnderMon[];
  dexMax: number;
  /** uids picked in the other bays, with the bay's number */ elsewhere: Map<string, number>;
  /** What the last move between bays did. */
  note: string;
  /** The theme's past expeditions. */
  log?: { n: number; t: UnderLogEntry[] };
  /** Your best Underground floor (`underTop`): the game offers start floors up to it. */
  bestFloor: number;
  /** Mega Evolution open: Supreme geodes can drop. */
  mega: boolean;
  /** The team is the last one Optimize worked out. */
  optimized: boolean;
  /** Optimize is running (for this bay or all of them). */
  optimizing: boolean;
}>();
const team = defineModel<string[]>({ required: true });
const emit = defineEmits<{
  open: [mon: SaveMon];
  optimize: [];
  /** The whole team, wherever its Pokémon are. */ give: [uids: string[]];
  /** One from another bay. */ swap: [slot: number, uid: string];
}>();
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
        label: `${m.mon.shiny ? '✦ ' : ''}${m.sp.name}${m.mon.rank ? ' ' + roman(m.mon.rank) : ''} · Lv${m.mon.level}${m.rankUp ? ' ⇡R5' : m.potential ? ' ⇡100' : ''}${g ? ` · ${letter(g)} ${Math.round(g)}` : ''}${PLACE[m.where] ?? ''}${m.lentBy ? ' · borrowed' : ''}`,
        img: spriteUrl(m.mon.id, !!m.mon.shiny),
      };
    }),
);
const PLACE: Partial<Record<UnderMon['where'], string>> = { daycare: ' · Day Care', underground: ' · Underground' };
/** Slot `i`'s choices: ones from another bay swap places; those already in this team, and what the team rules bar (a 2nd Mega, a 2nd copy…), are greyed out. */
const optionsFor = (i: number): PixelOption<string>[] => {
  const d = data.value;
  const others = members.value.filter((_, j) => j !== i);
  if (!d) return options.value;
  const here = new Set(others.map((m) => m.mon.uid));
  return options.value.map((o) => {
    const m = byUid.value.get(o.value);
    const bay = props.elsewhere.get(o.value);
    const why = here.has(o.value) ? 'in this team' : m && !teamFits(d, others, m) ? 'team rule' : '';
    return why ? { ...o, label: `${o.label} · ${why}`, disabled: true } : bay ? { ...o, label: `${o.label} · in bay ${bay}` } : o;
  });
};
const setSlot = (i: number, uid: string) => {
  if (props.elsewhere.has(uid)) return emit('swap', i, uid);
  const next = [...team.value];
  next[i] = uid;
  team.value = next.filter(Boolean);
};
const usePreset = () => (team.value = props.bay.preset.filter((u) => byUid.value.has(u) && !props.elsewhere.has(u)));

// The team the game itself would suggest here: your own Pokémon in the PC as they are now, not in another bay.
const gameTeam = computed(() => {
  const d = data.value,
    th = theme.value;
  if (!d || !th || props.bay.running) return [];
  const pool = props.available.filter((m) => m.where === 'pc' && !m.lentBy && m.mon.level >= 50 && !props.elsewhere.has(m.mon.uid));
  return gamePick(
    d,
    th,
    pool.map((m) => ({ sp: m.sp, ctx: m.now, shiny: !!m.mon.shiny, key: m.mon.uid })),
  ).map((c) => byUid.value.get(c.key)!);
});
const keyOf = (list: UnderMon[]) =>
  list
    .map((m) => m.mon.uid)
    .sort()
    .join();
const sameAsGame = computed(() => keyOf(gameTeam.value) === keyOf(members.value));
/** The game's team in the last run estimate, while it's still the one suggested. */
const gameRun = shallowRef<{ key: string; best: RunEstimate } | null>(null);
const gameBest = computed(() =>
  runs.value && !sameAsGame.value && gameRun.value?.key === keyOf(gameTeam.value) ? gameRun.value.best : null,
);
const versus = computed(() => {
  const mine = best.value?.gems,
    game = gameBest.value?.gems;
  if (!mine || game == null) return '';
  const diff = Math.round((game / mine - 1) * 100);
  return diff ? `${Math.abs(diff)}% ${diff > 0 ? 'more' : 'less'} than this team` : 'the same as this team';
});

// Guard check on every change (after a short pause), run estimate on demand. Both run on the helper threads.
const hint = shallowRef<HelperJobResult['underHint'] | null>(null);
const runs = shallowRef<RunEstimate[] | null>(null);
const busy = ref(false);
let timer = 0;
/** Bumped on each change: a result that comes back after another change is dropped. */
let gen = 0;
const wire = (list: { mon: SaveMon; sp: { id: number }; ctx: StatContext }[]): WireCandidate[] =>
  list.map((m) => ({ id: m.sp.id, ctx: m.ctx, key: m.mon.uid }));
watch(
  [() => members.value.map((m) => m.mon.uid).join(), theme],
  () => {
    hint.value = null;
    runs.value = null;
    busy.value = false;
    gen++;
    clearTimeout(timer);
    if (!members.value.length || !theme.value || props.bay.running) return;
    const g = gen;
    timer = window.setTimeout(() => {
      const d = data.value,
        th = theme.value;
      if (!d || !th) return;
      void runJobs(d, [{ kind: 'underHint' as const, team: wire(members.value), theme: th.key }]).then(
        ([h]) => g === gen && (hint.value = h),
        () => undefined,
      );
    }, 300);
  },
  { immediate: true },
);
onUnmounted(() => {
  clearTimeout(timer);
  gen++;
});

/** Start floors to compare: the usual ones you've unlocked (the game only offers starts up to your best floor). */
const starts = computed(() => startFloorsFor(data.value, props.bestFloor));
function simulateRuns() {
  const d = data.value,
    th = theme.value;
  if (!d || !th) return;
  busy.value = true;
  const g = gen,
    game = sameAsGame.value ? [] : gameTeam.value,
    n = starts.value.length;
  const sims = [wire(members.value), ...(game.length ? [wire(game.map((m) => ({ ...m, ctx: m.now })))] : [])];
  void runJobs(
    d,
    sims.flatMap((team) =>
      starts.value.map((start) => ({ kind: 'underRun' as const, team, theme: th.key, start, dexMax: props.dexMax, mega: props.mega })),
    ),
  )
    .then(
      (r) => {
        if (g !== gen) return;
        runs.value = r.slice(0, n);
        const top = game.length ? bestStart(r.slice(n)) : undefined;
        gameRun.value = top ? { key: keyOf(game), best: top } : null;
      },
      () => undefined,
    )
    .finally(() => g === gen && (busy.value = false));
}
const best = computed(() => (runs.value ? bestStart(runs.value) : undefined));
const recFloor = computed(() => best.value?.start ?? hint.value?.floor ?? null);
const bonusAt = (s: number) => (data.value?.rules.underground.startBonus?.[s] ?? 1).toFixed(2).replace(/0$/, '');

// An expedition under way or over: our own estimate of where it ends (never the game's worked-out result).
const runEst = shallowRef<RunEstimate | null>(null);
let runGen = 0;
watch(
  () => {
    const r = props.bay.running;
    return r && r.members.length
      ? `${r.members.map((m) => m.mon.uid).join()}|${r.from}|${theme.value?.key}|${props.dexMax}|${props.mega}`
      : '';
  },
  (k) => {
    runEst.value = null;
    const g = ++runGen;
    const d = data.value,
      th = theme.value,
      r = props.bay.running;
    if (!k || !r || !d || !th) return;
    void runJobs(d, [
      { kind: 'underRun' as const, team: wire(r.members), theme: th.key, start: r.from, dexMax: props.dexMax, mega: props.mega },
    ]).then(
      ([e]) => g === runGen && (runEst.value = e),
      () => undefined,
    );
  },
  { immediate: true },
);
onUnmounted(() => runGen++);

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
        <button
          v-if="bay.preset.length"
          class="btn small"
          title="Your preset team for this bay in the game, without Pokémon picked in another bay"
          @click="usePreset"
        >
          Preset
        </button>
        <button
          class="btn small"
          :class="{ primary: !optimized }"
          :disabled="optimizing || !available.length"
          title="The best team for this bay alone by simulated runs, even with Pokémon picked in the other bays (they get the next best)"
          @click="emit('optimize')"
        >
          ⚡ Optimize
        </button>
      </template>
    </header>

    <div v-if="bay.running" class="running">
      <p class="muted">
        {{
          bay.running.done
            ? `Expedition over, started at floor ${bay.running.from}: take it back in the game.`
            : `On an expedition, started at floor ${bay.running.from}.`
        }}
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
          <small v-if="bagGems" class="muted">· {{ num(bagGems) }} gem value{{ bay.running.done ? '' : ' so far' }}</small>
        </div>
        <div class="row">
          <template v-if="runEst">
            <span
              >Estimated end: floor <b class="gold">{{ runEst.median }}</b>
              <small class="muted">({{ runEst.p25 }}–{{ runEst.p75 }})</small></span
            >
            <small class="muted">· about {{ num(runEst.gems) }} gem value</small>
          </template>
          <span v-else class="muted">Estimating where it ends…</span>
        </div>
        <small class="muted"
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
              :title="`Open ${members[i - 1].sp.name}${members[i - 1].lentBy ? ` (${members[i - 1].lentBy})` : ''}`"
              @click="emit('open', members[i - 1].mon)"
            >
              <PlaceIcon v-if="members[i - 1].where !== 'pc'" class="where" :where="members[i - 1].where" />
              <img :src="spriteUrl(members[i - 1].mon.id, !!members[i - 1].mon.shiny)" alt="" />
              <b>{{ members[i - 1].mon.shiny ? '✦' : '' }}{{ members[i - 1].sp.name }}</b>
              <small class="muted"
                >{{ members[i - 1].lentBy ? '🤝 ' : '' }}Lv{{ members[i - 1].mon.level
                }}{{ members[i - 1].mon.rank ? ` R${members[i - 1].mon.rank}` : ''
                }}<span v-if="members[i - 1].rankUp" class="up" title="Weighed at rank V and Lv100: rank it up first"> ⇡R5</span
                ><span v-else-if="members[i - 1].potential" class="up" title="Weighed at Lv100: level it up first"> ⇡100</span></small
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

      <p v-if="note" class="muted moved">{{ note }}</p>
      <div v-if="gameTeam.length" class="row game">
        <small class="muted">The game would suggest</small>
        <img
          v-for="m in gameTeam"
          :key="m.mon.uid"
          :src="spriteUrl(m.mon.id, !!m.mon.shiny)"
          :alt="m.sp.name"
          :title="`${m.mon.shiny ? '✦ ' : ''}${m.sp.name} · Lv${m.mon.level}${m.mon.rank ? ' R' + m.mon.rank : ''}`"
        />
        <small v-if="sameAsGame" class="ok">this team</small>
        <template v-else>
          <button
            class="btn small"
            title="Put the game's team in this bay"
            @click="
              emit(
                'give',
                gameTeam.map((m) => m.mon.uid),
              )
            "
          >
            Use
          </button>
          <small v-if="gameBest"
            ><b class="gold">{{ num(gameBest.gems) }}</b> gem value from {{ gameBest.start }}, ends ~{{ gameBest.median }}
            <span class="muted">· {{ versus }}</span></small
          >
          <small v-else class="muted">· Run estimate compares it</small>
        </template>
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
      <UnderPastRuns v-if="log?.t.length" :runs="log.t" :total="log.n" :ready="(u) => byUid.has(u)" @use="(uids) => emit('give', uids)" />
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
.moved {
  margin: 0;
  font-size: var(--fs-caption);
}
.game img {
  width: 40px;
  height: 40px;
  object-fit: contain;
  image-rendering: pixelated;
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
