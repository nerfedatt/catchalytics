// Pulls the reference grades of the old PokeCatch Scorer (https://github.com/Bobastic/PokeCatchScorer) into
// data/web/scorer.json for the "Scorer (Ref)" page. Its data stays local (data/ is git-ignored): it isn't ours to publish.
//
//   npm run scorer                                   # from the scorer's live page
//   npm run scorer -- ../PokeCatchScorer/docs/scores.js   # from a local copy
//
// The file is `window.SCORES = {…};`. It is parsed as JSON (Infinity mapped to 1e999), never executed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIVE = 'https://bobastic.github.io/PokeCatchScorer/scores.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const out = path.join(root, 'data', 'web', 'scorer.json');
const arg = process.argv[2];

const text = arg ? fs.readFileSync(path.resolve(arg), 'utf8') : await (await fetch(LIVE)).text();
const body = text
  .slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  .replace(/(?<=[:,[]\s*)(-?)Infinity\b/g, (_, sign: string) => `${sign}1e999`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const S: any = JSON.parse(body);

/** Grades rounded to 0.1: the page only shows whole numbers. */
const r1 = (a?: number[]) => a?.map((v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : v));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const grades = (m: any) => ({ o: r1(m.o), d: r1(m.d), s: r1(m.s) });

const slim = {
  source: arg ? path.basename(arg) : LIVE,
  built: S.built,
  version: S.version,
  pulledAt: new Date().toISOString(),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pokemon: S.pokemon.map((p: any) => ({ id: p.id, name: S.en?.[p.name] ?? p.name, dex: p.dex, types: p.types, rarity: p.rarity })),
  regions: S.regions,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  bosses: S.bosses.map((b: any) => ({ id: b.id, region: b.region, ...grades(b) })),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  biomes: S.biomes.map((b: any) => ({ id: b.id, name: b.name, types: b.types, best: b.best, teams: b.teams, ...grades(b) })),
  tower: { opponents: S.tower.opponents, ...grades(S.tower) },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  league: S.league.map((g: any) => ({ region: g.region, name: g.name, types: g.types, champion: g.champion, team: g.team, ...grades(g) })),
  chasm: {
    name: S.chasm.name,
    leader: S.chasm.leader,
    rank: S.chasm.rank,
    opponents: S.chasm.opponents,
    ...grades(S.chasm),
    /** Mean actions to clear one run, per Pokémon. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    actions: S.chasm.x.map((x: any) => Math.round(x[0])),
  },
  en: S.en,
};
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(slim));
console.log(
  `Scorer ${S.version} (built ${S.built}): ${slim.pokemon.length} Pokémon, ${slim.bosses.length} bosses, ${slim.biomes.length} biomes, ${slim.league.length} trainers → data/web/scorer.json`,
);
