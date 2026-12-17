<script setup lang="ts" generic="K extends string">
/** The game's big tab bar (Underground: Team · Ranking), red when picked. */
defineProps<{ tabs: { key: K; label: string; title?: string }[] }>();
const tab = defineModel<K>({ required: true });
</script>

<template>
  <div class="tabbar" role="tablist">
    <button
      v-for="t in tabs"
      :key="t.key"
      role="tab"
      :aria-selected="tab === t.key"
      :class="{ on: tab === t.key }"
      :title="t.title"
      @click="tab = t.key"
    >
      {{ t.label }}
    </button>
  </div>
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
