<script setup lang="ts">
import { ref } from 'vue';
import BlocTeam from '../components/BlocTeam.vue';
import PageTabs from '../components/PageTabs.vue';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import RankingsPage from './RankingsPage.vue';

const tab = ref<'ranking' | 'team'>('ranking');
useQueryState({ tab: qEnum(tab, 'ranking', ['ranking', 'team'] as const) });
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Pokéblock boss"
    icon="🥊"
    color="blue"
    :tabs="[
      { key: 'ranking', label: 'Ranking' },
      { key: 'team', label: 'Team' },
    ]"
  >
    <BlocTeam v-if="tab === 'team'" />
  </PageTabs>
  <RankingsPage v-if="tab === 'ranking'" scope="bloc" title="Ranking" icon="📊" />
</template>
