<script setup lang="ts">
import { computed } from 'vue';
import { FLAVORS } from '../ui.ts';

/** A taste flavour in the game's colour; hover shows the stat it stands for. */
const props = defineProps<{ stat: string }>();
const f = computed(() => FLAVORS[props.stat]);
</script>

<template>
  <b class="flavor" :style="{ color: f?.color }" :title="f ? `${f.name}: ${f.stat}` : undefined">{{ f?.name ?? props.stat }}</b>
</template>

<style scoped>
.flavor {
  font-weight: 400;
  cursor: help;
}
</style>
