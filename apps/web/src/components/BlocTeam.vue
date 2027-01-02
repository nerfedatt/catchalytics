<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import {
  BLOC_TASTES,
  blocLoot,
  blocSteps,
  eliteRank,
  eventExtraRegions,
  eventRunsToday,
  fightPlaceOf,
  letter,
  type BlocEstimate,
  type LegendTier,
  type Matchup,
} from '@pokecatch/core';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { useSave } from '../composables/save.ts';
import { speciesGrades } from '../composables/rankings.ts';
import { simulate, useCandidates, usePoolOptions, type OwnedMon } from '../composables/sim.ts';
import { poolOptions, slotOptions, useTeamEdit } from '../composables/teamEdit.ts';
import { useToday, useTodayBloc } from '../composables/today.ts';
import { roman, type PixelOption } from '../ui.ts';
import type { SimResponse, WireCandidate } from '../workers/simTypes.ts';
import PixelSelect from './PixelSelect.vue';
import PoolOptions from './PoolOptions.vue';
import TeamGrid from './TeamGrid.vue';

const { data } = useGameData();
const { save } = useSave();
const { free, byUid, freeByUid } = useCandidates(data, 50);
const pool = usePoolOptions();

const last = computed(() => save.value?.bloc?.last ?? null);
const today = useToday();
/** Today's boss and taste: as the game shows them (read by the extension), or from a fight in the save dated today. */
const todays = useTodayBloc(data);
const boss = ref<number>(todays.value?.id ?? last.value?.boss ?? data.value?.rules.blocBosses[0]?.id ?? 143);
const taste = ref<string>(todays.value?.taste ?? last.value?.taste ?? 'atk');
// Only when the day, its boss or its taste changes, so reloading the save keeps a boss picked by hand.
watch(
  () => (todays.value ? `${today.value}|${todays.value.id}|${todays.value.taste}` : ''),
  () => {
    const t = todays.value;
    if (!t) return;
    boss.value = t.id;
    if (t.taste) taste.value = t.taste;
  },
);
/**
 * Where you are in the adventure: the game computes the fight's stats there (levels up to a zone's cap, ranks above an
 * Elite or League tier ×ELITE.OVER). Only worth a warning when it caps something.
 */
const place = computed(() => {
  const p = fightPlaceOf(save.value?.adv);
  return p.tier || (p.level && p.level < 100) ? p : null;
});
const placeText = computed(() => {
  const p = place.value,
    d = data.value;
  if (!p || !d) return '';
  const zone = save.value?.adv?.zone?.elite ? 'an Elite zone' : save.value?.adv?.league?.tier ? 'a League' : 'a zone';
  const parts = [
    p.tier
      ? `ranks above ${roman(p.tier)} count ×${d.rules.legend?.ELITE.OVER ?? 0.1} (rank V fights as ${eliteRank(d, 5, p.tier as LegendTier).toFixed(1)})`
      : '',
    p.level && p.level < 100 ? `levels count up to Lv${p.level}` : '',
  ].filter(Boolean);
  return `You're in ${zone}${p.tier ? ` (tier ${roman(p.tier)})` : ''}. A Pokéblock fight started from there uses your stats there: ${parts.join(' and ')}.`;
});
const multi = computed(() => data.value?.rules.bloc?.MULTI.TASTE ?? 'all');
const bossOptions = computed<PixelOption<number>[]>(() =>
  (data.value?.rules.blocBosses ?? []).map((b) => ({
    value: b.id,
    label: data.value!.species.find((s) => s.id === b.id)?.name ?? String(b.id),
    img: spriteUrl(b.id),
  })),
);
const tastes = computed(() => [
  ...BLOC_TASTES.map((t) => ({ key: t.key, label: `${t.flavor} (${t.key.toUpperCase()})` })),
  { key: multi.value, label: 'All (weekend)' },
]);

