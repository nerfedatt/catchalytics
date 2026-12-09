// Content script on Poke'Catch's page (isolated world). Read-only: it reads one localStorage key and a few things the
// game already shows on its home screen, and copies them into the extension's own storage. It never writes the page's
// storage, never touches the login token (`sb-*-auth-token`), never runs code in the page, never clicks and never calls
// the game's servers. Hidden things stay hidden: in the raid draw, only the boss the game has revealed is read.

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
}

/** Copies the current save into the extension's storage. Returns whether there was one. */
async function copySave(): Promise<boolean> {
  const text = localStorage.getItem(SAVE_KEY);
  if (!text) return false;
  await chrome.storage.local.set({ save: { text, at: Date.now() } });
  return true;
}

/** What the home screen shows right now. Fields are left out when their tile isn't on screen. */
function readLive(): Live {
  const day = gameDay();
  const live: Live = {};
  const type = document.querySelector<HTMLElement>('.rh-hb.candy .mp-chips .type[data-type]')?.dataset.type;
  if (type) live.candy = { day, type };
  // Before the day's fight the tile reads "… <b>Boss</b> … <b>time left</b>"; after it, other text in bold.
  const name = document.querySelector('.rh-hb.bloc .sub b')?.textContent?.trim();
  const item = /items\/([a-z-]+)\.png/.exec(document.querySelector('.rh-hb.bloc .bb-chip img')?.getAttribute('src') ?? '')?.[1] ?? null;
  if (name && name.length < 40) live.bloc = { day, name, item };
  // The revealed raid tile has the boss sprite (`.rh-boss`); before the draw it has none.
  const boss = document.querySelector<HTMLImageElement>('[data-raid-page="chroma"] .rh-boss img, [data-raid-page="chroma"] img.rh-boss');
  const id = Number(/(\d+)\.(?:gif|png|webp)/.exec(boss?.getAttribute('src') ?? '')?.[1]);
  if (id > 0 && id < 10000) live.raid = { day, id, canReroll: !!document.querySelector('[data-raid-reroll]') };
  return live;
}

let lastLive = '';
async function copyLive(): Promise<void> {
  const live = readLive();
  if (!live.candy && !live.raid && !live.bloc) return;
  const json = JSON.stringify(live);
  if (json === lastLive) return;
  lastLive = json;
  const prev = ((await chrome.storage.local.get('live')) as { live?: Live }).live ?? {};
  await chrome.storage.local.set({ live: { ...prev, ...live } });
}

void copySave();
// The game saves as you play: take a fresh copy whenever you leave the tab (e.g. to open the dashboard).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void copySave();
});
// The home screen is re-rendered often: look again shortly after each change, at most every 2 s.
let pending = 0;
new MutationObserver(() => {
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
