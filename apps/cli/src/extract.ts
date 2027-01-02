// `npm run extract` (optionally `-- --bundle path/to/app.js`)
// Downloads the game's public static bundle (never the game API) and extracts its data tables.
// Writes data/game-latest.json (full tables, for us) and data/web/game.json (slim, for the dashboard).
// The data is the game's own; we only read it. Re-run after every game update.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeTiers, type DexEntry } from '../../../packages/core/src/rarity.ts';
import { regionOf } from '../../../packages/core/src/regions.ts';
import type {
  ChapterMoney,
  GameData,
  HuntChapter,
  HuntData,
  HuntRoute,
  HuntSpawn,
  HuntStatic,
  FormRule,
  VivillonZones,
  WorldBossRules,
  ItemWhere,
  MegaPlace,
  MegaRaid,
  MegaSources,
  Move,
  RawSpecies,
  RegionKey,
  SlotRules,
  UnlockCond,
} from '../../../packages/core/src/types.ts';
import {
  accuracyOf,
  applyPatches,
  buildLearnsets,
  evalLiteral,
  evalLoose,
  evalStory,
  evalTable,
  literalAfter,
  movePowerOf,
  namespaceOf,
  type Loose,
} from './bundle.ts';

const ORIGIN = 'https://pokecatch-online.app';
const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '..', '..', '..', 'data');
fs.mkdirSync(path.join(dataDir, 'web'), { recursive: true });

async function cached(url: string): Promise<string> {
  const file = path.join(dataDir, path.basename(url));
  if (!fs.existsSync(file)) fs.writeFileSync(file, await (await fetch(url)).text());
  return fs.readFileSync(file, 'utf8');
}

async function getBundles(): Promise<{ build: string; src: string; en: string | null }> {
  const i = process.argv.indexOf('--bundle');
  if (i > 0) return { build: path.basename(process.argv[i + 1]), src: fs.readFileSync(process.argv[i + 1], 'utf8'), en: null };
  const boot = await (await fetch(`${ORIGIN}/boot.js`)).text();
  const app = /https:\/\/pokecatch-online\.app\/bundle\/app\.[0-9a-f]+\.js/.exec(boot)?.[0];
  const en = /https:\/\/pokecatch-online\.app\/bundle\/lang-en\.[0-9a-f]+\.js/.exec(boot)?.[0];
  if (!app) throw new Error('App bundle URL not found in boot.js (the loader changed).');
  return { build: path.basename(app), src: await cached(app), en: en ? await cached(en) : null };
}

/** The patch notes, newest first. They left the bundle for `/notes/` in v0.6.40; the bundle's own list only keeps the last title. */
async function getNotes(): Promise<unknown[] | null> {
  try {
    const res = await fetch(`${ORIGIN}/notes/en.json`);
    const notes: unknown = res.ok ? await res.json() : null;
    if (Array.isArray(notes) && notes.length) return notes;
  } catch {
    // Offline, or the page moved: the bundle's list below.
  }
  console.warn('Patch notes not found at /notes/en.json; keeping the bundle list.');
  return null;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * The legendary Megas' stones (Mega form id → item), as the game's Mega Stones page draws them: a literal object next to
 * its "Raid Méga légendaire, une seule fois" text. Megas missing here have no item (the page shows the Pokémon).
 */
function legendMegaStones(): Record<string, string> {
  const at = src.indexOf('Raid Méga légendaire, une seule fois');
  const m = at > 0 ? /\{(\d{5}:"[a-z-]+",?)+\}/.exec(src.slice(Math.max(0, at - 20000), at)) : null;
  if (!m) {
    console.warn('Legendary Mega stones not found (the Mega Stones page changed).');
    return {};
  }
  return Object.fromEntries([...m[0].matchAll(/(\d{5}):"([a-z-]+)"/g)].map((x) => [x[1], x[2]]));
}

/** The STATUS module's type immunities: the literal `{burn:[…],poison:[…],…,confusion:[…]}` (Electric resists paralysis since v0.6.30). */
function statusImmunities(): Record<string, string[]> {
  const m = /\{burn:\[[^\]]*\],poison:\[[^\]]*\],freeze:\[[^\]]*\],paralysis:\[[^\]]*\],sleep:\[[^\]]*\],confusion:\[[^\]]*\]\}/.exec(src);
  if (!m) {
    console.warn('Status immunities not found (the STATUS module changed); using the v0.6.30 table.');
    return { burn: ['fire'], poison: ['poison', 'steel'], freeze: ['ice'], paralysis: ['electric'], sleep: [], confusion: [] };
  }
  return evalLiteral(m[0], NS);
}

const { build, src, en } = await getBundles();
const NS = namespaceOf(src);
/** Where a module or table is assigned on the game's namespace: `a.NAME=`. */
const setter = (name: string) => `${NS.write}.${name}=`;
const take = (name: string): any => evalLiteral(literalAfter(src, setter(name)), NS);
const CHANGELOG = take('CHANGELOG');
const POKEDEX: RawSpecies[] = take('POKEDEX');
const MOVES: Record<string, Move> = take('MOVES');
/** One evolution step in the game's EVOLUTIONS table. */
interface RawEvolution {
  to: number;
  level?: number;
  item?: string;
  party?: number;
  weather?: string[];
}
const EVOLUTIONS: Record<string, RawEvolution[]> = take('EVOLUTIONS');
const HABITATS = take('HABITATS');
/** Opaque box of each sprite, [x0, y0, x1, y1], keyed by asset path: the game crops its art with it. */
const SPRITE_BOUNDS: Record<string, [number, number, number, number]> = take('SPRITE_BOUNDS');
const TYPES: Record<string, { fr: string; color: string }> = take('TYPES');
const TYPE_CHART = take('TYPE_CHART');
const CONFIG: Loose = evalLiteral(literalAfter(src, setter('CONFIG')), NS, { CHANGELOG, POKEDEX, MOVES });
applyPatches(CONFIG, POKEDEX, MOVES);
const STATUS = evalTable(src, NS, 'STATUS', { CONFIG, POKEDEX, MOVES });
// The game's runtime learnsets (pre-evolution moves merged, levels re-spread, patches applied). It mutates what it gets: pass copies.
// The same pass also edits EVOLUTIONS (e.g. Porygon's line becomes a family, not evolutions): keep its copy, the game uses it at runtime.
const RUNTIME_EVOLUTIONS: Record<string, RawEvolution[]> = structuredClone(EVOLUTIONS);
const LEARN = buildLearnsets(src, NS, { CONFIG, MOVES, STATUS, POKEDEX: structuredClone(POKEDEX), EVOLUTIONS: RUNTIME_EVOLUTIONS });
const version = /v(\d+(?:\.\d+)+)/.exec(CHANGELOG[0]?.title || '')?.[1] || '?';

// English names from the game's own translation file (window.I18N_DATA.en).
let EN: { pokemon: Record<number, string[]>; moves: Record<string, string>; items?: Record<string, string> } = { pokemon: {}, moves: {} };
/** The game's UI strings, French → English (window.I18N.en). */
let UI: Record<string, string> = {};
if (en) {
  const window: Loose = {};
  Function('window', en)(window);
  EN = window.I18N_DATA.en;
  UI = window.I18N?.en ?? {};
}

// ---- Full dump (CONFIG functions kept as source so a diff still shows changes) ----
const plain = JSON.parse(JSON.stringify(CONFIG, (k, v) => (typeof v === 'function' ? `ƒ ${v.toString()}` : v)));
const full = {
  build,
  version,
  extractedAt: new Date().toISOString(),
  pokedex: POKEDEX,
  moves: MOVES,
  evolutions: EVOLUTIONS,
  habitats: HABITATS,
  types: TYPES,
  typeChart: TYPE_CHART,
  config: plain,
  changelog: (await getNotes()) ?? CHANGELOG,
};
fs.writeFileSync(path.join(dataDir, 'game-latest.json'), JSON.stringify(full));

// ---- Slim file for the dashboard ----
// The game's runtime dex: its UNOWN, SPECIALS and FORMS modules push Unown letters, event Pokémon and every form
// (Megas from `a.KALOS.megas`, Rotom, Arceus plates…) into POKEDEX. We run them on a copy, in the bundle's order.
const KALOS = (evalLoose(literalAfter(src, setter('KALOS'))) as Loose) ?? {};
if (!KALOS.megas?.length) console.warn('No Mega forms found (a.KALOS.megas): Megas will be missing.');
const RT_DEX: Loose[] = structuredClone(POKEDEX);
const RT_EVOLUTIONS: Record<string, RawEvolution[]> = structuredClone(EVOLUTIONS);
const rtCtx = { CONFIG, POKEDEX: RT_DEX, MOVES, BASE_EXP: {}, EVOLUTIONS: RT_EVOLUTIONS, KALOS, TYPES };
evalTable(src, NS, 'UNOWN', rtCtx);
evalTable(src, NS, 'SPECIALS', rtCtx);
const FORMS = evalTable(src, NS, 'FORMS', rtCtx);
if (!FORMS?.LIST) console.warn('FORMS module not found: forms and Megas will be missing.');
/** FORMS entry id → its base species (the game's `FORMS.baseOf`). */
const formBase: Record<number, number> = Object.fromEntries(((FORMS?.LIST ?? []) as Loose[]).map((z) => [z.id, z.base]));
// Entries carry translation getters: keep plain fields.
const added: Loose[] = RT_DEX.slice(POKEDEX.length).map((p) =>
  Object.fromEntries(
    Object.keys(p)
      .filter((k) => !['name', 'genus', 'flavor'].includes(k))
      .map((k) => [k, p[k]]),
  ),
);
const tiers = computeTiers([...POKEDEX, ...(added as DexEntry[])], EVOLUTIONS, HABITATS, CONFIG.TIER_MIN, formBase);
const blacklist = new Set<string>(CONFIG.MOVE_BLACKLIST);
const power = movePowerOf(CONFIG, MOVES);
const maxLevel: number = CONFIG.MAX_LEVEL ?? 100;
const evolvesInto = new Set(
  Object.entries(EVOLUTIONS)
    .filter(([, l]) => l.some((e) => POKEDEX.some((p) => p.id === e.to)))
    .map(([f]) => +f),
);
const dexIds = new Set(POKEDEX.map((p) => p.id));
const usedMoves = new Set<string>();
const toSpecies = (p: RawSpecies, LEARN: Map<number, [number, string, number][]>, name = EN.pokemon[p.id]?.[0] ?? p.name) => {
  const seen = new Set<string>();
  const learn = (LEARN.get(p.id) ?? p.learn)
    .filter(([lv, m]) => lv <= maxLevel && MOVES[m] && !blacklist.has(m) && power(m) > 0 && !seen.has(m) && seen.add(m))
    .map(([lv, m]): [number, string] => [lv, m]);
  learn.forEach(([, m]) => usedMoves.add(m));
  // Status moves the battle engine can pick (`qo`): no power, listed in STATUS.MOVES. The game doesn't blacklist these.
  const seenSt = new Set<string>();
  const learnStatus = (LEARN.get(p.id) ?? p.learn)
    .filter(([lv, m]) => lv <= maxLevel && MOVES[m] && power(m) <= 0 && STATUS?.MOVES?.[m] && !seenSt.has(m) && seenSt.add(m))
    .map(([lv, m]): [number, string] => [lv, m]);
  learnStatus.forEach(([, m]) => usedMoves.add(m));
  // Evolutions as the game uses them at runtime (its family card reads the same table).
  const evo = (RUNTIME_EVOLUTIONS[p.id] ?? [])
    .filter((e) => dexIds.has(e.to))
    .map(({ to, level, item, party, weather }) => ({
      to,
      ...(level ? { level } : {}),
      ...(item ? { item } : {}),
      ...(party ? { party } : {}),
      ...(weather ? { weather } : {}),
      ...(CONFIG.TIME_EVOLUTIONS?.[to] ? { time: CONFIG.TIME_EVOLUTIONS[to] } : {}),
    }));
  return {
    id: p.id,
    name,
    nameFr: p.name,
    types: p.types,
    stats: p.stats,
    bst: Object.values(p.stats).reduce((a, b) => a + b, 0),
    legendary: !!p.legendary,
    mythical: !!p.mythical,
    baby: !!p.baby,
    region: regionOf(p.id),
    tier: tiers.get(p.id) ?? tiers.get((p as Loose).num) ?? 0,
    final: !evolvesInto.has(p.id),
    learn,
    ...(learnStatus.length ? { learnStatus } : {}),
    ...(evo.length ? { evo } : {}),
    ...(p.captureRate ? { capture: p.captureRate } : {}),
    ...(SPRITE_BOUNDS[`assets/pokemon/art/still/${p.id}.png`] ? { artBox: SPRITE_BOUNDS[`assets/pokemon/art/still/${p.id}.png`] } : {}),
  };
};
const species = POKEDEX.map((p) => toSpecies(p, LEARN));

