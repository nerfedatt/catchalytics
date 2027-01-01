// Pokédex → Dex hunt, shiny mode: what to get first for the shiny dex bonus (docs/GAME-RULES.md §13, §14).
// The bonus counts species registered shiny, not the ones you keep: evolving a shiny registers every stage it reaches,
// so one shiny of a line's lowest missing stage opens the whole line, and can then be traded away. Shiny trades give a
// shiny of the same rarity as the one you give, within a daily quota per rarity read from the save. Market offers are
// save-seeded rolls and are never computed.
import { eggLayer } from './daycare.ts';
import { familyIndex } from './forms.ts';
import { itemStatus } from './hunt.ts';
import { REGIONS } from './regions.ts';
import { allMons, type MonPlace, type RawSave, type SaveMon } from './save.ts';
import type { Evolution, GameData, RegionKey, Species } from './types.ts';

/** Shiny trades a day by rarity (the game's WorldTrade caps): Common 2, +1 per Johto, Sinnoh and Kalos League won. */
const TRADE_CAPS = [2, 2, 1];
const COMMON_BADGES = ['Maître Johto', 'Maître Sinnoh', 'Maître Kalos'];
export const TRADE_TIERS = ['Common', 'Uncommon', 'Rare'] as const;

/** Rarity of the shiny trade that gives a species (0–2); null when it isn't traded as a shiny. */
export function shinyTradeTier(game: GameData, s: Species): number | null {
  const t = game.rules.trade;
  return s.legendary || s.mythical || s.unique || t?.quest?.includes(s.id) || t?.noShiny?.includes(s.id) ? null : Math.min(2, s.tier);
}

/** Where a shiny of a Pokémon comes from: the easiest way first. */
export type ShinySource =
  /** An egg, from a shiny of the family you own. */
  | { kind: 'egg'; parent: SaveMon }
  /** A shiny trade of this rarity (0–2), for a quest Pokémon once its quest is done. */
  | { kind: 'trade'; tier: number; quest: boolean }
  /** Elite ✦ of its legend zone, the end of its Legendary Mega Raid, or Arceus Elite: all after tier V, at 1% per Ball. */
  | { kind: 'elite' | 'megaRaid' | 'arceus' };

/**
 * How to get a shiny that can become `sp`, for a copy that is now `from`. Null when no way is known (event Pokémon, a
 * legend without a zone).
 */
export function shinySource(game: GameData, save: RawSave, from: Species, sp: Species): ShinySource | null {
  const byId = new Map(game.species.map((s) => [s.id, s]));
  const baseId = (s: Species) => (byId.has(s.id) ? s.id : ((game.forms ?? []).find((f) => f.id === s.id)?.base ?? s.id));
  const target = baseId(sp);
  const s = byId.get(target);
  if (!s || s.unique) return null;
  if (target === 493) return { kind: 'arceus' };
  const zones = game.rules.legend?.zones ?? [];
  if (s.legendary || s.mythical) {
    if (from.mega) return zones.some((z) => z.mega && z.id === from.id) ? { kind: 'megaRaid' } : null;
    const zone = zones.find((z) => z.id === from.id) ?? zones.find((z) => z.id === target || z.forms?.includes(from.id));
    return zone && !zone.noElite ? { kind: 'elite' } : null;
  }
  const family = familyIndex(game)(target);
  const reaches = (id: number): boolean => id === target || (byId.get(id)?.evo ?? []).some((e) => e.to !== id && reaches(e.to));
  const lays = eggLayer(game, save);
  const parent = allMons(save).find((x) => x.mon.shiny && family.includes(x.mon.id) && lays(x.mon))?.mon;
  if (parent && reaches(family[0])) return { kind: 'egg', parent };
  const t = game.rules.trade;
  const stages = family.flatMap((id) => byId.get(id) ?? []).filter((x) => !t?.noShiny?.includes(x.id) && reaches(x.id));
  if (!stages.length) return null;
  return { kind: 'trade', tier: Math.min(2, ...stages.map((x) => x.tier)), quest: !!t?.quest?.includes(target) };
}

export interface ShinyRegion {
  region: RegionKey;
  name: string;
  got: number;
  all: number;
  /** Bonus now and at the next step (fractions), and entries still needed to reach it (0: maxed). */
  bonus: number;
  next: number;
  need: number;
}

export interface ShinyStep {
  from: number;
  to: number;
  /** How it evolves: "Lv 21", an item, "trade", time or party conditions. */
  how: string;
  /** An item you don't have and can't buy yet. */
  blocked?: boolean;
}

export interface ShinyPick {
  /** Stages worth getting: each opens `opens.length` entries by evolving up (cheapest first). */
  starts: Species[];
  /** Entries the first start opens, in evolution order. */
  opens: number[];
  steps: ShinyStep[];
  /** Trade rarity (0 Common, 1 Uncommon, 2 Rare) of the first start; null when it can't be traded for. */
  tier: number | null;
  /** Shinies still needed to open the rest of the family (branches need one each). */
  family: number;
  /** Regions whose next bonus step this pick reaches on its own. */
  reaches: RegionKey[];
  /** On your shiny wish list. */
  wished: boolean;
  /** A shiny of the family you own that can lay its base form (1 egg in 16 is shiny). */
  parent?: SaveMon;
}

