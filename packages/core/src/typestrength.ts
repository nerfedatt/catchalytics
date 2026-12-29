// How strong your Pokémon of each type are, and which of them to raise next.
import { fittingTop, listedIdOf, speciesOf, allSpecies } from './forms.ts';
import { allMons, statContextOf, undominated, type RawSave, type SaveMon } from './save.ts';
import type { StatContext } from './stats.ts';
import type { GameData, RegionKey, Species, TypeKey } from './types.ts';

export const TYPE_TEAM = 6;
const FULL_LEVEL = 100;
const FULL_RANK = 5;

export interface TypeMon {
  mon: SaveMon;
  sp: Species;
  /** Grade as it is now. */
  now: number;
  /** Grade at Lv100, rank V (same shiny bonus and taste). */
  full: number;
}

export interface TypeStrength {
  type: TypeKey;
  /** Mean grade of `team`; an empty slot counts as 0. */
  now: number;
  /** The same for your best six of the type if every copy were at Lv100, rank V. */
  full: number;
  /** Your best six of the type now, one per species and within the game's team rules. */
  team: TypeMon[];
  /** Copies whose raise to Lv100, rank V adds the most to `now`, best first. */
  invest: (TypeMon & { gain: number })[];
}

/** Every type's strength from the save. `gradeOf` grades a Pokémon in a given state (the Overall matchup). */
export function typeStrengths(
  d: GameData,
  save: RawSave,
  shinyBonus: Record<RegionKey, number>,
  gradeOf: (sp: Species, ctx: StatContext) => number,
): TypeStrength[] {
  const byId = new Map(allSpecies(d).map((s) => [s.id, s]));
  const listed = listedIdOf(d);
  const copies = undominated(
    allMons(save).map((x) => x.mon),
    (m) => m,
    (m) => listed(m.id),
  ).flatMap((mon): TypeMon[] => {
    const sp = speciesOf(byId, mon.id);
    if (!sp) return [];
    const ctx = statContextOf(mon, shinyBonus);
    return [{ mon, sp, now: gradeOf(sp, ctx), full: gradeOf(sp, { ...ctx, level: FULL_LEVEL, rank: FULL_RANK }) }];
  });
  /** One copy per species: the best by `value`, best first. */
  const bestCopies = (list: TypeMon[], value: (x: TypeMon) => number) => {
    const seen = new Set<number>();
    return [...list]
      .sort((a, b) => value(b) - value(a) || b.now - a.now)
      .filter((x) => !seen.has(listed(x.mon.id)) && seen.add(listed(x.mon.id)));
  };
  const top = (list: TypeMon[], value: (x: TypeMon) => number) => {
    const { team } = fittingTop(d, bestCopies(list, value), TYPE_TEAM);
    return { team, mean: team.reduce((s, x) => s + value(x), 0) / TYPE_TEAM };
  };
  return Object.keys(d.types).map((type) => {
    const list = copies.filter((x) => x.sp.types.includes(type));
    const now = top(list, (x) => x.now);
    const invest = bestCopies(list, (x) => x.full)
      .map((c) => ({ ...c, gain: top(list, (x) => (x.mon === c.mon ? x.full : x.now)).mean - now.mean }))
      .filter((c) => c.gain >= 0.05)
      .sort((a, b) => b.gain - a.gain);
    return { type, now: now.mean, full: top(list, (x) => x.full).mean, team: now.team, invest };
  });
}
