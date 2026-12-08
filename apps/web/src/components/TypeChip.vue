<script setup lang="ts">
import { useGameData } from '../composables/gameData.ts';

const props = defineProps<{ type: string }>();
const { data } = useGameData();
</script>

<template>
  <span class="chip" :style="{ background: data?.types[props.type]?.color ?? '#666' }">
    {{ data?.types[props.type]?.name ?? props.type }}
  </span>
</template>
