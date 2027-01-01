// Our matchup model, built only from game data. See docs/SCORING.md.
// A score compares how fast a Pokémon deals damage against how long it lasts, in one matchup.
// - Underground: real foes (wild pool and guards at their floor's level, rank and ×2), scored with the game's own
//   matchup value (`Tn`): log2(hits the foe needs to KO it / hits it needs to KO the foe).
// - Overall and Pokéblock bosses: by type, with a reference attack for the foe (no foe stats).
import { battleEff, duel, fighter, gameMove, meanPower, type Fighter } from './battle.ts';
import { battleStats, DEFAULT_CONTEXT, type StatContext } from './stats.ts';
import { candyFoes } from './candy.ts';
import { blocScore } from './bloc.ts';
import { legendScore, type LegendTier } from './legend.ts';
import { raidBoss } from './raid.ts';
import type { GameData, RegionKey, Species, Stats, TypeKey } from './types.ts';
import { foeFighter, undergroundFoes, type FoeSpec } from './underground.ts';

export type MatchupGroup = 'general' | 'underground' | 'bloc' | 'candy' | 'raid' | 'legend' | 'mega';

export interface Matchup {
  key: string;
  label: string;
  group: MatchupGroup;
  /** Foe types: the score averages over them. */
  foes: TypeKey[][];
  /** Specific foe moves (Pokéblock boss); otherwise foes use their own-type attacks. */
  foeMoves?: string[];
  /** Underground: the theme's foe types. */
  themeTypes?: TypeKey[];
  /** Underground: the real foes, weighted (wild pool and guards). Scored by duel instead of by type. */
  foeMons?: FoeSpec[];
  /** Underground: the reference floor and wild pool bound (part of the cache key). */
  floor?: number;
  dexMax?: number;
  /** Raid: the boss's region. */
  region?: RegionKey;
  /** Legend and Legendary Mega raid bosses: the real fight, scored by `legendScore`. */
  legend?: { zone: number; foe: number; tier: LegendTier; weather: string | null; night: boolean; trio?: number[]; hpx?: number[] };
  /** Pokéblock boss: the timed fight, scored by `blocScore` (the day's taste, or the five tastes' mean). */
  bloc?: { boss: number; taste?: string };
  /** Duel matchups: the fight's weather (both sides' moves). */
  weather?: string;
}

export interface FoeDetail {
  foe: TypeKey[];
  move: string | null;
  /** By-type matchups: expected hit value (power × accuracy × STAB × effectiveness × attacking stat). */
  hit?: number;
  /** By-type matchups: hits it takes from this foe's strongest attack (relative). */
  bulk?: number;
  /** Duel matchups: the foe, whether it's a guard, its weight, hits to KO it, hits it needs to KO you, its move. */
  foeId?: number;
  guard?: boolean;
  weight?: number;
  kill?: number;
  die?: number;
  tn?: number;
  foeMove?: string | null;
}

export interface ScoreDetail {
  score: number;
  offense: number;
  bulk: number;
  /** The move it uses most often in this matchup. */
  bestMove: string | null;
  perFoe: FoeDetail[];
}

export interface MatchupOptions {
  /** Underground reference floor (foe level, ranks, guards). */
  floor?: number;
  /** Last dex number of the regions you've finished (wild pool). */
  dexMax?: number;
  /** Candy Factory reference floor (foe level, rank and strength). */
  candyFloor?: number;
}
export const DEFAULT_MATCHUP_OPTIONS: Required<MatchupOptions> = { floor: 100, dexMax: 493, candyFloor: 75 };

