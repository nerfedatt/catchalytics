// Our own matchup model (v0), built only from game data. See docs/SCORING.md.
// A score compares how fast a Pokémon deals damage against how long it lasts, in one matchup.
import { battleStats, DEFAULT_CONTEXT, type StatContext } from './stats.ts';
import { effectiveness } from './typechart.ts';
import type { GameData, Species, Stats, TypeKey } from './types.ts';

export interface Matchup {
  key: string;
  label: string;
  group: 'general' | 'underground' | 'bloc';
  /** Foe types: the score averages over them. */
  foes: TypeKey[][];
  /** Specific foe moves (Pokéblock boss); otherwise foes use their own-type attacks. */
  foeMoves?: string[];
  /** Types that get the theme stat bonus. */
  themeTypes?: TypeKey[];
}

export interface ScoreDetail {
  score: number;
  offense: number;
  bulk: number;
  bestMove: string | null;
}

/** All matchups the rankings page offers. */
export function matchups(data: GameData): Matchup[] {
  const all = Object.keys(data.types);
  const list: Matchup[] = [{ key: 'overall', label: 'Overall', group: 'general', foes: all.map((t) => [t]) }];
  for (const th of data.rules.themes)
    list.push({ key: `under:${th.key}`, label: th.name, group: 'underground', foes: th.types.map((t) => [t]), themeTypes: th.types });
  for (const b of data.rules.blocBosses) {
    const s = data.species.find((x) => x.id === b.id);
    if (s) list.push({ key: `bloc:${b.id}`, label: s.name, group: 'bloc', foes: [s.types], foeMoves: b.moves });
  }
  return list;
}

const FOE_ATTACK = 90; // reference power of a foe's own-type attack

/** Best expected hit on one foe: power × accuracy × STAB × effectiveness × attacking stat. */
function bestHit(data: GameData, sp: Species, st: Stats, foe: TypeKey[]): { value: number; move: string | null } {
  let value = 0;
  let move: string | null = null;
  for (const key of sp.moves) {
    const m = data.moves[key];
    if (!m || m.power <= 0) continue;
    const v =
      m.power *
      (m.acc / 100) *
      (sp.types.includes(m.type) ? 1.5 : 1) *
      effectiveness(data.typeChart, m.type, foe) *
      (m.cat === 'phys' ? st.atk : st.spa);
    if (v > value) {
      value = v;
      move = key;
    }
  }
  return { value, move };
}

/** How many hits it takes: HP × defence over the foe's strongest attack against it. */
function bulkAgainst(data: GameData, sp: Species, st: Stats, foe: TypeKey[], foeMoves?: string[]): number {
  const attacks = foeMoves?.length
    ? foeMoves
        .map((k) => data.moves[k])
        .filter((m) => m && m.power > 0)
        .map((m) => ({ type: m.type, power: m.power * (foe.includes(m.type) ? 1.5 : 1), cat: m.cat }))
    : foe.flatMap((t) => [
        { type: t, power: FOE_ATTACK * 1.5, cat: 'phys' as const },
        { type: t, power: FOE_ATTACK * 1.5, cat: 'spec' as const },
      ]);
  let worst = 0;
  for (const a of attacks) {
    const eff = Math.max(effectiveness(data.typeChart, a.type, sp.types), 0.25); // immunities still let other moves through
    worst = Math.max(worst, (a.power * eff) / (a.cat === 'phys' ? st.def : st.spd));
  }
  return worst ? st.hp / worst : 0;
}

export function scoreIn(data: GameData, sp: Species, mu: Matchup, ctx: StatContext = DEFAULT_CONTEXT): ScoreDetail {
  const themed = mu.themeTypes?.some((t) => sp.types.includes(t));
  const st = battleStats(sp.stats, ctx, data.rules.rankStat);
  if (themed) for (const k of Object.keys(st) as (keyof Stats)[]) st[k] *= 1 + data.rules.themeBonus;
  let off = 0,
    bulk = 0,
    n = 0;
  const moveVotes = new Map<string, number>();
  for (const foe of mu.foes) {
    const hit = bestHit(data, sp, st, foe);
    off += Math.log(Math.max(hit.value, 1));
    bulk += Math.log(Math.max(bulkAgainst(data, sp, st, foe, mu.foeMoves), 1e-6));
    if (hit.move) moveVotes.set(hit.move, (moveVotes.get(hit.move) ?? 0) + 1);
    n++;
  }
  const offense = Math.exp(off / n),
    b = Math.exp(bulk / n);
  const bestMove = [...moveVotes.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  return { score: Math.sqrt(offense * b), offense, bulk: b, bestMove };
}

/**
 * Raw scores → grades where the median fully-evolved, non-legendary species at Lv100 R0 scores 100.
 * Returns a function so personal scores (level, rank, shiny) use the same scale.
 */
export function gradeScale(data: GameData, mu: Matchup): (raw: number) => number {
  const ref = data.species
    .filter((s) => s.final && !s.legendary && !s.mythical)
    .map((s) => scoreIn(data, s, mu).score)
    .sort((a, b) => a - b);
  const median = ref[Math.floor(ref.length / 2)] || 1;
  return (raw) => (100 * raw) / median;
}

export function letter(grade: number): string {
  return grade >= 160 ? 'S' : grade >= 130 ? 'A' : grade >= 105 ? 'B' : grade >= 85 ? 'C' : 'D';
}
