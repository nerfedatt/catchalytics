<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import pokeball from './assets/pokeball.svg';
import NotificationBell from './components/NotificationBell.vue';
import TypeTooltip from './components/TypeTooltip.vue';
import { startMegaWatch } from './composables/alerts.ts';
import { usePace } from './composables/pace.ts';
import { useGameData } from './composables/gameData.ts';
import { extensionPresent } from './composables/extension.ts';
import { syncFromExtension, useSave } from './composables/save.ts';

const route = useRoute();
/** This build's release, so a phone can tell whether it has loaded the latest deploy. */
const appVersion = import.meta.env.APP_VERSION;
const { data, error } = useGameData();
const { save, loadExtension } = useSave();
onMounted(() => void syncFromExtension());
// The Dashboard's "From extension" button, in the header of the other pages.
const syncing = ref(false);
const syncMsg = ref<string | null>(null);
const syncErr = ref(false);
let syncTimer: ReturnType<typeof setTimeout> | undefined;
async function pullFromExtension() {
  syncing.value = true;
  clearTimeout(syncTimer);
  try {
    await loadExtension();
    syncErr.value = false;
    syncMsg.value = 'Save loaded';
  } catch (e) {
    syncErr.value = true;
    syncMsg.value = (e as Error).message;
  } finally {
    syncing.value = false;
    syncTimer = setTimeout(() => (syncMsg.value = null), syncErr.value ? 8000 : 2500);
  }
}
// Mega raid and stone alerts, on every page.
startMegaWatch();
// Keep a snapshot of each save loaded, on any page, to measure your adventure pace.
usePace();
const fmt = (n?: number) => (n ?? 0).toLocaleString('en-US');
const items = computed(() => save.value?.items ?? {});
interface NavItem {
  to: string;
  label: string;
  icon: string;
  /** On the phone's bottom bar. */
  short: string;
}
const nav: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: '🏠', short: 'Home' },
  { to: '/ranking', label: 'Ranking', icon: '🏆', short: 'Ranking' },
  { to: '/underground', label: 'Underground', icon: '⛏️', short: 'Underground' },
  { to: '/pokeblock', label: 'Pokéblock Boss', icon: '🥊', short: 'Pokéblock' },
  { to: '/candy', label: 'Candy Factory', icon: '🍬', short: 'Candy' },
  { to: '/raid', label: 'Shiny Raid', icon: '✨', short: 'Raid' },
  { to: '/tower', label: 'Battle Tower', icon: '🗼', short: 'Tower' },
  { to: '/legends', label: 'Legendary Bosses', icon: '🐉', short: 'Legends' },
  { to: '/pokedex', label: 'Pokédex', icon: '📕', short: 'Pokédex' },
  { to: '/afk', label: 'AFK Farming', icon: '🧭', short: 'AFK' },
  { to: '/daycare', label: 'Day Care', icon: '🥚', short: 'Day Care' },
  { to: '/slots', label: 'Slot Budget', icon: '🎰', short: 'Slots' },
  { to: '/mega', label: 'Mega Evolution', icon: '💠', short: 'Mega' },
  { to: '/power-ups', label: 'Power-Ups', icon: '💪', short: 'Power-Ups' },
  { to: '/scorer', label: 'Scorer (Ref)', icon: '📜', short: 'Scorer' },
];
const page = (to: string) => nav.find((n) => n.to === to)!;

