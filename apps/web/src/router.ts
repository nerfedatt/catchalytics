import { createRouter, createWebHistory } from 'vue-router';
import AfkFarmingPage from './pages/AfkFarmingPage.vue';
import MegaPage from './pages/MegaPage.vue';
import CandyPage from './pages/CandyPage.vue';
import DashboardPage from './pages/DashboardPage.vue';
import LegendPage from './pages/LegendPage.vue';
import PokeblockPage from './pages/PokeblockPage.vue';
import PokedexPage from './pages/PokedexPage.vue';
import PowerUpsPage from './pages/PowerUpsPage.vue';
import RaidPage from './pages/RaidPage.vue';
import RankingsPage from './pages/RankingsPage.vue';
import ScorerRefPage from './pages/ScorerRefPage.vue';
import UndergroundPage from './pages/UndergroundPage.vue';

export const router = createRouter({
  // Clean URLs. The Vite dev and preview servers fall back to index.html; a static host needs the same rewrite.
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardPage, meta: { title: 'Dashboard' } },
    { path: '/ranking', name: 'ranking', component: RankingsPage, meta: { title: 'Overall Ranking' }, alias: '/rankings' },
    { path: '/underground', name: 'underground', component: UndergroundPage, meta: { title: 'Underground' } },
    { path: '/pokeblock', name: 'pokeblock', component: PokeblockPage, meta: { title: 'Pokéblock Boss' } },
    { path: '/candy', name: 'candy', component: CandyPage, meta: { title: 'Candy Factory' } },
    { path: '/raid', name: 'raid', component: RaidPage, meta: { title: 'Shiny Raid' } },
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
    { path: '/mega', name: 'mega', component: MegaPage, meta: { title: 'Mega Evolution' } },
    { path: '/power-ups', name: 'power-ups', component: PowerUpsPage, meta: { title: 'Power-Ups' } },
    { path: '/scorer', name: 'scorer', component: ScorerRefPage, meta: { title: 'Scorer (Ref)' } },
  ],
});