// ---- Legend zones and Elite (the game's `LegendZones`, CONFIG.LEGEND_ZONE / ELITE / BOSS_STATUS) ----
// ---- Forms (Megas, Primals, Rotom, Arceus, Unown letters, event Pokémon…) ----
const formsSrc = literalAfter(src, setter('FORMS') + 'function()');
const SPECIALS: Loose[] = (() => {
  try {
    // The variable's minified name changes from build to build.
    const marker = /\.SPECIALS=function\(\)\{const [\w$]+=/.exec(src)?.[0] ?? setter('SPECIALS');
    return evalLoose(literalAfter(src, marker)) as Loose[];
  } catch {
    console.warn('SPECIALS not read: event Pokémon fall back to their base name.');
    return [];
  }
})();
const megaTag = new Map<number, string>(((KALOS.megas ?? []) as Loose[]).map((m) => [m.id, m.tag]));
const plateOf = new Map<number, string>(((FORMS?.LIST ?? []) as Loose[]).filter((z) => z.plate).map((z) => [z.id, z.plate]));
/** The form's English label: Mega, Mega X, Primal, a plate's type, or the game's own form name. */
function formLabel(p: Loose): string | undefined {
  if (p.mega) {
    const tag = megaTag.get(p.id) ?? 'M';
    return tag === 'P' ? 'Primal' : tag.length > 1 ? `Mega ${tag[1]}` : 'Mega';
  }
  if (plateOf.has(p.id)) return cap(plateOf.get(p.id)!);
  return p.form ? (UI[p.form] ?? p.form) : undefined;
}
/** The form's English name, as the game labels it. */
function formName(p: Loose): string {
  const base = p.num as number;
  const baseName = EN.pokemon[base]?.[0] ?? (POKEDEX.find((b) => b.id === base)?.name as string) ?? String(base);
  const sub = (k: string, v: Record<string, string>) => (UI[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
  if (p.mega) {
    const tag = megaTag.get(p.id) ?? 'M';
    if (tag === 'P') return sub('Primo-{name}', { name: baseName });
    return tag.length > 1 ? sub('Méga-{name} {xy}', { name: baseName, xy: tag[1] }) : sub('Méga-{name}', { name: baseName });
  }
  if (p.unique) {
    const sp = SPECIALS.find((x) => x.id === p.id);
    return sp?.name ?? (sp?.label ? (UI[sp.label] ?? sp.label) : baseName);
  }
  if (formBase[p.id] == null) return `${baseName} ${p.form ?? ''}`.trim(); // Unown letters
  // Full forms by their own name, others "Base (Form)".
  const full = new RegExp(`\\{id:${p.id},base:${base},[^}]*?full:!0`).test(formsSrc);
  const form = formLabel(p) ?? String(p.id);
  return full ? form : `${baseName} (${form})`;
}
// With FORMS: the builder asks it for a form's base species, whose line's moves the form inherits.
const FORM_LEARN = buildLearnsets(src, NS, {
  CONFIG,
  FORMS,
  MOVES,
  STATUS,
  POKEDEX: [...structuredClone(POKEDEX), ...structuredClone(added)],
  EVOLUTIONS: structuredClone(RT_EVOLUTIONS),
});
const sameStats = (a: Record<string, number>, b: Record<string, number>) => Object.keys(a).every((k) => a[k] === b[k]);
const forms = added.map((p) => {
  const base = POKEDEX.find((b) => b.id === p.num)!;
  const sp = toSpecies({ ...(p as RawSpecies), name: base?.name ?? String(p.num) }, FORM_LEARN, formName(p));
  const cosmetic =
    !p.mega && !p.unique && !!base && [...p.types].sort().join() === [...base.types].sort().join() && sameStats(p.stats, base.stats);
  return {
    ...sp,
    region: regionOf(p.num),
    base: p.num as number,
    ...(formLabel(p) ? { form: formLabel(p) } : {}),
    ...(p.mega ? { mega: true } : {}),
    ...(p.unique ? { unique: true } : {}),
    ...(cosmetic ? { cosmetic: true } : {}),
    ...(formRule(p.id) ? { rule: formRule(p.id) } : {}),
  };
});

/** How a form comes about, from its FORMS entry: female, hatch weather, plate, drive, season, egg form, one per family. */
function formRule(id: number): FormRule | undefined {
  const z = ((FORMS?.LIST ?? []) as Loose[]).find((x) => x.id === id);
  if (!z) return undefined;
  const r: FormRule = {
    ...(z.female ? { female: true } : {}),
    ...(z.weather ? { weather: z.weather } : {}),
    ...(z.plate ? { plate: z.plate } : {}),
    ...(z.drive ? { drive: z.drive } : {}),
    ...(z.season ? { season: z.season } : {}),
    ...(z.egg && z.egg !== id ? { egg: z.egg } : {}),
    ...(z.single ? { single: true } : {}),
  };
  return Object.keys(r).length ? r : undefined;
}

/** A legend zone's unlock condition as data, each part with its words, for checking against a save. */
function condOf(c: Loose | undefined): UnlockCond | undefined {
  if (!c || typeof c.kind !== 'string') return undefined;
  if (c.kind === 'all') {
    const list = (c.list as Loose[]).map(condOf).filter((x): x is UnlockCond => !!x);
    return list.length ? { kind: 'all', text: list.map((x) => x.text).join(' · '), list } : undefined;
  }
  const text = unlockOf(c);
  if (!text) return undefined;
  const keep = ['need', 'field', 'key', 'badge', 'region', 'ids', 'item', 'type', 'types', 'dex', 'zone', 'tier'];
  return {
    kind: c.kind,
    text,
    ...Object.fromEntries(keep.filter((k) => c[k] != null && typeof c[k] !== 'function').map((k) => [k, c[k]])),
  } as UnlockCond;
}

/** A legend zone's unlock condition in words, from the game's own texts; kinds we can't word are left out. */
function unlockOf(c: Loose | undefined): string | undefined {
  // Conditions bound to the module's locals come back as stubs (functions): skip them.
  if (!c || typeof c.kind !== 'string') return undefined;
  const typeNames = (ts: string[]) => ts.map((t) => cap(t)).join(' and ');
  const parts: (string | undefined)[] =
    c.kind === 'all'
      ? (c.list as Loose[]).map(unlockOf)
      : typeof c.text === 'string'
        ? [
            (UI[c.text] ?? c.text)
              .replace('{n}', typeof c.need === 'number' ? c.need.toLocaleString('en-US') : '')
              .replace(/\s+/g, ' ')
              .trim(),
          ]
        : c.kind === 'league'
          ? [`Win the ${cap(c.region)} League`]
          : c.kind === 'eggs'
            ? [`Hatch ${c.need} Eggs after the League`]
            : c.kind === 'count'
              ? [`Catch ${c.need} species of the region's dex`]
              : c.kind === 'dex'
                ? ["Complete the region's dex"]
                : c.kind === 'door'
                  ? ['Open the sealed door']
                  : c.kind === 'elite'
                    ? [`Beat ${POKEDEX.find((p) => p.id === c.zone)?.name ?? c.zone} at Elite ${['', 'I', 'II', 'III', 'IV', 'V'][c.tier]}`]
                    : c.kind === 'types'
                      ? [`Catch every ${typeNames(c.types)} Pokémon (No. ${c.dex[0]}–${c.dex[1]})`]
                      : c.kind === 'type'
                        ? [`Catch every ${cap(c.type)} Pokémon`]
                        : [];
  const out = parts.filter(Boolean).join(' · ');
  return out || undefined;
}

/**
 * Arceus Elite's knobs: HP and power per tier (I–V, then ✦) and their default multipliers [✦ HP, HP, ✦ power, power].
 * The server can send other multipliers each week (`hpx`).
 */
function trioKnobs(): { hpTier: number[]; powerTier: number[]; hpx: number[] } | null {
  // `{hp:…??hpx[…]*HP[tier],power:…*(hpx[…]??1)*POWER[tier]}`, in the knobs of the World Boss zone.
  const use = /trioHp\(\),[\w$]+=[^;]*?;return\{hp:[^{}]*?\*([\w$]+)\[[\w$]+\],power:[^{}]*?\*([\w$]+)\[[\w$]+\]\}/.exec(src);
  if (!use) return null;
  /** The number list last bound to a minified name in `text`. */
  const list = (text: string, v: string): number[] | undefined => {
    const m = [...text.matchAll(new RegExp(`[,;\\s]${v.replace(/\$/g, '\\$')}=(\\[[\\d.,]+\\])`, 'g'))].at(-1);
    return m ? (evalLoose(m[1]) as number[]) : undefined;
  };
  const before = src.slice(Math.max(0, use.index - 5000), use.index);
  const hpTier = list(before, use[1]),
    powerTier = list(before, use[2]);
  // The World Boss module's own multipliers, used when the server sends none (`second?.hpx||kt`).
  const own = /second\?\.hpx\|\|([\w$]+)/.exec(src);
  const hpx = own ? list(src.slice(Math.max(0, own.index - 2000), own.index + 2000), own[1]) : undefined;
  if (hpTier?.length !== 6 || powerTier?.length !== 6 || hpx?.length !== 4) return null;
  return { hpTier, powerTier, hpx };
}

function legendRules(): NonNullable<GameData['rules']['legend']> {
  const ret = literalAfter(src, setter('LegendZones'));
  const name = (key: string) => new RegExp(`[{,]${key}:([\\w$]+)`).exec(ret)?.[1];
  const at = src.indexOf(setter('LegendZones'));
  /** The literal a minified name is bound to, searching back from the module's export. */
  const bound = (key: string): Loose | undefined => {
    const v = name(key);
    if (!v) return undefined;
    const re = new RegExp(`[,;{]${v.replace('$', '\\$')}=(?=[\\[{])`, 'g');
    let last = -1;
    for (let m; (m = re.exec(src)) && m.index < at;) last = m.index + m[0].length;
    if (last < 0 || at - last > 200_000) return undefined;
    // Conditions the list names by a local (`cond:{kind:"all",list:[…,ae]}`): put their literal in place.
    const binds = new Map<string, string>();
    const bre = /[,;]([\w$]+)=(\{kind:"[^"]+"[^{}]*\})/g;
    const before = src.slice(Math.max(0, last - 200_000), last);
    for (let m; (m = bre.exec(before));) binds.set(m[1], m[2]);
    const text = literalAfter(src, '', last)
      .replace(/(?<=[[,:])([\w$]+)(?=[,\]}])/g, (x: string) => binds.get(x) ?? x)
      // Values read from the config (`need:a.CONFIG.CELLS.need`): put them in too.
      .replace(new RegExp(`(?<![\\w$.])${NS.read.replace(/\$/g, '\\$')}\\.CONFIG((?:\\.\\w+)+)`, 'g'), (x: string, path: string) => {
        const v = path
          .slice(1)
          .split('.')
          .reduce((o: Loose, k: string) => o?.[k], CONFIG);
        return v === undefined || typeof v === 'function' ? x : JSON.stringify(v);
      });
    return evalLoose(text);
  };
  const zones = (bound('ZONES') as Loose[] | undefined) ?? [];
  const roam = (bound('ROAM_ZONES') as Loose[] | undefined) ?? [];
  const adj: Loose = bound('ELITE_ADJ') ?? {};
  const chroma: Loose = bound('ELITE_CHROMA') ?? {};
  const tips: Loose = bound('ELITE_TIPS') ?? {};
  // The Legendary Mega Raid's bosses (`MEGA_ZONES`): legend zones run on the Elite engine, with their own tips.
  const megaZones = ((bound('MEGA_ZONES') as Loose[] | undefined) ?? []).filter((z) => z.mega);
  for (const z of megaZones) if (Array.isArray(z.tips)) tips[z.id] ??= z.tips;
  const E = CONFIG.ELITE;
  const zoneOut = (z: Loose) => ({
    id: z.id as number,
    name: UI[z.zone] ?? z.zone,
    ...(z.title ? { title: UI[z.title] ?? z.title } : {}),
    region: z.region,
    level: z.level ?? 100,
    hp: z.hp,
    power: z.power,
    ...(z.forms ? { forms: z.forms, formKnobs: z.formKnobs ?? {} } : {}),
    ...(z.burst ? { burst: z.burst } : {}),
    ...(z.counter ? { counter: z.counter } : {}),
    // `weather` set (null = none) is fixed; left out, the arena follows the live weather unless indoors.
    ...('weather' in z ? { weather: z.weather } : {}),
    ...(z.weatherDamage ? { weatherDamage: z.weatherDamage } : {}),
    bg: z.bg,
    ...(z.when ? { when: z.when } : {}),
    ...(z.moon ? { moon: z.moon } : {}),
    ...(z.at ? { at: UI[z.at] ?? z.at } : {}),
    ...(unlockOf(z.cond) ? { unlock: unlockOf(z.cond) } : {}),
    ...(condOf(z.cond) ? { cond: condOf(z.cond) } : {}),
    ...(Array.isArray(z.dex) ? { dex: z.dex as [number, number] } : {}),
    ...(z.badge ? { badge: z.badge as string } : {}),
    ...(z.roam ? { roam: true } : {}),
    ...(z.noElite ? { noElite: true } : {}),
    ...(z.elite ? { elite: z.elite } : {}),
    ...(z.mega ? { mega: true, base: z.base as number } : {}),
  });
  const all = [...zones, ...roam, ...megaZones].filter((z) => typeof z.id === 'number');
  const out = all.filter((z) => !z.wb).map(zoneOut);
  // Arceus Elite (`wb` zone): three types in turn, with its own knobs, so it stays out of the normal zone list.
  const wbAt = src.search(/\{id:\d+,wb:!0,/);
  const wb: Loose = wbAt < 0 ? null : evalLoose(literalAfter(src, '', wbAt));
  const trio = wb ? trioKnobs() : null;
  const ids = new Set<number>(out.flatMap((z) => [z.id, ...(z.forms ?? [])]));
  for (const t of Object.values(tips) as number[][]) t.forEach((id) => ids.add(id));
  const missing = new Set([...ids].filter((id) => !dexIds.has(id)));
  const bossForms = forms.filter((f) => missing.has(f.id));
  for (const z of out) if (z.burst && MOVES[z.burst]) usedMoves.add(z.burst);
  return {
    zones: out,
    forms: bossForms,
    eliteAdj: adj,
    eliteChroma: chroma,
    eliteTips: tips,
    LEGEND_ZONE: CONFIG.LEGEND_ZONE,
    ELITE: {
      OVER: E.OVER,
      TIERS: E.TIERS,
      HURT: E.HURT,
      RESIST: E.RESIST,
      BASE: E.BASE,
      HP: E.HP,
      POWER: E.POWER,
      LEGENDS: E.LEGENDS,
      REWARDS: E.REWARDS,
      CHROMA_CATCH: E.CHROMA?.CATCH ?? 0,
      ...(E.CHROMA?.STAT != null ? { CHROMA_STAT: E.CHROMA.STAT } : {}),
    },
    ...(wb && trio ? { arceus: { zone: zoneOut(wb), ...trio } } : {}),
    ...(CONFIG.LEGEND_PITY ? { LEGEND_PITY: CONFIG.LEGEND_PITY } : {}),
    MEGA_RAID: { REWARDS: CONFIG.MEGA_RAID?.REWARDS ?? {}, ...(CONFIG.MEGA_RAID?.PITY ? { PITY: CONFIG.MEGA_RAID.PITY } : {}) },
    BOSS_STATUS: CONFIG.BOSS_STATUS,
    TEAM_SIZE: CONFIG.TEAM_SIZE,
    ENEMY_HP_PER_ALLY: CONFIG.ENEMY_HP_PER_ALLY,
    STATUS_SURE: CONFIG.STATUS_SURE,
    STATUS_TEAM: CONFIG.STATUS_TEAM,
    STATUS_PARA_COST: CONFIG.STATUS_PARA_COST,
    SHINY_STAT_BONUS: CONFIG.SHINY_STAT_BONUS,
    NIGHT_DAMAGE: CONFIG.NIGHT_DAMAGE ?? {},
    TEAM_APART: CONFIG.TEAM_APART ?? [],
  };
}
const legend = legendRules();
for (const id of CONFIG.BLOC_BOSS.BOSSES) for (const m of CONFIG.BLOC_BOSS.MOVES[id] ?? []) if (MOVES[m]) usedMoves.add(m);
/** The cap on a status chance (`STATUS.capOf`): signature moves and status moves 75, other damaging moves 30. */
const capOf = (k: string): number => (typeof STATUS?.capOf === 'function' ? STATUS.capOf(k) : MOVES[k]?.power ? 30 : 75);
const fxOf = (k: string): [string, number] | undefined => {
  const e = STATUS?.MOVES?.[k];
  if (!e) return undefined;
  // Status moves land with min(accuracy or table chance, cap) (`qo`); damaging ones with min(table chance, cap) (`effectOf`).
  return power(k) > 0 ? [e[0], Math.min(e[1], capOf(k))] : [e[0], Math.min(MOVES[k].acc || e[1], capOf(k))];
};
const moves = Object.fromEntries(
  [...usedMoves].map((k) => {
    const fx = fxOf(k);
    const st = power(k) <= 0;
    return [
      k,
      {
        // Judgment in Arceus Elite has one entry per type (`judgment-fire`), untranslated.
        name: EN.moves[k] ?? (k.startsWith('judgment-') ? EN.moves.judgment : undefined) ?? MOVES[k].name,
        type: MOVES[k].type,
        power: st ? 0 : Math.round(power(k) * 10) / 10,
        acc: st ? (fx?.[1] ?? 0) : Math.round(accuracyOf(CONFIG, MOVES, power(k), k) * 10) / 10,
        cat: st ? 'status' : MOVES[k].cat,
        ...(fx ? { fx } : {}),
      },
    ];
  }),
);
// ---- Underground foe pools (the game's `W`/`ce`) ----
const UG: Loose = CONFIG.UNDERGROUND;
const bstOf = (p: RawSpecies) => Object.values(p.stats).reduce((a, b) => a + b, 0);
/** Fully evolved within [lo, hi] (evolutions past hi don't count), non-legendary, non-baby, with a theme type. */
const foePool = (lo: number, hi: number, types: string[]) =>
  POKEDEX.filter(
    (p) =>
      p.id >= lo &&
      p.id <= hi &&
      !p.legendary &&
      !p.mythical &&
      !p.baby &&
      !(p as Loose).unique &&
      p.types.some((t) => types.includes(t)) &&
      !(RUNTIME_EVOLUTIONS[p.id] ?? []).some((e) => e.to <= hi && dexIds.has(e.to)),
  );
const DEX_BOUNDS = [151, 251, 386, 493, 649, 721];
const undergroundPools = (types: string[]) => {
  const guards = foePool(387, 493, types)
    .sort((a, b) => bstOf(b) - bstOf(a))
    .slice(0, UG.GUARD_POOL)
    .map((p) => p.id);
  const wild = Object.fromEntries(DEX_BOUNDS.map((hi) => [hi, foePool(1, hi, types).map((p) => p.id)]));
  return { guards, wild };
};

/** Fallback when the English file is missing (--bundle runs); the game's own English names otherwise. */
const THEME_NAMES: Record<string, string> = {
  flooded: 'Flooded',
  volcanic: 'Volcanic',
  crystal: 'Crystal',
  dark: 'Shadowy',
  ancient: 'Ancient',
  galleries: 'Tunnels',
  lush: 'Overgrown',
  industrial: 'Industrial',
  frozen: 'Frozen',
  ossuary: 'Boneyard',
  hideout: 'Hideout',
  meteor: 'Meteorite',
};

/** Pokéblock boss fight (`BlocBoss.plan`): a timed damage race, see packages/core/src/bloc.ts. */
function blocRules() {
  const B = CONFIG.BLOC_BOSS;
  const pick = (o: Loose) =>
    Object.fromEntries(
      ['TEAM', 'RIPOSTE_S', 'HIT_S', 'SPECIAL_S', 'SPECIAL_X', 'BOSS_S', 'SPREAD_X', 'LIKE', 'BST', 'HP_K', 'TEAM_K', 'BOSS_K'].map((k) => [
        k,
        o[k],
      ]),
    );
  return { ...pick(B), SPREAD: B.SPREAD ?? [], STEPS: B.STEPS, MULTI: B.MULTI, MORE: B.MORE ?? [] } as NonNullable<
    GameData['rules']['bloc']
  >;
}

/** Candy Factory (`CandyRun`): floor levels, ranks, strength, camps and the foe pool rule. */
function candyRules() {
  const C = CONFIG.CANDY_RUN;
  return {
    TEAM: C.TEAM,
    SIZE: C.SIZE,
    CURVE: C.CURVE,
    MORE: C.MORE ?? [],
    RANK_FROM: C.RANK_FROM,
    RANK_EVERY: C.RANK_EVERY,
    OVER_AFTER: C.OVER_AFTER,
    CAMP: C.CAMP,
    STEP: C.STEP,
    // Infinity (no daily cap since v0.6.242) doesn't survive JSON: leave it out.
    ...(Number.isFinite(C.SB_DAY) ? { SB_DAY: C.SB_DAY } : {}),
    K: C.K ?? 1,
    K2: C.K2 ?? 1,
    OVER_PAY: C.OVER_PAY ?? 0,
    SIZES: (C.SIZES as [number, string][]).map(([lv, k]): [number, string] => [Number.isFinite(lv) ? lv : 999, k]),
    SB_N: C.SB_N,
    SB_AT: C.SB_AT,
    SB_EVERY: C.SB_EVERY,
    ...(C.SB_SLOW != null ? { SB_SLOW: C.SB_SLOW, SB_SLOW_EVERY: C.SB_SLOW_EVERY } : {}),
  };
}

/** Battle Tower (`Tower`): floor levels, bosses, ranks, themes, who can climb, and the last dex number foes come from (`maxDex`). */
function towerRules() {
  const T = CONFIG.TOWER;
  const STORY: Loose = evalStory(src, NS);
  const open = (STORY.REGIONS as Loose[]).filter((r) => r.key && r.dex && !r.wip).map((r) => r.dex[1] as number);
  return {
    MARGIN: T.MARGIN,
    ABOVE: T.ABOVE,
    SIZE: T.SIZE,
    LEVEL_START: T.LEVEL_START,
    LEVEL_STEP: T.LEVEL_STEP,
    LEVEL_MAX: T.LEVEL_MAX,
    THEME_FLOORS: T.THEME_FLOORS,
    BOSS_EVERY: T.BOSS_EVERY,
    BOSS_LEVEL: T.BOSS_LEVEL,
    BOSS_TOP: T.BOSS_TOP,
    RANKS: T.RANKS,
    ...(T.SHINY ? { SHINY: T.SHINY } : {}),
    MAX_DEX: Math.min(T.MAX_DEX, Math.max(...open, 1)),
  };
}

/**
 * Shiny raids: the boss's level and strength (`St`), the team sizes, and each region's boss pool. The server now
 * draws the bosses (`Cloud.raids.days`) from the whole region (`K`): the client's capture-rate and `RARE_OUT`
 * filters only apply to its offline fallback, and lanes have had Crobat, Beautifly or Staraptor. Only `NO_BOSS`
 * stays out.
 */
/** The Day Care: eggs, points and supports (CONFIG.PENSION). Shops, art and interactions are left out. */
function dayCareRules() {
  const P = CONFIG.PENSION as Loose;
  return {
    candyMin: P.CANDY_MIN,
    shinyMult: P.SHINY_CANDY_MULT,
    eggMin: P.EGG_MIN,
    hatchMin: P.HATCH_MIN,
    offlineH: P.OFFLINE_MS / 3_600_000,
    places: { slots: P.SLOTS, eggs: P.INCUBATOR, support: P.SUPPORT ?? 0 },
    points: { xp: P.POINTS?.xp ?? 0, berry: P.POINTS?.berry ?? 0, egg: P.POINTS?.egg ?? 0 },
    levels: P.LEVELS ?? [],
    berries: Object.fromEntries(Object.entries(P.BERRIES as Record<string, Loose>).map(([k, v]) => [k, v.minutes])),
    shinyBerry: P.SHINY_BERRY,
    shinyBerryMult: P.SHINY_BERRY_MULT,
    shinyRate: P.SHINY_RATE,
    parentRate: P.SHINY_PARENT_RATE,
    noEgg: P.NO_EGG ?? [],
    questEgg: P.QUEST_EGG ?? [],
    lays: Object.keys(P.LAYS ?? {}).map(Number),
    supports: P.SUPPORTS ?? {},
  };
}

function raidRules() {
  const R = CONFIG.RAID;
  const out = new Set<number>(R.NO_BOSS ?? []);
  const pools: Record<string, number[]> = {};
  for (const p of POKEDEX) {
    if (p.legendary || p.mythical || out.has(p.id)) continue;
    (pools[regionOf(p.id)] ??= []).push(p.id);
  }
  return {
    LEVEL: R.LEVEL,
    MINE: R.MINE,
    ALLIES: R.ALLIES,
    BOSS: R.BOSS,
    WEATHER_BOOST: R.WEATHER_BOOST,
    ENEMY_HP_PER_ALLY: CONFIG.ENEMY_HP_PER_ALLY,
    TEAM_SIZE: CONFIG.TEAM_SIZE,
    weather: Object.fromEntries(
      Object.entries(R.PLACES as Record<string, Loose>)
        .filter(([, v]) => v.weather)
        .map(([k, v]) => [k, v.weather]),
    ),
    weatherDamage: Object.fromEntries(Object.entries(CONFIG.WEATHER.TYPES as Record<string, Loose>).map(([k, v]) => [k, v.damage ?? {}])),
    pools,
  };
}
/**
 * Where each Pokémon lives, for the AFK Farming hunt list: every chapter's wild routes (HABITATS, keyed like the game's
 * `J`: "name|area+area"), as a % per weather or time condition (the game's `Qa`: a condition overrides base weights),
 * plus statics, gifts and eggs. Daily spots are listed with every zone they can pick: which one is today's is a draw we
 * never compute.
 */
/**
 * Money a chapter's lap pays before the save-dependent multipliers (the game's battle-end payout): expected trainer money
 * (30 × the foe team's top level), League trainers apart (×1.8 / ×0.5 later), and the leaders' base rewards.
 * Trainer levels mirror the game: a route's pool levels (step `lv`, else its areas' encounter levels, else the chapter
 * band) plus 0–1, capped at the ace; team size 1 + 0…min(2, ⌊chapters into the region / 2⌋ + 1) unless `tsize`.
 */
const BASE_EXP: Record<string, number> = take('BASE_EXP');
/**
 * The game's XP for one KO, before the team member's multipliers: low-level bonus (×3 at Lv2 down to ×1 at Lv10),
 * `⌊0.8·L^2.4 + 10⌋ / XP_WINS_PER_LEVEL` (levelXp: no region growth segments in this build), √(baseExp / 60), ×1.5 trainer.
 */
const koXp = (L: number, sp: number, trainer: boolean) => {
  const low = CONFIG.XP_LOW;
  const m = low && L < low.BELOW ? 1 + (low.MAX - 1) * Math.min(1, (low.BELOW - L) / (low.BELOW - 2)) : 1;
  return ((m * Math.floor(0.8 * L ** 2.4 + 10)) / CONFIG.XP_WINS_PER_LEVEL) * sp * (trainer ? 1.5 : 1);
};
/** √(baseExp / ref) of a species (the game's `BASE_EXP`, `XP_BASE_REF` when missing). */
const spOf = (id: number) => Math.sqrt((BASE_EXP[id] || CONFIG.XP_BASE_REF) / CONFIG.XP_BASE_REF);

/** `spawnsOf`: a route step's wild species and shares, for trainers whose area has no encounter table in the bundle. */
function chapterMoney(
  STORY: Loose,
  ENC: Record<string, [number, number, number, number, string][]>,
  ci: number,
  spawnsOf: (s: Loose) => [number, number][] = () => [],
) {
  const c = STORY.CHAPTERS[ci];
  const per = CONFIG.TRAINER_MONEY(1) as number;
  const ace: number | null = STORY.aceOf(ci);
  const cap = Math.min(CONFIG.MAX_LEVEL, ace == null ? CONFIG.MAX_LEVEL : ace + (c.capMargin ?? CONFIG.LEVEL_CAP_MARGIN ?? 0));
  const [bLo, bHi] = (CONFIG.TRAINER_LEVEL_BONUS ?? [0, 0]) as [number, number];
  const region = STORY.regionOf(ci).key;
  const intoRegion = ci - STORY.firstChapterOf(region);
  /** Level distribution of one pool draw: [level, weight][]. */
  const pool = (s: Loose): Map<number, number> => {
    const d = new Map<number, number>();
    const add = (lo: number, hi: number, w: number) => {
      for (let l = lo; l <= hi; l++) d.set(l, (d.get(l) ?? 0) + w / (hi - lo + 1));
    };
    if (Array.isArray(s.lv)) add(s.lv[0], s.lv[1], 1);
    else
      for (const a of s.areas ?? [])
        for (const e of ENC[a] ?? []) if (!/gift|static|only-one|roam/.test(e[4]) && e[2] < 100) add(e[1], e[2], e[3] || 1);
    if (!d.size) {
      const b = STORY.bandOf(ci) as [number, number] | null;
      if (b) add(b[0], b[1], 1);
    }
    return d;
  };
  /** Expected top level of a k-mon team drawn from `d`, each +bonus, capped. */
  const topLevel = (d: Map<number, number>, sizes: number[]): number => {
    const tot = [...d.values()].reduce((a, b) => a + b, 0) || 1;
    const one = new Map<number, number>();
    for (const [l, w] of d)
      for (let b = bLo; b <= bHi; b++) {
        const x = Math.min(cap, l + b);
        one.set(x, (one.get(x) ?? 0) + w / tot / (bHi - bLo + 1));
      }
    const lv = [...one.keys()].sort((a, b) => a - b);
    let e = 0;
    for (const k of sizes) {
      let F = 0,
        prev = 0;
      for (const l of lv) {
        F += one.get(l)!;
        const Fk = F ** k;
        e += (l * (Fk - prev)) / sizes.length;
        prev = Fk;
      }
    }
    return e;
  };
  let trainers = 0,
    league = 0,
    gymTrainers = 0,
    items = 0,
    xp = 0,
    kos = 0,
    leaderXp = 0,
    leaderKos = 0;
  /** Foe sample for sims: [id, level, KOs a lap]; `ids` weighted, the top 4 kept. */
  const foes: [number, number, number][] = [];
  /** League and gym trainers: no species in the data (drawn at runtime from the leader's type): [level, KOs]. */
  const typeless: [number, number][] = [];
  const addFoes = (ids: [number, number][], level: number, n: number) => {
    const top = [...ids].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const w = top.reduce((a, x) => a + x[1], 0);
    if (!w || !n) return;
    for (const [id, x] of top) foes.push([id, Math.round(level), Math.round(((n * x) / w) * 100) / 100]);
  };
  /** A step's area species with their weights. */
  const areaIds = (s: Loose): [number, number][] => {
    const m = new Map<number, number>();
    for (const a of s.areas ?? [])
      for (const e of ENC[a] ?? []) if (!/gift|static|only-one|roam/.test(e[4])) m.set(e[0], (m.get(e[0]) ?? 0) + (e[3] || 1));
    return [...m];
  };
  /** Mean level of a trainer Pokémon drawn from `d` (+level bonus, capped). */
  const meanLv = (d: Map<number, number>) => {
    const tot = [...d.values()].reduce((a, b) => a + b, 0) || 1;
    let e = 0;
    for (const [l, w] of d) for (let b = bLo; b <= bHi; b++) e += ((w / tot) * Math.min(cap, l + b)) / (bHi - bLo + 1);
    return e;
  };
  /** Mean √(baseExp/60) of a step's area species. */
  const spPool = (s: Loose) => {
    let w = 0,
      t = 0;
    for (const a of s.areas ?? [])
      for (const e of ENC[a] ?? [])
        if (!/gift|static|only-one|roam/.test(e[4])) {
          w += e[3] || 1;
          t += (e[3] || 1) * spOf(e[0]);
        }
    return w ? t / w : 1;
  };
  /** Mean XP of one trainer Pokémon drawn from `d` (+level bonus, capped). */
  const meanKo = (d: Map<number, number>, sp: number) => {
    const tot = [...d.values()].reduce((a, b) => a + b, 0) || 1;
    let e = 0;
    for (const [l, w] of d) for (let b = bLo; b <= bHi; b++) e += ((w / tot) * koXp(Math.min(cap, l + b), sp, true)) / (bHi - bLo + 1);
    return e;
  };
  const sizesDefault = () => {
    const m = Math.min(2, Math.floor(intoRegion / 2) + 1);
    return Array.from({ length: m + 1 }, (_, i) => 1 + i);
  };
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
  const gyms: ChapterMoney['gyms'] = [];
  for (const s of c.steps as Loose[]) {
    if (s.kind === 'route') {
      if (s.item) items++;
      if (!s.trainers) continue;
      if (c.league && ace != null) {
        // The route's trainers are the 4 League trainers, at the ace minus 6/5/4/3.
        league += (CONFIG.LEAGUE_TRAINERS.below as number[]).reduce((a: number, b: number) => a + per * (ace - b), 0);
        const LT = CONFIG.LEAGUE_TRAINERS;
        (LT.below as number[]).forEach((b, i) => {
          const n = LT.sizes[i] ?? 3;
          xp += n * koXp(Math.min(cap, ace - b), 1, true) * (LT.xp?.[region] ?? 1);
          kos += n;
          typeless.push([Math.min(cap, ace - b), n]);
        });
        continue;
      }
      const m = Math.min(2, Math.floor(intoRegion / 2) + 1);
      const sizes = Array.isArray(s.tsize)
        ? Array.from({ length: s.tsize[1] - s.tsize[0] + 1 }, (_, i) => s.tsize[0] + i)
        : Array.from({ length: m + 1 }, (_, i) => 1 + i);
      trainers += s.trainers * per * topLevel(pool(s), sizes);
      xp += s.trainers * mean(sizes) * meanKo(pool(s), spPool(s));
      kos += s.trainers * mean(sizes);
      const ids = areaIds(s);
      addFoes(ids.length ? ids : spawnsOf(s), meanLv(pool(s)), s.trainers * mean(sizes));
    } else if (s.kind === 'trainer') {
      const team: [number, number][] = s.teams?.[0] ?? s.team ?? [];
      if (!team.length) continue;
      const top = Math.max(...team.map((x) => x[1]));
      trainers += per * Math.min(cap, s.scale && ace != null ? ace - (s.below ?? 0) : top);
      for (const [id, lv] of team) {
        const L = Math.min(cap, s.scale && ace != null ? ace - (s.below ?? 0) : lv);
        xp += koXp(L, spOf(id), true);
        foes.push([id, L, 1]);
      }
      kos += team.length;
    } else if (s.kind === 'gym') {
      gyms.push({ key: `${ci}:${s.leader}`, ...(s.badge ? { badge: s.badge } : {}), reward: s.reward ?? 0 });
      // The game's own leader levels: the team scaled so its top Pokémon sits at the chapter's ace (`gymTeam`).
      // Leaders don't get the League XP factor (only League trainers' battles carry it).
      for (const [id, lv] of (s.team?.length ? STORY.gymTeam(ci, s) : []) as [number, number][]) {
        const x = koXp(lv, spOf(id), true);
        xp += x;
        leaderXp += x;
        foes.push([id, lv, 1]);
      }
      kos += (s.team ?? []).length;
      leaderKos += (s.team ?? []).length;
      const G = CONFIG.GYM_TRAINERS;
      const gAce = s.ace ?? (ace != null ? ace + (s.aceOffset || 0) : null);
      if (!s.badge || s.champion || c.league || gAce == null) continue;
      const nth = (STORY.chaptersOf(region) as number[]).filter(
        (x) => x <= ci && STORY.CHAPTERS[x].steps.some((y: Loose) => y.kind === 'gym' && y.badge),
      ).length;
      const n = G.counts[Math.min(nth, G.counts.length) - 1] ?? 0;
      for (let i = 0; i < n; i++) {
        const lv = gAce - G.below[Math.min(i, G.below.length - 1)];
        trainers += per * lv;
        // Their Pokémon are of the gym's type; team size as a route trainer's.
        xp += mean(sizesDefault()) * koXp(lv, 1, true);
        kos += mean(sizesDefault());
        typeless.push([lv, mean(sizesDefault())]);
      }
      gymTrainers += n;
    }
  }
  // Typeless trainers take the chapter's leaders' species (same type pools).
  const leaderIds = (c.steps as Loose[])
    .filter((x) => x.kind === 'gym')
    .flatMap((x) => ((x.team ?? []) as [number, number][]).map((t) => t[0]));
  for (const [lv, n] of typeless)
    if (leaderIds.length)
      addFoes(
        leaderIds.map((id) => [id, 1]),
        lv,
        n,
      );
  return [
    { trainers: Math.round(trainers), league, gymTrainers, gyms, items },
    { xp, kos, foes, leaderXp, leaderKos },
  ] as const;
}

function huntData(): HuntData {
  const STORY: Loose = evalStory(src, NS);
  const SCENES: Loose = evalLoose(literalAfter(src, setter('SCENES')) + '()');
  /** The game's `indoorNode`: no time of day or weather there. (Its area-name test is left to the scenes.) */
  const isIndoor = (s: Loose): boolean => {
    if (typeof s.indoor === 'boolean') return s.indoor;
    const scene = SCENES.resolve(s);
    return scene ? !!scene.indoor : /^(cave|gym|pokecenter)/.test(s.bg || '');
  };
  const HAB: Record<string, Loose> = HABITATS;
  const keyOf = (r: Loose): string | null =>
    r.habitat ? r.habitat : r.areas?.length ? `${r.name}|${r.areas.join('+')}` : r.species?.length ? `${r.name}|species` : null;
  const W = CONFIG.WEATHER;
  const spots: Loose[] = CONFIG.DAILY_SPOTS ?? [];
  const extras: Record<string, Loose> = CONFIG.ZONE_EXTRAS ?? {};
  const inZone = (zone: string, key: string) => key === zone || key.startsWith(zone + '|');
  const pct = (pool: Record<string, number>) => {
    const sum = Object.values(pool).reduce((a, b) => a + b, 0);
    return (id: string) => (sum > 0 && pool[id] > 0 ? Math.round((1000 * pool[id]) / sum) / 10 : 0);
  };
  const en = (s: unknown) => (typeof s === 'string' ? (UI[s] ?? s) : undefined);
  /** The game's WEATHER `ia`: a node's climate (its own, else its biome's), with the region's removals and weights. */
  const climateOf = (s: Loose, reg: RegionKey): Record<string, number> | null => {
    const base = (typeof s.climate === 'string' ? W.CLIMATES[s.climate] : s.climate) || W.CLIMATES[s.bg];
    const off: string[] | undefined = base && W.REGION_OFF?.[reg];
    const wt: Loose | undefined = base && W.REGION_WEIGHTS?.[reg];
    if (!off && !wt) return base ? { ...base } : null;
    const y: Record<string, number> = { ...base };
    for (const k of off ?? []) delete y[k];
    for (const m of [wt?.all, wt?.[s.bg]]) for (const [k, v] of Object.entries((m ?? {}) as Record<string, number>)) if (y[k]) y[k] *= v;
    return Object.keys(y).length ? y : null;
  };
  let region: RegionKey = 'kanto';
  const ENC: Record<string, [number, number, number, number, string][]> = JSON.parse(literalAfter(src, setter('ENCOUNTERS')));
  const chapters: HuntChapter[] = (STORY.CHAPTERS as Loose[]).map((c, ci) => {
    if (c.reg) region = c.reg;
    const routes: HuntRoute[] = [];
    const statics: HuntStatic[] = [];
    let wildOther = 0;
    // Trainer fights per lap: route trainers plus trainer and gym steps.
    let trainers = 0;
    for (const s of c.steps as Loose[])
      trainers += s.kind === 'route' ? (s.trainers ?? 0) : s.kind === 'trainer' || s.kind === 'gym' ? 1 : 0;
    // The chapter's weather roll is weighted by every outdoor route's climate (`B`: the raw `indoor` flag only).
    const sky: Record<string, number> = {};
    for (const s of c.steps as Loose[])
      if (s.kind === 'route' && !s.indoor) for (const [k, v] of Object.entries(climateOf(s, region) ?? {})) sky[k] = (sky[k] || 0) + v;
    for (const s of c.steps as Loose[]) {
      if (s.kind === 'route' && s.wild) {
        const key = keyOf(s);
        const hab = key ? HAB[key] : null;
        if (!hab) {
          wildOther += s.wild;
          continue;
        }
        const base: Record<string, number> = { ...(hab.base ?? {}) };
        for (const [zone, x] of Object.entries(extras)) if (key && inZone(zone, key)) Object.assign(base, x.pool);
        const quest: Record<string, string> = {};
        const conds: [string, Record<string, number>][] = [];
        for (const [k, v] of Object.entries(hab)) {
          if (k.startsWith('quest:')) for (const id of Object.keys(v)) quest[id] = k.slice(6);
          else if (k !== 'base' && k !== 'lv' && k !== 'allow') conds.push([k, { ...base, ...v }]);
        }
        const basePct = pct(base);
        const ids = new Set([...Object.keys(base), ...conds.flatMap(([, p]) => Object.keys(p))]);
        const spawns: HuntSpawn[] = [...ids].map((id) => {
          const when: Record<string, number> = {};
          for (const [k, p] of conds) {
            const v = pct(p)(id);
            if (v !== basePct(id)) when[k] = v;
          }
          return {
            id: +id,
            pct: basePct(id),
            ...(Object.keys(when).length ? { when } : {}),
            ...(quest[id] ? { quest: quest[id] } : {}),
          };
        });
        for (const spot of spots) {
          if (!key || !spot.zones.some((z: string) => inZone(z, key))) continue;
          const pool: Record<string, number> = spot.pool ?? { [spot.id]: 1 };
          const sum = Object.values(pool).reduce((a, b) => a + b, 0);
          for (const [id, w] of Object.entries(pool))
            spawns.push({
              id: +id,
              pct: Math.round((1000 * spot.share * w) / sum) / 10,
              daily: spot.zones.length,
              ...(spot.honey ? { honey: true } : {}),
            });
        }
        const safari = !!CONFIG.SAFARI_DAYS && !!key && inZone(CONFIG.SAFARI_DAYS.zone, key);
        routes.push({
          name: en(s.name)!,
          ...(isIndoor(s) ? { indoor: true } : climateOf(s, region) ? { sky: climateOf(s, region)! } : {}),
          ...(safari ? { safari: true } : {}),
          wild: s.wild,
          spawns: spawns.filter((x) => x.pct > 0 || x.when),
        });
      } else if (['static', 'gift', 'egg', 'trade'].includes(s.kind) && (s.id || s.gift?.choices)) {
        statics.push({
          kind: s.kind,
          name: en(s.name)!,
          ids: s.id ? [s.id] : s.gift.choices,
          ...(s.once ? { once: s.once } : s.gift?.key ? { once: s.gift.key } : {}),
          ...(s.night || s.atNight ? { time: 'night' as const } : s.day ? { time: 'day' as const } : {}),
          ...(s.skies ? { skies: s.skies } : {}),
          ...(s.chance ? { chance: s.chance } : {}),
          ...(s.caught ? { caught: s.caught } : {}),
          ...(s.need ? { need: en(s.need) } : {}),
        });
      }
    }
    // Wild XP: each route's wild fights, level uniform in its band (`lv` or the game's routeBand), species by spawn share.
    const [money, tx] = chapterMoney(STORY, ENC, ci, (st) =>
      (routes.find((r) => r.name === en(st.name))?.spawns ?? []).filter((x) => x.pct > 0).map((x): [number, number] => [x.id, x.pct]),
    );
    let wildXp = 0,
      wildKos = 0;
    const wildFoes: [number, number, number][] = [];
    const routeSteps = (c.steps as Loose[]).filter((x) => x.kind === 'route');
    if (!c.league)
      routeSteps.forEach((st, i) => {
        if (!st.wild) return;
        const band = (st.lv ?? STORY.routeBand(ci, i, routeSteps.length)) as [number, number] | null;
        if (!band) return;
        const built = routes.find((r) => r.name === en(st.name) && r.wild === st.wild);
        const sp = built
          ? (() => {
              const t = built.spawns.reduce((a, x) => a + x.pct, 0);
              return t ? built.spawns.reduce((a, x) => a + (x.pct / t) * spOf(x.id), 0) : 1;
            })()
          : 1;
        let e = 0;
        for (let l = band[0]; l <= band[1]; l++) e += koXp(Math.min(CONFIG.MAX_LEVEL, l), sp, false) / (band[1] - band[0] + 1);
        wildXp += st.wild * e;
        wildKos += st.wild;
        const ids: [number, number][] = built ? built.spawns.filter((x) => x.pct > 0).map((x) => [x.id, x.pct]) : [];
        const top = ids.sort((a, b) => b[1] - a[1]).slice(0, 4),
          w = top.reduce((a, x) => a + x[1], 0);
        for (const [id, x] of top) wildFoes.push([id, Math.round((band[0] + band[1]) / 2), Math.round(((st.wild * x) / w) * 100) / 100]);
      });
    return {
      name: en(c.name)!,
      ...(c.region ? { place: en(c.region) } : {}),
      region,
      ...(c.league ? { league: true } : {}),
      ...(Object.keys(sky).length ? { sky } : {}),
      ...(c.weather ? { weather: c.weather } : {}),
      ...(Array.isArray(c.lv) ? { lv: c.lv as [number, number] } : {}),
      ...(wildOther ? { wildOther } : {}),
      trainers,
      money,
      xp: {
        wild: Math.round(wildXp),
        trainers: Math.round(tx.xp),
        kos: Math.round((wildKos + tx.kos) * 10) / 10,
        ...(tx.leaderKos ? { leader: Math.round(tx.leaderXp), leaderKos: tx.leaderKos } : {}),
        foes: [...wildFoes, ...tx.foes],
      },
      routes,
      statics,
    };
  });
  return {
    chapters,
    weathers: Object.fromEntries(
      Object.entries(W.TYPES as Record<string, Loose>).map(([k, v]) => [k, { name: en(v.name)!, icon: v.icon }]),
    ),
    seasons: [
      { key: 'spring', name: 'Spring', icon: '🌸' },
      { key: 'summer', name: 'Summer', icon: '☀️' },
      { key: 'autumn', name: 'Autumn', icon: '🍂' },
      { key: 'winter', name: 'Winter', icon: '❄️' },
    ],
    safariTypes: CONFIG.SAFARI_DAYS?.types ?? [],
    sky: {
      chance: W.CHANCE,
      slotMs: W.SLOT_MS,
      translate: W.TRANSLATE ?? {},
      daylight: Object.entries(W.TYPES as Record<string, Loose>)
        .filter(([, v]) => v.daylight)
        .map(([k]) => k),
    },
    megaRaids: megaRaids(STORY),
    megaChapter: { event: CONFIG.MEGA_CHAPTER.EVENT, gem: CONFIG.MEGA_CHAPTER.GEM, shiny: CONFIG.MEGA_CHAPTER.SHINY },
    mega: megaSources(STORY),
    items: itemSources(STORY),
    ...(vivillonZones() ? { vivillon: vivillonZones() } : {}),
    ...(CONFIG.FURFROU_TRIMS ? { furfrou: CONFIG.FURFROU_TRIMS } : {}),
    raidForms: raidForms(),
    shiny: {
      rate: CONFIG.SHINY_RATE,
      captureBonus: CONFIG.CAPTURE_BONUS,
      captureMax: CONFIG.CAPTURE_MAX,
      stageOdds: CONFIG.STAGE_ODDS,
    },
    berries: {
      table: (STORY.ITEM_TABLE as [number, Loose][]).map(
        ([w, x]) => [w, x.money ? 'money' : x.stone ? 'stone' : x.item] as [number, string],
      ),
      badges: CONFIG.BERRY_BADGES,
      find: CONFIG.ITEM_EVENT_CHANCE,
      town: {
        everyMs: CONFIG.TOWN_EVENT.pickedMs,
        item:
          CONFIG.TOWN_EVENT.weights.item / Object.values(CONFIG.TOWN_EVENT.weights as Record<string, number>).reduce((a, b) => a + b, 0),
        weights: CONFIG.TOWN_EVENT.itemWeights,
      },
      buffs: Object.fromEntries(
        Object.entries(CONFIG.BUFF_BERRIES as Record<string, Loose>).map(([k, v]) => [
          k,
          { family: v.family, mult: v.mult, ...(v.only ? { only: v.only } : {}), ...(v.tier ? { tier: v.tier } : {}) },
        ]),
      ),
      buffMin: CONFIG.BUFF_MIN,
      buffStack: CONFIG.BUFF_STACK,
    },
    money: {
      gain: CONFIG.MONEY_GAIN,
      behind: CONFIG.BEHIND_MONEY,
      replay: CONFIG.LEADER_REPLAY_MONEY,
      league: CONFIG.LEAGUE_TRAINERS.money,
      leagueWon: CONFIG.LEAGUE_TRAINERS.moneyWon,
      leagueReward: CONFIG.LEAGUE_TRAINERS.reward,
      leagueReplay: CONFIG.LEAGUE_TRAINERS.replayMoney,
      lansat: CONFIG.BUFF_BERRIES['lansat-berry'].mult,
      wild: CONFIG.WILD_MONEY(50),
    },
  };
}

/** Every Mega Stone source of the game's `Mega` module (DROPS, SPOTS, RANK_GEMS, TOWER_GEM, NURSE…), geodes and adventure gifts. */
function megaSources(STORY: Loose): MegaSources {
  // Minified names change with each build: read them from the module's export object.
  // The export object holds SHINY_FIRST (not always first: build e60940d9f7 puts isNew… before it).
  const key = /return\{(?:[\w$]+:[\w$]+,)*SHINY_FIRST:/.exec(src);
  if (!key) throw new Error('Mega module not found (return{…SHINY_FIRST:…}).');
  const at = key.index;
  const body = src.slice(src.lastIndexOf(`${NS.read}.MEGA_GEMS||[]`, at), at);
  const names = Object.fromEntries(
    src
      .slice(at + 7, src.indexOf('}', at))
      .split(',')
      .map((kv) => kv.split(':')),
  ) as Record<string, string>;
  const esc = (v: string) => v.replace(/\$/g, '\\$');
  const value = (exp: string) => {
    const m = new RegExp(`[,{;\\s]${esc(names[exp])}=`).exec(body);
    if (!m) throw new Error(`Mega module: ${exp} not found.`);
    return m.index + m[0].length;
  };
  const lit = (exp: string): any => evalLoose(literalAfter(body, '', value(exp)));
  const num = (exp: string) => +/^[\d.e]+/.exec(body.slice(value(exp)))![0];
  const drops: Loose[] = lit('DROPS');
  const spots: Loose[] = lit('SPOTS');
  const rank: Record<string, string> = lit('RANK_GEMS');
  const tower: Loose = lit('TOWER_GEM');
  // Kangaskhan's egg species sits right before the NURSE constant.
  const eggSpecies = +new RegExp(`=(\\d+),${esc(names.NURSE)}=`).exec(body)![1];
  // Places are "region:Route name" (or a bare name, any region), as the game's `se` matches them.
  const chapters = STORY.CHAPTERS as Loose[];
  const regs: RegionKey[] = [];
  let reg: RegionKey = 'kanto';
  for (const c of chapters) regs.push((reg = c.reg ?? reg));
  const place = (p: string): MegaPlace => {
    const [r, name] = p.includes(':') ? (p.split(':') as [RegionKey, string]) : [undefined, p];
    const hits = chapters
      .map((c, i) => (c.steps as Loose[]).some((s) => s.name === name && (!r || regs[i] === r)) && i)
      .filter((i): i is number => typeof i === 'number');
    return { ...(r ? { region: r } : {}), name: UI[name] ?? name, chapters: hits };
  };
  const gifts: MegaSources['gifts'] = [];
  const gems = new Set((take('MEGA_GEMS') as Loose[]).map((g) => g.key));
  chapters.forEach((c, i) => {
    for (const s of c.steps as Loose[]) {
      if (s.kind !== 'gift') continue;
      const add = (items: unknown, starter?: number) => {
        const stones = ((items as string[]) ?? []).filter((k) => gems.has(k));
        if (stones.length) gifts.push({ stones, chapter: i, place: UI[s.name] ?? s.name, ...(starter ? { starter } : {}) });
      };
      if (!s.byStarter) add(s.gift?.items);
      else {
        const others = Object.entries(s.byStarter as Loose).filter(([k]) => /^\d+$/.test(k));
        const mine = new Set(others.map(([k]) => +k));
        // The default gift goes to the starter the variants don't name (Bulbasaur in Kalos).
        const def = [1, 4, 7].find((n) => !mine.has(n));
        add(s.gift?.items, def);
        for (const [k, v] of others) add((v as Loose).gift?.items, +k);
      }
    }
  });
  return {
    shinyFirst: num('SHINY_FIRST'),
    drops: drops.map((d) => ({
      stones: ([] as string[]).concat(d.gem),
      fam: d.fam,
      rate: d.rate,
      ...(d.when ? { when: d.when } : {}),
      ...(d.at ? { at: (d.at as string[]).map(place) } : {}),
    })),
    spots: spots.map((d) => ({
      stone: d.gem,
      team: d.team,
      rate: num('SPOT_RATE'),
      ...(d.when ? { when: d.when } : {}),
      at: place(d.at),
    })),
    spotGap: num('SPOT_GAP'),
    rank: Object.entries(rank).map(([id, stone]) => ({ stone, species: +id })),
    tower: { stone: tower.key, floor: tower.floor, shiny: tower.shiny },
    egg: { stone: 'kangaskhanite', species: eggSpecies },
    nurse: { stone: 'audinite', species: num('NURSE'), births: num('NURSE_EGGS') },
    geode: { stones: UG.MEGA_STONES?.KEYS ?? [], rate: UG.MEGA_STONES?.RATE ?? 0 },
    gifts,
    casino: casinoStone(),
    hints: stoneHints(),
  };
}

/** Where each evolution item comes from (the game's `UI.itemWhere`): first find on the path, shop, Elite tier, Underground. */
function itemSources(STORY: Loose): Record<string, ItemWhere> {
  const items = new Set<string>();
  for (const l of Object.values(RUNTIME_EVOLUTIONS)) for (const e of l) if (e.item) items.add(e.item);
  for (const z of (FORMS?.LIST ?? []) as Loose[]) for (const e of z.evo ?? []) if (e.item) items.add(e.item);
  const out: Record<string, ItemWhere> = {};
  const chapters = STORY.CHAPTERS as Loose[];
  for (const it of items) {
    const w: ItemWhere = {};
    chapters.some((c, i) =>
      (c.steps as Loose[]).some((st) => {
        const loot = st.loot?.[it];
        if (!((st.kind === 'find' && st.item === it) || loot != null || st.questFind?.item === it)) return false;
        const p = typeof loot === 'number' ? loot : loot?.p;
        w.find = {
          chapter: i,
          place: UI[st.name] ?? st.name,
          ...(p != null && p < 1 ? { p } : {}),
          ...(loot?.owns ? { owns: loot.owns } : {}),
          ...(loot?.team ? { team: loot.team } : {}),
          ...(loot?.day ? { day: true } : {}),
          ...(loot?.badge ? { badge: UI[loot.badge] ?? loot.badge } : {}),
          ...(st.loot ? { key: it } : st.once ? { key: st.once } : {}),
        };
        return true;
      }),
    );
    const shop = (CONFIG.SHOP as Loose[]).find((x) => x.id === it);
    if (shop?.price)
      w.shop = { price: shop.price, ...(shop.once ? { once: shop.once } : {}), ...(shop.region ? { region: shop.region } : {}) };
    const elite = CONFIG.ELITE?.ITEMS?.[it];
    if (elite) w.elite = { zone: elite[0], tier: elite[1] };
    const g = (UG.LOOT?.ITEMS as Loose[] | undefined)?.find((x) => x.guard && x.of?.includes(it));
    if (g) w.under = { floor: UG.LOOT.BANDS[g.w.findIndex((v: number) => v > 0)] };
    out[it] = w;
  }
  return out;
}

/** The World Boss (CONFIG.WORLDBOSS) and the team rules its auto team follows (one Mega, one per single-form family, TEAM_APART). */
function worldBossRules(): WorldBossRules {
  const W = CONFIG.WORLDBOSS;
  const singles = [...new Set(((FORMS?.LIST ?? []) as Loose[]).filter((z) => z.single).map((z) => z.base as number))];
  return {
    shieldDays: W.SHIELD_DAYS,
    captureH: W.CAPTURE_H,
    perDay: W.PER_DAY,
    team: W.TEAM,
    runS: W.RUN_S,
    ref: W.REF,
    runExp: W.RUN_EXP,
    minS: W.MIN_S,
    maxS: W.MAX_S,
    dps: W.DPS,
    spread: W.SPREAD,
    ...(W.TYPE_BONUS ? { typeBonus: W.TYPE_BONUS } : {}),
    unlock: W.UNLOCK,
    catch: W.CATCH,
    shinyStat: CONFIG.SHINY_STAT_BONUS,
    apart: CONFIG.TEAM_APART ?? [],
    singles,
  };
}

/** Shiny Raid bosses that come as special forms (the Raids module's `{666:[66604,66613]}`: Fancy and Poké Ball Vivillon). */
function raidForms(): Record<string, number[]> {
  const at = src.indexOf(setter('Raids') + 'function()');
  const body = src.slice(at, at + 20000);
  const m = /=(\{\d+:\[\d+(?:,\d+)*\](?:,\d+:\[\d+(?:,\d+)*\])*\}),[\w$]+=\([\w$]+,[\w$]+,[\w$]+=[\w$]+\(\)\)=>/.exec(body);
  return m ? (evalLoose(m[1]) as Record<string, number[]>) : {};
}

/** Vivillon patterns by time-zone region (the FORMS module's zone table), their odds, and the days before a move counts. */
function vivillonZones(): VivillonZones | undefined {
  const at = src.indexOf(setter('FORMS') + 'function()');
  const body = src.slice(at, src.indexOf(`}(),${NS.write}.`, at));
  const zones = [...body.matchAll(/\[\[((?:\[[\d,]+\],?){3})\],\/(.+?)\/,"(\w+)"\]/g)].map((m) => ({
    key: m[3],
    tiers: JSON.parse(`[${m[1]}]`) as number[][],
    tz: m[2],
  }));
  const tail = body.slice(body.indexOf('"eu"]]'));
  const odds = /\],[\w$]+=\[([\d.,]+)\],/.exec(tail)?.[1];
  const daysVar = /\(\w+\.at\|\|0\)>=([\w$]+)\*864e5/.exec(body)?.[1];
  const days = daysVar ? +(new RegExp(`[,;]${daysVar.replace(/\$/g, '\\$')}=(\\d+)`).exec(body)?.[1] ?? 0) : 0;
  return zones.length && odds ? { zones, odds: odds.split(',').map(Number), days } : undefined;
}

/** The Game Corner's top Mega prize (`item==="mega"?x.g||Yr`, Yr = "alakazite"). */
function casinoStone(): string[] {
  const name = /\.item==="mega"\?\w+\.g\|\|([\w$]+)/.exec(src)?.[1];
  const key = name && new RegExp(`[,\\s]${name.replace(/\$/g, '\\$')}="([\\w-]+)"`).exec(src)?.[1];
  return key ? [key] : [];
}

/** The slot machine's payout table: symbols, reels, lines and bets. Never how a spin is drawn. */
function slotRules(): SlotRules | undefined {
  const at = src.indexOf('={seven:{pay:');
  if (at < 0) return undefined;
  const body = src.slice(at, at + 40000);
  const table: Loose = evalLoose(literalAfter(body, '='));
  const reels = /=(\["seven [^\]]+\])\.map\(/.exec(body)?.[1];
  const lines = /=(\[\{id:1,rows:.+?\}\])/.exec(body)?.[1];
  const mults = /\?\.bet\|\|\d+,[\w$]+=(\[[\d,]+\])/.exec(body)?.[1];
  const pairs = [...body.matchAll(/\[0\]==="(\w+)"&&[\w$]+\[1\]==="\1"(?:\?|&&)[\w$]+\.push\(\{line:[\w$]+,pay:([\w$]+)/g)].map(
    ([, sym, name]): [string, number] => [sym, +(new RegExp(`[,;]${name.replace(/\$/g, '\\$')}=(\\d+)`).exec(body)?.[1] ?? NaN)],
  );
  const prices = new Set<number>(CONFIG.CASINOS.map((c: Loose) => c.bet));
  if (!reels || !lines || !mults || !pairs.length || pairs.some(([, n]) => Number.isNaN(n)) || prices.size !== 1) {
    console.warn('Slot machine payout table not recognised: left out.');
    return undefined;
  }
  return {
    price: [...prices][0],
    mults: JSON.parse(mults),
    reels: (JSON.parse(reels) as string[]).map((x) => x.split(' ')),
    pays: Object.fromEntries(Object.entries(table).map(([k, v]) => [k, (v as Loose).pay])),
    pairs: Object.fromEntries(pairs),
    lines: (evalLoose(lines) as Loose[]).map((l) => l.rows),
  };
}

/** The in-game hint of each Mega Stone (`venusaurite:()=>e("…")`), in English. */
function stoneHints(): Record<string, string> {
  const at = src.indexOf('venusaurite:()=>e(');
  if (at < 0) return {};
  const body = literalAfter(src, '', src.lastIndexOf('{', at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/"?([\w-]+)"?:\(\)=>e\("((?:[^"\\]|\\.)*)"\)/g)) out[m[1]] = UI[m[2]] ?? m[2];
  return out;
}

/** The Mega raids (`MegaChapters` RAIDS): where, under which weather, and their chapter index (matched like the game's `ia`). */
function megaRaids(STORY: Loose): MegaRaid[] {
  // Found by shape, not by its minified name (U until v0.6.231, H since v0.6.232): the first `=[{key:"…"` in the module.
  const at = src.indexOf(setter('MegaChapters'));
  const list: Loose[] = evalLoose(literalAfter(src, '=', src.indexOf('=[{key:"', at)));
  if (!Array.isArray(list) || !list.every((r) => r.key && r.mega)) throw new Error('Mega raids not found in MegaChapters');
  return list.map((r) => ({
    key: r.key,
    mega: r.mega,
    region: r.reg,
    chapter: (STORY.CHAPTERS as Loose[]).findIndex((c) => (c.reg || 'kanto') === r.reg && c.name === r.chapter),
    places: (r.at as string[]).map((n) => UI[n] ?? n),
    ...(r.when ? { when: r.when } : {}),
    ...(r.shiny ? { shiny: true } : {}),
    ...(r.gem ? { gem: r.gem } : {}),
    ...(r.trainer ? { trainer: UI[r.trainer] ?? r.trainer } : {}),
  }));
}

const slim: GameData = {
  version,
  build,
  extractedAt: full.extractedAt,
  hunt: huntData(),
  types: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, { name: cap(k), color: v.color }])),
  typeChart: TYPE_CHART,
  tiers: CONFIG.TIERS.map((t: Loose) => ({ key: t.key, label: UI[t.label] ?? cap(t.key), color: t.color })),
  species,
  forms,
  moves,
  itemNames: { ...EN.items },
  megaStones: Object.fromEntries((take('MEGA_GEMS') as Loose[]).map((g) => [g.key, Math.floor((g.mega - 70000) / 10)])),
  legendMegaStones: legendMegaStones(),
  rules: {
    ...(CONFIG.WORLDBOSS ? { worldBoss: worldBossRules() } : {}),
    rankStat: CONFIG.UNDERGROUND.RANK_STAT,
    rankMax: CONFIG.UNDERGROUND.RANK_MAX,
    shinyDexMax: CONFIG.SHINY_DEX?.MAX ?? 0.1,
    ...(CONFIG.ARCEUS_FORM_STAT ? { arceusStat: { form: CONFIG.ARCEUS_FORM_STAT, all: CONFIG.ARCEUS_ALL_STAT ?? 0 } } : {}),
    shinyDexSteps: CONFIG.SHINY_DEX?.STEPS ?? 1,
    // Quest Pokémon: out of the shiny dex (the game's shinyDexIds) and trade-locked. Shiny trades: NO_SHINY never.
    trade: {
      quest: CONFIG.ONLINE_TRADE?.QUEST ?? [],
      noShiny: CONFIG.ONLINE_TRADE?.NO_SHINY ?? [],
      wishMax: CONFIG.WORLD_TRADE?.WISH_MAX ?? 5,
    },
    // No stat bonus for theme-type Pokémon: removed in v0.4.82 ("+30% → none").
    themes: UG.THEMES.map((t: Loose) => ({
      key: t.key,
      name: UI[t.name] ?? THEME_NAMES[t.key] ?? t.name,
      types: t.types,
      ...undergroundPools(t.types),
    })),
    underground: {
      lv0: UG.LV0,
      step: UG.STEP,
      guardEvery: UG.GUARD_EVERY,
      guardMult: UG.GUARD_MULT,
      ranks: { from: UG.FOE_RANKS.FROM, every: UG.FOE_RANKS.EVERY, after: UG.FOE_RANKS.AFTER, max: UG.RANK_MAX },
      startFloors: UG.START_FLOORS,
      ...(UG.EXTRA_FIGHTS ? { extraFights: { from: UG.EXTRA_FIGHTS.FROM, to: UG.EXTRA_FIGHTS.TO, max: UG.EXTRA_FIGHTS.MAX } } : {}),
      startBonus: UG.START_BONUS ?? {},
      lootMult: UG.LOOT_MULT ?? 1,
      gemPrice: UG.GEM_PRICE ?? [],
      geodeUp: UG.GEODE_UP ?? [],
      loot: {
        bands: UG.LOOT.BANDS,
        shards: UG.LOOT.SHARDS,
        guardShards: UG.LOOT.GUARD_SHARDS,
        wallRolls: UG.LOOT.WALL_ROLLS,
        guardRolls: UG.LOOT.GUARD_ROLLS,
        items: UG.LOOT.ITEMS.map((i: Loose) => ({
          id: i.id,
          kind: i.kind,
          ...(i.tier != null ? { tier: i.tier } : {}),
          ...(i.guard ? { guard: true } : {}),
          w: i.w,
          ...(i.g ? { g: i.g } : {}), // v0.6.40: its own weights on guard rolls
        })),
      },
    },
    battle: {
      levelGap: CONFIG.LEVEL_GAP,
      rollMean: 0.925, // the game's own matchup estimate (`Tn`) uses the mean roll 0.925
      enemyDamage: CONFIG.ENEMY_DAMAGE,
      doubleChance: CONFIG.DOUBLE_CHANCE ?? 0,
      hpLevelMax: CONFIG.HP_LEVEL_MAX,
      hpLevelScale: CONFIG.HP_LEVEL_SCALE,
      hpBoost: CONFIG.HP_BOOST,
      powerIf: CONFIG.POWER_IF ?? {}, // v0.6.40: power by status or HP
      powerHp: CONFIG.POWER_HP ?? {},
      powerHpMean: CONFIG.POWER_HP_MEAN ?? 1,
    },
    status: {
      stat: CONFIG.STATUS_FX.STAT,
      dotTurns: CONFIG.STATUS_FX.DOT_TURNS,
      dotDiv: 8, // `eo`: max(1, floor(maxHp / 8)) outside boss fights
      boss: { hurt: CONFIG.BOSS_STATUS.HURT, dotTurns: CONFIG.BOSS_STATUS.DOT_TURNS }, // boss fights (`rageMax`): maxHp / HURT
      paraTurns: CONFIG.STATUS_FX.PARA_TURNS,
      moveChance: CONFIG.STATUS_MOVE_CHANCE,
      fullPara: CONFIG.FULL_PARA_CHANCE,
      thaw: CONFIG.THAW_CHANCE,
      confSelfHit: CONFIG.CONFUSION_SELF_HIT,
      resist: { step: CONFIG.STATUS_RESIST.STEP, floor: CONFIG.STATUS_RESIST.FLOOR, on: CONFIG.STATUS_RESIST.ON },
      immune: statusImmunities(), // STATUS module's type immunities
      critChance: CONFIG.CRIT_CHANCE,
      critMult: CONFIG.CRIT_MULT,
      stallRounds: CONFIG.STALL_ROUNDS,
      maxRounds: CONFIG.MAX_ROUNDS,
    },
    typeEffMin: CONFIG.TYPE_EFF_MIN ?? 0,
    typeEffMax: CONFIG.TYPE_EFF_MAX ?? 4,
    blocBosses: CONFIG.BLOC_BOSS.BOSSES.map((id: number) => ({ id, moves: CONFIG.BLOC_BOSS.MOVES[id] ?? [] })),
    xp: {
      levelGrowth: CONFIG.XP_LEVEL_GROWTH,
      growthFrom: CONFIG.XP_GROWTH_FROM,
      scale: CONFIG.XP_SCALE,
      rankXp: UG.RANK_XP,
      candyMult: CONFIG.EXP_CANDY_MULT,
      candies: Object.fromEntries(Object.entries(CONFIG.EXP_CANDIES as Record<string, Loose>).map(([k, v]) => [k, v.xp])),
      prices: Object.fromEntries(Object.entries(CONFIG.EXP_CANDIES as Record<string, Loose>).map(([k, v]) => [k, v.price])),
      actionMs: CONFIG.ACTION_MS,
      speedPace: CONFIG.SPEED_PACE ?? {},
      active: CONFIG.XP_ACTIVE_BONUS,
      buddy: CONFIG.BUDDY_XP_MULT,
      regionXp: { kanto: 1, ...CONFIG.REGION_XP },
    },
    dayCare: dayCareRules(),
    bloc: blocRules(),
    candy: candyRules(),
    tower: towerRules(),
    raid: raidRules(),
    slots: slotRules(),
    legend,
  },
};
// The game's English item list lacks the berries (their names are only in French): name them from their keys.
{
  const ber = slim.hunt?.berries;
  const keys = [...(ber?.table ?? []).map(([, k]) => k), ...Object.keys(ber?.buffs ?? {}), ...Object.keys(ber?.town.weights ?? {})];
  for (const k of keys)
    if (k.endsWith('-berry') && !slim.itemNames[k])
      slim.itemNames[k] = k
        .split('-')
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join(' ');
}
fs.writeFileSync(path.join(dataDir, 'web', 'game.json'), JSON.stringify(slim));
const count = (t: number) => species.filter((s) => s.tier === t).length;
console.log(
  `v${version} (${build}): ${species.length} species (common ${count(0)}, uncommon ${count(1)}, rare ${count(2)}, legendary ${count(3)}), ${Object.values(moves).filter((m) => m.power > 0).length} damaging and ${Object.values(moves).filter((m) => m.power <= 0).length} status moves → data/web/game.json`,
);