/** Phone layout: the game's bottom bar, with groups that open a sheet above it. */
interface Tab {
  key: string;
  short: string;
  icon: string;
  to?: string;
  items?: NavItem[];
}
const tabs: Tab[] = [
  { key: 'home', ...page('/') },
  { key: 'ranking', ...page('/ranking') },
  { key: 'dex', ...page('/pokedex') },
  { key: 'daily', short: 'Daily', icon: '📅', items: ['/underground', '/pokeblock', '/candy', '/raid'].map(page) },
  {
    key: 'more',
    short: 'More',
    icon: '☰',
    items: ['/tower', '/legends', '/mega', '/afk', '/daycare', '/slots', '/power-ups', '/scorer'].map(page),
  },
];
const sheet = ref<string | null>(null);
const openTab = computed(() => tabs.find((t) => t.key === sheet.value) ?? null);
/** A group's tab shows the page you're on inside it. */
const tabFace = (t: Tab) => t.items?.find((i) => i.to === route.path) ?? t;
const tabOn = (t: Tab) => (t.to ? route.path === t.to : !!t.items?.some((i) => i.to === route.path));
watch(
  () => route.path,
  () => (sheet.value = null),
);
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
      <nav class="side-nav">
        <RouterLink v-for="n in nav" :key="n.to" :to="n.to" class="nav" :class="{ on: route.path === n.to }">
          <span class="ico">{{ n.icon }}</span>{{ n.label }}
        </RouterLink>
      </nav>
      <footer class="muted">
        <p>
          Catchalytics v{{ appVersion }}<template v-if="data"> · game data v{{ data.version }}</template>
        </p>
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
        <span v-if="syncMsg" class="sync-msg" :class="{ err: syncErr }">{{ syncMsg }}</span>
        <button
          v-if="extensionPresent"
          class="btn primary sync"
          title="Read by the Catchalytics extension from the game's page"
          :disabled="syncing"
          @click="pullFromExtension"
        >
          {{ syncing ? 'Syncing…' : 'From extension' }}
        </button>
        <NotificationBell />
      </header>
      <p v-if="error" class="panel panel-body err">{{ error }}</p>
      <!-- Pages stay alive when you leave them: your picks, teams and results are there when you come back. -->
      <RouterView v-else-if="data" v-slot="{ Component }">
        <KeepAlive><component :is="Component" /></KeepAlive>
      </RouterView>
      <p v-else class="muted">Loading game data…</p>
    </main>
    <TypeTooltip />

    <div v-if="openTab" class="sheet-veil" @click="sheet = null" />
    <div v-if="openTab" class="sheet panel">
      <RouterLink v-for="n in openTab.items" :key="n.to" :to="n.to" class="nav" :class="{ on: route.path === n.to }">
        <span class="ico">{{ n.icon }}</span>{{ n.label }}
      </RouterLink>
      <footer v-if="openTab.key === 'more'" class="muted">
        <p>
          <b class="title">Catchalytics</b> v{{ appVersion }} for Poke'Catch<template v-if="data">
            · game data v{{ data.version }}</template
          >
        </p>
        <p>Unofficial fan tool. Read-only: it never changes your save.</p>
        <p>
          Game, data and art:
          <a href="https://pokecatch-online.app" target="_blank" rel="noopener">Poke'Catch</a>. Reference grades:
          <a href="https://github.com/Bobastic/PokeCatchScorer" target="_blank" rel="noopener">PokeCatch Scorer</a> by Bobastic.
          <a href="https://github.com/nerfedatt/catchalytics" target="_blank" rel="noopener">Source on GitHub</a>
        </p>
      </footer>
    </div>
    <nav class="tabbar" aria-label="Pages">
      <template v-for="t in tabs" :key="t.key">
        <RouterLink v-if="t.to" :to="t.to" class="tab" :class="{ on: tabOn(t) }">
          <span class="ico">{{ t.icon }}</span>{{ t.short }}
        </RouterLink>
        <button
          v-else
          type="button"
          class="tab"
          :class="{ on: tabOn(t), open: sheet === t.key }"
          @click="sheet = sheet === t.key ? null : t.key"
        >
          <span class="ico">{{ tabFace(t).icon }}</span>{{ tabFace(t).short }}
        </button>
      </template>
    </nav>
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
.side-nav {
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
@media (hover: hover) {
  .nav:hover {
    background: var(--panel-2);
  }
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
/* The sync button takes the bell's place on the right; the bell follows it. */
.top .sync,
.top .sync-msg {
  margin-left: auto;
}
.top .sync-msg + .sync,
.top .sync + .bell {
  margin-left: 0;
}
.sync-msg {
  font-size: var(--fs-sm);
  color: var(--green);
}
.sync-msg.err {
  color: #ff8a93;
}
.err {
  color: #ff8a93;
}
/* The bottom bar and its sheets: phone and small tablet only. */
.tabbar,
.sheet,
.sheet-veil {
  display: none;
}
@media (max-width: 900px) {
  .shell {
    grid-template-columns: 1fr;
    gap: 12px;
    padding: calc(10px + env(safe-area-inset-top, 0px)) calc(10px + env(safe-area-inset-right, 0px))
      calc(var(--tabbar-h) + 24px + env(safe-area-inset-bottom, 0px)) calc(10px + env(safe-area-inset-left, 0px));
  }
  .side {
    display: none;
  }
  main {
    gap: 12px;
  }
  .top {
    flex-wrap: wrap;
    gap: 8px 10px;
    padding: 8px 10px;
  }
  .top .who {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .top .pills {
    order: 3;
    flex-basis: 100%;
    gap: 6px;
  }
  .pill {
    padding: 2px 8px;
    font-size: var(--fs-sm);
  }
  .tabbar {
    display: flex;
    position: fixed;
    z-index: 40;
    left: calc(8px + env(safe-area-inset-left, 0px));
    right: calc(8px + env(safe-area-inset-right, 0px));
    bottom: calc(8px + env(safe-area-inset-bottom, 0px));
    height: var(--tabbar-h);
    gap: 4px;
    padding: 4px;
    background: var(--panel);
    border: 2px solid var(--line);
    border-radius: var(--r-md);
    box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.5);
  }
  /* Covers the page scrolling under the bar and the home indicator. */
  .tabbar::before {
    content: '';
    position: absolute;
    z-index: -1;
    inset: -10px -8px calc(-10px - env(safe-area-inset-bottom, 0px));
    background: linear-gradient(transparent, var(--bg) 40%);
    pointer-events: none;
  }
  .tab {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 0 2px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--muted);
    font-family: var(--font-title);
    font-size: var(--fs-micro);
    line-height: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .tab .ico {
    font-size: 20px;
    line-height: 1;
  }
  .tab.on {
    background: var(--red);
    color: var(--text);
    box-shadow: var(--px-press);
    text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.3);
  }
  .tab.open:not(.on) {
    background: var(--panel-3);
    color: var(--text);
  }
  .sheet-veil {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 39;
    background: rgba(0, 0, 0, 0.45);
  }
  .sheet {
    display: flex;
    flex-direction: column;
    gap: 8px;
    position: fixed;
    z-index: 41;
    left: calc(8px + env(safe-area-inset-left, 0px));
    right: calc(8px + env(safe-area-inset-right, 0px));
    bottom: calc(var(--tabbar-h) + 16px + env(safe-area-inset-bottom, 0px));
    max-height: calc(100dvh - var(--tabbar-h) - 40px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px;
    box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.5);
  }
  .sheet .nav {
    height: 46px;
  }
  .sheet footer {
    padding: 4px 6px 0;
  }
}
</style>
