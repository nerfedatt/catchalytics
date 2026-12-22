<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  allSpecies,
  bestTaste,
  gemTierOf,
  SUPREME,
  candiesFor,
  letter,
  matchups,
  scoreIn,
  xpBetween,
  type Matchup,
  type SaveMon,
  type Species,
  type StatKey,
  type TastePair,
  type StatContext,
} from '@pokecatch/core';
import FlavorText from '../components/FlavorText.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import TypeChip from '../components/TypeChip.vue';
import { itemUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { qEnum, qList, useQueryState } from '../composables/queryState.ts';
import { scaleFor, useShinyBonus } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates, type OwnedMon } from '../composables/sim.ts';
import { FLAVORS, gradeColor, roman } from '../ui.ts';

const { data } = useGameData();
const { save } = useSave();
const { all } = useCandidates(data, 1);

// ---------------------------------------------------------------- Bags
const bag = ref<'' | 'gems' | 'items' | 'mega'>('');
const gemGroup = ref<'type' | 'rarity'>('type');
// Sections start folded; the open ones live in the URL.
type Sec = 'rank' | 'level' | 'taste' | 'evolve';
const openSecs = ref<Sec[]>([]);
const isOpen = (s: Sec) => openSecs.value.includes(s);
const toggle = (s: Sec) => (openSecs.value = isOpen(s) ? openSecs.value.filter((x) => x !== s) : [...openSecs.value, s]);
useQueryState({
  bag: qEnum(bag, '', ['', 'gems', 'items', 'mega'] as const),
  gems: qEnum(gemGroup, 'type', ['type', 'rarity'] as const),
  open: qList(openSecs),
});

const gems = computed(() => save.value?.under?.gems ?? {});
const gemCount = (type: string, tier: number) => gems.value[`${type}:${tier}`] ?? 0;
const typeKeys = computed(() => Object.keys(data.value?.types ?? {}));
/** Gem tiers: common … legendary, then Supreme (4). */
const TIERS = [0, 1, 2, 3, 4];
/** Gem tiers 0–3 match the rarities; gem tier 4 is the Supreme gem (rarity 5). */
const gemRarity = (t: number) => data.value?.tiers[t === 4 ? SUPREME : t];
const tierName = (t: number) => gemRarity(t)?.label ?? String(t);
const tierColor = (t: number) => gemRarity(t)?.color ?? '#888';
const gemTotal = computed(() => Object.values(gems.value).reduce((a, b) => a + b, 0));
const tierTotal = (t: number) => typeKeys.value.reduce((a, k) => a + gemCount(k, t), 0);
const typeTotal = (k: string) => TIERS.reduce((a, t) => a + gemCount(k, t), 0);

const ITEM_GROUPS: { label: string; test: (k: string) => boolean }[] = [
  { label: 'Candies', test: (k) => /candy/.test(k) },
  {
    label: 'Evolution items',
    test: (k) =>
      /stone|cable|coat|protector|scale|electirizer|magmarizer|up-grade|razor|shed-shell|reaper|deep-sea|sachet|whipped|kings-rock|soothe|oval/.test(
        k,
      ),
  },
  { label: 'Berries', test: (k) => /berry/.test(k) },
  { label: 'Other', test: () => true },
];
const items = computed(() => {
  const it = Object.entries(save.value?.items ?? {}).filter(([k, n]) => n > 0 && /^[a-z0-9-]+$/.test(k));
  const used = new Set<string>();
  return ITEM_GROUPS.map((g) => {
    const list = it.filter(([k]) => !used.has(k) && g.test(k));
    list.forEach(([k]) => used.add(k));
    return { label: g.label, list: list.sort(([a], [b]) => a.localeCompare(b)) };
  }).filter((g) => g.list.length);
});
const hideImg = (e: Event) => ((e.target as HTMLImageElement).style.visibility = 'hidden');
const itemName = (k: string) => data.value?.itemNames?.[k] ?? k.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Mega Stones: normal (`g`) and shiny (`s`) stones, each ready or in use, with the species they're for (the game's MEGA_GEMS). */
const megaStones = computed(() => {
  const m = save.value?.mega;
  const out: { key: string; shiny: boolean; ready: number; used: number; sp: Species | null; owned: boolean }[] = [];
  for (const shiny of [false, true])
    for (const [key, v] of Object.entries((shiny ? m?.s : m?.g) ?? {})) {
      const [ready = 0, used = 0] = Array.isArray(v) ? v : [];
      if (!ready && !used) continue;
      const id = data.value?.megaStones?.[key];
      const sp = (id && data.value?.species.find((s) => s.id === id)) || null;
      const owned = sp ? all.value.some((x) => x.sp.id === sp.id && !!x.mon.shiny === shiny) : false;
      out.push({ key, shiny, ready, used, sp, owned });
    }
  return out;
});
const megaTotal = computed(() => megaStones.value.reduce((a, m) => a + m.ready + m.used, 0));

