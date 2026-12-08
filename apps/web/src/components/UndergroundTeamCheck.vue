<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import {
  allMons,
  baseSpeciesId,
  estimateRun,
  fighter,
  startFloorHint,
  statContextOf,
  themeOf,
  type Fighter,
  type RunEstimate,
  type SaveMon,
} from '@pokecatch/core';
import { speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { useShinyBonus } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { roman, type PixelOption } from '../ui.ts';
import PixelSelect from './PixelSelect.vue';

const props = defineProps<{ theme: string; dexMax: number; grades: Map<number, number> }>();
const { data } = useGameData();
const { save } = useSave();
const bonus = useShinyBonus(data);

/** Your Pokémon from Lv50, strongest first for this theme (species grade × rank × shiny), each listed once. */
const options = computed(() => {
  const d = data.value,
    s = save.value;
  if (!d || !s) return [];
  const byId = speciesById(d);
  const used = new Set(Object.keys(s.under?.used ?? {}));
  return allMons(s)
    .filter(({ mon }) => mon.level >= 50 && byId.has(baseSpeciesId(mon.id)))
    .map(({ mon, where }) => {
      const sp = byId.get(baseSpeciesId(mon.id))!;
      const g = (props.grades.get(sp.id) ?? 0) * 1.15 ** (mon.rank ?? 0) * (mon.shiny ? 1.1 : 1) * (mon.level / 100);
      const label = `${mon.shiny ? '✦ ' : ''}${sp.name}${mon.rank ? ' ' + roman(mon.rank) : ''} · Lv${mon.level}${where !== 'pc' ? ' · ' + where : ''}${used.has(mon.uid) ? ' · sent today' : ''}`;
      return { mon, sp, g, label };
    })
    .sort((a, b) => b.g - a.g);
});

const choices = computed<PixelOption<string>[]>(() =>
  options.value.map((o) => ({ value: o.mon.uid, label: o.label, img: spriteUrl(o.mon.id, !!o.mon.shiny) })),
);
const picked = ref<string[]>(['', '', '']);
const team = computed<{ mon: SaveMon; f: Fighter }[]>(() => {
  const d = data.value,
    b = bonus.value;
  if (!d || !b) return [];
  return picked.value
    .map((uid) => options.value.find((o) => o.mon.uid === uid))
    .filter((o): o is NonNullable<typeof o> => !!o)
    .map((o) => ({ mon: o.mon, f: fighter(d, o.sp, statContextOf(o.mon, b)) }));
});

const result = shallowRef<{ floor: number; checks: ReturnType<typeof startFloorHint>['checks']; runs: RunEstimate[] } | null>(null);
const busy = ref(false);
watch(
  () => props.theme,
  () => (result.value = null),
);
function check() {
  const d = data.value,
    th = d && themeOf(d, props.theme);
  if (!d || !th || !team.value.length) return;
  busy.value = true;
  setTimeout(() => {
    const fs = team.value.map((t) => t.f);
    const hint = startFloorHint(d, fs, th);
    const runs = [75, 100, 150].map((s) => estimateRun(d, fs, th, s, props.dexMax));
    result.value = { ...hint, runs };
    busy.value = false;
  }, 10);
}
const name = (id: number) => data.value?.species.find((s) => s.id === id)?.name ?? id;
</script>

<template>
  <section class="panel">
    <div class="panel-head orange">⛏️ Team check <span class="aside">your 3 against this theme's guards</span></div>
    <div class="panel-body">
      <div class="pick">
        <PixelSelect
          v-for="i in 3"
          :key="i"
          v-model="picked[i - 1]"
          :options="[{ value: '', label: `Pokémon ${i}…` }, ...choices]"
          class="slot"
        />
        <button class="btn primary" :disabled="!team.length || busy" @click="check">{{ busy ? 'Checking…' : 'Check' }}</button>
      </div>

      <template v-if="result">
        <p class="hint">
          Start floor: <b class="gold">{{ result.floor }}</b>
          <span class="muted">
            · 150 when it survives every rank II guard at least half the time, 100 the same with rank I guards, else 75 (first guard at 80,
            rank 0).</span
          >
        </p>
        <div class="guards">
          <div v-for="f in [100, 150]" :key="f" class="gcol">
            <h4>
              Guards at floor {{ f }} <span class="muted">(rank {{ roman(f === 100 ? 1 : 2) }}, ×2)</span>
            </h4>
            <div v-for="g in result.checks[f]" :key="g.id" class="g" :class="{ lost: !g.won }">
              <img :src="spriteUrl(g.id)" alt="" />
              <span>{{ name(g.id) }}</span>
              <b :title="g.winRate ? `${Math.round(g.hpLeft * 100)}% team HP left on average when it survives` : ''"
                >{{ g.won ? '✓' : '✗' }} survives {{ Math.round(g.winRate * 100) }}%</b
              >
            </div>
          </div>
          <div class="gcol">
            <h4>Run estimate <span class="muted">(floors reached)</span></h4>
            <div v-for="r in result.runs" :key="r.start" class="run">
              <span>Start {{ r.start }}</span>
              <b>{{ r.median }}</b>
              <span class="muted">{{ r.p25 }}–{{ r.p75 }} · first guard {{ Math.round(r.firstGuard * 100) }}%</span>
            </div>
            <p class="muted note">
              Our own simulation (not the game's draws): random wild foes and guards, camps (full heal) before every guard and 17% of
              floors, 1v1 fights with auto-switch, turn by turn with misses, crits, rolls and statuses (kept between fights until a camp).
            </p>
          </div>
        </div>
      </template>
      <p v-else class="muted note">
        Every 10th floor has a camp (full heal) and then a guard, so a run ends at the first guard your team can't beat.
      </p>
    </div>
  </section>
</template>

<style scoped>
.pick {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.pick .slot {
  flex: 1;
  min-width: 220px;
}
.hint {
  margin: 14px 0 6px;
  font-size: var(--fs-body);
}
.hint b {
  font-family: var(--font-title);
  font-size: var(--fs-title);
  font-weight: 400;
}
.guards {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 18px;
}
h4 {
  margin: 8px 0 6px;
  font-weight: 400;
  font-size: var(--fs-caption);
  text-transform: uppercase;
  letter-spacing: 1px;
}
.g,
.run {
  display: grid;
  grid-template-columns: 32px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 1px 0;
}
.run {
  grid-template-columns: 80px 50px 1fr;
}
.g img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.g b {
  font-weight: 400;
  color: var(--green);
}
.g.lost b {
  color: #ff7a7a;
}
.note {
  font-size: var(--fs-caption);
  line-height: 1.25;
}
@media (max-width: 1100px) {
  .guards {
    grid-template-columns: 1fr;
  }
}
</style>
