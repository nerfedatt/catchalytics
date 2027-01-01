import { computed, ref, watch, type Ref } from 'vue';
import {
  fittingTop,
  matchups,
  ownedSpecies,
  leagueDone,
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
import { GENERIC_SHINY_BONUS, scaleFor, speciesGrades, useUndergroundOptions } from './rankings.ts';
import type { OwnedMon } from './sim.ts';
import { useToday } from './today.ts';

/** A possible raid boss, valued for you. */
export interface BossValue {
  id: number;
  sp: Species;
  region: RegionKey;
  /** You don't own this species as a shiny yet (a new shiny-dex entry and its bonus). */
  newShiny: boolean;
  /**
   * Its line (from it on) has a Mega whose shiny you don't have yet: a shiny can Mega Evolve into it while you keep the
   * base one, so that Mega adds its own value.
   */
  newMega: boolean;
  /** Best Overall grade in its line from here on (it can evolve once caught), and the species that gets it. */
  potential: number;
  best: Species;
  /** The best Mega its line can reach (one you don't have as a shiny first), and its Overall grade. */
  mega: { sp: Species; grade: number; owned: boolean } | null;
  /**
   * Our pick of value: the line's potential (cut to about a third when you already own the shiny), plus the Mega's grade
   * when you don't have it as a shiny: base and Mega both end up in your box.
   */
  value: number;
}

/** Share of the base value kept when you already own the shiny. */
const OWNED_SHINY = 0.35;

/** Today's lane: one boss per region, the same for every player (the game's Discord bot posts it at midnight Paris time). */
export type Lane = Partial<Record<RegionKey, number>>;

const LANE_KEY = 'catchalytics:raidLane';
const CUT_KEY = 'catchalytics:raidOwnedCut';
/** Whether what you already own lowers a boss's value (off: every boss valued as if you owned nothing). Kept in this browser. */
const ownedCut = ref(localStorage.getItem(CUT_KEY) !== '0');
watch(ownedCut, (v) => localStorage.setItem(CUT_KEY, v ? '1' : '0'));
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** The stored lane and the part of it that came from a pasted post, if it is today's. */
function loadLane(day: string): { lane: Lane; paste: Lane } {
  try {
    const v = JSON.parse(localStorage.getItem(LANE_KEY) ?? 'null') as { day?: string; lane?: Lane; paste?: Lane } | null;
    return v?.day === day ? { lane: v.lane ?? {}, paste: v.paste ?? {} } : { lane: {}, paste: {} };
  } catch {
    return { lane: {}, paste: {} };
  }
}

/**
 * Reads the Discord post ("Kanto · Graveler", one line per region; `-`, `:` or `|` also work). A name only counts
 * when it is in that region's raid pool; other lines are skipped.
 */
export function parseLane(text: string, d: GameData): Lane {
  const pools = d.rules.raid?.pools ?? {};
  const byName = new Map(d.species.map((s) => [fold(s.name), s.id]));
  const out: Lane = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^[^A-Za-z]*([A-Za-z]+)[\s*]*[·•:|\-–—]\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    const region = REGIONS.find((r) => fold(r.name) === fold(m[1]))?.key;
    const id = byName.get(fold(m[2]));
    if (region && id && pools[region]?.includes(id)) out[region] = id;
  }
  return out;
}

