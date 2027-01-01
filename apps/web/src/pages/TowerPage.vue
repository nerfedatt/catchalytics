<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import {
  allSpecies,
  battleStats,
  towerClimbers,
  towerLevel,
  towerRanks,
  towerShinyMults,
  towerStrength,
  towerWeek,
  type Species,
  type StatContext,
} from '@pokecatch/core';
import CheckBox from '../components/CheckBox.vue';
import FlavorText from '../components/FlavorText.vue';
import PixelSelect from '../components/PixelSelect.vue';
import PlaceIcon from '../components/PlaceIcon.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import TypeChip from '../components/TypeChip.vue';
import { liveClimb } from '../composables/extension.ts';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { POOL_SIZE, runJobs } from '../composables/pool.ts';
import { qBool, qEnum, useQueryState } from '../composables/queryState.ts';
import { useShinyBonus } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates, type OwnedMon } from '../composables/sim.ts';
import { monLabel, useUpgrades, type TasteUp } from '../composables/upgrades.ts';
import { roman, type PixelOption } from '../ui.ts';
import type { WireCandidate } from '../workers/simTypes.ts';

const { data } = useGameData();
const { save } = useSave();
const { all } = useCandidates(data, 1);
const { bestCopies, rankUpTo, rankUpMax, levelCost, tasteUpOf, evolutionsOf, fullUps, overall } = useUpgrades(data, all);
const rules = computed(() => data.value?.rules.tower ?? null);

/** Who the game sends: the PC and Underground expeditions, not the Day Care. */
const climbs = (x: OwnedMon) => x.where === 'pc' || x.where === 'underground';
const box = computed(() => all.value.filter(climbs));
const statsOf = (sp: Species, ctx: StatContext) => battleStats(sp.stats, ctx, data.value!.rules.rankStat);
/** One copy per species, the strongest; `ready` ones can still fight once foes are Lv100. */
const climbers = computed(() => {
  const d = data.value,
    r = rules.value;
  if (!d || !r) return null;
  const list = towerClimbers(
    d,
    box.value.map((x) => ({ f: { sp: x.sp, stats: statsOf(x.sp, x.wire.ctx) }, level: x.mon.level })),
  );
  return { total: list.length, ready: list.filter((c) => c.level >= r.LEVEL_MAX - r.MARGIN).length };
});

// ---------------------------------------------------------------- This week
const climb = computed(() => liveClimb(data.value));
const stages = computed(() => climb.value ?? []);
const best = computed(() => (save.value?.tower?.best?.week === towerWeek() ? (save.value.tower.best.floor ?? 0) : 0));
const top = computed(() => save.value?.tower?.top ?? 0);

// ---------------------------------------------------------------- Estimate
const RUNS = 60;
const ends = shallowRef<number[] | null>(null);
const error = ref('');
const at = (q: number) => ends.value![Math.min(RUNS - 1, Math.floor(q * RUNS))];
const estimate = computed(() => (ends.value ? { median: at(0.5), low: at(0.25), high: at(0.75) } : null));
/** Share of the simulated runs that clear a floor. */
const cleared = (floor: number) => (ends.value ? ends.value.filter((e) => e >= floor).length / RUNS : null);

const STEP = computed(() => rules.value?.THEME_FLOORS ?? 10);
/** Ten floors a row: the types, the last floor's foes (its boss) and how often you get past it. */
const rows = computed(() => {
  const d = data.value;
  if (!d || !rules.value) return [];
  const step = STEP.value;
  const last = Math.max(90, Math.ceil(((ends.value?.at(-1) ?? 0) + 1) / step) * step, Math.ceil(top.value / step) * step);
  return Array.from({ length: last / step }, (_, i) => {
    const from = i * step + 1,
      to = (i + 1) * step;
    const { ranks, statMult } = towerRanks(d, to);
    return {
      from,
      to,
      types: stages.value.find((s) => s.from <= from && s.to >= to)?.types ?? null,
      level: towerLevel(d, to),
      ranks: ranks.some(Boolean) ? ranks.map((r) => (r ? roman(r) : '–')).join(' ') : '',
      mult: statMult > 1 ? `×${statMult.toFixed(1)} stats` : '',
      shiny: towerShinyMults(d, to).filter((m) => m > 1).length,
      clear: cleared(to),
    };
  });
});

