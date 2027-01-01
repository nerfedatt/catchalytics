// AFK Farming hunt list: the Pokémon missing from your dex, where they live, and when their conditions hold.
// Time of day, season and moon are calendar rules; weather and Mega raids come from sky.ts (the game's own hourly
// hash, no further ahead than its 24-hour forecast). Daily spots, the Friend Safari and every save-seeded roll are
// never computed.
import { familyIndex } from './candyxp.ts';
import { allSpecies } from './forms.ts';
import { allMons, type RawSave } from './save.ts';
import { wildShinyRate, wildStages } from './shinyfarm.ts';
import { towerWeek } from './weekly.ts';
import { nightAt, SKY_HOURS, slotOf, weatherAt, type SkyContext } from './sky.ts';
import type { GameData, HuntData, HuntRoute, HuntSpawn, LegendZone, RegionKey, Species, UnlockCond } from './types.ts';

export type Phase = 'day' | 'night';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const WEATHERS = new Set(['rain', 'storm', 'sun', 'sand', 'snow', 'ash', 'fog', 'blizzard', 'breeze', 'gale', 'psyche']);
export const isWeather = (k: string) => WEATHERS.has(k);

/** The game's season (`DAYTIME.season`): local days since the epoch, 3 days each. */
export function seasonAt(t: number): string {
  const d = new Date(t);
  const days = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
  return SEASONS[Math.floor(days / 3) % 4];
}

/** The game's moon index: Paris date of (t − 8 h), in days since the epoch, mod 8. 0–1 full, 4–5 new. */
export function moonIndex(t: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(t - 8 * HOUR)
      .map((x) => [x.type, x.value]),
  );
  const days = Date.UTC(+p.year, +p.month - 1, +p.day) / DAY;
  return ((days % 8) + 8) % 8;
}

export const MOON_DAYS: Record<'full' | 'new', number[]> = { full: [0, 1], new: [4, 5] };

/** Nights until the next night of this moon (0 = tonight). */
export function nightsUntilMoon(moon: 'full' | 'new', t: number): number {
  for (let n = 0; n < 8; n++) if (MOON_DAYS[moon].includes(moonIndex(t + n * DAY))) return n;
  return 0;
}

/** Where a condition is checked: a route of a chapter (weather applies), or nowhere in particular (time only). */
export interface Spot {
  chapter?: number;
  route?: HuntRoute;
}

/** Does condition `k` hold during hour `slot` at `spot`? */
function holdsAt(k: string, slot: number, spot: Spot, hunt: HuntData | undefined, sky: SkyContext): boolean {
  const t = slot * HOUR;
  const night = nightAt(slot);
  if (k === 'night') return night;
  if (k === 'day' || k === 'morning') return !night;
  if (SEASONS.includes(k)) return seasonAt(t) === k;
  if (k === 'full' || k === 'new') return night && MOON_DAYS[k].includes(moonIndex(t));
  if (WEATHERS.has(k)) {
    if (!hunt || spot.chapter == null || !spot.route) return false;
    return weatherAt(hunt, spot.chapter, spot.route, slot, sky) === k;
  }
  return false;
}

/** Indoors: no time of day or weather. */
const timeless = (spot: Spot) => !!spot.route?.indoor;

/** On in hour `slot`: every `all` holds, at least one `any` holds (when given), no `not` holds. */
function onAt(slot: number, c: Conds, spot: Spot, hunt: HuntData | undefined, sky: SkyContext): boolean {
  if (timeless(spot)) return !c.any.length && !c.all.length;
  const h = (k: string) => holdsAt(k, slot, spot, hunt, sky);
  return c.all.every(h) && (!c.any.length || c.any.some(h)) && !c.not.some(h);
}

export interface Conds {
  any: string[];
  all: string[];
  not: string[];
}

/** Now, and the next start within SKY_HOURS (ms). */
export function timing(
  c: Conds,
  spot: Spot,
  hunt: HuntData | undefined,
  sky: SkyContext,
  now: number,
): { live: boolean; next?: number; until?: number } {
  const first = slotOf(now);
  const live = onAt(first, c, spot, hunt, sky);
  for (let s = first + 1; s < first + SKY_HOURS; s++) {
    if (onAt(s, c, spot, hunt, sky) !== live) return live ? { live, until: s * HOUR } : { live, next: s * HOUR };
  }
  return { live };
}

