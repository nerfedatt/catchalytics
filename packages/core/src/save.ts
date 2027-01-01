// Read-only view of a PokeCatch save (`gachamon-save-v1`). We never write saves: v0.6 counts any save change as cheating.
import { baseSpeciesId, REGIONS, regionOf } from './regions.ts';
import { tasteEffect, type StatContext } from './stats.ts';
import type { SaveAdvPlace } from './bloc.ts';
import type { GameData, RegionKey, StatKey } from './types.ts';

export interface SaveMon {
  uid: string;
  id: number;
  level: number;
  /** XP toward the next level. */
  xp?: number;
  rank?: number;
  shiny?: boolean;
  reg?: string;
  taste?: { h: StatKey; up?: Partial<Record<StatKey, number>> };
  /** Borrowed from a friend: whose it is, and the lender's shiny stat bonus in % (`sb`). */
  lent?: { from: string; name?: string };
  sb?: number;
}

/** A past expedition in the game's log ("Carnet"): floor reached, start floor, when (ms), and the team ([uid, id, shiny 0/1]). */
export type UnderLogEntry = [floor: number, from: number, time: number, mons: [uid: string, id: number, shiny: number][]];

/** An Elite ✦ run: the shiny boss `won` and `caught` (times), and the Balls thrown. */
export interface ChromaRun {
  won?: number;
  caught?: number;
  tries?: number;
}

/** The subset of the save we read. Anything else is ignored. */
export interface RawSave {
  money?: number;
  updatedAt?: number;
  trainer?: { name?: string; tag?: string };
  mons: SaveMon[];
  /** Team: Pokémon uids. */
  team?: string[];
  buddy?: { uid?: string; ko?: number };
  /**
   * Day Care. `sup`: a support (v0.6.40), placed `at`; `lay`: Ditto's own spot (v0.6.41). Neither is a boarder.
   * `open`: places had before levels opened them (kept), `pts`: level points.
   */
  pension?: {
    mons?: { mon: SaveMon; sup?: unknown; lay?: unknown; at?: number }[];
    eggs?: unknown[];
    open?: Partial<Record<'slots' | 'eggs' | 'support', number>>;
    pts?: number;
  };
  tradeOut?: { mon?: SaveMon };
  items?: Record<string, number>;
  dex?: Record<string, { caught?: number; shiny?: number }>;
  /** Event teams picked in the game, by event key ('bloc', 'candy', 'wb', …): Pokémon uids. */
  eventTeams?: Record<string, string[]>;
  /** Candy Factory: last finished run (its real result; the floor is the last one cleared). `runs`: runs started on `played`. */
  candy?: {
    played?: string;
    runs?: number;
    best?: number;
    last?: { day: string; type: string; from: number; floor: number; team: string[] };
    /** A run under way: the day it started on, and its type. */
    run?: { day?: string; type?: string } | null;
  };
  /** Pokéblock boss: the last fight's real result. `runs`: fights on `played`. */
  bloc?: {
    played?: string;
    runs?: number;
    best?: number;
    last?: {
      day: string;
      boss: number;
      taste: string;
      step: number;
      pct: number;
      dmg: number;
      team: string[];
      items?: Record<string, number>;
    };
  };
  /**
   * Elite progress per legend zone. `r.t` is the best tier beaten since the v0.6 rework (`t`, `team` are older),
   * `got` the reward paid per tier, `cx` the Elite ✦ stage (`won`: shiny boss beaten, `caught`), `cxf` the same per
   * form for a zone with rotating forms (Deoxys, which has no `cx`: read both with `chromaRun`), `mc` a Mega raid boss's
   * capture step (v0.6.245; `got[1] === 'capture'` before it).
   */
  elite?: Record<
    string,
    {
      t?: number;
      r?: { t: number; ats?: Record<string, number> };
      got?: Record<string, string>;
      cx?: ChromaRun;
      cxf?: Record<string, ChromaRun>;
      mc?: { caught?: number; tries?: number };
      /** Arceus Elite only: its edition (tiers start over each raid). */
      ed?: number;
      /** Arceus Elite only: each gem choice, with the week's three types. */
      picks?: { ed: number; t: number; of?: string[] }[];
    }
  >;
  /** Balls thrown at each legendary not caught yet (`LEGEND_PITY`). */
  legTries?: Record<string, number>;
  /** The Legendary Mega raid boss you chose, and its week (that Tuesday's date). */
  megaRaid?: { pick?: { w: string; id: number } };
  /** Mega Stones: `g` for normal Pokémon, `s` for shiny ones; stone → [ready, in use by a Mega-evolved Pokémon]. */
  mega?: {
    g?: Record<string, [number, number]>;
    s?: Record<string, [number, number]>;
    /** Day Care births counted toward Audinite: [normal, shiny]. */
    au?: [number, number];
  };
  /** Active berry buffs, by family (`shiny`, `capture`…): the berry and when it runs out. */
  buffs?: Record<string, { key: string; until: number }>;
  /**
   * Shiny raids. Keys are `region|day`: `tried` (fights started), `done` (caught, time), `doneBoss` (caught, boss id).
   * `reroll` is today's redraw (from one region to another). Today's draw itself isn't in the save.
   */
  raids?: {
    seen?: string;
    done?: Record<string, number>;
    tried?: Record<string, number>;
    doneBoss?: Record<string, number>;
    reroll?: { day: string; from: string; to: string };
  };
  tower?: { bp?: number; top?: number; best?: { week?: string; floor?: number } };
  under?: {
    day?: string;
    sent?: number;
    extra?: number;
    /** Best floor. Since game v0.6.35 it only counts recent runs (the friends' record); `top` is the all-time one. */
    best?: number;
    top?: number;
    gems?: Record<string, number>;
    /** Pokémon (uids) sent on an expedition today. */
    used?: Record<string, unknown>;
    /** Each bay's next theme, by bay index. */
    next?: Record<string, string>;
    /** Per theme, the expeditions taken back (`n`) and up to 4 of them: the deepest first, then the latest. */
    log?: Record<string, { n: number; t: UnderLogEntry[] }>;
    /**
     * Expeditions in progress (or finished, waiting for Take back), each with its bay, theme, start floor (`from`) and
     * `end` time. Its result (`res`) is the whole run worked out in advance: never read it while the run lasts.
     */
    slots?: { mons?: SaveMon[]; bay?: number; theme?: string; from?: number; start?: number; end?: number }[];
  };
  /** Friends' loans: those `used` on `day` (uids `f:<friend>:<uid>`), and the ones in an event team now (`copies`). */
  fl?: { day?: string; used?: Record<string, unknown>; copies?: Record<string, SaveMon> };
  /** Adventure: the chapter you're on, the furthest one open, and the one-off events already had (gifts, statics, quests). */
  adv?: { chapter?: number; unlocked?: number; gifts?: Record<string, boolean>; loops?: string[] } & SaveAdvPlace;
}

