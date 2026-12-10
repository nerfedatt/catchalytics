// Rarity tiers, ported from the game's own rule (v0.6, `tierOf`).
// 0 common, 1 uncommon, 2 rare, 3 legendary. Rarity decides rank-up gem tier and trade rules.
// Known gaps: family links the game adds outside EVOLUTIONS, and forms (we map them to their base species).
import { baseSpeciesId } from './regions.ts';
import type { RawSpecies } from './types.ts';

type Evolutions = Record<string, { to: number }[]>;
type Habitats = Record<string, Record<string, Record<string, number> | number>>;

export function computeTiers(
  pokedex: RawSpecies[],
  evolutions: Evolutions,
  habitats: Habitats,
  tierMin: Record<string, number> = {},
  /** Mega forms (`KALOS.megas`): a species that Mega Evolves is at least as rare as its Mega (v0.6.21). */
  megas: { base: number; stats: Record<string, number> }[] = [],
): Map<number, number> {
  const dex = new Map(pokedex.map((p) => [p.id, p]));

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
        if (s && !s.legendary && !s.mythical) walk(c);
      }
    };
    walk(root);
    return out;
  };
  const bst = (id: number) => Object.values(dex.get(id)?.stats ?? {}).reduce((a, b) => a + b, 0);
  // A Mega's own tier (`Ot`): Rare from 600 base stats, else Uncommon; its non-legendary base gets at least that (`kt`).
  const megaMin = new Map<number, number>();
  for (const m of megas) {
    const b = dex.get(m.base);
    if (!b || b.legendary || b.mythical) continue;
    const t = Object.values(m.stats).reduce((a, x) => a + x, 0) >= 600 ? 2 : 1;
    megaMin.set(m.base, Math.max(megaMin.get(m.base) ?? 0, t));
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
        const s = baseSpeciesId(+id);
        if (w > 0) share.set(s, Math.max(share.get(s) ?? 0, (100 * w) / total));
      }
    }
  }

  const memo = new Map<number, number>();
  const tier = (id: number): number => {
    if (memo.has(id)) return memo.get(id)!;
    const s = dex.get(id)!;
    let t: number;
    if (s.legendary || s.mythical) t = 3;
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
  for (const p of pokedex) tier(p.id);
  return memo;
}