// ---------------------------------------------------------------- Upgrades
type Kind = 'full' | 'rank' | 'level' | 'taste' | 'evolve' | 'daycare';
const KINDS: { key: Kind; label: string; icon: string }[] = [
  { key: 'full', label: 'Full upgrade', icon: '🚀' },
  { key: 'rank', label: 'Rank up', icon: '⭐' },
  { key: 'level', label: 'Level up', icon: '🍬' },
  { key: 'taste', label: 'Taste', icon: '🍡' },
  { key: 'evolve', label: 'Evolve', icon: '🧬' },
  { key: 'daycare', label: 'Take back', icon: '🥚' },
];
const kindOf = (k: Kind) => KINDS.find((x) => x.key === k)!;
interface Upgrade {
  key: string;
  kind: Kind;
  x: OwnedMon;
  /** What it becomes. */
  sp: Species;
  ctx: StatContext;
  what: string;
  cost?: string;
  note?: string;
  taste?: TasteUp;
  /** False when gems are missing. */
  payable: boolean;
}
/** Candidates tried per kind, strongest first: the rest would hardly be sent out. */
const PER_KIND = 50;
/** More rank-ups: a rare Pokémon your gems take to rank III can gain more than a common one at rank V. */
const PER_RANK = 120;
const candidates = computed<Upgrade[]>(() => {
  const d = data.value,
    r = rules.value;
  if (!d || !r || !overall.value) return [];
  const fights = (level: number) => level >= r.LEVEL_MAX - r.MARGIN;
  // The strongest copies of each species in the box now: only one climbs, so an upgrade that stays behind another copy is no use.
  const copies = new Map<number, { uid: string; s: number }[]>();
  for (const x of box.value) {
    const list = copies.get(x.sp.id) ?? [];
    list.push({ uid: x.mon.uid, s: towerStrength(statsOf(x.sp, x.wire.ctx)) });
    copies.set(x.sp.id, list);
  }
  const strongest = (list: Upgrade[], n = PER_KIND) =>
    list
      .map((u) => ({ u, s: towerStrength(statsOf(u.sp, u.ctx)) }))
      .filter(({ u, s }) => !copies.get(u.sp.id)?.some((c) => c.uid !== u.x.mon.uid && c.s >= s))
      .sort((a, b) => b.s - a.s)
      .slice(0, n)
      .map(({ u }) => u);
  const mine = bestCopies.value.filter(climbs);
  const up = (kind: Kind, x: OwnedMon, o: Partial<Upgrade> & Pick<Upgrade, 'ctx' | 'what'>): Upgrade => ({
    key: `${kind}:${x.mon.uid}:${o.sp?.id ?? ''}:${o.ctx.rank ?? 0}`,
    kind,
    x,
    sp: x.sp,
    payable: true,
    ...o,
  });
  // As far as your gems go, and all the way to the top rank when they don't reach it.
  const ranks = mine.flatMap((x) =>
    [rankUpMax(x), rankUpTo(x, d.rules.rankMax)].flatMap((k, i, [paid]) =>
      k && (i === 0 || k.ctx.rank !== paid?.ctx.rank)
        ? [up('rank', x, { ctx: k.ctx, what: `→ R${roman(k.ctx.rank)}`, cost: k.cost, note: k.note, payable: i === 0 })]
        : [],
    ),
  );
  return [
    ...strongest(
      ranks.filter((u) => u.payable),
      PER_RANK,
    ),
    ...strongest(
      ranks.filter((u) => !u.payable),
      PER_RANK,
    ),
    ...strongest(
      mine
        .filter((x) => x.mon.level < 100 && x.mon.level >= 20)
        .map((x) => up('level', x, { ctx: { ...x.wire.ctx, level: 100 }, what: '→ Lv100', cost: levelCost(x) })),
    ),
    // Tastes are slow to weigh: only the strongest copies.
    ...strongest(mine.filter((x) => fights(x.mon.level)).map((x) => up('taste', x, { ctx: x.wire.ctx, what: '' }))).flatMap((u) => {
      const t = tasteUpOf(u.x);
      return t ? [{ ...u, ctx: t.ctx, taste: t }] : [];
    }),
    ...strongest(
      mine
        .filter((x) => fights(x.mon.level))
        .flatMap(evolutionsOf)
        .filter((e) => e.ready)
        .map((e) => up('evolve', e.x, { sp: e.to, ctx: e.x.wire.ctx, what: `→ ${e.to.name}`, cost: e.how || 'Ready' })),
    ),
    ...strongest(
      all.value
        .filter((x) => x.where === 'daycare' && fights(x.mon.level))
        .map((x) => up('daycare', x, { ctx: x.wire.ctx, what: '', cost: 'Take it back from the Day Care before you climb' })),
    ),
    ...strongest(
      fullUps.value
        .filter((u) => !u.done)
        .map((u) =>
          up('full', u.x, {
            sp: u.to,
            ctx: u.ctx,
            what: u.to.id === u.x.sp.id ? '' : `→ ${u.to.name}`,
            cost: u.steps.join(' · '),
            note: [u.wait, u.hint, climbs(u.x) ? '' : 'Take it back from the Day Care before you climb'].filter(Boolean).join('. '),
            payable: u.payable,
          }),
        ),
      PER_RANK,
    ),
  ];
});
/** Floors gained by each upgrade, by key. */
const gains = shallowRef<Map<string, number> | null>(null);
const kind = ref<'' | Kind>('');
const allRanks = ref(false);
useQueryState({
  kind: qEnum(kind, '', ['', 'full', 'rank', 'level', 'taste', 'evolve', 'daycare'] as const),
  nogems: qBool(allRanks),
});
const PAGE = 40;
const shown = ref(PAGE);
watch([kind, allRanks], () => (shown.value = PAGE));
/** Under this, an upgrade changes nothing you'd notice. */
const MIN_GAIN = 0.02;
const useful = computed(() => {
  const found = candidates.value
    .map((u) => ({ ...u, gain: gains.value?.get(u.key) ?? 0 }))
    .filter((u) => u.gain >= MIN_GAIN && (u.payable || u.kind === 'full' || allRanks.value));
  // One rank-up a Pokémon: with the box ticked, the top rank instead of the one your gems reach.
  const toTop = new Set(found.filter((u) => u.kind === 'rank' && !u.payable).map((u) => u.x.mon.uid));
  return found.filter((u) => u.kind !== 'rank' || !u.payable || !toTop.has(u.x.mon.uid)).sort((a, b) => b.gain - a.gain);
});
/** Every single step together, or one kind. Full upgrades take many steps, so they only compare with each other. */
const ofKind = (k: '' | Kind) => useful.value.filter((u) => (k ? u.kind === k : u.kind !== 'full'));
const kinds = computed<PixelOption<'' | Kind>[]>(() => [
  { value: '', label: `All single steps · ${ofKind('').length}` },
  ...KINDS.map((k) => ({ k, n: ofKind(k.key).length }))
    .filter(({ k, n }) => n || k.key === kind.value)
    .map(({ k, n }) => ({ value: k.key, label: `${k.icon} ${k.label} · ${n}` })),
]);
const matches = computed(() => ofKind(kind.value));
const list = computed(() => matches.value.slice(0, shown.value));

