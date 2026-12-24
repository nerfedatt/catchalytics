<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { speciesOf, type SaveMon, type Species } from '@pokecatch/core';
import PageTabs from '../components/PageTabs.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import PoolOptions from '../components/PoolOptions.vue';
import UndergroundBay from '../components/UndergroundBay.vue';
import { speciesById, useGameData } from '../composables/gameData.ts';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import { useShinyBonus, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { usePoolOptions } from '../composables/sim.ts';
import { useUndergroundPlan } from '../composables/underPlan.ts';
import RankingsPage from './RankingsPage.vue';

const { data } = useGameData();
const { save } = useSave();
const tab = ref<'ranking' | 'team'>('team');
useQueryState({ tab: qEnum(tab, 'team', ['ranking', 'team'] as const) });
const opts = useUndergroundOptions();
const bonus = useShinyBonus(data);
const { bays, available, left, best, mega } = useUndergroundPlan(data, save);

// Each bay's team: our suggestion until you change it here (only in this page, never in the game).
const teams = ref<string[][]>([]);
watch(
  bays,
  (b) => {
    teams.value = b.map((bay, i) => (teams.value[i]?.length && !bay.running ? teams.value[i] : [...bay.recommended]));
  },
  { immediate: true },
);
const elsewhere = (i: number) => new Set(teams.value.flatMap((t, j) => (j === i ? [] : t)));
const resetAll = () => (teams.value = bays.value.map((b) => [...b.recommended]));
const pool = usePoolOptions();
// A new pool means new suggestions: show them.
watch(() => [pool.value.busy, pool.value.levelUp, pool.value.rankUp], resetAll);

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
            }}{{ pool.rankUp ? ', any level, as rank V' : pool.levelUp ? ', any level' : ', Lv50+' }}, not sent today)</span
          >
          <span class="grow" />
          <PoolOptions />
          <button class="btn" @click="resetAll">⚡ Optimize all</button>
        </div>
        <p class="muted note">
          Today's bays from your save. Suggestions split your Pokémon across all open bays at once for the best total (no Pokémon twice), so
          no bay gets only the leftovers. With fewer expeditions left than free bays, it fills the bays whose themes suit your Pokémon best;
          the guard check runs by itself (floors 100 and 150, rank I and II guards ×2). Click a Pokémon for its stats and grades; change it
          from the list to try another.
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
            :best-floor="best"
            :mega="mega"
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
