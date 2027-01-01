// Underground foes and runs, after the game's own rules (CONFIG.UNDERGROUND, functions `ce`, `W`, `ie`, `O`, `Te`).
// - Every floor has a wild fight (from floor 250 up to 2 extra), every 10th floor a camp (full heal and revive) then a guard.
// - Guards: the theme's 10 highest-BST Sinnoh species, all stats ×2, at the floor's higher foe rank.
// - Wild foes: the theme's pool over the regions you've finished. Foe level min(100, 30 + 0.7·(floor−1)).
// - A run ends when all 3 faint. There's no stat bonus for your theme-type Pokémon (removed in v0.4.82).
// - Fights are simulated turn by turn with statuses (battle.ts `simFight`), with our own random numbers.
import { cleanStatus, fighter, pickerHit, simFight, type Fighter, type Member } from './battle.ts';
import { teamFits } from './forms.ts';
import type { Candidate } from './teams.ts';
import type { GameData, Species, Theme } from './types.ts';

export interface FoeSpec {
  id: number;
  level: number;
  /** Rank; fractional for wild foes (the expected rank on that floor). */
  rank: number;
  statMult: number;
  guard: boolean;
  /** Share in a matchup score. */
  weight: number;
  /** Battle HP multiplier (raid bosses). */
  hpMult?: number;
  /** Damage multiplier on its attacks (raid bosses). */
  dmgMult?: number;
  /** A boss: boss status rules (raid bosses get `rageMax` in the game). */
  boss?: boolean;
}

const ug = (d: GameData) => d.rules.underground;

export const foeLevel = (d: GameData, floor: number): number => Math.min(100, Math.round(ug(d).lv0 + (floor - 1) * ug(d).step));

/** The floor's foe ranks (`ie`): wild foes are `high` with probability `p`, else `low`; guards are always `high`. */
export function foeRanks(d: GameData, floor: number): { low: number; high: number; p: number } {
  const r = ug(d).ranks;
  if (floor < r.from) return { low: 0, high: 0, p: 1 };
  const x = (floor - r.from) / r.every;
  if (x >= r.max) return { low: r.max, high: r.max, p: 1 };
  const high = Math.floor(x) + 1;
  return { low: high - 1, high, p: x % 1 };
}

/** Floor strength (`O`): ×1 until every rank is reached, then +`after` per floor. */
export const floorMult = (d: GameData, floor: number): number => {
  const r = ug(d).ranks;
  return 1 + Math.max(0, floor - (r.from + r.max * r.every)) * r.after;
};

export const themeOf = (d: GameData, key: string): Theme | undefined => d.rules.themes.find((t) => t.key === key);

/** Wild pool for the regions you've finished: the highest bound not above `dexMax` (the game uses at least 151). */
export function wildPool(theme: Theme, dexMax: number): number[] {
  const bounds = Object.keys(theme.wild)
    .map(Number)
    .sort((a, b) => a - b);
  const b = bounds.filter((x) => x <= Math.max(151, dexMax)).pop() ?? bounds[0];
  const pool = theme.wild[b] ?? [];
  return pool.length ? pool : theme.guards;
}

/** How much guards weigh in a species' Underground score. Guards decide where runs end, so they count for half. */
export const GUARD_SHARE = 0.5;

/** The foes a Pokémon meets around one floor, weighted: wild foes (expected rank) and that floor's guards. */
export function undergroundFoes(d: GameData, theme: Theme, floor: number, dexMax: number, guardShare = GUARD_SHARE): FoeSpec[] {
  const level = foeLevel(d, floor),
    rk = foeRanks(d, floor),
    mult = floorMult(d, floor);
  const wild = wildPool(theme, dexMax),
    guards = theme.guards;
  const ws = guards.length ? 1 - guardShare : 1;
  return [
    ...wild.map((id) => ({ id, level, rank: rk.low + rk.p * (rk.high - rk.low), statMult: mult, guard: false, weight: ws / wild.length })),
    ...guards.map((id) => ({
      id,
      level,
      rank: rk.high,
      statMult: mult * ug(d).guardMult,
      guard: true,
      weight: guardShare / guards.length,
    })),
  ];
}

export function foeFighter(d: GameData, sp: Species, spec: Pick<FoeSpec, 'level' | 'rank' | 'statMult' | 'hpMult' | 'boss'>): Fighter {
  const f = fighter(d, sp, { level: spec.level, rank: spec.rank, shinyBonus: 0, statMult: spec.statMult });
  return { ...f, ...(spec.hpMult ? { hp: Math.round(f.hp * spec.hpMult) } : {}), ...(spec.boss ? { boss: true } : {}) };
}

const trainerDamage = (d: GameData) => d.rules.battle.enemyDamage.trainer ?? 0.9;

export interface GuardResult {
  id: number;
  /** Survives this guard in at least half the simulated fights. */
  won: boolean;
  /** Share of simulated fights the team survives. */
  winRate: number;
  /** Mean team battle HP left after the fights it survives, as a share of full HP. */
  hpLeft: number;
}

/** Simulated fights per guard in a guard check. */
export const GUARD_SIMS = 200;

