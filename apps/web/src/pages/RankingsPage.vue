<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { familyIndex, isLegend, listedIdOf, REGIONS, type MatchupGroup, type RegionKey, type Species } from '@pokecatch/core';
import CheckBox from '../components/CheckBox.vue';
import PixelSelect from '../components/PixelSelect.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import TabBar from '../components/TabBar.vue';
import TypeChip from '../components/TypeChip.vue';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { qBool, qEnum, qList, qNum, qNumList, qStr, useQueryState } from '../composables/queryState.ts';
import { META_KEY, useRankings, useUndergroundOptions, type RankRow } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useTodayBloc, useTodayCandy } from '../composables/today.ts';
import { useCandidates } from '../composables/sim.ts';
import { useUpgrades } from '../composables/upgrades.ts';
import { badgeBg, gradeColor, roman, TIER_GLOW, TIER_ICONS, tiersOf, type PixelOption } from '../ui.ts';

/** Which matchups this view ranks: Overall alone, or one event's (Underground bays, Pokéblock bosses, Candy types, raid bosses). */
const props = withDefaults(
  defineProps<{
    scope?: MatchupGroup;
    title?: string;
    icon?: string;
    /** The matchup is picked by the page around it (raid boss): no picker here, and not in the URL. */
    fixedKey?: string;
  }>(),
  {
    scope: 'general',
    title: 'Ranking',
    icon: '🏆',
    fixedKey: undefined,
  },
);
const { data } = useGameData();
const { save } = useSave();
const matchupKey = ref(props.scope === 'general' ? 'overall' : '');
const shiny = ref(false);
const { matchups, matchup, rows, bonus, metaLoading } = useRankings(data, matchupKey, shiny, props.scope === 'general');
const isMeta = computed(() => matchupKey.value === META_KEY);
/** The grades depend on the Underground floor and the regions finished. */
const usesUnderground = computed(() => isMeta.value || matchup.value?.group === 'underground');
const generalTabs = [
  { key: 'overall', label: 'Overall', title: 'Every type equally' },
  { key: META_KEY, label: 'Meta', title: "This season's bosses and biomes" },
];
const underOpts = useUndergroundOptions();
const FLOORS = [50, 80, 100, 110, 150, 200, 250, 300, 350, 400].map((f) => ({ value: f, label: String(f) }));
/** The wild pool grows with the regions you've finished (the game's `regionDone`). */
const DEX_BOUNDS = [
  { value: 151, label: 'Kanto' },
  { value: 251, label: 'Johto' },
  { value: 386, label: 'Hoenn' },
  { value: 493, label: 'Sinnoh' },
  { value: 649, label: 'Unova' },
  { value: 721, label: 'Kalos' },
];
const guards = computed(() => [...new Set((matchup.value?.foeMons ?? []).filter((f) => f.guard).map((f) => f.id))]);

// ---- Matchups of this scope ----
const inGroup = computed(() => matchups.value.filter((m) => m.group === props.scope));
const todayCandy = useTodayCandy();
const todayBloc = useTodayBloc(data);
const firstKey = computed(() => {
  // Today's type or boss, when the extension or the save tells.
  const t =
    props.scope === 'candy' && todayCandy.value
      ? `candy:${todayCandy.value.type}`
      : props.scope === 'bloc' && todayBloc.value
        ? `bloc:${todayBloc.value.id}`
        : null;
  return (t && inGroup.value.some((m) => m.key === t) ? t : null) ?? inGroup.value[0]?.key ?? 'overall';
});
// An empty or foreign key falls back to the scope's first matchup.
watch(
  [matchupKey, inGroup],
  () => {
    if (inGroup.value.length && !inGroup.value.some((m) => m.key === matchupKey.value)) matchupKey.value = firstKey.value;
  },
  { immediate: true },
);
// Raids: pick a region, then its boss.
const raidRegion = computed<RegionKey>({
  get: () => (matchup.value?.region ?? 'kanto') as RegionKey,
  set: (r) => (matchupKey.value = inGroup.value.find((m) => m.region === r)?.key ?? matchupKey.value),
});
const raidBosses = computed<PixelOption<string>[]>(() =>
  inGroup.value
    .filter((m) => m.region === raidRegion.value)
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((m) => ({ value: m.key, label: m.label, img: spriteUrl(Number(m.key.split(':')[1]), true) })),
);
// Pokéblock bosses: the game's fixed BOSSES list.
const blocBosses = computed<PixelOption<string>[]>(() =>
  inGroup.value
    .filter((m) => m.group === 'bloc')
    .map((m) => ({ value: m.key, label: m.label, img: spriteUrl(Number(m.key.split(':')[1])) })),
);
const bossTypes = computed(() => {
  const id = Number(matchupKey.value.split(':')[1]);
  return data.value?.species.find((s) => s.id === id)?.types ?? [];
});
const CANDY_FLOORS = [50, 60, 70, 75, 80, 85].map((f) => ({ value: f, label: String(f) }));

