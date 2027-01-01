// Day Care page, What to hatch: the shinies worth getting next, family by family. A family wants one shiny of each strong
// final stage and one of each strong Mega: a Mega takes its team's only Mega slot, so a good base form is worth keeping
// next to it, and the Mega then needs a second copy. Averages only: an egg is a save-seeded roll that is never computed.
import { eggLayer } from './daycare.ts';
import { familyIndex } from './forms.ts';
import { megaFormOf } from './megastones.ts';
import { allMons, type MonPlace, type RawSave, type SaveMon } from './save.ts';
import { shinyPlan, shinyTradeTier } from './shinydex.ts';
import type { GameData, Species } from './types.ts';

export type StoneStatus = 'ready' | 'used' | 'find';

export interface HatchGoal {
  sp: Species;
  grade: number;
  /** A Mega: its shiny stone's state, and the shiny base form you keep meanwhile. */
  stone?: StoneStatus;
  keep?: SaveMon;
}

export interface HatchPick {
  /** The family's base form: what the egg hatches into. */
  root: number;
  /** A shiny of the family that can lay (1 egg in 16 is shiny), and where it is. */
  parent?: { mon: SaveMon; where: MonPlace };
  /** Strong Pokémon no shiny of yours can become, best first. */
  goals: HatchGoal[];
  /** Shiny dex entries one more shiny of the family opens. */
  opens: number[];
  /** Easiest shiny trade that gives one: rarity (0–2) and species. */
  trade?: { tier: number; ids: number[] };
}

/** A goal that a shiny you own already covers: evolve it or give it the stone. */
export interface HatchReady {
  goal: HatchGoal;
  mon: SaveMon;
}

export interface HatchPlan {
  /** For your teams: strongest goal first, those waiting for a Mega Stone last. With a shiny parent, and with none (get one by trade or in the wild first). */
  breed: HatchPick[];
  find: HatchPick[];
  /** Only for the shiny dex, with a shiny parent: most entries first. */
  dex: HatchPick[];
  ready: HatchReady[];
}

export interface HatchOptions {
  /** A goal must grade at least this much (130: an A). */
  strong?: number;
  /** A base form from this grade on is worth keeping next to its Mega (105: a B). */
  keep?: number;
}

