<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  dexProgress,
  gradeScale,
  matchups,
  scoreIn,
  shinyBonusByRegion,
  statContextOf,
  allMons,
  speciesOf,
  letter,
  REGIONS,
  dailyChecklist,
  weeklyChecklist,
  type SaveMon,
  type Species,
} from '@pokecatch/core';
import PokemonDetail from '../components/PokemonDetail.vue';
import NotificationBell from '../components/NotificationBell.vue';
import SaveLoader from '../components/SaveLoader.vue';
import TypeRadar from '../components/TypeRadar.vue';
import { speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { useSave } from '../composables/save.ts';
import { useToday } from '../composables/today.ts';
import { gradeColor, roman } from '../ui.ts';

const { data } = useGameData();
const { save } = useSave();
const fmt = (n?: number) => (n ?? 0).toLocaleString('en-US');
const today = useToday();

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
  return dailyChecklist(s, today.value, data.value ?? undefined).map((x) => ({ ...x, to: x.path }));
});

const weekly = computed(() => (save.value && data.value ? weeklyChecklist(data.value, save.value) : []));
const items = computed(() => save.value?.items ?? {});

const opened = ref<{ species: Species; mon: SaveMon | null; shiny: boolean } | null>(null);
const byIdAll = computed(() => (data.value ? speciesById(data.value) : new Map<number, Species>()));
/** A family member from the card, in the card's normal/shiny mode: your copy of that variant if you have one. */
const openSpecies = (id: number, shiny = false) => {
  const sp = byIdAll.value.get(id);
  const mon = save.value ? allMons(save.value).find((x) => x.mon.id === id && !!x.mon.shiny === shiny)?.mon : undefined;
  if (sp) opened.value = { species: sp, mon: mon ?? null, shiny };
};

const strongest = computed(() => {
  const d = data.value,
    s = save.value,
    b = bonus.value;
  if (!d || !s || !b) return [];
  const mu = matchups(d)[0];
  const scale = gradeScale(d, mu);
  const byId = speciesById(d);
  return allMons(s)
    .map(({ mon }) => ({ mon, sp: speciesOf(byId, mon.id) }))
    .filter((x): x is { mon: typeof x.mon; sp: NonNullable<typeof x.sp> } => !!x.sp)
    .map((x) => ({ ...x, grade: scale(scoreIn(d, x.sp, mu, statContextOf(x.mon, b)).score) }))
    .sort((a, b2) => b2.grade - a.grade)
    .slice(0, 12);
});

const regionColor = (k: string) => REGIONS.find((r) => r.key === k)?.color ?? '#888';
const tierColor = (t: number) => data.value?.tiers[t]?.color ?? '#888';
</script>

<template>
  <section class="panel">
    <div class="panel-head red">
      🏠 Dashboard <span class="aside">Game day {{ today }}</span>
      <NotificationBell class="head-bell" />
    </div>
    <div class="panel-body">
      <div class="top">
        <div class="who">
          <b class="title"
            >{{ save?.trainer?.name ?? 'No save loaded' }}<span v-if="save?.trainer?.tag" class="muted">#{{ save.trainer.tag }}</span></b
          >
          <div v-if="save" class="pills">
            <span class="pill money">{{ fmt(save.money) }} ₽</span>
            <span class="pill" title="Rare Candies">🍬 {{ fmt(items['rare-candy']) }}</span>
            <span class="pill" title="Battle Points">BP {{ fmt(save.tower?.bp) }}</span>
            <span class="pill" title="Shards">💠 {{ fmt(items['event-shard']) }}</span>
          </div>
        </div>
        <SaveLoader class="loader-right" />
      </div>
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

    <div class="three">
      <section class="panel">
        <div class="panel-head orange">✅ Daily</div>
        <ul class="panel-body checks">
          <li v-for="c in checklist" :key="c.label" :class="{ done: c.done }">
            <RouterLink :to="c.to" class="citem" :title="`Open ${c.label}: ranking and team`">
              <span class="box" />
              <span class="ico">{{ c.icon }}</span>
              <span class="lbl">{{ c.label }}</span>
              <span class="state">{{ c.progress ?? (c.done ? 'Done' : 'To do') }} ›</span>
            </RouterLink>
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="panel-head blue">📅 Weekly</div>
        <ul class="panel-body checks">
          <li v-for="c in weekly" :key="c.key" :class="{ done: c.done, locked: c.locked }">
            <component
              :is="c.path ? 'RouterLink' : 'div'"
              :to="c.path"
              class="citem"
              :title="c.forever ? 'Every form caught: done for good' : c.label"
            >
              <span class="box" :class="{ forever: c.forever }" />
              <span class="ico">{{ c.icon }}</span>
              <span class="lbl">{{ c.label }}</span>
              <span class="state">{{ c.progress }}{{ c.path ? ' ›' : '' }}</span>
            </component>
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="panel-head red">📕 Pokédex</div>
        <div class="panel-body dex">
          <div v-for="r in dex" :key="r.region" class="dexrow" :style="{ '--c': regionColor(r.region) }">
            <span class="region-chip">{{ r.name }}</span>
            <div class="bar"><span :style="{ width: `${(100 * r.caught) / r.total}%` }" /></div>
            <span class="num">{{ r.caught }} / {{ r.total }}</span>
            <span class="num gold" :title="`Shiny stat bonus +${Math.round((bonus?.[r.region] ?? 0) * 100)}%`"
              >✦ {{ r.shiny }} · +{{ Math.round((bonus?.[r.region] ?? 0) * 100) }}%</span
            >
          </div>
        </div>
      </section>
    </div>

    <TypeRadar v-if="bonus" :bonus="bonus" @open="(species, mon) => (opened = { species, mon, shiny: !!mon.shiny })" />

    <section class="panel">
      <div class="panel-head blue">💪 Your strongest (overall) <RouterLink to="/ranking" class="aside">Full ranking ›</RouterLink></div>
      <div class="panel-body strong">
        <div
          v-for="x in strongest"
          :key="x.mon.uid"
          class="mini"
          role="button"
          tabindex="0"
          :title="`Open ${x.sp.name}`"
          :style="{
            background: `radial-gradient(circle at 0 100%, color-mix(in srgb, ${tierColor(x.sp.tier)} 32%, transparent) 0, transparent 60%), var(--panel-2)`,
          }"
          @click="opened = { species: x.sp, mon: x.mon, shiny: !!x.mon.shiny }"
          @keydown.enter="opened = { species: x.sp, mon: x.mon, shiny: !!x.mon.shiny }"
        >
          <span v-if="x.mon.rank" class="rank">{{ roman(x.mon.rank) }}</span>
          <img :src="spriteUrl(x.mon.id, !!x.mon.shiny)" :alt="x.sp.name" loading="lazy" />
          <b><span v-if="x.mon.shiny" class="gold">✦</span> {{ x.sp.name }}</b>
          <small class="muted"
            >Lv. {{ x.mon.level }} ·
            <span :style="{ color: gradeColor(letter(x.grade)) }">{{ letter(x.grade) }} {{ Math.round(x.grade) }}</span></small
          >
        </div>
      </div>
    </section>
  </template>
  <PokemonDetail
    v-if="opened && data"
    :species="opened.species"
    :shiny="opened.shiny"
    :mine="opened.mon"
    :bonus="bonus"
    matchup-key="overall"
    @open="openSpecies"
    @close="opened = null"
  />
