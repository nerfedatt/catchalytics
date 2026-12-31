import { computed, shallowRef, watch, type Ref } from 'vue';
import {
  allMons,
  assignToGroups,
  refineUnderPlan,
  speciesOf,
  matchups,
  scoreIn,
  statContextOf,
  teamFits,
  underTop,
  UNDER_PER_DAY,
  type GameData,
  type MonPlace,
  type PlanEstimator,
  type RawSave,
  type SaveMon,
  type Species,
  type StatContext,
} from '@pokecatch/core';
import { speciesById } from './gameData.ts';
import { prepareScales, scaleFor, useShinyBonus, useUndergroundOptions } from './rankings.ts';
import { runJobs } from './pool.ts';
import { gameDay } from './save.ts';
import { suggestionPool, usePoolOptions, weighedCtx } from './sim.ts';

export interface UnderMon {
  mon: SaveMon;
  sp: Species;
  ctx: StatContext;
  /** Grade of this copy in each theme (Underground matchup). */
  grade: Record<string, number>;
  /** Where it is now: busy ones only come with the "Include busy" pool option. */
  where: MonPlace;
  /** Weighed at Lv100 ("Include level-ups" or "rank-ups"): `ctx` is at Lv100 too, so the guard check and run estimate assume it. */
  potential?: boolean;
  /** Weighed at rank V ("Include rank-ups"), and `ctx` with it. */
  rankUp?: boolean;
}

/** An expedition under way in a bay. Only its team, theme, start floor and whether it's over are read, never its result. */
export interface RunningBay {
  mons: SaveMon[];
  /** The team as fighters' inputs, for our own estimate of where it ends. */
  members: { mon: SaveMon; sp: Species; ctx: StatContext }[];
  from: number;
  /** When it set off (ms): live readings older than this belong to an earlier run. */
  startedAt: number;
  /** Over, waiting for Take back in the game. */
  done: boolean;
}

export interface Bay {
  index: number;
  /** The running expedition's theme, else the bay's next one. */
  theme: string;
  running: RunningBay | null;
  /** Our suggestion (uids). */
  recommended: string[];
  /** Your preset team for this bay in the game (uids). */
  preset: string[];
  /** Free but left out today: fewer expeditions left than free bays, and the others' themes suit your Pokémon better. */
  skipped?: boolean;
}

/** How many strong copies are scored per theme (by Overall grade first, to keep it fast). */
const SHORTLIST = 48;

/** Every way to choose `k` items out of `list`, in order. */
function combinations<T>(list: T[], k: number): T[][] {
  if (k <= 0) return [[]];
  const out: T[][] = [];
  list.forEach((x, i) => {
    for (const rest of combinations(list.slice(i + 1), k - 1)) out.push([x, ...rest]);
  });
  return out;
}

/**
 * The best disjoint teams of 3 for these bays (exact assignment on theme grades), within the team rules: a bay keeps
 * its best Mega, Arceus, Kyurem…, the others are barred from that bay and the bays are assigned again.
 */
function assignTeams(d: GameData, available: UnderMon[], bays: Bay[]): { teams: string[][]; total: number } {
  const cands = available.filter((m) => bays.some((b) => (m.grade[b.theme] ?? 0) > 0));
  const weight = cands.map((m) => bays.map((b) => m.grade[b.theme] ?? 0));
  const sizes = bays.map(() => 3);
  let picks = assignToGroups(weight, sizes);
  for (let pass = 0; pass < 20; pass++) {
    let clash = false;
    picks.forEach((ps, g) => {
      const kept: UnderMon[] = [];
      for (const c of ps) {
        if (teamFits(d, kept, cands[c])) kept.push(cands[c]);
        else {
          weight[c][g] = -1e6;
          clash = true;
        }
      }
    });
    if (!clash) break;
    picks = assignToGroups(weight, sizes);
  }
  const teams = picks.map((ps, g) => ps.filter((c) => weight[c][g] >= 0));
  const total = teams.reduce((t, ps, g) => t + ps.reduce((u, c) => u + weight[c][g], 0), 0);
  return { teams: teams.map((ps) => ps.map((c) => cands[c].mon.uid)), total };
}

/** Simulated runs per team while searching: a quick look from one start floor, then a steadier one from each. */
const QUICK_RUNS = 24;
const STEADY_RUNS = 90;

