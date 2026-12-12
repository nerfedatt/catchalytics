import { computed, ref, watch } from 'vue';
import { REGIONS, megaStoneRows, raidWindows, skyContext, slotOf, type StoneSource } from '@pokecatch/core';
import { artUrl, itemUrl, speciesById, spriteUrl, useGameData } from './gameData.ts';
import { useSave } from './save.ts';

// Alerts kept in this browser (localStorage): the bell lists them, and a desktop notification pops up for each new one
// when "Alert me" is on. The watcher runs on every page of the dashboard, as long as one tab of it is open.

export interface Notice {
  /** Raid or stone window id: one notice per window, even across reloads. */
  id: string;
  at: number;
  title: string;
  body: string;
  /** The Mega form's sprite. */
  icon?: string;
  /** The stone, drawn in the icon's corner. */
  badge?: string;
  /** The Mega form shown (its still art, cropped), shiny or not, and its stone. Older notices only have icon and badge. */
  mon?: number;
  shiny?: boolean;
  stone?: string;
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
  if (alertsOn.value && canNotify()) void composeIcon(n).then((icon) => new Notification(n.title, { body: n.body, icon, tag: n.id }));
}

const loadImg = (src: string) =>
  new Promise<HTMLImageElement>((ok, ko) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ok(img);
    img.onerror = ko;
    img.src = src;
  });
/** The opaque box of an image, as [x, y, w, h]. */
function opaqueBox(img: HTMLImageElement): [number, number, number, number] {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width,
    y0 = c.height,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (px[(y * c.width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? [0, 0, c.width, c.height] : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}
/** Draws an image's opaque part, as big as fits in the box, centred on it. */
function drawFit(g: CanvasRenderingContext2D, img: HTMLImageElement, bx: number, by: number, bw: number, bh: number) {
  const [x, y, w, h] = opaqueBox(img);
  const k = Math.min(bw / w, bh / h);
  g.drawImage(img, x, y, w, h, bx + (bw - w * k) / 2, by + (bh - h * k) / 2, w * k, h * k);
}
/**
 * A desktop notification has one icon: the Mega's still art cropped to fill it (as on the family card), with its stone in the
 * corner (the game's assets allow CORS).
 */
async function composeIcon(n: Omit<Notice, 'at' | 'read'>): Promise<string | undefined> {
  const icon = n.icon;
  const badge = n.stone ? itemUrl(n.stone) : n.badge;
  if (!icon || !badge) return icon ?? badge;
  try {
    const art = n.mon != null ? await loadImg(artUrl(n.mon, !!n.shiny, true)).catch(() => loadImg(icon)) : await loadImg(icon);
    const stone = await loadImg(badge);
    const c = document.createElement('canvas');
    c.width = c.height = 192;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    drawFit(g, art, 6, 6, 150, 150);
    drawFit(g, stone, 128, 128, 60, 60);
    return c.toDataURL('image/png');
  } catch {
    return icon;
  }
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
  const regionName = (r?: string) => REGIONS.find((x) => x.key === r)?.name ?? r ?? '';
  /** "📍 Hoenn · Mt. Pyre Summit (loop Mt. Pyre)": the first two places, then how many more. */
  const where = (x: StoneSource) => {
    if (!x.places.length) return '📍 Anywhere';
    const seen = new Set<string>();
    const lines: string[] = [];
    // Only the places where the condition holds now, when we know them.
    const ps = x.places.some((p) => p.live) ? x.places.filter((p) => p.live) : x.places;
    for (const p of ps) {
      const reg = p.region ?? (p.chapter != null ? data.value?.hunt?.chapters[p.chapter]?.region : undefined);
      const line = `${regionName(reg)} · ${p.name}${p.chapterName && p.chapterName !== p.name ? ` (loop ${p.chapterName})` : ''}`;
      if (seen.has(line)) continue;
      seen.add(line);
      lines.push(line);
    }
    return `📍 ${lines.slice(0, 2).join(' / ')}${lines.length > 2 ? ` +${lines.length - 2} more` : ''}`;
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
          title: `⚔️ Mega raid · ${nameOf(r.mega)}`,
          body: [
            `📍 ${regionName(r.region)} · ${r.places[0]}${hunt.chapters[r.chapter] ? ` (loop ${hunt.chapters[r.chapter].name})` : ''}`,
            `💎 ${stone} · ${pct(r.gem ?? hunt.megaChapter.gem)} a win${r.shiny ? ' (shiny only)' : ''}`,
            `⏰ until ${timeOf(w.end)}`,
          ].join('\n'),
          icon: spriteUrl(r.mega, !!r.shiny),
          badge: itemUrl(r.key),
          mon: r.mega,
          shiny: !!r.shiny,
          stone: r.key,
          link: '/mega?tab=raids',
        });
      }
      // Stone drops and team spots under a condition.
      for (const st of megaStoneRows(data.value!, save.value, t)) {
        if (st.owned.normal && st.owned.shiny) continue;
        for (const x of st.sources) {
          if (!x.when || !x.live || (x.kind !== 'drop' && x.kind !== 'spot')) continue;
          // "Have Medicham in your team (one roll…)" → "👥 Medicham in your team"; "KO a Houndour anywhere" → "🎯 KO a Houndour".
          const how =
            x.kind === 'spot' ? `👥 ${x.text.replace(/^Have /, '').replace(/ \(.*$/, '')}` : `🎯 ${x.text.replace(/ anywhere$/, '')}`;
          notify({
            id: `stone:${st.key}:${x.kind}:${x.when}@${x.until ?? hour.value}`,
            title: `${st.name} · ${condLabel(x.when)} now`,
            body: [
              where(x),
              `${how}${x.rate ? ` · ${pct(x.rate)} ${x.kind === 'spot' ? 'a lap' : 'a KO'}` : ''}`,
              ...(x.until ? [`⏰ until ${timeOf(x.until)}`] : []),
            ].join('\n'),
            icon: spriteUrl(st.mega ?? st.base),
            badge: itemUrl(st.key),
            mon: st.mega ?? st.base,
            stone: st.key,
            link: `/mega?tab=stones&stone=${st.key}`,
          });
        }
      }
    },
    { immediate: true },
  );
}
