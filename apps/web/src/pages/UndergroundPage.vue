<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { speciesOf, teamFits, type SaveMon, type Species } from '@pokecatch/core';
import CheckBox from '../components/CheckBox.vue';
import PageTabs from '../components/PageTabs.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import PoolOptions from '../components/PoolOptions.vue';
import UndergroundBay from '../components/UndergroundBay.vue';
import { speciesById, useGameData } from '../composables/gameData.ts';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import { useShinyBonus, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { usePoolOptions } from '../composables/sim.ts';
import { useLentOption, useUndergroundPlan, type OptimizedPlan, type UnderMon } from '../composables/underPlan.ts';
import RankingsPage from './RankingsPage.vue';

const { data } = useGameData();
const { save } = useSave();
const tab = ref<'ranking' | 'team'>('team');
useQueryState({ tab: qEnum(tab, 'team', ['ranking', 'team'] as const) });
const opts = useUndergroundOptions();
const bonus = useShinyBonus(data);
const { bays, available, left, best, mega, optimize } = useUndergroundPlan(data, save);

// Each bay's team: the grades' suggestion until you optimize or change it here (only in this page, never in the game).
const teams = ref<string[][]>([]);
watch(
  bays,
  (b) => {
    // Ones sent or lent out meanwhile leave the team you kept.
    const ready = new Set(available.value.map((m) => m.mon.uid));
    const kept = b.map((bay, i) => {
      const t = (teams.value[i] ?? []).filter((u) => !ready.size || ready.has(u));
      return t.length && !bay.running ? t : null;
    });
    // A new suggestion never takes a Pokémon from a team you kept.
    const used = new Set(kept.flatMap((t) => t ?? []));
    // Nor fills a bay Optimize left out once the kept teams use up the expeditions left.
    let room = left.value - kept.filter((t) => t).length;
    teams.value = b.map((bay, i) => kept[i] ?? (bay.recommended.length && room-- > 0 ? bay.recommended.filter((u) => !used.has(u)) : []));
  },
  { immediate: true },
);
/** The Pokémon picked in the other bays, each with its bay's number. */
const elsewhere = (i: number) =>
  new Map(teams.value.flatMap((t, j) => (j === i ? [] : t.map((u) => [u, bays.value[j].index + 1] as const))));

const byUid = computed(() => new Map(available.value.map((m) => [m.mon.uid, m])));
const monsOf = (uids: string[]) => uids.map((u) => byUid.value.get(u)).filter((m): m is UnderMon => !!m);
const nameOf = (m: UnderMon) => `${m.mon.shiny ? '✦' : ''}${m.sp.name}`;
/** What the last move between bays did, shown on the bay it was made for until a team changes again. */
const moved = shallowRef<{ bay: number; text: string; teams: string } | null>(null);
const movedNote = (i: number) => (moved.value?.bay === i && moved.value.teams === JSON.stringify(teams.value) ? moved.value.text : '');
function setTeams(next: string[][], bay: number, text: string) {
  teams.value = next;
  moved.value = text ? { bay, text, teams: JSON.stringify(next) } : null;
}
/** Gives bay `i` this team, wherever its Pokémon are. Bays that lose one get the best free Pokémon for them by grade. */
function give(i: number, uids: string[]) {
  const d = data.value;
  if (!d) return;
  const next = teams.value.map((t, j) => (j === i ? [...uids] : t.filter((u) => !uids.includes(u))));
  const notes: string[] = [];
  next.forEach((t, j) => {
    const gone = teams.value[j].filter((u) => j !== i && uids.includes(u));
    if (!gone.length) return;
    const theme = bays.value[j].theme;
    const taken = new Set(next.flat());
    const free = available.value
      .filter((m) => !m.manual && !taken.has(m.mon.uid) && (m.grade[theme] ?? 0) > 0)
      .sort((x, y) => y.grade[theme] - x.grade[theme]);
    const added: UnderMon[] = [];
    for (const m of free) {
      if (added.length >= gone.length) break;
      if (!teamFits(d, monsOf(t), m)) continue;
      t.push(m.mon.uid);
      added.push(m);
    }
    const names = (list: UnderMon[]) => list.map(nameOf).join(', ');
    notes.push(
      `Took ${names(monsOf(gone))} from bay ${bays.value[j].index + 1}${added.length ? `, which got ${names(added)} instead` : ''}.`,
    );
  });
  setTeams(next, i, notes.join(' '));
}
/** Puts a Pokémon from another bay in bay `i`'s slot. The one it replaces goes the other way when that team can take it. */
function swap(i: number, slot: number, uid: string) {
  const d = data.value,
    j = teams.value.findIndex((t) => t.includes(uid));
  if (!d || j < 0 || j === i) return;
  const next = teams.value.map((t) => [...t]);
  const k = next[j].indexOf(uid);
  const old = byUid.value.get(next[i][slot]);
  next[j].splice(k, 1);
  const back = !!old && teamFits(d, monsOf(next[j]), old);
  if (back) next[j].splice(k, 0, old.mon.uid);
  if (next[i][slot]) next[i][slot] = uid;
  else next[i].push(uid);
  const mon = byUid.value.get(uid);
  const name = mon ? nameOf(mon) : '',
    bay = `bay ${bays.value[j].index + 1}`;
  setTeams(next, i, back ? `Swapped ${nameOf(old)} with ${name} from ${bay}.` : `Took ${name} from ${bay}, which has a free place now.`);
}
const resetAll = () => (teams.value = bays.value.map((b) => [...b.recommended]));

// Optimize: teams compared by simulated runs on the helper threads. Changing a team meanwhile drops the answer.
const optimizing = ref(false);
const failed = ref(false);
/** The last answer, for the whole plan (`all`) or one bay. */
const result = shallowRef<(OptimizedPlan & { all: boolean }) | null>(null);
/** Per bay index, the team Optimize gave it. */
const optimizedTeams = ref<Record<number, string>>({});
let gen = 0;
const cancel = () => {
  gen++;
  optimizing.value = false;
};
onUnmounted(cancel);
watch([() => JSON.stringify(teams.value), available], () => optimizing.value && cancel());
async function runOptimize(i?: number) {
  const g = ++gen;
  optimizing.value = true;
  failed.value = false;
  result.value = null;
  try {
    const stale = () => g !== gen;
    const r = i == null ? await optimize(stale) : await optimize(stale, bays.value[i].index, teams.value[i]);
    if (!r || stale()) return;
    optimizing.value = false;
    if (i == null) teams.value = bays.value.map((b, j) => r.teams.get(b.index) ?? teams.value[j]);
    else give(i, r.teams.get(bays.value[i].index) ?? teams.value[i]);
    for (const [index, t] of r.teams) optimizedTeams.value[index] = t.join();
    result.value = { ...r, all: i == null };
  } catch {
    if (g === gen) failed.value = true;
  } finally {
    if (g === gen) optimizing.value = false;
  }
}
const isOptimized = (i: number) => !!teams.value[i]?.length && teams.value[i].join() === optimizedTeams.value[bays.value[i].index];
const allOptimized = computed(() => bays.value.every((b, i) => b.running || !teams.value[i]?.length || isOptimized(i)));
/** The answer's gem value, while its teams are still the ones shown. */
const shownResult = computed(() => {
  const r = result.value;
  const same = r && bays.value.every((b, i) => !r.teams.has(b.index) || teams.value[i]?.join() === r.teams.get(b.index)!.join());
  return same ? r : null;
});
const num = (x: number) => Math.round(x).toLocaleString('en-US');
const pool = usePoolOptions();
const useLent = useLentOption();
const lent = computed(() => available.value.filter((m) => m.lentBy));
// A new pool means new suggestions: show them.
watch(() => [pool.value.busy, pool.value.levelUp, pool.value.rankUp, useLent.value], resetAll);

const opened = ref<{ species: Species; mon: SaveMon; theme: string } | null>(null);
const open = (mon: SaveMon, theme: string) => {
  const sp = data.value ? speciesOf(speciesById(data.value), mon.id) : undefined;
  if (sp) opened.value = { species: sp, mon, theme };
};
const running = computed(() => bays.value.filter((b) => b.running && !b.running.done).length);
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Underground"
    icon="⛏️"
    color="orange"
    :tabs="[
      { key: 'ranking', label: 'Ranking' },
      { key: 'team', label: 'Team' },
    ]"
  >
    <template v-if="tab === 'team'">
      <p v-if="!save" class="muted">Load your save to plan today's expeditions.</p>
      <template v-else>
        <div class="topbar">
          <span
            >Expeditions left today: <b class="gold">{{ left }}</b> / 10</span
          >
          <span v-if="running" class="muted">· {{ running }} running</span>
          <span class="muted"
            >· {{ available.length }} Pokémon to pick from ({{ pool.busy ? 'PC, Day Care, Underground' : 'PC'
            }}{{ pool.rankUp ? ', any level, as rank V' : pool.levelUp ? ', any level' : ', Lv50+' }}, not sent today{{
              lent.length ? `, ${lent.length} from friends` : ''
            }})</span
          >
          <span class="grow" />
          <PoolOptions />
          <CheckBox
            v-if="lent.length"
            v-model="useLent"
            title="Let suggestions use Pokémon your friends lend: one per team, three a day from each friend. Off, you can still pick them by hand."
            >Include borrowed</CheckBox
          >
          <button
            class="btn"
            :class="{ primary: !allOptimized }"
            :disabled="optimizing || !available.length || left <= 0"
            @click="runOptimize()"
          >
            {{ optimizing ? 'Simulating teams…' : '⚡ Optimize all' }}
          </button>
        </div>
        <p class="muted note">
          Today's bays from your save. The first suggestion goes by grades, split across all open bays (no Pokémon twice). Optimize all then
          simulates whole runs, tries swaps within and between bays, and keeps the plan with the most total gem value; it can take a minute.
          A bay's own Optimize looks for the best team for that bay alone, even with Pokémon from the other bays, which then get the next
          best. With fewer expeditions left than free bays, the best bays are filled. The guard check runs by itself (floors 100 and 150,
          rank I and II guards ×2). Click a Pokémon for its stats and grades; change it from the list to try another, also one from another
          bay.
        </p>
        <p v-if="lent.some((m) => m.tasteUnknown)" class="muted note">
          Borrowed Pokémon: the game's list doesn't tell their taste or the lender's shiny bonus, so they're weighed without a taste and
          with +10% if shiny.
        </p>
        <p v-if="failed" class="muted">The simulation failed. Try Optimize again.</p>
        <p v-else-if="shownResult">
          {{ shownResult.all ? 'This plan' : 'This team' }}: about <b class="gold">{{ num(shownResult.value) }}</b> gem value in simulated
          runs
          <small class="muted">(by grades alone: {{ num(shownResult.before) }})</small>
        </p>
        <p v-if="!bays.length" class="muted">No bay found in your save.</p>
        <div class="grid">
          <UndergroundBay
            v-for="(b, i) in bays"
            :key="b.index"
            v-model="teams[i]"
            :bay="b"
            :available="available"
            :dex-max="opts.dexMax"
            :elsewhere="elsewhere(i)"
            :note="movedNote(i)"
            :log="save.under?.log?.[b.theme]"
            :best-floor="best"
            :mega="mega"
            :optimized="isOptimized(i)"
            :optimizing="optimizing"
            @optimize="runOptimize(i)"
            @give="(uids) => give(i, uids)"
            @swap="(slot, uid) => swap(i, slot, uid)"
            @open="(m) => open(m, b.theme)"
          />
        </div>
      </template>
    </template>
  </PageTabs>
  <RankingsPage v-if="tab === 'ranking'" scope="underground" title="Ranking" icon="📊" />
  <PokemonDetail
    v-if="opened && data"
    :species="opened.species"
    :shiny="!!opened.mon.shiny"
    :mine="opened.mon"
    :bonus="bonus"
    :matchup-key="`under:${opened.theme}`"
    @close="opened = null"
  />
</template>

<style scoped>
.topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.grow {
  flex: 1;
}
.note {
  font-size: var(--fs-caption);
  margin: 6px 0 12px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr));
  gap: 12px;
}
</style>
