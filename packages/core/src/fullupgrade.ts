// Who is worth raising all the way: each of your copies matched with the best Pokémon it can end up as (its last
// evolution, or a Mega), one copy per target. What the levels, ranks and tastes add is graded by the caller.
import { familyIndex } from './forms.ts';
import { megaFormOf } from './megastones.ts';
import type { RawSave, SaveMon } from './save.ts';
import type { GameData, Species } from './types.ts';

export interface FullPath<T> {
  x: T;
  /** What it ends up as. */
  sp: Species;
  /** Evolutions on the way, in order. */
  evolve: Species[];
  /** It still has to Mega Evolve: whether you have the stone of its kind (normal or shiny). */
  stone?: 'ready' | 'find';
  /** The base form is worth keeping, and this is your only copy: get another one before it Mega Evolves. */
  alone?: boolean;
  /** A Mega to be, when its base form is worth keeping: the other copy, which becomes or stays that base form. */
  keep?: T;
}

/**
 * One path per Pokémon you can end up with. A base form good on its own (`keeps`) keeps one copy next to its Mega: the
 * one at the top rank already, else the Mega takes your most advanced copy and the next one is kept. Shiny copies come first. `gradeOf` grades a copy fully raised as the given species.
 */
export function fullPaths<T extends { mon: SaveMon; sp: Species }>(
  d: GameData,
  save: RawSave,
  copies: readonly T[],
  gradeOf: (x: T, sp: Species) => number,
  keeps: (sp: Species) => boolean,
): FullPath<T>[] {
  const byId = new Map(d.species.map((s) => [s.id, s]));
  const forms = new Map((d.forms ?? []).map((f) => [f.id, f]));
  const megas = new Map<number, { key: string; sp: Species }[]>();
  for (const [key, base] of Object.entries(d.megaStones ?? {})) {
    const sp = forms.get(megaFormOf(d, key) ?? -1);
    if (sp) megas.set(base, [...(megas.get(base) ?? []), { key, sp }]);
  }
  /** The last stages a copy can still reach. A ranked one can't evolve. */
  const ends = (x: T): { sp: Species; evolve: Species[] }[] => {
    const walk = (sp: Species, evolve: Species[]): { sp: Species; evolve: Species[] }[] => {
      const next = (sp.evo ?? []).flatMap((e) => byId.get(e.to) ?? []).filter((s) => !evolve.includes(s));
      return next.length ? next.flatMap((s) => walk(s, [...evolve, s])) : [{ sp, evolve }];
    };
    return x.mon.rank ? [{ sp: x.sp, evolve: [] }] : walk(x.sp, []);
  };

  type Entry = FullPath<T> & { base: number; grade: number };
  const fam = familyIndex(d);
  const families = new Map<number, Map<number, Entry[]>>();
  for (const x of copies) {
    const root = fam(x.sp.id)[0];
    const targets = families.get(root) ?? new Map<number, Entry[]>();
    families.set(root, targets);
    const add = (e: FullPath<T>, base: number) =>
      targets.set(e.sp.id, [...(targets.get(e.sp.id) ?? []), { ...e, base, grade: gradeOf(x, e.sp) }]);
    for (const end of ends(x)) {
      add({ x, ...end }, end.sp.id);
      for (const m of x.sp.mega ? [] : (megas.get(end.sp.id) ?? []))
        add(
          { x, sp: m.sp, evolve: end.evolve, stone: (save.mega?.[x.mon.shiny ? 's' : 'g']?.[m.key]?.[0] ?? 0) > 0 ? 'ready' : 'find' },
          end.sp.id,
        );
    }
  }

  const progress = (e: Entry) => (e.x.mon.rank ?? 0) * 1000 + e.x.mon.level - e.evolve.length * 200;
  const order = (a: Entry, b: Entry) =>
    +!!b.x.mon.shiny - +!!a.x.mon.shiny || +(b.stone === 'ready') - +(a.stone === 'ready') || progress(b) - progress(a);
  const out: FullPath<T>[] = [];
  for (const targets of families.values()) {
    const used = new Set<T>();
    const picks = new Map<number, Entry>();
    const take = (e: Entry | undefined) => {
      if (!e) return;
      used.add(e.x);
      picks.set(e.sp.id, e);
    };
    const all = [...targets.values()]
      .map((list) => ({ list: list.sort(order), grade: Math.max(...list.map((e) => e.grade)) }))
      .sort((a, b) => b.grade - a.grade);
    const free = (list: Entry[]) => list.find((e) => !used.has(e.x));
    // A Mega you already have stays what it is, unless only a shiny spare could replace a normal one.
    for (const { list } of all) if (list[0].sp.mega) take(list.find((e) => !e.stone && !!e.x.mon.shiny === !!list[0].x.mon.shiny));
    const kept = new Map<number, T>();
    for (const { list, grade } of all) {
      const sp = list[0].sp;
      const first = free(list);
      if (sp.mega || !first || !keeps(sp)) continue;
      const same = (e: Entry) => !!e.x.mon.shiny === !!first.x.mon.shiny;
      const copies = list.filter((e) => !used.has(e.x) && same(e));
      // The Megas you have the stone for go first, unless your best copy is at the top rank: nothing left to raise there.
      const due = all.filter(
        (m) =>
          m.list[0].sp.mega &&
          m.list[0].base === sp.id &&
          !picks.has(m.list[0].sp.id) &&
          m.grade > grade &&
          m.list.some((e) => e.stone === 'ready' && same(e)),
      ).length;
      const pick = (first.x.mon.rank ?? 0) >= d.rules.rankMax ? first : copies[Math.min(due, copies.length - 1)];
      take(pick);
      kept.set(sp.id, pick.x);
    }
    for (const { list } of all) {
      const sp = list[0].sp;
      if (!sp.mega || picks.has(sp.id)) continue;
      // A normal copy doesn't stand in for the second shiny.
      const best = list.filter((e) => !!e.x.mon.shiny === !!list[0].x.mon.shiny);
      const spare = free(best);
      if (spare) {
        take(spare);
        continue;
      }
      const only = best.find((e) => picks.get(e.base)?.x === e.x);
      if (!only || only.grade <= picks.get(only.base)!.grade) {
        take(list.find((e) => !e.stone));
        continue;
      }
      picks.delete(only.base);
      take({ ...only, alone: true });
    }
    for (const { list } of all) if (!picks.has(list[0].sp.id) && !list[0].sp.mega) take(free(list));
    for (const { x, sp, evolve, stone, alone, base } of picks.values()) {
      const keep = stone && !alone ? kept.get(base) : undefined;
      out.push({ x, sp, evolve, ...(stone ? { stone } : {}), ...(alone ? { alone } : {}), ...(keep ? { keep } : {}) });
    }
  }
  return out;
}