/** Your team (full HP and no status, as after the camp before every guard) against each guard of the theme on `floor`. */
export function guardCheck(d: GameData, team: Fighter[], theme: Theme, floor: number, sims = GUARD_SIMS): GuardResult[] {
  const byId = new Map(d.species.map((s) => [s.id, s]));
  const rk = foeRanks(d, floor);
  const full = team.reduce((s, f) => s + f.hp, 0);
  const rand = mulberry32(floor * 104729 + team.reduce((s, f) => s + f.sp.id * 31 + f.stats.atk, 0));
  return theme.guards.map((id) => {
    const foe = foeFighter(d, byId.get(id)!, { level: foeLevel(d, floor), rank: rk.high, statMult: floorMult(d, floor) * ug(d).guardMult });
    let wins = 0,
      left = 0;
    for (let i = 0; i < sims; i++) {
      const members: Member[] = team.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
      if (simFight(d, members, foe, trainerDamage(d), rand).survived) {
        wins++;
        left += members.reduce((s, m) => s + Math.max(0, m.hp), 0) / full;
      }
    }
    return { id, won: wins / sims >= 0.5, winRate: wins / sims, hpLeft: wins ? left / wins : 0 };
  });
}

/**
 * The team the game's own picker would suggest for a theme: the best three by mean score against the theme's guards at
 * Lv100 (no rank, no ×2), one per species. Score: my hit × my HP ÷ their hit, whose floor is a tenth of my HP. It looks
 * neither at the floors' stat boosts nor at how the three cover each other.
 */
export function gamePick(d: GameData, theme: Theme, pool: readonly Candidate[], size = 3): Candidate[] {
  const byId = new Map(d.species.map((s) => [s.id, s]));
  const foes = theme.guards.map((id) => fighter(d, byId.get(id)!, { level: 100, rank: 0, shinyBonus: 0 }));
  const scored = pool
    .map((c) => {
      const me = fighter(d, c.sp, c.ctx);
      const score = foes.reduce((a, t) => a + (pickerHit(d, me, t) * me.hp) / Math.max(1, me.hp / 10, pickerHit(d, t, me)), 0);
      return { c, score };
    })
    .sort((a, b) => b.score - a.score);
  const team: Candidate[] = [];
  for (const { c } of scored) {
    if (team.length >= size) break;
    if (team.every((t) => t.sp.id !== c.sp.id) && teamFits(d, team, c)) team.push(c);
  }
  return team;
}

/** Small seeded PRNG for our own estimates (never the game's seed: we don't predict its draws). */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RunEstimate {
  start: number;
  /** Share of runs that clear the start floor's guard. */
  firstGuard: number;
  /** Floors reached: 25th, 50th and 75th percentile over the simulated runs. */
  p25: number;
  median: number;
  p75: number;
  /** Share of runs that faint within 10 floors of the start. */
  earlyWipe: number;
  /** Mean gem value of the run's loot, in shards (see `floorGemValue`). */
  gems: number;
}

/**
 * A geode's worth in shards, by tier: the shop price of its gem (`GEM_PRICE`), counting the chance that opening it
 * upgrades the tier (`GEODE_UP`, a chain). Tier 4 (Supreme geode) is priced like the shop's Supreme gem.
 */
export function geodeValues(d: GameData): number[] {
  const p = ug(d).gemPrice ?? [],
    up = ug(d).geodeUp ?? [];
  const v: number[] = [];
  for (let t = p.length - 1; t >= 0; t--) v[t] = t < up.length ? (1 - up[t]) * p[t] + up[t] * (v[t + 1] ?? p[t]) : p[t];
  return v;
}

/**
 * Expected gem value (shards plus geodes priced by `geodeValues`) of clearing one floor, after the game's loot code:
 * `wallRolls` rolls on the floor's band, each doubled with chance (bonus − 1), and on guard floors `guardShards`·bonus
 * shards plus `guardRolls` rolls among guard items (weights `g`, if any). bonus = START_BONUS of the start floor ×
 * LOOT_MULT. Floors below the start give nothing. Supreme geodes need Mega Evolution unlocked (`mega`).
 */
export function floorGemValue(d: GameData, floor: number, start: number, mega = true): number {
  const u = ug(d),
    L = u.loot;
  if (!L || floor < start) return 0;
  const bonus = (u.startBonus?.[start] ?? 1) * (u.lootMult ?? 1);
  let band = 0;
  L.bands.forEach((b, i) => {
    if (floor >= b) band = i;
  });
  const geo = geodeValues(d);
  const roll = (guard: boolean) => {
    let w = 0,
      v = 0;
    for (const it of L.items) {
      const wi = ((guard && it.g) || it.w)[band] ?? 0;
      if (wi <= 0 || (guard && !it.guard) || (it.tier === 4 && !mega)) continue;
      w += wi;
      if (it.kind === 'shards') v += wi * L.shards[band];
      else if (it.kind === 'geode') v += wi * (geo[it.tier ?? 0] ?? 0);
    }
    return w ? v / w : 0;
  };
  const perRoll = Math.min(2, bonus);
  let value = L.wallRolls * perRoll * roll(false);
  if (floor % u.guardEvery === 0) value += L.guardShards[band] * bonus + L.guardRolls * perRoll * roll(true);
  return value;
}

