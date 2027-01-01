<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { allMons, allSpecies, matchups, worldBossState, wbPlan, type Species } from '@pokecatch/core';
import TeamGrid from './TeamGrid.vue';
import TypeChip from './TypeChip.vue';
import { artUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { live } from '../composables/extension.ts';
import { speciesGrades, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';

const emit = defineEmits<{ open: [uid: string] }>();
const { data } = useGameData();
const { save } = useSave();
const opts = useUndergroundOptions();

const now = ref(Date.now());
let timer = 0;
onMounted(() => (timer = window.setInterval(() => (now.value = Date.now()), 30_000)));
onBeforeUnmount(() => clearInterval(timer));

const R = computed(() => data.value?.rules.worldBoss ?? null);
const byId = computed(() => new Map<number, Species>(data.value ? allSpecies(data.value).map((s) => [s.id, s]) : []));
const state = computed(() => (data.value && save.value ? worldBossState(data.value, save.value, live.value.wb, now.value) : null));
const runs = computed(() => (data.value && save.value && state.value ? wbPlan(data.value, save.value, state.value) : []));

const when = (t: number) => new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const left = (t: number) => {
  const m = Math.max(0, Math.round((t - now.value) / 60_000));
  return m >= 1440
    ? `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`
    : m >= 60
      ? `${Math.floor(m / 60)} h ${m % 60} min`
      : `${m} min`;
};
const num = (n: number) => Math.round(n).toLocaleString('en');
const ago = (t: number) => left(now.value + (now.value - t));

const PHASE = {
  locked: { label: 'Locked', cls: 'muted' },
  soon: { label: 'Coming soon', cls: 'muted' },
  shield: { label: 'Shield up: attack', cls: 'live' },
  capture: { label: 'Shield down: catch it', cls: 'gold' },
  caught: { label: 'Caught this week', cls: 'ok' },
  gone: { label: 'Over: next week', cls: 'muted' },
} as const;

// ---- Plates and Arceus forms ----
const arceus = computed(() => byId.value.get(493));
const plateForms = computed(() => (data.value?.forms ?? []).filter((f) => f.base === 493 && f.rule?.plate));
const mons = computed(() => (save.value ? allMons(save.value).map((x) => x.mon) : []));
const normalArceus = computed(() => mons.value.filter((m) => m.id === 493).length);
const plates = computed(() => (save.value as { under?: { plates?: Record<string, number> } } | null)?.under?.plates ?? {});
const overall = computed(() => (data.value ? matchups(data.value, opts.value).find((m) => m.key === 'overall') : undefined));
const grades = computed(() => (data.value && overall.value ? speciesGrades(data.value, overall.value, 0) : null));
const plateRows = computed(() =>
  plateForms.value
    .map((f) => ({
      form: f,
      type: f.rule!.plate!,
      owned: mons.value.some((m) => m.id === f.id) || !!save.value?.dex?.[f.id]?.caught,
      plate: (plates.value[f.rule!.plate!] ?? 0) > 0,
      grade: grades.value?.get(f.id)?.grade ?? null,
    }))
    .sort((a, b) => (b.grade ?? 0) - (a.grade ?? 0)),
);
/** Best form you can make now: plate in the bag, form not owned, by Overall grade. */
const nextForm = computed(() => plateRows.value.find((r) => r.plate && !r.owned) ?? null);
</script>

<template>
  <p v-if="!R" class="muted">No World Boss in this game data.</p>
  <p v-else-if="!save || !state" class="muted">Load your save to see the World Boss.</p>
  <template v-else>
    <div class="hero">
      <img :src="artUrl(493)" alt="" class="art" @error="($event.target as HTMLImageElement).src = spriteUrl(493)" />
      <div class="info">
        <small class="muted">World Boss · every week{{ state.n ? ` · edition ${state.n}` : '' }}</small>
        <b class="nm">{{ arceus?.name ?? 'Arceus' }}</b>
        <span class="chips"><TypeChip v-for="t in arceus?.types ?? []" :key="t" :type="t" /></span>
        <span class="phase" :class="PHASE[state.phase].cls">{{ PHASE[state.phase].label }}</span>
        <small v-if="state.phase === 'locked'" class="muted"
          >Win the {{ R.unlock[0].toUpperCase() + R.unlock.slice(1) }} League to take part.</small
        >
        <small v-else-if="state.until" class="muted"
          >{{ state.phase === 'shield' ? 'Shield holds until' : state.phase === 'capture' ? 'Catch window ends' : 'Next edition' }}
          {{ when(state.until) }} · in {{ left(state.until) }}</small
        >
        <small v-if="state.pct != null && state.phase === 'shield'" class="muted">Shield HP left: {{ Math.round(state.pct) }}%</small>
        <small v-if="state.boost > 1" class="gold">⚡ Damage ×{{ state.boost }} today (catch-up boost)</small>
        <small class="muted">
          {{
            state.fromGame
              ? `Status from the game's World Boss tile, read ${ago(live.wb!.at)} ago.`
              : 'Worked out from the clock and your save. Open the game (with the extension) to see if the community already broke the shield.'
          }}
        </small>
      </div>
      <div class="env">
        <span>Edition {{ when(state.start) }} → shield until {{ when(state.shieldEnd) }}</span>
        <span>Next edition {{ when(state.next) }}</span>
        <span v-if="state.phase === 'shield'"
          >Attacks left today: <b>{{ state.attacksLeft }} / {{ R.perDay }}</b> (resets {{ when(state.dayEnd) }})</span
        >
        <span v-if="state.dealt"
          >Your damage this week: <b>{{ num(state.dealt) }}</b></span
        >
        <span>Catch: {{ Math.round(R.catch * 100) }}% per Ball, for {{ R.captureH }} h after the shield falls</span>
      </div>
    </div>

    <h4>Today's attacks</h4>
    <p class="muted note">
      Damage is a formula, not a fight: each Pokémon deals its best attacking stat (Atk or Sp. Atk, at its level, ×{{
        1 + R.shinyStat
      }}
      shiny, ×{{ data?.rules.rankStat }} per rank) every second, ±{{ Math.round(R.spread * 100) }}%. A run lasts {{ R.runS }} s × (team
      power / {{ R.ref }})^{{ R.runExp }}, {{ R.minS }}–{{ R.maxS }} s, so stronger teams also hit longer: put your strongest together. Each
      Pokémon attacks once a day; types don't matter. Same picks as the game's auto team.
    </p>
    <p v-if="state.phase !== 'shield'" class="muted">No attacks now: these are the teams for the next shield.</p>
    <p v-if="!runs.length" class="muted">Nothing left to send today.</p>
    <div v-for="(r, i) in runs" :key="i" class="run">
      <div class="run-head">
        <b>Attack {{ i + 1 }}</b>
        <span class="muted">{{ r.dur.toFixed(0) }} s · ≈ {{ num(r.dmg) }} damage (±{{ Math.round(R.spread * 100) }}%)</span>
      </div>
      <TeamGrid
        :members="
          r.mons.map((x) => ({
            mon: x.mon,
            sp: byId.get(x.mon.id)!,
            line: `power ${num(x.power)} · ≈ ${num(x.dmg)}`,
          }))
        "
        clickable
        @open="(uid: string) => emit('open', uid)"
      />
    </div>

    <h4>Plates and Arceus forms</h4>
    <p class="muted note">
      Catch Arceus in the World Boss, then give it a plate from its summary screen: only a Normal Arceus takes one, the plate is used up and
      the change is permanent, so each form needs its own Arceus. Plates only come from the Underground (a plate matching the bay's theme
      type is ×4 more likely). In battle, Arceus takes whichever type you own suits each opponent best; each form at rank V gives all your
      Arceus +1% stats, and +20% with all 18. You have <b>{{ normalArceus }}</b> Normal Arceus.
    </p>
    <p v-if="nextForm" class="tip">
      Next: <b>{{ nextForm.form.name }}</b> (Overall grade {{ nextForm.grade?.toFixed(0) ?? '?' }}), the best form whose plate you hold.
      {{ normalArceus ? '' : 'Catch a Normal Arceus first.' }}
    </p>
    <div class="plates">
      <div v-for="p in plateRows" :key="p.form.id" class="plate" :class="{ dim: !p.owned && !p.plate }">
        <img :src="spriteUrl(p.form.id)" alt="" loading="lazy" />
        <TypeChip :type="p.type" />
        <small class="muted">grade {{ p.grade?.toFixed(0) ?? '–' }}</small>
        <small :class="p.owned ? 'ok' : p.plate ? 'gold' : 'muted'">{{
          p.owned ? '✔ form owned' : p.plate ? 'plate in bag' : 'plate: Underground'
        }}</small>
      </div>
    </div>
  </template>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: 140px 1fr auto;
  gap: 14px;
  align-items: center;
  padding: 10px;
  border: 2px solid var(--line);
  border-radius: 10px;
}
.art {
  width: 140px;
  height: 140px;
  object-fit: contain;
}
.info,
.env {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.env {
  font-size: var(--fs-caption);
}
.nm {
  font-size: 1.4em;
}
.chips {
  display: flex;
  gap: 4px;
}
.phase {
  font-weight: bold;
}
.live,
.ok {
  color: var(--green);
}
.gold {
  color: #f5c542;
}
.note {
  font-size: var(--fs-caption);
}
.run {
  margin: 10px 0;
}
.run-head {
  display: flex;
  gap: 10px;
  align-items: baseline;
  margin-bottom: 4px;
}
.tip {
  padding: 6px 10px;
  border: 2px solid var(--green);
  border-radius: 8px;
}
.plates {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 8px;
}
.plate {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px;
  border: 2px solid var(--line);
  border-radius: 8px;
}
.plate img {
  width: 48px;
  height: 48px;
  image-rendering: pixelated;
}
.plate.dim {
  opacity: 0.6;
}
</style>
