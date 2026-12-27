// @ts-nocheck: legacy script built on the old PokeCatchScorer output. It will be replaced by @pokecatch/core scoring, not typed.
// `npm run today -- [--raid 633] [--candy ghost] [--scorer path/to/scores.js]`
// Reads your latest save (read-only), then writes reports/today-YYYY-MM-DD.md with what to do today.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLatestSave } from './save.ts';
import { loadScorer, statMult, personalGrade, raidMatchup } from './grades.ts';
import { eventPerDay, eventRunsToday } from '../../../packages/core/src/today.ts';
import { underTop } from '../../../packages/core/src/save.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split('--')
    .filter(Boolean)
    .map((s) => s.trim().split(/\s+/))
    .map(([k, v]) => [k, v ?? true]),
);
const scorerFile = args.scorer || path.join(here, '..', '..', '..', '..', 'PokeCatchScorer', 'docs', 'scores.js');

// ---- Game constants (from bundle app.55e31666b6.js; re-check after game updates) ----
const UNDER = { TEAM: 3, PER_DAY: 8, PER_BOUGHT: [1, 1, 2], SLOTS: 1 }; // Game: CONFIG.UNDERGROUND
const BUFF = { MIN: 60, STACK: 8 }; // Game: CONFIG.BUFF_MIN / BUFF_STACK
const BERRIES = {
  // Game: CONFIG.BUFF_BERRIES
  'starf-berry': ['shiny', 2],
  'golden-razz-berry': ['capture', 1.5],
  'razz-berry': ['capture', 1.25],
  'nanab-berry': ['rare', 2],
  'enigma-berry': ['dex', 3],
  'pinap-berry': ['xp', 1.25],
  'lansat-berry': ['money', 1.25],
  'rowap-berry': ['roam', 2],
};
const TOWER = { SIZE: 3, BP_FLOOR: 5, BP_BOSS: 20, EVERY: 10, BP_STEP: 15, EGGS: [80, 150, 200], FRAME: 90, GOLD: 100, TOP_FROM: 110 }; // Game: CONFIG.TOWER
const RAID_TEAM = 2;
const CANDY_TEAM = 6; // Game: CONFIG.CANDY_RUN.TEAM
const THEME_NAMES = {
  flooded: 'Flooded (Water/Grass/Electric)',
  volcanic: 'Volcanic (Fire/Rock/Ground)',
  crystal: 'Crystal (Ice/Psychic/Steel)',
  dark: 'Dark (Ghost/Dark/Poison)',
  ancient: 'Ancient (Dragon/Fighting)',
  galleries: 'Galleries (Normal/Bug/Flying)',
  lush: 'Overgrown (Grass/Bug/Fairy)',
  industrial: 'Industrial (Electric/Steel/Poison)',
  frozen: 'Frozen (Ice/Water/Flying)',
  ossuary: 'Boneyard (Ghost/Ground/Rock)',
  hideout: 'Hideout (Fighting/Dark/Normal)',
  meteor: 'Meteorite (Dragon/Fire/Psychic)',
};