// ---------------------------------------------------------------- Runs
let runId = 0;
async function run() {
  const d = data.value;
  const id = ++runId;
  ends.value = null;
  gains.value = null;
  error.value = '';
  if (!d || !rules.value || !box.value.length) return;
  const wires = box.value.map((x) => x.wire);
  const st = stages.value;
  const ups = candidates.value;
  const slices = Math.min(12, Math.max(1, POOL_SIZE));
  try {
    const runs = runJobs(
      d,
      Array.from({ length: slices }, (_, i) => ({
        kind: 'towerRuns' as const,
        box: wires,
        stages: st,
        r0: Math.floor((i * RUNS) / slices),
        r1: Math.floor(((i + 1) * RUNS) / slices),
      })),
    );
    // Dealt out like cards, so every thread gets its share of each kind.
    const hands = Array.from({ length: slices }, (_, i) => ups.filter((_u, j) => j % slices === i)).filter((h) => h.length);
    const gained = runJobs(
      d,
      hands.map((h) => ({
        kind: 'towerGains' as const,
        box: wires,
        stages: st,
        ups: h.map((u): WireCandidate => ({ ...u.x.wire, id: u.sp.id, ctx: u.ctx })),
      })),
    );
    const floors = (await runs).flat().sort((a, b) => a - b);
    if (id !== runId) {
      void gained.catch(() => {});
      return;
    }
    ends.value = floors;
    const res = await gained;
    if (id === runId) gains.value = new Map(hands.flatMap((h, i) => h.map((u, j) => [u.key, res[i][j]] as const)));
  } catch (e) {
    if (id === runId) error.value = (e as Error).message;
  }
}
watch([candidates, () => JSON.stringify(stages.value)], run, { immediate: true });

