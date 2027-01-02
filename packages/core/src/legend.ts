// Legend zone and Elite boss fights, ported from the game's Adventure module (`tn`, `Co`, `Er`, `Hn`, `Jn`, `Bn`,
// `Kn`, `Ns`, `Lo`, `zo`, `Ao`) and its setup (`wn` static node, `Qt`, `Qs`, `LegendZones.knobs` / `eliteKnobs`):
// - Your whole zone team (6) is on the field against one boss. Each round everyone acts by Speed (paralysis ×0.25).
// - Your Pokémon: a finishing move when one KOs at its minimum roll, else a status move 30% of the time when one
//   can land, else the move with the best expected damage. After each of your hits the boss's rage gauge fills by
//   6 / your standing Pokémon (v0.6.354; a paralysed boss blocks it 20% of the time): below the top it counters one random Pokémon at ×COUNTER, at the
//   top (RAGE) it fires its burst move at everyone at ×BURST, then the gauge empties.
// - The boss's own turn: one random Pokémon, with the same move logic, damage × its power.
// - Boss HP: battle HP × (1 + ENEMY_HP_PER_ALLY·5) × hp knob. HP_BOOST doesn't apply in legend zones.
// - Base fight: Lv100 boss with the zone's knobs, scaled by your team's aura: (mean of max(1, Lv/100·1.15^rank),
//   shinies count 1)^AURA, ×aura on HP and ×aura² on power.
// - Elite I–V: Lv100 boss at rank = tier, per-boss Elite knobs; your ranks above the tier count ×ELITE.OVER;
//   one legendary per team; statuses land ×ELITE.RESIST[tier], burn and poison hurt it maxHp/HURT[tier].
// - Elite ✦: tier V with the shiny boss (+15% stats since v0.6.40) and its ELITE_CHROMA knobs.
// - Arceus Elite (the World Boss's second raid): one HP bar per type of the week, in random order. The boss can't drop
//   below the end of a bar, and takes the next type there once the action is over; its rage move follows its type.
// - Boss statuses: sleep and freeze last at most LOCK_MAX of its actions (then LOCK_CD rounds of immunity), repeat
//   landings shorten them (FADE); burn and poison last 4 actions.
// - Stall: after 8 rounds without damage or 200 rounds, Elite is lost; a Base fight is won if your HP share is higher.
// We run it with our own random numbers, never the game's.
import { choiceMult, curesOn, hasShiftingPower, meanPower, powerMult, shifts } from './battle.ts';
import { statusRules, immuneTo, statusStat, TRI } from './status.ts';
import { battleStats, type StatContext } from './stats.ts';
import { teamApart, teamClassOf } from './forms.ts';
import { REGIONS } from './regions.ts';
import type { Matchup } from './scoring.ts';
import type { GameData, LegendRules, LegendZone, Species, StatKey, Stats, TypeKey } from './types.ts';

export const legendRules = (d: GameData): LegendRules => {
  if (!d.rules.legend) throw new Error('game.json has no legend zone rules: run `npm run extract`.');
  return d.rules.legend;
};

/** Elite tier: 0 is the Base fight, 1–5 Elite I–V, 6 Elite ✦ (the shiny boss, fought at tier V). */
export type LegendTier = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const CHROMA_TIER = 6;

/** A species or a boss form (forms aren't in `species`; the Mega raid bosses are Mega forms). */
export function legendSpecies(d: GameData, id: number): Species | undefined {
  return d.species.find((s) => s.id === id) ?? d.rules.legend?.forms.find((s) => s.id === id) ?? d.forms?.find((s) => s.id === id);
}

export const isLegend = (sp: Species) => sp.legendary || sp.mythical;

/**
 * The boss as a matchup for our ranking grade (`scoreIn` → `legendScore`): the real fight's boss (stats, rank, Elite
 * cap, counter and rage moves) and arena. `weather` defaults to the zone's fixed weather (none when it follows the
 * live weather). `foes` and `foeMoves` describe it for display: its types and the damaging moves it can use.
 */
export function legendMatchup(
  d: GameData,
  zone: LegendZone,
  foe: number,
  tier: LegendTier,
  env: { weather?: string | null; night?: boolean; trio?: number[]; hpx?: number[] } = {},
): Matchup | null {
  const sp = legendSpecies(d, foe);
  if (!sp) return null;
  const { trio, hpx } = env;
  const forms = (trio ?? []).flatMap((id) => legendSpecies(d, id) ?? []);
  const level = tier ? 100 : zone.level;
  const hits = (k: string | undefined): k is string => !!k && (d.moves[k]?.power ?? 0) > 0;
  const moves = new Set(sp.learn.filter(([lv, k]) => lv <= level && hits(k)).map(([, k]) => k));
  for (const k of [zone.counter, ...(forms.length ? forms : [sp]).map((f) => burstOf(d, zone, f))]) if (hits(k)) moves.add(k);
  const fixed = fixedWeather(zone);
  const weather = fixed !== undefined ? fixed : (env.weather ?? null);
  const night = !!env.night;
  // The defaults keep their old key (links to the Rankings page); higher tiers and a live weather or night add to it.
  const key = `legend:${foe}@${level}${tier > 1 ? `/t${tier}` : ''}${fixed === undefined && weather ? `~${weather}` : ''}${night ? '~night' : ''}${trio ? `+${trio.join('+')}` : ''}`;
  return {
    key,
    label: sp.name,
    group: 'legend',
    foes: forms.length ? forms.map((f) => f.types) : [sp.types],
    foeMoves: [...moves],
    legend: { zone: zone.id, foe, tier, weather, night, ...(trio ? { trio } : {}), ...(hpx ? { hpx } : {}) },
  };
}

/**
 * A Pokémon's grade score against a legend boss: the game's own value of it there (`counterParts`: expected damage ×
 * how long it lasts under the boss's hits, counters and rage move, plus burn and poison), but with the arena's weather
 * and night counted. Square-rooted like the other matchups' sqrt(offense × bulk).
 */
export function legendScore(
  d: GameData,
  fight: NonNullable<Matchup['legend']>,
  sp: Species,
  ctx: StatContext,
): { score: number; offense: number; bulk: number; bestMove: string | null } {
  let paper = graders.get(fight);
  if (paper?.d !== d) {
    const zone = legendZone(d, fight.zone);
    graders.set(fight, (paper = { d, of: zone ? paperScorer(d, { ...fight, zone }, true) : null }));
  }
  if (!paper.of) return { score: 0, offense: 0, bulk: 0, bestMove: null };
  const p = paper.of({ sp, ctx, shiny: false, key: '' });
  const worth = p.value + p.dot * (legendRules(d).STATUS_TEAM[0] ?? 0);
  return { score: Math.sqrt(Math.max(worth, 0)), offense: p.hit, bulk: p.lasts, bestMove: p.move };
}
/** The paper scorer of each fight graded so far. */
const graders = new WeakMap<object, { d: GameData; of: ((m: LegendMember) => CounterParts) | null }>();

/** A legend zone by its boss, Arceus Elite's included (it isn't in `zones`: three types in turn, its own knobs). */
export const legendZone = (d: GameData, id: number): LegendZone | undefined => {
  const L = d.rules.legend;
  return L?.zones.find((z) => z.id === id) ?? (L?.arceus?.zone.id === id ? L.arceus.zone : undefined);
};
const isTrioZone = (d: GameData, zone: LegendZone) => d.rules.legend?.arceus?.zone.id === zone.id;

