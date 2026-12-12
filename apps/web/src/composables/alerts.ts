import { computed, ref, watch } from 'vue';
import { REGIONS, megaStoneRows, raidWindows, skyContext, slotOf, type StoneSource } from '@pokecatch/core';
import { itemUrl, speciesById, spriteUrl, useGameData } from './gameData.ts';
import { useSave } from './save.ts';

// Alerts kept in this browser (localStorage): the bell lists them, and a desktop notification pops up for each new one
// when "Alert me" is on. The watcher runs on every page of the dashboard, as long as one tab of it is open.

export interface Notice {
  /** Raid or stone window id: one notice per window, even across reloads. */
  id: string;
  at: number;
  title: string;
  body: string;
  icon?: string;
  /** Route to open from the bell. */
  link?: string;
  read?: boolean;
}

const LIST_KEY = 'pctk.notices';
const ALERT_KEY = 'afk.megaAlerts';
const MAX = 100;

const readList = (): Notice[] => {
  try {
    const v = JSON.parse(localStorage.getItem(LIST_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

export const notices = ref<Notice[]>(readList());
export const unread = computed(() => notices.value.filter((n) => !n.read).length);
const store = () => localStorage.setItem(LIST_KEY, JSON.stringify(notices.value));
// Another tab of the dashboard added or read one.
window.addEventListener('storage', (e) => {
  if (e.key === LIST_KEY) notices.value = readList();
});

const canNotify = () => typeof Notification !== 'undefined' && Notification.permission === 'granted';
/** Desktop notifications on. The bell keeps every alert either way. */
export const alertsOn = ref(localStorage.getItem(ALERT_KEY) === '1' && canNotify());
export async function toggleAlerts() {
  if (alertsOn.value) alertsOn.value = false;
  else if (typeof Notification !== 'undefined') alertsOn.value = (await Notification.requestPermission()) === 'granted';
  localStorage.setItem(ALERT_KEY, alertsOn.value ? '1' : '0');
}

/** Adds a notice unless one with this id is already kept (or was told in another tab). */
export function notify(n: Omit<Notice, 'at' | 'read'>) {
  notices.value = readList();
  if (notices.value.some((x) => x.id === n.id)) return;
  notices.value = [{ ...n, at: Date.now() }, ...notices.value].slice(0, MAX);
  store();
  if (alertsOn.value && canNotify()) new Notification(n.title, { body: n.body, icon: n.icon, tag: n.id });
}
export function markAllRead() {
  notices.value = notices.value.map((n) => (n.read ? n : { ...n, read: true }));
  store();
}
export function clearNotices() {
  notices.value = [];
  store();
}

// ---- Mega watcher: raids and condition-bound stone sources (weather, day, night) for stones you still lack. ----
const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
let started = false;

export function startMegaWatch() {
  if (started) return;
  started = true;
  const { data } = useGameData();
  const { save } = useSave();
  const now = ref(Date.now());
  window.setInterval(() => (now.value = Date.now()), 60_000);
  const hour = computed(() => slotOf(now.value));
  const sky = computed(() => (data.value && save.value ? skyContext(data.value, save.value) : null));
  const nameOf = (id: number) => (data.value ? speciesById(data.value).get(id)?.name : undefined) ?? `#${id}`;
  const has = (key: string, shiny: boolean) => {
    const v = (shiny ? save.value?.mega?.s : save.value?.mega?.g)?.[key];
    return !!v && v[0] + v[1] > 0;
  };
  const condLabel = (k: string) => {
    const w = data.value?.hunt?.weathers[k];
    return w ? `${w.icon} ${w.name}` : ({ night: '🌙 Night', day: '☀️ Day', morning: '🌅 Morning' }[k] ?? k);
  };
  const where = (x: StoneSource) => {
    const by = new Map<string, Set<string>>();
    for (const p of x.places) {
      const reg = p.region ?? (p.chapter != null ? data.value?.hunt?.chapters[p.chapter]?.region : undefined) ?? '';
      (by.get(reg) ?? by.set(reg, new Set()).get(reg)!).add(p.chapterName ? `${p.name} (${p.chapterName})` : p.name);
    }
    return [...by].map(([r, s]) => `${REGIONS.find((x) => x.key === r)?.name ?? r}: ${[...s].join(' / ')}`).join(' · ');
  };

  watch(
    [hour, data, save],
    () => {
      const hunt = data.value?.hunt;
      if (!hunt || !save.value || !sky.value?.raidsOpen) return;
      const t = now.value;
      // Raids: a stone you don't have yet (the shiny one only from a shiny raid).
      for (const w of raidWindows(hunt, t)) {
        const r = w.raid;
        if (!w.now || r.chapter > (save.value.adv?.unlocked ?? -1)) continue;
        const normal = has(r.key, false);
        const shiny = has(r.key, true);
        if (shiny || (r.shiny && normal)) continue;
        const stone = data.value!.itemNames[r.key] ?? r.key;
        notify({
          id: `raid:${r.key}@${w.start}`,
          title: `Mega raid: ${nameOf(r.mega)}`,
          body: `${r.places.join(' / ')} (${hunt.chapters[r.chapter]?.name ?? ''}) until ${timeOf(w.end)}. ${stone}: ${pct(r.gem ?? hunt.megaChapter.gem)} a win.`,
          icon: spriteUrl(r.mega),
          link: '/mega?tab=raids',
        });
      }
      // Stone drops and team spots under a condition.
      for (const st of megaStoneRows(data.value!, save.value, t)) {
        if (st.owned.normal && st.owned.shiny) continue;
        for (const x of st.sources) {
          if (!x.when || !x.live || (x.kind !== 'drop' && x.kind !== 'spot')) continue;
          const places = x.places.length ? ` · ${where(x)}` : '';
          notify({
            id: `stone:${st.key}:${x.kind}:${x.when}@${x.until ?? hour.value}`,
            title: `${st.name}: ${condLabel(x.when)} now`,
            body: `${x.text}${places}${x.until ? ` until ${timeOf(x.until)}` : ''}${x.rate ? ` · ${pct(x.rate)}` : ''}`,
            icon: itemUrl(st.key),
            link: '/mega?tab=stones',
          });
        }
      }
    },
    { immediate: true },
  );
}
