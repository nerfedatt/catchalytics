import { computed, type ComputedRef, type Ref } from 'vue';
import {
  bestTaste,
  candiesFor,
  familyIndex,
  fullPaths,
  gemTierOf,
  matchups,
  missingShinies,
  scoreIn,
  shinySource,
  statContextOf,
  SUPREME,
  TRADE_TIERS,
  xpBetween,
  type FullPath,
  type GameData,
  type Matchup,
  type SaveMon,
  type ShinySource,
  type Species,
  type StatContext,
  type StatKey,
  type TastePair,
  type TastePlan,
} from '@pokecatch/core';
import { FLAVORS, roman } from '../ui.ts';
import { scaleFor, useShinyBonus } from './rankings.ts';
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

/** A copy taken all the way: evolved or Mega-evolved, Lv100, rank V and the best taste. */
export interface FullUp {
  x: OwnedMon;
  /** What it ends up as. */
  to: Species;
  /** Its grade now and at the end, and what that adds to the best copy of `to` you have. */
  now: number;
  after: number;
  gain: number;
  /** What's left to do, in order. */
  steps: string[];
  /** Why it has to wait: a shiny to get first, a Mega Stone to find, or your only copy of a good base form. */
  wait?: string;
  /** Good to know, but nothing to wait for: the copy you keep next to this Mega, or what a shiny would reach. */
  hint?: string;
  candies: number;
  /** You have the gems, the stone and a copy to spare, and it's a shiny (or none can be had). */
  payable: boolean;
  /** Nothing left to gain. */
  done: boolean;
  ctx: StatContext;
  /** You don't have the shiny it starts from (`x` stands in for it): you own none of its family, only normal ones, or shinies with another job. */
  missing?: 'none' | 'normal' | 'shiny';
}
/** A base form is worth a copy of its own, next to its Mega, from this grade on (shiny, Lv100, no rank; 105: a B), as on What to hatch. */
const KEEP_MIN = 105;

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

  const bonus = useShinyBonus(data);
  /** Where to get a shiny that can become `sp`, in words. Null when there's no known way. */
  function shinyFrom(x: OwnedMon, sp: Species): string | null {
    const src = shinySource(data.value!, save.value!, x.sp, sp);
    return src && sourceText(src);
  }
  function sourceText(src: ShinySource): string {
    switch (src.kind) {
      case 'egg':
        return `hatch one from your shiny ${byId.value.get(src.parent.id)?.name ?? 'copy'}`;
      case 'trade':
        return `${TRADE_TIERS[src.tier]} shiny trade${src.quest ? ', once its quest is done' : ''}`;
      case 'elite':
        return 'its Elite ✦, after Elite V (1% per Ball)';
      case 'megaRaid':
        return 'the end of its Tuesday Mega raid, after Elite V (1% per Ball)';
      case 'arceus':
        return 'Arceus Elite, after tier V (1% per Ball, you pick the type)';
    }
  }
  /** What full upgrades start from: your copies' paths, and how to work out a row. */
  const fullCalc = computed(() => {
    const d = data.value,
      s = save.value,
      mu = overall.value,
      b = bonus.value;
    if (!d || !s || !mu || !b) return null;
    const bagItems = s.items ?? {};
    const top = d.rules.rankMax;
    const mine = all.value.filter((x) => x.where !== 'trade');
    const fullCtx = (x: OwnedMon, sp: Species) => statContextOf({ ...x.mon, id: sp.id, level: 100, rank: top }, b);
    const best = new Map<number, number>();
    for (const x of mine) best.set(x.sp.id, Math.max(best.get(x.sp.id) ?? 0, gradeOf(x.sp, x.wire.ctx)));
    const keeps = (sp: Species) => gradeOf(sp, statContextOf({ uid: '', id: sp.id, level: 100, shiny: true }, b)) >= KEEP_MIN;
    const paths = fullPaths(d, s, mine, (x, sp) => gradeOf(sp, { ...fullCtx(x, sp), taste: undefined }), keeps);
    /** `missing`: the shiny to get, when `x` stands in for one you don't have. */
    const row = (
      { x, sp, evolve, stone, alone, keep }: FullPath<OwnedMon>,
      missing?: { source: ShinySource; own: FullUp['missing'] },
    ): FullUp => {
      const raised = fullCtx(x, sp);
      const t = tastePlanUp({ ...x, sp, wire: { ...x.wire, ctx: raised } }, bestTaste(d, sp, mu, raised, scaleFor(d, mu), x.mon.taste?.h));
      const ctx = t?.ctx ?? raised;
      const rank = x.mon.rank ?? 0;
      // Ranked before it Mega Evolves, so with its base form's gems.
      const payer = stone ? (evolve.at(-1) ?? x.sp) : sp;
      const ranks = Array.from({ length: top - rank }, (_, i) => rank + 1 + i);
      const need = ranks.reduce((a, n) => a + n, 0);
      const tier = gemTierOf(payer);
      const have = payer.types.reduce((a, k) => a + gemCount(k, tier), 0);
      const candies = Math.round((x.mon.level < 100 ? bigCandies(x.mon.level, rank) : 0) + ranks.reduce((a, n) => a + bigCandies(5, n), 0));
      const items = evolve.flatMap((to, i) => {
        const item = (evolve[i - 1] ?? x.sp).evo?.find((e) => e.to === to.id)?.item;
        return item ? [`${itemName(item)}${(bagItems[item] ?? 0) > 0 ? '' : ', none in bag'}`] : [];
      });
      const steps = [
        ...(evolve.length ? [`Evolve to ${evolve.at(-1)!.name}${items.length ? ` (${items.join('; ')})` : ''}`] : []),
        ...(x.mon.level < 100 || need ? [`≈${Math.max(1, candies).toLocaleString('en-US')} Big Candies`] : []),
        ...(need ? [`${need} ${tierName(tier).toLowerCase()} ${payer.types.join('/')} gem${need > 1 ? 's' : ''} (have ${have})`] : []),
        ...(t
          ? [
              t.step === 'feed'
                ? `${t.blocks} ${FLAVORS[t.to.like].name} block${t.blocks > 1 ? 's' : ''}`
                : `Taste: likes ${FLAVORS[t.to.like].name}, hates ${FLAVORS[t.to.hate].name}`,
            ]
          : []),
        ...(stone ? [`Mega Evolve (${stone === 'ready' ? 'stone ready' : `no ${x.mon.shiny ? 'shiny ' : ''}stone yet`})`] : []),
      ];
      const after = gradeOf(sp, ctx),
        now = missing ? 0 : gradeOf(x.sp, x.wire.ctx);
      const gain = after - Math.max(now, best.get(sp.id) ?? 0);
      // A normal copy waits for a shiny, unless its ranks are already paid for.
      const from = x.mon.shiny ? null : shinyFrom(x, sp);
      const asShiny = from
        ? gradeOf(sp, { ...statContextOf({ ...x.mon, id: sp.id, level: 100, rank: top, shiny: true }, b), taste: ctx.taste })
        : 0;
      const shinyFirst = !!from && rank < top;
      const other = keep && `${keep.mon.shiny ? 'shiny ' : ''}${keep.sp.name}`;
      const hint = [
        from && !shinyFirst ? `A shiny would reach ${Math.round(asShiny)}: ${from}` : '',
        !keep || shinyFirst
          ? ''
          : (keep.mon.rank ?? 0) >= top
            ? `Your rank ${roman(top)} ${other} stays as it is`
            : `Your other ${other} (${monLabel(keep.mon)}) ${keep.sp.id === payer.id ? 'stays as it is' : `becomes the ${payer.name} you keep`}: get both to rank ${roman(top)} before this one Mega Evolves`,
      ]
        .filter(Boolean)
        .join('. ');
      const wait = (
        missing
          ? [
              `Get ${missing.own === 'shiny' ? 'another' : 'a'} shiny first: ${sourceText(missing.source)}`,
              stone === 'find' ? 'Find the shiny Mega Stone' : '',
            ]
          : shinyFirst
            ? [`Get a shiny first, it would reach ${Math.round(asShiny)}: ${from}`]
            : [
                alone ? `Your only ${x.mon.shiny ? 'shiny ' : ''}${payer.name}: get a second one before it Mega Evolves` : '',
                stone === 'find' ? `Find the ${x.mon.shiny ? 'shiny ' : ''}Mega Stone first` : '',
              ]
      )
        .filter(Boolean)
        .join('. ');
      return {
        x,
        to: sp,
        now,
        after,
        gain,
        steps,
        ...(wait ? { wait } : {}),
        ...(hint ? { hint } : {}),
        candies,
        payable: have >= need && !wait,
        done: gain < SWITCH_MIN || !steps.length,
        ctx,
        ...(missing ? { missing: missing.own } : {}),
      };
    };
    return { d, s, b, mine, paths, keeps, row };
  });
  /** Every copy worth a full upgrade, strongest at the end first, `done` ones included (`fullPaths`). Takes ~0.4 s. */
  const fullUps = computed<FullUp[]>(() => {
    const c = fullCalc.value;
    return c ? c.paths.map((p) => c.row(p)).sort((a, b) => b.after - a.after) : [];
  });
  /** The same for shinies you don't have yet (`missingShinies`): each starts from a stand-in for the one to get. */
  const missingUps = computed<FullUp[]>(() => {
    const c = fullCalc.value;
    if (!c) return [];
    const { d, s, b, mine } = c;
    const shinyCtx = (id: number, level: number) => statContextOf({ uid: '', id, level, shiny: true }, b);
    const fam = familyIndex(d);
    const roots = (shiny: boolean) => new Set(mine.filter((x) => !!x.mon.shiny === shiny).map((x) => fam(x.sp.id)[0]));
    const shinies = roots(true),
      normals = roots(false);
    return missingShinies(d, s, mine, c.paths, (sp) => gradeOf(sp, shinyCtx(sp.id, 100)), c.keeps)
      .map((m) => {
        const mon: SaveMon = { uid: `new-${m.sp.id}`, id: m.start.id, level: m.level, shiny: true };
        const ctx = shinyCtx(mon.id, mon.level);
        const x: OwnedMon = { mon, sp: m.start, where: 'pc', wire: { id: mon.id, ctx, key: mon.uid, shiny: true } };
        const root = fam(m.sp.id)[0];
        // A legend, a Primal or another form is caught as it is: a shiny of its family doesn't count as one of it.
        const own =
          m.start === m.sp
            ? mine.some((o) => o.sp.id === m.sp.id)
              ? 'normal'
              : 'none'
            : shinies.has(root)
              ? 'shiny'
              : normals.has(root)
                ? 'normal'
                : 'none';
        return c.row({ x, sp: m.sp, evolve: m.evolve, ...(m.stone ? { stone: m.stone } : {}) }, { source: m.source, own });
      })
      .sort((a, b) => b.after - a.after);
  });

  /** Copies with nothing left to gain as they are: top rank, Lv100 and the best taste, fully fed. */
  const maxed = computed(
    () =>
      new Set(
        all.value
          .filter((x) => (x.mon.rank ?? 0) >= (data.value?.rules.rankMax ?? Infinity) && x.mon.level >= 100 && !tasteUpOf(x))
          .map((x) => x.mon.uid),
      ),
  );

  return {
    fullUps,
    missingUps,
    maxed,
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
