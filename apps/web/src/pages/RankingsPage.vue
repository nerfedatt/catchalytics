<script setup lang="ts">
import { computed, ref } from 'vue';
import { REGIONS } from '@pokecatch/core';
import TypeChip from '../components/TypeChip.vue';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { useRankings } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';

const { data } = useGameData();
const { save } = useSave();
const matchupKey = ref('overall');
const shiny = ref(false);
const { matchups, matchup, rows } = useRankings(data, matchupKey, shiny);

const search = ref('');
const type = ref('');
const region = ref('');
const tier = ref('');
const show = ref<'all' | 'owned' | 'missing'>('all');
const legends = ref(true);
const sortBy = ref<'species' | 'mine'>('species');

const groups = computed(() => [
  { label: 'General', items: matchups.value.filter((m) => m.group === 'general') },
  { label: 'Underground', items: matchups.value.filter((m) => m.group === 'underground') },
  { label: 'Pokéblock boss', items: matchups.value.filter((m) => m.group === 'bloc') },
]);

const list = computed(() => {
  const q = search.value.trim().toLowerCase();
  const out = rows.value.filter((r) => {
    const s = r.species;
    if (q && !s.name.toLowerCase().includes(q) && !s.nameFr.toLowerCase().includes(q) && String(s.id) !== q) return false;
    if (type.value && !s.types.includes(type.value)) return false;
    if (region.value && s.region !== region.value) return false;
    if (tier.value !== '' && s.tier !== Number(tier.value)) return false;
    if (!legends.value && (s.legendary || s.mythical)) return false;
    if (show.value === 'owned' && !r.mine) return false;
    if (show.value === 'missing' && r.mine) return false;
    return true;
  });
  const key = (r: (typeof out)[number]) => (sortBy.value === 'mine' ? (r.myGrade ?? -1) : r.grade);
  return out.sort((a, b) => key(b) - key(a));
});

const ownedCount = computed(() => rows.value.filter((r) => r.mine).length);
const roman = (n?: number) => ['', 'I', 'II', 'III', 'IV', 'V'][n ?? 0] ?? '';
const gradeColor = (l: string) => ({ S: '#f5c518', A: '#4fd36f', B: '#3fa7f5', C: '#a2a9c4', D: '#6b7391' })[l] ?? '#888';
const tierOf = (t: number) => data.value?.tiers[t];
</script>

