// The game's hourly weather and Mega raid timing (its WEATHER and MegaChapters modules): a hash of the hour and the
// chapter, the same for every player, with nothing from the save. The game shows the next 24 hours of it per chapter
// (the forecast pill), so we compute no further than that: SKY_HOURS. Save-seeded rolls (a raid Mega being shiny, a
// stone dropping) are never computed.
import type { HuntChapter, HuntData, HuntRoute, MegaRaid } from './types.ts';

/** How far ahead we look: what the game's own forecast pill shows. */
export const SKY_HOURS = 24;
const RUN_MAX = 64;
const RAID_RUN_MAX = 16;

/** The game's string hash (`L`): FNV-1a with a final mix, as a number in [0, 1). */
export function hash01(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const slotOf = (t: number, slotMs = 3_600_000) => Math.floor(t / slotMs);

/** Night by the device clock at the start of an hour slot (20:00–08:00). */
export function nightAt(slot: number, slotMs = 3_600_000): boolean {
  const h = new Date(slot * slotMs).getHours();
  return h >= 20 || h < 8;
}

/** Whether a run of hits ending at `slot` has odd length: the game's on/off switch for weather and raids. */
function oddRun(hit: (slot: number) => boolean, slot: number, max: number): boolean {
  let n = 0;
  while (n < max && hit(slot - n)) n++;
  return n % 2 === 1;
}

/** Is this Mega raid on during this hour slot? (`MegaChapters` `P`.) */
export function raidOn(hunt: HuntData, raid: MegaRaid, slot: number): boolean {
  return oddRun((s) => hash01(`mraid:${raid.key}|${s}`) < hunt.megaChapter.event, slot, RAID_RUN_MAX);
}

/** The chapter's rolled weather fitted to a route's climate (`_e` + `oa`), before overrides. Null: clear. */
function rolled(hunt: HuntData, chapter: number, ch: HuntChapter, route: HuntRoute, slot: number): string | null {
  if (!route.sky) return null;
  const key = `ch${chapter}`;
  if (!oddRun((s) => hash01(`${key}|${s}`) < hunt.sky.chance, slot, RUN_MAX)) return null;
  const night = nightAt(slot, hunt.sky.slotMs);
  const day = (k: string) => !(night && hunt.sky.daylight.includes(k));
  const pool = Object.entries(ch.sky ?? route.sky).filter(([k]) => day(k));
  if (!pool.length) return null;
  let a = hash01(`${slot}|${key}`) * pool.reduce((t, [, w]) => t + w, 0);
  let pick = pool[0][0];
  for (const [k, w] of pool)
    if ((a -= w) <= 0) {
      pick = k;
      break;
    }
  const fits = (k: string) => !!route.sky![k] && day(k);
  return fits(pick) ? pick : ((hunt.sky.translate[pick] ?? []).find(fits) ?? null);
}

export interface SkyContext {
  /** The furthest chapter open (`adv.unlocked`). */
  unlocked: number;
  /** Mega raids only run once the Kalos League is done. */
  raidsOpen: boolean;
}

/** A route's weather for an hour slot: the chapter's fixed weather, else a Mega raid's, else the roll. Null: clear or indoors. */
export function weatherAt(hunt: HuntData, chapter: number, route: HuntRoute, slot: number, ctx: SkyContext): string | null {
  const ch = hunt.chapters[chapter];
  if (!ch || route.indoor) return null;
  if (ch.weather) return Array.isArray(ch.weather) ? ch.weather[slot % ch.weather.length] : ch.weather;
  if (ctx.raidsOpen && chapter <= ctx.unlocked) {
    const raid = hunt.megaRaids.find((r) => r.chapter === chapter && r.when && r.places.includes(route.name));
    if (raid && raidOn(hunt, raid, slot)) return raid.when!;
  }
  return rolled(hunt, chapter, ch, route, slot);
}

export interface RaidWindow {
  raid: MegaRaid;
  /** Start and end of the hour run (ms). `start` may be in the past when it's on now. */
  start: number;
  end: number;
  now: boolean;
}

/** Mega raid hours from now to SKY_HOURS ahead, merged into runs. */
export function raidWindows(hunt: HuntData, now: number): RaidWindow[] {
  const ms = hunt.sky.slotMs;
  const first = slotOf(now, ms);
  const out: RaidWindow[] = [];
  for (const raid of hunt.megaRaids) {
    let open: RaidWindow | null = null;
    for (let s = first; s < first + SKY_HOURS; s++) {
      if (raidOn(hunt, raid, s)) {
        if (open) open.end = (s + 1) * ms;
        else {
          let b = s;
          if (s === first) while (b > first - RAID_RUN_MAX && raidOn(hunt, raid, b - 1)) b--;
          open = { raid, start: b * ms, end: (s + 1) * ms, now: s === first };
          out.push(open);
        }
      } else open = null;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
