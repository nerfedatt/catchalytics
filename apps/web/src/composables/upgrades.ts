import { computed, type ComputedRef, type Ref } from 'vue';
import {
  bestTaste,
  candiesFor,
  gemTierOf,
  matchups,
  scoreIn,
  SUPREME,
  xpBetween,
  type GameData,
  type Matchup,
  type SaveMon,
  type Species,
  type StatContext,
  type StatKey,
  type TastePair,
  type TastePlan,
} from '@pokecatch/core';
import { FLAVORS, roman } from '../ui.ts';
import { scaleFor } from './rankings.ts';
import { useSave } from './save.ts';
import type { OwnedMon } from './sim.ts';

// What each of your Pokémon can still gain (rank, level, taste, evolution) and what it costs, for the Power-Ups and
// Battle Tower pages.

export const TASTE_MAX = 25;
/**
 * A change that gains less than this many grade points (a near tie, as on the detail card) isn't worth it: a reroll
 * costs ≈4 rainbow blocks and wipes the fed ones, and switching the liked stat re-feeds up to 25 blocks.
 */
const SWITCH_MIN = 2;

export interface RankUp {
  x: OwnedMon;
  /** Gems needed, and how many of its tier you have in its types. */
  need: number;
  have: number;
  /** "3 rare fire/flying gems (have 5)". */
  cost: string;
  note: string;
  /** At the new rank, levelled back to 100. */
  ctx: StatContext;
}
export interface TasteUp {
  x: OwnedMon;
  after: number;
  step: 'roll' | 'reroll' | 'feed';
  /** Current liked stats (most fed first) and hated stat; no hate when not rolled yet. */
  likes: StatKey[];
  hate?: StatKey;
  /** Target taste, shown only when it differs from the current pick. */
  to: { like: StatKey; hate: StatKey };
  changed: boolean;
  blocks: number;
  have: number;
  rainbow: number;
  /** Liked stats that feeding the target drains. */
  drains: StatKey[];
  /** With the target taste fully fed. */
  ctx: StatContext;
}
export interface Evolution {
  x: OwnedMon;
  to: Species;
  how: string;
  ready: boolean;
  isNew: boolean;
}

export const monLabel = (m: SaveMon) => `Lv${m.level}${m.rank ? ` · R${roman(m.rank)}` : ''}`;