/** The start floor with the most expected gem value among the estimates. */
export const bestStart = (runs: RunEstimate[]): RunEstimate | undefined =>
  runs.reduce<RunEstimate | undefined>((a, r) => (!a || r.gems > a.gems ? r : a), undefined);

/**
 * Monte Carlo of whole runs from `start` (our own random foes, camps, ranks and fights with statuses).
 * `seed` gives another set of draws, so an estimate can be checked on runs it wasn't picked from.
 * Camps: one before every guard plus a 17% chance per floor (CONFIG.UNDERGROUND.CAMP), each a full heal.
 */
export function estimateRun(
  d: GameData,
  team: Fighter[],
  theme: Theme,
  start: number,
  dexMax: number,
  runs = 120,
  maxFloor = 400,
  mega = true,
  seed = 0,
): RunEstimate {
  const byId = new Map(d.species.map((s) => [s.id, s]));
  const wild = wildPool(theme, dexMax).map((id) => byId.get(id)!);
  const guards = theme.guards.map((id) => byId.get(id)!);
  const rand = mulberry32(seed * 15485863 + start * 7919 + team.reduce((s, f) => s + f.sp.id * 31 + f.stats.atk, 0));
  const camp = 0.17,
    extra = ug(d).extraFights ?? { from: 250, to: 400, max: 2 };
  const ends: number[] = [];
  // Loot value cleared up to each floor (floors start … f − 1), for the gem value of a run that faints on f.
  const cum = [0];
  for (let f = 1; f <= maxFloor; f++) cum[f] = cum[f - 1] + floorGemValue(d, f - 1, start, mega);
  let firstOk = 0;
  const foeCache = new Map<string, Fighter>();
  const foeAt = (sp: Species, floor: number, rank: number, mult: number) => {
    const key = `${sp.id}|${foeLevel(d, floor)}|${rank}|${mult}`;
    let f = foeCache.get(key);
    if (!f) foeCache.set(key, (f = foeFighter(d, sp, { level: foeLevel(d, floor), rank, statMult: mult })));
    return f;
  };
  for (let r = 0; r < runs; r++) {
    const members: Member[] = team.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
    const heal = () =>
      members.forEach((m) => {
        m.hp = m.f.hp;
        m.st = cleanStatus();
      });
    let floor = start,
      alive = true;
    for (; floor <= maxFloor && alive; floor++) {
      const rk = foeRanks(d, floor),
        mult = floorMult(d, floor);
      // Extra fights (`EXTRA_FIGHTS`): the fractional part is one more fight with that chance. Each fight rolls its own rank.
      const ex = floor > extra.from ? extra.max * Math.min(1, (floor - extra.from) / (extra.to - extra.from)) : 0;
      const nWild = 1 + Math.floor(ex) + (ex % 1 && rand() < ex % 1 ? 1 : 0);
      for (let i = 0; i < nWild && alive; i++) {
        const wildRank = rk.p >= 1 || rk.low === rk.high || rand() < rk.p ? rk.high : rk.low;
        alive = simFight(d, members, foeAt(wild[Math.floor(rand() * wild.length)], floor, wildRank, mult), trainerDamage(d), rand).survived;
      }
      if (!alive) break;
      if (rand() < camp) heal();
      if (floor % ug(d).guardEvery === 0) {
        heal();
        alive = simFight(
          d,
          members,
          foeAt(guards[Math.floor(rand() * guards.length)], floor, rk.high, mult * ug(d).guardMult),
          trainerDamage(d),
          rand,
        ).survived;
        if (floor === start && alive) firstOk++;
        // A guard loss ends the run on this floor, like the game's "fainted on floor N" (without this the loop's
        // `floor++` ran first: one floor too deep, with that floor's loot).
        if (!alive) break;
      }
    }
    ends.push(Math.min(floor, maxFloor));
  }
  ends.sort((a, b) => a - b);
  const q = (p: number) => ends[Math.min(ends.length - 1, Math.floor(p * ends.length))];
  return {
    start,
    firstGuard: start % ug(d).guardEvery === 0 ? firstOk / runs : 1,
    p25: q(0.25),
    median: q(0.5),
    p75: q(0.75),
    earlyWipe: ends.filter((f) => f < start + 10).length / runs,
    gems: ends.reduce((a, f) => a + cum[f], 0) / runs,
  };
}

/**
 * Start-floor hint: the highest start floor whose guards the team each survives at least half the time (from full HP, after the camp),
 * checked at 150 (rank II guards) and 100 (rank I); otherwise 75, whose first guard is at 80 (rank 0).
 */
export function startFloorHint(d: GameData, team: Fighter[], theme: Theme): { floor: number; checks: Record<number, GuardResult[]> } {
  const checks: Record<number, GuardResult[]> = {};
  for (const f of [150, 100, 80]) checks[f] = guardCheck(d, team, theme, f);
  const floor = checks[150].every((g) => g.won) ? 150 : checks[100].every((g) => g.won) ? 100 : 75;
  return { floor, checks };
}