export type SourceKind = 'wild' | 'static' | 'gift' | 'egg' | 'trade' | 'legend' | 'evolve';

export interface HuntSource {
  kind: SourceKind;
  region: RegionKey;
  /** Chapter index and name. */
  chapter?: number;
  chapterName?: string;
  /** Route, zone or event name. */
  place: string;
  /** Best % of encounters under its conditions (wild), or chance per visit (static). */
  pct?: number;
  /** Any one of these must hold (time, season or weather keys; 'full'/'new' for the moon). Empty: always. */
  needs: string[];
  /** Conditions under which it's gone. */
  not: string[];
  notes: string[];
  /** There right now (its conditions hold and nothing blocks it). */
  live: boolean;
  /** Next start (ms) within the next 24 hours when not live, or when it ends when live. */
  next?: number;
  until?: number;
  /** Chapter not reached, quest not done, pre-evolution or unlock missing. */
  locked?: boolean;
  /** Can't be timed: a daily spot or the Friend Safari picks it each day (shown in game). */
  unsure?: boolean;
  /** Evolve: from this Pokémon. */
  from?: number;
}

export interface HuntTarget {
  species: Species;
  sources: HuntSource[];
  /** Best source first. */
  best?: HuntSource;
}

/** Kalos League done: the furthest chapter open is past every League chapter of Kalos (the game's `regionDone`). */
export function leagueDone(game: GameData, save: RawSave, region: RegionKey): boolean {
  const chs = game.hunt?.chapters ?? [];
  const last = chs.reduce((m, c, i) => (c.region === region && c.league ? i : m), -1);
  return last >= 0 && (save.adv?.unlocked ?? -1) > last;
}

export function skyContext(game: GameData, save: RawSave): SkyContext {
  return { unlocked: save.adv?.unlocked ?? -1, raidsOpen: leagueDone(game, save, 'kalos') };
}

function wildSource(
  game: GameData,
  sp: HuntSpawn,
  i: number,
  route: HuntRoute,
  sky: SkyContext,
  now: number,
  gifts: Record<string, boolean>,
): HuntSource {
  const ch = game.hunt!.chapters[i];
  const usable = route.indoor ? [] : Object.entries(sp.when ?? {});
  const needs = sp.pct > 0 ? [] : usable.filter(([, v]) => v > 0).map(([k]) => k);
  const not = usable.filter(([, v]) => v === 0).map(([k]) => k);
  const pct = Math.max(sp.pct, ...usable.map(([, v]) => v));
  const notes: string[] = [];
  const t = timing({ any: needs, all: [], not }, { chapter: i, route }, game.hunt, sky, now);
  const src: HuntSource = {
    kind: 'wild',
    region: ch.region,
    chapter: i,
    chapterName: ch.name,
    place: route.name,
    pct,
    needs,
    not,
    notes,
    ...t,
  };
  if (sp.quest && !gifts[sp.quest]) {
    notes.push(`After the ${sp.quest} event`);
    src.locked = true;
  }
  if (sp.daily) {
    notes.push(`${sp.honey ? 'Honey tree' : 'Daily spot'}: 1 of ${sp.daily} zones each day (see the game)`);
    src.unsure = true;
  }
  if (route.safari) {
    notes.push('Friend Safari: only the day’s type (see the game)');
    src.unsure = true;
  }
  return src;
}

export interface UnlockLine {
  text: string;
  have: number;
  need: number;
  /** Can't be checked from the save (the game checks it on its screen). */
  unsure?: boolean;
}

