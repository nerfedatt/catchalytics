<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, watchEffect } from 'vue';
import { fittingTop, matchups, scoreIn, typeStrengths, TYPE_TEAM, type SaveMon, type Species, type StatBonus } from '@pokecatch/core';
import PixelSelect from './PixelSelect.vue';
import TypeChip from './TypeChip.vue';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { scaleFor } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates } from '../composables/sim.ts';
import { useUpgrades } from '../composables/upgrades.ts';
import { drawRadar } from '../radar.ts';
import { roman, type PixelOption } from '../ui.ts';

const props = defineProps<{ bonus: StatBonus }>();
const emit = defineEmits<{ open: [species: Species, mon: SaveMon] }>();
const { data } = useGameData();
const { save } = useSave();

/** What "fully raised" means: levels and ranks alone, or also evolutions, Megas and tastes. */
type Raise = 'rank' | 'full';
const RAISES: PixelOption<Raise>[] = [
  { value: 'rank', label: 'Level and rank' },
  { value: 'full', label: 'Full upgrade' },
];
const raise = ref<Raise>('rank');
const { all } = useCandidates(data, 1);
const { fullUps } = useUpgrades(data, all);

const byRank = computed(() => {
  const d = data.value,
    s = save.value;
  if (!d || !s) return [];
  const mu = matchups(d)[0];
  const scale = scaleFor(d, mu);
  return typeStrengths(d, s, props.bonus, (sp, ctx) => scale(scoreIn(d, sp, mu, ctx).score));
});
const strengths = computed(() => {
  const d = data.value;
  if (!d || raise.value === 'rank') return byRank.value;
  const ups = fullUps.value.map((u) => ({ ...u, mon: u.x.mon, sp: u.to }));
  return byRank.value.map((s) => {
    const { team } = fittingTop(
      d,
      ups.filter((u) => u.to.types.includes(s.type)),
      TYPE_TEAM,
    );
    return { ...s, full: Math.max(s.now, team.reduce((a, u) => a + u.after, 0) / TYPE_TEAM) };
  });
});
/** Full upgrades of the shown type, the strongest at the end first. */
const projects = computed(() =>
  raise.value === 'full' && current.value ? fullUps.value.filter((u) => !u.done && u.to.types.includes(current.value.type)) : [],
);
const PAGE = 6;
const more = ref(false);
const weakest = computed(() => [...strengths.value].sort((a, b) => a.now - b.now).slice(0, 3));
const picked = ref<string | null>(null);
/** The type shown beside the polygon: the weakest until one is picked. */
const current = computed(() => strengths.value.find((x) => x.type === picked.value) ?? weakest.value[0]);

/** The polygon's coordinates: a 400 × 400 box, with the outer ring at R and the type names outside it. */
const C = 200,
  R = 140,
  LABEL_R = 174;
const STEP = 200;
const max = computed(() => Math.max(STEP, Math.ceil(Math.max(0, ...strengths.value.map((x) => x.full)) / STEP) * STEP));
const rings = computed(() => Array.from({ length: max.value / STEP }, (_, i) => (i + 1) * STEP));
const at = (i: number, r: number) => {
  const a = (2 * Math.PI * i) / strengths.value.length - Math.PI / 2;
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
};
const axes = computed(() =>
  strengths.value.map((s, i) => ({
    ...s,
    end: at(i, R),
    label: at(i, LABEL_R),
    dot: at(i, (R * s.now) / max.value),
    fullDot: at(i, (R * s.full) / max.value),
    weak: weakest.value.includes(s),
  })),
);