// ---- Load ----
const { latest, all } = loadLatestSave();
const S0 = latest.save;
const { S, byDex } = loadScorer(scorerFile);
const now = Date.now();
const fmtT = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const inH = (t) => {
  const m = Math.round((t - now) / 60000);
  return m < 0 ? `expired ${-m} min ago` : m < 120 ? `in ${m} min` : `in ${(m / 60).toFixed(1)} h`;
};
const parisDay = (t = now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(t);
const today = parisDay();
const nameOf = (sp) => S.en[sp.name] || sp.name;

// ---- Box: owned Pokémon with species data, minus the busy ones ----
const busy = new Map();
for (const x of S0.pension?.mons || []) busy.set(x.mon.uid, 'Day Care');
if (S0.tradeOut?.mon?.uid) busy.set(S0.tradeOut.mon.uid, 'on trade');
for (const u of Object.keys(S0.under?.used || {})) busy.set(u, 'underground (used today)');
for (const sl of S0.under?.slots || [])
  for (const u of sl.team || sl.mons || []) busy.set(typeof u === 'string' ? u : u.uid, 'underground (running)');

const box = [];
for (const mon of S0.mons) {
  const i = byDex.get(mon.id);
  if (i === undefined) continue;
  const sp = S.pokemon[i];
  box.push({ mon, i, sp, mult: statMult(mon, sp), busy: busy.get(mon.uid) });
}
const free = box.filter((b) => !b.busy);
const label = (b) => `${b.mon.shiny ? '✨' : ''}${nameOf(b.sp)} (Lv${b.mon.level}${b.mon.rank ? ` R${b.mon.rank}` : ''})`;
const pick = (list, score, n, taken) =>
  list
    .filter((b) => !taken.has(b.mon.uid))
    .map((b) => ({ b, v: score(b) }))
    .sort((x, y) => y.v - x.v)
    .slice(0, n);

// ---- Tower ----
const towerScore = (b) => personalGrade(S.tower, b.i, b.mult);
const towerTeam = pick(free, towerScore, TOWER.SIZE, new Set());
const weekStart = (() => {
  const d = new Date(today + 'T00:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
})();
const towerPlayedThisWeek = Object.keys(S0.tower?.paid || {}).some((k) => k.startsWith(weekStart)) || S0.tower?.best?.week === weekStart;
const nextMondayParis = (() => {
  // next Monday 00:00 Europe/Paris, as a timestamp
  for (let h = 1; h <= 24 * 8; h++) {
    const t = now + h * 3600e3 - (now % 3600e3);
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(t);
    if (parts.find((p) => p.type === 'weekday').value === 'Mon' && parts.find((p) => p.type === 'hour').value === '00') return t;
  }
})();

// ---- Underground: today's bays (first wave). Planned AFTER the Tower, so the strongest go to both. ----
const extra = Math.min(S0.under?.extra || 0, 3);
const bays = UNDER.SLOTS + extra;
const runsToday = UNDER.PER_DAY + UNDER.PER_BOUGHT.slice(0, extra).reduce((a, b) => a + b, 0);
const runsLeft = Math.max(0, runsToday - (S0.under?.day === today ? S0.under?.sent || 0 : 0));
const biome = (id) => S.biomes.find((x) => x.id === id);
const taken = new Set();
const themes = Array.from({ length: bays }, (_, k) => S0.under?.next?.[k]).filter(Boolean);
const underTeams = themes.map(() => []);
for (let r = 0; r < UNDER.TEAM; r++)
  themes.forEach((th, k) => {
    // round-robin so no bay gets all the best picks
    const best = pick(free, (b) => personalGrade(biome(th), b.i, b.mult), 1, taken)[0];
    if (best) {
      underTeams[k].push(best);
      taken.add(best.b.mon.uid);
    }
  });
const followUps = themes.map((th) => pick(free, (b) => personalGrade(biome(th), b.i, b.mult), UNDER.TEAM * 2, taken));

// ---- Raid ----
const raidId = +(args.raid || 0) || null;
let raidTeam = [],
  raidBoss = null;
if (raidId && byDex.has(raidId)) {
  raidBoss = S.pokemon[byDex.get(raidId)];
  const scored = free.map((b) => ({ b, ...raidMatchup(S, b.sp, b.mult, raidBoss) }));
  const medSurv = scored.map((x) => x.survival).sort((a, b) => a - b)[Math.floor(scored.length / 2)];
  raidTeam = scored
    .filter((x) => x.survival >= medSurv)
    .sort((a, b) => b.offense - a.offense)
    .slice(0, 8);
}

// ---- Pokéblock boss (daily boss; seems not to occupy Pokémon, per player observation) ----
const blocId = +(args.bloc || 0) || null;
const BLOC_TEAM = S0.bloc?.last?.team?.length || 10;
let blocTeam = [],
  blocBoss = null;
if (blocId && byDex.has(blocId)) {
  blocBoss = S.pokemon[byDex.get(blocId)];
  const scored = free.map((b) => ({ b, ...raidMatchup(S, b.sp, b.mult, blocBoss) }));
  const medSurv = scored.map((x) => x.survival).sort((a, b) => a - b)[Math.floor(scored.length / 2)];
  blocTeam = scored
    .filter((x) => x.survival >= medSurv)
    .sort((a, b) => b.offense - a.offense)
    .slice(0, BLOC_TEAM);
}

// ---- Candy factory (needs today's type, shown on its screen) ----
let candyTeam = [];
const candyType = args.candy ? String(args.candy)[0].toUpperCase() + String(args.candy).slice(1).toLowerCase() : null;
if (candyType && S.chart[candyType]) {
  const foes = S.pokemon.filter((p) => p.types.includes(candyType) && p.dex < 1000);
  candyTeam = free
    .map((b) => {
      let lo = 0,
        ls = 0;
      for (const f of foes) {
        const m = raidMatchup(S, b.sp, b.mult, f);
        lo += Math.log(m.offense + 1e-9);
        ls += Math.log(Math.min(m.survival, 1e6) + 1e-9);
      }
      return { b, v: (lo + ls) / foes.length };
    })
    .sort((x, y) => y.v - x.v)
    .slice(0, CANDY_TEAM);
}

// ---- Berries ----
const dexDone = Object.keys(S0.dex || {}).filter((k) => +k <= 649).length;
const buffs = Object.entries(S0.buffs || {}).map(([fam, v]) => ({ fam, key: v.key, until: v.until }));

// ---- Report ----
const L = [];
const team = (arr) => arr.map((x) => label(x.b)).join(', ') || '—';
L.push(`# PokeCatch: today (${today}, Paris day)`, '');
L.push(
  `Save: ${latest.browser} "${latest.profile}", saved ${fmtT(latest.updatedAt)} (${Math.round((now - latest.updatedAt) / 60000)} min ago). Box: ${S0.mons.length} Pokémon, ${box.length - free.length} busy.`,
);
L.push(`Grades: PokeCatchScorer ${S.version} (data ${S.built}), adjusted for your level/shiny/rank. Tastes not applied yet.`, '');

L.push('## Status and timers', '');
L.push('| Thing | State |', '|---|---|');
L.push(
  `| Battle Tower (week of ${weekStart}) | ${towerPlayedThisWeek ? 'played this week' : '**not played this week**'}; week ends ${fmtT(nextMondayParis)} (${inH(nextMondayParis)}); last best: floor ${S0.tower?.best?.floor ?? '—'} |`,
);
L.push(
  `| Shiny raid | draw ${S0.raids?.reroll?.day === today ? `${S0.raids.reroll.from} → **${S0.raids.reroll.to}** (redraw used)` : 'not redrawn'}; won today: ${Object.keys(S0.raids?.done || {}).some((k) => k.endsWith(today)) ? 'yes' : '**no**'} |`,
);
// Runs a day: 1 + the event's MORE regions whose League is won (needs data/web/game.json from `npm run extract`).
const gameFile = path.join(here, '..', '..', '..', 'data', 'web', 'game.json');
const GAME = fs.existsSync(gameFile) ? JSON.parse(fs.readFileSync(gameFile, 'utf8')) : null;
const runsLine = (key) => {
  const n = eventRunsToday(S0, key, today);
  const per = GAME ? eventPerDay(GAME, S0, key) : 1;
  return `last played ${S0[key]?.played ?? '—'}; today ${n}/${per}${n >= per ? '' : ` → **${per - n} left**`}`;
};
L.push(`| Candy factory | ${runsLine('candy')}; best floor ${S0.candy?.best ?? '—'} |`);
L.push(`| Pokéblock boss | ${runsLine('bloc')} |`);
L.push(`| Underground | ${runsLeft}/${runsToday} runs left today, ${bays} bays at once, best floor ${underTop(S0) || '—'} |`);
L.push(
  `| Trade | ${S0.tradeOut ? `offering ${S0.tradeOut.mon?.shiny ? 'shiny ' : ''}#${S0.tradeOut.mon?.id} for #${S0.tradeOut.want}, expires ${fmtT(S0.tradeOut.expires)} (${inH(S0.tradeOut.expires)})` : 'none'} |`,
);
for (const e of S0.pension?.eggs || [])
  L.push(`| Day Care egg #${e.id}${e.pa?.shiny ? ' (shiny parent)' : ''} | hatches ${fmtT(e.hatchAt)} (${inH(e.hatchAt)}) |`);
L.push('');

L.push('## Berries', '');
L.push('| Buff | Berry | Ends | Stock |', '|---|---|---|---|');
for (const b of buffs) L.push(`| ${b.fam} | ${b.key} | ${fmtT(b.until)} (${inH(b.until)}) | ${S0.items?.[b.key] ?? 0} |`);
L.push('');
L.push(`- One berry = ${BUFF.MIN} min, stackable to ${BUFF.STACK} h. Buffs run on the clock, also while you do the Tower, candy or raid.`);
L.push(`- **Enigma (dex ×3)**: your dex is ${dexDone}/649${dexDone >= 649 ? ', so it has no effect now. Save them.' : '.'}`);
L.push(
  '- **Starf (shiny ×2), Golden Razz (capture ×1.5), Nanab (rare ×2)**: apply them right before an AFK farm session, stacked to cover it, not before the Tower/candy/raid.',
);
L.push('- **Rowap (roamers ×2)**: only worth it while roaming legendaries you still want are out.', '');

L.push('## Suggested order', '');
L.push('1. **Now:** Battle Tower (whole box, exclusive) + Pokéblock boss in the background.');
L.push('2. **After the Tower:** Candy factory (exclusive).');
L.push(
  '3. **After the candy run:** Underground waves with the strongest (background, occupies them) + Shiny raid with Pokémon *not* underground (it only needs enough power to win).',
);
L.push('4. **Then:** Main farm AFK, berries on.', '');
L.push('Teams below overlap on purpose: each step uses the strongest available at that time.', '');

L.push(`### 1. Battle Tower ${towerPlayedThisWeek ? '' : '— do it first, the week ends tonight'}`, '');
L.push(
  'Runs with your whole box, so there is no team to pick. Start it before sending anyone underground, so every Pokémon is available.',
  '',
);
L.push(
  `Rewards: ${TOWER.BP_FLOOR} BP/floor, ${TOWER.BP_BOSS} BP per boss floor (every ${TOWER.EVERY}), +${TOWER.BP_STEP} BP every ${TOWER.EVERY} floors, eggs at floors ${TOWER.EGGS.join('/')}, frame at ${TOWER.FRAME}, gold at ${TOWER.GOLD}, top bonus from ${TOWER.TOP_FROM}. You have ${S0.tower?.bp ?? 0} BP (Starf costs 325 in the BP shop).`,
  '',
);

L.push(`### 2. Underground (${bays} bays now, ${runsLeft} runs left today)`, '');
themes.forEach((th, k) => {
  L.push(`- Bay ${k + 1}: **${THEME_NAMES[th] || th}** → ${team(underTeams[k])}`);
  L.push(`  - next runs here: ${followUps[k].map((x) => label(x.b)).join(', ')}`);
});
L.push(
  '',
  'Not checked yet: the game team rules (one form per group like Kyurem/Arceus; Reshiram/Zekrom pairings). The teams above respect them today, but check before starting.',
  '',
);
L.push('A finished bay gets a new theme; re-run this report after each wave.', '');

L.push('### 3. Candy factory (team of 6)', '');
L.push(
  candyType
    ? `Today's type: ${candyType}. Team: **${team(candyTeam)}**`
    : "Open the Candy screen, read today's type, then run `npm run today -- --candy <type>`.",
  '',
);

L.push(`### Pokéblock boss${blocBoss ? `: ${nameOf(blocBoss)} (${blocBoss.types.join('/')})` : ''} (team of ${BLOC_TEAM}, background)`, '');
if (blocBoss) {
  L.push('| Pokémon | Best move | Offense | Survival |', '|---|---|---|---|');
  const o0 = blocTeam[0]?.offense || 1;
  for (const x of blocTeam) L.push(`| ${label(x.b)} | ${x.move} | ${((100 * x.offense) / o0).toFixed(0)} | ${x.survival.toFixed(1)} |`);
} else L.push('Pass the boss: `npm run today -- --bloc <dex number>`.');
L.push('');

L.push(`### 4. Shiny raid${raidBoss ? `: ${nameOf(raidBoss)} (${raidBoss.types.join('/')})` : ''}`, '');
if (raidBoss) {
  L.push(
    `Hardest hitters among your sturdier half (pick ${RAID_TEAM}; skip any still underground or in the Tower):`,
    '',
    '| Pokémon | Best move | Offense | Survival |',
    '|---|---|---|---|',
  );
  const o0 = raidTeam[0]?.offense || 1;
  for (const x of raidTeam) L.push(`| ${label(x.b)} | ${x.move} | ${((100 * x.offense) / o0).toFixed(0)} | ${x.survival.toFixed(1)} |`);
} else L.push("Pass today's boss: `npm run today -- --raid <dex number>`.");
L.push('');

L.push('### 5. Main farm (AFK)', '');
L.push(
  `Chapter ${S0.adv?.chapter}, capture ${S0.adv?.capture?.on ? 'on' : 'off'} (shiny: ${S0.adv?.capture?.shiny ? 'yes' : 'no'}, target: ${S0.adv?.capture?.target}). Re-apply Starf + Golden Razz + Nanab when you start, stacked for the AFK time.`,
  '',
);

L.push(
  '---',
  `Busy now: ${
    box
      .filter((b) => b.busy)
      .map((b) => `${label(b)} [${b.busy}]`)
      .join(', ') || 'none'
  }.`,
);
L.push(`Other saves seen: ${all.map((a) => `${a.browser}/${a.profile} ${new Date(a.updatedAt).toISOString()}`).join('; ')}.`);

const out = path.join(here, '..', '..', '..', 'private', 'reports', `today-${today}.md`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, L.join('\n'));
console.log(L.join('\n'));
console.log(`\n(written to ${out})`);