/** A legend zone's unlock, checked against the save the way the game's LegendZones checks it. */
export function unlockStatus(game: GameData, save: RawSave, z: LegendZone): { ok: boolean; lines: UnlockLine[] } | null {
  if (!z.cond) return null;
  const S = save as RawSave & {
    stats?: Record<string, unknown> & { byReg?: Record<string, Record<string, number>>; hatched?: number };
    adv?: { badges?: string[]; questFrom?: Record<string, number> };
    elite?: Record<string, { t?: number }>;
  };
  const caught = new Set<number>();
  for (const [k, v] of Object.entries(save.dex ?? {})) if (v?.caught) caught.add(+k);
  for (const f of game.forms ?? []) if (f.base && caught.has(f.id)) caught.add(f.base);
  const dexRange = z.dex ?? [1, 0];
  const inRange = (r: [number, number]) => game.species.filter((p) => p.id >= r[0] && p.id <= r[1]);
  const count = (ids: number[]) => ids.filter((id) => caught.has(id)).length;
  const badges = new Set(S.adv?.badges ?? []);
  const line = (c: UnlockCond): UnlockLine => {
    const L = (have: number, need: number): UnlockLine => ({ text: c.text, have: Math.min(have, need), need });
    switch (c.kind) {
      case 'league':
        return L(+leagueDone(game, save, c.region!), 1);
      case 'eggs': {
        // Eggs hatched since the badge (the game's questEggs: stats.hatched − questFrom[key], counted from when it first looks).
        const from = S.adv?.questFrom?.[c.key!];
        const ok = !c.badge || badges.has(c.badge);
        return L(ok && from != null ? Math.max(0, (S.stats?.hatched ?? 0) - from) : 0, c.need ?? 0);
      }
      case 'stat':
        return L(Number(S.stats?.[c.field!] ?? 0), c.need ?? 0);
      case 'tally':
        return L(S.stats?.byReg?.[z.region]?.[c.field!] ?? 0, c.need ?? 0);
      case 'items':
        return L(save.items?.[c.item!] ?? 0, c.need ?? 0);
      case 'item':
        return L(+((save.items?.[c.item!] ?? 0) > 0), 1);
      case 'owns':
        return c.ids ? L(count(c.ids), c.ids.length) : { text: c.text, have: 0, need: 1, unsure: true };
      case 'type': {
        const ids = inRange(dexRange)
          .filter((p) => p.types.includes(c.type!) && !p.legendary && !p.mythical)
          .map((p) => p.id);
        return L(count(ids), ids.length);
      }
      case 'types': {
        const ids = inRange(c.dex ?? dexRange)
          .filter((p) => p.id !== z.id && !p.mythical && !(p.legendary && p.id >= dexRange[0]) && p.types.some((t) => c.types!.includes(t)))
          .map((p) => p.id);
        return L(count(ids), ids.length);
      }
      case 'dex': {
        const ids = inRange(dexRange)
          .filter((p) => !p.mythical)
          .map((p) => p.id);
        return L(count(ids), ids.length);
      }
      case 'count': {
        const ids = inRange(dexRange)
          .filter((p) => !p.legendary && !p.mythical)
          .map((p) => p.id);
        return L(count(ids), c.need ?? 0);
      }
      case 'elite':
        return L(+((S.elite?.[String(c.zone)]?.t ?? 0) >= (c.tier ?? 1)), 1);
      default:
        return { text: c.text, have: 0, need: 1, unsure: true };
    }
  };
  const lines = z.cond.kind === 'all' ? (z.cond.list ?? []).map(line) : [line(z.cond)];
  return { ok: lines.every((l) => l.unsure || l.have >= l.need), lines };
}

function legendSource(z: LegendZone, sky: SkyContext, now: number, game?: GameData, save?: RawSave): HuntSource {
  const all = z.moon ? [z.moon] : z.when ? [z.when] : [];
  const notes: string[] = [];
  if (z.moon) {
    const n = nightsUntilMoon(z.moon, now);
    notes.push(n === 0 ? `${z.moon} moon tonight` : `${z.moon} moon in ${n} night${n > 1 ? 's' : ''}`);
  }
  const st = game && save ? unlockStatus(game, save, z) : null;
  if (st)
    for (const l of st.lines)
      notes.push(
        l.unsure
          ? l.text
          : `${l.have >= l.need ? '✔' : '✘'} ${l.text}${l.need > 1 ? ` (${l.have.toLocaleString('en')} / ${l.need.toLocaleString('en')})` : ''}`,
      );
  else if (z.unlock) notes.push(z.unlock);
  if (z.roam) notes.push('Roaming legend');
  return {
    kind: 'legend',
    region: z.region,
    place: z.title ? `${z.name} (${z.title})` : z.name,
    ...(z.at ? { chapterName: z.at } : {}),
    needs: all,
    not: [],
    notes,
    ...timing({ any: [], all, not: [] }, {}, undefined, sky, now),
    ...(st && !st.ok ? { locked: true } : {}),
  };
}