/** The Arceus form of a type (493 itself for Normal). */
export const arceusForm = (d: GameData, type: TypeKey): number =>
  (d.forms ?? []).find((f) => f.base === 493 && f.rule?.plate === type)?.id ?? 493;

/** The game's 12 tips for Arceus Elite: each type's own list, taken in turn (the server can send others). */
export function arceusTips(d: GameData, trio: number[]): number[] {
  const lists = trio.map((id) => legendRules(d).eliteTips[id] ?? []);
  return [...new Set(Array.from({ length: 12 }, (_, i) => lists.map((l) => l[i])).flat())].filter(Boolean).slice(0, 12);
}

/** The boss's rage move: Arceus's takes its type. */
function burstOf(d: GameData, zone: LegendZone, sp: Species): string | undefined {
  const typed = isTrioZone(d, zone) ? `${zone.burst}-${sp.types[0]}` : '';
  return d.moves[typed] ? typed : zone.burst;
}

const zoneOrder = (z: LegendZone) => REGIONS.findIndex((r) => r.key === z.region);

/** Every legend zone's boss as a matchup (Elite level when it has Elite, else its Base fight), by region. No Mega raid bosses. */
export function legendMatchups(d: GameData): Matchup[] {
  return (d.rules.legend?.zones ?? [])
    .filter((z) => !z.mega)
    .sort((a, b) => zoneOrder(a) - zoneOrder(b))
    .flatMap((z) => legendMatchup(d, z, z.id, z.noElite ? 0 : 1) ?? []);
}

/**
 * Mega raid bosses as matchups (group `mega`): the Legendary Mega raid's (Tuesdays, Elite engine, rage move included),
 * scored on the real fight like the legend bosses (`legendScore`), then the chapter Mega raids' (`MegaChapters`): a duel
 * with the Mega at Lv100 (its stats and learnset) in the raid's weather. The raids' HP and damage knobs are shared by
 * every Pokémon, so they don't move the grade.
 */
export function megaRaidMatchups(d: GameData): Matchup[] {
  const legendary = (d.rules.legend?.zones ?? [])
    .filter((z) => z.mega)
    .sort((a, b) => zoneOrder(a) - zoneOrder(b))
    .flatMap((z) => {
      const m = legendMatchup(d, z, z.id, 1);
      return m ? [{ ...m, key: `mega:${z.id}`, group: 'mega' as const }] : [];
    });
  const chapter = (d.hunt?.megaRaids ?? []).flatMap((r): Matchup[] => {
    const sp = legendSpecies(d, r.mega);
    if (!sp) return [];
    const moves = [...new Set(sp.learn.filter(([lv, k]) => lv <= 100 && (d.moves[k]?.power ?? 0) > 0).map(([, k]) => k))];
    const foeMons = [{ id: r.mega, level: 100, rank: 0, statMult: 1, guard: false, weight: 1 }];
    const weather = r.when && d.rules.raid?.weatherDamage[r.when] ? { weather: r.when } : {};
    return [
      { key: `mega:${r.mega}`, label: sp.name, group: 'mega', foes: [sp.types], foeMoves: moves, foeMons, region: r.region, ...weather },
    ];
  });
  const seen = new Set<string>();
  return [...legendary, ...chapter].filter((m) => !seen.has(m.key) && !!seen.add(m.key));
}

/** The zone fight's knobs: [hp, power] multipliers (`knobs`, `eliteKnobs`). `hpx`: this week's own for Arceus Elite. */
export function legendKnobs(d: GameData, zone: LegendZone, foe: number, tier: LegendTier, hpx?: number[]): { hp: number; power: number } {
  const R = legendRules(d);
  // Without a tier it's the weekly catch fight, on the zone's own knobs.
  if (R.arceus && tier && isTrioZone(d, zone)) {
    const A = R.arceus,
      x = hpx ?? A.hpx,
      shiny = tier === CHROMA_TIER,
      k = shiny ? 5 : Math.max(tier, 1) - 1;
    return { hp: x[shiny ? 0 : 1] * A.hpTier[k], power: R.ELITE.BASE.power * (x[shiny ? 2 : 3] ?? 1) * A.powerTier[k] };
  }
  if (!tier) {
    const f = zone.formKnobs?.[foe] ?? {};
    return { hp: f.hp ?? zone.hp ?? R.LEGEND_ZONE.HP, power: f.power ?? zone.power ?? R.LEGEND_ZONE.POWER };
  }
  const t = Math.min(tier, 5);
  const E = R.ELITE;
  const o = zone.elite?.[t] ?? {};
  const [ah, ap] = (R.eliteAdj[foe] ?? R.eliteAdj[zone.id])?.[t - 1] ?? [1, 1];
  const [ch, cp] = tier === CHROMA_TIER ? (R.eliteChroma[foe] ?? R.eliteChroma[zone.id] ?? [1, 1]) : [1, 1];
  return { hp: o.hp ?? E.BASE.hp * ah * ch * (E.HP[t] ?? 1), power: o.power ?? E.BASE.power * ap * cp * (E.POWER[t] ?? 1) };
}

/** A Pokémon of yours as the zone fight sees it. */
export interface LegendMember {
  sp: Species;
  ctx: StatContext;
  shiny: boolean;
  /** Your own id for it (save uid). */
  key: string;
}

/** Your team's aura on a Base boss (`rankAura`): mean of max(1, Lv/100 · RANK_STAT^rank), shinies count 1, ^AURA. */
export function rankAura(d: GameData, team: LegendMember[]): number {
  const a = legendRules(d).LEGEND_ZONE.AURA || 0;
  if (!a || !team.length) return 1;
  const v = team.reduce((s, m) => s + (m.shiny ? 1 : Math.max(1, (Math.min(m.ctx.level, 100) / 100) * d.rules.rankStat ** m.ctx.rank)), 0);
  return (v / team.length) ** a;
}

/** Effective rank in Elite (`nn`): ranks above the tier count ×ELITE.OVER. */
export const eliteRank = (d: GameData, rank: number, tier: LegendTier): number => {
  const t = Math.min(tier, 5);
  return t && rank > t ? t + (rank - t) * legendRules(d).ELITE.OVER : rank;
};

/** What a fight needs to know about where it happens. */
export interface LegendSetup {
  zone: LegendZone;
  /** The boss species (the zone's id, or this week's form). */
  foe: number;
  tier: LegendTier;
  /** Arena weather (null: none). */
  weather: string | null;
  /** Night: ghost and dark moves ×NIGHT_DAMAGE. */
  night: boolean;
  /** Arceus Elite: the week's forms, fought one bar each in random order. */
  trio?: number[];
  /** Arceus Elite: the week's multipliers, when the server set them (else `ArceusElite.hpx`). */
  hpx?: number[];
}

/** The arena's weather when it's fixed; undefined when it follows the live weather. */
export const fixedWeather = (zone: LegendZone): string | null | undefined =>
  'weather' in zone ? (zone.weather ?? null) : /cave|gym/.test(zone.bg) ? null : undefined;

// ---- Fight units ----

