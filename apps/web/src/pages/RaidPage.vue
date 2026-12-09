<script setup lang="ts">
import { ref } from 'vue';
import RaidTeam from '../components/RaidTeam.vue';
import PageTabs from '../components/PageTabs.vue';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import RankingsPage from './RankingsPage.vue';

const tab = ref<'ranking' | 'team'>('ranking');
useQueryState({ tab: qEnum(tab, 'ranking', ['ranking', 'team'] as const) });
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Shiny raid"
    icon="✨"
    color="green"
    :tabs="[
      { key: 'ranking', label: 'Ranking' },
      { key: 'team', label: 'Team' },
    ]"
  >
    <RaidTeam v-if="tab === 'team'" />
  </PageTabs>
  <RankingsPage v-if="tab === 'ranking'" scope="raid" title="Ranking" icon="📊" />
</template>