/** All matchups the rankings page offers. */
export function matchups(data: GameData, opts: MatchupOptions = {}): Matchup[] {
  const { floor, dexMax, candyFloor } = { ...DEFAULT_MATCHUP_OPTIONS, ...opts };
  const byId = new Map(data.species.map((s) => [s.id, s]));
  const all = Object.keys(data.types);
  const list: Matchup[] = [{ key: 'overall', label: 'Overall', group: 'general', foes: all.map((t) => [t]) }];
  for (const th of data.rules.themes) {
    const foeMons = th.guards?.length ? undergroundFoes(data, th, floor, dexMax) : undefined;
    list.push({
      key: `under:${th.key}`,
      label: th.name,
      group: 'underground',
      foes: foeMons ? foeMons.map((f) => byId.get(f.id)?.types ?? []) : th.types.map((t) => [t]),
      themeTypes: th.types,
      foeMons,
      floor,
      dexMax,
    });
  }
  for (const b of data.rules.blocBosses) {
    const s = byId.get(b.id);
    if (s) list.push({ key: `bloc:${b.id}`, label: s.name, group: 'bloc', foes: [s.types], foeMoves: b.moves, bloc: { boss: b.id } });
  }
  if (data.rules.candy)
    for (const t of all) {
      const foeMons = candyFoes(data, t, candyFloor, dexMax);
      list.push({
        key: `candy:${t}`,
        label: data.types[t].name,
        group: 'candy',
        foes: foeMons.map((f) => byId.get(f.id)?.types ?? []),
        themeTypes: [t],
        foeMons,
        floor: candyFloor,
        dexMax,
      });
    }
  if (data.rules.raid)
    for (const [region, ids] of Object.entries(data.rules.raid.pools))
      for (const id of ids) {
        const s = byId.get(id);
        if (s)
          list.push({
            key: `raid:${id}`,
            label: s.name,
            group: 'raid',
            foes: [s.types],
            foeMons: [raidBoss(data, s)],
            region: region as RegionKey,
          });
      }
  return list;
}

/** Cache key of a matchup's content (its options included). */
export const matchupId = (mu: Matchup): string => (mu.foeMons && mu.floor ? `${mu.key}@${mu.floor}/${mu.dexMax}` : mu.key);

const FOE_ATTACK = 90; // reference power of a foe's own-type attack

/** Expected hit on one foe with the move the game would pick, using the Pokémon's battle stats. */
function bestHit(data: GameData, sp: Species, st: Stats, level: number, foe: TypeKey[]): { value: number; move: string | null } {
  const move = gameMove(data, sp, level, foe, true);
  const m = move ? data.moves[move] : null;
  if (!m) return { value: 0, move: null };
  const value =
    meanPower(data, move!) *
    (m.acc / 100) *
    (sp.types.includes(m.type) ? 1.5 : 1) *
    battleEff(data, m.type, foe) *
    (m.cat === 'phys' ? st.atk : st.spa);
  return { value, move };
}

/** How many hits it takes: HP × defence over the foe's strongest attack against it. */
function bulkAgainst(data: GameData, sp: Species, st: Stats, foe: TypeKey[], foeMoves?: string[]): number {
  const attacks = foeMoves?.length
    ? foeMoves
        .filter((k) => data.moves[k]?.power > 0)
        .map((k) => ({ m: data.moves[k], power: meanPower(data, k) }))
        .map(({ m, power }) => ({ type: m.type, power: power * (m.acc / 100) * (foe.includes(m.type) ? 1.5 : 1), cat: m.cat }))
    : foe.flatMap((t) => [
        { type: t, power: FOE_ATTACK * 1.5, cat: 'phys' as const },
        { type: t, power: FOE_ATTACK * 1.5, cat: 'spec' as const },
      ]);
  let worst = 0;
  for (const a of attacks) {
    const e = Math.max(battleEff(data, a.type, sp.types), 0.25); // immunities still let other moves through
    worst = Math.max(worst, (a.power * e) / (a.cat === 'phys' ? st.def : st.spd));
  }
  return worst ? st.hp / worst : 0;
}

const weatherOf = (data: GameData, mu: Matchup) => (mu.weather ? data.rules.raid?.weatherDamage[mu.weather] : undefined);

const foeCache = new WeakMap<Matchup, Fighter[]>();
function foeFighters(data: GameData, mu: Matchup): Fighter[] {
  let list = foeCache.get(mu);
  if (!list) {
    // Forms too: chapter Mega raid bosses are Mega forms.
    const byId = new Map([...(data.forms ?? []), ...(data.rules.legend?.forms ?? []), ...data.species].map((s) => [s.id, s]));
    const wx = weatherOf(data, mu);
    foeCache.set(mu, (list = mu.foeMons!.map((f) => ({ ...foeFighter(data, byId.get(f.id)!, f), ...(wx ? { wx } : {}) }))));
  }
  return list;
}

/**
 * Shiny raids: turns of survival a Pokémon needs beyond its own KO time (randomness: rolls, crits, statuses, turn order).
 * Raid damage doesn't carry over between fights and only winning fast matters, so survival past that is worth nothing.
 */
export const RAID_KO_MARGIN = 2;

/** Raid score: KO speed (1 / turns to KO the boss alone), scaled down by the share of that fight it lasts when it would faint first. */
export function raidScore(kill: number, die: number): number {
  return (1 / kill) * Math.min(1, Math.max(0, die - RAID_KO_MARGIN) / kill);
}