export interface ShinyEvolve {
  mon: SaveMon;
  where: MonPlace;
  opens: number[];
  steps: ShinyStep[];
}

export interface ShinySpare {
  mon: SaveMon;
  where: MonPlace;
  tier: number;
  /** You own another shiny of it. */
  dup: boolean;
}

export interface ShinyPlan {
  regions: ShinyRegion[];
  evolve: ShinyEvolve[];
  picks: ShinyPick[];
  spares: ShinySpare[];
  /** Today's shiny trades by rarity (Paris day): cap, used, left. */
  trades: { cap: number[]; used: number[]; left: number[] };
  wishes: number[];
  wishMax: number;
}

const parisDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(t));

type PlanSave = RawSave & {
  adv?: { badges?: string[] };
  worldDay?: { d?: string; ns?: number[] };
  tradeWish?: { id: number; shiny?: boolean }[];
  mons: (SaveMon & { fav?: boolean })[];
};

export function shinyPlan(game: GameData, save: RawSave, now: number): ShinyPlan {
  const S = save as PlanSave;
  const dex = save.dex ?? {};
  const quest = new Set(game.rules.trade?.quest ?? []);
  const byId = new Map(game.species.map((s) => [s.id, s]));
  const forms = game.forms ?? [];
  // The game's shinyGot: the species, or any of its forms, registered shiny.
  const got = new Set<number>();
  for (const s of game.species) if (dex[s.id]?.shiny) got.add(s.id);
  for (const f of forms) if (f.base != null && dex[f.id]?.shiny) got.add(f.base);
  const inPool = (s?: Species) => !!s && !s.legendary && !s.mythical && !quest.has(s.id);

  const regions: ShinyRegion[] = REGIONS.map((r) => {
    const pool = game.species.filter((s) => s.region === r.key && inPool(s));
    const n = pool.filter((s) => got.has(s.id)).length;
    const steps = game.rules.shinyDexSteps;
    const step = Math.min(steps, Math.floor((n * steps) / Math.max(1, pool.length)));
    const per = game.rules.shinyDexMax / steps;
    return {
      region: r.key,
      name: r.name,
      got: n,
      all: pool.length,
      bonus: step * per,
      next: Math.min(steps, step + 1) * per,
      need: step < steps ? Math.ceil(((step + 1) * pool.length) / steps) - n : 0,
    };
  });

  // Evolutions between species (a form counts for its base species, as in the shiny dex).
  const baseOf = (id: number) => (byId.has(id) ? id : (forms.find((f) => f.id === id)?.base ?? id));
  const kids = new Map<number, { to: number; e: Evolution }[]>();
  for (const s of game.species)
    for (const e of s.evo ?? []) {
      const to = baseOf(e.to);
      if (to !== s.id && byId.has(to)) kids.set(s.id, [...(kids.get(s.id) ?? []), { to, e }]);
    }
  const howOf = (e: Evolution): ShinyStep['how'] => {
    if (e.item === 'link-cable') return 'trade';
    const parts = [e.level ? `Lv ${e.level}` : '', e.item ? (game.itemNames[e.item] ?? e.item) : '', e.time ?? ''];
    if (e.party) parts.push(`with ${byId.get(e.party)?.name ?? e.party}`);
    return parts.filter(Boolean).join(' · ') || 'evolve';
  };
  const blockedItem = (e: Evolution) => !!e.item && e.item !== 'link-cable' && !itemStatus(game, save, e.item).ok;

  const open = new Set(got);
  /** Best path up from `id` (itself included): the stages it would open. */
  const best = (id: number, depth = 0): { ids: number[]; steps: ShinyStep[] } => {
    const self = inPool(byId.get(id)) && !open.has(id) ? [id] : [];
    let top = { ids: [] as number[], steps: [] as ShinyStep[] };
    for (const k of depth < 4 ? (kids.get(id) ?? []) : []) {
      const sub = best(k.to, depth + 1);
      if (sub.ids.length > top.ids.length)
        top = {
          ids: sub.ids,
          steps: [{ from: id, to: k.to, how: howOf(k.e), ...(blockedItem(k.e) ? { blocked: true } : {}) }, ...sub.steps],
        };
    }
    return { ids: [...self, ...top.ids], steps: top.steps };
  };
  // Trim the steps past the last stage opened.
  const trim = (p: { ids: number[]; steps: ShinyStep[] }) => {
    const last = p.ids[p.ids.length - 1];
    const i = p.steps.findIndex((s) => s.to === last);
    return { ids: p.ids, steps: p.steps.slice(0, i + 1) };
  };

  // Your shinies first: evolving them is free. What they open is then taken as done for the picks below.
  const mons = allMons(save);
  const evolve: ShinyEvolve[] = [];
  for (const { mon, where } of mons) {
    if (!mon.shiny) continue;
    const up = { ids: [] as number[], steps: [] as ShinyStep[] };
    for (const k of kids.get(baseOf(mon.id)) ?? []) {
      const sub = best(k.to);
      if (sub.ids.length > up.ids.length) {
        up.ids = sub.ids;
        up.steps = [{ from: mon.id, to: k.to, how: howOf(k.e), ...(blockedItem(k.e) ? { blocked: true } : {}) }, ...sub.steps];
      }
    }
    if (!up.ids.length) continue;
    const t = trim(up);
    evolve.push({ mon, where, opens: t.ids, steps: t.steps });
    for (const id of t.ids) open.add(id);
  }
  evolve.sort((a, b) => b.opens.length - a.opens.length || b.mon.level - a.mon.level);

  const tierOf = (s: Species) => shinyTradeTier(game, s);
  const lays = eggLayer(game, save);
  const layers = mons.filter((x) => x.mon.shiny && lays(x.mon)).map((x) => x.mon);
  const wishes = (S.tradeWish ?? []).filter((w) => w.shiny).map((w) => baseOf(w.id));
  const fam = familyIndex(game);
  const picks: ShinyPick[] = [];
  const seen = new Set<number>();
  for (const s of game.species) {
    const members = fam(s.id);
    const root = members[0];
    if (seen.has(root)) continue;
    seen.add(root);
    const opts = members
      .map((id) => byId.get(id))
      .filter((x): x is Species => !!x)
      .map((x) => ({ s: x, p: trim(best(x.id)), tier: tierOf(x) }));
    const most = Math.max(0, ...opts.map((o) => o.p.ids.length));
    if (!most) continue;
    // Cheapest rarity first, then the fewest evolutions left (the stage nearest the top needs the least work).
    const starts = opts.filter((o) => o.p.ids.length === most);
    starts.sort((a, b) => (a.tier ?? 9) - (b.tier ?? 9) || a.p.steps.length - b.p.steps.length);
    const first = starts[0];
    const missing = members.filter((id) => inPool(byId.get(id)) && !open.has(id));
    const below = (id: number): number[] => (kids.get(id) ?? []).flatMap((k) => [k.to, ...below(k.to)]);
    const tips = missing.filter((id) => !below(id).some((d) => missing.includes(d))).length;
    const count = new Map<RegionKey, number>();
    for (const id of first.p.ids) {
      const r = byId.get(id)!.region;
      count.set(r, (count.get(r) ?? 0) + 1);
    }
    const parent = layers.find((m) => fam(m.id)[0] === root);
    picks.push({
      ...(parent ? { parent } : {}),
      starts: starts.map((o) => o.s),
      opens: first.p.ids,
      steps: first.p.steps,
      tier: first.tier,
      family: tips,
      reaches: regions.filter((r) => r.need > 0 && (count.get(r.region) ?? 0) >= r.need).map((r) => r.region),
      wished: starts.some((o) => wishes.includes(o.s.id)),
    });
  }
  picks.sort((a, b) => b.opens.length - a.opens.length || (a.tier ?? 9) - (b.tier ?? 9) || b.reaches.length - a.reaches.length);

  // Spare shinies: tradeable, not in a team, nothing left to open by evolving them.
  const teams = new Set([...(save.team ?? []), ...Object.values(save.eventTeams ?? {}).flat()]);
  const shinyCount = new Map<number, number>();
  for (const { mon } of mons) if (mon.shiny) shinyCount.set(mon.id, (shinyCount.get(mon.id) ?? 0) + 1);
  const opening = new Set(evolve.map((x) => x.mon.uid));
  const spares: ShinySpare[] = [];
  for (const { mon, where } of mons) {
    const sp = byId.get(mon.id);
    if (!mon.shiny || !sp || where !== 'pc' || teams.has(mon.uid) || opening.has(mon.uid) || (mon as { fav?: boolean }).fav) continue;
    const tier = tierOf(sp);
    if (tier == null || sp.mega) continue;
    spares.push({ mon, where, tier, dup: (shinyCount.get(mon.id) ?? 0) > 1 });
  }
  spares.sort((a, b) => a.tier - b.tier || +b.dup - +a.dup || a.mon.level - b.mon.level);

  const badges = S.adv?.badges ?? [];
  const cap = TRADE_CAPS.map((c, i) => c + (i === 0 ? COMMON_BADGES.filter((b) => badges.includes(b)).length : 0));
  const day = S.worldDay?.d === parisDay(now) ? S.worldDay : undefined;
  const used = cap.map((_, i) => day?.ns?.[i] ?? 0);
  return {
    regions,
    evolve,
    picks,
    spares,
    trades: { cap, used, left: cap.map((c, i) => Math.max(0, c - used[i])) },
    wishes,
    wishMax: game.rules.trade?.wishMax ?? 5,
  };
}
