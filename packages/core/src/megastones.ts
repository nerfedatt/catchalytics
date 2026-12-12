// Mega Evolution page, Mega Stones: every stone, every way to get it, what you own, and which sources are on right now.
// Odds only: each drop is a save-seeded roll (`fixedRoll`) that is never computed.
import { leagueDone, skyContext, timing, type Spot } from './hunt.ts';
import { allMons, type RawSave } from './save.ts';
import { raidWindows } from './sky.ts';
import type { GameData, HuntRoute, MegaPlace, RegionKey } from './types.ts';

export type StoneKind = 'raid' | 'drop' | 'spot' | 'rank' | 'tower' | 'egg' | 'nurse' | 'geode' | 'gift' | 'casino';

export interface StonePlace {
  name: string;
  /** Its condition holds here now (a timed source with places). */
  live?: boolean;
  region?: RegionKey;
  chapter?: number;
  chapterName?: string;
}

export interface StoneSource {
  kind: StoneKind;
  /** What to do, in a line. */
  text: string;
  places: StonePlace[];
  /** Condition key (night, day, rain, fog, sun…). */
  when?: string;
  /** Chance per KO, battle roll, raid win or geode. */
  rate?: number;
  /** Which variant it can give (unknown when absent). `both`: see the source's own rule. */
  gives?: 'both' | 'normal' | 'shiny';
  /** On right now; else its next start within 24 hours. */
  live: boolean;
  next?: number;
  until?: number;
  /** Progress toward a counted goal (rank, Tower floor, births), per variant. */
  progress?: { shiny: boolean; n: number; need: number }[];
}

/** A stone variant in your bag, as the game's Mega Stones page says it: to find, ready (×n, not yet used) or used. */
export interface StoneState {
  state: 'find' | 'ready' | 'used';
  ready: number;
}

export interface StoneRow {
  key: string;
  name: string;
  /** Base species it Mega-evolves. */
  base: number;
  /** The Mega form's id (70000 + base·10 + n), when known. */
  mega?: number;
  owned: { normal: boolean; shiny: boolean };
  state: { normal: StoneState; shiny: StoneState };
  hint?: string;
  sources: StoneSource[];
}

const stateOf = (v: [number, number] | undefined): StoneState => ({
  state: (v?.[0] ?? 0) > 0 ? 'ready' : (v?.[1] ?? 0) > 0 ? 'used' : 'find',
  ready: v?.[0] ?? 0,
});

/** The Mega form a stone gives: the base's only Mega, or the one whose form name ends like the key (X / Y). */
export function megaFormOf(game: GameData, key: string): number | undefined {
  const base = game.megaStones?.[key];
  const megas = (game.forms ?? []).filter((f) => f.mega && f.base === base);
  if (megas.length <= 1) return megas[0]?.id;
  const tail = key.split('-').pop()!.toUpperCase();
  return megas.find((f) => f.form?.toUpperCase().endsWith(` ${tail}`))?.id ?? megas[0].id;
}

const withoutAt = <T extends { at: Set<string> }>({ at, ...rest }: T): Omit<T, 'at'> => (void at, rest);

const has = (rec: Record<string, [number, number]> | undefined, key: string) => ((rec?.[key]?.[0] ?? 0) || (rec?.[key]?.[1] ?? 0)) > 0;

