<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue';
import CheckBox from '../components/CheckBox.vue';
import TypeChip from '../components/TypeChip.vue';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { qBool, qEnum, qList, qStr, useQueryState } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';
import {
  meanGrades,
  REF_DEFAULT_FIELDS,
  REF_FIELDS,
  REF_LABELS,
  REF_TABS,
  refBaseDex,
  useScorerRef,
  valueOf,
  type RefField,
  type RefGrades,
  type RefTab,
} from '../composables/scorerRef.ts';
import { badgeBg, gradeColor, TIER_GLOW, TIER_ICONS } from '../ui.ts';

const { data } = useGameData();
const { save, owned } = useSave();
const { ref: S, error } = useScorerRef();

// ---- State (all in the URL) ----
const tab = ref<RefTab>('overall');
const fields = ref<RefField[]>([...REF_DEFAULT_FIELDS]);
const region = ref('Kanto');
const search = ref('');
const types = ref<string[]>([]);
const typesAll = ref(false);
const rarities = ref<string[]>([]);
const show = ref<'all' | 'owned' | 'missing'>('all');
const shiny = ref(false);
useQueryState({
  tab: qEnum(tab, 'overall', REF_TABS),
  fields: { ...qList(fields), def: [...REF_DEFAULT_FIELDS], dec: (s: string) => REF_FIELDS.filter((f) => s.split(',').includes(f)) },
  region: qStr(region, 'Kanto'),
  q: qStr(search),
  types: qList(types),
  and: qBool(typesAll),
  rarity: qList(rarities),
  show: qEnum(show, 'all', ['all', 'owned', 'missing'] as const),
  shiny: qBool(shiny),
});

// ---- The scorer's data ----
const mons = computed(() => S.value?.pokemon ?? []);
const n = computed(() => mons.value.length);
const byId = computed(() => new Map(mons.value.map((p, i) => [p.id, i])));
const regionOfDex = (dex: number) => {
  const regs = S.value?.regions ?? [];
  const b = refBaseDex(dex);
  return (regs.find(([, max]) => b <= max) ?? regs[regs.length - 1])?.[0] ?? '';
};
const regionName = (k: string) => S.value?.en?.[k] ?? k;
const bossRegion = (b: { id: string; region?: string }) => b.region ?? regionOfDex(mons.value[byId.value.get(b.id) ?? 0]?.dex ?? 0);

/** Each tab's grades (`o`, `d`, `s`, averaged over its fights) and per-Pokémon score. */
const tabGrades = computed<Partial<Record<RefTab, RefGrades>>>(() => {
  const s = S.value;
  if (!s) return {};
  return {
    bosses: meanGrades(s.bosses, n.value),
    biomes: meanGrades(s.biomes, n.value),
    tower: s.tower,
    league: meanGrades(s.league, n.value),
    chasm: s.chasm,
  };
});
const fieldScore = computed(() => {
  const out = {} as Record<RefField, number[]>;
  for (const f of REF_FIELDS) {
    const g = tabGrades.value[f];
    out[f] = g ? mons.value.map((_, i) => valueOf(g, i)) : [];
  }
  return out;
});
const score = computed<number[]>(() => {
  if (tab.value !== 'overall') return fieldScore.value[tab.value] ?? [];
  const fs = fields.value.length ? fields.value : REF_DEFAULT_FIELDS;
  return mons.value.map((_, i) => fs.reduce((a, f) => a + (fieldScore.value[f][i] ?? 0), 0) / fs.length);
});
const GAUGE: Record<string, string> = { o: 'OFF', d: 'DEF', s: 'SPD' };
const FIELD_SHORT: Record<RefField, string> = { bosses: 'BOSS', biomes: 'UNDER', tower: 'TOWER', league: 'LEAGUE', chasm: 'CHASM' };
const gauges = computed<[string, number[]][]>(() => {
  if (tab.value === 'overall') return fields.value.map((f) => [FIELD_SHORT[f], fieldScore.value[f]]);
  const g = tabGrades.value[tab.value] ?? {};
  return (['o', 'd', 's'] as const)
    .filter((k) => g[k])
    .map((k) => [tab.value === 'chasm' && k === 'o' ? 'KO' : tab.value === 'league' && k === 'o' ? 'SOLO' : GAUGE[k], g[k]!]);
});
const subtitle = computed(() => {
  const s = S.value;
  if (!s) return '';
  switch (tab.value) {
    case 'overall':
      return `Mean of the ${fields.value.map((f) => REF_LABELS[f]).join(', ')} scores.`;
    case 'bosses':
      return `Mean over all ${s.bosses.length} Elite V legend bosses.`;
    case 'biomes':
      return `Mean over all ${s.biomes.length} Underground biomes; each Pokémon rated on its own.`;
    case 'tower':
      return `${s.tower.opponents} possible opponents, weighted by how often each shows up; every 10th floor is a boss floor.`;
    case 'league':
      return `Mean over all ${s.league.length} Elite Four members and champions, at rank 5. Solo: under 100% of its HP lost, it beats that trainer's whole team alone.`;
    case 'chasm':
      return `One rank ${s.chasm.rank} Pokémon carrying the last Unova chapter alone (Route 11 to the Giant Chasm, then ${s.chasm.leader}): about ${Math.round(s.chasm.opponents)} opponents plus ${s.chasm.leader}'s team. Fewer actions per run is better.`;
  }
  return '';
});