// ---------------------------------------------------------------- Suggestions
const overall = computed<Matchup | null>(() => (data.value ? matchups(data.value)[0] : null));
const gradeOf = (sp: Species, ctx: StatContext) => {
  const d = data.value!,
    mu = overall.value!;
  return scaleFor(d, mu)(scoreIn(d, sp, mu, ctx).score);
};
/** Gem tier a species uses: its rarity tier (mythicals count as legendary, Supreme Megas use Supreme gems). */
const gemTier = (sp: Species) => gemTierOf(sp);
const bigCandies = (from: number, rank: number) => (data.value ? candiesFor(data.value, xpBetween(data.value, from, 100, rank)) : 0);

/** Best copy per species and shininess (highest rank, then level). */
const bestCopies = computed(() => {
  const m = new Map<string, OwnedMon>();
  for (const x of all.value) {
    const k = `${x.sp.id}${x.mon.shiny ? 's' : ''}`;
    const o = m.get(k);
    if (!o || (x.mon.rank ?? 0) > (o.mon.rank ?? 0) || ((x.mon.rank ?? 0) === (o.mon.rank ?? 0) && x.mon.level > o.mon.level)) m.set(k, x);
  }
  return [...m.values()];
});

interface Row {
  x: OwnedMon;
  now: number;
  after: number;
  cost: string;
  note?: string;
}

/** Rank-ups you can pay now: Lv100, below the max rank, with rank+1 gems of its tier in either of its types. */
const rankUps = computed<Row[]>(() => {
  const d = data.value;
  if (!d || !overall.value) return [];
  const max = d.rules.rankMax;
  return bestCopies.value
    .filter((x) => x.mon.level >= 100 && (x.mon.rank ?? 0) < max)
    .map((x) => {
      const r = x.mon.rank ?? 0,
        need = r + 1,
        tier = gemTier(x.sp);
      const have = x.sp.types.reduce((a, t) => a + gemCount(t, tier), 0);
      return { x, r, need, tier, have };
    })
    .filter((y) => y.have >= y.need)
    .map(({ x, r, need, tier, have }) => {
      const now = gradeOf(x.sp, x.wire.ctx);
      const after = gradeOf(x.sp, { ...x.wire.ctx, rank: r + 1, level: 100 });
      return {
        x,
        now,
        after,
        cost: `${need} ${tierName(tier).toLowerCase()} ${x.sp.types.join('/')} gem${need > 1 ? 's' : ''} (have ${have})`,
        note: `Back to Lv5: ≈${Math.round(bigCandies(5, r + 1))} Big Candies to Lv100 again`,
      };
    })
    .sort((a, b) => b.after - a.after)
    .slice(0, 20);
});

/** Level-ups: your strongest copies under Lv100, by the grade they'd reach at Lv100. */
const levelUps = computed<Row[]>(() => {
  if (!data.value || !overall.value) return [];
  return bestCopies.value
    .filter((x) => x.mon.level < 100 && x.mon.level >= 20)
    .map((x) => ({ x, after: gradeOf(x.sp, { ...x.wire.ctx, level: 100 }) }))
    .sort((a, b) => b.after - a.after)
    .slice(0, 20)
    .map(({ x, after }) => ({
      x,
      now: gradeOf(x.sp, x.wire.ctx),
      after,
      cost: `≈${Math.max(1, Math.round(bigCandies(x.mon.level, x.mon.rank ?? 0)))} Big Candies`,
    }));
});