/** `gradeOf`: a species' grade as a shiny at Lv100 (median 100), as on the Ranking page. */
export function hatchPlan(
  game: GameData,
  save: RawSave,
  now: number,
  gradeOf: (id: number) => number | undefined,
  { strong = 130, keep = 105 }: HatchOptions = {},
): HatchPlan {
  const byId = new Map(game.species.map((s) => [s.id, s]));
  const forms = new Map((game.forms ?? []).map((f) => [f.id, f]));
  const fam = familyIndex(game);
  const lays = eggLayer(game, save);
  const team = new Set([...(save.team ?? []), ...Object.values(save.eventTeams ?? {}).flat()]);

  const megas = new Map<number, { sp: Species; stone: StoneStatus }[]>();
  for (const [key, base] of Object.entries(game.megaStones ?? {})) {
    const sp = forms.get(megaFormOf(game, key) ?? -1);
    const [ready = 0, used = 0] = save.mega?.s?.[key] ?? [];
    if (sp) megas.set(base, [...(megas.get(base) ?? []), { sp, stone: ready ? 'ready' : used ? 'used' : 'find' }]);
  }
  const shinies = new Map<number, { mon: SaveMon; where: MonPlace }[]>();
  for (const x of allMons(save)) {
    if (!x.mon.shiny) continue;
    const root = fam(x.mon.id)[0];
    shinies.set(root, [...(shinies.get(root) ?? []), x]);
  }
  const dexPicks = new Map(shinyPlan(game, save, now).picks.map((p) => [fam(p.starts[0].id)[0], p]));

  const out: HatchPlan = { breed: [], find: [], dex: [], ready: [] };
  for (const root of new Set(game.species.map((s) => fam(s.id)[0]))) {
    const members = fam(root).flatMap((id) => byId.get(id) ?? []);
    if (members.some((s) => s.legendary || s.mythical)) continue;
    const mine = shinies.get(root) ?? [];
    const rankOf = (x: { mon: SaveMon }) => (x.mon.rank ?? 0) * 1000 + x.mon.level;
    const isMega = (id: number) => !!forms.get(id)?.mega;
    const baseOf = (id: number) => forms.get(id)?.base ?? id;

    // Copies still free to become something else, the best first: the first of a good final stage is the one you keep.
    const free = mine.filter((x) => !isMega(x.mon.id)).sort((a, b) => rankOf(b) - rankOf(a));
    const goals: HatchGoal[] = [];
    const kept = new Map<number, SaveMon>();
    for (const sp of members) {
      if (!sp.final) continue;
      const grade = gradeOf(sp.id) ?? 0;
      const i = free.findIndex((x) => baseOf(x.mon.id) === sp.id);
      if (i >= 0 && grade >= keep) kept.set(sp.id, free.splice(i, 1)[0].mon);
      else if (i < 0 && grade >= strong) goals.push({ sp, grade });
    }
    for (const sp of members)
      for (const m of megas.get(sp.id) ?? []) {
        const grade = gradeOf(m.sp.id) ?? 0;
        if (grade < strong || mine.some((x) => x.mon.id === m.sp.id)) continue;
        goals.push({ sp: m.sp, grade, stone: m.stone, ...(kept.has(sp.id) ? { keep: kept.get(sp.id) } : {}) });
      }
    goals.sort((a, b) => b.grade - a.grade);

    // A spare of the Mega's own base first, then an earlier stage that evolves into the goal. A ranked one can't evolve.
    const left = goals.filter((goal) => {
      const target = baseOf(goal.sp.id);
      const below = (id: number): boolean => (byId.get(id)?.evo ?? []).some((e) => e.to === target || below(e.to));
      let i = goal.stone ? free.findIndex((x) => baseOf(x.mon.id) === target) : -1;
      if (i < 0) i = free.findIndex((x) => !x.mon.rank && below(baseOf(x.mon.id)));
      if (i < 0) return true;
      out.ready.push({ goal, mon: free.splice(i, 1)[0].mon });
      return false;
    });

    const dex = dexPicks.get(root);
    if (!left.length && !dex) continue;
    // To lay: one already boarding, else one out of your teams, the lowest rank first.
    const cost = (x: { mon: SaveMon; where: MonPlace }) =>
      x.where === 'daycare' ? -1 : (x.where === 'pc' ? 0 : 2e6) + (team.has(x.mon.uid) ? 1e6 : 0) + rankOf(x);
    const parent = mine.filter((x) => lays(x.mon)).sort((a, b) => cost(a) - cost(b))[0];
    const tradeable = members.flatMap((s) => {
      const tier = shinyTradeTier(game, s);
      const useful = left.length ? left.some((g) => reaches(byId, s.id, baseOf(g.sp.id))) : dex!.starts.some((x) => x.id === s.id);
      return tier != null && useful ? [{ tier, id: s.id }] : [];
    });
    const tier = Math.min(...tradeable.map((t) => t.tier));
    const pick: HatchPick = {
      root,
      ...(parent ? { parent } : {}),
      goals: left,
      opens: dex?.opens ?? [],
      ...(tradeable.length ? { trade: { tier, ids: tradeable.filter((t) => t.tier === tier).map((t) => t.id) } } : {}),
    };
    if (left.length) (parent ? out.breed : out.find).push(pick);
    else if (parent) out.dex.push(pick);
  }
  // A Mega whose shiny stone you still have to find can wait.
  const usable = (p: HatchPick) => p.goals.find((g) => g.stone !== 'find');
  const best = (a: HatchPick, b: HatchPick) =>
    +!!usable(b) - +!!usable(a) || (usable(b) ?? b.goals[0]).grade - (usable(a) ?? a.goals[0]).grade || b.opens.length - a.opens.length;
  out.breed.sort(best);
  out.find.sort(best);
  out.dex.sort((a, b) => b.opens.length - a.opens.length || a.root - b.root);
  out.ready.sort((a, b) => b.goal.grade - a.goal.grade);
  return out;
}

const reaches = (byId: Map<number, Species>, id: number, target: number): boolean =>
  id === target || (byId.get(id)?.evo ?? []).some((e) => reaches(byId, e.to, target));