/** What doesn't change about a fighter during a fight. Its hits are cached on your Pokémon's kit, for both directions. */
interface Kit {
  sp: Species;
  level: number;
  stats: Stats;
  maxHp: number;
  moves: Pick[];
  /** The ones whose power shifts with HP or status (indexes in `moves`). */
  shifting: number[];
  /** By boss form: this Pokémon against it, and it against this Pokémon. */
  pairs: Pair[];
}
interface Pair {
  out: (View | undefined)[];
  in: (View | undefined)[];
  /** Status moves that can work on the other side, the last learned first. */
  outStatus?: StatusMove[];
  inStatus?: StatusMove[];
}
interface StatusMove {
  key: string;
  status: string;
  chance: number;
}
/** One side hitting the other, with the statuses both have now (they change the stats it uses). */
interface View {
  /** Value of each of its moves for the move choice; NaN when the power shifts with HP or status. */
  worth: number[];
  /** Its best move among those that don't shift. */
  top: number;
  hits: Map<string, Hit>;
  /** Its moves by preference (most accurate, then strongest) with their minimum damage. */
  finishers?: { hit: Hit; min: number }[];
  counter?: Hit;
}
interface Hit {
  mv: Pick;
  eff: number;
  /** Damage before crit and roll; NaN when the power shifts. */
  base: number;
}

/** A fighter during one fight. */
interface Unit {
  kit: Kit;
  sp: Species;
  level: number;
  stats: Stats;
  maxHp: number;
  hp: number;
  boss: boolean;
  /** Index in the team (allies). */
  i: number;
  /** Boss: which of its forms it is now. */
  form: number;
  status: string | null;
  bit: number;
  sleep: number;
  confused: number;
  /** Boss: actions lost to sleep or freeze so far (`lost`), the current cap (`stCap`), immunity rounds (`lockCd`). */
  lost: number;
  stCap: number | null;
  lockCd: number;
  /** Missed its last attack: the next one can't miss (`Nn`). */
  missed: boolean;
}

const levelHp = (d: GameData, level: number) => Math.min(d.rules.battle.hpLevelMax, 1 + (d.rules.battle.hpLevelScale * level) / 100);
/** Battle HP in a legend zone: no HP_BOOST (`Ka`). */
const zoneHp = (d: GameData, statHp: number, level: number, mult = 1) => Math.floor(statHp * levelHp(d, level) * mult);

/** One of yours as it fights here: level, stats and battle HP. */
function allyStats(d: GameData, m: LegendMember, tier: LegendTier, zoneLevel: number): { level: number; stats: Stats; hp: number } {
  const level = Math.min(m.ctx.level, zoneLevel, 100);
  const stats = battleStats(m.sp.stats, { ...m.ctx, level, rank: eliteRank(d, m.ctx.rank, tier) }, d.rules.rankStat);
  return { level, stats, hp: zoneHp(d, stats.hp, level) };
}

function unitOf(kit: Kit, i: number, boss = false, form = 0): Unit {
  const { sp, level, stats, maxHp } = kit;
  return {
    kit,
    sp,
    level,
    stats,
    maxHp,
    hp: maxHp,
    boss,
    i,
    form,
    status: null,
    bit: 0,
    sleep: 0,
    confused: 0,
    lost: 0,
    stCap: null,
    lockCd: 0,
    missed: false,
  };
}

/** The boss as the game builds it, with its damage multiplier (`power`) and HP multiplier. */
export function legendBoss(
  d: GameData,
  setup: LegendSetup,
  team: LegendMember[],
): { sp: Species; level: number; rank: number; stats: Stats; maxHp: number; power: number; hpMult: number; aura: number } {
  const R = legendRules(d);
  const sp = legendSpecies(d, setup.foe);
  if (!sp) throw new Error(`Unknown boss ${setup.foe}`);
  const tier = setup.tier;
  const rank = Math.min(tier, 5);
  const level = tier ? 100 : setup.zone.level;
  const aura = tier ? 1 : rankAura(d, team);
  const k = legendKnobs(d, setup.zone, setup.foe, tier, setup.hpx);
  const shinyBonus = tier === CHROMA_TIER ? (R.ELITE.CHROMA_STAT ?? R.SHINY_STAT_BONUS) : 0;
  const stats = battleStats(sp.stats, { level, rank, shinyBonus }, d.rules.rankStat);
  const hpMult = (1 + R.ENEMY_HP_PER_ALLY * (R.TEAM_SIZE - 1)) * k.hp * aura;
  return { sp, level, rank, stats, maxHp: zoneHp(d, stats.hp, level, hpMult), power: k.power * aura ** 2, hpMult, aura };
}

// ---- Moves ----

interface Pick {
  key: string;
  type: TypeKey;
  cat: 'phys' | 'spec' | 'status';
  power: number;
  acc: number;
}

const pickOf = (d: GameData, key: string): Pick => {
  const m = d.moves[key];
  return { key, type: m.type, cat: m.cat, power: m.power, acc: m.acc };
};
const STRUGGLE: Pick = { key: 'struggle', type: 'normal', cat: 'phys', power: 50, acc: 100 };

const STATUS_ID: Record<string, number> = { burn: 1, poison: 2, paralysis: 3, sleep: 4, freeze: 5 };
const statusId = (s: string | null) => (s === null ? 0 : STATUS_ID[s]);

/** A team ready to fight: its units, the boss's HP and its damage multiplier (both follow the team's aura). */
export interface LegendCrew {
  kits: Kit[];
  bossHp: number;
  foeMult: number;
}

