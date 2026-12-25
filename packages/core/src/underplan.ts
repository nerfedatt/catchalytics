// Underground plan search: teams for several bays at once, compared by the gem value of simulated runs instead of by
// grades. The runs themselves come from an estimator the caller provides (the web app spreads them over threads).
import { teamFits } from './forms.ts';
import type { Candidate } from './teams.ts';
import type { GameData } from './types.ts';

export interface PlanBay {
  theme: string;
  /** Who can go to this bay, best grade first. */
  pool: Candidate[];
  /** The team to start from. */
  team: Candidate[];
  /** False for a bay the starting plan leaves out (fewer expeditions than bays). */
  chosen: boolean;
}

export interface PlanJob {
  theme: string;
  team: Candidate[];
  /** A slower, steadier estimate: only steady values decide the plan. */
  steady: boolean;
}
/** Gem value of each job's team in its theme, in the jobs' order. */
export type PlanEstimator = (jobs: PlanJob[]) => Promise<number[]>;

export interface UnderPlan {
  /** Per bay, its team, or null when left out. */
  teams: (Candidate[] | null)[];
  /** Total gem value of the plan, and of the plan it started from. */
  value: number;
  before: number;
}

interface Valued {
  team: Candidate[];
  value: number;
}

/** The `keep` best ways to send `count` bays out, one listed team each and no Pokémon twice, best first. */
export function topPlans(lists: Valued[][], count: number, keep: number): { picks: (Valued | null)[]; total: number }[] {
  const sorted = lists.map((l) => [...l].sort((a, b) => b.value - a.value));
  // The most the bays from `i` on can still add, conflicts aside.
  const rest = [...sorted.map((l) => l[0]?.value ?? 0), 0];
  for (let i = sorted.length - 1; i >= 0; i--) rest[i] += rest[i + 1];
  const out: { picks: (Valued | null)[]; total: number }[] = [];
  const used = new Set<string>();
  const picks: (Valued | null)[] = [];
  const full = (bound: number) => out.length >= keep && bound <= out[out.length - 1].total;
  const walk = (i: number, left: number, total: number) => {
    if (i === sorted.length) {
      if (left || full(total)) return;
      out.push({ picks: [...picks], total });
      out.sort((a, b) => b.total - a.total);
      if (out.length > keep) out.pop();
      return;
    }
    if (left > 0)
      for (const v of sorted[i]) {
        if (full(total + v.value + rest[i + 1])) break;
        if (v.team.some((c) => used.has(c.key))) continue;
        for (const c of v.team) used.add(c.key);
        picks.push(v);
        walk(i + 1, left - 1, total + v.value);
        picks.pop();
        for (const c of v.team) used.delete(c.key);
      }
    if (sorted.length - i > left && !full(total + rest[i + 1])) {
      picks.push(null);
      walk(i + 1, left, total);
      picks.pop();
    }
  };
  walk(0, count, 0);
  return out;
}

/**
 * Improves a plan by simulated gem value. Each round lists every one-Pokémon change of each bay's team (the `tries` best
 * grades, wherever they are now), then picks the best mix of teams with no Pokémon twice: a Pokémon can move to another
 * bay while a third one takes its place. Quick estimates choose the plans worth a steady one; rounds go on until the
 * total gains less than `minGain`.
 */
export async function refineUnderPlan(
  d: GameData,
  bays: PlanBay[],
  est: PlanEstimator,
  { tries = 10, keep = 10, rounds = 6, minGain = 0.003 } = {},
): Promise<UnderPlan> {
  const memo = new Map<string, number>();
  const keyOf = (theme: string, team: Candidate[], steady: boolean) =>
    `${steady}|${theme}|${team
      .map((c) => c.key)
      .sort()
      .join()}`;
  const values = async (lists: Candidate[][][], steady: boolean): Promise<Valued[][]> => {
    const jobs = new Map<string, PlanJob>();
    lists.forEach((l, i) =>
      l.forEach((team) => {
        const k = keyOf(bays[i].theme, team, steady);
        if (!memo.has(k)) jobs.set(k, { theme: bays[i].theme, team, steady });
      }),
    );
    const res = await est([...jobs.values()]);
    [...jobs.keys()].forEach((k, i) => memo.set(k, res[i]));
    return lists.map((l, i) => l.map((team) => ({ team, value: memo.get(keyOf(bays[i].theme, team, steady))! })));
  };

  const count = bays.filter((b) => b.chosen).length;
  const centres = bays.map((b) => b.team);
  let plan = bays.map((b) => (b.chosen ? b.team : null));
  const first = await values(
    plan.map((t) => (t ? [t] : [])),
    true,
  );
  const before = first.reduce((a, l) => a + (l[0]?.value ?? 0), 0);
  let value = before;
  for (let r = 0; r < rounds; r++) {
    const lists = bays.map((b, i) => {
      const team = centres[i];
      if (!team.length) return [];
      const inTeam = new Set(team.map((c) => c.key));
      const others = b.pool.filter((c) => !inTeam.has(c.key)).slice(0, tries);
      const swaps = team.flatMap((_, j) => {
        const mates = team.filter((__, k) => k !== j);
        return others.filter((c) => teamFits(d, mates, c.sp)).map((c) => team.map((m, k) => (k === j ? c : m)));
      });
      return [team, ...swaps];
    });
    const hopeful = topPlans(await values(lists, false), count, keep);
    const short = bays.map((_, i) => [...new Set([plan[i], ...hopeful.map((p) => p.picks[i]?.team)])].filter((t) => !!t));
    const best = topPlans(await values(short, true), count, 1)[0];
    if (!best || best.total <= value * (1 + minGain)) break;
    plan = best.picks.map((p) => p?.team ?? null);
    value = best.total;
    plan.forEach((t, i) => t && (centres[i] = t));
  }
  return { teams: plan, value, before };
}