/** All Mega Stones with their sources, for this save, at `now`. */
export function megaStoneRows(game: GameData, save: RawSave, now: number): StoneRow[] {
  const hunt = game.hunt;
  const src = hunt?.mega;
  if (!hunt || !src || !game.megaStones) return [];
  const sky = skyContext(game, save);
  const open = leagueDone(game, save, 'kalos');
  const dex = new Map(game.species.map((s) => [s.id, s]));
  const nameOf = (id: number) => dex.get(id)?.name ?? `#${id}`;
  const listNames = (ids: number[]) => ids.map(nameOf).join(', ');
  const mons = allMons(save).map((x) => x.mon);
  const chName = (i: number) => hunt.chapters[i]?.name;

  /** Live/next over every chapter crossing these places (any place: time only). */
  /** Timing, plus each place (in its chapter) where the condition holds now: "Route 1|0". */
  const when = (places: MegaPlace[] | undefined, cond: string | undefined) => {
    if (!cond) return { live: true, at: new Set<string>() };
    const spots: Spot[] = [];
    for (const p of places ?? []) {
      for (const c of p.chapters) {
        const route: HuntRoute | undefined = hunt.chapters[c]?.routes.find((r) => r.name === p.name);
        // Weather needs a route with a climate; a place with no spawn table still has its chapter's time of day.
        spots.push({ chapter: c, route: route ?? { name: p.name, spawns: [], sky: hunt.chapters[c]?.sky } });
      }
    }
    if (!spots.length) spots.push({});
    const ts = spots.map((s) => timing({ any: [cond], all: [], not: [] }, s, hunt, sky, now));
    const live = ts.some((t) => t.live);
    const next = live ? undefined : Math.min(...ts.map((t) => t.next ?? Infinity));
    const until = live ? Math.max(...ts.filter((t) => t.live).map((t) => t.until ?? now + 86_400_000)) : undefined;
    const at = new Set(spots.flatMap((sp, i) => (ts[i].live && sp.route ? [`${sp.route.name}|${sp.chapter}`] : [])));
    return { live, ...(next != null && Number.isFinite(next) ? { next } : {}), ...(until ? { until } : {}), at };
  };
  /** Places with the ones live now marked (only when the source has a condition). */
  const timedPlaces = (ps: MegaPlace[] | undefined, w: { at: Set<string> }, cond: string | undefined): StonePlace[] =>
    placesOf(ps).map((p) => (cond && w.at.has(`${p.name}|${p.chapter}`) ? { ...p, live: true } : p));
  const placesOf = (ps: MegaPlace[] | undefined): StonePlace[] =>
    (ps ?? []).flatMap((p) =>
      p.chapters.length
        ? p.chapters.map((c) => ({ name: p.name, region: p.region, chapter: c, chapterName: chName(c) }))
        : [{ name: p.name, region: p.region }],
    );

  const sources = new Map<string, StoneSource[]>();
  const add = (key: string, s: StoneSource) => (sources.get(key) ?? sources.set(key, []).get(key)!).push(s);

  const windows = raidWindows(hunt, now);
  for (const r of hunt.megaRaids) {
    const w = windows.filter((x) => x.raid.key === r.key);
    const on = open && w.some((x) => x.now);
    add(r.key, {
      kind: 'raid',
      text: r.trainer ? `Mega raid with ${r.trainer}` : `Mega raid (Mega ${nameOf(game.megaStones[r.key])})`,
      places: r.places.map((name) => ({ name, region: r.region, chapter: r.chapter, chapterName: chName(r.chapter) })),
      ...(r.when ? { when: r.when } : {}),
      rate: r.gem ?? hunt.megaChapter.gem,
      gives: r.shiny ? 'shiny' : 'both',
      live: on,
      ...(on ? { until: w.find((x) => x.now)!.end } : open && w[0] ? { next: w[0].start } : {}),
    });
  }
  for (const d of src.drops)
    for (const key of d.stones) {
      const w = open ? when(d.at, d.when) : { live: false, at: new Set<string>() };
      add(key, {
        kind: 'drop',
        text: `KO a ${listNames(d.fam)}${d.at ? '' : ' anywhere'}`,
        places: timedPlaces(d.at, w, d.when),
        ...(d.when ? { when: d.when } : {}),
        rate: d.rate / d.stones.length,
        gives: 'both',
        ...withoutAt(w),
      });
    }
  for (const s of src.spots) {
    const w = open ? when([s.at], s.when) : { live: false, at: new Set<string>() };
    add(s.stone, {
      kind: 'spot',
      text: `Have ${listNames(s.team)} in your team (one roll each lap that enters it, at most once per ${src.spotGap} battles)`,
      places: timedPlaces([s.at], w, s.when),
      ...(s.when ? { when: s.when } : {}),
      rate: s.rate,
      gives: 'both',
      ...withoutAt(w),
    });
  }
  for (const r of src.rank) {
    const best = (shiny: boolean) => Math.max(0, ...mons.filter((m) => m.id === r.species && !!m.shiny === shiny).map((m) => m.rank ?? 0));
    add(r.stone, {
      kind: 'rank',
      text: `Raise ${nameOf(r.species)} to rank ${game.rules.rankMax} (a shiny one gives the shiny stone)`,
      places: [],
      gives: 'both',
      live: open,
      progress: [false, true].map((shiny) => ({ shiny, n: best(shiny), need: game.rules.rankMax })),
    });
  }
  const top = save.tower?.top ?? save.tower?.best?.floor ?? 0;
  add(src.tower.stone, {
    kind: 'tower',
    text: `Reach Battle Tower floor ${src.tower.floor} (shiny at ${src.tower.shiny})`,
    places: [],
    gives: 'both',
    live: open,
    progress: [
      { shiny: false, n: top, need: src.tower.floor },
      { shiny: true, n: top, need: src.tower.shiny },
    ],
  });
  add(src.egg.stone, {
    kind: 'egg',
    text: `Hatch a ${nameOf(src.egg.species)} egg (a shiny egg gives the shiny stone)`,
    places: [],
    gives: 'both',
    live: open,
  });
  const au = save.mega?.au ?? [0, 0];
  add(src.nurse.stone, {
    kind: 'nurse',
    text: `Hatch ${src.nurse.births} eggs while a ${nameOf(src.nurse.species)} boards (a shiny one counts toward the shiny stone)`,
    places: [],
    gives: 'both',
    live: open,
    progress: [false, true].map((shiny) => ({ shiny, n: au[shiny ? 1 : 0] ?? 0, need: src.nurse.births })),
  });
  for (const key of src.geode.stones)
    add(key, {
      kind: 'geode',
      text: `Open a Supreme geode (Underground): ${Math.round(src.geode.rate * 100)}% it holds one of ${src.geode.stones.length} stones`,
      places: [],
      rate: src.geode.rate / src.geode.stones.length,
      gives: 'both',
      live: open,
    });
  for (const g of src.gifts)
    for (const key of g.stones)
      add(key, {
        kind: 'gift',
        text: `Gift at ${g.place}${g.starter ? ` (with ${nameOf(g.starter)} as your Kanto starter)` : ''}`,
        places: [{ name: g.place, chapter: g.chapter, chapterName: chName(g.chapter) }],
        gives: 'normal',
        live: false,
      });
  for (const key of src.casino) add(key, { kind: 'casino', text: 'Game Corner: the pachinko top prize', places: [], live: open });

  return Object.entries(game.megaStones)
    .map(([key, base]) => ({
      key,
      name: game.itemNames[key] ?? key,
      base,
      ...(megaFormOf(game, key) != null ? { mega: megaFormOf(game, key) } : {}),
      owned: { normal: has(save.mega?.g, key), shiny: has(save.mega?.s, key) },
      state: { normal: stateOf(save.mega?.g?.[key]), shiny: stateOf(save.mega?.s?.[key]) },
      ...(src.hints[key] ? { hint: src.hints[key] } : {}),
      sources: sources.get(key) ?? [],
    }))
    .sort((a, b) => a.base - b.base || a.key.localeCompare(b.key));
}

export interface LegendMegaRow {
  /** Mega form id. */
  id: number;
  name: string;
  base: number;
  /** Its item (Mewtwonite X, an orb, Meteorite…), if the game draws one. */
  stone?: string;
  caught: boolean;
  shiny: boolean;
}

/** The legendary Megas (Megas with no Mega Stone in the shop list): caught once from the Legendary Mega raid. */
export function legendMegaRows(game: GameData, save: RawSave): LegendMegaRow[] {
  const stoneBases = new Set(Object.values(game.megaStones ?? {}));
  const dex = (save as { dex?: Record<string, { caught?: number; shiny?: number }> }).dex ?? {};
  const mons = allMons(save).map((x) => x.mon);
  return (game.forms ?? [])
    .filter((f) => f.mega && f.base != null && !stoneBases.has(f.base))
    .map((f) => ({
      id: f.id,
      name: f.name,
      base: f.base!,
      ...(game.legendMegaStones?.[f.id] ? { stone: game.legendMegaStones[f.id] } : {}),
      caught: (dex[f.id]?.caught ?? 0) > 0 || mons.some((m) => m.id === f.id),
      shiny: (dex[f.id]?.shiny ?? 0) > 0 || mons.some((m) => m.id === f.id && m.shiny),
    }));
}
