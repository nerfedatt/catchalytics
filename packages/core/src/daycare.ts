// Day Care planner (v0.6.40+): what the supports bring on average, and the best ones you own for a goal. The rules are
// read from the game's code (docs/GAME-RULES.md). Everything here is an average rate: no egg, find or geode is predicted.
// - A support counts as its base species and its rank sets the value (`v[rank]`). `each` and `add` effects can be used
//   twice; any other counts once. Mew copies the other support if it's one of those, Victini gives the other one more
//   rank, and Diancie raises the low geodes of a geode support.
// - One egg every `eggMin` minutes whatever the number of boarders, less the minutes of the berries given; the boarder
//   that lays is drawn at random. Four incubators and the hatching time cap it. A double egg shares one incubator.
// - Searches run while you're away too, but only for the first `offlineH` hours.
import { allSpecies, familyIndex } from './forms.ts';
import { baseSpeciesId } from './regions.ts';
import { allMons, type RawSave, type SaveMon } from './save.ts';
import { geodeValues } from './underground.ts';
import { xpForNext } from './xp.ts';
import type { GameData, Species, SupportRule } from './types.ts';

const DITTO = 132;
const DAY = 1440;
const MAX_RANK = 5;

export type DayCareGoal = 'xp' | 'eggs' | 'shiny' | 'money' | 'geodes' | 'candies';

/** A support species' effect. `aim`: what a `seek` one brings back, or the types a `typexp` one helps. */
export interface SupportEffect {
  key: string;
  rule: SupportRule;
  aim: string | string[] | null;
}

/** An effect in place, once Mew and Victini are counted. `n`: the index of its value (rank, +1 with Victini). */
interface Active extends SupportEffect {
  n: number;
}

/** What the Day Care gives per day, on average. */
export interface DayCareOutput {
  /** Family candies an hour: all of them, and those of a family with a member below Lv100. */
  candiesPerHour: number;
  usefulPerHour: number;
  /** Eggs, and the most your incubators can hatch if you open each one as soon as it's ready. */
  eggs: number;
  eggCap: number;
  shinyEggs: number;
  money: number;
  rare: number;
  xl: number;
  big: number;
  /** Geodes by tier (4: Supreme), and their worth in shards. */
  geodes: number[];
  gems: number;
  /** Berries found, by key. */
  berries: Record<string, number>;
  /** XL, Big and Rare Candies in Big candies (a Rare Candy counted at Lv99, rank 0). */
  bigEq: number;
  /** Day Care points. */
  points: number;
}

export interface DayCarePlan {
  mons: SaveMon[];
  out: DayCareOutput;
  /** The goal's figure, and how many times the one without any support it is (null from zero). */
  value: number;
  ratio: number | null;
}

/** One effect in the list of all supports. */
export interface SupportRow extends SupportEffect {
  /** Species that have it. */
  ids: number[];
  /** Your best one, if any, and whether it's in place. */
  best: SaveMon | null;
  placed: boolean;
  /** Its badge is still missing. */
  locked: boolean;
}

export interface DayCareStatus {
  level: number;
  maxLevel: number;
  points: number;
  /** Points of the next level, and what it opens. */
  next: number | null;
  opens: 'slots' | 'eggs' | 'support' | null;
  places: { slots: number; eggs: number; support: number };
  boarders: SaveMon[];
  supports: { mon: SaveMon; heldUntil: number | null }[];
  ditto: SaveMon | null;
  /** You own a Ditto, so eggs can be laid. */
  hasDitto: boolean;
}

/** The value of an effect at index `n`. */
export function supportValue(e: SupportEffect, n: number): number {
  const v = e.rule.v;
  const list = typeof v === 'object' && !Array.isArray(v) ? v[String(e.aim)] : v;
  return Array.isArray(list) ? list[Math.min(n, list.length - 1)] : (list ?? 1);
}