<template>
  <section class="panel">
    <div class="panel-head blue">
      🏆 Rankings
      <span class="aside">
        {{ matchup?.label }} · {{ list.length }} shown
        <template v-if="save"> · you own {{ ownedCount }} {{ shiny ? 'shiny' : 'normal' }}</template>
      </span>
    </div>

    <div class="panel-body controls">
      <select v-model="matchupKey" class="input mode">
        <optgroup v-for="g in groups" :key="g.label" :label="g.label">
          <option v-for="m in g.items" :key="m.key" :value="m.key">{{ m.label }}</option>
        </optgroup>
      </select>
      <div class="seg">
        <button class="btn" :class="{ on: !shiny }" @click="shiny = false">Normal</button>
        <button class="btn" :class="{ on: shiny }" @click="shiny = true">✨ Shiny</button>
      </div>
      <input v-model="search" class="input grow" placeholder="Search a Pokémon…" />
      <select v-model="type" class="input">
        <option value="">All types</option>
        <option v-for="(t, k) in data?.types" :key="k" :value="k">{{ t.name }}</option>
      </select>
      <select v-model="region" class="input">
        <option value="">All regions</option>
        <option v-for="r in REGIONS" :key="r.key" :value="r.key">{{ r.name }}</option>
      </select>
      <select v-model="tier" class="input">
        <option value="">All rarities</option>
        <option v-for="(t, i) in data?.tiers.slice(0, 4)" :key="t.key" :value="i">{{ t.label }}</option>
      </select>
      <div class="seg">
        <button class="btn" :class="{ on: show === 'all' }" @click="show = 'all'">All</button>
        <button class="btn" :class="{ on: show === 'owned' }" :disabled="!save" @click="show = 'owned'">Owned</button>
        <button class="btn" :class="{ on: show === 'missing' }" :disabled="!save" @click="show = 'missing'">Missing</button>
      </div>
      <button class="btn" :class="{ on: legends }" @click="legends = !legends">Legends</button>
      <select v-model="sortBy" class="input" :disabled="!save">
        <option value="species">Sort: species grade</option>
        <option value="mine">Sort: your copy</option>
      </select>
    </div>
    <p v-if="matchup?.themeTypes" class="note muted">
      Opponents: <TypeChip v-for="t in matchup.themeTypes" :key="t" :type="t" /> · Pokémon of these types get +30% stats here.
    </p>
  </section>

  <section class="cards">
    <article
      v-for="(r, i) in list"
      :key="r.species.id"
      class="card"
      :class="{ missing: save && !r.mine }"
      :title="r.bestMove ? `Best move: ${data?.moves[r.bestMove]?.name}` : ''"
    >
      <span class="pos">#{{ i + 1 }}</span>
      <span class="grade" :style="{ background: gradeColor(r.letter) }"
        >{{ r.letter }} <small>{{ Math.round(r.grade) }}</small></span
      >
      <span v-if="r.mine?.rank" class="rank">{{ roman(r.mine.rank) }}</span>
      <img :src="spriteUrl(r.species.id, shiny)" :alt="r.species.name" loading="lazy" />
      <b class="name">
        <span v-if="shiny" class="gold">✦</span>
        {{ r.species.name }}
      </b>
      <div class="types">
        <TypeChip v-for="t in r.species.types" :key="t" :type="t" />
        <span
          v-if="tierOf(r.species.tier)"
          class="dot"
          :style="{ background: tierOf(r.species.tier)!.color }"
          :title="tierOf(r.species.tier)!.label"
        />
      </div>
      <div class="foot">
        <template v-if="r.mine"
          >Lv. {{ r.mine.level }} · <b>yours {{ Math.round(r.myGrade ?? 0) }}</b></template
        >
        <template v-else-if="save">Not owned</template>
        <template v-else>No. {{ r.species.id }}</template>
      </div>
    </article>
  </section>
</template>

<style scoped>
.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.mode {
  min-width: 200px;
  font-weight: 600;
}
.grow {
  flex: 1;
  min-width: 180px;
}
.seg {
  display: flex;
  gap: 4px;
}
.seg .btn {
  padding: 8px 10px;
}
.btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.note {
  padding: 0 20px 16px;
  margin: 0;
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 12px;
}
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 26px 10px 10px;
  background: radial-gradient(circle at 50% 38%, #2d3a6a 0, var(--panel) 62%);
  border: 2px solid var(--line);
  border-radius: 12px;
  box-shadow: inset 0 -4px 0 #0004;
  transition:
    transform 0.1s,
    border-color 0.15s;
}
.card:hover {
  transform: translateY(-2px);
  border-color: var(--line-2);
}
.card img {
  width: 84px;
  height: 84px;
  object-fit: contain;
  image-rendering: pixelated;
}
.card.missing img {
  filter: grayscale(1) brightness(0.55);
}
.card.missing {
  opacity: 0.55;
}
.pos {
  position: absolute;
  top: 6px;
  left: 8px;
  font-size: 0.8rem;
  color: var(--muted);
}
.rank {
  position: absolute;
  top: 22px;
  left: 8px;
  color: var(--gold);
  font-weight: 700;
  text-shadow: 0 2px 0 #000;
}
.grade {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 1px 7px;
  border-radius: 7px;
  color: #111;
  font-weight: 700;
  font-size: 0.9rem;
}
.grade small {
  font-size: 0.72rem;
  opacity: 0.75;
}
.name {
  font-size: 1rem;
  text-align: center;
}
.types {
  display: flex;
  gap: 4px;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid #0008;
}
.foot {
  font-size: 0.8rem;
  color: var(--muted);
}
.foot b {
  color: var(--green);
}
</style>
