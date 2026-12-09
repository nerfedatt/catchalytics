<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { matchups, REGIONS, scoreIn, letter, type RegionKey } from '@pokecatch/core';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { scaleFor, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates } from '../composables/sim.ts';
import { badgeBg, gradeColor, type PixelOption } from '../ui.ts';
import PixelSelect from './PixelSelect.vue';
import TeamGrid from './TeamGrid.vue';

const { data } = useGameData();
const { save } = useSave();
const { free } = useCandidates(data, 50);
const opts = useUndergroundOptions();

const region = ref<RegionKey>('kanto');
const all = computed(() => (data.value ? matchups(data.value, opts.value).filter((m) => m.group === 'raid') : []));
const bossOptions = computed<PixelOption<string>[]>(() =>
  all.value
    .filter((m) => m.region === region.value)
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((m) => ({ value: m.key, label: m.label, img: spriteUrl(Number(m.key.split(':')[1]), true) })),
);
const key = ref('');
const mu = computed(() => all.value.find((m) => m.key === key.value) ?? all.value.find((m) => m.region === region.value));
const pickRegion = (r: RegionKey) => {
  region.value = r;
  key.value = bossOptions.value[0]?.value ?? '';
};
watch(
  bossOptions,
  (o) => {
    if (!o.some((x) => x.value === key.value)) key.value = o[0]?.value ?? '';
  },
  { immediate: true },
);

/** Your Pokémon against this boss, best first (one line per Pokémon, not per species). */
const ranked = computed(() => {
  const d = data.value,
    m = mu.value;
  if (!d || !m) return [];
  const scale = scaleFor(d, m);
  return free.value
    .map((x) => {
      const det = scoreIn(d, x.sp, m, x.wire.ctx);
      const f = det.perFoe[0];
      return { ...x, grade: scale(det.score), kill: f?.kill ?? 0, die: f?.die ?? 0, move: det.bestMove };
    })
    .sort((a, b) => b.grade - a.grade);
});
const top = computed(() =>
  ranked.value
    .slice(0, data.value?.rules.raid?.MINE ?? 2)
    .map((x) => ({ mon: x.mon, sp: x.sp, line: `${letter(x.grade)} ${Math.round(x.grade)}` })),
);
const moveName = (k: string | null) => (k ? (data.value?.moves[k]?.name ?? k) : '–');
const rounds = (n: number) => (n >= 1000 ? '∞' : n.toFixed(1));
</script>

<template>
  <div class="opts">
    <button
      v-for="r in REGIONS.filter((x) => data?.rules.raid?.pools[x.key]?.length)"
      :key="r.key"
      class="chip solid"
      :class="{ on: region === r.key, dim: region !== r.key }"
      :style="{ '--c': badgeBg(r.color) }"
      @click="pickRegion(r.key)"
    >
      {{ r.name }}
    </button>
    <PixelSelect v-model="key" :options="bossOptions" prefix="Boss:" placeholder="Pick the boss" />
  </div>
  <p class="muted note">
    You bring {{ data?.rules.raid?.MINE ?? 2 }} Pokémon; {{ data?.rules.raid?.ALLIES ?? 2 }} other trainers bring theirs. The boss is Lv{{
      data?.rules.raid?.LEVEL ?? 100
    }}
    with HP and damage scaled by its base-stat total. Raids are short, so this ranks your Pokémon by our matchup score against the boss (how
    fast they hurt it, how long they last). The game's own suggested raid team beat our model before: check it against this list.
  </p>
  <p v-if="!save" class="muted">Load your save to get a team.</p>
  <template v-else-if="mu">
    <h4>Suggested for {{ mu.label }}</h4>
    <TeamGrid :members="top" />
    <h4>Your best against it</h4>
    <div class="rtable">
      <div class="rrow head muted"><span>Pokémon</span><span>Grade</span><span>Move</span><span>KO in</span><span>Faints in</span></div>
      <div v-for="x in ranked.slice(0, 15)" :key="x.mon.uid" class="rrow">
        <span class="who"
          ><img :src="spriteUrl(x.mon.id, !!x.mon.shiny)" alt="" /><span
            ><span v-if="x.mon.shiny" class="gold">✦</span>{{ x.sp.name }}
            <small class="muted">Lv{{ x.mon.level }}{{ x.mon.rank ? ` R${x.mon.rank}` : '' }}</small></span
          ></span
        >
        <span :style="{ color: gradeColor(letter(x.grade)) }">{{ letter(x.grade) }} {{ Math.round(x.grade) }}</span>
        <span>{{ moveName(x.move) }}</span>
        <span>{{ rounds(x.kill) }}</span>
        <span>{{ rounds(x.die) }}</span>
      </div>
    </div>
  </template>
</template>

<style scoped>
.opts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin: 14px 0 6px;
}
.note {
  font-size: var(--fs-caption);
  line-height: 1.3;
}
h4 {
  margin: 16px 0 8px;
  font-weight: 400;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
  font-size: var(--fs-caption);
}
.rrow {
  display: grid;
  grid-template-columns: 2fr 70px 1.2fr 60px 70px;
  gap: 8px;
  align-items: center;
  padding: 2px 0;
  border-bottom: 1px solid var(--line);
}
.rrow > span:nth-child(n + 4) {
  text-align: right;
}
.rrow.head {
  font-size: var(--fs-caption);
}
.who {
  display: flex;
  align-items: center;
  gap: 6px;
}
.who img {
  width: 30px;
  height: 30px;
  object-fit: contain;
}
</style>