export function useUpgrades(data: Ref<GameData | null>, all: ComputedRef<OwnedMon[]>) {
  const { save } = useSave();
  const gems = computed(() => save.value?.under?.gems ?? {});
  const gemCount = (type: string, tier: number) => gems.value[`${type}:${tier}`] ?? 0;
  /** Gem tiers 0–3 match the rarities; gem tier 4 is the Supreme gem (rarity 5). */
  const gemRarity = (t: number) => data.value?.tiers[t === 4 ? SUPREME : t];
  const tierName = (t: number) => gemRarity(t)?.label ?? String(t);
  const itemName = (k: string) => data.value?.itemNames?.[k] ?? k.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const overall = computed<Matchup | null>(() => (data.value ? matchups(data.value)[0] : null));
  /** Overall grade, as on the Ranking page. */
  const gradeOf = (sp: Species, ctx: StatContext) => {
    const d = data.value!,
      mu = overall.value!;
    return scaleFor(d, mu)(scoreIn(d, sp, mu, ctx).score);
  };
  /** Big Candies from a level to Lv100. */
  const bigCandies = (from: number, rank: number) => (data.value ? candiesFor(data.value, xpBetween(data.value, from, 100, rank)) : 0);

  /** Best copy per species and shininess (highest rank, then level). */
  const bestCopies = computed(() => {
    const m = new Map<string, OwnedMon>();
    for (const x of all.value) {
      const k = `${x.sp.id}${x.mon.shiny ? 's' : ''}`;
      const o = m.get(k);
      if (!o || (x.mon.rank ?? 0) > (o.mon.rank ?? 0) || ((x.mon.rank ?? 0) === (o.mon.rank ?? 0) && x.mon.level > o.mon.level))
        m.set(k, x);
    }
    return [...m.values()];
  });

  /**
   * A Lv100 copy taken to rank `to`: each rank r costs r gems of its tier in either of its types, and starts again at
   * Lv5. Null below Lv100, or when it has that rank already.
   */
  function rankUpTo(x: OwnedMon, to: number): RankUp | null {
    const d = data.value,
      r = x.mon.rank ?? 0;
    if (!d || x.mon.level < 100 || to <= r || to > d.rules.rankMax) return null;
    const steps = Array.from({ length: to - r }, (_, i) => r + 1 + i);
    const need = steps.reduce((a, n) => a + n, 0),
      tier = gemTierOf(x.sp),
      have = x.sp.types.reduce((a, t) => a + gemCount(t, tier), 0);
    const candies = Math.round(steps.reduce((a, n) => a + bigCandies(5, n), 0));
    return {
      x,
      need,
      have,
      cost: `${need} ${tierName(tier).toLowerCase()} ${x.sp.types.join('/')} gem${need > 1 ? 's' : ''} (have ${have})`,
      note:
        steps.length > 1
          ? `Back to Lv5 ${steps.length} times: ≈${candies} Big Candies in all to end at Lv100`
          : `Back to Lv5: ≈${candies} Big Candies to Lv100 again`,
      ctx: { ...x.wire.ctx, rank: to, level: 100 },
    };
  }
  /** The next rank. */
  const rankUpOf = (x: OwnedMon) => rankUpTo(x, (x.mon.rank ?? 0) + 1);
  /** The highest rank your gems pay for, one step at a time. Null when they don't pay for the next one. */
  function rankUpMax(x: OwnedMon): RankUp | null {
    let best: RankUp | null = null;
    for (let to = (x.mon.rank ?? 0) + 1; ; to++) {
      const k = rankUpTo(x, to);
      if (!k || k.have < k.need) return best;
      best = k;
    }
  }

  const levelCost = (x: OwnedMon) => `≈${Math.max(1, Math.round(bigCandies(x.mon.level, x.mon.rank ?? 0)))} Big Candies`;

  /** `tastePlanUp` by the Overall grade. */
  function tasteUpOf(x: OwnedMon): TasteUp | null {
    const d = data.value,
      mu = overall.value;
    if (!d || !mu) return null;
    return tastePlanUp(x, bestTaste(d, x.sp, mu, x.wire.ctx, scaleFor(d, mu), x.mon.taste?.h));
  }

  /**
   * What a copy's taste is missing against the best one in `plan` (Overall or Meta): not rolled, the wrong hated or liked stat (only
   * when changing it gains at least SWITCH_MIN points), or the liked stat below level 25. Null when there's nothing to do.
   */
  function tastePlanUp(x: OwnedMon, plan: TastePlan): TasteUp | null {
    const bagItems = save.value?.items ?? {};
    const t = x.mon.taste?.h ? x.mon.taste : undefined;
    // Keep the current hate, then the current (most fed) liked stat, unless changing it gains SWITCH_MIN points.
    const close = (p?: TastePair) => !!p && plan.grade - p.grade < SWITCH_MIN;
    const keepHate = t && plan.pairs.find((p) => p.hate === t.h);
    const likes = (Object.entries(t?.up ?? {}) as [StatKey, number | undefined][])
      .filter(([, lv]) => lv)
      .sort(([, a], [, b]) => b! - a!)
      .map(([k]) => k);
    const keepBoth = t && plan.pairs.find((p) => p.hate === t.h && p.like === likes[0]);
    const target = close(keepBoth) ? keepBoth! : close(keepHate) ? keepHate! : plan;
    const step = !t ? 'roll' : t.h !== target.hate ? 'reroll' : 'feed';
    const blocks = Math.max(0, Math.ceil(TASTE_MAX - (t?.up?.[target.like] ?? 0) - 1e-6));
    if (step === 'feed' && !blocks) return null;
    return {
      x,
      after: target.grade,
      step,
      likes,
      hate: t?.h,
      to: { like: target.like, hate: target.hate },
      changed: step !== 'feed' || likes[0] !== target.like,
      blocks,
      have: bagItems[`taste-${FLAVORS[target.like].key}`] ?? 0,
      rainbow: bagItems['mystery-candy'] ?? 0,
      drains: step === 'feed' ? likes.filter((k) => k !== target.like) : [],
      // Same taste as `bestTaste` grades: liked +20%, hated −20%.
      ctx: { ...x.wire.ctx, taste: { [target.like]: 1.2, [target.hate]: 0.8 } },
    };
  }

  const byId = computed(() => new Map((data.value?.species ?? []).map((s) => [s.id, s])));
  const ownedIds = computed(() => new Set(all.value.map((x) => x.sp.id)));
  /** A copy's evolutions: ready at the level, or with the item in your bag. Ranked Pokémon can't evolve. */
  function evolutionsOf(x: OwnedMon): Evolution[] {
    if (x.mon.rank) return [];
    const bagItems = save.value?.items ?? {};
    const out: Evolution[] = [];
    for (const e of x.sp.evo ?? []) {
      const to = byId.value.get(e.to);
      if (!to) continue;
      const itemOk = !e.item || (bagItems[e.item] ?? 0) > 0;
      const how = [
        e.level ? `Lv${e.level}` : '',
        e.item ? itemName(e.item) + (itemOk ? '' : ' (none in bag)') : '',
        e.party ? `with ${byId.value.get(e.party)?.name} in the team` : '',
        e.weather?.length ? `in ${e.weather.join('/')}` : '',
        e.time ? `by ${e.time}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      out.push({ x, to, how, ready: (!e.level || x.mon.level >= e.level) && itemOk, isNew: !ownedIds.value.has(to.id) });
    }
    return out;
  }

  return {
    gems,
    gemCount,
    gemRarity,
    tierName,
    itemName,
    overall,
    gradeOf,
    bestCopies,
    rankUpOf,
    rankUpTo,
    rankUpMax,
    levelCost,
    tasteUpOf,
    tastePlanUp,
    evolutionsOf,
  };
}
