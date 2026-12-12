<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import pokeball from './assets/pokeball.svg';
import NotificationBell from './components/NotificationBell.vue';
import TypeTooltip from './components/TypeTooltip.vue';
import { startMegaWatch } from './composables/alerts.ts';
import { usePace } from './composables/pace.ts';
import { useGameData } from './composables/gameData.ts';
import { syncFromExtension, useSave } from './composables/save.ts';

const route = useRoute();
const { data, error } = useGameData();
const { save } = useSave();
onMounted(() => void syncFromExtension());
// Mega raid and stone alerts, on every page.
startMegaWatch();
// Keep a snapshot of each save loaded, on any page, to measure your adventure pace.
usePace();
const fmt = (n?: number) => (n ?? 0).toLocaleString('en-US');
const items = computed(() => save.value?.items ?? {});
const nav = [
  { to: '/', label: 'Dashboard', icon: '🏠' },
  { to: '/ranking', label: 'Overall Ranking', icon: '🏆' },
  { to: '/underground', label: 'Underground', icon: '⛏️' },
  { to: '/pokeblock', label: 'Pokéblock Boss', icon: '🥊' },
  { to: '/candy', label: 'Candy Factory', icon: '🍬' },
  { to: '/raid', label: 'Shiny Raid', icon: '✨' },
  { to: '/legends', label: 'Legendary Bosses', icon: '🐉' },
  { to: '/pokedex', label: 'Pokédex', icon: '📕' },
  { to: '/afk', label: 'AFK Farming', icon: '🧭' },
  { to: '/mega', label: 'Mega Evolution', icon: '💠' },
  { to: '/power-ups', label: 'Power-Ups', icon: '💪' },
  { to: '/scorer', label: 'Scorer (Ref)', icon: '📜' },
];
</script>

<template>
  <div class="shell">
    <aside class="side">
      <div class="brand panel">
        <img :src="pokeball" alt="" class="logo" />
        <div>
          <b class="title">Catchalytics</b>
          <small>for Poke'Catch</small>
        </div>
      </div>
      <nav>
        <RouterLink v-for="n in nav" :key="n.to" :to="n.to" class="nav" :class="{ on: route.path === n.to }">
          <span class="ico">{{ n.icon }}</span>{{ n.label }}
        </RouterLink>
      </nav>
      <footer class="muted">
        <p v-if="data">Game data v{{ data.version }}</p>
        <p>Unofficial fan tool. Read-only: it never changes your save.</p>
        <p>
          Game, data and art:
          <a href="https://pokecatch-online.app" target="_blank" rel="noopener">Poke'Catch</a>. Reference grades:
          <a href="https://github.com/Bobastic/PokeCatchScorer" target="_blank" rel="noopener">PokeCatch Scorer</a> by Bobastic.
        </p>
        <p>
          <a href="https://github.com/nerfedatt/catchalytics" target="_blank" rel="noopener">Source on GitHub</a>
        </p>
      </footer>
    </aside>

    <main>
      <!-- The Dashboard shows this in its own panel. -->
      <header v-if="route.name !== 'dashboard'" class="top panel">
        <b class="who title">
          {{ save?.trainer?.name ?? 'No save loaded' }}<span v-if="save?.trainer?.tag" class="muted">#{{ save.trainer.tag }}</span>
        </b>
        <div v-if="save" class="pills">
          <span class="pill money">{{ fmt(save.money) }} ₽</span>
          <span class="pill" title="Rare Candies">🍬 {{ fmt(items['rare-candy']) }}</span>
          <span class="pill" title="Battle Points">BP {{ fmt(save.tower?.bp) }}</span>
          <span class="pill" title="Shards">💠 {{ fmt(items['event-shard']) }}</span>
        </div>
        <NotificationBell />
      </header>
      <p v-if="error" class="panel panel-body err">{{ error }}</p>
      <RouterView v-else-if="data" />
      <p v-else class="muted">Loading game data…</p>
    </main>
    <TypeTooltip />
  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: 250px 1fr;
  gap: 20px;
  padding: 20px;
  max-width: 1680px;
  margin: 0 auto;
}
.side {
  position: sticky;
  top: 20px;
  align-self: start;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.brand {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 10px 14px;
}
.logo {
  width: 40px;
  height: 40px;
}
.brand b {
  display: block;
  font-size: var(--fs-title-sm);
}
.brand small {
  color: var(--muted);
  font-size: var(--fs-caption);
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
  height: 48px;
  padding: 0 16px;
  border-radius: var(--r-md);
  background: var(--panel);
  border: 2px solid var(--line);
  font-family: var(--font-title);
  font-size: var(--fs-title-sm);
  box-shadow: 0 3px 0 rgba(0, 0, 0, 0.4);
}
.nav:hover {
  background: var(--panel-2);
}
.nav.on {
  background: var(--red);
  border-color: color-mix(in srgb, var(--red) 60%, #fff);
  box-shadow:
    var(--px-press),
    0 3px 0 var(--red-dark);
  text-shadow: 2px 2px 0 rgba(0, 0, 0, 0.3);
}
.ico {
  font-size: 18px;
}
footer {
  font-size: var(--fs-caption);
  padding: 0 6px;
}
footer a {
  color: inherit;
  text-decoration: underline;
}
footer p {
  margin: 6px 0;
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
  padding: 10px 16px;
}
.who {
  font-size: var(--fs-title-sm);
}
.pills {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.pill {
  background: var(--sunken);
  border: 2px solid var(--line);
  border-radius: var(--r-sm);
  padding: 4px 12px;
  font-size: var(--fs-body);
}
.pill.money {
  color: var(--yellow);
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