/** Where a fight happens. Keep one for many fights: it remembers what each Pokémon and the boss do to each other. */
export class LegendArena {
  readonly d: GameData;
  readonly setup: LegendSetup;
  readonly r;
  readonly R: LegendRules;
  readonly wx: Record<string, number>;
  readonly night: Record<string, number>;
  /** The boss, or one per form for Arceus Elite. */
  readonly bosses: Kit[];
  private readonly base;
  private readonly kits = new Map<LegendMember, Kit>();
  private readonly chart = new Map<TypeKey[], Record<string, number>>();
  private readonly rawChart = new Map<TypeKey[], Record<string, number>>();
  constructor(d: GameData, setup: LegendSetup) {
    this.d = d;
    this.setup = setup;
    this.r = statusRules(d);
    this.R = legendRules(d);
    this.wx = (setup.weather && (setup.zone.weatherDamage ?? d.rules.raid?.weatherDamage[setup.weather])) || {};
    this.night = setup.night ? this.R.NIGHT_DAMAGE : {};
    const b = (this.base = legendBoss(d, setup, []));
    const forms = (setup.trio ?? []).flatMap((id) => legendSpecies(d, id) ?? []);
    this.bosses = (forms.length ? forms : [b.sp]).map((sp) => this.make(sp, b.level, b.stats, b.maxHp));
  }
  private make(sp: Species, level: number, stats: Stats, maxHp: number): Kit {
    const moves = sp.learn.filter(([lv, k]) => lv <= level && (this.d.moves[k]?.power ?? 0) > 0).map(([, k]) => pickOf(this.d, k));
    const shifting = moves.flatMap((m, i) => (shifts(this.d, m.key) ? [i] : []));
    return { sp, level, stats, maxHp, moves, shifting, pairs: [] };
  }
  kit(m: LegendMember): Kit {
    let k = this.kits.get(m);
    if (!k) this.kits.set(m, (k = this.newKit(m)));
    return k;
  }
  /** A kit the arena doesn't keep. */
  newKit(m: LegendMember): Kit {
    const { level, stats, hp } = allyStats(this.d, m, this.setup.tier, this.setup.zone.level);
    return this.make(m.sp, level, stats, hp);
  }
  crew(team: LegendMember[]): LegendCrew {
    const { stats, level, hpMult, power } = this.base;
    const aura = this.setup.tier ? 1 : rankAura(this.d, team);
    return {
      kits: team.map((m) => this.kit(m)),
      bossHp: zoneHp(this.d, stats.hp, level, hpMult * aura),
      foeMult: (this.d.rules.battle.enemyDamage?.static ?? 1) * (power * aura ** 2),
    };
  }
  /** Weather and night multiplier on a move type (`WEATHER.damageMult`). */
  env(type: TypeKey): number {
    return (this.wx[type] ?? 1) * (this.night[type] ?? 1);
  }
  /** Type multiplier, clamped (`rn`) or raw (`rn(…, true)`). */
  rn(type: TypeKey, def: TypeKey[], raw = false): number {
    const chart = raw ? this.rawChart : this.chart;
    let row = chart.get(def);
    if (!row) chart.set(def, (row = {}));
    let v = row[type];
    if (v === undefined) {
      v = 1;
      for (const t of def) v *= this.d.typeChart[type]?.[t] ?? 1;
      if (!raw) v = Math.min(this.d.rules.typeEffMax, Math.max(this.d.rules.typeEffMin, v));
      row[type] = v;
    }
    return v;
  }
  private cut(u: Unit, stat: StatKey) {
    return statusStat(this.r, u.status, stat);
  }
  /** Power multiplier of a move in this state (`ln`), or as the move choice sees it (`as`). */
  private shift(key: string, a: Unit, t: Unit, choice = false): number {
    if (!shifts(this.d, key)) return 1;
    return (choice ? choiceMult : powerMult)(
      this.d,
      key,
      { hp: a.hp / a.maxHp, status: a.status },
      { hp: t.hp / t.maxHp, status: t.status },
    );
  }
  /** Damage of one hit before crit and roll (`Lt`). */
  private base1(a: Unit, t: Unit, mv: Pick, eff: number): number {
    const phys = mv.cat === 'phys';
    const atk = phys ? a.stats.atk * this.cut(a, 'atk') : a.stats.spa * this.cut(a, 'spa');
    const def = phys ? t.stats.def * this.cut(t, 'def') : t.stats.spd * this.cut(t, 'spd');
    const stab = mv.key === 'struggle' ? 1 : (a.sp.types.includes(mv.type) ? 1.5 : 1) * this.env(mv.type);
    const base = (((2 * a.level) / 5 + 2) * mv.power * this.shift(mv.key, a, t) * atk) / def / 50 + 2;
    return base * stab * eff * this.d.rules.battle.levelGap ** (a.level - t.level);
  }
  damage(a: Unit, t: Unit, hit: Hit, crit: number, roll: number): number {
    const base = hit.base === hit.base ? hit.base : this.base1(a, t, hit.mv, hit.eff);
    return Math.max(1, Math.floor(base * crit * roll));
  }
  private pair(a: Unit, t: Unit): Pair {
    const { pairs } = a.boss ? t.kit : a.kit;
    const form = a.boss ? a.form : t.form;
    return (pairs[form] ??= { out: [], in: [] });
  }
  private view(a: Unit, t: Unit): View {
    const p = this.pair(a, t);
    const list = a.boss ? p.in : p.out;
    const i = statusId(a.status) * 6 + statusId(t.status);
    let v = list[i];
    if (!v) {
      const worth = a.kit.moves.map((m) => (shifts(this.d, m.key) ? NaN : this.worthOf(a, t, m)));
      let top = -1;
      worth.forEach((w, j) => {
        if (w > (top < 0 ? 0 : worth[top])) top = j;
      });
      list[i] = v = { worth, top, hits: new Map() };
    }
    return v;
  }
  /** A move's worth for the move choice: expected damage, accuracy and STAB counted. */
  private worthOf(a: Unit, t: Unit, m: Pick): number {
    const phys = m.cat === 'phys';
    const atk = phys ? a.stats.atk * this.cut(a, 'atk') : a.stats.spa * this.cut(a, 'spa');
    const def = phys ? t.stats.def * this.cut(t, 'def') : t.stats.spd * this.cut(t, 'spd');
    const f = (m.acc / 100) * (a.sp.types.includes(m.type) ? 1.5 : 1) * this.env(m.type);
    const power = m.power * this.shift(m.key, a, t, true);
    return ((((2 * a.level) / 5 + 2) * power * atk) / Math.max(1, def) / 50 + 2) * f * this.rn(m.type, t.sp.types);
  }
  private hitIn(v: View, a: Unit, t: Unit, mv: Pick): Hit {
    let h = v.hits.get(mv.key);
    if (!h) {
      const eff = mv.key === 'struggle' ? 1 : this.rn(mv.type, t.sp.types);
      h = { mv, eff, base: shifts(this.d, mv.key) ? NaN : this.base1(a, t, mv, eff) };
      v.hits.set(mv.key, h);
    }
    return h;
  }
  hit(a: Unit, t: Unit, mv: Pick): Hit {
    return this.hitIn(this.view(a, t), a, t, mv);
  }
  /** Best move against one target (`Kn`); moves whose power shifts are worked out each time. */
  best(a: Unit, t: Unit): Hit {
    const v = this.view(a, t);
    const { moves, shifting } = a.kit;
    let top = v.top,
      w = top < 0 ? 0 : v.worth[top];
    for (const i of shifting) {
      const x = this.worthOf(a, t, moves[i]);
      if (x > w) {
        w = x;
        top = i;
      }
    }
    return this.hitIn(v, a, t, top < 0 ? STRUGGLE : moves[top]);
  }
  /** Best move against several targets: its worth summed over them. */
  bestSpread(a: Unit, targets: Unit[]): Pick {
    const views = targets.map((t) => this.view(a, t));
    let best = STRUGGLE,
      bv = 0;
    a.kit.moves.forEach((m, i) => {
      let w = 0;
      targets.forEach((t, j) => (w += views[j].worth[i] === views[j].worth[i] ? views[j].worth[i] : this.worthOf(a, t, m)));
      if (w > bv) {
        bv = w;
        best = m;
      }
    });
    return best;
  }
  /** A finishing move (`Ns`): one whose minimum roll KOs, most accurate first, then strongest. */
  finisher(a: Unit, t: Unit, mult: number): Hit | null {
    const v = this.view(a, t);
    if (!v.finishers) {
      v.finishers = a.kit.moves
        .map((mv) => this.hitIn(v, a, t, mv))
        .filter((hit) => hit.eff !== 0)
        .sort((x, y) => y.mv.acc - x.mv.acc || y.mv.power - x.mv.power)
        .map((hit) => ({ hit, min: hit.base === hit.base ? this.damage(a, t, hit, 1, 0.85) : NaN }));
    }
    for (const { hit, min } of v.finishers) {
      const n = min === min ? min : this.damage(a, t, hit, 1, 0.85);
      if ((mult === 1 ? n : Math.max(1, Math.round(n * mult))) >= t.hp) return hit;
    }
    return null;
  }
  /** Can `u` get `status` now (`STATUS.canGet`): no status, not locked after a long sleep or freeze, not immune. */
  canGet(u: Unit, status: string): boolean {
    if (status === 'confusion') return !u.confused;
    if (u.status || ((status === 'sleep' || status === 'freeze') && u.lockCd > 0)) return false;
    return !immuneTo(this.r, u.sp.types, status);
  }
  /** The status move it would use (`Lo`): the last one learned that can land. */
  statusMove(a: Unit, t: Unit): StatusMove | null {
    const p = this.pair(a, t);
    let list = a.boss ? p.inStatus : p.outStatus;
    if (!list) {
      list = (a.sp.learnStatus ?? [])
        .flatMap(([lv, key]): StatusMove[] => {
          const m = this.d.moves[key];
          if (lv > a.level || !m?.fx || this.rn(m.type, t.sp.types, true) === 0) return [];
          const [status, chance] = m.fx;
          return status !== 'confusion' && immuneTo(this.r, t.sp.types, status) ? [] : [{ key, status, chance }];
        })
        .reverse();
      if (a.boss) p.inStatus = list;
      else p.outStatus = list;
    }
    for (const m of list) {
      if (m.status === 'confusion' ? !t.confused : !t.status && !((m.status === 'sleep' || m.status === 'freeze') && t.lockCd > 0))
        return m;
    }
    return null;
  }
  /** The counter move (`zo` with the zone's counter, else `Ao`): median-power STAB move that can touch the target. */
  counterMove(b: Unit, t: Unit): Hit {
    const v = this.view(b, t);
    if (v.counter) return v.counter;
    const fixed = this.fixedCounter(b, t);
    const h = this.hitIn(v, b, t, fixed ?? this.weakCounter(b, t));
    // The fallback depends on its best move, which can follow HP.
    if (fixed || !hasShiftingPower(this.d, b.sp)) v.counter = h;
    return h;
  }
  private fixedCounter(b: Unit, t: Unit): Pick | null {
    const c = this.setup.zone.counter;
    if (c && this.d.moves[c] && this.rn(this.d.moves[c].type, t.sp.types, true) !== 0) return pickOf(this.d, c);
    if (!c) {
      const stab = [
        ...new Map(
          b.kit.moves.filter((m) => b.sp.types.includes(m.type) && this.rn(m.type, t.sp.types, true) !== 0).map((m) => [m.key, m]),
        ).values(),
      ].sort((x, y) => x.power - y.power);
      if (stab.length) return stab[(stab.length - 1) >> 1];
    }
    return null;
  }
  /** `zo` without a counter: the weakest off-type move that can touch it, other than its best one. */
  private weakCounter(b: Unit, t: Unit): Pick {
    const top = this.best(b, t).mv;
    const ok = b.kit.moves.filter((m) => m.key !== top.key && this.rn(m.type, t.sp.types, true) !== 0);
    const off = ok.filter((m) => !b.sp.types.includes(m.type));
    return (off.length ? off : ok).sort((x, y) => x.power - y.power)[0] ?? top;
  }
}

