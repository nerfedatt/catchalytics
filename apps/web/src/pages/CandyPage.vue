<script setup lang="ts">
import { ref } from 'vue';
import CandyTeam from '../components/CandyTeam.vue';
import PageTabs from '../components/PageTabs.vue';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import RankingsPage from './RankingsPage.vue';

const tab = ref<'ranking' | 'team'>('ranking');
useQueryState({ tab: qEnum(tab, 'ranking', ['ranking', 'team'] as const) });
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Candy Factory"
    icon="🍬"
    color="red"
    :tabs="[
      { key: 'ranking', label: 'Ranking' },
      { key: 'team', label: 'Team' },
    ]"
  >
    <CandyTeam v-if="tab === 'team'" />
  </PageTabs>
  <RankingsPage v-if="tab === 'ranking'" scope="candy" title="Ranking" icon="📊" />
</template>