// ---------------------------------------------------------------- Tastes
const TASTE_MAX = 25;
/**
 * A change that gains less than this many grade points (a near tie, as on the detail card) isn't worth it: a reroll
 * costs ≈4 rainbow blocks and wipes the fed ones, and switching the liked stat re-feeds up to 25 blocks.
 */
const SWITCH_MIN = 2;
interface TasteRow {
  x: OwnedMon;
  now: number;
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
}

/**
 * Taste boosts: your strongest copies (by grade without taste) whose taste isn't the best one yet, by `bestTaste`:
 * not rolled, the wrong hated or liked stat (only when changing it gains at least SWITCH_MIN points), or the liked
 * stat below level 25.
 */
const tasteUps = computed<TasteRow[]>(() => {
  const d = data.value,
    mu = overall.value;
  if (!d || !mu) return [];
  const scale = scaleFor(d, mu);
  const bagItems = save.value?.items ?? {};
  const out: TasteRow[] = [];
  const strongest = bestCopies.value
    .map((x) => ({ x, g0: gradeOf(x.sp, { ...x.wire.ctx, taste: undefined }) }))
    .sort((a, b) => b.g0 - a.g0)
    .slice(0, 60);
  for (const { x } of strongest) {
    const t = x.mon.taste?.h ? x.mon.taste : undefined;
    const plan = bestTaste(d, x.sp, mu, x.wire.ctx, scale, t?.h);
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
    if (step === 'feed' && !blocks) continue;
    out.push({
      x,
      now: gradeOf(x.sp, x.wire.ctx),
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
    });
  }
  return out.sort((a, b) => b.after - a.after).slice(0, 30);
});

