import { createRouter, createWebHistory, type LocationQuery } from 'vue-router';
import AfkFarmingPage from './pages/AfkFarmingPage.vue';
import MegaPage from './pages/MegaPage.vue';
import CandyPage from './pages/CandyPage.vue';
import DayCarePage from './pages/DayCarePage.vue';
import DashboardPage from './pages/DashboardPage.vue';
import LegendPage from './pages/LegendPage.vue';
import PokeblockPage from './pages/PokeblockPage.vue';
import PokedexPage from './pages/PokedexPage.vue';
import PowerUpsPage from './pages/PowerUpsPage.vue';
import RaidPage from './pages/RaidPage.vue';
import RankingsPage from './pages/RankingsPage.vue';
import ScorerRefPage from './pages/ScorerRefPage.vue';
import SlotsPage from './pages/SlotsPage.vue';
import TowerPage from './pages/TowerPage.vue';
import UndergroundPage from './pages/UndergroundPage.vue';

/** Each page's settings (its URL query) as you last left them, kept across restarts of the Home Screen app. */
const MEMO_KEY = 'pctk.pageQuery';
const memo: Record<string, LocationQuery> = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(MEMO_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
})();
const scrolls: Record<string, number> = {};

export const router = createRouter({
  // Clean URLs. The Vite dev and preview servers fall back to index.html; a static host needs the same rewrite.
  history: createWebHistory(import.meta.env.BASE_URL),
  // Back/forward: where you were. Another page: where you left it. A change inside the page: stay put.
  scrollBehavior: (to, from, saved) => saved ?? (to.path === from.path ? false : { top: scrolls[to.path] ?? 0 }),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardPage, meta: { title: 'Dashboard' } },
    { path: '/ranking', name: 'ranking', component: RankingsPage, meta: { title: 'Ranking' }, alias: '/rankings' },
    { path: '/underground', name: 'underground', component: UndergroundPage, meta: { title: 'Underground' } },
    { path: '/pokeblock', name: 'pokeblock', component: PokeblockPage, meta: { title: 'Pokéblock Boss' } },
    { path: '/candy', name: 'candy', component: CandyPage, meta: { title: 'Candy Factory' } },
    { path: '/raid', name: 'raid', component: RaidPage, meta: { title: 'Shiny Raid' } },
    { path: '/tower', name: 'tower', component: TowerPage, meta: { title: 'Battle Tower' } },
    { path: '/legends', name: 'legends', component: LegendPage, meta: { title: 'Legendary Bosses' } },
    { path: '/pokedex', name: 'pokedex', component: PokedexPage, meta: { title: 'Pokédex' } },
    {
      path: '/afk',
      name: 'afk',
      component: AfkFarmingPage,
      meta: { title: 'AFK Farming' },
      // Dex hunt and Variants moved to the Pokédex page.
      beforeEnter: (to) => (to.query.tab === 'hunt' || to.query.tab === 'variants' ? { path: '/pokedex', query: to.query } : true),
    },
    { path: '/daycare', name: 'daycare', component: DayCarePage, meta: { title: 'Day Care' } },
    { path: '/slots', name: 'slots', component: SlotsPage, meta: { title: 'Slot Budget' } },
    { path: '/mega', name: 'mega', component: MegaPage, meta: { title: 'Mega Evolution' } },
    { path: '/power-ups', name: 'power-ups', component: PowerUpsPage, meta: { title: 'Power-Ups' } },
    { path: '/scorer', name: 'scorer', component: ScorerRefPage, meta: { title: 'Scorer (Ref)' } },
  ],
});

// A page opened without settings (from the menu, or on start) comes back as you left it. Not a change inside the page
// back to all-default settings (an empty query): that would undo it, e.g. bounce a tab switch back to the old tab.
router.beforeEach((to, from) => {
  const samePage = from.matched.length > 0 && from.path === to.path;
  if (!samePage) scrolls[from.path] = window.scrollY;
  const q = memo[to.path];
  if (samePage || Object.keys(to.query).length || to.hash || !q || !Object.keys(q).length) return true;
  return { path: to.path, query: q };
});
router.afterEach((to, _from, failure) => {
  // A cancelled or redirected navigation never showed its query.
  if (failure) return;
  memo[to.path] = to.query;
  localStorage.setItem(MEMO_KEY, JSON.stringify(memo));
});
