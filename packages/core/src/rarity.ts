// Rarity tiers, ported from the game's own rule (v0.6.22, `tierOf`).
// 0 common, 1 uncommon, 2 rare, 3 legendary, 4 unique, 5 supreme. Rarity decides rank-up gem tier and trade rules.
import type { RawSpecies } from './types.ts';

type Evolutions = Record<string, { to: number }[]>;
type Habitats = Record<string, Record<string, Record<string, number> | number>>;

/** A dex entry as the game holds it at runtime: forms carry `num` (their base), Megas `mega`, event Pokémon `unique`. */
export type DexEntry = RawSpecies & { num?: number; mega?: boolean; unique?: boolean };

export const SUPREME = 5;
/** Supreme since v0.6.40, with all its forms. */
const ARCEUS = 493;

/** The gem tier a species ranks with: Supreme gems (4) for a Supreme Mega or Arceus, else its tier up to legendary (3). */
export function gemTierOf(sp: { tier: number; mythical?: boolean }): number {
  return sp.tier === SUPREME ? 4 : Math.max(0, Math.min(3, sp.mythical ? 3 : sp.tier));
}

export function computeTiers(
  /** The game's runtime dex: POKEDEX plus the forms its UNOWN, SPECIALS and FORMS modules push. */
  dexList: DexEntry[],
  evolutions: Evolutions,
  habitats: Habitats,
  tierMin: Record<string, number> = {},
  /** The FORMS module's form → base species (`FORMS.baseOf`). Unown letters and event Pokémon aren't in it. */
  formBase: Record<number, number> = {},
): Map<number, number> {
  const dex = new Map(dexList.map((p) => [p.id, p]));
  const baseOf = (id: number) => formBase[id] ?? id;

  // Pre-evolution links, skipping babies (the game doesn't count them).
  const from = new Map<number, number>();
  for (const [f, list] of Object.entries(evolutions)) for (const e of list) if (!from.has(e.to)) from.set(e.to, +f);
  const pre = (id: number): number | null => {
    const f = from.get(id);
    return f != null && dex.has(f) && !dex.get(f)!.baby ? f : null;
  };
  const children = new Map<number, number[]>();
  for (const id of from.keys()) {
    const p = pre(id);
    if (p != null) children.set(p, [...(children.get(p) ?? []), id]);
  }
  const family = (id: number): number[] => {
    let root = id;
    for (let p = pre(root); p != null; p = pre(p)) root = p;
    const out: number[] = [];
    const walk = (n: number) => {
      out.push(n);
      for (const c of children.get(n) ?? []) {
        const s = dex.get(c);
        if (s && !s.legendary && !s.mythical && !s.mega) walk(c);
      }
    };
    walk(root);
    return out;
  };
  const sum = (s?: { stats?: Record<string, number> }) => Object.values(s?.stats ?? {}).reduce((a, b) => a + b, 0);
  const bst = (id: number) => sum(dex.get(id));
  // A Mega's own floor (`Ot`): Rare from 600 base stats, else Uncommon. Its non-legendary base gets at least that (`kt`).
  const megaFloor = (m: DexEntry) => (sum(m) >= 600 ? 2 : 1);
  const megaMin = new Map<number, number>();
  for (const m of dexList) {
    if (!m.mega) continue;
    const b = dex.get(baseOf(m.id));
    if (!b || b.legendary || b.mythical) continue;
    megaMin.set(b.id, Math.max(megaMin.get(b.id) ?? 0, megaFloor(m)));
  }

  // Best spawn share (in %) of each species over every habitat and its time/weather variants.
  const share = new Map<number, number>();
  for (const h of Object.values(habitats)) {
    const base = (h.base ?? {}) as Record<string, number>;
    const variants: Record<string, number>[] = [base];
    for (const [k, v] of Object.entries(h))
      if (k !== 'base' && k !== 'lv' && !k.startsWith('quest:') && typeof v === 'object') variants.push({ ...base, ...v });
    for (const pool of variants) {
      const total = Object.values(pool).reduce((a, b) => a + b, 0);
      if (total <= 0) continue;
      for (const [id, w] of Object.entries(pool)) {
        const s = baseOf(+id);
        if (w > 0) share.set(s, Math.max(share.get(s) ?? 0, (100 * w) / total));
      }
    }
  }

  const memo = new Map<number, number>();
  const tier = (id: number): number => {
    if (memo.has(id)) return memo.get(id)!;
    const s = dex.get(id)!;
    const b = baseOf(id);
    let t: number;
    // A form has its base's rarity; a Mega has its base's (at least its own floor, at most legendary), or Supreme for a legendary base.
    if (b !== id && !s.mega && dex.has(b)) t = tier(b);
    else if (s.unique) t = 4;
    else if (id === ARCEUS) t = SUPREME;
    else if (s.mega) {
      const bs = dex.get(b);
      t = b !== id && bs && !bs.legendary && !bs.mythical ? Math.max(megaFloor(s), Math.min(3, tier(b))) : SUPREME;
    } else if (s.legendary || s.mythical) t = 3;
    else {
      t = s.captureRate <= 45 ? 2 : s.captureRate <= 120 ? 1 : 0;
      // A baby is no rarer than what it evolves into (v0.6.21).
      if (s.baby) {
        const into = (evolutions[id] ?? []).map((e) => e.to).filter((x) => dex.has(x));
        if (into.length) t = Math.min(t, ...into.map(tier));
      } else {
        const p = pre(id);
        let avail = share.get(id) ?? 0;
        for (let n = p; n != null; n = pre(n)) avail = Math.max(avail, share.get(n) ?? 0);
        const scarcity = avail >= 15 ? 0 : avail >= 5 ? 1 : 2;
        const power = Math.max(bst(id), Math.max(...family(id).map(bst)) - 100);
        const strength = power >= 500 ? 2 : power >= 400 ? 1 : 0;
        t = scarcity + strength >= 3 ? 2 : scarcity + strength === 2 ? 1 : 0;
        if (p != null) t = Math.max(t, 1, Math.min(2, tier(p)));
        t = Math.max(t, tierMin[id] ?? 0, megaMin.get(id) ?? 0);
      }
    }
    memo.set(id, t);
    return t;
  };
  for (const p of dexList) tier(p.id);
  return memo;
}