/** Drawn at half the shown size, as the game's taste polygon, so its pixels show. */
const canvas = ref<HTMLCanvasElement | null>(null);
const side = ref(0);
const resize = new ResizeObserver(([e]) => (side.value = Math.round(e.contentRect.width / 2)));
watch(canvas, (el, old) => {
  if (old) resize.unobserve(old);
  if (el) resize.observe(el);
});
onBeforeUnmount(() => resize.disconnect());
watchEffect(
  () => {
    const el = canvas.value;
    if (!el || !side.value) return;
    drawRadar(el, side.value, {
      box: 2 * C,
      rings: rings.value.map((v) => strengths.value.map((_, i) => at(i, (R * v) / max.value))),
      axes: axes.value.map((a) => ({
        end: a.end,
        dot: a.dot,
        full: a.fullDot,
        color: data.value?.types[a.type]?.color ?? '#888888',
        on: a.type === current.value?.type,
      })),
    });
  },
  { flush: 'post' },
);
const typeName = (t: string) => data.value?.types[t]?.name ?? t;
const level = (m: SaveMon) => `Lv. ${m.level}${m.rank ? ` · ${roman(m.rank)}` : ''}`;
</script>

<template>
  <section v-if="current" class="panel">
    <div class="panel-head green">🔷 Strength by type</div>
    <div class="panel-body body">
      <div class="left">
        <div class="radar">
          <canvas ref="canvas" aria-hidden="true" />
          <svg viewBox="0 0 400 400" aria-hidden="true">
            <text v-for="v in rings" :key="v" class="tick" :x="C + 4" :y="C - (R * v) / max + 4">{{ v }}</text>
          </svg>
          <button
            v-for="a in axes"
            :key="a.type"
            type="button"
            class="label"
            :class="{ on: a.type === current.type }"
            :style="{ left: `${a.label.x / 4}%`, top: `${a.label.y / 4}%` }"
            :aria-pressed="a.type === current.type"
            :aria-label="`${typeName(a.type)}: ${Math.round(a.now)} now, ${Math.round(a.full)} fully raised${a.weak ? ', among your weakest' : ''}`"
            @click="picked = a.type"
          >
            <TypeChip :type="a.type" />
            <small :class="{ weak: a.weak }">{{ a.weak ? '▼ ' : '' }}{{ Math.round(a.now) }}</small>
          </button>
        </div>
        <div class="legend">
          <span><i class="key now-key" />Now</span>
          <span><i class="key full-key" />{{ raise === 'full' ? 'All fully upgraded' : 'All at Lv. 100, rank V' }}</span>
          <span><span class="weak">▼</span> 3 weakest</span>
        </div>
      </div>

      <div class="detail">
        <div class="dhead">
          <TypeChip :type="current.type" />
          <span
            ><b>{{ Math.round(current.now) }}</b> now · {{ Math.round(current.full) }} fully raised</span
          >
        </div>
        <p class="muted note">
          Mean Overall grade of your best {{ TYPE_TEAM }} Pokémon of the type, one per species. An empty slot counts as 0. Click a type to
          see it.
          <template v-if="raise === 'full'"
            >Full upgrade also counts evolutions, Megas and the best taste, the strongest at the end first.</template
          >
        </p>
        <div class="lists">
          <div>
            <h3>Raise next</h3>
            <PixelSelect v-model="raise" :options="RAISES" class="raise" />
            <template v-if="raise === 'full'">
              <button
                v-for="u in projects.slice(0, more ? undefined : PAGE)"
                :key="u.x.mon.uid + u.to.id"
                type="button"
                class="mon"
                :title="[...u.steps, ...(u.wait ? [u.wait] : []), ...(u.hint ? [u.hint] : [])].join('\n')"
                @click="emit('open', u.x.sp, u.x.mon)"
              >
                <img :src="spriteUrl(u.to.id, !!u.x.mon.shiny)" alt="" loading="lazy" />
                <span class="name"
                  ><span><span v-if="u.x.mon.shiny" class="gold">✦</span> {{ u.to.name }}</span
                  ><small class="muted">{{ level(u.x.mon) }} · {{ Math.round(u.now) }} → {{ Math.round(u.after) }}</small></span
                >
                <span class="gain">+{{ Math.round(u.gain) }}</span>
              </button>
              <button v-if="projects.length > PAGE" type="button" class="btn" @click="more = !more">
                {{ more ? 'Show less' : `Show all ${projects.length}` }}
              </button>
              <p v-if="!projects.length" class="muted">Every Pokémon you own of this type is fully upgraded.</p>
            </template>
            <button
              v-for="x in raise === 'rank' ? current.invest.slice(0, 6) : []"
              :key="x.mon.uid"
              type="button"
              class="mon"
              :title="`Grade ${Math.round(x.now)} now, ${Math.round(x.full)} at Lv. 100, rank V: ${typeName(current.type)} strength +${x.gain.toFixed(1)}`"
              @click="emit('open', x.sp, x.mon)"
            >
              <img :src="spriteUrl(x.mon.id, !!x.mon.shiny)" alt="" loading="lazy" />
              <span class="name"
                ><span><span v-if="x.mon.shiny" class="gold">✦</span> {{ x.sp.name }}</span
                ><small class="muted">{{ level(x.mon) }} · {{ Math.round(x.now) }} → {{ Math.round(x.full) }}</small></span
              >
              <span class="gain">+{{ x.gain.toFixed(1) }}</span>
            </button>
            <p v-if="raise === 'rank' && !current.invest.length" class="muted">Nothing you own would make this type stronger.</p>
          </div>
          <div>
            <h3>Your best {{ TYPE_TEAM }}</h3>
            <button v-for="x in current.team" :key="x.mon.uid" type="button" class="mon" @click="emit('open', x.sp, x.mon)">
              <img :src="spriteUrl(x.mon.id, !!x.mon.shiny)" alt="" loading="lazy" />
              <span class="name"
                ><span><span v-if="x.mon.shiny" class="gold">✦</span> {{ x.sp.name }}</span
                ><small class="muted">{{ level(x.mon) }}</small></span
              >
              <span>{{ Math.round(x.now) }}</span>
            </button>
            <p v-if="!current.team.length" class="muted">You own none.</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.body {
  display: grid;
  grid-template-columns: minmax(0, 520px) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.left {
  padding: 10px;
  background: var(--sunken);
  border: 2px solid var(--line);
  border-radius: var(--r-md);
}
.radar {
  position: relative;
  aspect-ratio: 1;
}
canvas,
svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
canvas {
  image-rendering: pixelated;
}
svg {
  pointer-events: none;
}
.tick {
  fill: var(--muted);
  font-size: 11px;
  paint-order: stroke;
  stroke: var(--sunken);
  stroke-width: 3px;
}
.label {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2px;
  background: none;
  border: 2px solid transparent;
  border-radius: var(--r-sm);
  cursor: pointer;
}
.label:hover,
.label:focus-visible {
  border-color: var(--line-hover);
}
.label.on {
  border-color: var(--yellow);
}
.label small {
  white-space: nowrap;
  font-size: var(--fs-caption);
  line-height: 1;
}
.weak {
  color: var(--orange);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px 18px;
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.key {
  display: inline-block;
  width: 20px;
  margin-right: 6px;
  vertical-align: middle;
  border-top: 3px solid var(--green);
}
.full-key {
  border-top: 2px dashed var(--text-2);
}
.dhead {
  display: flex;
  align-items: center;
  gap: 12px;
}
.dhead b {
  font-family: var(--font-title);
  font-size: var(--fs-title);
}
.note {
  margin: 8px 0 14px;
  font-size: var(--fs-sm);
}
.lists {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 18px;
}
.lists h3 {
  margin: 0 0 8px;
  font-size: var(--fs-title-sm);
}
.raise {
  margin-bottom: 8px;
}
.mon {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin-bottom: 6px;
  padding: 4px 10px;
  text-align: left;
  background: var(--panel-2);
  border: 2px solid var(--line);
  border-radius: var(--r-sm);
  cursor: pointer;
}
.mon:hover,
.mon:focus-visible {
  border-color: var(--line-hover);
}
.mon img {
  width: 40px;
  height: 40px;
  object-fit: contain;
}
.name {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.name small {
  font-size: var(--fs-caption);
}
.gain {
  color: var(--green);
}
@media (max-width: 1000px) {
  .body {
    grid-template-columns: minmax(0, 1fr);
  }
  .left {
    width: 100%;
    max-width: 520px;
    margin: 0 auto;
  }
}
@media (max-width: 560px) {
  .label :deep(.type) {
    padding: 1px 4px;
    min-width: 0;
    font-size: 12px;
  }
  .label small {
    font-size: var(--fs-micro);
  }
}
</style>
