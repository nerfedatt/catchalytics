<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  REGIONS,
  STAT_KEYS,
  battleStats,
  effectiveness,
  gameMove,
  letter,
  statContextOf,
  type RegionKey,
  type SaveMon,
  type Species,
  type StatContext,
} from '@pokecatch/core';
import { artUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { allGrades, GENERIC_SHINY_BONUS } from '../composables/rankings.ts';
import { gradeColor, roman, STAT_GRADIENTS, STAT_LABELS, TIER_GLOW } from '../ui.ts';
import FamilyTree from './FamilyTree.vue';
import TypeChip from './TypeChip.vue';

const props = defineProps<{
  species: Species;
  shiny: boolean;
  mine: SaveMon | null;
  bonus: Record<RegionKey, number> | null;
  /** Matchup to open the breakdown on. */
  matchupKey: string;
  /** Whether you own a species (current normal/shiny mode), for the family section. */
  isOwned?: (id: number) => boolean;
}>();
const emit = defineEmits<{ close: []; open: [id: number] }>();
const { data } = useGameData();
const d = computed(() => data.value!);

const tier = computed(() => d.value.tiers[props.species.tier]);
const region = computed(() => REGIONS.find((r) => r.key === props.species.region)!);
// The tier chip already says "Legendary" for legends; this one only shows when it adds something (e.g. Mythical).
const legendTag = computed(() => (props.species.mythical ? 'Mythical' : props.species.legendary ? 'Legendary' : null));
const shinyBonus = computed(() => (props.shiny ? (props.bonus?.[props.species.region] ?? GENERIC_SHINY_BONUS) : 0));
const ctx = computed<StatContext>(() => ({ level: 100, rank: 0, shinyBonus: shinyBonus.value }));
const mineCtx = computed(() => (props.mine && props.bonus ? statContextOf(props.mine, props.bonus) : null));

const grades = computed(() => allGrades(d.value, props.species, ctx.value, mineCtx.value));
/** Groups whose rows are sorted by grade (best first) instead of the game's order. */
const sortedGroups = ref(new Set<string>());
const toggleSort = (g: string) => {
  const s = new Set(sortedGroups.value);
  if (!s.delete(g)) s.add(g);
  sortedGroups.value = s;
};
const groups = computed(() =>
  (
    [
      ['general', 'General'],
      ['underground', 'Underground'],
      ['bloc', 'Pokéblock Boss'],
    ] as const
  ).map(([g, label]) => {
    const rows = grades.value.filter((x) => x.matchup.group === g);
    const sorted = sortedGroups.value.has(g);
    return { key: g, label, sorted, rows: sorted ? [...rows].sort((a, b) => b.grade - a.grade) : rows };
  }),
);
const selected = ref(props.matchupKey);
const sel = computed(() => grades.value.find((g) => g.matchup.key === selected.value) ?? grades.value[0]);

const base = computed(() => props.species.stats);
const statsR0 = computed(() => battleStats(base.value, ctx.value, d.value.rules.rankStat));
const statsMine = computed(() => (mineCtx.value ? battleStats(base.value, mineCtx.value, d.value.rules.rankStat) : null));
const mainMove = computed(() => gameMove(d.value, props.species, 100));
const myMove = computed(() => (props.mine ? gameMove(d.value, props.species, props.mine.level) : null));
const move = (k: string | null) => (k ? d.value.moves[k] : null);
/** Every move it learns that the game uses in battle (runtime learnset, pre-evolution moves included), by level. */
const moves = computed(() =>
  [...props.species.learn, ...(props.species.learnStatus ?? [])]
    .map(([lv, k]) => ({ lv, k, m: d.value.moves[k] }))
    .filter((x) => x.m)
    .sort((a, b) => a.lv - b.lv || a.m.name.localeCompare(b.m.name)),
);
/** Duel matchups (Underground): every guard, then the hardest wild foes. */
const duels = computed(() => {
  const list = (sel.value.mine ?? sel.value).detail.perFoe;
  if (!list.length || list[0].foeId == null) return null;
  // Hardest first: the foe KOs me fastest relative to how fast I KO it (statuses included).
  const edge = (f: { kill?: number; die?: number }) => Math.log((f.die ?? 1) / (f.kill ?? 1));
  const byTn = (a: { kill?: number; die?: number }, b: { kill?: number; die?: number }) => edge(a) - edge(b);
  return [
    ...list.filter((f) => f.guard).sort(byTn),
    ...list
      .filter((f) => !f.guard)
      .sort(byTn)
      .slice(0, 10),
  ];
});
const FX_TAGS: Record<string, string> = {
  burn: 'BRN',
  poison: 'PSN',
  paralysis: 'PAR',
  sleep: 'SLP',
  freeze: 'FRZ',
  confusion: 'CNF',
  tri: 'TRI',
};
const FX_NAMES: Record<string, string> = { tri: 'burn, paralysis or freeze' };
const spName = (id: number) => d.value.species.find((s) => s.id === id)?.name ?? String(id);
/** Stat bars run to 180 base; the gradient spans the whole track, so only high stats reach its light end. */
const STAT_MAX = 180;
const barStyle = (k: string, n: number) => {
  const w = Math.max(2, Math.min(100, (100 * n) / STAT_MAX));
  const [a, b] = STAT_GRADIENTS[k];
  return { width: `${w}%`, background: `linear-gradient(90deg, ${a}, ${b}) 0 0 / ${(100 * 100) / w}% 100%` };
};
const artFailed = ref(false);
watch(
  () => [props.species.id, props.shiny],
  () => (artFailed.value = false),
);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

const tasteText = computed(() => {
  const t = props.mine?.taste;
  if (!t?.h) return null;
  const up = Object.entries(t.up ?? {})
    .filter(([, lv]) => lv)
    .map(([k, lv]) => `${STAT_LABELS[k]} Lv ${lv}`);
  return { hates: STAT_LABELS[t.h], likes: up.join(', ') };
});

const glow = computed(() => {
  const key = tier.value?.key ?? 'common';
  const [a, r] = TIER_GLOW[key] ?? [42, 80];
  return `radial-gradient(circle at 0 100%, color-mix(in srgb, ${tier.value?.color} ${a}%, transparent) 0, transparent ${r}%)`;
});

const onKey = (e: KeyboardEvent) => e.key === 'Escape' && emit('close');
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <section class="modal panel" role="dialog" :aria-label="species.name">
      <header class="head" :style="{ background: `${glow}, var(--panel-2)` }">
        <div class="art" :class="{ missing: !mine }">
          <img
            :key="`${species.id}-${shiny}`"
            :src="artFailed ? spriteUrl(species.id, shiny) : artUrl(species.id, shiny)"
            :alt="species.name"
            @error="artFailed = true"
          />
        </div>
        <div class="id">
          <small class="muted">No. {{ species.id }}</small>
          <h2>
            <span v-if="shiny" class="gold">✦</span> {{ species.name }}
            <span v-if="mine?.rank" class="rank">{{ roman(mine.rank) }}</span>
          </h2>
          <div class="tags">
            <TypeChip v-for="t in species.types" :key="t" :type="t" />
            <span class="tag" :style="{ '--c': tier?.color }">{{ tier?.label }}</span>
            <span class="tag" :style="{ '--c': region.color }">{{ region.name }}</span>
            <span v-if="legendTag && legendTag !== tier?.label" class="tag" style="--c: #f5c518">{{ legendTag }}</span>
          </div>
        </div>
        <FamilyTree class="fam" :species-id="species.id" :shiny="shiny" :is-owned="isOwned" @open="emit('open', $event)" />
        <button class="btn close" aria-label="Close" @click="emit('close')">✕</button>
      </header>

      <div class="body">
        <div class="col">
          <h3>
            Stats <small class="muted">base · Lv100 R0<template v-if="statsMine"> · yours</template></small>
          </h3>
          <div v-for="k in STAT_KEYS" :key="k" class="stat">
            <span class="lbl">{{ STAT_LABELS[k] }}</span>
            <b>{{ base[k] }}</b>
            <div class="bar sbar"><span :style="barStyle(k, base[k])" /></div>
            <span class="num muted">{{ statsR0[k] }}</span>
            <span v-if="statsMine" class="num mine">{{ statsMine[k] }}</span>
          </div>
          <p class="muted bst">Total {{ species.bst }}</p>

          <template v-if="mine">
            <h3>Your copy</h3>
            <p class="mine-line">
              Lv {{ mine.level }} · Rank {{ roman(mine.rank) || '0' }}
              <template v-if="mine.shiny"> · Shiny +{{ Math.round((bonus?.[species.region] ?? 0) * 100) }}%</template>
            </p>
            <p v-if="tasteText" class="mine-line">
              Hates <b class="bad">{{ tasteText.hates }}</b><template v-if="tasteText.likes">
                · Likes <b class="good">{{ tasteText.likes }}</b></template
              >
            </p>
          </template>
          <p v-else class="muted">You don't own this one{{ shiny ? ' as a shiny' : '' }}.</p>

          <h3>
            Moves <small class="muted">{{ moves.length }} · main at Lv100<template v-if="mine"> · yours</template></small>
          </h3>
          <div class="moves scroll">
            <div class="mvrow mhead muted"><span>Lv</span><span>Move</span><span>Pow</span><span>Acc</span><span>Cat</span></div>
            <div
              v-for="x in moves"
              :key="x.k"
              class="mvrow"
              :class="{ main: x.k === mainMove, yours: mine && x.k === myMove, locked: mine && x.lv > mine.level }"
            >
              <span class="muted">{{ x.lv || '–' }}</span>
              <span class="mvname"
                ><TypeChip :type="x.m.type" /><span>{{ x.m.name }}</span
                ><span v-if="x.m.fx" class="fx" :title="`${x.m.fx[1]}% ${FX_NAMES[x.m.fx[0]] ?? x.m.fx[0]}`">{{
                  FX_TAGS[x.m.fx[0]] ?? x.m.fx[0]
                }}</span
                ><span v-if="x.k === mainMove" class="mtag">Main</span
                ><span v-if="mine && x.k === myMove && myMove !== mainMove" class="mtag yours">Yours</span></span
              >
              <span>{{ x.m.power || '–' }}</span>
              <span>{{ x.m.acc }}%</span>
              <span class="muted">{{ x.m.cat === 'phys' ? 'Phys' : x.m.cat === 'spec' ? 'Spec' : 'Stat' }}</span>
            </div>
            <p v-if="!moves.length" class="muted">None</p>
          </div>
        </div>

        <div class="col">
          <h3>Grades <small class="muted">species · yours · move</small></h3>
          <div v-for="g in groups" :key="g.label" class="grp" :class="{ fill: g.key === 'bloc' }">
            <h4>
              {{ g.label }}
              <button
                v-if="g.key !== 'general'"
                class="sortbtn"
                :class="{ on: g.sorted }"
                :title="g.sorted ? 'Sorted by grade, best first. Click for the game order.' : 'Sort by grade, best first'"
                @click="toggleSort(g.key)"
              >
                {{ g.sorted ? 'Grade ↓' : 'Sort' }}
              </button>
            </h4>
            <div class="rows" :class="{ scroll: g.key === 'bloc' }">
              <button
                v-for="x in g.rows"
                :key="x.matchup.key"
                class="mrow"
                :class="{ on: x.matchup.key === selected }"
                @click="selected = x.matchup.key"
              >
                <span class="mname">{{ x.matchup.label }}</span>
                <span class="g" :style="{ color: gradeColor(letter(x.grade)) }">{{ letter(x.grade) }} {{ Math.round(x.grade) }}</span>
                <span class="g mine">{{ x.mine ? Math.round(x.mine.grade) : '–' }}</span>
                <span class="mv muted">{{ move(x.detail.bestMove)?.name ?? '–' }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="col">
          <h3>{{ sel.matchup.label }} <small class="muted">per opponent</small></h3>
          <div v-if="duels" class="foes scroll">
            <div class="drow fhead muted"><span>Opponent</span><span>Your move</span><span>KO in</span><span>Faints in</span></div>
            <div v-for="(f, i) in duels" :key="i" class="drow" :class="{ lost: (f.die ?? 0) < (f.kill ?? 0) }">
              <span class="dfoe"
                ><img :src="spriteUrl(f.foeId!)" alt="" /><span>{{ spName(f.foeId!) }}</span
                ><b v-if="f.guard" class="gbadge">Guard</b></span
              >
              <span>{{ move(f.move)?.name ?? '–' }}</span>
              <span>{{ f.kill! >= 1000 ? '∞' : f.kill!.toFixed(1) }}</span>
              <span>{{ f.die! >= 1000 ? '∞' : f.die!.toFixed(1) }}</span>
            </div>
          </div>
          <div v-else class="foes scroll">
            <div class="frow fhead muted"><span>Opponent</span><span>Move</span><span>×</span><span>Hit</span><span>Lasts</span></div>
            <div v-for="(f, i) in (sel.mine ?? sel).detail.perFoe" :key="i" class="frow">
              <span class="ftypes"><TypeChip v-for="t in f.foe" :key="t" :type="t" /></span>
              <span>{{ move(f.move)?.name ?? '–' }}</span>
              <span>{{ f.move ? effectiveness(d.typeChart, move(f.move)!.type, f.foe) : 0 }}</span>
              <span>{{ fmt((f.hit ?? 0) / 100) }}</span>
              <span>{{ (f.bulk ?? 0).toFixed(1) }}</span>
            </div>
          </div>
          <p v-if="duels" class="muted note">
            {{ sel.mine ? 'Your copy' : 'Lv100, rank 0' }} at floor {{ sel.matchup.floor }}: every guard, then the 10 hardest wild foes.
            Rounds needed to KO each other from full HP, statuses included (both sides' status moves and status effects, expected value);
            red when the foe KOs first.
          </p>
          <p v-else class="muted note">
            {{ sel.mine ? 'Your copy.' : 'Lv100, rank 0.' }} Hit: expected damage value of the move the game picks against that opponent.
            Lasts: how many of its strongest attacks it takes (relative).
          </p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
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
  width: min(1240px, 100%);
  height: min(900px, calc(100vh - 48px));
  overflow: hidden;
  box-shadow: 0 8px 0 rgba(0, 0, 0, 0.5);
}
.head {
  flex: none;
  display: flex;
  gap: 18px;
  align-items: center;
  padding: 14px 18px;
  border-bottom: 2px solid var(--line);
  border-radius: calc(var(--r-md) - 2px) calc(var(--r-md) - 2px) 0 0;
}
.art {
  flex: none;
  display: grid;
  place-items: center;
  width: 150px;
  height: 120px;
}
.art img {
  max-width: 100%;
  max-height: 100%;
  min-height: 70%;
  object-fit: contain;
  image-rendering: pixelated;
}
.art.missing img {
  filter: grayscale(1) brightness(0.6);
}
/* Fixed width, so the family doesn't shift when switching between its members. */
.id {
  flex: 0 0 340px;
  min-width: 0;
}
.id h2 {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fam {
  flex: 1;
  align-items: center;
  align-self: center;
}
.id h2 {
  margin: 0 0 6px;
  font-size: 40px;
  line-height: 1;
}
.rank {
  color: var(--yellow);
  margin-left: 6px;
}
.tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
}
.tag {
  padding: 1px 8px;
  border-radius: var(--r-xs);
  font-size: var(--fs-micro);
  line-height: 18px;
  background: color-mix(in srgb, var(--c) 25%, var(--panel));
  border: 2px solid var(--c);
  color: #fff;
}
.close {
  margin-left: auto;
  align-self: flex-start;
  width: 40px;
  padding: 0;
}
.body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1.1fr 1.2fr;
  grid-template-rows: minmax(0, 1fr);
  gap: 22px;
  padding: 16px 18px 16px;
}
/* Each column fits the card; only its long list scrolls. */
.col {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  padding-right: 2px;
}
.grp {
  flex: none;
}
.grp.fill {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
h4 {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sortbtn {
  padding: 0 6px;
  border: 2px solid var(--line);
  border-radius: var(--r-xs);
  background: none;
  color: var(--muted);
  font: inherit;
  font-size: var(--fs-micro);
  line-height: 16px;
  letter-spacing: 0;
  text-transform: none;
  cursor: pointer;
}
.sortbtn:hover {
  border-color: var(--line-hover);
  color: var(--text);
}
.sortbtn.on {
  border-color: var(--yellow);
  color: var(--yellow);
}
.mhead,
.fhead {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--panel);
}
.sbar {
  position: relative;
}
/* Dividers at each quarter of the track (45 base points), drawn over the fill like the game's. */
.sbar::after {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, transparent calc(25% - 1px), rgba(10, 12, 22, 0.5) 0 25%, transparent 0),
    linear-gradient(90deg, transparent calc(50% - 1px), rgba(10, 12, 22, 0.5) 0 50%, transparent 0),
    linear-gradient(90deg, transparent calc(75% - 1px), rgba(10, 12, 22, 0.5) 0 75%, transparent 0);
  pointer-events: none;
}
h3 {
  margin: 4px 0 10px;
  font-family: var(--font-title);
  font-weight: 400;
  font-size: var(--fs-title-sm);
}
h3 small {
  font-family: var(--font);
  font-size: var(--fs-caption);
}
h4 {
  margin: 10px 0 4px;
  font-weight: 400;
  font-size: var(--fs-caption);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
}
.stat {
  display: grid;
  grid-template-columns: 34px 32px 1fr 44px 44px;
  gap: 8px;
  align-items: center;
  margin: 2px 0;
}
.stat .lbl {
  color: var(--text-2);
}
.num {
  text-align: right;
}
.num.mine,
.mine {
  color: var(--green);
}
.bst {
  margin: 6px 0 14px;
}
.moves {
  margin-top: 2px;
}
.mvrow {
  display: grid;
  grid-template-columns: 26px 1fr 34px 46px 36px;
  gap: 8px;
  align-items: center;
  padding: 2px 6px;
  border: 2px solid transparent;
  border-radius: var(--r-sm);
}
.mvrow > span:nth-child(n + 3) {
  text-align: right;
}
.mvrow:not(.mhead) {
  border-bottom-color: var(--line);
  border-radius: 0;
}
.mvrow.main {
  border: 2px solid var(--yellow);
  border-radius: var(--r-sm);
  background: color-mix(in srgb, var(--yellow) 8%, transparent);
}
.mvrow.yours:not(.main) {
  border: 2px solid var(--green);
  border-radius: var(--r-sm);
}
.mvrow.locked {
  opacity: 0.5;
}
.mhead {
  font-size: var(--fs-caption);
}
.mvname {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.mvname > span:not(.type) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fx {
  flex: none;
  padding: 0 4px;
  border-radius: var(--r-xs);
  border: 1px solid var(--line-hover);
  color: var(--text-2);
  font-size: var(--fs-micro);
  line-height: 14px;
}
.mtag {
  flex: none;
  padding: 0 5px;
  border-radius: var(--r-xs);
  background: var(--yellow);
  color: var(--ink);
  font-size: var(--fs-micro);
  line-height: 16px;
}
.mtag.yours {
  background: var(--green);
}
.mine-line {
  margin: 4px 0;
}
.good {
  color: var(--green);
  font-weight: 400;
}
.bad {
  color: #ff7a7a;
  font-weight: 400;
}
.mrow {
  display: grid;
  grid-template-columns: 1fr 64px 40px 1fr;
  gap: 8px;
  width: 100%;
  padding: 3px 8px;
  border: 2px solid transparent;
  border-radius: var(--r-sm);
  background: none;
  text-align: left;
  cursor: pointer;
}
.mrow:hover {
  background: var(--panel-2);
}
.mrow.on {
  border-color: var(--yellow);
  background: color-mix(in srgb, var(--yellow) 10%, var(--panel-2));
}
.g {
  text-align: right;
}
.mv {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.frow {
  display: grid;
  grid-template-columns: 1.4fr 1.3fr 30px 56px 44px;
  gap: 8px;
  align-items: center;
  padding: 3px 0;
  border-bottom: 1px solid var(--line);
}
.frow > span:nth-child(n + 3) {
  text-align: right;
}
.drow {
  display: grid;
  grid-template-columns: 1.6fr 1.2fr 50px 60px;
  gap: 8px;
  align-items: center;
  padding: 1px 0;
  border-bottom: 1px solid var(--line);
}
.drow > span:nth-child(n + 3) {
  text-align: right;
}
.drow.lost > span:nth-child(4) {
  color: #ff7a7a;
}
.dfoe {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.dfoe img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.gbadge {
  font-weight: 400;
  font-size: var(--fs-micro);
  padding: 0 5px;
  border-radius: var(--r-xs);
  background: var(--orange);
  color: var(--ink);
}
.fhead {
  font-size: var(--fs-caption);
}
.ftypes {
  display: flex;
  gap: 3px;
  flex-wrap: wrap;
}
.note {
  font-size: var(--fs-caption);
  line-height: 1.25;
}
@media (max-width: 1000px) {
  .modal {
    height: calc(100vh - 48px);
  }
  .head {
    flex-wrap: wrap;
  }
  .fam {
    order: 3;
    flex-basis: 100%;
  }
  .body {
    overflow-y: auto;
    grid-template-columns: 1fr;
    grid-template-rows: none;
  }
  .scroll,
  .grp.fill {
    flex: none;
    overflow: visible;
  }
}
</style>