// ---- Filters (the game's filter panel: several types, regions and rarities at once) ----
const search = ref('');
/** Search also shows the whole evolution family of each match (Chansey → Happiny, Chansey, Blissey). */
const searchFamily = ref(false);
const types = ref<string[]>([]);
const typesAll = ref(false); // false: at least one selected type (the game's rule); true: every selected type
const regions = ref<RegionKey[]>([]);
const rarities = ref<number[]>([]);
const show = ref<'all' | 'owned' | 'missing'>('all');
/** A team holds one Mega, and one legendary in Elite: unticking these leaves the rest of the team's candidates. */
const withMega = ref(true);
const withLegend = ref(true);
/** Unticked: only Pokémon you can still raise (or don't have). */
const withMaxed = ref(true);
const { all: copies } = useCandidates(data, 1);
const { maxed } = useUpgrades(data, copies);
/** Species with a copy that has nothing left to gain: a shiny one counts for the normal list too. */
const maxedIds = computed(() => {
  if (withMaxed.value || !data.value) return null;
  const listed = listedIdOf(data.value);
  return new Set(copies.value.filter((x) => maxed.value.has(x.mon.uid) && (x.mon.shiny || !shiny.value)).map((x) => listed(x.mon.id)));
});
type SortKey = 'species' | 'mine' | 'potential' | 'dex' | 'name' | 'rarity' | 'bst' | 'level';
const sortBy = ref<SortKey>('species');
const sortDesc = ref(true);
const sortOptions = computed<PixelOption<SortKey>[]>(() => [
  { value: 'species', label: 'Species grade', group: 'Grade' },
  { value: 'mine', label: 'Your copy', group: 'Grade', disabled: !save.value },
  { value: 'potential', label: 'Your copy at Lv100', group: 'Grade', disabled: !save.value },
  { value: 'dex', label: 'Pokédex No.', group: 'Collection' },
  { value: 'name', label: 'Name', group: 'Collection' },
  { value: 'rarity', label: 'Rarity', group: 'Collection' },
  { value: 'bst', label: 'Base stats', group: 'Strength' },
  { value: 'level', label: 'Your level', group: 'Strength', disabled: !save.value },
]);
const filterOpen = ref(false);

