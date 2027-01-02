// Our team search for legend zones and Elite, by simulated fights:
// 1. Every Pokémon is scored on paper, and the best ones are screened by fighting the boss as a team of six copies.
// 2. Several starting teams: the best that fit, the same around each top Mega or legendary, the paper pick, yours.
// 3. From the best starts, every swap of one member and the most promising swaps of two, until none helps.
// Each step is a race: everyone gets a few fights, and only the best get more. Fight n has the same dice for every team,
// so a close comparison isn't decided by luck. The dice are ours, never the game's.
import { teamApart, teamClassOf } from './forms.ts';
import {
  counterTeam,
  estimateLegend,
  isLegend,
  LegendArena,
  legendRules,
  paperScorer,
  rankAura,
  seededDice,
  simLegend,
  teamKey,
  type LegendCrew,
  type LegendEstimate,
  type LegendMember,
  type LegendSetup,
} from './legend.ts';
import type { GameData } from './types.ts';

export interface LegendPlan {
  team: LegendMember[];
  estimate: LegendEstimate;
  /** Per member of `team`: its best replacement and what the swap costs. */
  margins: LegendMargin[];
  /** The best team on paper (the game's formula before v0.6.42, no fights), for reference. */
  paper: LegendMember[];
  paperEstimate: LegendEstimate;
  current: LegendEstimate | null;
}

/** A pick's best replacement and the win rate lost by swapping it in (negative: the rival does better). */
export interface LegendMargin {
  alt: LegendMember | null;
  win: number;
  delta: number;
}

/** A rung of a race: bring every team to this many fights, then keep the best `keep`. */
type Rung = [fights: number, keep: number];

/** How many of each kind stay in: legendaries (Elite, where they're capped) and Megas are counted apart. */
interface Shortlist {
  plain: number;
  special: number;
}
const ON_PAPER: Shortlist = { plain: 64, special: 12 };
const SCREENS: [fights: number, left: Shortlist][] = [
  [4, { plain: 32, special: 8 }],
  [14, { plain: 20, special: 6 }],
];
const START_RACE: Rung[] = [
  [10, 8],
  [40, 3],
  [100, 2],
];
const SWAP_FIGHTS = 5;
const SWAP_RACE: Rung[] = [
  [16, 12],
  [50, 4],
  [150, 1],
];
const FINAL_RACE: Rung[] = [
  [250, 3],
  [600, 1],
];
const MARGIN_RACE: Rung[] = [
  [40, 3],
  [300, 1],
];

/** A fight's worth: a win counts 1.6, plus how healthy your team ends; a loss, the damage done to the boss. */
const WIN = 1.6;

/** A Pokémon in the search. */
interface Entrant {
  m: LegendMember;
  kind: 'plain' | 'mega' | 'legend';
  paper: number;
  /** Six copies of it, for screening. */
  solo: Squad;
}

/** A team being tried, with the result of each of its fights. */
class Squad {
  readonly team: LegendMember[];
  readonly crew: LegendCrew;
  readonly results: number[] = [];
  private sum = 0;
  constructor(arena: LegendArena, team: LegendMember[]) {
    this.team = team;
    this.crew = arena.crew(team);
  }
  get n() {
    return this.results.length;
  }
  get score() {
    return this.n ? this.sum / this.n : -1;
  }
  add(x: number) {
    this.results.push(x);
    this.sum += x;
  }
  /** Win rate over its first `n` fights. */
  winRate(n: number): number {
    const first = this.results.slice(0, n);
    return first.filter((x) => x >= WIN).length / Math.max(1, first.length);
  }
  scoreAt(n: number): number {
    const first = this.results.slice(0, n);
    return first.reduce((a, b) => a + b, 0) / Math.max(1, first.length);
  }
}

const byScore = (a: Squad, b: Squad) => b.score - a.score;
const goal = (e: LegendEstimate) => e.win + 0.1 * (1 - e.bossLeft);

