// @ts-nocheck: legacy script built on the old PokeCatchScorer output. It will be replaced by @pokecatch/core scoring, not typed.
// Ad-hoc planner for tonight: underground teams vs alternatives, affordable rank-ups, trade targets.
// Usage: npm run tonight   (reads the latest save read-only; needs ../PokeCatchScorer/docs/scores.js next to the repo and private/.cache-evolutions.json)
import fs from 'node:fs';
import { loadLatestSave } from './save.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
import { loadScorer, statMult, personalGrade } from './grades.ts';

const { latest } = loadLatestSave();
const d = latest.save;
const { S, byDex } = loadScorer(path.join(root, '..', 'PokeCatchScorer', 'docs', 'scores.js'));
const EVO = JSON.parse(fs.readFileSync(path.join(root, 'private', '.cache-evolutions.json'), 'utf8'));
const prev = {};
for (const [from, list] of Object.entries(EVO)) for (const e of list) prev[e.to] = +from;
const baseOf = (id) => {
  let x = id;
  while (prev[x]) x = prev[x];
  return x;
};
const final = (id) => !EVO[id]?.length;

const TIER = { common: 0, uncommon: 1, rare: 2, legendary: 3 };
const gems = d.under?.gems || {};
const busy = new Set((d.pension?.mons || []).map((x) => x.mon.uid));
const box = d.mons
  .filter((m) => !busy.has(m.uid) && byDex.has(m.id))
  .map((m) => {
    const i = byDex.get(m.id),
      sp = S.pokemon[i];
    return { m, i, sp, mult: statMult(m, sp) };
  });
const nm = (b) => `${b.m.shiny ? '✨' : ''}${S.en[b.sp.name] || b.sp.name} L${b.m.level}${b.m.rank ? ' R' + b.m.rank : ''}`;
const biome = (id) => S.biomes.find((x) => x.id === id);
const mean = (list) => ({
  o: S.pokemon.map((_, i) => list.reduce((a, m) => a + m.o[i], 0) / list.length),
  d: S.pokemon.map((_, i) => list.reduce((a, m) => a + m.d[i], 0) / list.length),
});
const BOSSES = mean(S.bosses),
  BIOMES = mean(S.biomes);
const overall = (b, mult = b.mult) =>
  (personalGrade(BOSSES, b.i, mult) + personalGrade(BIOMES, b.i, mult) + personalGrade(S.tower, b.i, mult)) / 3;

// 1. Underground: your teams vs the best of your box per bay
console.log('## Underground teams (personal biome grade, rank among your box)\n');
for (const k of [0, 1, 2]) {
  const th = d.under?.next?.[k];
  if (!th) continue;
  const g = (b) => personalGrade(biome(th), b.i, b.mult);
  const ranked = box.map((b) => ({ b, v: g(b) })).sort((x, y) => y.v - x.v);
  const pos = (uid) => ranked.findIndex((x) => x.b.m.uid === uid) + 1;
  const mine = (d.eventTeams?.[`under:${k}`] || []).map((u) => ranked.find((x) => x.b.m.uid === u)).filter(Boolean);
  console.log(`Bay ${k + 1} ${th}: ` + mine.map((x) => `${nm(x.b)} ${x.v.toFixed(0)} (#${pos(x.b.m.uid)})`).join(', '));
  console.log(
    '  top of box: ' +
      ranked
        .slice(0, 8)
        .map((x) => `${nm(x.b)} ${x.v.toFixed(0)}`)
        .join(', '),
  );
}

// 2. Rank-ups you can pay for now (must be Lv100; cost = next rank in gems of its rarity, any of its types)
console.log('\n## Affordable rank-ups (strongest first)\n');
const rows = [];
for (const b of box) {
  const r = b.m.rank || 0;
  if (r >= 5 || (b.m.level || 0) < 100) continue;
  const tier = TIER[b.sp.rarity];
  if (tier === undefined) continue;
  const types = b.sp.types.map((t) => t.toLowerCase());
  const have = types.reduce((a, t) => a + (gems[`${t}:${tier}`] || 0), 0),
    cost = r + 1;
  if (have < cost) continue;
  rows.push({ b, cost, have, types, tier, now: overall(b), next: overall(b, b.mult * 1.15) });
}
rows.sort((x, y) => y.now - x.now);
for (const x of rows.slice(0, 20))
  console.log(
    `${nm(x.b).padEnd(26)} ${x.b.sp.rarity.padEnd(9)} R${x.b.m.rank || 0}→R${(x.b.m.rank || 0) + 1}: ${x.cost} ${x.types.join('/')} gems (have ${x.have})  overall ${x.now.toFixed(0)} → ${x.next.toFixed(0)}`,
  );

// 3. Trade targets: uncommon final forms, strongest first, with your uncommon gems for their types and market supply
console.log('\n## Uncommon final forms you could build (overall grade at rank 0, shiny, Lv100)\n');
const sp = Object.entries(latest.storage)
  .filter(([k]) => /^pokecatch-trades-sp-[0-9a-f-]{36}$/.test(k))
  .map(([, v]) => JSON.parse(v))
  .sort((a, b) => b.at - a.at)[0];
const listings = new Map((sp?.species || []).map((r) => [`${r[0]}:${r[1]}`, r[2]]));
const ownShiny = new Set(d.mons.filter((m) => m.shiny).map((m) => baseOf(m.id)));
const ALL = S.pokemon.map((p, i) => ({ p, i })).filter(({ p }) => p.rarity === 'uncommon' && p.dex < 1000 && final(p.dex));
const cand = ALL.map(({ p, i }) => {
  const b = { i, sp: p, m: { level: 100, rank: 0, shiny: true } };
  b.mult = statMult(b.m, p);
  const types = p.types.map((t) => t.toLowerCase());
  const g = types.reduce((a, t) => a + (gems[`${t}:1`] || 0), 0),
    base = baseOf(p.dex);
  return { p, v: overall(b), g, base, own: ownShiny.has(base), list: listings.get(`${base}:1`) ?? '?' };
})
  .sort((a, b) => b.v - a.v)
  .slice(0, 15);
for (const c of cand)
  console.log(
    `${(S.en[c.p.name] || c.p.name).padEnd(12)} ${c.p.types.join('/').padEnd(16)} overall ${c.v.toFixed(0)}  uncommon gems for its types: ${String(c.g).padStart(2)}/15  base #${c.base} shiny listings: ${c.list}  ${c.own ? '(you own a shiny of this family)' : ''}`,
  );
