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
  REGIONS,
} from '@pokecatch/core';
import SaveLoader from '../components/SaveLoader.vue';
import TypeChip from '../components/TypeChip.vue';
import { speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { gameDay, useSave } from '../composables/save.ts';
import { gradeColor, roman } from '../ui.ts';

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
  const sent = s.under?.day === today ? (s.under?.sent ?? 0) : 0;
  return [
    { label: 'Candy Factory', icon: '🍬', done: s.candy?.played === today },
    { label: 'Pokéblock boss', icon: '🥊', done: s.bloc?.played === today },
    { label: 'Shiny raid', icon: '✨', done: Object.keys(s.raids?.done ?? {}).some((k) => k.endsWith(today)) },
    { label: 'Underground', icon: '⛏️', done: sent >= 10, progress: `${sent}/10` },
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
const regionColor = (k: string) => REGIONS.find((r) => r.key === k)?.color ?? '#888';
const tierColor = (t: number) => data.value?.tiers[t]?.color ?? '#888';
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
            <span class="box" />
            <span class="ico">{{ c.icon }}</span>
            <span class="lbl">{{ c.label }}</span>
            <span class="state">{{ c.progress ?? (c.done ? 'Done' : 'To do') }}</span>
          </li>
        </ul>
      </section>

      <section class="panel">
        <div class="panel-head red">📕 Pokédex</div>
        <div class="panel-body dex">
          <div v-for="r in dex" :key="r.region" class="dexrow" :style="{ '--c': regionColor(r.region) }">
            <span class="region">{{ r.name }}</span>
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
        <div
          v-for="x in strongest"
          :key="x.mon.uid"
          class="mini"
          :style="{
            background: `radial-gradient(circle at 0 100%, color-mix(in srgb, ${tierColor(x.sp.tier)} 32%, transparent) 0, transparent 60%), var(--panel-2)`,
          }"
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
}
.state {
  font-size: var(--fs-caption);
  color: var(--muted);
}
.done .state {
  color: var(--green);
}
.dex {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dexrow {
  display: grid;
  grid-template-columns: 86px 1fr 90px 120px;
  gap: 12px;
  align-items: center;
}
.region {
  padding: 1px 8px;
  border-radius: var(--r-xs);
  background: var(--c);
  color: #fff;
  text-align: center;
  font-size: var(--fs-sm);
  text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.35);
  box-shadow: inset 0 -2px rgba(0, 0, 0, 0.25);
}
.num {
  text-align: right;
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
.gems {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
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