// ---- Filters ----
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const flip = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const chipState = <T,>(list: T[], v: T) => ({ on: list.includes(v), dim: list.length > 0 && !list.includes(v) });
const mineOf = (i: number) => {
  const o = owned.value;
  if (!o) return null;
  return (shiny.value ? o.shiny : o.normal).get(refBaseDex(mons.value[i].dex)) ?? null;
};
const ids = computed(() => {
  const q = fold(search.value.trim());
  return mons.value
    .map((_, i) => i)
    .filter((i) => {
      const p = mons.value[i];
      if (rarities.value.length && !rarities.value.includes(p.rarity)) return false;
      const ts = p.types.map((t) => t.toLowerCase());
      if (types.value.length && !(typesAll.value ? types.value.every((t) => ts.includes(t)) : types.value.some((t) => ts.includes(t))))
        return false;
      if (q && !fold(p.name).includes(q) && String(refBaseDex(p.dex)) !== q) return false;
      if (show.value !== 'all' && save.value) {
        const m = !!mineOf(i);
        if (show.value === 'owned' ? !m : m) return false;
      }
      return true;
    });
});
const sorted = computed(() => ids.value.slice().sort((a, b) => (score.value[b] ?? 0) - (score.value[a] ?? 0)));
const limit = ref(60);
watch([tab, ids], () => (limit.value = 60));
const activeFilters = computed(() => types.value.length + rarities.value.length);
const filterOpen = ref(false);
const filterBox = ref<HTMLElement | null>(null);
const onDoc = (e: MouseEvent) => {
  if (filterOpen.value && filterBox.value && !filterBox.value.contains(e.target as Node)) filterOpen.value = false;
};
onMounted(() => document.addEventListener('mousedown', onDoc));
onUnmounted(() => document.removeEventListener('mousedown', onDoc));
const RARITIES = ['common', 'uncommon', 'rare', 'legendary'] as const;
const tierColor = (key: string) => data.value?.tiers.find((t) => t.key === key)?.color ?? '#888';
const typeKey = (t: string) => t.toLowerCase();

// ---- Per-fight columns (bosses, biomes, trainers) ----
interface Column {
  key: string;
  title: string;
  sprite?: number;
  types: string[];
  champion?: boolean;
  team?: number[];
  best?: number[];
  teams?: number[][];
  grades: RefGrades;
}
const columns = computed<Column[]>(() => {
  const s = S.value;
  if (!s) return [];
  if (tab.value === 'bosses')
    return s.bosses
      .filter((b) => bossRegion(b) === region.value)
      .map((b) => {
        const p = mons.value[byId.value.get(b.id) ?? 0];
        return { key: b.id, title: p.name, sprite: p.dex, types: p.types, grades: b };
      });
  if (tab.value === 'biomes')
    return s.biomes.map((b) => ({
      key: b.id,
      title: data.value?.rules.themes.find((t) => t.key === b.id)?.name ?? s.en[b.name] ?? b.name,
      types: b.types,
      best: b.best,
      teams: b.teams,
      grades: b,
    }));
  if (tab.value === 'league')
    return s.league
      .filter((g) => g.region === region.value)
      .map((g) => ({ key: g.name, title: g.name, types: g.types, champion: g.champion, team: g.team, grades: g }));
  return [];
});
const colRows = (c: Column) =>
  ids.value
    .slice()
    .sort((a, b) => valueOf(c.grades, b) - valueOf(c.grades, a))
    .slice(0, 40);