const current = computed(() => (save.value?.eventTeams?.bloc ?? []).map((u) => byUid.value.get(u)).filter((x) => !!x));
const res = shallowRef<Extract<SimResponse, { kind: 'bloc' }> | null>(null);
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
    const r = await simulate(d, { kind: 'blocCheck', team: wiresOf(uids), boss: boss.value, taste: taste.value });
    return r.kind === 'blocCheck' ? r.estimate : null;
  },
  () => `bloc:${boss.value}`,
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
const busy = ref(false);
const error = ref('');
/** The latest search: late answers for another boss, taste or pool are dropped. */
let runId = 0;
/** Level-ups that help: asked once the team is in, so the team shows first. */
const more = shallowRef<Extract<SimResponse, { kind: 'blocMore' }> | null>(null);
async function findMore(id: number, r: Extract<SimResponse, { kind: 'bloc' }>) {
  const d = data.value;
  if (!d) return;
  try {
    const m = await simulate(d, {
      kind: 'blocMore',
      pool: free.value.map((x) => x.wire),
      team: r.team,
      dmgBy: r.estimate.dmgBy,
      boss: boss.value,
      taste: taste.value,
    });
    if (id === runId && m.kind === 'blocMore') more.value = m;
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
  more.value = null;
  try {
    const r = await simulate(d, {
      kind: 'bloc',
      pool: free.value.map((x) => x.wire),
      current: current.value.map((x) => x!.wire),
      boss: boss.value,
      taste: taste.value,
      ...(place.value ? { place: place.value } : {}),
    });
    if (id === runId && r.kind === 'bloc' && !saved.value) {
      res.value = r;
      void findMore(id, r);
    }
  } catch (e) {
    if (id === runId) error.value = (e as Error).message;
  } finally {
    if (id === runId) busy.value = false;
  }
}
watch(
  [
    boss,
    taste,
    () => free.value.length,
    () => pool.value.busy,
    () => pool.value.levelUp,
    () => pool.value.rankUp,
    () => JSON.stringify(place.value),
  ],
  run,
  {
    immediate: true,
  },
);

const stepName = (i: number) => {
  const st = data.value ? blocSteps(data.value, taste.value)[i] : null;
  return st ? (st.r ? `Rank ${roman(st.r) || st.r}` : `Lv. ${st.lv}`) : String(i);
};
const lootText = (step: number) => {
  if (!data.value) return '';
  const l = blocLoot(data.value, taste.value, step);
  return `${l.taste} blocks${l.rainbow ? ` + ${l.rainbow} rainbow` : ''}`;
};
const summary = (e: BlocEstimate | null) =>
  e ? `Step ${e.stepMedian} (${stepName(e.stepMedian)})${e.stepP25 !== e.stepP75 ? ` · ${e.stepP25}–${e.stepP75}` : ''}` : '–';
/** Every Pokémon you could put in a slot, best against this boss first (its grade in today's fight, this taste). */
const swapOptions = computed<PixelOption<string>[]>(() => {
  const d = data.value;
  const b = d?.rules.blocBosses.find((x) => x.id === boss.value);
  const sp = d?.species.find((x) => x.id === boss.value);
  if (!d || !b || !sp) return [];
  const mu: Matchup = {
    key: `bloc:${b.id}~${taste.value}`,
    label: sp.name,
    group: 'bloc',
    foes: [sp.types],
    foeMoves: b.moves,
    bloc: { boss: b.id, taste: taste.value },
  };
  const grades = speciesGrades(d, mu, 0);
  const g = (x: OwnedMon) => grades.get(x.sp.id)?.grade ?? 0;
  return poolOptions(free.value, g, (x) => (g(x) ? `${letter(g(x))} ${Math.round(g(x))}` : ''));
});
const optionsFor = (i: number) => slotOptions(data.value, swapOptions.value, edit.value, i, freeByUid.value);
const suggested = computed(() => {
  const r = res.value;
  if (!r && !offSuggestion.value) return [];
  const team = offSuggestion.value || !r ? wiresOf(edit.value) : r.team;
  const est = shown.value;
  const total = est?.dmgBy.reduce((a, b) => a + b, 0) || 1;
  const inCurrent = new Set(current.value.map((x) => x!.mon.uid));
  return team
    .map((w, i) => ({ x: byUid.value.get(w.key), i }))
    .filter((y) => !!y.x)
    .map(({ x, i }) => ({
      mon: x!.mon,
      sp: x!.sp,
      line: est ? `${Math.round((100 * est.dmgBy[i]) / total)}% dmg · up ${Math.round(est.upFor[i])}s` : undefined,
      tag: inCurrent.has(x!.mon.uid) ? undefined : 'New',
      potential: freeByUid.value.get(x!.mon.uid)?.potential,
      rankUp: freeByUid.value.get(x!.mon.uid)?.rankUp,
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
const currentCards = computed(() => current.value.map((x) => ({ mon: x!.mon, sp: x!.sp })));
/** The last real fight, when it matches the boss and taste picked here. */
const lastMatch = computed(() => (last.value && last.value.boss === boss.value && last.value.taste === taste.value ? last.value : null));
const lastIsCurrent = computed(() => {
  const l = lastMatch.value;
  const cur = save.value?.eventTeams?.bloc ?? [];
  return !!l && l.team.length === cur.length && l.team.every((u) => cur.includes(u));
});
const nameOf = (uid: string | null) => (uid ? (byUid.value.get(uid)?.sp.name ?? '?') : '');
const runsToday = computed(() => (save.value ? eventRunsToday(save.value, 'bloc', today.value) : 0));
const extra = computed(() => (save.value && data.value ? eventExtraRegions(data.value, save.value, 'bloc') : []));
const perDay = computed(() => 1 + extra.value.length);
</script>

<template>
  <div class="opts">
    <span class="opt"
      >Boss<small v-if="todays?.id === boss" class="muted"> · today's, from {{ todays.from === 'game' ? 'the game' : 'your fight' }}</small>
      <PixelSelect v-model="boss" :options="bossOptions" searchable big
    /></span>
    <PoolOptions />
    <span class="opt"
      >Taste of the day
      <span class="seg">
        <button v-for="t in tastes" :key="t.key" class="btn" :class="{ on: taste === t.key }" @click="taste = t.key">{{ t.label }}</button>
      </span>
    </span>
  </div>
  <p v-if="!todays" class="warn-box">
    ⚠ Today's boss isn't known yet, so this may be an earlier day's. Open the game's Event tab with the extension on, then load your save
    again, or pick the boss and taste here.
  </p>
  <p class="muted note">
    The game's own fight, ported (BlocBoss.plan): 10 Pokémon hit on their own clocks for 150 s, the boss strikes back every 5 s. Simulated
    with our own random numbers. Pokémon in the Underground, Day Care or a trade can't join (tick Include busy to plan with them anyway).
    <template v-if="perDay > 1"
      >{{ perDay }} fights a day (one more for the {{ extra.join(', ') }} League), each paying its Pokéblocks in full.</template
    >
    <template v-if="runsToday"
      >Today: {{ runsToday }}/{{ perDay }} fight{{ perDay > 1 ? 's' : ''
      }}<template v-if="last?.day === today">, the last against {{ data?.species.find((s) => s.id === last?.boss)?.name }}</template
      >.</template
    >
  </p>

  <p v-if="!save" class="muted">Load your save to get a team.</p>
  <p v-else-if="busy && !res" class="muted">Simulating…</p>
  <p v-if="error || checkError" class="bad">{{ error || checkError }}</p>

  <template v-if="res || saved">
    <p v-if="placeText" class="warn-box">
      ⚠ {{ placeText }} Leave it before you fight<template v-if="res?.here && res.current"
        >: from there your current team reaches {{ summary(res.here) }} ({{ res.here.progress.toFixed(2) }} steps) instead of
        {{ summary(res.current) }} ({{ res.current.progress.toFixed(2) }})</template
      >.
    </p>
    <div class="tiles">
      <div class="tile">
        <small class="muted">{{ teamTitle }}</small>
        <template v-if="shown">
          <b>{{ summary(shown) }}</b>
          <small class="muted">≈ {{ lootText(shown.stepMedian) }}</small>
          <small v-if="offSuggestion && res" class="muted"
            >{{ shown.progress - res.estimate.progress >= 0 ? '+' : '' }}{{ (shown.progress - res.estimate.progress).toFixed(2) }} steps vs
            the suggestion</small
          >
        </template>
        <b v-else class="muted">Simulating…</b>
      </div>
      <div v-if="res" class="tile">
        <small class="muted">Your current team</small>
        <b>{{ summary(res.current) }}</b>
        <small v-if="res.current && sameAsCurrent" class="good">Nothing we tried beats it</small>
        <small v-else-if="res.current" class="muted"
          >{{ res.estimate.progress - res.current.progress >= 0 ? '+' : ''
          }}{{ (res.estimate.progress - res.current.progress).toFixed(2) }} steps with the suggestion</small
        >
        <small v-if="res.current && currentLeftOut.length" class="muted"
          >Uses {{ currentLeftOut.join(', ') }}, which the options above leave out of suggestions</small
        >
      </div>
      <div v-if="lastMatch" class="tile">
        <small class="muted">Your last real fight ({{ lastMatch.day }})</small>
        <b>Step {{ lastMatch.step }} · {{ Math.round((1 - lastMatch.pct) * 100) }}% into the next</b>
        <small v-if="lastIsCurrent && res?.current" class="muted"
          >Our model for that team: {{ res.current.progress.toFixed(2)
          }}<template v-if="res.here"> ({{ res.here.progress.toFixed(2) }} from where you are now)</template> vs real
          {{ (lastMatch.step + 1 - lastMatch.pct).toFixed(2) }}</small
        >
      </div>
    </div>
    <div class="teamhead">
      <h4>{{ teamTitle }} <span v-if="busy || checking" class="muted">· updating…</span></h4>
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
      Pick another Pokémon under any card to test it; <b>💾 Save team</b> shows it next time for this boss (no search),
      <b>⚡ Optimize</b> goes back to the suggestion.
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
          <span class="good">+{{ p.gain.toFixed(2) }} steps</span>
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
  gap: 10px 18px;
  align-items: center;
  margin: 14px 0 6px;
}
.opt {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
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
