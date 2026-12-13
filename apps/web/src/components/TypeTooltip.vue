<script setup lang="ts">
import { computed } from 'vue';
import { useGameData } from '../composables/gameData.ts';
import { typeTip } from '../composables/typeTip.ts';
import { badgeBg } from '../ui.ts';

const { data } = useGameData();

/** Same layout as the game's type tooltip: what it hits, what hits it. */
const rows = computed(() => {
  const d = data.value,
    t = typeTip.value?.type;
  if (!d || !t) return [];
  const types = Object.keys(d.types);
  const atk = (m: number) => types.filter((x) => (d.typeChart[t]?.[x] ?? 1) === m);
  const def = (m: number) => types.filter((x) => (d.typeChart[x]?.[t] ?? 1) === m);
  return [
    { head: 'Attacking' },
    { label: 'Super effective ×2', good: true, list: atk(2) },
    { label: 'Not very effective ×½', good: false, list: atk(0.5) },
    { label: 'No effect ×0', good: false, list: atk(0) },
    { head: 'Defending' },
    { label: 'Weak ×2', good: false, list: def(2) },
    { label: 'Resists ×½', good: true, list: def(0.5) },
    { label: 'Immune ×0', good: true, list: def(0) },
  ].filter((r) => r.head || r.list?.length);
});

const style = computed(() => {
  const t = typeTip.value;
  if (!t) return {};
  const half = Math.min(200, window.innerWidth / 2);
  const x = Math.min(Math.max(t.x, half), window.innerWidth - half);
  const below = t.y + 260 < window.innerHeight;
  return below ? { left: `${x}px`, top: `${t.y + 8}px` } : { left: `${x}px`, bottom: `${window.innerHeight - t.y + 34}px` };
});
const color = (t: string) => badgeBg(data.value?.types[t]?.color);
const name = (t: string) => data.value?.types[t]?.name ?? t;
</script>

<template>
  <div v-if="typeTip && data" class="tip" :style="style">
    <span class="type" :style="{ background: color(typeTip.type) }">{{ name(typeTip.type) }}</span>
    <template v-for="(r, i) in rows" :key="i">
      <h4 v-if="r.head">{{ r.head }}</h4>
      <div v-else class="row">
        <span class="lbl" :class="r.good ? 'good' : 'bad'">{{ r.label }}</span>
        <span class="list">
          <span v-for="x in r.list" :key="x" class="type" :style="{ background: color(x) }">{{ name(x) }}</span>
        </span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tip {
  position: fixed;
  z-index: 100;
  transform: translateX(-50%);
  width: max-content;
  max-width: 380px;
  padding: 10px 12px;
  background: var(--panel);
  border: 2px solid var(--line);
  border-radius: var(--r-md);
  box-shadow: 0 6px 0 rgba(0, 0, 0, 0.5);
  pointer-events: none;
}
h4 {
  margin: 8px 0 4px;
  font-family: var(--font-title);
  font-weight: 400;
  font-size: var(--fs-caption);
  letter-spacing: 1px;
  text-transform: uppercase;
  color: var(--text-2);
}
.row {
  display: grid;
  grid-template-columns: 150px 1fr;
  gap: 8px;
  align-items: start;
  margin: 3px 0;
}
.lbl {
  font-size: var(--fs-caption);
}
.good {
  color: var(--green);
}
.bad {
  color: #ff7a7a;
}
.list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
@media (max-width: 640px) {
  .tip {
    max-width: calc(100vw - 16px);
  }
  .row {
    grid-template-columns: 110px 1fr;
  }
}
</style>
