import { computed, type Ref } from 'vue';
import {
  matchups,
  ownedSpecies,
  raidRegionToday,
  REGIONS,
  regionOf,
  scoreIn,
  type GameData,
  type Matchup,
  type RawSave,
  type RegionKey,
  type Species,
} from '@pokecatch/core';
import { live } from './extension.ts';
import { scaleFor, useUndergroundOptions } from './rankings.ts';
import { gameDay } from './save.ts';
import type { OwnedMon } from './sim.ts';

/** A possible raid boss, valued for you. */
export interface BossValue {
  id: number;
  sp: Species;
  region: RegionKey;
  /** You don't own this species as a shiny yet (a new shiny-dex entry and its bonus). */
  newShiny: boolean;
  /** Best Overall grade in its line from here on (it can evolve once caught), and the species that gets it. */
  potential: number;
  best: Species;
  /** Our pick of value: potential, cut to a third when you already own the shiny. */
  value: number;
}

/** Share of the value kept when the shiny is already in your dex. */
const OWNED_SHINY = 0.35;

export function useRaidPlan(data: Ref<GameData | null>, save: Ref<RawSave | null>, free: Ref<OwnedMon[]>) {
  const opts = useUndergroundOptions();
  const today = gameDay();
  const raidMus = computed(() => (data.value ? matchups(data.value, opts.value).filter((m) => m.group === 'raid') : []));
  const muOf = (id: number): Matchup | undefined => raidMus.value.find((m) => m.key === `raid:${id}`);

  /** Every boss of every region's pool, valued. */
  const values = computed<BossValue[]>(() => {
    const d = data.value;
    if (!d?.rules.raid) return [];
    const overall = matchups(d)[0];
    const g = scaleFor(d, overall);
    const byId = new Map(d.species.map((s) => [s.id, s]));
    const shinies = save.value ? ownedSpecies(save.value).shiny : new Map();
    const gradeOf = new Map<number, number>();
    const grade = (s: Species) => {
      let v = gradeOf.get(s.id);
      if (v === undefined) gradeOf.set(s.id, (v = g(scoreIn(d, s, overall).score)));
      return v;
    };
    // Best grade in the line from this species on (evolutions it can reach after the catch).
    const lineBest = (s: Species, seen = new Set<number>()): { potential: number; best: Species } => {
      let out = { potential: grade(s), best: s };
      seen.add(s.id);
      for (const e of s.evo ?? []) {
        const n = byId.get(e.to);
        if (!n || seen.has(n.id)) continue;
        const r = lineBest(n, seen);
        if (r.potential > out.potential) out = r;
      }
      return out;
    };
    const out: BossValue[] = [];
    for (const [region, ids] of Object.entries(d.rules.raid.pools))
      for (const id of ids) {
        const sp = byId.get(id);
        if (!sp) continue;
        const { potential, best } = lineBest(sp);
        const newShiny = !shinies.has(id);
        out.push({ id, sp, region: region as RegionKey, newShiny, potential, best, value: potential * (newShiny ? 1 : OWNED_SHINY) });
      }
    return out;
  });
  const valueOf = (id: number) => values.value.find((v) => v.id === id);

  /** Your best pair against a boss: grades, and the rounds the best one needs to KO it alone. */
  const easeOf = (id: number) => {
    const d = data.value,
      mu = muOf(id);
    if (!d || !mu) return null;
    const scale = scaleFor(d, mu);
    const ranked = free.value
      .map((x) => {
        const det = scoreIn(d, x.sp, mu, x.wire.ctx);
        return { x, grade: scale(det.score), kill: det.perFoe[0]?.kill ?? 1000 };
      })
      .sort((a, b) => b.grade - a.grade)
      .slice(0, d.rules.raid?.MINE ?? 2);
    return ranked.length ? { pair: ranked, kill: Math.min(...ranked.map((r) => r.kill)) } : null;
  };

  /** Regions you can raid: those with a raid record in your save (the game draws among regions you've unlocked). */
  const regions = computed<RegionKey[]>(() => {
    const r = save.value?.raids as { pity?: Record<string, unknown> } | undefined;
    const keys = new Set<string>([
      ...Object.keys(r?.pity ?? {}),
      ...Object.keys(save.value?.raids?.done ?? {}).map((k) => k.split('|')[0]),
    ]);
    const pools = data.value?.rules.raid?.pools ?? {};
    return REGIONS.map((x) => x.key).filter((k) => (keys.size ? keys.has(k) : true) && pools[k]?.length);
  });

  /** Today's boss: the one the game revealed (read by the extension), and whether you're tied to it. */
  const todayBoss = computed(() => {
    const s = save.value;
    const l = live.value.raid?.day === today ? live.value.raid : null;
    const region = (l ? regionOf(l.id) : s ? raidRegionToday(s, today) : null) as RegionKey | null;
    if (!l && !region) return null;
    const r = s?.raids;
    const key = region ? `${region}|${today}` : '';
    const caught = !!r?.done?.[key],
      fought = !!r?.tried?.[key],
      redrawn = r?.reroll?.day === today;
    const locked = caught || fought || redrawn || (l ? !l.canReroll : false);
    const why = caught ? 'caught' : fought ? 'fight started' : redrawn ? 'already redrawn' : l && !l.canReroll ? 'no redraw left' : null;
    return { id: l?.id ?? null, region, locked, why };
  });

  /**
   * Keep or redraw. The redraw goes to another region you can raid; its boss there is hidden until then, so this
   * averages each region's whole pool (assumed equally likely; the game doesn't say).
   */
  const advice = computed(() => {
    const t = todayBoss.value;
    if (!t?.id || t.locked) return null;
    const cur = valueOf(t.id);
    const others = regions.value.filter((r) => r !== t.region);
    if (!cur || !others.length) return null;
    const regionMean = (r: RegionKey) => {
      const v = values.value.filter((x) => x.region === r);
      return v.reduce((a, x) => a + x.value, 0) / Math.max(1, v.length);
    };
    const redraw = others.reduce((a, r) => a + regionMean(r), 0) / others.length;
    const better = values.value.filter((x) => others.includes(x.region) && x.value > cur.value).length;
    const total = values.value.filter((x) => others.includes(x.region)).length;
    return { keep: cur.value >= redraw, current: cur.value, redraw, betterShare: total ? better / total : 0, others };
  });

  return { values, valueOf, easeOf, regions, todayBoss, advice, muOf };
}
