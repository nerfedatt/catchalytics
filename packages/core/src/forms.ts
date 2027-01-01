// Forms (Megas, Primals, Rotom, Arceus plates, Unown letters, event Pokémon…) live in `GameData.forms`, apart from
// the 721 species, so pools, dex counts and shiny bonuses keep working on species only.
import { baseSpeciesId } from './regions.ts';
import type { GameData, Species } from './types.ts';

/** Species and every form, for looking up a Pokémon by its id. */
export function allSpecies(d: GameData): Species[] {
  return [...d.species, ...(d.forms ?? [])];
}

/** Species plus the forms worth their own entry (Megas, Primals, forms with their own stats or types, event Pokémon). */
export function listedSpecies(d: GameData): Species[] {
  return [...d.species, ...(d.forms ?? []).filter((f) => !f.cosmetic)];
}

/** The entry a Pokémon with this id uses: its own form if known, else its base species. */
export function speciesOf(byId: Map<number, Species>, id: number): Species | undefined {
  return byId.get(id) ?? byId.get(baseSpeciesId(id));
}

/** The id a Pokémon is listed under: its form when that form has its own entry, else its base species. */
export function listedIdOf(d: GameData): (id: number) => number {
  const forms = new Map((d.forms ?? []).map((f) => [f.id, f]));
  return (id) => {
    const f = forms.get(id);
    return f ? (f.cosmetic ? f.base! : id) : baseSpeciesId(id);
  };
}

const singlesOf = new WeakMap<GameData, Set<number>>();

/**
 * What a team holds once, keyed as the game does (`FORMS.single`, the event team filter): every Mega shares one key,
 * and a family with standalone forms (Arceus plates, Kyurem and its fusions, Deoxys, Rotom, Giratina…) shares its
 * base's. Null for any other Pokémon.
 */
export function teamClassOf(d: GameData, sp: Species): string | null {
  if (sp.mega) return 'mega';
  let singles = singlesOf.get(d);
  if (!singles) singlesOf.set(d, (singles = new Set(d.rules.worldBoss?.singles ?? [])));
  const base = sp.base ?? sp.id;
  return singles.has(base) ? `single:${base}` : null;
}

/** Two Pokémon that can't share a team (`TEAM_APART`): Reshiram with White Kyurem, Zekrom with Black Kyurem. */
export function teamApart(d: GameData, a: Species, b: Species): boolean {
  const pairs = d.rules.worldBoss?.apart ?? d.rules.legend?.TEAM_APART ?? [];
  return pairs.some(([x, ys]) => (a.id === x && ys.includes(b.id)) || (b.id === x && ys.includes(a.id)));
}

/** A Pokémon as the team rules see it: its species, whether it's shiny and whether it's borrowed (its own flags, or its save entry's). */
export type TeamMon = { sp: Species } & ({ shiny: boolean; lent?: boolean } | { mon: { shiny?: boolean; lent?: unknown } });

const isLent = (m: TeamMon): boolean => !!('mon' in m ? m.mon.lent : m.lent);

/** What an event team holds once, as the game keys it: `teamClassOf`, else the species, its shiny and normal apart. */
function teamSlotOf(d: GameData, m: TeamMon): string {
  const shiny = 'mon' in m ? !!m.mon.shiny : m.shiny;
  return teamClassOf(d, m.sp) ?? `${shiny ? 'shiny' : 'mon'}:${m.sp.id}`;
}

/**
 * True when `m` can join `others` (the team without the slot it fills), by the game's team rules: one per species and
 * shininess (a shiny and a normal one can team up), one Mega, one per single-form family (one Arceus of any type; one
 * of Kyurem, White and Black Kyurem), no TEAM_APART pair, one borrowed from a friend.
 */
export function teamFits(d: GameData, others: readonly TeamMon[], m: TeamMon): boolean {
  const k = teamSlotOf(d, m);
  const lent = isLent(m);
  return others.every((t) => teamSlotOf(d, t) !== k && !teamApart(d, t.sp, m.sp) && !(lent && isLent(t)));
}

/** The first `size` of `ranked` (best first) that keep the team rules (`teamFits`); the rest, in order. */
export function fittingTop<T extends TeamMon>(d: GameData, ranked: readonly T[], size: number): { team: T[]; bench: T[] } {
  const team: T[] = [],
    bench: T[] = [];
  for (const x of ranked) (team.length < size && teamFits(d, team, x) ? team : bench).push(x);
  return { team, bench };
}

/** Family of a species: everything reachable from its root through evolutions; a form counts as its base species. */
export function familyIndex(game: GameData): (id: number) => number[] {
  const all = allSpecies(game);
  const base = new Map(all.map((s) => [s.id, s.base ?? s.id]));
  const pre = new Map<number, number>();
  for (const s of game.species) for (const e of s.evo ?? []) if (!pre.has(e.to)) pre.set(e.to, s.id);
  const kids = new Map<number, number[]>();
  for (const [c, p] of pre) kids.set(p, [...(kids.get(p) ?? []), c]);
  const memo = new Map<number, number[]>();
  return (id: number) => {
    let r = base.get(id) ?? id;
    for (let p = pre.get(r); p != null && p !== r; p = pre.get(r)) r = p;
    let fam = memo.get(r);
    if (!fam) {
      fam = [];
      const walk = (n: number) => {
        if (fam!.includes(n)) return;
        fam!.push(n);
        for (const c of kids.get(n) ?? []) walk(c);
      };
      walk(r);
      memo.set(r, fam);
    }
    return fam;
  };
}