const regionsForTab = computed(() => {
  const s = S.value;
  if (!s) return [];
  const used = new Set(tab.value === 'league' ? s.league.map((g) => g.region) : s.bosses.map(bossRegion));
  return s.regions.map(([k]) => k).filter((k) => used.has(k));
});
watch(regionsForTab, (rs) => {
  if (rs.length && !rs.includes(region.value)) region.value = rs[0];
});

// ---- Cards ----
const letterOf = (g: number) => (g >= 160 ? 'S' : g >= 130 ? 'A' : g >= 105 ? 'B' : g >= 85 ? 'C' : 'D');
function cardStyle(i: number) {
  const key = mons.value[i].rarity;
  const c = tierColor(key);
  if (key === 'legendary')
    return {
      background:
        'radial-gradient(circle at 0 100%, rgb(245 197 24 / .32) 0, rgb(255 150 40 / .2) 26%, rgb(240 90 50 / .09) 46%, transparent 66%), var(--panel)',
    };
  const [a, reach] = TIER_GLOW[key] ?? [30, 50];
  return {
    background: `radial-gradient(circle at 0 100%, color-mix(in srgb, ${c} ${a}%, transparent) 0, transparent ${reach}%), var(--panel)`,
  };
}
const missing = (i: number) => !!save.value && !mineOf(i);

