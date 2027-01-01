<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  REGIONS,
  STAT_KEYS,
  battleStats,
  bestTaste,
  effectiveness,
  gameMove,
  letter,
  META_CONTENTS,
  metaGrade,
  scoreIn,
  statContextOf,
  tasteEffect,
  whereToFind,
  type FindSpot,
  type RegionKey,
  type SaveMon,
  type Species,
  type StatBonus,
  type StatContext,
  type StatKey,
  type TastePlan,
} from '@pokecatch/core';
import { artUrl, itemUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { allGrades, GENERIC_SHINY_BONUS, META_KEY, metaTaste, scaleFor, tasteBy } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { FLAVORS, gradeColor, roman, STAT_GRADIENTS, STAT_LABELS, TIER_GLOW } from '../ui.ts';
import FamilyTree from './FamilyTree.vue';
import FlavorText from './FlavorText.vue';
import TypeChip from './TypeChip.vue';

const props = defineProps<{
  species: Species;
  shiny: boolean;
  mine: SaveMon | null;
  bonus: StatBonus | null;
  /** Matchup to open the breakdown on. */
  matchupKey: string;
  /** Neighbours in the list the card was opened from: arrows (and ←/→) step through it. */
  hasPrev?: boolean;
  hasNext?: boolean;
}>();
/** `open`: a family member, in the card's current normal/shiny mode. `step`: the previous or next one in the list. */
const emit = defineEmits<{ close: []; open: [id: number, shiny: boolean]; step: [dir: -1 | 1] }>();
const { data } = useGameData();
const d = computed(() => data.value!);

const tier = computed(() => d.value.tiers[props.species.tier]);
const region = computed(() => REGIONS.find((r) => r.key === props.species.region)!);
// The tier chip already says "Legendary" for legends; this one only shows when it adds something (e.g. Mythical).
const legendTag = computed(() => (props.species.mythical ? 'Mythical' : props.species.legendary ? 'Legendary' : null));
/** Normal or shiny view: starts on the opener's mode, toggled from the header; the whole family follows. */
const shiny = ref(props.shiny);
watch(
  () => props.shiny,
  (v) => (shiny.value = v),
);
/** Your best copies, per normal/shiny mode; null without a save. */
const { owned } = useSave();
const ownedNow = computed(() => owned.value?.[shiny.value ? 'shiny' : 'normal'] ?? null);
/** Your copy in the current mode: the opener's when it matches, else your best one from the save. */
const myCopy = computed<SaveMon | null>(() =>
  !!props.mine?.shiny === shiny.value ? props.mine : (ownedNow.value?.get(props.species.id) ?? null),
);
/** Family members you own in the current mode; omitted without a save. */
const isOwned = computed(() => (ownedNow.value ? (id: number) => ownedNow.value!.has(id) : undefined));
const shinyBonus = computed(() => (shiny.value ? (props.bonus?.[props.species.region] ?? GENERIC_SHINY_BONUS) : 0));
const ctx = computed<StatContext>(() => ({ level: 100, rank: 0, shinyBonus: shinyBonus.value }));
const mineCtx = computed(() => (myCopy.value && props.bonus ? statContextOf(myCopy.value, props.bonus) : null));

const grades = computed(() => allGrades(d.value, props.species, ctx.value, mineCtx.value));
/** Groups whose rows are sorted by grade (best first) instead of the game's order. */
const sortedGroups = ref(new Set<string>());
const toggleSort = (g: string) => {
  const s = new Set(sortedGroups.value);
  if (!s.delete(g)) s.add(g);
  sortedGroups.value = s;
};
/** Folded groups, kept in this browser (the long Legend bosses list starts folded). */
const FOLD_KEY = 'pctk.gradeFold';
const folded = ref(new Set<string>(JSON.parse(localStorage.getItem(FOLD_KEY) ?? '["legend"]') as string[]));
const toggleFold = (g: string) => {
  const s = new Set(folded.value);
  if (!s.delete(g)) s.add(g);
  folded.value = s;
  localStorage.setItem(FOLD_KEY, JSON.stringify([...s]));
};
const groups = computed(() =>
  (
    [
      ['general', 'General'],
      ['underground', 'Underground'],
      ['bloc', 'Pokéblock Boss'],
      ['mega', 'Mega raids'],
      ['legend', 'Legend bosses'],
    ] as const
  ).map(([g, label]) => {
    const rows = grades.value.filter((x) => x.matchup.group === g);
    const sorted = sortedGroups.value.has(g);
    const best = rows.reduce<(typeof rows)[number] | null>((b, x) => (!b || x.grade > b.grade ? x : b), null);
    return {
      key: g,
      label,
      sorted,
      folded: folded.value.has(g),
      best,
      rows: sorted ? [...rows].sort((a, b) => b.grade - a.grade) : rows,
    };
  }),
);
/**
 * The Rankings' Meta grade (this season's bosses and biomes), combined from the grades above: they already cover every
 * matchup the meta counts. Move: the one that's best in the most of them, like the Meta tab.
 */
const meta = computed(() => {
  const inMeta = new Set<string>(META_CONTENTS.map((c) => c.key));
  const rows = grades.value.filter((x) => inMeta.has(x.matchup.group));
  if (!rows.length) return null;
  const byKey = new Map(rows.map((x) => [x.matchup.key, x]));
  const list = rows.map((x) => x.matchup);
  const votes = new Map<string, number>();
  for (const x of rows) if (x.detail.bestMove) votes.set(x.detail.bestMove, (votes.get(x.detail.bestMove) ?? 0) + 1);
  const mine = rows.every((x) => x.mine) ? metaGrade(list, (mu) => byKey.get(mu.key)!.mine!.grade) : null;
  return {
    species: metaGrade(list, (mu) => byKey.get(mu.key)!.grade),
    mine,
    move: [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  };
});
const selected = ref(props.matchupKey);
const metaOn = computed(() => selected.value === META_KEY && !!meta.value);
/** The matchup for the per-opponent panel (and the taste plan, outside Meta); Overall while Meta (not a single fight) is picked. */
const sel = computed(() => grades.value.find((g) => g.matchup.key === selected.value) ?? grades.value[0]);

const base = computed(() => props.species.stats);
const rankStat = computed(() => d.value.rules.rankStat);

// ---- Stats: Base (Lv100, R0) or Yours (real level, rank, shiny and taste), drawn like the game's bars.
const statMode = ref<'base' | 'mine'>(myCopy.value ? 'mine' : 'base');
watch(
  () => myCopy.value?.uid,
  () => (statMode.value = myCopy.value ? 'mine' : 'base'),
);
const showMine = computed(() => statMode.value === 'mine' && !!mineCtx.value);
const viewCtx = computed(() => (showMine.value ? mineCtx.value! : ctx.value));
const viewStats = computed(() => battleStats(base.value, viewCtx.value, rankStat.value));
const viewNoRank = computed(() => battleStats(base.value, { ...viewCtx.value, rank: 0 }, rankStat.value));
const viewNoTaste = computed(() => battleStats(base.value, { ...viewCtx.value, taste: undefined }, rankStat.value));
/** The game's scale (`statbars`): base-stat units, a 160 track that grows ×1.15 per rank, a divider every 40. */
const TRACK = 160;
const track = computed(() => TRACK * rankStat.value ** viewCtx.value.rank);
const pct = (x: number) => Math.min(100, (100 * x) / track.value);
/** Bar segments: base, shiny, rank, then the taste gain (or the taste loss cut off the end). */
const segments = (k: StatKey) => {
  const b = base.value[k],
    sh = b * viewCtx.value.shinyBonus,
    full = (b + sh) * rankStat.value ** viewCtx.value.rank;
  let parts: [string, number, number][] = [
    ['', 0, b],
    ['shiny', b, b + sh],
    ['rk', b + sh, full],
  ];
  const m = k === 'hp' ? 1 : (viewCtx.value.taste?.[k] ?? 1);
  if (m > 1 + 1e-9) parts.push(['gt-up', full, full * m]);
  else if (m < 1 - 1e-9)
    parts = [
      ...parts.map(([c, a, z]): [string, number, number] => [c, Math.min(a, full * m), Math.min(z, full * m)]),
      ['gt-dn', full * m, full],
    ];
  const out = parts.map(([c, a, z]) => ({ c, l: pct(a), w: pct(z) - pct(a) })).filter((p) => p.w > 0.05);
  const [g0, g1] = STAT_GRADIENTS[k];
  return out.map((p, i) => ({
    cls: [p.c, i === out.length - 1 && 'end'].filter(Boolean).join(' '),
    style: { left: `${p.l}%`, width: `${p.w}%`, '--x': `${-p.l}cqw`, '--g': `linear-gradient(90deg, ${g0}, ${g1})` },
  }));
};
const statRows = computed(() =>
  STAT_KEYS.map((k) => ({
    k,
    value: viewStats.value[k],
    rankGain: viewCtx.value.rank ? viewStats.value[k] - viewNoRank.value[k] : 0,
    tasteGain: k === 'hp' ? 0 : viewStats.value[k] - viewNoTaste.value[k],
    segs: segments(k),
  })),
);
const viewLine = computed(() => {
  const c = viewCtx.value;
  return [`Lv ${c.level}`, `Rank ${roman(c.rank) || '0'}`, c.shinyBonus ? `✦ +${Math.round(c.shinyBonus * 100)}%` : '']
    .filter(Boolean)
    .join(' · ');
});
const mainMove = computed(() => gameMove(d.value, props.species, 100));
const myMove = computed(() => (myCopy.value ? gameMove(d.value, props.species, myCopy.value.level) : null));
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
const artFailed = ref(false);
watch(
  () => [props.species.id, shiny.value],
  () => (artFailed.value = false),
);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

// ---- Taste: hated stat −20%, liked stats from fed levels (0 … 25 → +0 … +20%, front-loaded).
const TASTE_MAX = 25;
const pctStr = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const myTaste = computed(() => {
  const t = myCopy.value?.taste;
  if (!myCopy.value || !t?.h || !mineCtx.value) return null;
  const full = battleStats(base.value, mineCtx.value, rankStat.value);
  const plain = battleStats(base.value, { ...mineCtx.value, taste: undefined }, rankStat.value);
  const likes = Object.entries(t.up ?? {})
    .filter(([, lv]) => lv)
    .map(([k, lv]) => ({
      k,
      eff: tasteEffect(lv!),
      blocks: Math.max(0, Math.ceil(TASTE_MAX - lv! - 1e-6)),
      from: plain[k as StatKey],
      to: full[k as StatKey],
    }));
  return { h: t.h, hFrom: plain[t.h], hTo: full[t.h], likes };
});
/** Best taste by the Meta grade, from a helper thread: null while it's worked out, or if that failed. */
const metaPlan = shallowRef<TastePlan | null>(null);
const metaPlanFailed = ref(false);
watch(
  () => (metaOn.value ? ([d.value, props.species.id, mineCtx.value ?? ctx.value, myTaste.value?.h] as const) : null),
  async (q, _old, onCleanup) => {
    let stale = false;
    onCleanup(() => (stale = true));
    metaPlan.value = null;
    metaPlanFailed.value = false;
    if (!q) return;
    try {
      const plan = await metaTaste(...q);
      if (!stale) metaPlan.value = plan;
    } catch (err) {
      console.error('Meta taste:', (err as Error).message);
      if (!stale) metaPlanFailed.value = true;
    }
  },
  { immediate: true },
);
/** Best taste for the grade picked in Grades, on your copy (level, rank, shiny) or Lv100 R0: see `bestTaste`. */
const tastePlan = computed(() => {
  const mine = !!mineCtx.value;
  if (metaOn.value) {
    const plan = metaPlan.value;
    return plan && { ...plan, label: 'Meta', mine, best: plan.grade, current: myTaste.value ? (meta.value?.mine?.grade ?? null) : null };
  }
  const mu = sel.value.matchup;
  const scale = scaleFor(d.value, mu);
  const c = mineCtx.value ?? ctx.value;
  const plan = bestTaste(d.value, props.species, mu, c, scale, myTaste.value?.h);
  const current = myTaste.value ? scale(scoreIn(d.value, props.species, mu, c).score) : null;
  return { ...plan, label: mu.label, mine, best: plan.grade, current };
});
/** The Taste switch: picks the row in Grades, and is remembered for Power-Ups' Taste boost. */
const pickTasteBy = (by: 'overall' | 'meta') => {
  tasteBy.value = by;
  selected.value = by === 'meta' ? META_KEY : grades.value[0].matchup.key;
};
const nextHint =
  'Runner-up: the best pair that likes a different stat. Within 2 points it is a near tie: choose by use ' +
  '(the attack stat for raids and fast KOs, the weaker defence to last longer). It can grade up to 1 point above the ' +
  'pick, which prefers the main attack stat on a tie.';
const planHint = computed(
  () =>
    tastePlan.value &&
    `Recommended taste by our ${tastePlan.value.label} grade (any row picked in Grades works too), on ` +
      `${tastePlan.value.mine ? 'your copy' : 'Lv100, rank 0'}: every liked (+20%) and hated (−20%) pair is graded. ` +
      `No grade counts Speed (it only sets turn order), so hating it is free. ` +
      `The main attack stat wins when its best pair is within 1 point of the best. ` +
      `Grade with no taste → with the best one` +
      (tastePlan.value.current != null ? `; your current taste gives ${Math.round(tastePlan.value.current)}.` : '.'),
);

const glow = computed(() => {
  const key = tier.value?.key ?? 'common';
  const [a, r] = TIER_GLOW[key] ?? [42, 80];
  return `radial-gradient(circle at 0 100%, color-mix(in srgb, ${tier.value?.color} ${a}%, transparent) 0, transparent ${r}%)`;
});

// The name column has a fixed width (so the family doesn't move); long names shrink to fit it instead of being cut.
const NAME_PX = 40;
const NAME_MIN_PX = 22;
const nameEl = ref<HTMLElement>();
const nameSize = ref(NAME_PX);
const fitName = async () => {
  nameSize.value = NAME_PX;
  await nextTick();
  const el = nameEl.value;
  if (el && el.scrollWidth > el.clientWidth)
    nameSize.value = Math.max(NAME_MIN_PX, Math.floor((NAME_PX * el.clientWidth) / el.scrollWidth));
};
watch(() => [props.species.id, shiny.value, myCopy.value?.rank], fitName);

// ---- Where to find it: the game's dex card, plus one-off encounters, zones, evolutions and forms.
const where = computed(() => {
  const groups = whereToFind(d.value, props.species.id);
  const wild = groups.flatMap((g) => (g.max != null ? [g.max] : []));
  // The top share only where it sums up more than one line.
  return { groups, best: wild.length > 1 ? Math.max(...wild) : null };
});
const regionOf = (k: RegionKey) => REGIONS.find((r) => r.key === k)!;
const KIND_ICONS: Record<FindSpot['kind'], string> = {
  wild: '🌿',
  static: '⭐',
  gift: '🎁',
  egg: '🥚',
  trade: '⇄',
  legend: '👑',
  evolve: '→',
  mega: '→',
  raid: '⚔',
  form: '✧',
};
const foesHint = computed(() => {
  const who = sel.value.mine ? 'Your copy' : 'Lv100, rank 0';
  const mu = sel.value.matchup;
  if (duels.value)
    return mu.floor
      ? `${who} at floor ${mu.floor}: every guard, then the 10 hardest wild foes. Rounds needed to KO each other from full HP, statuses included (expected value); red when the foe KOs first.`
      : `${who}${mu.weather ? ` in ${mu.weather}` : ''}: rounds needed to KO each other from full HP, statuses included (expected value); red when the foe KOs first.`;
  if (mu.legend)
    return `${who}, in the real fight: Hit is its expected damage per action on the boss (its Defense or Sp. Def, the weather and night), Lasts how many of its actions it survives under the boss's hits, counters and rage move.`;
  if (mu.bloc) return `${who}, alone in the real timed fight: Hit is its damage per second (÷100), Lasts how many seconds it stays up.`;
  return `${who}. Hit: expected damage of the move the game picks against that opponent. Lasts: how many of its strongest attacks it takes (relative).`;
});

const metaHint = computed(
  () =>
    `${meta.value?.mine ? 'Species at Lv100, rank 0, and your copy.' : 'Lv100, rank 0.'} Each boss's grade goes through ` +
    `a bounded curve (one crushed boss can't carry the rest), averaged per content, then the contents weigh the same. ` +
    `Same as the Rankings' Meta tab.`,
);

const onKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') return emit('close');
  if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
  if (e.key === 'ArrowLeft' && props.hasPrev) emit('step', -1);
  else if (e.key === 'ArrowRight' && props.hasNext) emit('step', 1);
};
onMounted(() => {
  window.addEventListener('keydown', onKey);
  void fitName();
  void document.fonts?.ready.then(fitName); // the pixel font may load after the first measure
});
onUnmounted(() => window.removeEventListener('keydown', onKey));
// Its page is kept alive while you look at another: keys go to that one.
onActivated(() => window.addEventListener('keydown', onKey));
onDeactivated(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <div class="frame">
      <button
        v-if="hasPrev || hasNext"
        class="btn nav prev"
        :disabled="!hasPrev"
        aria-label="Previous"
        title="Previous (←)"
        @click="emit('step', -1)"
      >
        ‹
      </button>
      <button
        v-if="hasPrev || hasNext"
        class="btn nav next"
        :disabled="!hasNext"
        aria-label="Next"
        title="Next (→)"
        @click="emit('step', 1)"
      >
        ›
      </button>
      <section class="modal panel" role="dialog" :aria-label="species.name">
        <header class="head" :style="{ background: `${glow}, var(--panel-2)` }">
          <button
            class="btn shiny-toggle"
            :class="{ on: shiny }"
            :aria-pressed="shiny"
            :title="shiny ? 'Showing shiny: click for normal' : 'Showing normal: click for shiny'"
            @click="shiny = !shiny"
          >
            ✦
          </button>
          <div class="art">
            <img
              :key="`${species.id}-${shiny}`"
              :src="artFailed ? spriteUrl(species.id, shiny) : artUrl(species.id, shiny)"
              :alt="species.name"
              @error="artFailed = true"
            />
          </div>
          <div class="id">
            <small class="muted"
              >No. {{ species.base ?? species.id }}<template v-if="species.form"> · {{ species.form }}</template></small
            >
            <h2 ref="nameEl" :title="species.name" :style="{ fontSize: `${nameSize}px` }">
              <span v-if="shiny" class="gold">✦</span> {{ species.name }}
              <span v-if="myCopy?.rank" class="rank">{{ roman(myCopy.rank) }}</span>
            </h2>
            <div class="tags">
              <TypeChip v-for="t in species.types" :key="t" :type="t" />
              <span class="tag" :style="{ '--c': tier?.color }">{{ tier?.label }}</span>
              <span class="tag" :style="{ '--c': region.color }">{{ region.name }}</span>
              <span v-if="legendTag && legendTag !== tier?.label" class="tag" style="--c: #f5c518">{{ legendTag }}</span>
            </div>
          </div>
          <FamilyTree class="fam" :species-id="species.id" :shiny="shiny" :is-owned="isOwned" @open="emit('open', $event, shiny)" />
          <button class="btn close" aria-label="Close" @click="emit('close')">✕</button>
        </header>

        <div class="body">
          <div class="col">
            <h3 class="sthead">
              Stats
              <span class="seg mini">
                <button class="btn" :class="{ on: !showMine }" title="Lv100, rank 0" @click="statMode = 'base'">Base</button>
                <button
                  class="btn"
                  :class="{ on: showMine }"
                  :disabled="!mineCtx"
                  :title="
                    mineCtx ? 'Your copy: its level, rank, shiny bonus and taste' : `You don't own this one${shiny ? ' as a shiny' : ''}`
                  "
                  @click="statMode = 'mine'"
                >
                  Yours
                </button>
              </span>
              <small class="muted">{{ viewLine }}</small>
            </h3>
            <div class="statbars" :style="{ '--nw': `${((40 / track) * 100).toFixed(2)}cqw` }">
              <template v-for="r in statRows" :key="r.k">
                <span class="lbl">{{ STAT_LABELS[r.k] }}</span>
                <b class="muted">{{ base[r.k] }}</b>
                <div class="bar">
                  <i v-if="viewCtx.rank" class="lim" :style="{ left: `${pct(TRACK)}%` }" />
                  <i v-for="(s, i) in r.segs" :key="i" :class="s.cls" :style="s.style" />
                </div>
                <span class="num" :class="{ 'shiny-up': viewCtx.shinyBonus }"
                  >{{ r.value
                  }}<small v-if="r.rankGain" class="rk-gain" :title="`Rank ${roman(viewCtx.rank)}: +${r.rankGain}`">+{{ r.rankGain }}</small
                  ><small
                    v-if="r.tasteGain"
                    class="gt"
                    :class="r.tasteGain > 0 ? 'up' : 'dn'"
                    :title="`Taste: ${r.tasteGain > 0 ? '+' : '−'}${Math.abs(r.tasteGain)}`"
                    >{{ r.tasteGain > 0 ? '+' : '−' }}{{ Math.abs(r.tasteGain) }}</small
                  ></span
                >
              </template>
            </div>
            <p class="muted bst">
              Total {{ species.bst }}
              <span class="legend"
                ><template v-if="viewCtx.shinyBonus"><i class="lg shiny" /> shiny</template
                ><template v-if="viewCtx.rank"><i class="lg rk" /> rank</template
                ><template v-if="statRows.some((r) => r.tasteGain > 0)"><i class="lg gt-up" /> taste +</template
                ><template v-if="statRows.some((r) => r.tasteGain < 0)"><i class="lg gt-dn" /> taste −</template></span
              >
            </p>

            <h3 class="sthead">
              Taste
              <span class="seg mini">
                <button
                  class="btn"
                  :class="{ on: !metaOn && sel === grades[0] }"
                  title="Grade tastes by Overall (Power-Ups' Taste boost follows)"
                  @click="pickTasteBy('overall')"
                >
                  Overall
                </button>
                <button
                  class="btn"
                  :class="{ on: metaOn }"
                  :disabled="!meta"
                  title="Grade tastes by Meta: this season's bosses and biomes (Power-Ups' Taste boost follows)"
                  @click="pickTasteBy('meta')"
                >
                  Meta
                </button>
              </span>
              <small v-if="!metaOn && sel !== grades[0]" class="muted">by {{ sel.matchup.label }}</small>
            </h3>
            <p v-if="!myCopy" class="muted tline">You don't own this one{{ shiny ? ' as a shiny' : '' }}.</p>
            <p v-else-if="!myTaste" class="tline">
              Not set yet (<b>???</b> in the game).
              <span class="muted">A rainbow block draws one: a stat hated at −20%, one liked at +10%.</span>
            </p>
            <template v-else>
              <p class="tline">
                <span class="bad">Hates</span> <FlavorText :stat="myTaste.h" /> −20%
                <span class="muted">· {{ myTaste.hFrom }} → {{ myTaste.hTo }}</span>
              </p>
              <p v-for="l in myTaste.likes" :key="l.k" class="tline">
                <span class="good">Likes</span> <FlavorText :stat="l.k" /> {{ pctStr(l.eff) }}
                <span class="muted"
                  >· {{ l.from }} → {{ l.to
                  }}<template v-if="l.blocks">
                    · {{ l.blocks
                    }}<img
                      class="blk"
                      :src="itemUrl(`taste-${FLAVORS[l.k].key}`)"
                      :alt="FLAVORS[l.k].name"
                      :title="`${FLAVORS[l.k].name} blocks`"
                    />to +20%</template
                  ><template v-else> · full</template></span
                >
              </p>
            </template>
            <p v-if="!tastePlan" class="tline muted">
              {{ metaPlanFailed ? "Couldn't grade tastes on the Meta." : 'Grading tastes on the Meta…' }}
            </p>
            <p v-else class="tline">
              <span class="hint" :title="planHint ?? undefined">Pick</span>: <span class="good">likes</span>{{ ' '
              }}<FlavorText :stat="tastePlan.like" />, <span class="bad">hates</span> <FlavorText :stat="tastePlan.hate" />
              <span class="muted"
                >· {{ Math.round(tastePlan.g0) }} → <b class="good">{{ Math.round(tastePlan.best) }}</b></span
              >
            </p>
            <p v-if="tastePlan?.next" class="tline muted">
              <span class="hint" :title="nextHint">Next</span>: likes <FlavorText :stat="tastePlan.next.like" />, hates
              <FlavorText :stat="tastePlan.next.hate" /> · {{ Math.round(tastePlan.next.grade) }}
              <template v-if="Math.round(tastePlan.best) - Math.round(tastePlan.next.grade) <= 2">· near tie</template>
            </p>

            <h3>
              Moves <small class="muted">{{ moves.length }} · main at Lv100<template v-if="myCopy"> · yours</template></small>
            </h3>
            <div class="moves scroll">
              <div class="mvrow mhead muted"><span>Lv</span><span>Move</span><span>Pow</span><span>Acc</span><span>Cat</span></div>
              <div
                v-for="x in moves"
                :key="x.k"
                class="mvrow"
                :class="{ main: x.k === mainMove, yours: myCopy && x.k === myMove, locked: myCopy && x.lv > myCopy.level }"
              >
                <span class="muted">{{ x.lv || '–' }}</span>
                <span class="mvname"
                  ><TypeChip :type="x.m.type" /><span>{{ x.m.name }}</span
                  ><span v-if="x.m.fx" class="fx" :title="`${x.m.fx[1]}% ${FX_NAMES[x.m.fx[0]] ?? x.m.fx[0]}`">{{
                    FX_TAGS[x.m.fx[0]] ?? x.m.fx[0]
                  }}</span
                  ><span v-if="x.k === mainMove" class="mtag">Main</span
                  ><span v-if="myCopy && x.k === myMove && myMove !== mainMove" class="mtag yours">Yours</span></span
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
            <div class="scroll">
              <div v-for="g in groups" :key="g.label" class="grp">
                <h4>
                  <button
                    class="foldbtn"
                    :aria-expanded="!g.folded"
                    :title="g.folded ? 'Show this group' : 'Fold this group'"
                    @click="toggleFold(g.key)"
                  >
                    <i class="chev" :class="{ shut: g.folded }" />{{ g.label }}
                    <small class="muted">{{ g.rows.length + (g.key === 'general' && meta ? 1 : 0) }}</small>
                    <small v-if="g.folded && g.best && g.rows.length > 1" class="muted fbest"
                      >best: {{ g.best.matchup.label }} {{ Math.round(g.best.grade) }}</small
                    >
                  </button>
                  <button
                    v-if="g.key !== 'general' && !g.folded"
                    class="sortbtn"
                    :class="{ on: g.sorted }"
                    :title="g.sorted ? 'Sorted by grade, best first. Click for the game order.' : 'Sort by grade, best first'"
                    @click="toggleSort(g.key)"
                  >
                    {{ g.sorted ? 'Grade ↓' : 'Sort' }}
                  </button>
                </h4>
                <div v-if="!g.folded" class="rows">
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
                  <button
                    v-if="g.key === 'general' && meta"
                    class="mrow"
                    :class="{ on: metaOn }"
                    title="This season's bosses and biomes, as on the Rankings' Meta tab"
                    @click="selected = META_KEY"
                  >
                    <span class="mname">Meta</span>
                    <span class="g" :style="{ color: gradeColor(letter(meta.species.grade)) }"
                      >{{ letter(meta.species.grade) }} {{ Math.round(meta.species.grade) }}</span
                    >
                    <span class="g mine">{{ meta.mine ? Math.round(meta.mine.grade) : '–' }}</span>
                    <span class="mv muted">{{ move(meta.move)?.name ?? '–' }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="col">
            <template v-if="metaOn && meta">
              <h3>Meta <small class="muted hint" :title="metaHint">per content</small></h3>
              <div class="foes scroll">
                <div class="mcrow fhead muted"><span>Content</span><span>Bosses</span><span>Species</span><span>Yours</span></div>
                <div v-for="(p, i) in meta.species.parts" :key="p.key" class="mcrow">
                  <span>{{ p.label }}</span>
                  <span>{{ p.n }}</span>
                  <span :style="{ color: gradeColor(letter(p.grade)) }">{{ letter(p.grade) }} {{ Math.round(p.grade) }}</span>
                  <span>{{ meta.mine ? Math.round(meta.mine.parts[i].grade) : '–' }}</span>
                </div>
              </div>
            </template>
            <h3 v-else>{{ sel.matchup.label }} <small class="muted hint" :title="foesHint">per opponent</small></h3>
            <div v-if="!metaOn && duels" class="foes scroll">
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
            <div v-else-if="!metaOn" class="foes scroll">
              <div class="frow fhead muted"><span>Opponent</span><span>Move</span><span>×</span><span>Hit</span><span>Lasts</span></div>
              <div v-for="(f, i) in (sel.mine ?? sel).detail.perFoe" :key="i" class="frow">
                <span class="ftypes"><TypeChip v-for="t in f.foe" :key="t" :type="t" /></span>
                <span>{{ move(f.move)?.name ?? '–' }}</span>
                <span>{{ f.move ? effectiveness(d.typeChart, move(f.move)!.type, f.foe) : 0 }}</span>
                <span>{{ fmt((f.hit ?? 0) / 100) }}</span>
                <span>{{ (f.bulk ?? 0).toFixed(1) }}</span>
              </div>
            </div>

            <h3 class="where-head">
              Where to find it <small v-if="where.best != null" class="muted">up to {{ where.best }}%</small>
            </h3>
            <div class="where scroll">
              <section v-for="g in where.groups" :key="g.region ?? 'any'" class="wgrp">
                <div v-if="g.region" class="wreg" :style="{ '--c': regionOf(g.region).color }">
                  <b>{{ regionOf(g.region).name }}</b>
                  <small v-if="g.max != null && g.spots.filter((s) => s.kind === 'wild').length > 1" class="muted"
                    >up to {{ g.max }}%</small
                  >
                </div>
                <div v-for="(s, i) in g.spots" :key="i" class="wspot">
                  <button v-if="s.from != null" class="wfrom" :title="`Open ${spName(s.from)}`" @click="emit('open', s.from, shiny)">
                    <img :src="spriteUrl(s.from, shiny)" alt="" />
                  </button>
                  <span v-else class="wkind">{{ KIND_ICONS[s.kind] }}</span>
                  <div class="wtxt">
                    <b>{{ s.title }}</b>
                    <small v-if="s.sub || s.notes.length" class="muted">{{ [s.sub, ...s.notes].filter(Boolean).join(' · ') }}</small>
                  </div>
                  <small class="wpct"
                    ><template v-if="s.lv">Lv. {{ Array.isArray(s.lv) ? s.lv.join('–') : s.lv }}</template
                    ><template v-if="s.lv && s.pct != null"> · </template
                    ><template v-if="s.pct != null">{{ s.kind === 'wild' ? 'up to ' : '' }}{{ s.pct }}%</template></small
                  >
                </div>
              </section>
              <p v-if="!where.groups.length" class="muted">No known way to get it.</p>
            </div>
          </div>
        </div>
      </section>
    </div>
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
.frame {
  position: relative;
  width: min(1240px, 100% - 112px);
  height: min(900px, calc(100vh - 48px));
}
/* Prev / next in the list, outside the card like the game's dex arrows. */
.nav {
  position: absolute;
  top: calc(50% - 40px);
  width: 44px;
  height: 80px;
  padding: 0;
  font-size: 34px;
  line-height: 1;
}
.nav.prev {
  left: -58px;
}
.nav.next {
  right: -58px;
}
.modal {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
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
  /* A fixed line box: a shrunk name keeps the tags where they were. */
  line-height: 40px;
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
.head {
  position: relative;
}
.shiny-toggle {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 1;
  width: 32px;
  height: 32px;
  padding: 0;
  color: var(--muted);
}
.shiny-toggle.on {
  background: var(--panel-3);
  color: var(--yellow);
  border-color: var(--yellow);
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
h4 {
  display: flex;
  align-items: center;
  gap: 8px;
}
.foldbtn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  cursor: pointer;
}
.foldbtn:hover {
  color: var(--text);
}
.foldbtn .chev {
  flex: none;
  width: 10px;
  height: 6px;
  background: var(--chevron) no-repeat center / contain;
  transition: transform 0.12s;
}
.foldbtn .chev.shut {
  transform: rotate(-90deg);
}
.fbest {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-transform: none;
  letter-spacing: 0;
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
/* Stat bars after the game's (`statbars`): segments for base, shiny, rank and taste on one track. */
.sthead {
  display: flex;
  align-items: center;
  gap: 10px;
}
.seg.mini {
  gap: 4px;
}
.seg.mini .btn {
  padding: 0 8px;
  height: 24px;
  font-size: var(--fs-micro);
  line-height: 20px;
}
.statbars {
  --rank: #b48cff;
  --gold: var(--yellow);
  display: grid;
  grid-template-columns: 34px 30px 1fr minmax(84px, auto);
  gap: 5px 8px;
  line-height: 20px;
  align-items: center;
}
.statbars .lbl {
  color: var(--text-2);
}
.statbars b {
  font-weight: 400;
}
.statbars .bar {
  position: relative;
  container-type: inline-size;
  height: 10px;
  background: var(--line);
  border-radius: var(--r-xs);
  overflow: hidden;
}
.statbars .bar > i {
  position: absolute;
  top: 0;
  bottom: 0;
  background-image: linear-gradient(rgba(255, 255, 255, 0.22), transparent 45%, rgba(0, 0, 0, 0.16)), var(--g);
  background-size: 100cqw 100%;
  background-position: var(--x) 0;
  background-repeat: no-repeat;
}
.statbars .bar > i.end {
  border-radius: 0 3px 3px 0;
}
/* A divider every 40 base points, over the fill. */
.statbars .bar::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  background: repeating-linear-gradient(
    90deg,
    transparent 0 calc(var(--nw) - 1px),
    color-mix(in srgb, var(--bg) 55%, transparent) 0 var(--nw)
  );
}
.statbars .bar > i.shiny,
.lg.shiny {
  background: repeating-linear-gradient(135deg, var(--gold) 0 3px, #fff7cc 3px 5px);
}
.statbars .bar > i.rk {
  background-image:
    repeating-linear-gradient(45deg, transparent 0 3px, rgba(255, 255, 255, 0.34) 3px 5px),
    linear-gradient(rgba(255, 255, 255, 0.22), transparent 45%, rgba(0, 0, 0, 0.16)), var(--g);
}
.lg.rk {
  background: repeating-linear-gradient(45deg, var(--rank) 0 3px, #e6dcff 3px 5px);
}
.statbars .bar > i.gt-up,
.lg.gt-up {
  background: repeating-linear-gradient(135deg, var(--green) 0 3px, #b9f5c8 3px 5px);
}
.statbars .bar > i.gt-dn,
.lg.gt-dn {
  background: repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in srgb, #ff7a7a 60%, transparent) 3px 5px);
}
.statbars .bar > :is(i.shiny, i.rk, i.gt-up, i.gt-dn) {
  box-shadow: inset 1px 0 0 var(--bg);
}
/* Past the rank-0 track: hatched, with a marker where it ends. */
.statbars .bar > i.lim {
  right: 0;
  background: repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in srgb, var(--rank) 16%, transparent) 3px 5px);
}
.statbars .bar > i.lim::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 0;
  bottom: 0;
  width: 2px;
  z-index: 3;
  background: color-mix(in srgb, var(--rank) 60%, var(--line));
}
.statbars .num.shiny-up {
  color: var(--gold);
}
.statbars small {
  margin-left: 3px;
  font-size: var(--fs-micro);
}
.rk-gain {
  color: var(--rank);
}
.gt.up {
  color: var(--green);
}
.gt.dn {
  color: #ff7a7a;
}
.legend {
  float: right;
  font-size: var(--fs-micro);
}
.lg {
  display: inline-block;
  width: 14px;
  height: 8px;
  margin: 0 2px 0 6px;
  border-radius: 2px;
  vertical-align: middle;
  --rank: #b48cff;
  --gold: var(--yellow);
}
.lg.gt-dn {
  box-shadow: inset 0 0 0 1px #ff7a7a;
}
.tline {
  margin: 3px 0;
}
.tline.small {
  font-size: var(--fs-caption);
}
.tline .opt {
  margin-left: 8px;
}
.tline .sep {
  margin-left: 14px;
}
.hint {
  text-decoration: underline dotted;
  text-underline-offset: 3px;
  cursor: help;
}
.blk {
  width: 18px;
  height: 18px;
  vertical-align: middle;
  image-rendering: pixelated;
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
.num {
  text-align: right;
}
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
.mcrow {
  display: grid;
  grid-template-columns: 1.6fr 56px 70px 56px;
  gap: 8px;
  align-items: center;
  padding: 3px 0;
  border-bottom: 1px solid var(--line);
}
.mcrow > span:nth-child(n + 2) {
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
/* Where to find it, like the game's dex card: by region, then each chapter or way. */
.where-head {
  margin-top: 14px;
}
.where {
  flex: 0 1 auto;
  max-height: 42%;
}
.wgrp + .wgrp {
  margin-top: 8px;
}
.wreg {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 2px 8px;
  border-left: 3px solid var(--c);
  background: color-mix(in srgb, var(--c) 12%, var(--panel-2));
  border-radius: var(--r-xs);
}
.wspot {
  display: grid;
  grid-template-columns: 30px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 3px 4px 3px 8px;
  border-bottom: 1px solid var(--line);
}
.wkind {
  text-align: center;
}
.wfrom {
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.wfrom img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
}
.wtxt {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.2;
}
.wtxt b {
  font-weight: 400;
}
.wpct {
  text-align: right;
  white-space: nowrap;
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
  .scroll {
    flex: none;
    overflow: visible;
  }
  /* One scrolling column: each part takes its full height (with min-height 0 the rows squeeze and overlap). */
  .col {
    min-height: auto;
  }
}
/* Phone: full screen, like the game's dex card; prev / next float at the bottom corners. */
@media (max-width: 640px) {
  .backdrop {
    padding: 0;
    place-items: stretch;
  }
  .frame {
    width: 100%;
    height: 100dvh;
  }
  .modal {
    height: 100%;
    border-width: 0;
    border-radius: 0;
    padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  }
  .nav {
    z-index: 2;
    top: auto;
    bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    width: 44px;
    height: 44px;
    font-size: 26px;
    opacity: 0.92;
  }
  .nav.prev {
    left: calc(12px + env(safe-area-inset-left, 0px));
  }
  .nav.next {
    right: calc(12px + env(safe-area-inset-right, 0px));
  }
  .head {
    gap: 4px 12px;
    padding: 10px 12px;
    border-radius: 0;
  }
  .art {
    width: 96px;
    height: 84px;
  }
  .id {
    flex: 1 1 0;
  }
  .id h2 {
    font-size: 30px;
    line-height: 32px;
  }
  .body {
    gap: 16px;
    padding: 12px 12px 64px;
  }
}
</style>
