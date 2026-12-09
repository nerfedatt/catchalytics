import { computed, type Ref } from 'vue';
import {
  allMons,
  baseSpeciesId,
  matchups,
  scoreIn,
  statContextOf,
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

export interface Bay {
  index: number;
  theme: string;
  /** On an expedition right now: its team (only the team is read, never the run's result). */
  running: SaveMon[] | null;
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
      .filter(({ mon, where }) => where === 'pc' && mon.level >= 50 && !used.has(mon.uid) && byId.has(baseSpeciesId(mon.id)))
      .map(({ mon }) => {
        const sp = byId.get(baseSpeciesId(mon.id))!;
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
    const s = save.value;
    const slots = s?.under?.slots ?? [];
    const base = themes.value.map((theme, index) => {
      const run = slots[index]?.mons;
      return {
        index,
        theme,
        running: run && run.length ? run : null,
        recommended: [] as string[],
        preset: s?.eventTeams?.[`under:${index}`] ?? [],
      };
    });
    const open = base.filter((b) => !b.running).slice(0, Math.max(0, left.value));
    const pairs = available.value.flatMap((m) => open.map((b) => ({ m, b, g: m.grade[b.theme] ?? 0 })));
    pairs.sort((x, y) => y.g - x.g);
    const taken = new Set<string>();
    for (const { m, b } of pairs) {
      if (b.recommended.length >= 3 || taken.has(m.mon.uid)) continue;
      b.recommended.push(m.mon.uid);
      taken.add(m.mon.uid);
    }
    return base;
  });

  return { bays, available, left, themes, isToday };
}
