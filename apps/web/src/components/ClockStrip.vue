<script setup lang="ts">
import { computed } from 'vue';
import { moonIndex, MOON_DAYS, nightsUntilMoon, seasonAt } from '@pokecatch/core';
import { useGameData } from '../composables/gameData.ts';

// What spawns depend on, right now: day or night (20:00–08:00 on this device), season and moon. Extra chips go in the slot.
const props = defineProps<{ now: number }>();
const { data } = useGameData();
const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const night = computed(() => {
  const h = new Date(props.now).getHours();
  return h >= 20 || h < 8;
});
const season = computed(() => data.value?.hunt?.seasons.find((s) => s.key === seasonAt(props.now)));
const moon = computed(() => {
  const i = moonIndex(props.now);
  if (MOON_DAYS.full.includes(i)) return '🌕 Full moon tonight';
  if (MOON_DAYS.new.includes(i)) return '🌑 New moon tonight';
  const f = nightsUntilMoon('full', props.now);
  const n = nightsUntilMoon('new', props.now);
  return f < n ? `🌕 Full moon in ${f} night${f > 1 ? 's' : ''}` : `🌑 New moon in ${n} night${n > 1 ? 's' : ''}`;
});
</script>

<template>
  <div class="strip">
    <span class="chip">{{ night ? '🌙 Night' : '☀️ Day' }} · {{ timeOf(now) }}</span>
    <span v-if="season" class="chip">{{ season.icon }} {{ season.name }}</span>
    <span class="chip">{{ moon }}</span>
    <slot />
    <span class="muted small">Weather is the game's own hourly roll, worked out for the next 24 h (what its forecast pill shows).</span>
  </div>
</template>

<style scoped>
.strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.small {
  font-size: var(--fs-sm);
}
</style>