/**
 * Duel scoring against real foes: weighted geometric means of hits to KO them and hits they need to KO you. Raids
 * score KO speed alone, as long as the Pokémon outlasts its own KO time (`raidScore`).
 */
function scoreDuels(data: GameData, sp: Species, mu: Matchup, ctx: StatContext): ScoreDetail {
  const wx = weatherOf(data, mu);
  const me = { ...fighter(data, sp, ctx), ...(wx ? { wx } : {}) };
  const foes = foeFighters(data, mu);
  let off = 0,
    bulk = 0;
  const moveVotes = new Map<string, number>();
  const perFoe: FoeDetail[] = mu.foeMons!.map((spec, i) => {
    const d = duel(data, me, foes[i]);
    if (spec.dmgMult) d.die /= spec.dmgMult;
    off += spec.weight * Math.log(1 / d.kill);
    bulk += spec.weight * Math.log(d.die);
    if (d.move) moveVotes.set(d.move, (moveVotes.get(d.move) ?? 0) + spec.weight);
    return {
      foe: foes[i].sp.types,
      move: d.move,
      foeId: spec.id,
      guard: spec.guard,
      weight: spec.weight,
      kill: d.kill,
      die: d.die,
      tn: d.tn,
      foeMove: d.foeMove,
    };
  });
  const offense = Math.exp(off),
    b = Math.exp(bulk);
  const bestMove = [...moveVotes.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  const score = mu.group === 'raid' && perFoe.length === 1 ? raidScore(perFoe[0].kill!, perFoe[0].die!) : Math.sqrt(offense * b);
  return { score, offense, bulk: b, bestMove, perFoe };
}

export function scoreIn(data: GameData, sp: Species, mu: Matchup, ctx: StatContext = DEFAULT_CONTEXT): ScoreDetail {
  if (mu.foeMons?.length) return scoreDuels(data, sp, mu, ctx);
  if (mu.bloc) {
    const r = blocScore(data, mu.bloc, sp, ctx);
    return { ...r, perFoe: [{ foe: mu.foes[0] ?? [], hit: r.offense, move: r.bestMove, bulk: r.bulk }] };
  }
  if (mu.legend) {
    const r = legendScore(data, mu.legend, sp, ctx);
    return { ...r, perFoe: [{ foe: mu.foes[0] ?? [], hit: r.offense, move: r.bestMove, bulk: r.bulk }] };
  }
  const st = battleStats(sp.stats, ctx, data.rules.rankStat);
  let off = 0,
    bulk = 0;
  const moveVotes = new Map<string, number>();
  const perFoe: FoeDetail[] = [];
  for (const foe of mu.foes) {
    const hit = bestHit(data, sp, st, ctx.level, foe);
    const b = bulkAgainst(data, sp, st, foe, mu.foeMoves);
    perFoe.push({ foe, hit: hit.value, move: hit.move, bulk: b });
    off += Math.log(Math.max(hit.value, 1));
    bulk += Math.log(Math.max(b, 1e-6));
    if (hit.move) moveVotes.set(hit.move, (moveVotes.get(hit.move) ?? 0) + 1);
  }
  const n = mu.foes.length || 1;
  const offense = Math.exp(off / n),
    b = Math.exp(bulk / n);
  const bestMove = [...moveVotes.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  return { score: Math.sqrt(offense * b), offense, bulk: b, bestMove, perFoe };
}

/**
 * Raw scores → grades where the median fully-evolved, non-legendary species at Lv100 R0 scores 100.
 * Returns a function so personal scores (level, rank, shiny) use the same scale.
 */
export function gradeScale(data: GameData, mu: Matchup): (raw: number) => number {
  return scaleFromMedian(gradeMedian(data, mu));
}

/** The median raw score `gradeScale` divides by: final non-legendary species in this matchup. */
export function gradeMedian(data: GameData, mu: Matchup): number {
  const ref = data.species
    .filter((s) => s.final && !s.legendary && !s.mythical)
    .map((s) => scoreIn(data, s, mu).score)
    .sort((a, b) => a - b);
  return ref[Math.floor(ref.length / 2)] || 1;
}

/** `gradeScale` from a median computed elsewhere (another thread). */
export const scaleFromMedian =
  (median: number) =>
  (raw: number): number =>
    (100 * raw) / median;

export function letter(grade: number): string {
  return grade >= 160 ? 'S' : grade >= 130 ? 'A' : grade >= 105 ? 'B' : grade >= 85 ? 'C' : 'D';
}