// ---- URL query: every filter, sort and option, both ways (survives reloads, shareable) ----
const floor = computed({ get: () => underOpts.value.floor, set: (v: number) => (underOpts.value = { ...underOpts.value, floor: v }) });
const dexMax = computed({ get: () => underOpts.value.dexMax, set: (v: number) => (underOpts.value = { ...underOpts.value, dexMax: v }) });
const candyFloor = computed({
  get: () => underOpts.value.candyFloor,
  set: (v: number) => (underOpts.value = { ...underOpts.value, candyFloor: v }),
});
watch(
  () => props.fixedKey,
  (k) => {
    if (k) matchupKey.value = k;
  },
  { immediate: true },
);
useQueryState({
  ...(props.fixedKey === undefined ? { m: qStr(matchupKey, firstKey.value) } : {}),
  shiny: qBool(shiny),
  q: qStr(search),
  fam: qBool(searchFamily),
  types: qList(types),
  and: qBool(typesAll),
  regions: qList(regions),
  rarity: qNumList(rarities),
  show: qEnum(show, 'all', ['all', 'owned', 'missing'] as const),
  mega: qBool(withMega, true),
  legend: qBool(withLegend, true),
  maxed: qBool(withMaxed, true),
  sort: qEnum(sortBy, 'species', ['species', 'mine', 'potential', 'dex', 'name', 'rarity', 'bst', 'level'] as const),
  asc: { ...qBool(sortDesc, true), enc: (v: boolean) => (v ? '0' : '1'), dec: (x: string) => x !== '1' },
  // Floor and regions default to your last choice (kept in localStorage), so they're only in the URL once changed.
  floor: qNum(floor, underOpts.value.floor),
  dex: qNum(dexMax, underOpts.value.dexMax),
  cfloor: qNum(candyFloor, underOpts.value.candyFloor),
});
/** Adds or removes one value of a multi-select filter. */
const flip = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
/** Dims the unpicked chips of a group once something in it is picked, as the game does. */
const chipState = <T,>(list: T[], v: T) => ({ on: list.includes(v), dim: list.length > 0 && !list.includes(v) });
const activeFilters = computed(() => types.value.length + regions.value.length + rarities.value.length);
const clearFilters = () => {
  types.value = [];
  regions.value = [];
  rarities.value = [];
  typesAll.value = false;
};

/**
 * A search hit: the English name contains it, a word of the French name starts with it, or the Pokédex number.
 * French names only match from a word's start, so "eve" doesn't find Chansey through "Leveinard".
 */
