// Content script on Poke'Catch's page (isolated world). Read-only: it reads one localStorage key and a few things the
// game already shows on its screens, and copies them into the extension's own storage. It never writes the page's
// storage, never touches the login token (`sb-*-auth-token`), never runs code in the page, never clicks and never calls
// the game's servers. Hidden things stay hidden: in the raid draw, only the boss the game has revealed is read, and for
// expeditions only the floor and bag the Underground screen shows, never the run's result in the save.

const SAVE_KEY = 'gachamon-save-v1';

/** The game's day key: days roll over at midnight Paris time. */
const gameDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(Date.now());

interface Live {
  /** Candy Factory type of the day, from the home tile's "type of the day" badge. */
  candy?: { day: string; type: string };
  /**
   * Pokéblock boss of the day, from the home tile: its name as shown (the dashboard matches it to the game's boss list)
   * and the taste's block (`taste-spicy` … or `mystery-candy` on multicolour weekends).
   */
  bloc?: { day: string; name: string; item: string | null };
  /** Today's revealed shiny-raid boss, from the home tile, and whether the game still offers a redraw. */
  raid?: { day: string; id: number; canReroll: boolean };
  /** The Underground screen's expeditions as it shows them: floor reached so far and the bag (`at`: when read). */
  under?: { at: number; bays: UnderBay[] };
  /**
   * The World Boss tile as shown: its phase (`tease`, `live` shield up, `cap` fallen, `two` second shield and after,
   * `gone`), the end of its countdown, the shield's HP left (%), the damage boost chip, and whether it says caught.
   * Second shield: still `up`, its current `type`, its bars' `types` (null: not shown yet). `at`: when read.
   */
  wb?: {
    at: number;
    kind: string;
    until: number | null;
    pct: number | null;
    caught: boolean;
    boost: number | null;
    up?: boolean;
    type?: string | null;
    types?: (string | null)[] | null;
  };
  /** Friends' Pokémon you can borrow, from the team picker's list (`#evt-lend`), gathered over the day. */
  lend?: { day: string; mons: LentMon[] };
  /** The Battle Tower screen's climb: each stage's floors and types, and the week (its Monday, UTC) it was drawn in. */
  tower?: { week: string; stages: TowerStage[] };
}

interface LentMon {
  /** The game's id for the loan (`f:<friend>:<Pokémon>`). */
  uid: string;
  id: number;
  shiny: boolean;
  level: number;
  rank: number;
  /** Who lends it, as the list words it ("Lent by …"). Empty when locked. */
  by: string;
  /** Can't be borrowed now (used today, …). */
  locked: boolean;
}

interface TowerStage {
  from: number;
  to: number;
  types: string[];
}

interface UnderBay {
  bay: number;
  /** `run` under way, `done` / `ko` over and waiting for Take back. */
  state: string;
  floor: number | null;
  money: number;
  /** Bag items: the game's tooltip key (`item:rare-candy`, `geode:2`, `item:event-shard`, …), count and icon. */
  items: { key: string; n: number; icon: string | null }[];
}

const GAME_ORIGIN = /^https:\/\/([a-z0-9-]+\.)?pokecatch-online\.app\//;
const digits = (s: string | null | undefined) => Number((s ?? '').replace(/\D/g, '')) || 0;

/** Each expedition card on the Underground screen (`.ug-bay`): what its rail and bag show right now. */
function readUnder(): UnderBay[] | null {
  const cards = [...document.querySelectorAll<HTMLElement>('.ug-bay[data-bay]')];
  if (!cards.length) return null;
  const out: UnderBay[] = [];
  for (const el of cards) {
    const bay = Number(el.dataset.bay);
    const state = ['run', 'done', 'ko'].find((c) => el.classList.contains(c));
    if (!state || !Number.isInteger(bay) || out.some((b) => b.bay === bay)) continue;
    const items = [...el.querySelectorAll<HTMLElement>('.ug-loot .ug-li[data-ftip]')].map((li) => {
      const src = li.querySelector('img')?.src ?? '';
      return {
        key: li.dataset.ftip ?? '',
        n: digits(li.querySelector('.it-c')?.textContent) || 1,
        icon: GAME_ORIGIN.test(src) ? src : null,
      };
    });
    out.push({
      bay,
      state,
      floor: digits(el.querySelector('.ug-fl')?.textContent) || null,
      money: digits(el.querySelector('.ug-loot .ug-money')?.textContent),
      items,
    });
  }
  return out;
}