export function planLegend(
  d: GameData,
  setup: LegendSetup,
  pool: LegendMember[],
  current: LegendMember[],
  opts: { finalRuns?: number } = {},
): LegendPlan {
  const R = legendRules(d);
  const size = R.TEAM_SIZE;
  const cap = setup.tier ? R.ELITE.LEGENDS : Infinity;
  const arena = new LegendArena(d, setup);

  // ---- Team rules ----
  const keys = new Map<LegendMember, string>();
  const keyOf = (m: LegendMember) => {
    let k = keys.get(m);
    // A Base fight takes a shiny and a normal of the same species; Elite takes one per species.
    if (k === undefined) keys.set(m, (k = setup.tier ? teamKey(d, m.sp) : (teamClassOf(d, m.sp) ?? `${m.sp.id}${m.shiny ? '*' : ''}`)));
    return k;
  };
  /** Can `m` join `team`, in slot `out` if given? */
  const fits = (team: LegendMember[], m: LegendMember, out = -1): boolean => {
    let legends = isLegend(m.sp) ? 1 : 0;
    for (let i = 0; i < team.length; i++) {
      if (i === out) continue;
      const t = team[i];
      if (t.key === m.key || keyOf(t) === keyOf(m) || teamApart(d, t.sp, m.sp)) return false;
      if (legends && isLegend(t.sp) && ++legends > cap) return false;
    }
    return true;
  };
  const swap = (team: LegendMember[], i: number, m: LegendMember) => team.map((t, j) => (j === i ? m : t));

  // ---- Fights ----
  const dice = seededDice(0);
  const play = (s: Squad, upTo: number) => {
    for (let n = s.n; n < upTo; n++) {
      dice.reseed(Math.imul(n + 1, 0x9e3779b1));
      const f = simLegend(arena, s.crew, dice.rand);
      s.add(f.won ? WIN + 0.5 * f.teamLeft : 1 - f.bossLeft);
    }
  };
  const squads = new Map<string, Squad>();
  const squad = (team: LegendMember[]): Squad => {
    const k = team
      .map((m) => m.key)
      .sort()
      .join();
    let s = squads.get(k);
    if (!s) squads.set(k, (s = new Squad(arena, team)));
    return s;
  };
  const race = (list: Squad[], rungs: Rung[]): Squad[] => {
    let left = [...new Set(list)];
    for (const [fights, keep] of rungs) {
      for (const s of left) play(s, fights);
      left = left.sort(byScore).slice(0, keep);
    }
    return left;
  };
  /** Nothing left to improve: it won every one of its fights. */
  const perfect = (s: Squad) => s.n >= 150 && s.winRate(s.n) === 1;

  // ---- 1. Who to consider ----
  const paper = paperScorer(d, setup, true);
  const scored = pool
    .map((m) => {
      const p = paper(m);
      // A Base boss grows with your team's aura: HP once, power twice.
      return { m, v: (p.value + p.dot * (R.STATUS_TEAM[0] ?? 0)) / (setup.tier ? 1 : rankAura(d, [m]) ** 3) };
    })
    .sort((a, b) => b.v - a.v);
  // The best copies of each: one in Elite, two in a Base fight, where a lower rank can be the better one.
  const copies = new Map<string, number>();
  const shortlist = <T extends Entrant>(list: T[], keep: Shortlist): T[] => {
    const seen = { plain: 0, mega: 0, legend: 0 };
    return list.filter((e) => ++seen[e.kind] <= (e.kind === 'plain' ? keep.plain : keep.special));
  };
  const kind = (m: LegendMember): Entrant['kind'] => (m.sp.mega ? 'mega' : setup.tier && isLegend(m.sp) ? 'legend' : 'plain');
  const seen = { plain: 0, mega: 0, legend: 0 };
  let entrants: Entrant[] = [];
  for (const { m, v } of scored) {
    const k = `${m.sp.id}${m.shiny && !setup.tier ? '*' : ''}`;
    const n = (copies.get(k) ?? 0) + 1;
    copies.set(k, n);
    if (n > (setup.tier ? 1 : 2)) continue;
    const t = kind(m);
    if (++seen[t] > (t === 'plain' ? ON_PAPER.plain : ON_PAPER.special)) continue;
    entrants.push({ m, kind: t, paper: v, solo: new Squad(arena, Array<LegendMember>(size).fill(m)) });
  }
  const listed = entrants;
  const paperTeam = counterTeam(
    d,
    setup,
    listed.map((e) => e.m),
    size,
    cap,
  );
  for (const [fights, left] of SCREENS) {
    for (const e of entrants) play(e.solo, fights);
    entrants = shortlist(
      entrants.sort((a, b) => byScore(a.solo, b.solo)),
      left,
    );
  }
  const bench = listed.filter((e) => !entrants.includes(e)).sort((a, b) => byScore(a.solo, b.solo));

  // ---- 2. Starting teams ----
  const fill = (first: LegendMember[], skip: (e: Entrant) => boolean = () => false): LegendMember[] => {
    const team = first.slice();
    for (const e of entrants) {
      if (team.length >= size) break;
      if (!skip(e) && fits(team, e.m)) team.push(e.m);
    }
    return team;
  };
  const top = (k: Entrant['kind']) => entrants.filter((e) => e.kind === k).slice(0, 4);
  const starts = [fill([]), fill([], (e) => e.kind === 'mega'), paperTeam];
  for (const mega of top('mega')) {
    starts.push(fill([mega.m]));
    for (const l of top('legend')) if (fits([mega.m], l.m)) starts.push(fill([mega.m, l.m]));
  }
  for (const l of top('legend')) starts.push(fill([l.m], (e) => e.kind === 'mega'));
  // Your current team too, when it's a full team the search could field itself.
  const inPool = new Set(pool.map((m) => m.key));
  const fieldable = current.length === size && current.every((m, i) => inPool.has(m.key) && fits(current, m, i));
  if (fieldable) starts.push(current);

  // ---- 3. Swaps ----
  const cands = entrants.map((e) => e.m);
  const swapsOf = (team: LegendMember[]) =>
    team.flatMap((_, i) => cands.filter((m) => fits(team, m, i)).map((m) => ({ i, m, s: squad(swap(team, i, m)) })));
  const climb = (from: Squad, widen: boolean): Squad => {
    let best = from;
    for (let step = 0; step < 8; step++) {
      play(best, 150);
      if (perfect(best)) break;
      const { team } = best;
      const one = swapsOf(team);
      for (const x of one) play(x.s, SWAP_FIGHTS);
      const good = one.sort((a, b) => byScore(a.s, b.s)).slice(0, 30);
      const two = good.flatMap((x, n) =>
        good.slice(n + 1).flatMap((y) => {
          if (x.i === y.i || x.m === y.m) return [];
          const next = swap(team, x.i, x.m);
          return fits(next, y.m, y.i) ? [{ v: x.s.score + y.s.score, team: swap(next, y.i, y.m) }] : [];
        }),
      );
      const pairs = two
        .sort((a, b) => b.v - a.v)
        .slice(0, 16)
        .map((x) => squad(x.team));
      const [next] = race([...good.map((x) => x.s), ...pairs], SWAP_RACE);
      if (next && next.scoreAt(150) > best.scoreAt(150)) {
        best = next;
        continue;
      }
      if (!widen) break;
      // Stuck: once, try the ones the screening left out, in the places of the three weakest members.
      widen = false;
      const weakest = team
        .map((m, i) => ({ i, v: soloOf.get(m.key) ?? 0 }))
        .sort((a, b) => a.v - b.v)
        .slice(0, 3);
      const late = bench
        .filter((e) => !cands.includes(e.m))
        .flatMap((e) => {
          const tries = weakest.filter(({ i }) => fits(team, e.m, i)).map(({ i }) => squad(swap(team, i, e.m)));
          for (const s of tries) play(s, 10);
          return tries.length ? [{ e, v: Math.max(...tries.map((s) => s.score)) }] : [];
        })
        .sort((a, b) => b.v - a.v)
        .slice(0, 8);
      if (!late.length) break;
      cands.push(...late.map((x) => x.e.m));
    }
    return best;
  };
  const soloOf = new Map(listed.map((e) => [e.m.key, e.solo.score]));
  const teams = starts.filter((t) => t.length);
  if (!teams.length) throw new Error('No Pokémon can join this fight.');
  const leaders = race(teams.map(squad), START_RACE);
  for (const [i, s] of leaders.entries()) if (perfect(climb(s, i === 0))) break;
  const finalists = [...squads.values()]
    .filter((s) => s.n >= 40)
    .sort(byScore)
    .slice(0, 8);
  let [best] = race([...finalists, ...(fieldable ? [squad(current)] : [])], FINAL_RACE);

  // ---- What each pick is worth ----
  // Its best replacement, over the same fights. One that clearly does better takes the slot.
  const [checks] = MARGIN_RACE[MARGIN_RACE.length - 1];
  const measure = () => {
    play(best, checks);
    const all = swapsOf(best.team);
    for (const x of all) play(x.s, SWAP_FIGHTS);
    return best.team.map((_, i) => {
      const rivals = all
        .filter((x) => x.i === i)
        .sort((a, b) => byScore(a.s, b.s))
        .slice(0, 6);
      const [s] = race(
        rivals.map((x) => x.s),
        MARGIN_RACE,
      );
      return { s, alt: rivals.find((x) => x.s === s)?.m ?? null };
    });
  };
  let rivals = measure();
  for (let pass = 0; pass < 2; pass++) {
    const [by] = rivals.flatMap(({ s }) => s ?? []).sort((a, b) => b.scoreAt(checks) - a.scoreAt(checks));
    if (!by || by.scoreAt(checks) <= best.scoreAt(checks)) break;
    const [last] = FINAL_RACE[FINAL_RACE.length - 1];
    play(by, last);
    play(best, last);
    if (by.score <= best.score) break;
    best = by;
    rivals = measure();
  }
  const own = best.winRate(checks);
  let margins = rivals.map(({ s, alt }): LegendMargin => {
    const win = s?.winRate(checks) ?? 0;
    return { alt, win, delta: own - win };
  });

  // The numbers shown: new dice, the same for all three.
  const finalRuns = opts.finalRuns ?? 400;
  const show = (team: LegendMember[]) => estimateLegend(d, setup, team, finalRuns, 11, arena);
  let { team } = best;
  let estimate = show(team);
  const currentEstimate = current.length ? show(current) : null;
  // Your current team is kept on a tie.
  if (fieldable && currentEstimate && goal(currentEstimate) >= goal(estimate) && squad(current) !== best) {
    team = current.slice();
    estimate = currentEstimate;
    best = squad(current);
    rivals = measure();
    const kept = best.winRate(checks);
    margins = rivals.map(({ s, alt }) => ({ alt, win: s?.winRate(checks) ?? 0, delta: kept - (s?.winRate(checks) ?? 0) }));
  }
  return { team, estimate, margins, paper: paperTeam, paperEstimate: show(paperTeam), current: currentEstimate };
}
