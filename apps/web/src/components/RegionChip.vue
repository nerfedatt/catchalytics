<script setup lang="ts">
import { computed } from 'vue';
import { REGIONS } from '@pokecatch/core';

// A region as the site's coloured chip (the Pokédex panel's), tight for use in a line of text.
const props = defineProps<{ region: string | undefined; wide?: boolean }>();
const R = computed(() => REGIONS.find((r) => r.key === props.region));
</script>

<template>
  <span v-if="region" class="region-chip" :class="{ tight: !wide }" :style="{ '--c': R?.color ?? 'var(--line)' }">{{
    R?.name ?? region
  }}</span>
</template>
