import { computed, type Ref } from 'vue';
import {
  allMons,
  assignToGroups,
  speciesOf,
  matchups,
  scoreIn,
  statContextOf,
  teamFits,
  UNDER_PER_DAY,
  type GameData,
  type RawSave,
  type SaveMon,
  type Species,
  type StatContext,
} from '@pokecatch/core';
import { speciesById } from './gameData.ts';
import { scaleFor, useShinyBonus, useUndergroundOptions } from './rankings.ts';
import { gameDay } from './save.ts';

export interface UnderMon {
  mon: SaveMon;
  sp: Species;
  ctx: StatContext;
  /** Grade of this copy in each theme (Underground matchup). */
  grade: Record<string, number>;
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
}

/** How many strong copies are scored per theme (by Overall grade first, to keep it fast). */
const SHORTLIST = 48;

export function useUndergroundPlan(data: Ref<GameData | null>, save: Ref<RawSave | null>) {
  const opts = useUndergroundOptions();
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

  /** Your Pokémon that can go today: in the PC, Lv50+, not sent yet today. Best Overall first. */
  const available = computed<UnderMon[]>(() => {
    const d = data.value,
      s = save.value,
      b = bonus.value;
    if (!d || !s || !b) return [];
    const byId = speciesById(d);
    const used = new Set(isToday.value ? Object.keys(s.under?.used ?? {}) : []);
    const overall = matchups(d)[0];
    const all = matchups(d, opts.value);
    const mus = themes.value.map((t) => all.find((m) => m.key === `under:${t}`)).filter((m) => !!m);
    const pool = allMons(s)
      .filter(({ mon, where }) => where === 'pc' && mon.level >= 50 && !used.has(mon.uid) && !!speciesOf(byId, mon.id))
      .map(({ mon }) => {
        const sp = speciesOf(byId, mon.id)!;
        const ctx = statContextOf(mon, b);
        return { mon, sp, ctx, overall: scoreIn(d, sp, overall, ctx).score };
      })
      .sort((x, y) => y.overall - x.overall);
    const short = pool.slice(0, SHORTLIST);
    return pool.map((x, i) => {
      const grade: Record<string, number> = {};
      // Outside the shortlist, a cheap stand-in (Overall rank order) keeps them pickable without scoring every theme.
      for (const mu of mus) grade[mu.key.slice(6)] = i < short.length ? scaleFor(d, mu)(scoreIn(d, x.sp, mu, x.ctx).score) : 0;
      return { mon: x.mon, sp: x.sp, ctx: x.ctx, grade };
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
    const base = themes.value.map((next, index) => {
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
    // All open bays at once: the disjoint teams with the highest total theme grade, so no bay is left the scraps.
    const open = base.filter((b) => !b.running).slice(0, Math.max(0, left.value));
    const cands = available.value.filter((m) => open.some((b) => (m.grade[b.theme] ?? 0) > 0));
    const weight = cands.map((m) => open.map((b) => m.grade[b.theme] ?? 0));
    const sizes = open.map(() => 3);
    let picks = assignToGroups(weight, sizes);
    // Team rules (one Mega, one Arceus, one Kyurem…): a bay keeps its best of each, the others are barred from it, and
    // the bays are assigned again.
    for (let pass = 0; pass < 20 && d; pass++) {
      let clash = false;
      picks.forEach((ps, g) => {
        const kept: UnderMon[] = [];
        for (const c of ps) {
          if (teamFits(d, kept, cands[c].sp)) kept.push(cands[c]);
          else {
            weight[c][g] = -1e6;
            clash = true;
          }
        }
      });
      if (!clash) break;
      picks = assignToGroups(weight, sizes);
    }
    open.forEach((b, i) => (b.recommended = picks[i].filter((c) => weight[c][i] >= 0).map((c) => cands[c].mon.uid)));
    return base;
  });

  /** Your best floor: start floors above it are locked in the game. */
  const best = computed(() => save.value?.under?.best ?? 0);
  /** Supreme geodes only drop once Mega Evolution is open (a Mega Stone record in the save). */
  const mega = computed(() => !!(save.value as { mega?: unknown } | null)?.mega);

  return { bays, available, left, themes, isToday, best, mega };
}