/** Evolutions you can do now: unranked copies at the level, or with the item in your bag. Ranked Pokémon can't evolve. */
const evolutions = computed(() => {
  const d = data.value;
  if (!d || !overall.value) return [];
  const byId = new Map(d.species.map((s) => [s.id, s]));
  const ownedIds = new Set(all.value.map((x) => x.sp.id));
  const bagItems = save.value?.items ?? {};
  const out: { x: OwnedMon; to: Species; how: string; ready: boolean; isNew: boolean; now: number; after: number }[] = [];
  for (const x of bestCopies.value) {
    if (x.mon.rank) continue;
    for (const e of x.sp.evo ?? []) {
      const to = byId.get(e.to);
      if (!to) continue;
      const lvOk = !e.level || x.mon.level >= e.level;
      const itemOk = !e.item || (bagItems[e.item] ?? 0) > 0;
      const ready = lvOk && itemOk;
      const isNew = !ownedIds.has(to.id);
      if (!ready && !isNew) continue;
      const how = [
        e.level ? `Lv${e.level}` : '',
        e.item ? itemName(e.item) + (itemOk ? '' : ' (none in bag)') : '',
        e.party ? `with ${byId.get(e.party)?.name} in the team` : '',
        e.weather?.length ? `in ${e.weather.join('/')}` : '',
        e.time ? `by ${e.time}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      out.push({ x, to, how, ready, isNew, now: gradeOf(x.sp, x.wire.ctx), after: gradeOf(to, x.wire.ctx) });
    }
  }
  return out.sort((a, b) => Number(b.ready) - Number(a.ready) || Number(b.isNew) - Number(a.isNew) || b.after - a.after).slice(0, 30);
});

const g = (v: number) => ({ text: `${letter(v)} ${Math.round(v)}`, color: gradeColor(letter(v)) });
const monLabel = (m: SaveMon) => `Lv${m.level}${m.rank ? ` · R${roman(m.rank)}` : ''}`;

// ---------------------------------------------------------------- Detail card
const bonus = useShinyBonus(data);
const opened = ref<{ id: number; shiny: boolean } | null>(null);
const openSpecies = (id: number, shiny: boolean) => (opened.value = { id, shiny });
const openMon = (x: OwnedMon) => openSpecies(x.mon.id, !!x.mon.shiny);
const openedSpecies = computed(() =>
  data.value && opened.value ? allSpecies(data.value).find((s) => s.id === opened.value!.id) : undefined,
);
/** Your best copy of the opened species, in the card's normal/shiny mode. */
const openedMon = computed(() => {
  const o = opened.value;
  return (o && bestCopies.value.find((x) => x.mon.id === o.id && !!x.mon.shiny === o.shiny)?.mon) || null;
});
</script>

<template>
  <section class="panel">
    <div class="panel-head green">💪 Power-Ups <span class="aside">Ranks, levels, tastes, evolutions and Mega Stones</span></div>
    <div class="panel-body">
      <p v-if="!save" class="muted">Load your save on the Dashboard to see what you can upgrade.</p>
      <div v-else class="bags">
        <button class="btn" :class="{ on: bag === 'gems' }" @click="bag = bag === 'gems' ? '' : 'gems'">💎 Gem bag · {{ gemTotal }}</button>
        <button class="btn" :class="{ on: bag === 'items' }" @click="bag = bag === 'items' ? '' : 'items'">🎒 Items</button>
        <button class="btn" :class="{ on: bag === 'mega' }" @click="bag = bag === 'mega' ? '' : 'mega'">
          💠 Mega Stones · {{ megaTotal }}
        </button>
      </div>
      <p class="muted note">
        Grades are the Ranking page's Overall grades. Event teams (Underground, Pokéblock, Candy Factory) have their own level-up picks on
        their Team tabs. A rank-up resets the level to 5 and makes each level cost ×1.5 XP; a ranked Pokémon can't evolve.
      </p>
    </div>
  </section>

  <div v-if="bag && save" class="backdrop" @click.self="bag = ''">
    <section class="modal panel" role="dialog">
      <div class="panel-head orange">
        {{ bag === 'gems' ? `💎 Gem bag · ${gemTotal} gems` : bag === 'items' ? '🎒 Items' : '💠 Mega Stones' }}
        <button class="btn close" aria-label="Close" @click="bag = ''">✕</button>
      </div>
      <div class="panel-body mbody">
        <template v-if="bag === 'gems'">
          <div class="seg">
            <button class="btn" :class="{ on: gemGroup === 'type' }" @click="gemGroup = 'type'">By type</button>
            <button class="btn" :class="{ on: gemGroup === 'rarity' }" @click="gemGroup = 'rarity'">By rarity</button>
          </div>
          <table v-if="gemGroup === 'type'" class="gtable">
            <thead>
              <tr>
                <th />
                <th v-for="t in TIERS" :key="t" :style="{ color: tierColor(t) }">{{ tierName(t) }}</th>
                <th>All</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="k in typeKeys" :key="k" :class="{ none: !typeTotal(k) }">
                <td><TypeChip :type="k" /></td>
                <td v-for="t in TIERS" :key="t">
                  <span class="gem" :class="{ zero: !gemCount(k, t) }" :style="{ '--c': tierColor(t) }"
                    ><img :src="itemUrl(`gem-${k}`)" alt="" />{{ gemCount(k, t) }}</span
                  >
                </td>
                <td class="muted">{{ typeTotal(k) }}</td>
              </tr>
            </tbody>
          </table>
          <div v-else class="byrar">
            <div v-for="t in TIERS" :key="t" class="rrow">
              <h4 :style="{ color: tierColor(t) }">{{ tierName(t) }} · {{ tierTotal(t) }}</h4>
              <div class="gems">
                <span
                  v-for="k in typeKeys"
                  :key="k"
                  class="gem big"
                  :class="{ zero: !gemCount(k, t) }"
                  :style="{ '--c': tierColor(t) }"
                  :title="`${data?.types[k]?.name} · ${tierName(t)}`"
                  ><img :src="itemUrl(`gem-${k}`)" alt="" /><small>×{{ gemCount(k, t) }}</small></span
                >
              </div>
            </div>
          </div>
        </template>
        <template v-else-if="bag === 'items'">
          <div v-for="grp in items" :key="grp.label" class="igrp">
            <h4>{{ grp.label }}</h4>
            <div class="igrid">
              <div v-for="[k, n] in grp.list" :key="k" class="item" :title="itemName(k)">
                <img :src="itemUrl(k)" alt="" @error="hideImg" />
                <span>{{ itemName(k) }}</span>
                <b>×{{ n.toLocaleString('en-US') }}</b>
              </div>
            </div>
          </div>
        </template>
        <template v-else>
          <p v-if="!megaStones.length" class="muted">No Mega Stone yet.</p>
          <div class="igrid">
            <div
              v-for="m in megaStones"
              :key="(m.shiny ? 's:' : 'g:') + m.key"
              class="item mega"
              :title="`${itemName(m.key)}: ${m.ready} ready, ${m.used} in use${m.shiny ? ' (shiny)' : ''}`"
            >
              <img :src="itemUrl(m.key)" alt="" @error="hideImg" />
              <span
                ><template v-if="m.shiny">✦</template>{{ itemName(m.key)
                }}<small class="muted">{{ m.sp ? ` · ${m.sp.name}${m.owned ? '' : ' (not owned)'}` : '' }}</small></span
              >
              <b>{{ m.ready ? `×${m.ready} ready` : '' }}{{ m.ready && m.used ? ' · ' : '' }}{{ m.used ? `${m.used} in use` : '' }}</b>
            </div>
          </div>
        </template>
      </div>
    </section>
  </div>

  <template v-if="save && data">
    <section class="panel">
      <button
        type="button"
        class="panel-head blue fold"
        :class="{ open: isOpen('rank') }"
        :aria-expanded="isOpen('rank')"
        @click="toggle('rank')"
      >
        <i class="caret" />⭐ Rank up now <span class="count">{{ rankUps.length }}</span>
        <span class="aside">Lv100 copies you have the gems for</span>
      </button>
      <div v-if="isOpen('rank')" class="panel-body">
        <p v-if="!rankUps.length" class="muted">No rank-up you can pay right now.</p>
        <div v-for="r in rankUps" :key="r.x.mon.uid" class="urow">
          <img :src="spriteUrl(r.x.mon.id, !!r.x.mon.shiny)" alt="" />
          <span class="who"
            ><button type="button" class="name" title="Show its detail card" @click="openMon(r.x)">
              <span v-if="r.x.mon.shiny" class="gold">✦</span>{{ r.x.sp.name }}</button
            ><small class="muted">{{ monLabel(r.x.mon) }} → R{{ roman((r.x.mon.rank ?? 0) + 1) }}</small></span
          >
          <span class="gr"
            ><span :style="{ color: g(r.now).color }">{{ g(r.now).text }}</span> →
            <span :style="{ color: g(r.after).color }">{{ g(r.after).text }}</span></span
          >
          <span class="cost"
            >{{ r.cost }}<small class="muted">{{ r.note }}</small></span
          >
        </div>
      </div>
    </section>

    <section class="panel">
      <button
        type="button"
        class="panel-head orange fold"
        :class="{ open: isOpen('level') }"
        :aria-expanded="isOpen('level')"
        @click="toggle('level')"
      >
        <i class="caret" />🍬 Level up <span class="count">{{ levelUps.length }}</span>
        <span class="aside">your strongest copies under Lv100</span>
      </button>
      <div v-if="isOpen('level')" class="panel-body">
        <div v-for="r in levelUps" :key="r.x.mon.uid" class="urow">
          <img :src="spriteUrl(r.x.mon.id, !!r.x.mon.shiny)" alt="" />
          <span class="who"
            ><button type="button" class="name" title="Show its detail card" @click="openMon(r.x)">
              <span v-if="r.x.mon.shiny" class="gold">✦</span>{{ r.x.sp.name }}</button
            ><small class="muted">{{ monLabel(r.x.mon) }}</small></span
          >
          <span class="gr"
            ><span :style="{ color: g(r.now).color }">{{ g(r.now).text }}</span> →
            <span :style="{ color: g(r.after).color }">{{ g(r.after).text }}</span></span
          >
          <span class="cost">{{ r.cost }}</span>
        </div>
      </div>
    </section>

    <section class="panel">
      <button
        type="button"
        class="panel-head green fold"
        :class="{ open: isOpen('taste') }"
        :aria-expanded="isOpen('taste')"
        @click="toggle('taste')"
      >
        <i class="caret" />🍡 Taste boost <span class="count">{{ tasteUps.length }}</span>
        <span class="aside">your strongest copies without their best taste yet</span>
      </button>
      <div v-if="isOpen('taste')" class="panel-body">
        <p v-if="!tasteUps.length" class="muted">Your strongest copies all have their best taste, fully fed.</p>
        <div v-for="r in tasteUps" :key="r.x.mon.uid" class="urow">
          <img :src="spriteUrl(r.x.mon.id, !!r.x.mon.shiny)" alt="" />
          <span class="who"
            ><button type="button" class="name" title="Show its detail card" @click="openMon(r.x)">
              <span v-if="r.x.mon.shiny" class="gold">✦</span>{{ r.x.sp.name }}</button
            ><small class="muted"
              >{{ monLabel(r.x.mon) }} ·
              <template v-if="r.hate"
                ><template v-if="r.likes.length"
                  ><span class="like">Likes</span>
                  <template v-for="(k, i) in r.likes" :key="k">{{ i ? ', ' : '' }}<FlavorText :stat="k" /></template> · </template
                ><span class="hate">Hates</span> <FlavorText :stat="r.hate"
              /></template>
              <template v-else>no taste</template>
              <template v-if="r.changed">
                → <span class="like">Likes</span> <FlavorText :stat="r.to.like" /> · <span class="hate">Hates</span>
                <FlavorText :stat="r.to.hate" /></template></small
          ></span>
          <span class="gr"
            ><span :style="{ color: g(r.now).color }">{{ g(r.now).text }}</span> →
            <span :style="{ color: g(r.after).color }">{{ g(r.after).text }}</span></span
          >
          <span class="cost">
            <span v-if="r.step === 'feed'"
              ><span class="step feed">Feed</span> {{ r.blocks }} <FlavorText :stat="r.to.like" /> block{{ r.blocks > 1 ? 's' : '' }}
              <span class="muted">(have {{ r.have }})</span></span
            >
            <span v-else
              ><span class="step" :class="r.step">{{ r.step === 'roll' ? 'Roll' : 'Reroll' }}</span> until it hates
              <FlavorText :stat="r.to.hate" />, then ≈16–25 <FlavorText :stat="r.to.like" /> blocks</span
            >
            <small v-if="r.step !== 'feed'" class="muted"
              >{{ r.step === 'roll' ? '1 in 5 on the first draw, then' : 'Wipes the fed blocks;' }} 1 in 4 per reroll · have
              {{ r.rainbow }} rainbow, {{ r.have }} <FlavorText :stat="r.to.like"
            /></small>
            <small v-else-if="r.drains.length" class="muted"
              ><FlavorText :stat="r.to.like" /> blocks drain
              <template v-for="(k, i) in r.drains" :key="k">{{ i ? ' and ' : '' }}<FlavorText :stat="k" /></template
            ></small>
          </span>
        </div>
      </div>
    </section>

    <section class="panel">
      <button
        type="button"
        class="panel-head red fold"
        :class="{ open: isOpen('evolve') }"
        :aria-expanded="isOpen('evolve')"
        @click="toggle('evolve')"
      >
        <i class="caret" />🧬 Evolve <span class="count">{{ evolutions.filter((e) => e.ready).length }}</span>
        <span class="aside">ready now, or a species you don't own yet</span>
      </button>
      <div v-if="isOpen('evolve')" class="panel-body">
        <p v-if="!evolutions.length" class="muted">Nothing to evolve.</p>
        <div v-for="e in evolutions" :key="e.x.mon.uid + e.to.id" class="urow" :class="{ wait: !e.ready }">
          <img :src="spriteUrl(e.x.mon.id, !!e.x.mon.shiny)" alt="" />
          <span class="who"
            ><span class="name-row"
              ><button type="button" class="name" title="Show its detail card" @click="openMon(e.x)">
                <span v-if="e.x.mon.shiny" class="gold">✦</span>{{ e.x.sp.name }}
              </button>
              →
              <button type="button" class="name" title="Show its detail card" @click="openSpecies(e.to.id, !!e.x.mon.shiny)">
                {{ e.to.name }}
              </button></span
            ><small class="muted">{{ monLabel(e.x.mon) }} · {{ e.how }}</small></span
          >
          <span class="gr"
            ><span :style="{ color: g(e.now).color }">{{ g(e.now).text }}</span> →
            <span :style="{ color: g(e.after).color }">{{ g(e.after).text }}</span></span
          >
          <span class="cost"><span v-if="e.isNew" class="new">New species</span><span v-if="!e.ready" class="muted">not ready</span></span>
        </div>
      </div>
    </section>
  </template>

  <PokemonDetail
    v-if="openedSpecies && data"
    :species="openedSpecies"
    :shiny="opened!.shiny"
    :mine="openedMon"
    :bonus="bonus"
    matchup-key="overall"
    @open="openSpecies"
    @close="opened = null"
  />
</template>

<style scoped>
.bags {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.note {
  margin: 10px 0 0;
  font-size: var(--fs-caption);
  line-height: 1.3;
}
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(8, 10, 18, 0.72);
}
.modal {
  display: flex;
  flex-direction: column;
  width: min(980px, 100%);
  max-height: calc(100vh - 48px);
  overflow: hidden;
}
.close {
  margin-left: auto;
  width: 36px;
  padding: 0;
}
.mbody {
  overflow-y: auto;
}
.gtable {
  margin-top: 10px;
  border-collapse: collapse;
  width: 100%;
}
.gtable th {
  text-align: left;
  font-size: var(--fs-caption);
  padding: 4px 6px;
}
.gtable td {
  padding: 3px 6px;
  border-top: 1px solid var(--line);
}
.gtable tr.none {
  opacity: 0.45;
}
.gem {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.gem img {
  width: 26px;
  height: 26px;
  padding: 2px;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--c) 45%, transparent) 0, transparent 70%);
  image-rendering: pixelated;
}
.gem.zero {
  color: var(--muted);
}
.gem.zero img {
  filter: grayscale(1) brightness(0.55);
}
.byrar h4 {
  margin: 14px 0 6px;
  font-weight: 400;
}
.gems {
  display: grid;
  grid-template-columns: repeat(9, max-content);
  gap: 6px;
}
.gem.big {
  position: relative;
  width: 52px;
  height: 52px;
  justify-content: center;
  border-radius: var(--r-md);
  background: var(--panel-2);
  border: 2px solid color-mix(in srgb, var(--c) 50%, var(--line));
}
.gem.big img {
  width: 36px;
  height: 36px;
}
.gem.big small {
  position: absolute;
  right: 3px;
  bottom: 1px;
  font-size: var(--fs-micro);
}
.igrp h4 {
  margin: 12px 0 6px;
  font-weight: 400;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
  font-size: var(--fs-caption);
}
.igrid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
  gap: 6px;
}
.fold {
  width: 100%;
  border: 0;
  /* A button keeps line-height: normal, which sits the pixel font low; match the other headers. */
  line-height: inherit;
  cursor: pointer;
  text-align: left;
}
.fold .caret {
  display: inline-block;
  width: 0;
  height: 0;
  margin-right: 10px;
  border-left: 7px solid currentColor;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  transition: transform 0.12s;
}
.fold.open .caret {
  transform: rotate(90deg);
}
.fold .count {
  margin-left: 8px;
  padding: 0 8px;
  border-radius: 99px;
  background: rgba(0, 0, 0, 0.25);
  font-size: var(--fs-sm);
}
.item.mega {
  grid-column: span 2;
}
.item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: var(--r-sm);
  background: var(--panel-2);
  border: 2px solid var(--line);
}
.item img {
  width: 30px;
  height: 30px;
  object-fit: contain;
  image-rendering: pixelated;
}
.item span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item b {
  font-weight: 400;
}
.urow {
  display: grid;
  grid-template-columns: 40px minmax(160px, 1.2fr) 150px 1.6fr;
  gap: 10px;
  align-items: center;
  padding: 4px 0;
  border-bottom: 1px solid var(--line);
}
.urow.wait {
  opacity: 0.6;
}
.urow img {
  width: 40px;
  height: 40px;
  object-fit: contain;
}
.who,
.cost {
  display: flex;
  flex-direction: column;
}
.who b {
  font-weight: 400;
}
.name {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.name:hover {
  text-decoration: underline;
}
.name .gold {
  margin-right: 4px;
}
.new {
  color: var(--green);
}
.step {
  margin-right: 4px;
  padding: 0 6px;
  border-radius: var(--r-sm);
  background: var(--panel-2);
  font-size: var(--fs-caption);
}
.step.roll,
.step.reroll {
  color: var(--orange);
}
.step.feed {
  color: var(--green);
}
/* Same colours as the detail card's taste lines. */
.like {
  color: var(--green);
}
.hate {
  color: #ff7a7a;
}
</style>