/** The effect of a Pokémon as a support; null if it has none (a Mega, a Ditto that isn't shiny, any other species). */
export function supportEffect(game: GameData, mon: { id: number; shiny?: boolean }): SupportEffect | null {
  const sups = game.rules.dayCare?.supports;
  const form = game.forms?.find((f) => f.id === mon.id);
  if (!sups || form?.mega) return null;
  const id = form?.base ?? baseSpeciesId(mon.id);
  if (id === DITTO && !mon.shiny) return null;
  const hit = Object.entries(sups).find(([, r]) => r.mons.includes(id));
  return hit ? { key: hit[0], rule: hit[1], aim: hit[1].of?.[id] ?? null } : null;
}

const stacks = (e: SupportEffect) => !!(e.rule.each || e.rule.add);
const unlocked = (save: RawSave, r: SupportRule) =>
  !r.badge || !!(save.adv as { badges?: string[] } | undefined)?.badges?.includes(r.badge);

/** Whether the game lets these two supports be placed together. */
function fits(a: SupportEffect, b: SupportEffect): boolean {
  const ok = (x: SupportEffect, y: SupportEffect) =>
    x.key === 'copy' ? stacks(y) : x.key === 'lift' ? typeof y.rule.v === 'object' : x.key === 'polish' ? y.key === 'geode' : true;
  return (a.key !== b.key || stacks(a)) && ok(a, b) && ok(b, a);
}

function activeOf(game: GameData, mons: SaveMon[]): Active[] {
  const list = mons.flatMap((mon) => {
    const e = supportEffect(game, mon);
    return e ? [{ mon, e }] : [];
  });
  const lift = list.some((x) => x.e.key === 'lift');
  return list.flatMap((x): Active[] => {
    const src = x.e.key === 'copy' ? list.find((y) => y !== x && stacks(y.e)) : x;
    if (!src) return [];
    const up = lift && typeof src.e.rule.v === 'object' ? 1 : 0;
    return [{ ...src.e, n: Math.min(MAX_RANK, src.mon.rank ?? 0) + up }];
  });
}

const typesOf = (game: GameData) => {
  const byId = new Map<number, Species>(allSpecies(game).map((s) => [s.id, s]));
  return (id: number) => byId.get(id) ?? byId.get(baseSpeciesId(id));
};

/** Extra family candy for a boarder of these types (0.5: +50%). The bonuses of two EXP supports add up. */
const candyBonus = (active: Active[], types: string[]) =>
  active.reduce(
    (a, e) => a + (e.key === 'xp' || (e.key === 'typexp' && types.some((t) => (e.aim as string[]).includes(t))) ? supportValue(e, e.n) : 0),
    0,
  );

/** The family candy bonus each boarder gets from the supports in place now. */
export function supportCandyBonus(game: GameData, save: RawSave): (mon: SaveMon) => number {
  const active = activeOf(game, placedSupports(save));
  if (!active.length) return () => 0;
  const sp = typesOf(game);
  return (mon) => candyBonus(active, sp(mon.id)?.types ?? []);
}

const placedSupports = (save: RawSave) => (save.pension?.mons ?? []).filter((x) => x.sup && !x.lay).map((x) => x.mon);

/** Odds of each geode tier (0 to 4) for a geode support at index `n`. Tier 4 needs Mega Evolution. */
export function geodeOdds(rule: SupportRule, n: number, mega = true, polish = false): number[] {
  const s = rule.up?.[Math.min(n, (rule.up?.length ?? 1) - 1)] ?? 0;
  const up = [s, s, ...(rule.top ?? [])];
  const max = mega ? 4 : 3;
  const p = [0, 0, 0, 0, 0];
  let left = 1;
  for (let t = 0; t <= max; t++) {
    const go = t < max ? (up[t] ?? 0) : 0;
    p[t] = left * (1 - go);
    left *= go;
  }
  return polish ? [0, p[0], p[1] + p[2], p[3], p[4]] : p;
}

