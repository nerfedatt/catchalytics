// `npm run extract` (optionally `-- --bundle path/to/app.js`)
// Downloads the game's public static bundle (never the game API) and extracts its data tables.
// Writes data/game-latest.json (full tables, for us) and data/web/game.json (slim, for the dashboard).
// The data is the game's own; we only read it. Re-run after every game update.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeTiers } from '../../../packages/core/src/rarity.ts';
import { regionOf } from '../../../packages/core/src/regions.ts';
import type { GameData, Move, RawSpecies } from '../../../packages/core/src/types.ts';

/** The game's literals are only loosely shaped; we type what we read. */
type Loose = Record<string, any>;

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

/** Text of the balanced {...} or [...] literal that starts right after `marker`. */
function literalAfter(src: string, marker: string): string {
  let i = src.indexOf(marker);
  if (i < 0) throw new Error(`Marker not found: ${marker}`);
  i += marker.length;
  let depth = 0,
    quote: string | null = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === '\\') j++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('{[('.includes(c)) depth++;
    else if ('}])'.includes(c) && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error(`Unbalanced literal after ${marker}`);
}

// The literals are plain data (CONFIG has a few small arrow functions and getters); evaluating them runs no game code.
// `a` stands in for the game namespace that a few CONFIG getters read (e.g. VERSION reads a.CHANGELOG).
const evalLiteral = (text: string, a: Loose = {}): any => Function('a', `"use strict"; return (${text});`)(a);

const { build, src, en } = await getBundles();
const take = (name: string): any => evalLiteral(literalAfter(src, `a.${name}=`));
const CHANGELOG = take('CHANGELOG');
const POKEDEX: RawSpecies[] = take('POKEDEX');
const MOVES: Record<string, Move> = take('MOVES');
const EVOLUTIONS: Record<string, { to: number }[]> = take('EVOLUTIONS');
const HABITATS = take('HABITATS');
const TYPES: Record<string, { fr: string; color: string }> = take('TYPES');
const TYPE_CHART = take('TYPE_CHART');
const CONFIG: Loose = evalLiteral(literalAfter(src, 'a.CONFIG='), { CHANGELOG, POKEDEX, MOVES });
const version = /v(\d+(?:\.\d+)+)/.exec(CHANGELOG[0]?.title || '')?.[1] || '?';

// English names from the game's own translation file (window.I18N_DATA.en).
let EN: { pokemon: Record<number, string[]>; moves: Record<string, string> } = { pokemon: {}, moves: {} };
if (en) {
  const window: Loose = {};
  Function('window', en)(window);
  EN = window.I18N_DATA.en;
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
  changelog: CHANGELOG,
};
fs.writeFileSync(path.join(dataDir, 'game-latest.json'), JSON.stringify(full));

// ---- Slim file for the dashboard ----
const tiers = computeTiers(POKEDEX, EVOLUTIONS, HABITATS, CONFIG.TIER_MIN);
const blacklist = new Set<string>(CONFIG.MOVE_BLACKLIST);
const power = (key: string): number => CONFIG.MOVE_POWER_OVERRIDES?.[key] ?? MOVES[key]?.power ?? 0;
const evolvesInto = new Set(
  Object.entries(EVOLUTIONS)
    .filter(([, l]) => l.some((e) => POKEDEX.some((p) => p.id === e.to)))
    .map(([f]) => +f),
);
const usedMoves = new Set<string>();
const species = POKEDEX.map((p) => {
  const moves = [...new Set(p.learn.filter(([lv, m]) => lv <= 100 && MOVES[m] && !blacklist.has(m) && power(m) > 0).map(([, m]) => m))];
  moves.forEach((m) => usedMoves.add(m));
  return {
    id: p.id,
    name: EN.pokemon[p.id]?.[0] ?? p.name,
    nameFr: p.name,
    types: p.types,
    stats: p.stats,
    bst: Object.values(p.stats).reduce((a, b) => a + b, 0),
    legendary: !!p.legendary,
    mythical: !!p.mythical,
    baby: !!p.baby,
    region: regionOf(p.id),
    tier: tiers.get(p.id) ?? 0,
    final: !evolvesInto.has(p.id),
    moves,
  };
});
const moves = Object.fromEntries(
  [...usedMoves].map((k) => [
    k,
    { name: EN.moves[k] ?? MOVES[k].name, type: MOVES[k].type, power: power(k), acc: MOVES[k].acc ?? 100, cat: MOVES[k].cat },
  ]),
);
const THEME_NAMES: Record<string, string> = {
  flooded: 'Flooded',
  volcanic: 'Volcanic',
  crystal: 'Crystal',
  dark: 'Dark',
  ancient: 'Ancient',
  galleries: 'Tunnels',
};
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const slim: GameData = {
  version,
  build,
  extractedAt: full.extractedAt,
  types: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, { name: cap(k), color: v.color }])),
  typeChart: TYPE_CHART,
  tiers: CONFIG.TIERS.map((t: Loose) => ({ key: t.key, label: cap(t.key), color: t.color })),
  species,
  moves,
  rules: {
    rankStat: CONFIG.UNDERGROUND.RANK_STAT,
    rankMax: CONFIG.UNDERGROUND.RANK_MAX,
    themeBonus: 0.3, // changelog: theme-type Pokémon get +30% stats in the Underground
    shinyDexMax: CONFIG.SHINY_DEX?.MAX ?? 0.1,
    shinyDexSteps: CONFIG.SHINY_DEX?.STEPS ?? 1,
    themes: CONFIG.UNDERGROUND.THEMES.map((t: Loose) => ({ key: t.key, name: THEME_NAMES[t.key] ?? t.name, types: t.types })),
    blocBosses: CONFIG.BLOC_BOSS.BOSSES.map((id: number) => ({ id, moves: CONFIG.BLOC_BOSS.MOVES[id] ?? [] })),
  },
};
fs.writeFileSync(path.join(dataDir, 'web', 'game.json'), JSON.stringify(slim));
const count = (t: number) => species.filter((s) => s.tier === t).length;
console.log(
  `v${version} (${build}): ${species.length} species (common ${count(0)}, uncommon ${count(1)}, rare ${count(2)}, legendary ${count(3)}), ${Object.keys(moves).length} damaging moves → data/web/game.json`,
);