</template>

<style scoped>
.help {
  margin: 12px 0 0;
  line-height: 1.3;
  font-size: var(--fs-sm);
}
code {
  background: var(--sunken);
  padding: 0 6px;
  border-radius: var(--r-xs);
  font-family: var(--font);
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}
.tile {
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tile small {
  font-size: var(--fs-caption);
  text-transform: uppercase;
  letter-spacing: 1px;
}
.tile b {
  font-family: var(--font-title);
  font-weight: 400;
  font-size: 34px;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 18px;
}
.who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.who .title {
  font-size: var(--fs-title-sm);
  font-weight: 400;
}
.pills {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.pill {
  background: var(--sunken);
  border: 2px solid var(--line);
  border-radius: var(--r-sm);
  padding: 4px 12px;
}
.pill.money {
  color: var(--yellow);
}
.head-bell {
  margin-left: 0;
}
.loader-right {
  margin-left: auto;
}
.loader-right :deep(.row) {
  justify-content: flex-end;
}
.three {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1.35fr);
  gap: 18px;
}
.checks li.locked {
  opacity: 0.6;
}
.box.forever {
  background-color: var(--yellow);
  border-color: #b8860b;
}
.mini {
  cursor: pointer;
}
.mini:hover,
.mini:focus-visible {
  border-color: var(--line-hover);
}
.checks {
  list-style: none;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.checks li {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 6px 10px;
  border: 2px solid var(--line);
  border-radius: var(--r-sm);
  background: var(--panel-2);
  box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.18);
}
.citem {
  display: flex;
  flex: 1;
  gap: 10px;
  align-items: center;
  color: inherit;
  text-decoration: none;
}
.checks li:hover {
  border-color: var(--line-hover);
}
.checks li.done {
  border-color: color-mix(in srgb, var(--green) 55%, var(--line));
  background: color-mix(in srgb, var(--green) 10%, var(--panel-2));
}
.box {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  border: 2px solid var(--line-hover);
  background: var(--sunken);
}
.done .box {
  background: var(--green) var(--tick) no-repeat center / 12px 10px;
  border-color: var(--green-dark);
  box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.2);
}
.checks .ico {
  width: 22px;
  text-align: center;
  font-size: 16px;
}
.checks .lbl {
  flex: 1;
  white-space: nowrap;
}
.state {
  white-space: nowrap;
  font-size: var(--fs-caption);
  color: var(--muted);
}
.done .state {
  color: var(--green);
}
/* The rows share the panel's columns, so the bars and figures line up whatever the text's width. */
.dex {
  display: grid;
  grid-template-columns: 76px minmax(60px, 1fr) auto auto;
  gap: 10px;
}
.dexrow {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
}
.num {
  text-align: right;
  white-space: nowrap;
  font-size: var(--fs-sm);
}
.strong {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 10px;
}
.mini {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px;
  border-radius: var(--r-md);
  border: 2px solid var(--line);
  box-shadow: 0 3px 0 rgba(0, 0, 0, 0.4);
}
.mini b {
  font-weight: 400;
  text-align: center;
}
.mini img {
  width: 72px;
  height: 72px;
  object-fit: contain;
}
.rank {
  position: absolute;
  top: 6px;
  left: 8px;
  font-family: var(--font-title);
  color: var(--yellow);
  text-shadow: 2px 2px 0 rgba(0, 0, 0, 0.6);
}
@media (max-width: 1300px) {
  .three {
    grid-template-columns: 1fr 1fr;
  }
  .three > :last-child {
    grid-column: 1 / -1;
  }
}
@media (max-width: 800px) {
  .three {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
