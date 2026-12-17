<script setup lang="ts" generic="K extends string">
/** Page header with the game's big tab bar (Underground: Expeditions · Geodes · Shop). */
import TabBar from './TabBar.vue';

defineProps<{
  title: string;
  icon: string;
  color?: 'red' | 'blue' | 'orange' | 'green';
  tabs: { key: K; label: string }[];
  aside?: string;
}>();
const tab = defineModel<K>({ required: true });
</script>

<template>
  <section class="panel">
    <div class="panel-head" :class="color ?? 'orange'">
      {{ icon }} {{ title }}<span v-if="aside" class="aside">{{ aside }}</span>
    </div>
    <div class="panel-body">
      <TabBar v-model="tab" :tabs="tabs" />
      <slot />
    </div>
  </section>
</template>