/** Start floors worth comparing: from 75 up, unlocked by your best floor (else your highest one). */
export function startFloorsFor(d: GameData | null, bestFloor: number): number[] {
  const all = d?.rules.underground.startFloors ?? [75, 100, 150];
  const open = all.filter((s) => s >= 75 && (!bestFloor || s <= bestFloor));
  return open.length ? open : [Math.max(1, ...all.filter((s) => s <= bestFloor))];
}

/** An optimized plan: a team (uids) per bay, by bay index, and its simulated gem value next to the grades' plan. */
export interface OptimizedPlan {
  teams: Map<number, string[]>;
  value: number;
  before: number;
}

export function useUndergroundPlan(data: Ref<GameData | null>, save: Ref<RawSave | null>) {
  const opts = useUndergroundOptions();
  const pool = usePoolOptions();
  const bonus = useShinyBonus(data);
  const today = gameDay();

  const isToday = computed(() => save.value?.under?.day === today);
  const left = computed(() => UNDER_PER_DAY - (isToday.value ? (save.value?.under?.sent ?? 0) : 0));
  const themes = computed(() => {
    const next = save.value?.under?.next ?? {};
    return Object.keys(next)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => next[k]);
  });

  /** Today's theme matchups, and whether their grade scales are worked out (on the helper threads, not this page). */
  const themeMus = computed(() => {
    const d = data.value;
    if (!d) return [];
    const all = matchups(d, opts.value);
    return themes.value.map((t) => all.find((m) => m.key === `under:${t}`)).filter((m) => !!m);
  });
  const scaled = shallowRef<unknown>(null);
  watch(
    themeMus,
    (mus) => {
      const d = data.value;
      if (!d) return;
      const o = { ...opts.value };
      prepareScales(d, mus, o)
        .catch(() => undefined)
        .then(() => {
          if (themeMus.value === mus) scaled.value = mus;
        });
    },
    { immediate: true },
  );

  /** Your Pokémon that can go today: in the PC, Lv50+, not sent yet today (the pool options widen this). Best Overall first. */
  const available = computed<UnderMon[]>(() => {
    const d = data.value,
      s = save.value,
      b = bonus.value,
      mus = themeMus.value;
    if (!d || !s || !b || scaled.value !== mus) return [];
    const byId = speciesById(d);
    const used = new Set(isToday.value ? Object.keys(s.under?.used ?? {}) : []);
    const overall = matchups(d)[0];
    const po = pool.value;
    const mine = allMons(s)
      .filter(({ mon }) => !used.has(mon.uid))
      .map(({ mon, where }) => ({ mon, where, sp: speciesOf(byId, mon.id)! }))
      .filter((x) => !!x.sp);
    const list = suggestionPool(mine, 50, po)
      .map(({ mon, where, sp }) => {
        const { ctx, potential, rankUp } = weighedCtx(mon, statContextOf(mon, b), po);
        return { mon, where, sp, ctx, potential, rankUp, overall: scoreIn(d, sp, overall, ctx).score };
      })
      .sort((x, y) => y.overall - x.overall);
    const short = list.slice(0, SHORTLIST);
    return list.map((x, i) => {
      const grade: Record<string, number> = {};
      // Outside the shortlist, a cheap stand-in (Overall rank order) keeps them pickable without scoring every theme.
      for (const mu of mus) grade[mu.key.slice(6)] = i < short.length ? scaleFor(d, mu)(scoreIn(d, x.sp, mu, x.ctx).score) : 0;
      return {
        mon: x.mon,
        sp: x.sp,
        ctx: x.ctx,
        grade,
        where: x.where,
        ...(x.potential ? { potential: true } : {}),
        ...(x.rankUp ? { rankUp: true } : {}),
      };
    });
  });

  /** Today's bays with a suggested team each, no Pokémon twice. Only as many bays as expeditions left are filled. */
  const bays = computed<Bay[]>(() => {
    const s = save.value,
      d = data.value,
      b = bonus.value;
    const slots = s?.under?.slots ?? [];
    const byId = d ? speciesById(d) : new Map<number, Species>();
    const now = Date.now();
    const base = themes.value.map((next, index): Bay => {
      // Slots only hold the bays in use, each naming its bay.
      const slot = slots.find((x) => x?.bay === index);
      const mons = slot?.mons ?? [];
      const running: RunningBay | null = mons.length
        ? {
            mons,
            members: mons
              .map((mon) => ({ mon, sp: speciesOf(byId, mon.id)!, ctx: b ? statContextOf(mon, b) : null }))
              .filter((m): m is RunningBay['members'][number] => !!m.sp && !!m.ctx),
            from: slot?.from ?? 1,
            startedAt: slot?.start ?? 0,
            done: !!slot?.end && slot.end <= now,
          }
        : null;
      return {
        index,
        theme: (running && slot?.theme) || next,
        running,
        recommended: [] as string[],
        preset: s?.eventTeams?.[`under:${index}`] ?? [],
      };
    });
    // Disjoint teams with the highest total theme grade over the bays filled, so no bay is left the scraps. With fewer
    // expeditions left than free bays, every choice of bays is tried and the best total wins: themes differ by bay.
    const free = base.filter((b) => !b.running);
    const n = Math.min(free.length, Math.max(0, left.value));
    let best: { bays: Bay[]; teams: string[][]; total: number } | null = null;
    for (const pick of combinations(free, n)) {
      const plan = d ? assignTeams(d, available.value, pick) : { teams: pick.map(() => []), total: 0 };
      if (!best || plan.total > best.total + 1e-9) best = { bays: pick, ...plan };
    }
    best?.bays.forEach((b, i) => (b.recommended = best.teams[i]));
    if (n > 0 && n < free.length) for (const b of free) b.skipped = !best?.bays.includes(b);
    return base;
  });

  /** Your best floor: start floors above it are locked in the game. */
  const best = computed(() => underTop(save.value));
  /** Supreme geodes only drop once Mega Evolution is open (a Mega Stone record in the save). */
  const mega = computed(() => !!(save.value as { mega?: unknown } | null)?.mega);

  /**
   * The best teams by simulated gem value, starting from the grades' picks (`refineUnderPlan`): for every free bay at
   * once, or for the bay `only` with the Pokémon in `taken` (the other bays' teams) left where they are. Resolves to
   * null when `cancelled` says the answer isn't needed any more.
   */
  async function optimize(cancelled: () => boolean, only?: number, taken?: Set<string>): Promise<OptimizedPlan | null> {
    const d = data.value;
    if (!d) return null;
    const mons = available.value.filter((m) => !taken?.has(m.mon.uid));
    const free = bays.value.filter((b) => !b.running && (only == null || b.index === only));
    const cands = new Map(mons.map((m) => [m.mon.uid, { sp: m.sp, ctx: m.ctx, shiny: !!m.mon.shiny, key: m.mon.uid }]));
    const planBays = free.map((b) => {
      const chosen = only != null || b.recommended.length > 0;
      // A bay left out by the grades still gets a team, so the search can prefer it.
      const uids = only == null && chosen ? b.recommended : assignTeams(d, mons, [b]).teams[0];
      const pool = mons
        .filter((m) => (m.grade[b.theme] ?? 0) > 0)
        .sort((x, y) => y.grade[b.theme] - x.grade[b.theme])
        .map((m) => cands.get(m.mon.uid)!);
      return { theme: b.theme, chosen: chosen && uids.length > 0, team: uids.map((u) => cands.get(u)!), pool };
    });
    if (!planBays.some((b) => b.chosen)) return null;

    const starts = startFloorsFor(d, best.value);
    const quickStart = starts.filter((s) => s <= 100).pop() ?? starts[0];
    const dexMax = opts.value.dexMax,
      hasMega = mega.value;
    const stopped = new Error('cancelled');
    const est: PlanEstimator = async (jobs) => {
      if (cancelled()) throw stopped;
      const parts = jobs.flatMap((j) => (j.steady ? starts : [quickStart]).map((start) => ({ j, start })));
      const res = await runJobs(
        d,
        parts.map(({ j, start }) => ({
          kind: 'underRun' as const,
          team: j.team.map((c) => ({ id: c.sp.id, ctx: c.ctx, key: c.key })),
          theme: j.theme,
          start,
          dexMax,
          mega: hasMega,
          runs: j.steady ? STEADY_RUNS : QUICK_RUNS,
          seed: j.steady ? 1 : 2,
        })),
      );
      if (cancelled()) throw stopped;
      const value = new Map(jobs.map((j) => [j, 0]));
      parts.forEach(({ j }, i) => value.set(j, Math.max(value.get(j)!, res[i].gems)));
      return jobs.map((j) => value.get(j)!);
    };
    try {
      const plan = await refineUnderPlan(d, planBays, est);
      return {
        teams: new Map(free.map((b, i) => [b.index, (plan.teams[i] ?? []).map((c) => c.key)])),
        value: plan.value,
        before: plan.before,
      };
    } catch (e) {
      if (e === stopped) return null;
      throw e;
    }
  }

  return { bays, available, left, themes, isToday, best, mega, optimize };
}