// ---- Detail: every fight's grades for one Pokémon ----
const opened = ref<number | null>(null);
const detail = computed(() => {
  const s = S.value,
    i = opened.value;
  if (!s || i == null) return null;
  const line = (label: string, g: RefGrades, extra = '') => ({ label, v: valueOf(g, i), o: g.o?.[i], d: g.d?.[i], s: g.s?.[i], extra });
  return {
    p: mons.value[i],
    tabs: REF_FIELDS.map((f) => ({ f, v: fieldScore.value[f][i] })),
    groups: [
      {
        title: 'Bosses',
        rows: s.bosses.map((b) => line(mons.value[byId.value.get(b.id) ?? 0]?.name ?? b.id, b, regionName(bossRegion(b)))),
      },
      { title: 'Underground', rows: columnsBiomes.value.map((b) => line(b.title, b.grades)) },
      { title: 'Tower', rows: [line('Battle Tower', s.tower)] },
      { title: 'League', rows: s.league.map((g) => line(g.name, g, regionName(g.region))) },
      { title: 'Giant Chasm Carry', rows: [line(`≈ ${s.chasm.actions[i]} actions per run`, s.chasm)] },
    ],
  };
});
const columnsBiomes = computed(() =>
  (S.value?.biomes ?? []).map((b) => ({ title: data.value?.rules.themes.find((t) => t.key === b.id)?.name ?? b.name, grades: b })),
);
const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (opened.value = null);
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
onActivated(() => window.addEventListener('keydown', onKey));
onDeactivated(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <section class="panel">
    <div class="panel-head orange">
      📜 Scorer (Ref)
      <span class="aside">
        <template v-if="S"
          >PokeCatch Scorer {{ S.version }} · built {{ S.built }} · {{ sorted.length }} shown<template v-if="save">
            · you own {{ mons.filter((_, i) => mineOf(i)).length }} {{ shiny ? 'shiny' : 'normal' }}</template
          ></template
        >
      </span>
    </div>
    <div class="panel-body controls">
      <p v-if="error" class="err">{{ error }}</p>
      <p v-else-if="!S" class="muted">Loading the scorer's grades…</p>
      <template v-else>
        <p class="note muted">
          Reference grades from the old
          <a href="https://bobastic.github.io/PokeCatchScorer/" target="_blank" rel="noopener">PokeCatch Scorer</a>
          by Bobastic (<a href="https://github.com/Bobastic/PokeCatchScorer" target="_blank" rel="noopener">source</a>), with its own
          models, 0–200, 100 = the median Pokémon of each fight. All grades on this page are theirs; we only re-rank and filter them by what
          you own.
        </p>
        <div class="row">
          <div class="seg">
            <button v-for="t in REF_TABS" :key="t" class="btn" :class="{ on: tab === t }" @click="tab = t">{{ REF_LABELS[t] }}</button>
          </div>
          <button class="btn shiny" :class="{ on: shiny }" title="Owned / missing as shinies" @click="shiny = !shiny">✦ Shiny</button>
        </div>
        <div v-if="tab === 'overall'" class="row sub">
          <span class="muted">Average of:</span>
          <button
            v-for="f in REF_FIELDS"
            :key="f"
            class="chip"
            :class="{ on: fields.includes(f) }"
            @click="fields.length > 1 || !fields.includes(f) ? (fields = REF_FIELDS.filter((x) => flip(fields, f).includes(x))) : null"
          >
            {{ REF_LABELS[f] }}
          </button>
        </div>
        <div v-if="tab === 'bosses' || tab === 'league'" class="row sub">
          <button v-for="r in regionsForTab" :key="r" class="chip" :class="{ on: region === r }" @click="region = r">
            {{ regionName(r) }}
          </button>
        </div>
        <p class="note muted">{{ subtitle }}</p>
        <div class="row">
          <input v-model="search" class="input grow" type="search" placeholder="Search a Pokémon…" />
          <div class="seg">
            <button class="btn" :class="{ on: show === 'all' }" @click="show = 'all'">All</button>
            <button class="btn" :class="{ on: show === 'owned' }" :disabled="!save" @click="show = 'owned'">Owned</button>
            <button class="btn" :class="{ on: show === 'missing' }" :disabled="!save" @click="show = 'missing'">Missing</button>
          </div>
          <div ref="filterBox" class="fwrap">
            <button class="btn" :class="{ on: filterOpen || activeFilters > 0 }" @click="filterOpen = !filterOpen">
              ⏷ Filter<span v-if="activeFilters" class="count">{{ activeFilters }}</span>
            </button>
            <div v-if="filterOpen && data" class="fpop">
              <div class="fhead">
                <h4>Types</h4>
                <CheckBox v-model="typesAll" class="fcheck" title="Off: any selected type (OR). On: every selected type."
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
                <h4>Rarity</h4>
                <button v-if="rarities.length" class="link" @click="rarities = []">Clear</button>
              </div>
              <div class="fgrid rar">
                <button
                  v-for="r in RARITIES"
                  :key="r"
                  class="chip outline"
                  :class="chipState(rarities, r)"
                  :style="{ '--c': tierColor(r) }"
                  @click="rarities = flip(rarities, r)"
                >
                  <span class="ico">{{ TIER_ICONS[r] }}</span>{{ r[0].toUpperCase() + r.slice(1) }}
                </button>
              </div>
              <footer>
                <button class="link" :disabled="!activeFilters" @click="((types = []), (rarities = []), (typesAll = false))">
                  Clear all
                </button>
                <span class="cnt"
                  ><b>{{ ids.length }}</b> / {{ mons.length }} Pokémon</span
                >
                <button class="btn on" @click="filterOpen = false">Show {{ ids.length }}</button>
              </footer>
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>

  <template v-if="S">
    <section class="cards">
      <article
        v-for="(i, r) in sorted.slice(0, limit)"
        :key="mons[i].id"
        class="card"
        :class="{ missing: missing(i) }"
        :style="cardStyle(i)"
        tabindex="0"
        @click="opened = i"
        @keydown.enter="opened = i"
      >
        <span class="pos">#{{ r + 1 }}</span>
        <span class="grade" :style="{ background: gradeColor(letterOf(score[i])) }">{{ Math.round(score[i]) }}</span>
        <img :src="spriteUrl(mons[i].dex, shiny)" :alt="mons[i].name" loading="lazy" />
        <b class="name"><span v-if="shiny" class="gold">✦</span>{{ mons[i].name }}</b>
        <div class="types"><TypeChip v-for="t in mons[i].types" :key="t" :type="typeKey(t)" /></div>
        <small v-if="tab === 'chasm'" class="muted">≈ {{ S.chasm.actions[i] }} actions</small>
        <div class="gauges">
          <template v-for="[l, vs] in gauges" :key="l">
            <span class="gl">{{ l }}</span>
            <div class="bar">
              <span :style="{ width: `${Math.min(100, (vs[i] ?? 0) / 2)}%`, '--c': gradeColor(letterOf(vs[i] ?? 0)) }" />
            </div>
            <span class="gv">{{ Math.round(vs[i] ?? 0) }}</span>
          </template>
        </div>
      </article>
    </section>
    <button v-if="limit < sorted.length" class="btn more" @click="limit += 60">Show {{ Math.min(60, sorted.length - limit) }} more</button>

    <section v-if="columns.length" class="panel">
      <div class="panel-head blue">
        {{ tab === 'bosses' ? '🐉 By boss' : tab === 'biomes' ? '⛏️ By biome' : '🏅 By trainer' }}
        <span class="aside">top 40 each, with your filters</span>
      </div>
      <div class="panel-body cols">
        <article v-for="c in columns" :key="c.key" class="col">
          <header>
            <img v-if="c.sprite" :src="spriteUrl(c.sprite)" alt="" class="csprite" />
            <div>
              <h3>{{ c.title }} <span v-if="c.champion" class="champ">Champion</span></h3>
              <div class="types"><TypeChip v-for="t in c.types" :key="t" :type="typeKey(t)" /></div>
            </div>
          </header>
          <div v-if="c.team" class="team">
            <img v-for="j in c.team" :key="j" :src="spriteUrl(mons[j].dex)" :title="mons[j].name" alt="" />
          </div>
          <div v-if="c.best?.length || c.teams?.length" class="teams">
            <div v-if="c.best?.length" class="tm" title="The 3 that go deepest together here">
              <small class="muted">Best</small
              ><img
                v-for="j in c.best"
                :key="j"
                :src="spriteUrl(mons[j].dex, shiny)"
                :title="mons[j].name"
                :class="{ miss: missing(j) }"
                alt=""
                @click="opened = j"
              />
            </div>
            <div v-for="(t, k) in c.teams" :key="k" class="tm" title="Best teams with no Pokémon in two biomes (one run a day)">
              <small class="muted">{{ 'AB'[k] }}</small><img
                v-for="j in t"
                :key="j"
                :src="spriteUrl(mons[j].dex, shiny)"
                :title="mons[j].name"
                :class="{ miss: missing(j) }"
                alt=""
                @click="opened = j"
              />
            </div>
          </div>
          <ol>
            <li v-for="(i, r) in colRows(c)" :key="i" :class="{ missing: missing(i) }" @click="opened = i">
              <span class="rk">{{ r + 1 }}</span>
              <img :src="spriteUrl(mons[i].dex, shiny)" alt="" loading="lazy" />
              <span class="nm">{{ mons[i].name }}</span>
              <span class="pill" :style="{ color: gradeColor(letterOf(valueOf(c.grades, i))) }">{{
                Math.round(valueOf(c.grades, i))
              }}</span>
            </li>
          </ol>
        </article>
      </div>
    </section>
  </template>

  <div v-if="detail" class="backdrop" @click.self="opened = null">
    <section class="modal panel" role="dialog" :aria-label="detail.p.name">
      <header class="dhead">
        <img :src="spriteUrl(detail.p.dex, shiny)" alt="" class="dsprite" :class="{ miss: missing(opened!) }" />
        <div>
          <h2>{{ detail.p.name }}</h2>
          <div class="types"><TypeChip v-for="t in detail.p.types" :key="t" :type="typeKey(t)" /></div>
          <div class="dtabs">
            <span v-for="t in detail.tabs" :key="t.f" class="dtab"
              >{{ REF_LABELS[t.f] }} <b :style="{ color: gradeColor(letterOf(t.v)) }">{{ Math.round(t.v) }}</b></span
            >
          </div>
        </div>
        <button class="btn close" aria-label="Close" @click="opened = null">✕</button>
      </header>
      <div class="dbody">
        <div v-for="g in detail.groups" :key="g.title" class="dgrp">
          <h4>{{ g.title }}</h4>
          <div class="drow dh muted"><span>Fight</span><span>OFF</span><span>DEF</span><span>Score</span></div>
          <div v-for="x in g.rows" :key="x.label" class="drow">
            <span
              >{{ x.label }} <small v-if="x.extra" class="muted">{{ x.extra }}</small></span
            >
            <span class="muted">{{ x.o != null ? Math.round(x.o) : '–' }}</span>
            <span class="muted">{{ x.d != null ? Math.round(x.d) : '–' }}</span>
            <b :style="{ color: gradeColor(letterOf(x.v)) }">{{ Math.round(x.v) }}</b>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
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
.seg {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.shiny {
  margin-left: auto;
}
.grow {
  flex: 1;
  min-width: 200px;
}
.note {
  margin: 0;
  font-size: var(--fs-sm);
  line-height: 1.3;
}
.note a {
  color: var(--yellow);
  text-decoration: underline;
}
code {
  background: var(--sunken);
  padding: 0 6px;
  border-radius: var(--r-xs);
  font-family: var(--font);
}
.err {
  margin: 0;
  color: #ff8a93;
}
/* Filter popover: same as the rankings page. */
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
  font-weight: 400;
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

/* Cards */
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 12px;
}
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 30px 10px 10px;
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
  width: 80px;
  height: 80px;
  object-fit: contain;
}
.card.missing {
  opacity: 0.55;
}
.card.missing img,
.miss {
  filter: grayscale(1) brightness(0.5);
}
.pos {
  position: absolute;
  top: 6px;
  left: 8px;
  font-size: var(--fs-caption);
  color: var(--muted);
}
.grade {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 0 7px;
  border-radius: var(--r-xs);
  color: var(--ink);
  font-size: var(--fs-sm);
  line-height: 22px;
  box-shadow: inset 0 -2px rgba(0, 0, 0, 0.2);
}
.name {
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
.gauges {
  display: grid;
  grid-template-columns: auto 1fr 28px;
  gap: 3px 6px;
  align-items: center;
  width: 100%;
  margin-top: 2px;
  font-size: var(--fs-micro);
}
.gauges .bar {
  height: 10px;
}
.gl {
  color: var(--muted);
}
.gv {
  text-align: right;
}
.more {
  align-self: center;
}

/* Per-fight columns */
.cols {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(250px, 1fr);
  gap: 14px;
  overflow-x: auto;
}
.col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 2px solid var(--line);
  border-radius: var(--r-md);
  background: var(--panel-2);
}
.col header {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 52px;
}
.col h3 {
  margin: 0 0 4px;
  font-size: var(--fs-title-sm);
}
.col .types {
  justify-content: flex-start;
}
.csprite {
  width: 52px;
  height: 52px;
  object-fit: contain;
}
.champ {
  padding: 0 5px;
  border-radius: var(--r-xs);
  background: var(--yellow);
  color: var(--ink);
  font-family: var(--font);
  font-size: var(--fs-micro);
  vertical-align: middle;
}
.team,
.tm {
  display: flex;
  gap: 2px;
  align-items: center;
}
.team img,
.tm img {
  width: 34px;
  height: 34px;
  object-fit: contain;
  cursor: pointer;
}
.teams {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tm small {
  width: 34px;
}
.col ol {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 520px;
  overflow-y: auto;
}
.col li {
  display: grid;
  grid-template-columns: 22px 28px 1fr auto;
  gap: 6px;
  align-items: center;
  padding: 1px 4px;
  border-radius: var(--r-xs);
  cursor: pointer;
}
.col li:hover {
  background: var(--panel-3);
}
.col li.missing {
  opacity: 0.5;
}
.col li.missing img {
  filter: grayscale(1) brightness(0.6);
}
.col li img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.rk {
  color: var(--muted);
  font-size: var(--fs-caption);
  text-align: right;
}
.nm {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Detail modal */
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
  width: min(900px, 100%);
  max-height: calc(100vh - 48px);
  overflow: hidden;
  box-shadow: 0 8px 0 rgba(0, 0, 0, 0.5);
}
.dhead {
  flex: none;
  display: flex;
  gap: 16px;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 2px solid var(--line);
  background: var(--panel-2);
}
.dhead h2 {
  margin: 0 0 6px;
  font-size: 34px;
  line-height: 1;
}
.dhead .types {
  justify-content: flex-start;
}
.dsprite {
  width: 96px;
  height: 96px;
  object-fit: contain;
}
.dtabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-top: 8px;
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.close {
  margin-left: auto;
  align-self: flex-start;
  width: 40px;
  padding: 0;
}
.dbody {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 16px 16px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px 24px;
  align-items: start;
}
.dgrp h4 {
  margin: 10px 0 4px;
  font-weight: 400;
  font-size: var(--fs-caption);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
}
.drow {
  display: grid;
  grid-template-columns: 1fr 40px 40px 48px;
  gap: 6px;
  padding: 1px 0;
  border-bottom: 1px solid var(--line);
}
.drow > :nth-child(n + 2) {
  text-align: right;
}
.dh {
  font-size: var(--fs-caption);
}
@media (max-width: 800px) {
  .dbody {
    grid-template-columns: 1fr;
  }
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