export function dayCareStatus(game: GameData, save: RawSave): DayCareStatus | null {
  const R = game.rules.dayCare;
  if (!R?.supports) return null;
  const mons = save.pension?.mons ?? [];
  const points = save.pension?.pts ?? 0;
  const done = R.levels.filter(([p]) => points >= p).length;
  const inUse = {
    slots: mons.filter((x) => !x.sup && !x.lay).length,
    eggs: save.pension?.eggs?.length ?? 0,
    support: mons.filter((x) => x.sup && !x.lay).length,
  };
  // As the game counts them: opened by levels, had before, or in use.
  const place = (k: 'slots' | 'eggs' | 'support') =>
    Math.min(R.places[k], Math.max(1 + R.levels.slice(0, done).filter(([, w]) => w === k).length, save.pension?.open?.[k] ?? 1, inUse[k]));
  return {
    level: done + 1,
    maxLevel: R.levels.length + 1,
    points,
    next: R.levels[done]?.[0] ?? null,
    opens: R.levels[done]?.[1] ?? null,
    places: { slots: place('slots'), eggs: place('eggs'), support: place('support') },
    boarders: mons.filter((x) => !x.sup && !x.lay).map((x) => x.mon),
    supports: mons
      .filter((x) => x.sup && !x.lay)
      .map((x) => {
        const hold = supportEffect(game, x.mon)?.rule.hold;
        return { mon: x.mon, heldUntil: hold && x.at ? x.at + hold * 3_600_000 : null };
      }),
    ditto: mons.find((x) => x.lay)?.mon ?? null,
    hasDitto: allMons(save).some((x) => (x.where === 'pc' || x.where === 'daycare') && baseSpeciesId(x.mon.id) === DITTO),
  };
}

/** Whether a boarder can lay: not Ditto, not a legend (Manaphy and Phione aside), a quest Pokémon once you own one. */
export function eggLayer(game: GameData, save: RawSave): (m: { id: number }) => boolean {
  const R = game.rules.dayCare;
  const sp = typesOf(game);
  const noEgg = new Set(R?.noEgg),
    quest = new Set(R?.questEgg),
    layers = new Set(R?.lays);
  return (m) => {
    const s = sp(m.id);
    const base = s?.base ?? baseSpeciesId(m.id);
    if (base === DITTO || (noEgg.has(base) && !(quest.has(base) && save.dex?.[base]?.caught))) return false;
    return layers.has(base) || !(s?.legendary || s?.mythical);
  };
}

export interface DayCareOptions {
  /** Laying berries you give a day, by key. */
  fed?: Record<string, number>;
  /** Mega Evolution is unlocked (Supreme geodes). */
  mega?: boolean;
  /** How many plans to return per goal. */
  limit?: number;
}

export interface DayCarePlanner {
  status: DayCareStatus;
  /** With your supports of now, and with none. */
  now: DayCareOutput;
  none: DayCareOutput;
  /** The best supports you own for a goal, best first. Empty: none helps. */
  plans: (goal: DayCareGoal) => DayCarePlan[];
  valueOf: (goal: DayCareGoal, out: DayCareOutput) => number;
  supports: SupportRow[];
}