const nameHit = (s: Species, q: string) =>
  s.name.toLowerCase().includes(q) ||
  s.nameFr
    .toLowerCase()
    .split(/[\s\-.']+/)
    .some((w) => w.startsWith(q)) ||
  String(s.id) === q;
const famOf = computed(() => (data.value ? familyIndex(data.value) : null));
/** With "Whole family": the family roots of every hit (a form counts as its base species). */
const famHits = computed(() => {
  const q = search.value.trim().toLowerCase(),
    fam = famOf.value;
  if (!q || !searchFamily.value || !fam) return null;
  return new Set(rows.value.filter((r) => nameHit(r.species, q)).map((r) => fam(r.species.id)[0]));
});

const list = computed(() => {
  const q = search.value.trim().toLowerCase();
  const hits = famHits.value,
    fam = famOf.value;
  const out = rows.value.filter((r) => {
    const s = r.species;
    if (q && !(hits && fam ? hits.has(fam(s.id)[0]) : nameHit(s, q))) return false;
    if (types.value.length) {
      const ok = typesAll.value ? types.value.every((t) => s.types.includes(t)) : types.value.some((t) => s.types.includes(t));
      if (!ok) return false;
    }
    if (regions.value.length && !regions.value.includes(s.region)) return false;
    if (rarities.value.length && !rarities.value.includes(s.tier)) return false;
    if (!withMega.value && s.mega) return false;
    if (!withLegend.value && isLegend(s)) return false;
    if (maxedIds.value?.has(s.id)) return false;
    if (show.value === 'owned' && !r.mine) return false;
    if (show.value === 'missing' && r.mine) return false;
    return true;
  });
  const sign = sortDesc.value ? -1 : 1;
  if (sortBy.value === 'name') return out.sort((a, b) => sign * a.species.name.localeCompare(b.species.name));
  const key = (r: RankRow): number => {
    switch (sortBy.value) {
      case 'mine':
        return r.myGrade ?? -1;
      case 'potential':
        return r.potential ?? r.myGrade ?? -1;
      case 'dex':
        // A form (Mega, Rotom form…) right after its base species.
        return r.species.base != null ? r.species.base + (r.species.id % 1000) / 1e4 + 0.5 : r.species.id;
      case 'rarity':
        return r.species.tier * 1e4 + r.grade;
      case 'bst':
        return r.species.bst;
      case 'level':
        return r.mine?.level ?? -1;
      default:
        return r.grade;
    }
  };
  // Ties keep the species grade order.
  return out.sort((a, b) => sign * (key(a) - key(b)) || b.grade - a.grade);
});
const ownedCount = computed(() => rows.value.filter((r) => r.mine).length);
const letterOf = (g: number) => (g >= 160 ? 'S' : g >= 130 ? 'A' : g >= 105 ? 'B' : g >= 85 ? 'C' : 'D');
const potentialTip = (r: RankRow) => {
  const m = r.potentialMon;
  const who = m ? `Your ${m.rank ? `rank ${roman(m.rank)} ` : ''}Lv${m.level} copy` : 'Your copy';
  return `${who} at Lv100 (same rank, shiny and taste): ${Math.round(r.potential ?? 0)}. Fights weigh levels: every level below the foe costs ×1.06 on damage dealt and on damage taken (the game's LEVEL_GAP), on top of lower stats, so a ranked Pokémon only shows its rank once levelled.`;
};

// ---- Cards ----
const tierOf = (t: number) => data.value!.tiers[t];
function cardStyle(r: RankRow) {
  const t = tierOf(r.species.tier);
  if (t.key === 'legendary')
    return {
      background:
        'radial-gradient(circle at 0 100%, rgb(245 197 24 / .32) 0, rgb(255 150 40 / .2) 26%, rgb(240 90 50 / .09) 46%, transparent 66%), var(--panel)',
    };
  const [a, reach] = TIER_GLOW[t.key] ?? [30, 50];
  return {
    background: `radial-gradient(circle at 0 100%, color-mix(in srgb, ${t.color} ${a}%, transparent) 0, transparent ${reach}%), var(--panel)`,
  };
}
const moveName = (k: string | null) => (k ? data.value?.moves[k]?.name : null);

// ---- Detail ----
const opened = ref<RankRow | null>(null);
const rowById = computed(() => new Map(rows.value.map((r) => [r.species.id, r])));
const openSpecies = (id: number) => {
  const r = rowById.value.get(id);
  if (r) opened.value = r;
};
/** Where the open card sits in the list as shown (filters and sort), for its prev / next arrows. */
const openedAt = computed(() => (opened.value ? list.value.findIndex((r) => r.species.id === opened.value!.species.id) : -1));
const step = (dir: -1 | 1) => {
  const r = list.value[openedAt.value + dir];
  if (openedAt.value >= 0 && r) opened.value = r;
};

// Close the filter panel on outside click.
const filterBox = ref<HTMLElement | null>(null);
const onDoc = (e: MouseEvent) => {
  if (filterOpen.value && filterBox.value && !filterBox.value.contains(e.target as Node)) filterOpen.value = false;
};
onMounted(() => document.addEventListener('mousedown', onDoc));
onUnmounted(() => document.removeEventListener('mousedown', onDoc));
</script>

<template>
  <section class="panel">
    <div class="panel-head blue">
      {{ icon }} {{ title }}
      <span class="aside">
        {{ matchup?.label }} · {{ list.length }} shown
        <template v-if="save"> · you own {{ ownedCount }} {{ shiny ? 'shiny' : 'normal' }}</template>
      </span>
    </div>

    <div class="panel-body controls">
      <TabBar v-if="scope === 'general'" v-model="matchupKey" :tabs="generalTabs" />
      <div class="row">
        <template v-if="scope === 'bloc' || scope === 'raid'">
          <PixelSelect v-if="scope === 'bloc'" v-model="matchupKey" :options="blocBosses" prefix="Boss:" searchable big class="boss-pick" />
          <PixelSelect v-else-if="!fixedKey" v-model="matchupKey" :options="raidBosses" prefix="Boss:" searchable big class="boss-pick" />
          <b v-else class="boss-name">{{ matchup?.label }}</b>
          <span class="boss-types"><TypeChip v-for="t in bossTypes" :key="t" :type="t" /></span>
        </template>
        <p class="note muted grow">
          <template v-if="scope === 'general' && isMeta"
            >This season's endgame: legend bosses, Mega raids, Underground and Pokéblock bosses the game has now, each content equally. It
            moves when new bosses come.</template
          >
          <template v-else-if="scope === 'general'"
            >Every type equally: how a Pokémon does against anything. Event pages rank by their own foes.</template
          >
          <template v-else-if="scope === 'candy'"
            >Against the type of the day's foe pool around one floor (level, rank and strength from the game).</template
          >
          <template v-else-if="scope === 'raid'"
            >Against the raid boss: Lv100, its HP and damage scaled by its base-stat total, HP ×4.5 for a full field.</template
          >
        </p>
        <button
          class="btn shiny"
          :class="{ on: shiny }"
          :title="shiny ? 'Showing shinies' : 'Showing normal forms'"
          @click="shiny = !shiny"
        >
          ✦ Shiny
        </button>
      </div>

      <div v-if="scope === 'raid' && !fixedKey" class="row sub">
        <button
          v-for="r in REGIONS.filter((x) => data?.rules.raid?.pools[x.key]?.length)"
          :key="r.key"
          class="chip solid"
          :class="{ on: raidRegion === r.key, dim: raidRegion !== r.key }"
          :style="{ '--c': badgeBg(r.color) }"
          @click="raidRegion = r.key"
        >
          {{ r.name }}
        </button>
      </div>
      <div v-else-if="scope === 'candy'" class="row sub">
        <button
          v-for="m in inGroup"
          :key="m.key"
          class="chip solid"
          :class="{ on: m.key === matchupKey, dim: m.key !== matchupKey }"
          :style="{ '--c': badgeBg(data?.types[m.key.split(':')[1]]?.color) }"
          @click="matchupKey = m.key"
        >
          {{ m.label }}
        </button>
      </div>
      <div v-if="scope === 'underground'" class="row sub">
        <button
          v-for="m in inGroup"
          :key="m.key"
          class="chip"
          :class="{ on: m.key === matchupKey, boss: m.group === 'bloc' }"
          @click="matchupKey = m.key"
        >
          <img v-if="m.group === 'bloc'" :src="spriteUrl(Number(m.key.split(':')[1]))" alt="" class="boss-ico" />
          {{ m.label }}
          <span v-if="m.themeTypes" class="dots">
            <i v-for="t in m.themeTypes" :key="t" :style="{ background: data?.types[t]?.color }" />
          </span>
        </button>
      </div>
      <div class="row ug">
        <span v-if="matchup?.group === 'underground'" class="note muted"
          >Foe types: <TypeChip v-for="t in matchup.themeTypes" :key="t" :type="t"
        /></span>
        <span v-if="scope === 'candy'" class="opt">Floor <PixelSelect v-model="candyFloor" :options="CANDY_FLOORS" /></span>
        <span v-else-if="usesUnderground" class="opt"
          >{{ isMeta ? 'Underground floor' : 'Floor' }} <PixelSelect v-model="floor" :options="FLOORS"
        /></span>
        <span v-if="scope === 'candy' || usesUnderground" class="opt"
          >Regions finished up to <PixelSelect v-model="dexMax" :options="DEX_BOUNDS"
        /></span>
        <CheckBox v-model="withMega" class="opt" title="Megas and Primals: a team holds one">Include Mega</CheckBox>
        <CheckBox v-model="withLegend" class="opt" title="Legendaries and mythicals, their Megas too: an Elite team holds one"
          >Include Legendary</CheckBox
        >
        <CheckBox
          v-model="withMaxed"
          class="opt"
          :disabled="!save"
          title="Untick to hide Pokémon you have at rank V, Lv100 with their best taste, fully fed"
          >Include fully upgraded</CheckBox
        >
      </div>
      <div v-if="matchup?.group === 'underground'" class="note muted guards">
        Guards (half the score, ×2 stats, the floor's higher rank):
        <span v-for="id in guards" :key="id" class="guard" :title="data?.species.find((s) => s.id === id)?.name"
          ><img :src="spriteUrl(id)" alt="" />{{ data?.species.find((s) => s.id === id)?.name }}</span
        >
      </div>
      <p v-else-if="matchup?.group === 'bloc'" class="note muted">
        Graded on the real timed fight: the damage it deals alone against the boss's stats and strike-backs, averaged over the five daily
        tastes. The boss attacks with its real moves:
        <span v-for="k in matchup.foeMoves" :key="k">
          <TypeChip v-if="data?.moves[k]" :type="data.moves[k].type" /> {{ data?.moves[k]?.name ?? k }}
        </span>
      </p>

      <div class="row">
        <input v-model="search" class="input grow" type="search" placeholder="Search a Pokémon…" />
        <CheckBox v-model="searchFamily" class="chip" title="Also show the rest of each match's evolution family">Whole family</CheckBox>
        <div class="seg">
          <button class="btn" :class="{ on: show === 'all' }" @click="show = 'all'">All</button>
          <button class="btn" :class="{ on: show === 'owned' }" :disabled="!save" @click="show = 'owned'">Owned</button>
          <button class="btn" :class="{ on: show === 'missing' }" :disabled="!save" @click="show = 'missing'">Missing</button>
        </div>
        <PixelSelect v-model="sortBy" v-model:desc="sortDesc" :options="sortOptions" prefix="Sort:" with-dir align="right" />
        <div ref="filterBox" class="fwrap">
          <button class="btn" :class="{ on: filterOpen || activeFilters > 0 }" @click="filterOpen = !filterOpen">
            ⏷ Filter<span v-if="activeFilters" class="count">{{ activeFilters }}</span>
          </button>
          <div v-if="filterOpen && data" class="fpop">
            <div class="fhead">
              <h4>Types</h4>
              <CheckBox v-model="typesAll" class="fcheck" title="Off: any selected type (OR), like the game. On: every selected type."
                >Match all (AND)</CheckBox
              >
              <button v-if="types.length" class="link" @click="types = []">Clear</button>
            </div>
            <div class="fgrid">
              <button
                v-for="(t, k) in data.types"
                :key="k"
                class="chip solid"
                :class="chipState(types, String(k))"
                :style="{ '--c': badgeBg(t.color) }"
                @click="types = flip(types, String(k))"
              >
                {{ t.name }}
              </button>
            </div>
            <div class="fhead">
              <h4>Regions</h4>
              <button v-if="regions.length" class="link" @click="regions = []">Clear</button>
            </div>
            <div class="fgrid">
              <button
                v-for="r in REGIONS"
                :key="r.key"
                class="chip solid"
                :class="chipState(regions, r.key)"
                :style="{ '--c': badgeBg(r.color) }"
                @click="regions = flip(regions, r.key)"
              >
                {{ r.name }}
              </button>
            </div>
            <div class="fhead">
              <h4>Rarity</h4>
              <button v-if="rarities.length" class="link" @click="rarities = []">Clear</button>
            </div>
            <div class="fgrid rar">
              <button
                v-for="t in tiersOf(data)"
                :key="t.key"
                class="chip outline"
                :class="chipState(rarities, t.index)"
                :style="{ '--c': t.color }"
                @click="rarities = flip(rarities, t.index)"
              >
                <span class="ico">{{ TIER_ICONS[t.key] }}</span>{{ t.label }}
              </button>
            </div>
            <footer>
              <button class="link" :disabled="!activeFilters" @click="clearFilters">Clear all</button>
              <span class="cnt"
                ><b>{{ list.length.toLocaleString('en-US') }}</b> / {{ rows.length.toLocaleString('en-US') }} Pokémon</span
              >
              <button class="btn on" @click="filterOpen = false">Show {{ list.length.toLocaleString('en-US') }}</button>
            </footer>
          </div>
        </div>
      </div>
    </div>
  </section>

  <p v-if="metaLoading" class="panel loading muted">
    Computing the Meta grades in the background (about 100 bosses and biomes for every species). Once per game update and Underground
    option: they're kept in this browser.
  </p>
  <section class="cards">
    <article
      v-for="(r, i) in list"
      :key="r.species.id"
      class="card"
      :class="{ missing: save && !r.mine }"
      :style="cardStyle(r)"
      tabindex="0"
      @click="opened = r"
      @keydown.enter="opened = r"
    >
      <span class="pos">#{{ i + 1 }}</span>
      <span v-if="r.mine?.rank" class="rank">{{ roman(r.mine.rank) }}</span>
      <div class="grades">
        <span class="grade" :style="{ background: gradeColor(r.letter) }">{{ r.letter }} {{ Math.round(r.grade) }}</span>
        <span v-if="r.myGrade != null" class="grade mine" :style="{ borderColor: gradeColor(letterOf(r.myGrade)) }"
          >You {{ Math.round(r.myGrade) }}</span
        >
        <span
          v-if="r.potential != null"
          class="grade mine up"
          :style="{ borderColor: gradeColor(letterOf(r.potential)) }"
          :title="potentialTip(r)"
          >⇡{{ Math.round(r.potential) }}</span
        >
      </div>
      <img :src="spriteUrl(r.species.id, shiny)" :alt="r.species.name" loading="lazy" />
      <b class="name"><span v-if="shiny" class="gold">✦</span>{{ r.species.name }}</b>
      <div class="types"><TypeChip v-for="t in r.species.types" :key="t" :type="t" /></div>
      <div class="foot">
        <template v-if="r.mine">Lv. {{ r.mine.level }} · </template>{{ moveName(r.bestMove) ?? '–' }}
      </div>
    </article>
  </section>

  <PokemonDetail
    v-if="opened && data"
    :species="opened.species"
    :shiny="shiny"
    :mine="opened.mine"
    :bonus="bonus"
    :matchup-key="matchupKey"
    :has-prev="openedAt > 0"
    :has-next="openedAt >= 0 && openedAt < list.length - 1"
    @open="openSpecies"
    @close="opened = null"
    @step="step"
  />
</template>

<style scoped>
.loading {
  padding: 16px;
  text-align: center;
}
.controls {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.sub {
  gap: 8px;
}
.grow {
  flex: 1;
  min-width: 200px;
}
.seg {
  display: flex;
  gap: 6px;
}
.boss-pick {
  min-width: 230px;
}
.boss-name {
  font-size: var(--fs-md, 18px);
}
.boss-types {
  display: flex;
  gap: 4px;
}
.shiny {
  margin-left: auto;
}
.boss {
  padding-left: 4px;
}
.boss-ico {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.dots {
  display: inline-flex;
  gap: 3px;
}
.dots i {
  width: 8px;
  height: 8px;
  border-radius: 1px;
}
.note {
  margin: 0;
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
  font-size: var(--fs-sm);
}
.ug {
  gap: 16px;
}
.opt {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-sm);
  color: var(--muted);
}
.guards {
  gap: 4px 10px;
}
.guard {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--text-2);
}
.guard img {
  width: 30px;
  height: 30px;
  object-fit: contain;
}
.fwrap {
  position: relative;
}
.count {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 3px;
  background: var(--ink);
  color: var(--yellow);
  font-size: var(--fs-micro);
}
.fpop {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 40;
  width: 640px;
  padding: 14px 16px 12px;
  background: var(--panel);
  border: 2px solid var(--line);
  border-radius: 12px;
  box-shadow: 0 8px 0 rgba(0, 0, 0, 0.5);
}
.fhead {
  display: flex;
  align-items: center;
  gap: 14px;
  margin: 2px 0 8px;
}
.fhead h4 {
  margin: 0;
  font-size: var(--fs-micro);
  text-transform: uppercase;
  letter-spacing: 1px;
  color: var(--muted);
}
.fhead .fcheck {
  font-size: var(--fs-caption);
}
.fhead .link {
  margin-left: auto;
  font-size: var(--fs-micro);
}
.fgrid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 8px;
  margin-bottom: 14px;
}
.fgrid.rar {
  grid-template-columns: repeat(4, 1fr);
}
.fgrid .chip {
  height: 30px;
  padding: 0 6px;
  font-size: var(--fs-caption);
}
.fpop footer {
  display: flex;
  gap: 14px;
  align-items: center;
  padding-top: 10px;
  border-top: 2px solid var(--line);
  font-size: var(--fs-caption);
}
.cnt {
  margin-left: auto;
  color: var(--muted);
}
.cnt b {
  color: var(--text);
}
.fpop footer .btn {
  height: 34px;
}
.link {
  background: none;
  border: 0;
  padding: 0;
  color: var(--muted);
  text-decoration: underline;
  cursor: pointer;
}
.link:hover:not(:disabled) {
  color: var(--text);
}
.link:disabled {
  opacity: 0.4;
  cursor: default;
}

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 12px;
}
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 34px 8px 10px;
  border: 2px solid var(--line);
  border-radius: var(--r-md);
  box-shadow: 0 4px 0 rgba(0, 0, 0, 0.45);
  cursor: pointer;
  transition:
    transform 0.08s,
    border-color 0.12s;
}
.card:hover,
.card:focus-visible {
  transform: translateY(-2px);
  border-color: var(--line-hover);
  outline: none;
}
.card img {
  width: 88px;
  height: 88px;
  object-fit: contain;
}
.card.missing img {
  filter: grayscale(1) brightness(0.5);
}
.card.missing {
  opacity: 0.55;
}
.pos {
  position: absolute;
  top: 6px;
  left: 8px;
  font-size: var(--fs-caption);
  color: var(--muted);
}
.rank {
  position: absolute;
  top: 24px;
  left: 8px;
  font-family: var(--font-title);
  font-size: var(--fs-body);
  color: var(--yellow);
  text-shadow: 2px 2px 0 rgba(0, 0, 0, 0.6);
}
.grades {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
}
.grade {
  padding: 0 7px;
  border-radius: var(--r-xs);
  color: var(--ink);
  font-size: var(--fs-sm);
  line-height: 22px;
  box-shadow: inset 0 -2px rgba(0, 0, 0, 0.2);
}
.grade.up {
  cursor: help;
}
.grade.mine {
  background: var(--sunken);
  color: var(--green);
  border: 2px solid;
  font-size: var(--fs-caption);
  line-height: 16px;
  box-shadow: none;
}
.name {
  font-weight: 400;
  font-size: var(--fs-body);
  text-align: center;
}
.name .gold {
  margin-right: 3px;
}
.types {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  justify-content: center;
}
.foot {
  font-size: var(--fs-caption);
  color: var(--muted);
  text-align: center;
}
/* Phone: the filter panel opens as a sheet above the bottom bar. */
@media (max-width: 900px) {
  .fpop {
    position: fixed;
    top: auto;
    left: calc(8px + env(safe-area-inset-left, 0px));
    right: calc(8px + env(safe-area-inset-right, 0px));
    bottom: calc(var(--tabbar-h) + 16px + env(safe-area-inset-bottom, 0px));
    z-index: 45;
    width: auto;
    max-height: calc(100dvh - var(--tabbar-h) - 40px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 12px;
  }
}
@media (max-width: 640px) {
  .fgrid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .fgrid.rar {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
