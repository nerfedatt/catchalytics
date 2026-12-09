import { createRouter, createWebHistory } from 'vue-router';
import DashboardPage from './pages/DashboardPage.vue';
import RankingsPage from './pages/RankingsPage.vue';
import ScorerRefPage from './pages/ScorerRefPage.vue';

export const router = createRouter({
  // Clean URLs. The Vite dev and preview servers fall back to index.html; a static host needs the same rewrite.
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardPage, meta: { title: 'Dashboard' } },
    { path: '/rankings', name: 'rankings', component: RankingsPage, meta: { title: 'Rankings' } },
    { path: '/scorer', name: 'scorer', component: ScorerRefPage, meta: { title: 'Scorer (Ref)' } },
  ],
});
