<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useGameData } from './composables/gameData.ts';
import { useSave } from './composables/save.ts';

const route = useRoute();
const { data, error } = useGameData();
const { save } = useSave();
const fmt = (n?: number) => (n ?? 0).toLocaleString('en-US');
const items = computed(() => save.value?.items ?? {});
const nav = [
  { to: '/', label: 'Dashboard', icon: '🏠' },
  { to: '/rankings', label: 'Rankings', icon: '🏆' },
];
</script>

<template>
  <div class="shell">
    <aside class="side">
      <div class="brand">
        <span class="ball" />
        <div>
          <b>Catchalytics</b>
          <small>for Poke'Catch</small>
        </div>
      </div>
      <nav>
        <RouterLink v-for="n in nav" :key="n.to" :to="n.to" class="nav" :class="{ on: route.path === n.to }">
          <span>{{ n.icon }}</span>{{ n.label }}
        </RouterLink>
      </nav>
      <footer class="muted">
        <p v-if="data">Game data v{{ data.version }}</p>
        <p>Unofficial fan tool. Read-only: it never changes your save.</p>
      </footer>
    </aside>

    <main>
      <header class="top panel">
        <div class="who">
          <b
            >{{ save?.trainer?.name ?? 'No save loaded' }}<span v-if="save?.trainer?.tag" class="muted">#{{ save.trainer.tag }}</span></b
          >
        </div>
        <div v-if="save" class="pills">
          <span class="pill">₽ {{ fmt(save.money) }}</span>
          <span class="pill" title="Rare Candies">🍬 {{ fmt(items['rare-candy']) }}</span>
          <span class="pill" title="Battle Points">BP {{ fmt(save.tower?.bp) }}</span>
          <span class="pill" title="Shards">💠 {{ fmt(items['event-shard']) }}</span>
        </div>
      </header>
      <p v-if="error" class="panel panel-body err">{{ error }}</p>
      <RouterView v-else-if="data" />
      <p v-else class="muted">Loading game data…</p>
    </main>
  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: 240px 1fr;
  gap: 20px;
  padding: 20px;
  max-width: 1600px;
  margin: 0 auto;
}
.side {
  position: sticky;
  top: 20px;
  align-self: start;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.brand {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 14px;
  background: var(--panel);
  border: 2px solid var(--line);
  border-radius: var(--radius);
}
.brand b {
  display: block;
  font-size: 1.3rem;
}
.brand small {
  color: var(--muted);
}
.ball {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: linear-gradient(180deg, var(--red) 0 46%, #111 46% 54%, #f4f4f4 54%);
  border: 3px solid #111;
  box-shadow: inset 0 0 0 4px transparent;
  position: relative;
}
.ball::after {
  content: '';
  position: absolute;
  inset: 9px;
  border-radius: 50%;
  background: #f4f4f4;
  border: 3px solid #111;
}
nav {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.nav {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--panel);
  border: 2px solid var(--line);
  font-size: 1.15rem;
  font-weight: 600;
}
.nav:hover {
  background: var(--panel-2);
}
.nav.on {
  background: linear-gradient(180deg, var(--red), var(--red-2));
  border-color: #ff7a84;
  box-shadow: 0 4px 0 #0008;
}
footer {
  font-size: 0.8rem;
  padding: 0 6px;
}
main {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}
.top {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 18px;
}
.who b {
  font-size: 1.25rem;
}
.pills {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.pill {
  background: var(--bg-2);
  border: 2px solid var(--line);
  border-radius: 10px;
  padding: 6px 12px;
  font-weight: 600;
}
.err {
  color: #ff8a93;
}
@media (max-width: 900px) {
  .shell {
    grid-template-columns: 1fr;
  }
  .side {
    position: static;
  }
}
</style>