// ---- The fight ----

export interface LegendFight {
  won: boolean;
  /** Boss HP left, as a share. */
  bossLeft: number;
  /** Your team's HP left, as a share. */
  teamLeft: number;
  rounds: number;
  /** Damage each team member dealt (its burn and poison ticks included), by team index. */
  dealt: number[];
  /** Team members KO'd, by team index. */
  ko: boolean[];
  /** Statuses each team member put on the boss, by team index. */
  inflicted: Record<string, number>[];
}

/** Our own seeded generator (mulberry32): never the game's draws. `reseed` restarts it on another seed. */
export function seededDice(seed: number): { rand: () => number; reseed: (seed: number) => void } {
  let a = seed >>> 0;
  return {
    rand: () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    reseed: (seed) => {
      a = seed >>> 0;
    },
  };
}
export const seededRandom = (seed: number): (() => number) => seededDice(seed).rand;

const hpShare = (us: Unit[]) => {
  let hp = 0,
    max = 0;
  for (const u of us) {
    hp += u.hp;
    max += u.maxHp;
  }
  return hp / Math.max(1, max);
};

/** One zone fight, turn by turn (`tn`). */
export function simLegend(A: LegendArena, crew: LegendCrew, rand: () => number): LegendFight {
  const { d, r, R, setup } = A;
  const BS = R.BOSS_STATUS;
  const tier = setup.tier;
  const eliteT = Math.min(tier, 5);
  const { foeMult } = crew;
  const allies = crew.kits.map((k, i) => unitOf(k, i));
  const dealt = allies.map(() => 0);
  const inflicted = allies.map((): Record<string, number> => ({}));
  // Who put the boss's burn or poison on it: its ticks count as that Pokémon's damage.
  let dotBy = -1;
  const landed = new Map<Unit, number>(); // sleep/freeze/paralysis landings per target this battle, all three together (`sr`)
  const zone = setup.zone;
  let rage = 0,
    calm = 0;
  // Arceus Elite: the week's forms in a random order, one HP bar each.
  const forms = A.bosses.map((_, i) => i);
  for (let i = forms.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [forms[i], forms[j]] = [forms[j], forms[i]];
  }
  let phase = 0;
  const boss = unitOf(A.bosses[forms[0]], -1, true, forms[0]);
  boss.maxHp = boss.hp = crew.bossHp;
  /** HP it can't drop below before its next form. */
  const floorHp = () => (phase < forms.length - 1 ? Math.max(1, Math.round(boss.maxHp * (1 - (phase + 1) / forms.length))) : 0);
  /** Once an action is over, at the end of a bar: the next form. */
  const morph = () => {
    if (phase >= forms.length - 1 || boss.hp > floorHp()) return;
    boss.form = forms[++phase];
    boss.kit = A.bosses[boss.form];
    boss.sp = boss.kit.sp;
  };
  /** Who still stands (a new list after each KO, so a loop over it isn't disturbed). */
  let alive = allies;

  // Status landing chance multiplier (`et`): Elite resistance on the boss, repeat landings on anyone.
  const et = (t: Unit, status: string) =>
    (t.boss && eliteT ? (R.ELITE.RESIST[eliteT] ?? 1) : 1) *
    (r.resist.on.includes(status) ? Math.max(r.resist.floor, r.resist.step ** (landed.get(t) ?? 0)) : 1);
  const inflict = (t: Unit, status: string) => {
    if (status === 'confusion') {
      t.confused = 2 + Math.floor(rand() * 4);
      return;
    }
    t.status = status;
    t.bit = 0;
    t.sleep = status === 'sleep' ? 1 + Math.floor(rand() * 3) : 0;
    // `_a`: count it; a boss gets shorter locks each time (FADE).
    if (r.resist.on.includes(status)) {
      const n = (landed.get(t) ?? 0) + 1;
      landed.set(t, n);
      const fade = t.boss ? BS.FADE?.[status] : undefined;
      if (fade?.length) {
        t.stCap = fade[Math.min(n, fade.length) - 1];
        if (status === 'sleep') t.sleep = 1 + Math.floor(rand() * t.stCap);
      }
    }
  };
  const clear = (u: Unit) => {
    u.status = null;
    u.sleep = 0;
    u.lost = 0;
    u.stCap = null;
    if (u.boss) u.lockCd = BS.LOCK_CD + 1;
  };
  const hurt = (u: Unit, n: number) => {
    u.hp = Math.max(u.boss ? Math.min(u.hp, floorHp()) : 0, u.hp - n);
    if (!u.boss && u.hp <= 0) alive = alive.filter((x) => x.hp > 0);
  };
  /** An attack (`Bn`): accuracy (never two misses in a row), crit, roll. Returns the damage, 0 on a miss. */
  const strike = (a: Unit, t: Unit, hit: Hit, mult: number): number => {
    if (hit.mv.power <= 0) return 0;
    if (a.missed) a.missed = false;
    else if (rand() * 100 > hit.mv.acc) {
      a.missed = true;
      return 0;
    }
    if (hit.eff === 0) return 0;
    const crit = rand() < r.critChance;
    let n = A.damage(a, t, hit, crit ? r.critMult : 1, 0.85 + rand() * 0.15);
    if (mult !== 1) n = Math.max(1, Math.round(n * mult));
    n = Math.min(n, t.hp);
    hurt(t, n);
    if (n > 0) {
      calm = 0;
      // Wake-Up Slap and Smelling Salts end the status they hit harder on.
      if (t.status && t.hp > 0 && curesOn(d, hit.mv.key, t.status)) {
        t.bit = 0;
        if (t.status === 'paralysis') {
          t.status = null;
          t.stCap = null;
        } else clear(t);
      }
    }
    return n;
  };
  /** A status landed by `a` (bookkeeping only: who did what to the boss). */
  const credit = (a: Unit, t: Unit, status: string) => {
    if (!t.boss || a.boss) return;
    inflicted[a.i][status] = (inflicted[a.i][status] ?? 0) + 1;
    if (status === 'burn' || status === 'poison') dotBy = a.i;
  };
  /** A normal action (`Co`): finisher, status move, or best move; then the move's own status effect. */
  const act = (a: Unit, t: Unit, mine: boolean): number => {
    const mult = mine ? 1 : foeMult;
    const fin = A.finisher(a, t, mult);
    const sm = fin ? null : A.statusMove(a, t);
    const top = fin ?? A.best(a, t);
    if (sm && (rand() < r.moveChance || top.mv.key === 'struggle')) {
      if (rand() * 100 < sm.chance * et(t, sm.status)) {
        inflict(t, sm.status);
        credit(a, t, sm.status);
        calm = 0;
      }
      return 0;
    }
    const n = strike(a, t, top, mult);
    if (n > 0 && t.hp > 0) {
      if (t.status === 'freeze' && top.mv.type === 'fire') clear(t);
      const fx = d.moves[top.mv.key]?.fx;
      if (fx) {
        const s = fx[0] === 'tri' ? TRI[Math.floor(rand() * 3)] : fx[0];
        if (rand() * 100 < fx[1] * et(t, s) && A.canGet(t, s)) {
          inflict(t, s);
          credit(a, t, s);
        }
      }
    }
    return n;
  };
  /** Before acting (`Hn`): true when the action is lost. */
  const blocked = (u: Unit): boolean => {
    if ((u.status === 'sleep' || u.status === 'freeze') && u.boss) {
      const cap = Math.min(BS.LOCK_MAX, u.stCap ?? Infinity);
      if (u.lost < cap && (u.status === 'sleep' ? u.lost < u.sleep : rand() >= r.thaw)) {
        u.lost++;
        return true;
      }
      clear(u);
    } else if (u.status === 'sleep') {
      if (u.sleep > 0) {
        u.sleep--;
        return true;
      }
      clear(u);
    } else if (u.status === 'freeze') {
      if (rand() >= r.thaw) return true;
      clear(u);
    } else if (u.status === 'paralysis') {
      u.bit++;
      if (rand() < r.fullPara) return true;
    }
    if (u.confused) {
      if (--u.confused <= 0) u.confused = 0;
      else if (rand() < r.confSelfHit) {
        const n = Math.max(1, Math.floor((((2 * u.level) / 5 + 2) * 40 * u.stats.atk) / u.stats.def / 50 + 2));
        hurt(u, n);
        calm = 0;
        return true;
      }
    }
    return false;
  };
  /** After acting (`Jn`): paralysis wears off, burn and poison hurt. Returns the damage taken. */
  const after = (u: Unit): number => {
    if (u.status === 'paralysis') {
      const turns = u.stCap ?? r.paraTurns;
      if (turns && u.bit >= turns) {
        u.status = null;
        u.bit = 0;
        u.stCap = null;
      }
      return 0;
    }
    if (u.status !== 'burn' && u.status !== 'poison') return 0;
    const div = u.boss ? (eliteT ? (R.ELITE.HURT[eliteT] ?? BS.HURT) : BS.HURT) : r.dotDiv;
    const before = u.hp;
    hurt(u, Math.max(1, Math.floor(u.maxHp / div)));
    calm = 0;
    const turns = u.boss ? BS.DOT_TURNS : r.dotTurns;
    if (++u.bit >= turns && u.hp > 0) {
      u.status = null;
      u.bit = 0;
    }
    return before - u.hp;
  };
  /** The boss's answer to a hit (`Er`): rage up, faster the fewer of you stand, then a counter on one, or the burst on everyone. */
  const riposte = () => {
    if (boss.status === 'sleep' || boss.status === 'freeze') return;
    if (boss.status === 'paralysis' && rand() < BS.PARA_BLOCK) return;
    const team = alive;
    if (!team.length) return;
    const standing = R.LEGEND_ZONE.RAGE_TEAM ? Math.min(R.TEAM_SIZE, team.length) : R.TEAM_SIZE;
    rage = Math.min(R.LEGEND_ZONE.RAGE, rage + R.TEAM_SIZE / standing);
    if (rage >= R.LEGEND_ZONE.RAGE - 1e-9) {
      rage = 0;
      const key = burstOf(d, zone, boss.sp);
      const burst = key && d.moves[key] ? pickOf(d, key) : null;
      const spread = burst ? null : A.bestSpread(boss, team);
      for (const t of team) {
        const dodge = burst && A.rn(burst.type, t.sp.types, true) === 0;
        strike(boss, t, dodge ? A.best(boss, t) : A.hit(boss, t, burst ?? spread!), foeMult * R.LEGEND_ZONE.BURST);
      }
    } else {
      const t = team[Math.floor(rand() * team.length)];
      strike(boss, t, A.counterMove(boss, t), foeMult * R.LEGEND_ZONE.COUNTER);
    }
  };

  let rounds = 0;
  const end = (won: boolean): LegendFight => ({
    won,
    bossLeft: won ? 0 : boss.hp / boss.maxHp,
    teamLeft: hpShare(allies),
    rounds,
    dealt,
    ko: allies.map((u) => u.hp <= 0),
    inflicted,
  });
  // The round's order, in lists reused from round to round.
  const queue: Unit[] = [],
    speeds: number[] = [],
    ties: number[] = [];
  for (;;) {
    rounds++;
    if (boss.lockCd > 0) boss.lockCd--;
    // Stall (`STALL_ROUNDS`): Elite is lost; a Base fight goes to the larger HP share of who's still standing.
    if (++calm > r.stallRounds || rounds > r.maxRounds) return end(!tier && hpShare(alive) > boss.hp / boss.maxHp);
    const n = alive.length + 1;
    for (let i = 0; i < n; i++) {
      const u = i < n - 1 ? alive[i] : boss;
      const s = u.stats.spe * (u.status === 'paralysis' ? 0.25 : 1);
      const t = rand();
      let j = i;
      for (; j > 0 && (speeds[j - 1] < s || (speeds[j - 1] === s && ties[j - 1] > t)); j--) {
        queue[j] = queue[j - 1];
        speeds[j] = speeds[j - 1];
        ties[j] = ties[j - 1];
      }
      queue[j] = u;
      speeds[j] = s;
      ties[j] = t;
    }
    for (let i = 0; i < n; i++) {
      const u = queue[i];
      if (u.hp <= 0) continue;
      // One action, in the game's order: status checks, the move, then burn/poison/paralysis, then the boss's riposte.
      const skip = blocked(u);
      let hit = 0;
      if (!skip && u.hp > 0) {
        if (u.boss) act(boss, alive[Math.floor(rand() * alive.length)], false);
        else {
          const before = boss.hp;
          hit = act(u, boss, true);
          dealt[u.i] += before - boss.hp;
        }
      }
      if (boss.hp <= 0) return end(true);
      if (!alive.length) return end(false);
      if (u.hp > 0) {
        const dot = after(u);
        if (u.boss && dotBy >= 0) dealt[dotBy] += dot;
      }
      if (boss.hp <= 0) return end(true);
      if (!alive.length) return end(false);
      if (!u.boss && !skip && hit > 0) {
        riposte();
        if (!alive.length) return end(false);
      }
      morph();
    }
  }
}