/** Is this item yours, or can you buy it? Else where the first one is. Shop items marked `once` sell only after a find. */
export function itemStatus(game: GameData, save: RawSave, item: string): { ok: boolean; text: string } {
  const name = game.itemNames[item] ?? item;
  if ((save.items?.[item] ?? 0) > 0) return { ok: true, text: `${name} (in your bag)` };
  const w = game.hunt?.items?.[item];
  const gifts = save.adv?.gifts ?? {};
  const chs = game.hunt?.chapters ?? [];
  const regionOpen = (r: RegionKey) => chs.findIndex((c) => c.region === r) <= (save.adv?.unlocked ?? -1);
  const price = w?.shop ? `₽${w.shop.price.toLocaleString('en')}` : '';
  const shopOpen = !!w?.shop && (!w.shop.once || !!gifts[w.shop.once]) && (!w.shop.region || regionOpen(w.shop.region));
  if (shopOpen) return { ok: true, text: `Buy a ${name} in the shop (${price})` };
  const first = w?.find
    ? `${w.find.place} (${chs[w.find.chapter]?.name ?? ''})${w.find.p ? `, ${Math.round(w.find.p * 100)}% each pass` : ''}${w.find.day ? ' by day' : ''}${w.find.badge ? ` after the ${w.find.badge} badge` : ''}`
    : w?.under
      ? `Underground guards (from floor ${w.under.floor})`
      : w?.elite
        ? `Elite tier ${w.elite.tier} reward`
        : '';
  if (!first) return { ok: false, text: `Needs a ${name} (no known source)` };
  const then = w?.shop?.once ? `; then the shop sells it (${price})` : '';
  return { ok: false, text: `Needs a ${name}, which you don't have: first one at ${first}${then}` };
}

/** What a hunt list covers: species (what dex completion counts), forms (variants for collectors), or both. Megas never. */
export type HuntScope = 'species' | 'forms' | 'all';

export interface HuntOptions {
  /**
   * Shiny dex: what has no shiny yet, and where a shiny can come from (docs/GAME-RULES.md §13, §23). Each wild fight
   * rolls one shiny, also on the stages a spawn shows up evolved as. Statics are shiny only when the game fixes it and
   * gifts are one-offs, so neither is listed. A Day Care egg hatches its layer's base form. An evolution needs a shiny
   * pre-evolution. Legends only come from Elite ✦, and every Arceus form from tier V of the Arceus Elite.
   */
  shiny?: boolean;
}

