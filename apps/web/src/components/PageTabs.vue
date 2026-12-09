<script setup lang="ts" generic="K extends string">
/** Page header with the game's big tab bar (Underground: Expeditions · Geodes · Shop). */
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
      <div class="tabbar" role="tablist">
        <button
          v-for="t in tabs"
          :key="t.key"
          role="tab"
          :aria-selected="tab === t.key"
          :class="{ on: tab === t.key }"
          @click="tab = t.key"
        >
          {{ t.label }}
        </button>
      </div>
      <slot />
    </div>
  </section>
</template>

<style scoped>
.tabbar {
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: var(--r-md);
  background: var(--sunken);
  border: 2px solid var(--line);
}
.tabbar button {
  flex: 1;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--r-sm);
  background: none;
  color: var(--text-2);
  font: inherit;
  text-transform: uppercase;
  letter-spacing: 1px;
  cursor: pointer;
}
.tabbar button:hover {
  color: var(--text);
}
.tabbar button.on {
  background: var(--red);
  color: #fff;
  box-shadow: var(--px-press);
}
</style>