export function dayCarePlanner(
  game: GameData,
  save: RawSave,
  { fed = {}, mega = true, limit = 4 }: DayCareOptions = {},
): DayCarePlanner | null {
  const R = game.rules.dayCare;
  const status = dayCareStatus(game, save);
  if (!R || !status) return null;
  const sp = typesOf(game);
  const fam = familyIndex(game);
  const owned = allMons(save).filter((x) => x.where === 'pc' || x.where === 'daycare');
  const levelling = new Set(owned.filter((x) => x.mon.level < 100).map((x) => fam(x.mon.id)[0]));
  const lays = eggLayer(game, save);
  const geo = geodeValues(game);
  const X = game.rules.xp;
  const bigXp = (X?.candies['exp-candy-big'] ?? 1e6) * (X?.candyMult ?? 1);
  const xlInBig = (X?.candies['exp-candy-xl'] ?? 0) / (X?.candies['exp-candy-big'] ?? 1e6);
  const rareInBig = X ? xpForNext(game, 99) / bigXp : 0;

  const evaluate = (mons: SaveMon[]): DayCareOutput => {
    const on = activeOf(game, mons);
    const used = new Set(mons.map((m) => m.uid));
    const boarders = status.boarders.filter((m) => !used.has(m.uid));
    const one = (key: string) => on.find((e) => e.key === key);
    const out: DayCareOutput = {
      candiesPerHour: 0,
      usefulPerHour: 0,
      eggs: 0,
      eggCap: 0,
      shinyEggs: 0,
      money: 0,
      rare: 0,
      xl: 0,
      big: 0,
      geodes: [0, 0, 0, 0, 0],
      gems: 0,
      berries: {},
      bigEq: 0,
      points: 0,
    };
    for (const m of boarders) {
      const n = (60 / R.candyMin) * (m.shiny ? R.shinyMult : 1) * (1 + candyBonus(on, sp(m.id)?.types ?? []));
      out.candiesPerHour += n;
      if (levelling.has(fam(m.id)[0])) out.usefulPerHour += n;
    }
    const berry = (k: string, n: number) => (out.berries[k] = (out.berries[k] ?? 0) + n);
    const kinds = Object.keys(R.berries);
    const polish = !!one('polish');
    for (const e of on) {
      const v = supportValue(e, e.n);
      if (e.key === 'money') out.money += v * 24;
      else if (e.key === 'sweet') out.rare += 24 / v;
      else if (e.key === 'candy') out[e.rule.size?.[e.n] === 'big' ? 'big' : 'xl'] += DAY / v;
      else if (e.key === 'seek') berry(String(e.aim), DAY / v);
      else if (e.key === 'find') {
        const belue = e.rule.shiny?.[e.n] ?? 0;
        (e.rule.odds?.[e.n] ?? []).forEach((p, i) => berry(kinds[i], ((DAY / v) * (i ? p : p - belue)) / 100));
        if (belue) berry(R.shinyBerry, ((DAY / v) * belue) / 100);
      } else if (e.key === 'geode') geodeOdds(e.rule, e.n, mega, polish).forEach((p, t) => (out.geodes[t] += (p * 24) / v));
    }
    out.gems = out.geodes.reduce((a, n, t) => a + n * (geo[t] ?? 0), 0);
    out.bigEq = out.big + out.xl * xlInBig + out.rare * rareInBig;

    // Eggs: the berries you give plus the ones found, biggest first. Tropius's stock makes so many of them worth more.
    const parents = boarders.filter(lays);
    let fedMin = 0;
    if (parents.length && status.hasDitto) {
      const juice = one('juice');
      let boosted = juice ? DAY / (juice.rule.every ?? 20) : 0;
      let minutes = DAY;
      for (const [k, min] of Object.entries(R.berries).sort((a, b) => b[1] - a[1])) {
        const n = (fed[k] ?? 0) + (out.berries[k] ?? 0);
        const up = Math.min(boosted, n);
        boosted -= up;
        fedMin += n * min;
        minutes += min * (n + up * (juice ? supportValue(juice, juice.n) : 0));
      }
      const hatch = one('hatch');
      const twins = 1 + (hatch?.rule.two?.[hatch.n] ?? 0) / 100;
      const hatchMin = hatch ? Math.min(R.hatchMin, supportValue(hatch, hatch.n)) : R.hatchMin;
      const cap = (status.places.eggs * DAY) / hatchMin;
      out.eggCap = cap * twins;
      out.eggs = Math.min(cap, minutes / R.eggMin) * twins;
      const rate = parents.reduce((a, m) => a + (m.shiny ? R.parentRate : R.shinyRate), 0) / parents.length;
      const ditto = one('eggs');
      const belue = Math.min(1, (out.berries[R.shinyBerry] ?? 0) / out.eggs);
      out.shinyEggs = out.eggs * rate * (ditto ? supportValue(ditto, ditto.n) : 1) * (1 + (R.shinyBerryMult - 1) * belue);
    }
    out.points = boarders.length * (DAY / R.candyMin) * R.points.xp + fedMin * R.points.berry + out.eggs * R.points.egg;
    return out;
  };

  const valueOf = (goal: DayCareGoal, o: DayCareOutput): number =>
    ({ xp: o.usefulPerHour, eggs: o.eggs, shiny: o.shinyEggs, money: o.money, geodes: o.gems, candies: o.bigEq })[goal];

  // Your best of each effect: two when it can be used twice. On a tie, the one in place, then one that isn't boarding
  // or in your team.
  const team = new Set(save.team ?? []);
  const placed = new Set(status.supports.map((x) => x.mon.uid));
  const boarding = new Set(status.boarders.map((m) => m.uid));
  const cost = (m: SaveMon) => (placed.has(m.uid) ? 0 : boarding.has(m.uid) ? 3 : team.has(m.uid) ? 2 : 1);
  const groups = new Map<string, { e: SupportEffect; mons: SaveMon[] }>();
  const keyOf = (e: SupportEffect) => `${e.key}:${e.aim ?? ''}`;
  for (const { mon } of owned) {
    const e = supportEffect(game, mon);
    if (!e) continue;
    const g = groups.get(keyOf(e)) ?? { e, mons: [] };
    g.mons.push(mon);
    groups.set(keyOf(e), g);
  }
  for (const g of groups.values()) g.mons.sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || cost(a) - cost(b) || a.level - b.level);
  const pool = [...groups.values()]
    .filter((g) => unlocked(save, g.e.rule))
    .flatMap((g) => g.mons.slice(0, stacks(g.e) ? 2 : 1).map((mon) => ({ mon, e: g.e })));

  const none = evaluate([]);
  const now = evaluate(status.supports.map((x) => x.mon));
  let sets: { mons: SaveMon[]; out: DayCareOutput }[] | null = null;
  const allSets = () => {
    if (sets) return sets;
    sets = pool.map((p) => ({ mons: [p.mon], out: evaluate([p.mon]) }));
    if (status.places.support > 1)
      for (let i = 0; i < pool.length; i++)
        for (let j = i + 1; j < pool.length; j++)
          if (fits(pool[i].e, pool[j].e)) sets.push({ mons: [pool[i].mon, pool[j].mon], out: evaluate([pool[i].mon, pool[j].mon]) });
    return sets;
  };
  const plans = (goal: DayCareGoal): DayCarePlan[] => {
    const base = valueOf(goal, none);
    const ranked = allSets()
      .map((s) => ({ ...s, value: valueOf(goal, s.out) }))
      .filter((s) => s.value > base + 1e-9)
      .sort((a, b) => b.value - a.value || a.mons.length - b.mons.length);
    const picks: typeof ranked = [];
    // Two supports with the same effect and rank are the same plan: only the handiest is listed.
    const seen = new Set<string>();
    const sign = (m: SaveMon) => `${keyOf(supportEffect(game, m)!)}:${m.rank ?? 0}`;
    for (const s of ranked) {
      if (picks.length >= limit) break;
      // A pair whose second support adds nothing is the plan of the first one alone.
      const idle = s.mons.length > 1 && s.mons.some((m) => valueOf(goal, evaluate(s.mons.filter((x) => x !== m))) >= s.value - 1e-9);
      const k = s.mons.map(sign).sort().join('+');
      if (idle || seen.has(k)) continue;
      seen.add(k);
      picks.push(s);
    }
    return picks.map((s) => ({ ...s, ratio: base > 0 ? s.value / base : null }));
  };

  const supports: SupportRow[] = Object.entries(R.supports).flatMap(([key, rule]) => {
    const aims = new Map<string, { aim: SupportEffect['aim']; ids: number[] }>();
    for (const id of rule.mons) {
      const aim = rule.of?.[id] ?? null;
      const a = aims.get(String(aim)) ?? { aim, ids: [] };
      a.ids.push(id);
      aims.set(String(aim), a);
    }
    return [...aims.values()].map(({ aim, ids }) => {
      const e = { key, rule, aim };
      const mons = groups.get(keyOf(e))?.mons ?? [];
      return { ...e, ids, best: mons[0] ?? null, placed: mons.some((m) => placed.has(m.uid)), locked: !unlocked(save, rule) };
    });
  });
  return { status, now, none, plans, valueOf, supports };
}