/** Many fights: win rate, mean boss HP left, each member's share of the damage and KO rate. */
export interface LegendEstimate {
  runs: number;
  win: number;
  bossLeft: number;
  rounds: number;
  dmgShare: number[];
  koRate: number[];
  /** Statuses each member landed on the boss, per fight on average. */
  inflicted: Record<string, number>[];
}

export function estimateLegend(
  d: GameData,
  setup: LegendSetup,
  team: LegendMember[],
  runs: number,
  seed = 1,
  arena = new LegendArena(d, setup),
): LegendEstimate {
  const rand = seededRandom(seed);
  let win = 0,
    left = 0,
    rounds = 0;
  const dealt = team.map(() => 0),
    ko = team.map(() => 0),
    inflicted = team.map((): Record<string, number> => ({}));
  const crew = arena.crew(team);
  for (let i = 0; i < runs; i++) {
    const f = simLegend(arena, crew, rand);
    if (f.won) win++;
    left += f.bossLeft;
    rounds += f.rounds;
    f.dealt.forEach((x, j) => (dealt[j] += x));
    f.ko.forEach((x, j) => (ko[j] += x ? 1 : 0));
    f.inflicted.forEach((x, j) => {
      for (const s in x) inflicted[j][s] = (inflicted[j][s] ?? 0) + x[s] / runs;
    });
  }
  const tot = dealt.reduce((a, b) => a + b, 0) || 1;
  return {
    runs,
    win: win / runs,
    bossLeft: left / runs,
    rounds: rounds / runs,
    dmgShare: dealt.map((x) => x / tot),
    koRate: ko.map((x) => x / runs),
    inflicted,
  };
}