export function useRaidPlan(data: Ref<GameData | null>, save: Ref<RawSave | null>, free: Ref<OwnedMon[]>) {
  const opts = useUndergroundOptions();
  const today = useToday();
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
    // Bosses are shiny: grade them as the Rankings page does in shiny mode (Overall, Lv100, rank 0, +10% shiny bonus).
    const listed = speciesGrades(d, overall, GENERIC_SHINY_BONUS);
    const grade = (s: Species) =>
      listed.get(s.id)?.grade ?? g(scoreIn(d, s, overall, { level: 100, rank: 0, shinyBonus: GENERIC_SHINY_BONUS }).score);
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
    // Mega forms by base species, and whether the save's dex has each one's shiny (form ids are dex keys too).
    const megas = new Map<number, Species[]>();
    for (const f of d.forms ?? []) if (f.mega && f.base) megas.set(f.base, [...(megas.get(f.base) ?? []), f]);
    const dex = save.value?.dex;
    /** Every Mega its line can reach from this species on. */
    const lineMegas = (s: Species, seen = new Set<number>()): Species[] => {
      seen.add(s.id);
      return [
        ...(megas.get(s.id) ?? []),
        ...(s.evo ?? []).flatMap((e) => {
          const n = byId.get(e.to);
          return n && !seen.has(n.id) ? lineMegas(n, seen) : [];
        }),
      ];
    };
    /** The best Mega of the line, missing shinies first. */
    const megaOf = (s: Species): BossValue['mega'] => {
      const all = lineMegas(s).map((m) => ({ sp: m, grade: grade(m), owned: !!dex?.[m.id]?.shiny }));
      return all.sort((a, b) => +a.owned - +b.owned || b.grade - a.grade)[0] ?? null;
    };
    const out: BossValue[] = [];
    for (const [region, ids] of Object.entries(d.rules.raid.pools))
      for (const id of ids) {
        const sp = byId.get(id);
        if (!sp) continue;
        const { potential, best } = lineBest(sp);
        const newShiny = !shinies.has(id);
        const mega = megaOf(sp);
        const newMega = !!mega && !mega.owned;
        const value = ownedCut.value
          ? potential * (newShiny ? 1 : OWNED_SHINY) + (newMega ? mega.grade : 0)
          : potential + (mega?.grade ?? 0);
        out.push({ id, sp, region: region as RegionKey, newShiny, newMega, potential, best, mega, value });
      }
    return out;
  });
  const valueOf = (id: number) => values.value.find((v) => v.id === id);

  /** The boss's whole family from its root, in evolution order, with what you've caught (normal / shiny). */
  const familyOf = (id: number): { id: number; normal: boolean; shiny: boolean }[] => {
    const d = data.value;
    if (!d) return [];
    const parent = new Map<number, number>();
    for (const s of d.species) for (const e of s.evo ?? []) parent.set(e.to, s.id);
    const byId = new Map(d.species.map((s) => [s.id, s]));
    let root = id;
    for (let i = 0; i < 5 && parent.has(root); i++) root = parent.get(root)!;
    const owned = save.value ? ownedSpecies(save.value) : null;
    const out: { id: number; normal: boolean; shiny: boolean }[] = [];
    const walk = (sid: number) => {
      if (out.some((x) => x.id === sid) || out.length > 12) return;
      out.push({ id: sid, normal: !!owned?.normal.has(sid), shiny: !!owned?.shiny.has(sid) });
      for (const e of byId.get(sid)?.evo ?? []) walk(e.to);
    };
    walk(root);
    return out;
  };

  /** Your best pair against a boss: grades, and the rounds the best one needs to KO it alone. */
  const easeOf = (id: number) => {
    const d = data.value,
      mu = muOf(id);
    if (!d || !mu) return null;
    const scale = scaleFor(d, mu);
    const ranked = free.value
      .map((x) => {
        const det = scoreIn(d, x.sp, mu, x.wire.ctx);
        return { x, sp: x.sp, mon: x.mon, grade: scale(det.score), kill: det.perFoe[0]?.kill ?? 1000 };
      })
      .sort((a, b) => b.grade - a.grade);
    const pair = fittingTop(d, ranked, d.rules.raid?.MINE ?? 2).team;
    return pair.length ? { pair, kill: Math.min(...pair.map((r) => r.kill)) } : null;
  };

  /**
   * Regions you can raid: the game draws among open regions whose League you've won (`regionDone`). Without chapter
   * data, falls back to the regions with a raid record in your save. Today's region always counts.
   */
  const regions = computed<RegionKey[]>(() => {
    const d = data.value,
      s = save.value;
    const pools = d?.rules.raid?.pools ?? {};
    const r = s?.raids as { pity?: Record<string, unknown> } | undefined;
    const keys = new Set<string>([...Object.keys(r?.pity ?? {}), ...Object.keys(s?.raids?.done ?? {}).map((k) => k.split('|')[0])]);
    const drawn = s ? raidRegionToday(s, today.value) : null;
    const won = (k: RegionKey) => (d?.hunt?.chapters?.length && s ? leagueDone(d, s, k) : keys.size ? keys.has(k) : true);
    return REGIONS.map((x) => x.key).filter((k) => pools[k]?.length && (k === drawn || won(k)));
  });

  const stored = loadLane(today.value);
  /** The bosses read from the pasted post. The lane is the same for everyone, so it outranks the extension's read. */
  const paste = ref<Lane>(stored.paste);

  /**
   * Today's boss: the one the game revealed (read by the extension), and whether you're tied to it. A read that
   * contradicts the pasted lane for its region is a stale tile (yesterday's boss still on screen): it is dropped.
   */
  const todayBoss = computed(() => {
    const s = save.value;
    let l = live.value.raid?.day === today.value ? live.value.raid : null;
    const pastedId = l ? paste.value[regionOf(l.id) as RegionKey] : undefined;
    if (l && pastedId && pastedId !== l.id) l = null;
    const region = (l ? regionOf(l.id) : s ? raidRegionToday(s, today.value) : null) as RegionKey | null;
    if (!l && !region) return null;
    const r = s?.raids;
    const key = region ? `${region}|${today.value}` : '';
    const caught = !!r?.done?.[key],
      fought = !!r?.tried?.[key],
      redrawn = r?.reroll?.day === today.value;
    const locked = caught || fought || redrawn || (l ? !l.canReroll : false);
    const why = caught ? 'caught' : fought ? 'fight started' : redrawn ? 'already redrawn' : l && !l.canReroll ? 'no redraw left' : null;
    return { id: l?.id ?? null, region, locked, why };
  });

  /** Today's lane, kept in this browser for the day. Your drawn boss fills its region by itself. */
  const lane = ref<Lane>(stored.lane);
  // A new day has its own lane.
  watch(today, (day) => {
    const now = loadLane(day);
    lane.value = now.lane;
    paste.value = now.paste;
  });
  watch(
    [lane, paste],
    ([l, p]) => {
      try {
        localStorage.setItem(LANE_KEY, JSON.stringify({ day: today.value, lane: l, paste: p }));
      } catch {
        /* storage off */
      }
    },
    { deep: true },
  );
  watch(
    todayBoss,
    (t) => {
      if (t?.id && t.region && lane.value[t.region] !== t.id) lane.value = { ...lane.value, [t.region]: t.id };
    },
    { immediate: true },
  );

  /** The lane's bosses, valued and ranked; `raidable` says whether the region is in your draw (its League won). */
  /**
   * With "Count what I own" on, a boss whose shiny you don't own yet ranks above every one you own, whatever the values
   * (you, 2026-12-13): a new species beats an owned one, even one whose shiny Mega you lack.
   */
  const tier = (v: { newShiny: boolean } | null | undefined) => (ownedCut.value && v?.newShiny ? 1 : 0);

  const laneValues = computed(() =>
    REGIONS.filter((r) => data.value?.rules.raid?.pools[r.key]?.length)
      .map((r) => {
        const id = lane.value[r.key];
        return { region: r.key, v: id ? (valueOf(id) ?? null) : null, raidable: regions.value.includes(r.key) };
      })
      .sort((a, b) => Number(b.raidable) - Number(a.raidable) || tier(b.v) - tier(a.v) || (b.v?.value ?? -1) - (a.v?.value ?? -1)),
  );

  /**
   * Keep or redraw. The redraw goes to another region you can raid, decided by the server (taken as equally likely).
   * Each region counts with its lane boss when filled in, else with its pool's average.
   */
  const advice = computed(() => {
    const t = todayBoss.value;
    if (!t?.id || t.locked) return null;
    const cur = valueOf(t.id);
    const others = regions.value.filter((r) => r !== t.region);
    if (!cur || !others.length) return null;
    /** Each region's boss (or its pool's average, new when most of the pool is), as a tier and a value. */
    const regionValue = (r: RegionKey) => {
      const id = lane.value[r];
      const known = id ? valueOf(id) : undefined;
      if (known) return { tier: tier(known), value: known.value };
      const v = values.value.filter((x) => x.region === r);
      const fresh = v.filter((x) => x.newShiny).length * 2 > v.length;
      return { tier: tier({ newShiny: fresh }), value: v.reduce((a, x) => a + x.value, 0) / Math.max(1, v.length) };
    };
    const mine = { tier: tier(cur), value: cur.value };
    const outranks = (a: typeof mine, b: typeof mine) => a.tier > b.tier || (a.tier === b.tier && a.value > b.value);
    const each = others.map(regionValue);
    const redraw = each.reduce((a, x) => a + x.value, 0) / others.length;
    const better = each.filter((x) => outranks(x, mine)).length;
    const known = others.filter((r) => lane.value[r]).length;
    // Same tier everywhere: compare with the average redraw. Otherwise a new species outranks any value, so keep unless
    // most redraws would beat today's boss.
    const mixed = each.some((x) => x.tier !== mine.tier);
    const keep = mixed ? better * 2 <= others.length : cur.value >= redraw;
    return { keep, current: cur.value, redraw, better, others, known };
  });

  return { values, valueOf, easeOf, regions, todayBoss, advice, muOf, lane, paste, laneValues, familyOf, ownedCut };
}
