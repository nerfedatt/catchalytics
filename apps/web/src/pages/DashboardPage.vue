<script setup lang="ts">
import { computed } from 'vue';
import {
  dexProgress,
  gradeScale,
  matchups,
  scoreIn,
  shinyBonusByRegion,
  statContextOf,
  allMons,
  baseSpeciesId,
  letter,
} from '@pokecatch/core';
import SaveLoader from '../components/SaveLoader.vue';
import TypeChip from '../components/TypeChip.vue';
import { speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { gameDay, useSave } from '../composables/save.ts';

const { data } = useGameData();
const { save } = useSave();
const fmt = (n?: number) => (n ?? 0).toLocaleString('en-US');
const today = gameDay();

const dex = computed(() => (save.value && data.value ? dexProgress(save.value, data.value) : []));
const bonus = computed(() => (save.value && data.value ? shinyBonusByRegion(save.value, data.value) : null));

const resources = computed(() => {
  const it = save.value?.items ?? {};
  return [
    { label: 'Rare Candy', value: it['rare-candy'] },
    { label: 'Big Candy', value: it['exp-candy-big'] },
    { label: 'XL Candy', value: it['exp-candy-xl'] },
    { label: 'Rainbow blocks', value: it['mystery-candy'] },
    { label: 'Battle Points', value: save.value?.tower?.bp },
    { label: 'Shards', value: it['event-shard'] },
  ];
});

/** What's done in today's game day (Paris midnight reset), from the save's own markers. */
const checklist = computed(() => {
  const s = save.value;
  if (!s) return [];
  const eliteToday = Object.values(s.elite ?? {})
    .flatMap((e) => Object.values(e.ats ?? {}))
    .filter((t) => gameDay(t) === today).length;
  const sent = s.under?.day === today ? (s.under?.sent ?? 0) : 0;
  return [
    { label: 'Candy Factory', done: s.candy?.played === today },
    { label: 'Pokéblock boss', done: s.bloc?.played === today },
    { label: 'Shiny raid', done: Object.keys(s.raids?.done ?? {}).some((k) => k.endsWith(today)) },
    { label: `Underground ${sent}/10`, done: sent >= 10 },
    { label: `Elite wins today: ${eliteToday}`, done: eliteToday > 0 },
  ];
});

const strongest = computed(() => {
  const d = data.value,
    s = save.value,
    b = bonus.value;
  if (!d || !s || !b) return [];
  const mu = matchups(d)[0];
  const scale = gradeScale(d, mu);
  const byId = speciesById(d);
  return allMons(s)
    .map(({ mon }) => ({ mon, sp: byId.get(baseSpeciesId(mon.id)) }))
    .filter((x): x is { mon: typeof x.mon; sp: NonNullable<typeof x.sp> } => !!x.sp)
    .map((x) => ({ ...x, grade: scale(scoreIn(d, x.sp, mu, statContextOf(x.mon, b)).score) }))
    .sort((a, b2) => b2.grade - a.grade)
    .slice(0, 12);
});

const gems = computed(() => {
  const out: Record<string, number[]> = {};
  for (const [k, n] of Object.entries(save.value?.under?.gems ?? {})) {
    const [type, tier] = k.split(':');
    (out[type] ??= [0, 0, 0, 0])[Number(tier)] = n;
  }
  return Object.entries(out).sort(([a], [b]) => a.localeCompare(b));
});
const roman = (n?: number) => ['', 'I', 'II', 'III', 'IV', 'V'][n ?? 0] ?? '';
</script>

<template>
  <section class="panel">
    <div class="panel-head red">
      🏠 Dashboard <span class="aside">Game day {{ today }}</span>
    </div>
    <div class="panel-body">
      <SaveLoader />
      <p v-if="!save" class="muted help">
        Load your save to see your progress. With the toolkit: <code>npm run save:export</code>, then “From toolkit” (dev server) or “Load
        save file” with <code>private/save.json</code>. Your save stays in this browser; nothing is uploaded.
      </p>
    </div>
  </section>

  <template v-if="save && data">
    <section class="tiles">
      <div v-for="r in resources" :key="r.label" class="tile panel">
        <small class="muted">{{ r.label }}</small>
        <b>{{ fmt(r.value) }}</b>
      </div>
    </section>

    <div class="two">
      <section class="panel">
        <div class="panel-head orange">✅ Today</div>
        <ul class="panel-body checks">
          <li v-for="c in checklist" :key="c.label" :class="{ done: c.done }">
            <span class="box">{{ c.done ? '✔' : '' }}</span>{{ c.label }}
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="panel-head red">📕 Pokédex</div>
        <div class="panel-body dex">
          <div v-for="r in dex" :key="r.region" class="dexrow">
            <b>{{ r.name }}</b>
            <div class="bar"><span :style="{ width: `${(100 * r.caught) / r.total}%` }" /></div>
            <span class="num">{{ r.caught }} / {{ r.total }}</span>
            <span class="num gold" :title="`Shiny stat bonus +${Math.round((bonus?.[r.region] ?? 0) * 100)}%`"
              >✦ {{ r.shiny }} · +{{ Math.round((bonus?.[r.region] ?? 0) * 100) }}%</span
            >
          </div>
        </div>
      </section>
    </div>

    <section class="panel">
      <div class="panel-head blue">💪 Your strongest (overall) <RouterLink to="/rankings" class="aside">Full rankings ›</RouterLink></div>
      <div class="panel-body strong">
        <div v-for="x in strongest" :key="x.mon.uid" class="mini">
          <span v-if="x.mon.rank" class="rank">{{ roman(x.mon.rank) }}</span>
          <img :src="spriteUrl(x.mon.id, !!x.mon.shiny)" :alt="x.sp.name" loading="lazy" />
          <b><span v-if="x.mon.shiny" class="gold">✦</span> {{ x.sp.name }}</b>
          <small class="muted">Lv. {{ x.mon.level }} · {{ letter(x.grade) }} {{ Math.round(x.grade) }}</small>
        </div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head orange">💎 Gem bag <span class="aside">common · uncommon · rare · legendary</span></div>
      <div class="panel-body gems">
        <div v-for="[type, n] in gems" :key="type" class="gem">
          <TypeChip :type="type" />
          <span v-for="(c, i) in n" :key="i" :class="{ zero: !c }">{{ c }}</span>
        </div>
      </div>
    </section>
  </template>
</template>

<style scoped>
.help {
  margin: 12px 0 0;
  line-height: 1.5;
}
code {
  background: var(--bg-2);
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 0.85em;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}
.tile {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tile b {
  font-size: 1.6rem;
}
.two {
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 18px;
}
.checks {
  list-style: none;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.checks li {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 1.05rem;
}
.checks li.done {
  color: var(--muted);
}
.box {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 2px solid var(--line-2);
  display: grid;
  place-items: center;
  color: var(--green);
}
.done .box {
  background: #173b25;
  border-color: var(--green);
}
.dex {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dexrow {
  display: grid;
  grid-template-columns: 80px 1fr 90px 120px;
  gap: 12px;
  align-items: center;
}
.bar {
  height: 10px;
  background: var(--bg-2);
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--line);
}
.bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--red), var(--gold));
}
.num {
  text-align: right;
  font-size: 0.9rem;
}
.strong {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 10px;
}
.mini {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px;
  background: var(--panel-2);
  border-radius: 12px;
  border: 2px solid var(--line);
}
.mini img {
  width: 72px;
  height: 72px;
  image-rendering: pixelated;
  object-fit: contain;
}
.rank {
  position: absolute;
  top: 6px;
  left: 8px;
  color: var(--gold);
  font-weight: 700;
}
.gems {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 8px 18px;
}
.gem {
  display: grid;
  grid-template-columns: 90px repeat(4, 1fr);
  align-items: center;
  text-align: center;
}
.gem .zero {
  color: #4a5272;
}
@media (max-width: 1000px) {
  .two {
    grid-template-columns: 1fr;
  }
}
</style>