// ---- The game's Optimize (`counterParts` / `counterTeam`) ----

/** Expected damage per action of a's best move on t, or of one given move (`Xe`), HP-based power at its mean. The Arena's weather and night (none for the game's own Optimize), no statuses. */
function expectedHit(A: LegendArena, a: Unit, t: Unit, only?: Pick): number {
  let best = 0;
  // A move with no data (Struggle) counts for nothing.
  for (const m of only ? [only] : a.kit.moves) {
    if (only && !A.d.moves[only.key]) continue;
    const phys = m.cat === 'phys';
    const v =
      ((((2 * a.level) / 5 + 2) * meanPower(A.d, m.key) * (phys ? a.stats.atk : a.stats.spa)) /
        Math.max(1, phys ? t.stats.def : t.stats.spd) /
        50 +
        2) *
      (m.acc / 100) *
      (a.sp.types.includes(m.type) ? 1.5 : 1) *
      A.env(m.type) *
      A.rn(m.type, t.sp.types);
    best = Math.max(best, v);
  }
  return best * A.d.rules.battle.levelGap ** (a.level - t.level);
}

/** The game's value of one Pokémon against the boss (`counterParts`): its damage × how long it lasts, plus statuses. */
export interface CounterParts {
  value: number;
  dot: number;
  para: number;
  /** Expected damage per action on the boss, and its best move there. */
  hit: number;
  move: string | null;
  /** Its actions' worth of HP under the boss's pressure. */
  lasts: number;
}

/**
 * Scores Pokémon on paper against a boss. `arena`: count the setup's weather and night (our grade and our search); the
 * game's simple team picker ignores them.
 */
export function paperScorer(d: GameData, setup: LegendSetup, arena = false): (m: LegendMember) => CounterParts {
  // Arceus Elite: the mean of the week's forms, damage dealt and taken.
  if (setup.trio?.length) {
    const each = setup.trio.map((foe) => paperScorer(d, { ...setup, foe, trio: undefined }, arena));
    return (m) => {
      const ps = each.map((f) => f(m));
      const mean = (f: (p: CounterParts) => number) => ps.reduce((s, p) => s + f(p), 0) / ps.length;
      const hit = mean((p) => p.hit);
      const lasts = 1 / mean((p) => 1 / p.lasts);
      const move = ps.reduce((a, p) => (p.hit > a.hit ? p : a)).move;
      return {
        value: hit * lasts,
        dot: mean((p) => p.dot / p.lasts) * lasts,
        para: mean((p) => p.para / p.lasts) * lasts,
        hit,
        move,
        lasts,
      };
    };
  }
  const A = new LegendArena(d, arena ? setup : { ...setup, weather: null, night: false });
  return (m) => paperParts(A, m);
}

export const counterParts = (d: GameData, setup: LegendSetup, m: LegendMember, arena = false): CounterParts =>
  paperScorer(d, setup, arena)(m);

function paperParts(A: LegendArena, m: LegendMember): CounterParts {
  const { d, R, setup } = A;
  const zone = setup.zone;
  const [b0] = A.bosses;
  const boss = unitOf(b0, -1, true);
  const me = unitOf(A.newKit(m), 0);
  // Boss pressure on me (`Ot`): its plain hits shared by the team, the counter, and the burst once per RAGE hits.
  const L = R.LEGEND_ZONE,
    n = R.TEAM_SIZE;
  const rageMove = burstOf(d, zone, boss.sp);
  const burstImmune = rageMove && d.moves[rageMove] && A.rn(d.moves[rageMove].type, me.sp.types, true) === 0;
  const counter = A.counterMove(boss, me).mv;
  const burst = rageMove && d.moves[rageMove] && !burstImmune ? pickOf(d, rageMove) : A.best(boss, me).mv;
  const ot =
    expectedHit(A, boss, me) / n + L.COUNTER * expectedHit(A, boss, me, counter) + (n / L.RAGE) * L.BURST * expectedHit(A, boss, me, burst);
  const lasts = me.maxHp / Math.max(1, ot);
  const hit = expectedHit(A, me, boss);
  const value = hit * lasts;
  const top = A.best(me, boss).mv;
  const parts = { hit, move: top.key, lasts };
  // Status pressure (`Ts`): burn and poison ticks it can put on the boss, and paralysis.
  const r = A.r;
  if (!['poison', 'burn'].some((s) => A.canGet(boss, s))) return { value, dot: 0, para: 0, ...parts };
  const eliteT = Math.min(setup.tier, 5);
  const hurt = eliteT ? (R.ELITE.HURT[eliteT] ?? R.BOSS_STATUS.HURT) : R.BOSS_STATUS.HURT;
  const k = legendKnobs(d, zone, setup.foe, setup.tier, setup.hpx);
  const tick = (zoneHp(d, b0.stats.hp, b0.level) * (1 + R.ENEMY_HP_PER_ALLY * (n - 1)) * k.hp) / hurt;
  const sm = A.statusMove(me, boss);
  const fx = d.moves[top.key]?.fx;
  const use = sm ? r.moveChance : 0;
  const p: Record<string, number> = { poison: 0, burn: 0, paralysis: 0 };
  if (sm && sm.status in p) p[sm.status] += (use * sm.chance) / 100;
  if (fx && fx[0] in p && A.canGet(boss, fx[0])) p[fx[0]] += (((1 - use) * top.acc) / 100) * (fx[1] / 100);
  const edge = (s: string) => {
    if (!r.resist.on.includes(s)) return 1;
    let t = 0;
    for (let i = 0; i < 6; i++) t += Math.max(r.resist.floor, r.resist.step ** i);
    return t / 6;
  };
  const et = (s: string) => (eliteT ? (R.ELITE.RESIST[eliteT] ?? 1) : 1) * edge(s);
  const ws = (x: number, turns: number, s: string) => {
    const y = x * et(s);
    return (turns * y) / (turns * y + 1);
  };
  const fade = R.BOSS_STATUS.FADE?.paralysis;
  const paraTurns = fade?.length
    ? Array.from({ length: 6 }, (_, i) => fade[Math.min(i + 1, fade.length) - 1]).reduce((a, b) => a + b, 0) / 6
    : r.paraTurns;
  return {
    value,
    dot: tick * ws(p.poison + p.burn, R.BOSS_STATUS.DOT_TURNS, 'poison') * lasts,
    para: tick * ws(p.paralysis, paraTurns, 'paralysis') * lasts,
    ...parts,
  };
}