const ARCEUS = 493;
const DITTO = 132;
const PHIONE = 489;
const MANAPHY = 490;
const ELITE_LAST = 5;
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Every Pokémon missing from the dex (Megas aside), or from the shiny dex, with where and when to get it. */
export function huntTargets(
  game: GameData,
  save: RawSave,
  now: number,
  scope: HuntScope = 'species',
  opts: HuntOptions = {},
): HuntTarget[] {
  const shiny = !!opts.shiny;
  const dex = save.dex ?? {};
  const has = (id: number) => ((shiny ? dex[id]?.shiny : dex[id]?.caught) ?? 0) > 0;
  const gifts = save.adv?.gifts ?? {};
  const reached = save.adv?.unlocked ?? Infinity;
  const sky = skyContext(game, save);
  const mons = allMons(save).map((m) => m.mon);
  // Evolving needs the pre-evolution itself: a shiny one for a shiny.
  const owned = new Set(mons.filter((m) => !shiny || m.shiny).map((m) => m.id));
  const byId = new Map(allSpecies(game).map((s) => [s.id, s]));
  const sources = new Map<number, HuntSource[]>();
  const add = (id: number, s: HuntSource) => {
    if (has(id)) return;
    let list = sources.get(id);
    if (!list) sources.set(id, (list = []));
    list.push(s);
  };

  const stageOf = wildStages(game);
  const rates = new Map<RegionKey, number>();
  game.hunt?.chapters.forEach((ch, i) => {
    const far = i > reached;
    if (shiny && !rates.has(ch.region)) rates.set(ch.region, wildShinyRate(game, save, ch.region));
    const rate = rates.get(ch.region) ?? 0;
    for (const r of ch.routes)
      for (const sp of r.spawns) {
        // Shiny: a wild Pokémon can show up evolved (its level chain), and the stage met is the one that rolls.
        const met = shiny ? stageOf(sp.id, ch.lv ?? [5, 5], ch.region) : new Map([[sp.id, 1]]);
        for (const [id, w] of met) {
          if (w <= 0 || (shiny && (byId.get(id)?.legendary || byId.get(id)?.mythical))) continue;
          const s = wildSource(game, sp, i, r, sky, now, gifts);
          if (shiny) {
            if (s.pct != null) s.pct = Math.round(s.pct * w * 10) / 10;
            if (id !== sp.id) s.notes.unshift(`Shows up evolved from ${byId.get(sp.id)?.name ?? sp.id} (${Math.round(w * 100)}% of them)`);
            if (rate) s.notes.push(`Shiny 1/${Math.round(1 / rate).toLocaleString('en')} a wild fight (×2 with Starf)`);
          }
          if (far) Object.assign(s, { locked: true, notes: [...s.notes, 'Chapter not reached yet'] });
          add(id, s);
        }
      }
    if (shiny) return;
    for (const st of ch.statics) {
      if (st.once && gifts[st.once]) continue;
      const all = [...(st.time ? [st.time] : [])];
      // A static's weather is its route's: look it up by name, else treat the chapter's first outdoor route as its sky.
      const route = ch.routes.find((r) => r.name === st.name) ?? ch.routes.find((r) => r.sky);
      const notes: string[] = [];
      let locked = far;
      if (st.caught?.some((id) => !has(id))) {
        notes.push(st.need ?? `Catch ${st.caught.map((id) => byId.get(id)?.name ?? id).join(', ')} first`);
        locked = true;
      }
      if (st.ids.length > 1) notes.push(`Pick one of ${st.ids.length}`);
      if (far) notes.push('Chapter not reached yet');
      const t = timing(
        { any: st.skies ?? [], all, not: [] },
        { chapter: i, route: route && { ...route, indoor: false } },
        game.hunt,
        sky,
        now,
      );
      for (const id of st.ids)
        add(id, {
          kind: st.kind,
          region: ch.region,
          chapter: i,
          chapterName: ch.name,
          place: st.name,
          ...(st.chance ? { pct: Math.round(st.chance * 1000) / 10 } : {}),
          needs: [...all, ...(st.skies ?? [])],
          not: [],
          notes,
          ...t,
          ...(locked ? { locked } : {}),
        });
    }
  });

  // Rotating forms (Deoxys): one a week, the one the game picked for this Tower week (`S.aurora`), else unknown until
  // you open the zone (it picks a form you don't own: the base form first).
  const aurora = (save as { aurora?: { id?: number; week?: string } }).aurora;
  const weekPick = aurora?.week === towerWeek(now) ? aurora.id : undefined;
  const formName = (x: number) => byId.get(x)?.form ?? byId.get(x)?.name ?? `#${x}`;
  // Mega raid bosses (one a week, picked by the game's server) aren't zones you can plan a hunt around.
  const zones = (game.rules.legend?.zones ?? []).filter((x) => !x.mega);
  // Shiny: a zone's legend is shiny only in its Elite ✦ fight, after Elite V (`S.elite[zone].t`).
  const elite = (save as { elite?: Record<string, { t?: number }> }).elite ?? {};
  for (const z of shiny ? zones : []) {
    const tier = elite[String(z.id)]?.t ?? 0;
    const open = tier >= ELITE_LAST;
    add(z.id, {
      kind: 'legend',
      region: z.region,
      place: `${z.name} · Elite ✦`,
      needs: [],
      not: [],
      notes: open
        ? ['Beat its shiny version, then catch it: 1% per Ball, no berries, no pity gauge']
        : [`After Elite V (you're at ${tier ? `Elite ${ROMAN[tier]}` : 'no Elite tier yet'})`],
      live: open,
      ...(open ? {} : { locked: true }),
    });
  }
  // Shiny Arceus (v0.6.40): tier V of the week's Arceus Elite, one per raid, in one of that week's three types. It keeps
  // its type, so each shiny form comes from there.
  const wb = game.rules.worldBoss;
  if (shiny && wb)
    for (const id of [ARCEUS, ...(game.forms ?? []).filter((f) => f.base === ARCEUS).map((f) => f.id)])
      add(id, {
        kind: 'legend',
        region: wb.unlock,
        place: 'Arceus Elite · tier V',
        needs: [],
        not: [],
        notes: [
          'Beat tier V, then catch it: 1% per Ball, no berries, one per raid. You pick its type among the week’s three',
          'Opens for everyone who caught Arceus once the second shield falls (the Underground must be unlocked)',
        ],
        live: false,
        locked: true,
      });
  for (const z of shiny ? [] : zones)
    for (const id of [z.id, ...(z.forms ?? [])]) {
      const src = legendSource(z, sky, now, game, save);
      if (z.forms && z.forms.length > 1) {
        if (weekPick == null) src.notes.unshift("One form a week: the game picks one you don't own when you first open the zone that week");
        else if (weekPick === id) src.notes.unshift("This week's form");
        else {
          src.notes.unshift(`Another week: this week's form is ${formName(weekPick)}`);
          src.locked = true;
        }
      }
      add(id, src);
    }

  // Evolutions: ready when you own the pre-evolution, else locked behind getting it first.
  for (const s of allSpecies(game))
    for (const e of s.evo ?? []) {
      if (has(e.to)) continue;
      const mine = owned.has(s.id);
      const all = e.time ? [e.time] : [];
      const item = e.item ? itemStatus(game, save, e.item) : null;
      const how = [
        e.level ? `Lv ${e.level}` : '',
        item?.text ?? '',
        e.party ? `with ${byId.get(e.party)?.name ?? e.party} in the team` : '',
        e.weather ? `in ${e.weather.join(' or ')} (where you are)` : '',
        mine ? '' : `Get ${shiny ? 'a shiny ' : ''}${s.name} first`,
      ].filter(Boolean);
      add(e.to, {
        kind: 'evolve',
        region: s.region,
        place: `Evolve ${s.name}`,
        from: s.id,
        needs: [...all, ...(e.weather ?? [])],
        not: [],
        notes: how,
        ...timing({ any: [], all, not: [] }, {}, undefined, sky, now),
        ...(mine && (!item || item.ok) ? {} : { locked: true }),
      });
    }

  // Shiny: a Day Care egg is a random boarder's base form (Ditto doesn't lay, legends don't, Manaphy and Phione lay
  // Phione). 1/512 an egg, 1/16 when the boarder that lays it is shiny; Belue doubles either.
  if (shiny) {
    const fam = familyIndex(game);
    const kept = new Set(mons.map((m) => m.id));
    const shinyKept = new Set(mons.filter((m) => m.shiny).map((m) => m.id));
    for (const s of game.species) {
      const phione = s.id === PHIONE;
      if (s.id === DITTO || ((s.legendary || s.mythical) && !phione)) continue;
      const family = phione ? [MANAPHY, PHIONE] : fam(s.id);
      if (!phione && family[0] !== s.id) continue;
      const any = family.some((id) => kept.has(id));
      const parent = family.find((id) => shinyKept.has(id));
      add(s.id, {
        kind: 'egg',
        region: s.region,
        place: 'Day Care egg',
        needs: [],
        not: [],
        notes: [
          any ? 'Board one of its family with Ditto' : 'Get one of its family first',
          parent != null
            ? `Your shiny ${byId.get(parent)?.name ?? parent} lays it at 1/16 an egg (1/8 with Belue)`
            : '1/512 an egg (1/256 with Belue); 1/16 when the parent is shiny',
        ],
        live: true,
        ...(any ? {} : { locked: true }),
      });
    }
  }

  const rank = (s: HuntSource) => (s.locked ? 4 : s.live && !s.unsure ? 0 : s.unsure ? 2 : s.next ? 1 : 3);
  // Shiny: a shiny pre-evolution is a sure thing, then an egg; wild last.
  const ORDER: Partial<Record<SourceKind, number>> = shiny ? { evolve: 0, egg: 1, legend: 2, wild: 3 } : {};
  return allSpecies(game)
    .filter((s) => !has(s.id) && !s.mega && (scope === 'all' || (scope === 'forms') === (s.base != null)))
    .map((species) => {
      const list = (sources.get(species.id) ?? []).sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9) ||
          (a.next ?? 0) - (b.next ?? 0) ||
          (b.pct ?? 100) - (a.pct ?? 100),
      );
      return { species, sources: list, ...(list.length ? { best: list[0] } : {}) };
    });
}