export interface Owned {
  /** Best copy (highest rank, then level) per listed id (species, or a form with its own entry), normal and shiny apart. */
  normal: Map<number, SaveMon>;
  shiny: Map<number, SaveMon>;
  where: Map<string, MonPlace>;
}

export function parseSave(text: string): RawSave {
  const s = JSON.parse(text);
  if (!s || !Array.isArray(s.mons)) throw new Error('This is not a PokeCatch save (no "mons" list).');
  return s as RawSave;
}

/** Where a Pokémon is: the PC, the daycare, a trade offer, or away on an Underground expedition. */
/** All-time best Underground floor: the game offers start floors up to it. Saves from before v0.6.35 only have `best`. */
export const underTop = (s: RawSave | null | undefined): number => Math.max(s?.under?.top ?? 0, s?.under?.best ?? 0);

export type MonPlace = 'pc' | 'daycare' | 'trade' | 'underground';

/** Every Pokémon of yours. Ones borrowed for an expedition are left out. */
export function allMons(s: RawSave): { mon: SaveMon; where: MonPlace }[] {
  return [
    ...s.mons.map((mon) => ({ mon, where: 'pc' as const })),
    ...(s.pension?.mons ?? []).map((x) => ({ mon: x.mon, where: 'daycare' as const })),
    ...(s.tradeOut?.mon ? [{ mon: s.tradeOut.mon, where: 'trade' as const }] : []),
    ...(s.under?.slots ?? []).flatMap((x) =>
      (x?.mons ?? []).filter((mon) => !mon.lent).map((mon) => ({ mon, where: 'underground' as const })),
    ),
  ];
}

/** Where a Pokémon sits while it's busy: everywhere but the PC. A trade offer can't join a team. */
export const BUSY_PLACES: readonly MonPlace[] = ['daycare', 'underground'];

/**
 * The copies worth weighing once levelling counts: in each group (`keyOf`, e.g. species with shinies apart), a copy is
 * dropped when another one matches or beats it on rank, level and shininess (ties keep one). Tastes are ignored.
 */
export function undominated<T>(items: T[], monOf: (x: T) => SaveMon, keyOf: (x: T) => string | number): T[] {
  const groups = new Map<string | number, SaveMon[]>();
  for (const x of items) {
    const k = keyOf(x);
    const g = groups.get(k);
    if (g) g.push(monOf(x));
    else groups.set(k, [monOf(x)]);
  }
  const covers = (a: SaveMon, b: SaveMon) => (a.rank ?? 0) >= (b.rank ?? 0) && a.level >= b.level && (!!a.shiny || !b.shiny);
  return items.filter((x) => {
    const m = monOf(x);
    return !groups.get(keyOf(x))!.some((o) => o !== m && covers(o, m) && (!covers(m, o) || o.uid < m.uid));
  });
}