// ---------------------------------------------------------------- Detail card
const bonus = useShinyBonus(data);
const opened = ref<{ id: number; shiny: boolean } | null>(null);
const openSpecies = (id: number, shiny: boolean) => (opened.value = { id, shiny });
const openedSpecies = computed(() =>
  data.value && opened.value ? allSpecies(data.value).find((s) => s.id === opened.value!.id) : undefined,
);
const openedMon = computed(() => {
  const o = opened.value;
  return (o && bestCopies.value.find((x) => x.mon.id === o.id && !!x.mon.shiny === o.shiny)?.mon) || null;
});
</script>

<template>
  <section class="panel">
    <div class="panel-head blue">🗼 Battle Tower <span class="aside">How far your box can climb this week</span></div>
    <div class="panel-body">
      <p v-if="!save" class="muted">Load your save on the Dashboard to see how far you can climb.</p>
      <p v-else-if="data && !rules" class="muted">This copy of the game data has no Battle Tower rules yet.</p>
      <template v-else>
        <p v-if="error" class="bad">{{ error }}</p>
        <div class="tiles">
          <div class="tile">
            <small class="muted">Your box can reach</small>
            <template v-if="estimate">
              <b>≈ Floor {{ estimate.median }}</b>
              <small class="muted">half of {{ RUNS }} simulated runs end on floors {{ estimate.low }}–{{ estimate.high }}</small>
            </template>
            <b v-else-if="!error" class="muted">Simulating…</b>
          </div>
          <div class="tile">
            <small class="muted">Your best this week</small>
            <b>{{ best ? `Floor ${best}` : 'Not climbed yet' }}</b>
            <small v-if="top" class="muted">all time: floor {{ top }}</small>
          </div>
          <div v-if="climbers && rules" class="tile">
            <small class="muted">Who climbs</small>
            <b>{{ climbers.ready }} Pokémon at Lv{{ rules.LEVEL_MAX - rules.MARGIN }}+</b>
            <small class="muted">of {{ climbers.total }} species: lower levels sit out once foes are Lv{{ rules.LEVEL_MAX }}</small>
          </div>
        </div>
        <p class="muted note">
          The game sends your strongest copy of each species, 6 at a time, with no heal between floors. Pokémon on an Underground expedition
          climb too; the ones in the Day Care don't. Our runs are all 1v1 (the game makes some fights 2v2), so take the floor as a guide.
        </p>
      </template>
    </div>
  </section>

  <template v-if="save && rules">
    <section class="panel">
      <div class="panel-head orange">
        📋 This week's climb <span class="aside">{{ climb ? 'types from the game' : 'types unknown' }}</span>
      </div>
      <div class="panel-body">
        <p v-if="!climb" class="muted">
          The types aren't in your save. With the browser extension, open the Battle Tower once this week and they show here. Until then
          every pair of types counts as equally likely.
        </p>
        <div class="climb">
          <div v-for="r in rows" :key="r.from" class="stage" :class="{ past: best >= r.to }">
            <span class="fl">{{ r.from }}–{{ r.to }}</span>
            <span class="types">
              <template v-if="r.types"><TypeChip v-for="t in r.types" :key="t" :type="t" /></template>
              <small v-else class="muted">{{ climb ? 'Types drawn again' : 'Any types' }}</small>
            </span>
            <small class="foes" title="The boss's three foes: level, ranks, extra strength"
              >Boss Lv{{ r.level }}<template v-if="r.ranks"> · {{ r.ranks }}</template
              ><template v-if="r.mult"> · {{ r.mult }}</template
              ><template v-if="r.shiny">
                · <span class="gold" title="Shiny foes: +15% stats">✦{{ r.shiny }}</span></template
              ></small
            >
            <span class="bar" :title="r.clear == null ? '' : `Cleared in ${Math.round(r.clear * 100)}% of the simulated runs`"
              ><i :style="{ width: `${(r.clear ?? 0) * 100}%` }"
            /></span>
            <small class="pct">{{ r.clear == null ? '…' : `${Math.round(r.clear * 100)}%` }}</small>
          </div>
        </div>
        <p class="muted note">
          Foes never stop growing: Lv100 from floor 35, all three at rank V around floor 150–160, then +10% stats about every 8 floors with
          no cap. From floor 201 the first foe is shiny (✦), from 211 the first two and from 221 all three, each with +15% stats. The bar
          shows how many simulated runs clear the stage.
        </p>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head green">💪 Best power-ups for the Tower <span class="aside">floors gained by each one alone</span></div>
      <div class="panel-body">
        <div class="filters">
          <PixelSelect v-model="kind" :options="kinds" prefix="Show:" />
          <CheckBox v-if="!kind || kind === 'rank'" v-model="allRanks">Rank-ups I don't have the gems for</CheckBox>
        </div>
        <p v-if="!gains && !error" class="muted">Weighing your upgrades…</p>
        <p v-else-if="gains && !list.length" class="muted">No upgrade here gains you floors right now.</p>
        <div v-for="u in list" :key="u.key" class="urow" :class="{ wait: !u.payable }">
          <img :src="spriteUrl(u.sp.id, !!u.x.mon.shiny)" alt="" />
          <span class="who"
            ><button type="button" class="name" title="Show its detail card" @click="openSpecies(u.x.mon.id, !!u.x.mon.shiny)">
              <span v-if="u.x.mon.shiny" class="gold">✦</span>{{ u.x.sp.name }}</button
            ><small class="muted">{{ monLabel(u.x.mon) }} {{ u.what }} <PlaceIcon :where="u.x.where" /></small
          ></span>
          <span class="gain">+{{ u.gain.toFixed(2) }}<small class="muted"> floors</small></span>
          <span class="kind">{{ kindOf(u.kind).icon }} {{ kindOf(u.kind).label }}</span>
          <span v-if="u.taste" class="cost">
            <span v-if="u.taste.step === 'feed'"
              >Feed {{ u.taste.blocks }} <FlavorText :stat="u.taste.to.like" /> block{{ u.taste.blocks > 1 ? 's' : '' }}
              <span class="muted">(have {{ u.taste.have }})</span></span
            >
            <span v-else
              >{{ u.taste.step === 'roll' ? 'Roll' : 'Reroll' }} until it hates <FlavorText :stat="u.taste.to.hate" />, then ≈16–25
              <FlavorText :stat="u.taste.to.like" /> blocks</span
            >
            <small v-if="u.taste.step !== 'feed'" class="muted"
              >have {{ u.taste.rainbow }} rainbow, {{ u.taste.have }} <FlavorText :stat="u.taste.to.like"
            /></small>
          </span>
          <span v-else class="cost"
            >{{ u.cost }}<small v-if="u.note" class="muted">{{ u.note }}</small></span
          >
        </div>
        <button v-if="matches.length > shown" type="button" class="btn" @click="shown += PAGE">
          Show more ({{ matches.length - shown }} left)
        </button>
        <p class="muted note">
          Gains come from the same climb without the luck, so they compare well with each other; doing several adds up to a little less than
          the sum. Rank-ups go as high as your gems allow (tick the box to see rank V for all). A rank-up counts once the Pokémon is back at
          Lv100: until then it's out of the climb. Full upgrade counts everything at once: evolution or Mega, Lv100, rank V and the best
          taste.
        </p>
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
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
  gap: 10px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 2px solid var(--line);
  background: var(--panel-2);
}
.tile b {
  font-weight: 400;
  font-size: var(--fs-title-sm);
}
.note {
  margin: 10px 0 0;
  font-size: var(--fs-caption);
  line-height: 1.3;
}
.bad {
  color: #ff7a7a;
}
.stage {
  display: grid;
  grid-template-columns: 80px minmax(150px, 1fr) minmax(190px, 1.2fr) minmax(60px, 1fr) 48px;
  gap: 10px;
  align-items: center;
  padding: 5px 0;
  border-bottom: 1px solid var(--line);
}
.stage.past .fl {
  color: var(--green);
}
.types {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.bar {
  height: 12px;
  border-radius: var(--r-xs);
  background: var(--sunken);
  border: 2px solid var(--line);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #17733a, #b8f53a);
}
.pct {
  text-align: right;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}
.urow {
  display: grid;
  grid-template-columns: 40px minmax(160px, 1.2fr) 110px 120px 1.8fr;
  gap: 10px;
  align-items: center;
  padding: 4px 0;
  border-bottom: 1px solid var(--line);
}
.urow.wait {
  opacity: 0.6;
}
.urow img:first-child {
  width: 40px;
  height: 40px;
  object-fit: contain;
}
.who,
.cost {
  display: flex;
  flex-direction: column;
}
.gain {
  color: var(--green);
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
@media (max-width: 700px) {
  .stage {
    grid-template-columns: 64px 1fr 48px;
  }
  .stage .foes {
    grid-column: 2 / -1;
    grid-row: 2;
  }
  .stage .bar {
    display: none;
  }
  .urow {
    grid-template-columns: 40px 1fr auto;
  }
  .urow .kind {
    grid-column: 2;
    grid-row: 2;
  }
  .urow .cost {
    grid-column: 2 / -1;
  }
}
</style>
