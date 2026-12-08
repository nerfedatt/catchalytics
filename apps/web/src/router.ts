import { createRouter, createWebHashHistory } from 'vue-router';
import DashboardPage from './pages/DashboardPage.vue';
import RankingsPage from './pages/RankingsPage.vue';
import ScorerRefPage from './pages/ScorerRefPage.vue';

export const router = createRouter({
  // Hash history so the built site works from any static host (GitHub Pages) without rewrites.
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardPage, meta: { title: 'Dashboard' } },
    { path: '/rankings', name: 'rankings', component: RankingsPage, meta: { title: 'Rankings' } },
    { path: '/scorer', name: 'scorer', component: ScorerRefPage, meta: { title: 'Scorer (Ref)' } },
  ],
});
