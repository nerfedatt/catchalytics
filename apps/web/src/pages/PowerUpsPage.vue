<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { allSpecies, letter, type Species } from '@pokecatch/core';
import CheckBox from '../components/CheckBox.vue';
import FlavorText from '../components/FlavorText.vue';
import PixelSelect from '../components/PixelSelect.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import TypeChip from '../components/TypeChip.vue';
import { itemUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { qBool, qEnum, qList, useQueryState } from '../composables/queryState.ts';
import { META_KEY, metaTaste, tasteBy, useShinyBonus, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates, type OwnedMon } from '../composables/sim.ts';
import { monLabel, useUpgrades, type Evolution, type FullUp, type TasteUp } from '../composables/upgrades.ts';
import { gradeColor, roman, type PixelOption } from '../ui.ts';

const { data } = useGameData();
const { save } = useSave();
const { all } = useCandidates(data, 1);
const {
  gems,
  gemCount,
  gemRarity,
  tierName,
  itemName,
  overall,
  gradeOf,
  bestCopies,
  rankUpOf,
  levelCost,
  tasteUpOf,
  tastePlanUp,
  evolutionsOf,
  fullUps,
  missingUps,
} = useUpgrades(data, all);

// ---------------------------------------------------------------- Bags
const bag = ref<'' | 'gems' | 'items' | 'mega'>('');
const gemGroup = ref<'type' | 'rarity'>('type');
// Sections start folded; the open ones live in the URL.
type Sec = 'full' | 'rank' | 'level' | 'taste' | 'evolve';
const openSecs = ref<Sec[]>([]);
const isOpen = (s: Sec) => openSecs.value.includes(s);
const toggle = (s: Sec) => (openSecs.value = isOpen(s) ? openSecs.value.filter((x) => x !== s) : [...openSecs.value, s]);
type FullSort = 'after' | 'gain' | 'candies';
const FULL_SORTS: PixelOption<FullSort>[] = [
  { value: 'after', label: 'Final grade' },
  { value: 'gain', label: 'Grade gained' },
  { value: 'candies', label: 'Fewest candies' },
];
const fullSort = ref<FullSort>('after');
const fullReady = ref(false);
const fullMissing = ref(false);
useQueryState({
  fsort: qEnum(fullSort, 'after', ['after', 'gain', 'candies'] as const),
  fready: qBool(fullReady),
  fnew: qBool(fullMissing),
  bag: qEnum(bag, '', ['', 'gems', 'items', 'mega'] as const),
  gems: qEnum(gemGroup, 'type', ['type', 'rarity'] as const),
  open: qList(openSecs),
});

const typeKeys = computed(() => Object.keys(data.value?.types ?? {}));
/** Gem tiers: common … legendary, then Supreme (4). */
const TIERS = [0, 1, 2, 3, 4];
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
interface Row {
  x: OwnedMon;
  now: number;
  after: number;
  cost: string;
  note?: string;
}

/** Your copies' projects; with "Not owned yet", a shiny to get takes the place of the normal copy waiting for it. */
const fullAll = computed<FullUp[]>(() => {
  if (!fullMissing.value) return fullUps.value;
  const ids = new Set(missingUps.value.map((u) => u.to.id));
  const top = data.value?.rules.rankMax ?? 0;
  return [...fullUps.value.filter((u) => u.x.mon.shiny || (u.x.mon.rank ?? 0) >= top || !ids.has(u.to.id)), ...missingUps.value];
});
const OWN_LABEL = { none: 'Not owned yet', normal: 'No shiny yet', shiny: 'Needs another shiny' };
/** Everything a copy still needs, in one row: evolution, levels, ranks, taste and Mega. */
const fullList = computed(() => {
  const by = fullSort.value;
  return fullAll.value
    .filter((u) => !u.done && (u.payable || !fullReady.value))
    .sort((a, b) => (by === 'candies' ? a.candies - b.candies : b[by] - a[by]) || b.after - a.after);
});
const PAGE = 30;
const fullShown = ref(PAGE);
watch([fullSort, fullReady, fullMissing], () => (fullShown.value = PAGE));

/** Rank-ups you can pay now. */
const rankUps = computed<Row[]>(() => {
  if (!data.value || !overall.value) return [];
  return bestCopies.value
    .map(rankUpOf)
    .filter((r) => !!r && r.have >= r.need)
    .map((r) => ({ x: r!.x, now: gradeOf(r!.x.sp, r!.x.wire.ctx), after: gradeOf(r!.x.sp, r!.ctx), cost: r!.cost, note: r!.note }))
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
    .map(({ x, after }) => ({ x, now: gradeOf(x.sp, x.wire.ctx), after, cost: levelCost(x) }));
});

/** Taste boosts: your strongest copies (by grade without taste) whose taste isn't the best one yet. */
type TasteRow = TasteUp & { now: number };
const topTastes = (rows: (TasteRow | null)[]) =>
  rows
    .filter((r) => !!r)
    .sort((a, b) => b.after - a.after)
    .slice(0, 30);
const tasteCopies = computed(() => {
  if (!data.value || !overall.value) return [];
  return bestCopies.value
    .map((x) => ({ x, g0: gradeOf(x.sp, { ...x.wire.ctx, taste: undefined }) }))
    .sort((a, b) => b.g0 - a.g0)
    .slice(0, 60)
    .map(({ x }) => x);
});
const overallTastes = computed(() =>
  topTastes(
    tasteCopies.value.map((x) => {
      const r = tasteUpOf(x);
      return r && { ...r, now: gradeOf(x.sp, x.wire.ctx) };
    }),
  ),
);
/** The same by the Meta grade, from the helper threads once the section is open: null until every copy is graded. */
const metaTastes = shallowRef<TasteRow[] | null>(null);
const metaDone = ref(0);
const metaFailed = ref(false);
const underOpts = useUndergroundOptions();
watch(
  () =>
    tasteBy.value === 'meta' && isOpen('taste') && data.value
      ? { d: data.value, copies: tasteCopies.value, opts: JSON.stringify(underOpts.value) }
      : null,
  async (q, _old, onCleanup) => {
    let stale = false;
    onCleanup(() => (stale = true));
    if (!q) return;
    metaTastes.value = null;
    metaDone.value = 0;
    metaFailed.value = false;
    try {
      const rows = await Promise.all(
        q.copies.map(async (x) => {
          const plan = await metaTaste(q.d, x.mon.id, x.wire.ctx, x.mon.taste?.h);
          if (!stale) metaDone.value++;
          const r = tastePlanUp(x, plan);
          return r && { ...r, now: plan.current };
        }),
      );
      if (!stale) metaTastes.value = topTastes(rows);
    } catch (err) {
      console.error('Meta tastes:', (err as Error).message);
      if (!stale) metaFailed.value = true;
    }
  },
  { immediate: true },
);
const tasteUps = computed(() => (tasteBy.value === 'meta' ? metaTastes.value : overallTastes.value));

/** Evolutions you can do now, or toward a species you don't own. */
const evolutions = computed<(Evolution & { now: number; after: number })[]>(() => {
  if (!data.value || !overall.value) return [];
  return bestCopies.value
    .flatMap(evolutionsOf)
    .filter((e) => e.ready || e.isNew)
    .map((e) => ({ ...e, now: gradeOf(e.x.sp, e.x.wire.ctx), after: gradeOf(e.to, e.x.wire.ctx) }))
    .sort((a, b) => Number(b.ready) - Number(a.ready) || Number(b.isNew) - Number(a.isNew) || b.after - a.after)
    .slice(0, 30);
});

const g = (v: number) => ({ text: `${letter(v)} ${Math.round(v)}`, color: gradeColor(letter(v)) });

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
        Grades are the Ranking page's Overall grades (Taste boost can use Meta). Event teams (Underground, Pokéblock, Candy Factory) have
        their own level-up picks on their Team tabs. A rank-up resets the level to 5 and makes each level cost ×1.5 XP; a ranked Pokémon
        can't evolve.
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
        class="panel-head green fold"
        :class="{ open: isOpen('full') }"
        :aria-expanded="isOpen('full')"
        @click="toggle('full')"
      >
        <i class="caret" />🚀 Full upgrade
        <span class="aside">your best long-term projects, everything counted</span>
      </button>
      <div v-if="isOpen('full')" class="panel-body">
        <div class="tasteby">
          <PixelSelect v-model="fullSort" :options="FULL_SORTS" prefix="Sort:" />
          <CheckBox v-model="fullReady" title="Hide the ones missing gems, a Mega Stone, a second copy or a shiny">Ready to start</CheckBox>
          <CheckBox
            v-model="fullMissing"
            :disabled="fullReady"
            title="Also show the shinies you don't have yet, graded as shinies, with where to get each one"
            >Not owned yet</CheckBox
          >
        </div>
        <p class="muted note">
          The Overall grade now, and once evolved, Mega Evolved, at Lv100, rank V and with its best taste. If a base form is good on its
          own, your best copy stays as it is and the next one becomes the Mega. Normal Pokémon wait for their shiny. Fully upgraded ones are
          left out.
        </p>
        <p v-if="!fullList.length" class="muted">Nothing left to upgrade here.</p>
        <div v-for="u in fullList.slice(0, fullShown)" :key="u.x.mon.uid + u.to.id" class="urow" :class="{ wait: !!u.wait }">
          <img :src="spriteUrl(u.to.id, !!u.x.mon.shiny)" alt="" />
          <span class="who"
            ><span class="name-row"
              ><button v-if="u.missing" type="button" class="name" title="Show its detail card" @click="openSpecies(u.to.id, true)">
                <span class="gold">✦</span>{{ u.to.name }}</button
              ><button v-else type="button" class="name" title="Show its detail card" @click="openMon(u.x)">
                <span v-if="u.x.mon.shiny" class="gold">✦</span>{{ u.x.sp.name }}</button
              ><template v-if="!u.missing && u.to.id !== u.x.sp.id">
                →
                <button type="button" class="name" title="Show its detail card" @click="openSpecies(u.to.id, !!u.x.mon.shiny)">
                  {{ u.to.name }}
                </button></template
              ></span
            ><small class="muted">{{ u.missing ? OWN_LABEL[u.missing] : monLabel(u.x.mon) }}</small></span
          >
          <span class="gr"
            ><span v-if="u.missing" class="muted">–</span><span v-else :style="{ color: g(u.now).color }">{{ g(u.now).text }}</span> →
            <span :style="{ color: g(u.after).color }">{{ g(u.after).text }}</span></span
          >
          <span class="cost"
            >{{ u.steps.join(' · ') }}<small v-if="u.wait" class="waits">{{ u.wait }}</small
            ><small v-if="u.hint" class="muted">{{ u.hint }}</small></span
          >
        </div>
        <button v-if="fullList.length > fullShown" type="button" class="btn more" @click="fullShown += PAGE">
          Show more ({{ fullList.length - fullShown }} left)
        </button>
      </div>
    </section>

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
        <i class="caret" />🍡 Taste boost <span v-if="tasteUps" class="count">{{ tasteUps.length }}</span>
        <span class="aside">your strongest copies without their best taste yet</span>
      </button>
      <div v-if="isOpen('taste')" class="panel-body">
        <div class="tasteby">
          <span class="muted">Grade by</span>
          <span class="seg">
            <button
              class="btn"
              :class="{ on: tasteBy === 'overall' }"
              title="The Ranking page's Overall grade"
              @click="tasteBy = 'overall'"
            >
              Overall
            </button>
            <button class="btn" :class="{ on: tasteBy === 'meta' }" title="This season's bosses and biomes" @click="tasteBy = 'meta'">
              Meta
            </button>
          </span>
        </div>
        <p v-if="!tasteUps" class="muted">
          {{ metaFailed ? "Couldn't grade tastes on the Meta." : `Grading tastes on the Meta… ${metaDone}/${tasteCopies.length}` }}
        </p>
        <p v-else-if="!tasteUps.length" class="muted">Your strongest copies all have their best taste, fully fed.</p>
        <div v-for="r in tasteUps ?? []" :key="r.x.mon.uid" class="urow">
          <img :src="spriteUrl(r.x.mon.id, !!r.x.mon.shiny)" alt="" />
          <span class="who"
            ><button type="button" class="name" title="Show its detail card" @click="openMon(r.x)">
              <span v-if="r.x.mon.shiny" class="gold">✦</span>{{ r.x.sp.name }}</button
            ><small class="muted"
              >{{ monLabel(r.x.mon) }} ·
              <template v-if="r.hate"
                ><template v-if="r.likes.length"
                  ><span class="like">Likes</span>{{ ' '
                  }}<template v-for="(k, i) in r.likes" :key="k">{{ i ? ', ' : '' }}<FlavorText :stat="k" /></template> · </template
                ><span class="hate">Hates</span> <FlavorText :stat="r.hate"
              /></template>
              <template v-else>no taste</template>
              <template v-if="r.changed">
                → <span class="like">Likes</span> <FlavorText :stat="r.to.like" /> · <span class="hate">Hates</span>{{ ' '
                }}<FlavorText :stat="r.to.hate" /></template></small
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
    :matchup-key="tasteBy === 'meta' && isOpen('taste') ? META_KEY : 'overall'"
    @open="openSpecies"
    @close="opened = null"
  />
</template>

<style scoped>
.tasteby {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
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
.waits {
  color: var(--orange);
}
.more {
  margin-top: 10px;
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
@media (max-width: 640px) {
  .urow {
    grid-template-columns: 40px minmax(0, 1fr) auto;
  }
  .urow .cost {
    grid-column: 2 / -1;
  }
}
/* Same colours as the detail card's taste lines. */
.like {
  color: var(--green);
}
.hate {
  color: #ff7a7a;
}
</style>