/** The World Boss tile (`.rh-hb.wb`): what it shows, nothing more. */
function readWorldBoss(): Live['wb'] | null {
  const el = document.querySelector<HTMLElement>('.rh-hb.wb');
  const kind = el && ['tease', 'live', 'cap', 'two', 'gone'].find((k) => el.classList.contains(k));
  if (!el || !kind) return null;
  const until = Number(el.querySelector<HTMLElement>('[data-wb-cd]')?.dataset.wbCd) || null;
  const bars = el.querySelector<HTMLElement>('.wb-mbars');
  const pct = Number.parseFloat(bars?.dataset.pct ?? '');
  const tones = bars?.dataset.tone?.split(',').map((t) => t || null);
  const boost =
    kind === 'live'
      ? Number.parseFloat((/×\s*([\d.,]+)/.exec(el.querySelector('.chip-gold')?.textContent ?? '')?.[1] ?? '').replace(',', '.'))
      : NaN;
  return {
    at: 0,
    kind,
    until,
    pct: Number.isFinite(pct) ? pct : null,
    caught: !!el.querySelector('.chip-ok'),
    boost: Number.isFinite(boost) ? boost : null,
    ...(kind === 'two' ? { up: 'up' in el.dataset, type: el.dataset.wbType || null, types: tones && tones.length > 1 ? tones : null } : {}),
  };
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
/** The friends' tab of the team picker: one cell per Pokémon on loan, as listed (a search hides the others). */
function readLend(): LentMon[] {
  const out: LentMon[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('#evt-lend .pc-cell[data-uid]')) {
    const uid = el.dataset.uid ?? '';
    const src = [...el.querySelectorAll('img')]
      .map((i) => /assets\/pokemon\/(shiny\/)?(\d+)\.png/.exec(i.getAttribute('src') ?? ''))
      .find(Boolean);
    // "Gengar Lv. 100 · Lent by Ann", or why it's locked after the dot.
    const [name, ...rest] = el.title.split(' · ');
    const level = Number(name.match(/\d+/g)?.pop());
    if (!uid.startsWith('f:') || !src || !(level > 0)) continue;
    const locked = el.classList.contains('evt-lock');
    const rank = ROMAN.indexOf(el.querySelector('.rk-n')?.firstChild?.nodeValue?.trim() ?? '');
    out.push({ uid, id: Number(src[2]), shiny: !!src[1], level, rank: Math.max(0, rank), by: locked ? '' : rest.join(' · '), locked });
  }
  return out;
}

/** The Monday (00:00 UTC) that starts the Battle Tower's week, as YYYY-MM-DD. */
function towerWeek(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** "This week's climb" on the Battle Tower screen (`.tw-climb`): the floors and types it lists. */
function readTower(): Live['tower'] | null {
  const el = document.querySelector(CLIMB);
  if (!el) return null;
  const stages: TowerStage[] = [];
  for (const li of el.querySelectorAll('.tw-st')) {
    // "Floors 1-10" in any language: the first two numbers.
    const [from, to] = (li.querySelector('.tw-st-h b')?.textContent?.match(/\d+/g) ?? []).map(Number);
    const types = [...li.querySelectorAll<HTMLElement>('.tw-st-h .type[data-type]')].map((t) => t.dataset.type ?? '').filter(Boolean);
    if (from > 0 && to >= from && types.length) stages.push({ from, to, types });
  }
  return stages.length ? { week: climbWeek.get(el) ?? towerWeek(), stages } : null;
}

/** False once the extension was reloaded or updated: this copy of the script is cut off, and the tab needs a refresh. */
const connected = () => !!chrome.runtime?.id;

/** Copies the current save into the extension's storage. Returns whether there was one. */
async function copySave(): Promise<boolean> {
  if (!connected()) return false;
  const text = localStorage.getItem(SAVE_KEY);
  if (!text) return false;
  await chrome.storage.local.set({ save: { text, at: Date.now() } });
  return true;
}

/**
 * The day each home tile was drawn on. A tile shows the day it was rendered on and carries no date, and a tab left open
 * (or frozen in the background) past midnight keeps yesterday's tiles until the game redraws them: those aren't read.
 */
const drawnOn = new WeakMap<Element, string>();
const TILES = '.rh-hb';
/** The same for the Battle Tower's climb, by week. */
const climbWeek = new WeakMap<Element, string>();
const CLIMB = '.tw-climb';
function stampTiles(): void {
  for (const el of document.querySelectorAll(CLIMB)) if (!climbWeek.has(el)) climbWeek.set(el, towerWeek());
  const day = gameDay();
  for (const el of document.querySelectorAll(TILES)) if (!drawnOn.has(el)) drawnOn.set(el, day);
}
/** The element, if its home tile was drawn today. */
function fresh<T extends Element>(el: T | null, day: string): T | null {
  const tile = el?.closest(TILES);
  return el && (!tile || (drawnOn.get(tile) ?? day) === day) ? el : null;
}

/** What the game's screens show right now. Fields are left out when their tile isn't on screen or is from an earlier day. */
function readLive(): Live {
  const day = gameDay();
  stampTiles();
  const live: Live = {};
  // With a run under way (`.chip-cur`) the tile shows that run's type, which is yesterday's for one carried past midnight.
  const candy = fresh(document.querySelector('.rh-hb.candy'), day);
  const type = candy?.querySelector('.mp-chips .chip-cur')
    ? null
    : candy?.querySelector<HTMLElement>('.mp-chips .type[data-type]')?.dataset.type;
  if (type) live.candy = { day, type };
  // Before the day's fight the tile reads "… <b>Boss</b> … <b>time left</b>". With the day's fights done (`.chip-ok`) or
  // one under way (`.chip-cur`) the bold text is something else ("Come back tomorrow"): keep the earlier reading.
  const blocBusy = document.querySelector('.rh-hb.bloc .mp-chips :is(.chip-ok, .chip-cur)');
  const name = blocBusy ? null : fresh(document.querySelector('.rh-hb.bloc .sub b'), day)?.textContent?.trim();
  const chip = fresh(document.querySelector('.rh-hb.bloc .bb-chip img'), day);
  const item = /items\/([a-z-]+)\.png/.exec(chip?.getAttribute('src') ?? '')?.[1] ?? null;
  if (name && name.length < 40) live.bloc = { day, name, item };
  // The revealed raid tile has the boss sprite (`.rh-boss`); before the draw it has none.
  const boss = fresh(
    document.querySelector<HTMLImageElement>('[data-raid-page="chroma"] .rh-boss img, [data-raid-page="chroma"] img.rh-boss'),
    day,
  );
  const id = Number(/(\d+)\.(?:gif|png|webp)/.exec(boss?.getAttribute('src') ?? '')?.[1]);
  if (id > 0 && id < 10000) live.raid = { day, id, canReroll: !!document.querySelector('[data-raid-reroll]') };
  const bays = readUnder();
  if (bays) live.under = { at: 0, bays };
  const wb = readWorldBoss();
  if (wb) live.wb = wb;
  const lend = readLend();
  if (lend.length) live.lend = { day, mons: lend };
  const tower = readTower();
  if (tower) live.tower = tower;
  return live;
}

let lastLive = '';
async function copyLive(): Promise<void> {
  if (!connected()) return;
  const live = readLive();
  if (!live.candy && !live.raid && !live.bloc && !live.under && !live.wb && !live.tower && !live.lend) return;
  // Compare without the read time, so an unchanged screen isn't written again.
  const json = JSON.stringify(live);
  if (json === lastLive) return;
  lastLive = json;
  if (live.under) live.under.at = Date.now();
  if (live.wb) live.wb.at = Date.now();
  const prev = ((await chrome.storage.local.get('live')) as { live?: Live }).live ?? {};
  // The list only shows what its search matches and who isn't in the team: add to what was read earlier today.
  if (live.lend && prev.lend?.day === live.lend.day) {
    const now = new Set(live.lend.mons.map((m) => m.uid));
    live.lend.mons = [...prev.lend.mons.filter((m) => !now.has(m.uid)), ...live.lend.mons];
  }
  await chrome.storage.local.set({ live: { ...prev, ...live } });
}

void copySave();
// The game saves as you play: take a fresh copy whenever you leave the tab (e.g. to open the dashboard).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    void copySave();
    void copyLive();
  }
});
// The home screen is re-rendered often: look again shortly after each change, at most every 2 s.
let pending = 0;
new MutationObserver((_changes, observer) => {
  if (!connected()) return observer.disconnect();
  // Date new tiles as soon as they appear, not when the throttled read runs (which may be after midnight).
  stampTiles();
  if (pending) return;
  pending = window.setTimeout(() => {
    pending = 0;
    void copyLive();
  }, 2000);
}).observe(document.body, { childList: true, subtree: true });
void copyLive();

chrome.runtime.onMessage.addListener((msg: { type?: string }, _sender, reply: (r: { ok: boolean }) => void) => {
  if (msg?.type !== 'copy-save') return false;
  Promise.all([copySave(), copyLive()]).then(
    ([ok]) => reply({ ok }),
    () => reply({ ok: false }),
  );
  return true; // async reply
});