/** `keyOf` picks the id each Pokémon is filed under: `listedIdOf(data)` keeps Megas and real forms apart. */
export function ownedSpecies(s: RawSave, keyOf: (id: number) => number = baseSpeciesId): Owned {
  const normal = new Map<number, SaveMon>(),
    shiny = new Map<number, SaveMon>(),
    where = new Map<string, MonPlace>();
  const better = (a: SaveMon, b?: SaveMon) => !b || (a.rank ?? 0) > (b.rank ?? 0) || ((a.rank ?? 0) === (b.rank ?? 0) && a.level > b.level);
  for (const { mon, where: w } of allMons(s)) {
    where.set(mon.uid, w);
    const id = keyOf(mon.id);
    const map = mon.shiny ? shiny : normal;
    if (better(mon, map.get(id))) map.set(id, mon);
  }
  return { normal, shiny, where };
}

/** The stat bonuses your collection gives: the shinies' by region, and your Arceus' (every form, shiny or not). */
export type StatBonus = Record<RegionKey, number> & { arceus?: number };

const ARCEUS = 493;
/** Your Arceus forms at rank V. */
export const arceusRanked = (s: RawSave): Set<number> =>
  new Set(
    allMons(s)
      .filter(({ mon, where }) => where !== 'trade' && baseSpeciesId(mon.id) === ARCEUS && (mon.rank ?? 0) >= 5)
      .map(({ mon }) => mon.id),
  );
/** All your Arceus' stat bonus: `form` for each form at rank V, or `all` instead once all 18 are. */
export function arceusBonus(s: RawSave, data: GameData): number {
  const R = data.rules.arceusStat;
  if (!R) return 0;
  const n = arceusRanked(s).size;
  return n > (data.forms ?? []).filter((f) => f.base === ARCEUS).length ? R.all : n * R.form;
}

/**
 * Shiny stat bonus per region: +2% per 10% of the region's shiny dex, up to +20%. As the game's shinyDexIds and
 * shinyGot count it: legends, mythicals and quest Pokémon are out, and a shiny form counts for its species.
 */
export function shinyBonusByRegion(s: RawSave, data: GameData): StatBonus {
  const out = { arceus: arceusBonus(s, data) } as StatBonus;
  const quest = new Set(data.rules.trade?.quest ?? []);
  const shinyForm = new Set((data.forms ?? []).filter((f) => f.base != null && s.dex?.[f.id]?.shiny).map((f) => f.base));
  for (const r of REGIONS) {
    const pool = data.species.filter((x) => x.region === r.key && !x.legendary && !x.mythical && !quest.has(x.id));
    const got = pool.filter((x) => s.dex?.[x.id]?.shiny || shinyForm.has(x.id)).length;
    const frac = pool.length ? got / pool.length : 0;
    out[r.key] = (data.rules.shinyDexMax * Math.floor(frac * data.rules.shinyDexSteps + 1e-9)) / data.rules.shinyDexSteps;
  }
  return out;
}

export function statContextOf(mon: SaveMon, shinyBonus: StatBonus): StatContext {
  const taste: Partial<Record<StatKey, number>> = {};
  if (mon.taste?.h) {
    for (const [k, lv] of Object.entries(mon.taste.up ?? {})) taste[k as StatKey] = 1 + tasteEffect(lv ?? 0);
    taste[mon.taste.h] = (taste[mon.taste.h] ?? 1) - 0.2;
  }
  const arceus = (baseSpeciesId(mon.id) === ARCEUS && shinyBonus.arceus) || 0;
  return {
    level: mon.level,
    rank: mon.rank ?? 0,
    // A borrowed shiny has its lender's bonus (+10% when unknown).
    shinyBonus: !mon.shiny ? 0 : mon.lent ? (mon.sb ?? 10) / 100 : shinyBonus[regionOf(mon.id)],
    taste,
    ...(arceus ? { statMult: 1 + arceus } : {}),
  };
}

export interface DexProgress {
  region: RegionKey;
  name: string;
  total: number;
  caught: number;
  shiny: number;
}

export function dexProgress(s: RawSave, data: GameData): DexProgress[] {
  return REGIONS.map((r) => {
    const ids = data.species.filter((x) => x.region === r.key).map((x) => x.id);
    return {
      region: r.key,
      name: r.name,
      total: ids.length,
      caught: ids.filter((id) => s.dex?.[id]?.caught).length,
      shiny: ids.filter((id) => s.dex?.[id]?.shiny).length,
    };
  });
}