/** Key a team allows once (the game's `Xo`): all Megas share one, a single-form family (Arceus, Kyurem…) its base's, else the species. */
export const teamKey = (d: GameData, sp: Species): string => teamClassOf(d, sp) ?? `sp:${sp.id}`;

/** The game's greedy team (`counterTeam`): add whoever raises the team's value most, legend cap and team rules kept. */
export function counterTeam(d: GameData, setup: LegendSetup, pool: LegendMember[], size: number, legendCap = Infinity): LegendMember[] {
  const R = legendRules(d);
  const paper = paperScorer(d, setup);
  const parts = new Map(pool.map((m) => [m.key, paper(m)]));
  const worth = (team: LegendMember[]) => {
    const ps = team.map((m) => parts.get(m.key)!);
    const dot = ps
      .map((p) => p.dot)
      .sort((a, b) => b - a)
      .reduce((s, x, i) => s + x * (R.STATUS_TEAM[i] ?? 0), 0);
    return ps.reduce((s, p) => s + p.value, 0) + dot - (dot > 0 ? R.STATUS_PARA_COST * ps.reduce((s, p) => s + p.para, 0) : 0);
  };
  const team: LegendMember[] = [];
  const left = pool.slice();
  while (team.length < size && left.length) {
    const capped = team.filter((m) => isLegend(m.sp)).length >= legendCap;
    let bi = -1,
      bv = -Infinity;
    left.forEach((m, i) => {
      if (capped && isLegend(m.sp)) return;
      if (team.some((t) => teamKey(d, t.sp) === teamKey(d, m.sp) || teamApart(d, t.sp, m.sp))) return;
      const v = worth([...team, m]);
      if (v > bv) {
        bv = v;
        bi = i;
      }
    });
    if (bi < 0) break;
    team.push(left.splice(bi, 1)[0]);
  }
  return team;
}

// ---- Why each pick helps ----

/** A short reason a Pokémon helps (or hurts) in this fight. */
export interface LegendRole {
  label: string;
  tip: string;
  tone: 'good' | 'warn' | 'info';
}

const STATUS_LABEL: Record<string, string> = {
  burn: 'Burns',
  poison: 'Poisons',
  paralysis: 'Paralyses',
  sleep: 'Sleep',
  freeze: 'Freezes',
  confusion: 'Confuses',
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Why each member helps, from the fight itself: damage share, type matchups on both sides, statuses it lands,
 * how often it survives, and the Elite and Base rules that weigh on it (legendary slot, capped ranks, the boss's aura).
 */
export function legendRoles(d: GameData, setup: LegendSetup, team: LegendMember[], est: LegendEstimate): LegendRole[][] {
  const A = new LegendArena(d, setup);
  // One boss, or one per form for Arceus Elite.
  const forms = (setup.trio ?? []).flatMap((id) => legendSpecies(d, id) ?? []);
  const bosses = A.bosses.map((k, i) => unitOf(k, -1, true, i));
  const tier = setup.tier;
  const t5 = Math.min(tier, 5);
  const top = Math.max(0, ...est.dmgShare);
  const worstKo = Math.max(0, ...est.koRate);
  // What the boss hits with: its own types (counters and plain hits) and its rage move.
  const threats = new Map<TypeKey, string>(bosses.flatMap((b) => b.sp.types).map((t) => [t, `its ${cap(t)} moves`]));
  for (const b of bosses) {
    const burst = d.moves[burstOf(d, setup.zone, b.sp) ?? ''];
    if (burst && burst.power > 0)
      threats.set(burst.type, threats.has(burst.type) ? `its ${cap(burst.type)} moves and ${burst.name}` : burst.name);
  }
  return team.map((m, i) => {
    const me = unitOf(A.kit(m), i);
    const out: LegendRole[] = [];
    const share = est.dmgShare[i] ?? 0;
    if (share > 0 && share === top) out.push({ label: 'Top damage', tip: `Deals ${pct(share)} of the team's damage`, tone: 'good' });
    for (const boss of bosses) {
      const { mv, eff: e } = A.best(me, boss);
      const mvName = d.moves[mv.key]?.name ?? mv.key;
      const vs = forms.length ? ` vs ${cap(boss.sp.types[0])}` : '';
      if (e >= 2) out.push({ label: `Super effective${vs}`, tip: `${mvName} (${cap(mv.type)}) hits it ×${e}`, tone: 'good' });
      else if (e < 1)
        out.push({ label: `Resisted${vs}`, tip: `Its best move, ${mvName} (${cap(mv.type)}), only hits ×${e}`, tone: 'warn' });
    }
    for (const [type, what] of threats) {
      const raw = A.rn(type, me.sp.types, true);
      if (raw === 0) out.push({ label: `Immune: ${cap(type)}`, tip: `${cap(what)} can't touch it`, tone: 'good' });
      else if (raw <= 0.5) out.push({ label: `Resists ${cap(type)}`, tip: `Takes ×${raw} from ${what}`, tone: 'good' });
      else if (raw >= 2) out.push({ label: `Weak: ${cap(type)}`, tip: `Takes ×${raw} from ${what}`, tone: 'warn' });
    }
    for (const [s, n] of Object.entries(est.inflicted[i] ?? {}).sort((a, b) => b[1] - a[1])) {
      if (n < 0.25) continue;
      out.push({ label: STATUS_LABEL[s] ?? cap(s), tip: `Lands ${s} on the boss ${n.toFixed(1)}× per fight`, tone: 'good' });
    }
    const ko = est.koRate[i] ?? 0;
    if (worstKo >= 0.5 && ko <= 0.25) out.push({ label: 'Survives', tip: `KO'd in only ${pct(ko)} of fights`, tone: 'good' });
    if (t5 && isLegend(m.sp))
      out.push({ label: 'Legendary slot', tip: `Elite allows ${A.R.ELITE.LEGENDS} legendary per team`, tone: 'info' });
    if (t5 && m.ctx.rank > t5)
      out.push({
        label: 'Rank capped',
        tip: `Ranks above ${t5} count ×${A.R.ELITE.OVER}: its rank ${m.ctx.rank} fights as ${eliteRank(d, m.ctx.rank, tier).toFixed(1)}`,
        tone: 'info',
      });
    if (!tier && !m.shiny && m.ctx.rank > 0)
      out.push({ label: 'Raises boss', tip: `Its rank makes the boss stronger (team aura); shinies count 1`, tone: 'warn' });
    if (!tier && m.shiny)
      out.push({ label: 'Keeps boss low', tip: 'Shinies count 1 in the boss’s aura, whatever their rank', tone: 'info' });
    return out;
  });
}
