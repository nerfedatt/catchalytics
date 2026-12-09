<script setup lang="ts">
import { computed, ref } from 'vue';
import PageTabs from '../components/PageTabs.vue';
import UndergroundTeamCheck from '../components/UndergroundTeamCheck.vue';
import { useGameData } from '../composables/gameData.ts';
import { qEnum, qStr, useQueryState } from '../composables/queryState.ts';
import { useRankings, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { badgeBg } from '../ui.ts';
import RankingsPage from './RankingsPage.vue';

const { data } = useGameData();
const { save } = useSave();
const tab = ref<'ranking' | 'team'>('ranking');
const theme = ref('flooded');
const opts = useUndergroundOptions();
const key = computed(() => `under:${theme.value}`);
const { rows } = useRankings(data, key, ref(false));
const grades = computed(() => new Map(rows.value.map((r) => [r.species.id, r.grade])));
useQueryState({ tab: qEnum(tab, 'ranking', ['ranking', 'team'] as const), bay: qStr(theme, 'flooded') });
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Underground"
    icon="⛏️"
    color="orange"
    :tabs="[
      { key: 'ranking', label: 'Ranking' },
      { key: 'team', label: 'Team check' },
    ]"
  >
    <div v-if="tab === 'team'" class="themes">
      <button
        v-for="t in data?.rules.themes"
        :key="t.key"
        class="chip solid"
        :class="{ on: theme === t.key, dim: theme !== t.key }"
        :style="{ '--c': badgeBg(data?.types[t.types[0]]?.color) }"
        @click="theme = t.key"
      >
        {{ t.name }}
      </button>
    </div>
  </PageTabs>
  <RankingsPage v-if="tab === 'ranking'" scope="underground" title="Ranking" icon="📊" />
  <template v-else>
    <p v-if="!save" class="muted">Load your save to check a team.</p>
    <UndergroundTeamCheck v-else :theme="theme" :dex-max="opts.dexMax" :grades="grades" />
  </template>
</template>

<style scoped>
.themes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}
</style>
