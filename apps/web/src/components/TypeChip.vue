<script setup lang="ts">
import { useGameData } from '../composables/gameData.ts';
import { hideTypeTip, showTypeTip } from '../composables/typeTip.ts';
import { badgeBg } from '../ui.ts';

const props = defineProps<{ type: string }>();
const { data } = useGameData();
</script>

<template>
  <span
    class="type"
    :style="{ background: badgeBg(data?.types[props.type]?.color) }"
    @mouseenter="showTypeTip(props.type, $event.currentTarget as HTMLElement)"
    @mouseleave="hideTypeTip"
  >
    {{ data?.types[props.type]?.name ?? props.type }}
  </span>
</template>
