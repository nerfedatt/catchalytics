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
  type BlocEstimate,
  type LegendTier,
} from '@pokecatch/core';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { liveBloc } from '../composables/extension.ts';
import { gameDay, useSave } from '../composables/save.ts';
import { simulate, useCandidates, usePoolOptions } from '../composables/sim.ts';
import { roman, type PixelOption } from '../ui.ts';
import type { SimResponse } from '../workers/simTypes.ts';
import PixelSelect from './PixelSelect.vue';
import PoolOptions from './PoolOptions.vue';
import TeamGrid from './TeamGrid.vue';

const { data } = useGameData();
const { save } = useSave();
const { free, byUid, freeByUid } = useCandidates(data, 50);
const pool = usePoolOptions();

const last = computed(() => save.value?.bloc?.last ?? null);
/** Today's boss and taste as the game shows them, read by the extension. */
const fromGame = computed(() => liveBloc(data.value, gameDay()));
const boss = ref<number>(fromGame.value?.id ?? last.value?.boss ?? data.value?.rules.blocBosses[0]?.id ?? 143);
const taste = ref<string>(fromGame.value?.taste ?? last.value?.taste ?? 'atk');
watch(fromGame, (g) => {
  if (!g) return;
  boss.value = g.id;
  if (g.taste) taste.value = g.taste;
});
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
const busy = ref(false);
const error = ref('');
async function run() {
  const d = data.value;
  if (!d || !free.value.length) return;
  busy.value = true;
  error.value = '';
  try {
    const r = await simulate(d, {
      kind: 'bloc',
      pool: free.value.map((x) => x.wire),
      current: current.value.map((x) => x!.wire),
      boss: boss.value,
      taste: taste.value,
      ...(place.value ? { place: place.value } : {}),
    });
    if (r.kind === 'bloc') res.value = r;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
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
const suggested = computed(() => {
  const r = res.value;
  if (!r) return [];
  const total = r.estimate.dmgBy.reduce((a, b) => a + b, 0) || 1;
  const inCurrent = new Set(current.value.map((x) => x!.mon.uid));
  return r.team
    .map((w, i) => ({ x: byUid.value.get(w.key), i }))
    .filter((y) => !!y.x)
    .map(({ x, i }) => ({
      mon: x!.mon,
      sp: x!.sp,
      line: `${Math.round((100 * r.estimate.dmgBy[i]) / total)}% dmg · up ${Math.round(r.estimate.upFor[i])}s`,
      tag: inCurrent.has(x!.mon.uid) ? undefined : 'New',
      potential: freeByUid.value.get(x!.mon.uid)?.potential,
      rankUp: freeByUid.value.get(x!.mon.uid)?.rankUp,
    }));
});
const currentCards = computed(() => current.value.map((x) => ({ mon: x!.mon, sp: x!.sp })));
/** The last real fight, when it matches the boss and taste picked here. */
const lastMatch = computed(() => (last.value && last.value.boss === boss.value && last.value.taste === taste.value ? last.value : null));
const lastIsCurrent = computed(() => {
  const l = lastMatch.value;
  const cur = save.value?.eventTeams?.bloc ?? [];
  return !!l && l.team.length === cur.length && l.team.every((u) => cur.includes(u));
});
const nameOf = (uid: string | null) => (uid ? (byUid.value.get(uid)?.sp.name ?? '?') : '');
const today = gameDay();
const runsToday = computed(() => (save.value ? eventRunsToday(save.value, 'bloc', today) : 0));
const extra = computed(() => (save.value && data.value ? eventExtraRegions(data.value, save.value, 'bloc') : []));
const perDay = computed(() => 1 + extra.value.length);
</script>

<template>
  <div class="opts">
    <span class="opt"
      >Boss<small v-if="fromGame?.id === boss" class="muted"> · today's, from the game</small>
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
  <p v-if="error" class="bad">{{ error }}</p>

  <template v-if="res">
    <p v-if="placeText" class="warn-box">
      ⚠ {{ placeText }} Leave it before you fight<template v-if="res.here && res.current"
        >: from there your current team reaches {{ summary(res.here) }} ({{ res.here.progress.toFixed(2) }} steps) instead of
        {{ summary(res.current) }} ({{ res.current.progress.toFixed(2) }})</template
      >.
    </p>
    <div class="tiles">
      <div class="tile">
        <small class="muted">Suggested team</small>
        <b>{{ summary(res.estimate) }}</b>
        <small class="muted">≈ {{ lootText(res.estimate.stepMedian) }}</small>
      </div>
      <div class="tile">
        <small class="muted">Your current team</small>
        <b>{{ summary(res.current) }}</b>
        <small v-if="res.current" class="muted"
          >{{ res.estimate.progress - res.current.progress >= 0 ? '+' : ''
          }}{{ (res.estimate.progress - res.current.progress).toFixed(2) }} steps with the suggestion</small
        >
      </div>
      <div v-if="lastMatch" class="tile">
        <small class="muted">Your last real fight ({{ lastMatch.day }})</small>
        <b>Step {{ lastMatch.step }} · {{ Math.round((1 - lastMatch.pct) * 100) }}% into the next</b>
        <small v-if="lastIsCurrent && res.current" class="muted"
          >Our model for that team: {{ res.current.progress.toFixed(2)
          }}<template v-if="res.here"> ({{ res.here.progress.toFixed(2) }} from where you are now)</template> vs real
          {{ (lastMatch.step + 1 - lastMatch.pct).toFixed(2) }}</small
        >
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
.warn-box {
  margin: 0 0 10px;
  padding: 8px 12px;
  border: 2px solid var(--orange);
  border-radius: var(--r-md);
  background: var(--panel-2);
  line-height: 1.5;
}
</style>
