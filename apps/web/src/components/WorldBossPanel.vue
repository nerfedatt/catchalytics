<script setup lang="ts">
import { computed, ref } from 'vue';
import { allSpecies, wbPlan, type Species, type TypeKey } from '@pokecatch/core';
import PixelSelect from './PixelSelect.vue';
import TeamGrid from './TeamGrid.vue';
import TypeChip from './TypeChip.vue';
import { artUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { live } from '../composables/extension.ts';
import { useSave } from '../composables/save.ts';
import { useWorldBoss } from '../composables/worldBoss.ts';
import type { PixelOption } from '../ui.ts';

const emit = defineEmits<{ open: [uid: string] }>();
const { data } = useGameData();
const { save } = useSave();
const { now, state, types } = useWorldBoss();

const R = computed(() => data.value?.rules.worldBoss ?? null);
const byId = computed(() => new Map<number, Species>(data.value ? allSpecies(data.value).map((s) => [s.id, s]) : []));
const arceus = computed(() => byId.value.get(493));

// ---- Attacks: on the first shield, or on the second one's current bar ----
const second = computed(() => state.value?.second ?? null);
const shieldPick = ref<1 | 2 | null>(null);
const shield = computed<1 | 2>(() => shieldPick.value ?? (second.value ? 2 : 1));
const shieldOptions: PixelOption<1 | 2>[] = [
  { value: 1, label: 'First shield' },
  { value: 2, label: 'Second shield' },
];
/** The bar's type: the game's own when its tile shows it, else yours ('' : no bonus counted). */
const barPick = ref<TypeKey | null>(null);
const bar = computed<TypeKey>(() => barPick.value ?? second.value?.type ?? types.value[0] ?? '');
const barOptions = computed<PixelOption<TypeKey>[]>(() => [
  { value: '', label: 'Not known yet' },
  ...Object.entries(data.value?.types ?? {}).map(([value, t]) => ({ value, label: t.name })),
]);
const open2 = computed(() => second.value?.phase === 'shield');
/** The teams shown are for now (else for the next time that shield is up). */
const live1 = computed(() => (shield.value === 2 ? open2.value : state.value?.phase === 'shield'));
const runs = computed(() => {
  const d = data.value,
    s = state.value;
  if (!d || !save.value || !s) return [];
  if (shield.value === 2)
    return wbPlan(d, save.value, s, {
      type: bar.value || null,
      used: open2.value ? second.value!.used : new Set(),
      attacksLeft: open2.value ? second.value!.attacksLeft : d.rules.worldBoss!.perDay,
    });
  return wbPlan(d, save.value, live1.value ? s : { ...s, used: new Set(), attacksLeft: d.rules.worldBoss!.perDay, boost: 1 });
});
/** The raid's end is the countdown shown (else, once caught, the next edition). */
const untilRaidEnd = computed(() => {
  const s = state.value;
  return !!s?.raidEnd && !!s.until && Math.abs(s.raidEnd - s.until) < 300_000;
});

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
          >{{ state.phase === 'shield' ? 'Shield holds until' : state.phase === 'capture' || untilRaidEnd ? 'Raid ends' : 'Next edition' }}
          {{ when(state.until) }} · in {{ left(state.until) }}</small
        >
        <small v-if="state.pct != null && state.phase === 'shield'" class="muted">Shield HP left: {{ Math.round(state.pct) }}%</small>
        <small v-if="second" :class="second.phase === 'locked' ? 'muted' : 'gold'">{{
          second.phase === 'fallen'
            ? 'Second shield down: Arceus Elite is open'
            : second.phase === 'locked'
              ? 'Second shield: catch Arceus to take part'
              : `Second shield up${second.pct != null ? `: ${Math.round(second.pct)}% left` : ''}`
        }}</small>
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
        <span v-else-if="open2"
          >Second shield attacks left today: <b>{{ second!.attacksLeft }} / {{ R.perDay }}</b> (resets {{ when(second!.dayEnd) }})</span
        >
        <span v-if="state.dealt"
          >Your damage this week: <b>{{ num(state.dealt) }}</b></span
        >
        <span>Catch: {{ Math.round(R.catch * 100) }}% per Ball, for {{ R.captureH }} h after the shield falls</span>
      </div>
    </div>

    <div class="attacks">
      <h4>{{ live1 ? "Today's attacks" : 'Attack teams' }}</h4>
      <template v-if="R.typeBonus">
        <PixelSelect
          :model-value="shield"
          :options="shieldOptions"
          aria-label="Shield"
          @update:model-value="(v: 1 | 2) => (shieldPick = v)"
        />
        <PixelSelect
          v-if="shield === 2"
          :model-value="bar"
          :options="barOptions"
          prefix="Bar type"
          searchable
          aria-label="Type of the current bar"
          @update:model-value="(v: TypeKey) => (barPick = v)"
        />
      </template>
    </div>
    <p class="muted note">
      Damage is a formula, not a fight: each Pokémon deals its best attacking stat (Atk or Sp. Atk, at its level, ×{{
        1 + R.shinyStat
      }}
      shiny, ×{{ data?.rules.rankStat }} per rank) every second, ±{{ Math.round(R.spread * 100) }}%. A run lasts {{ R.runS }} s × (team
      power / {{ R.ref }})^{{ R.runExp }}, {{ R.minS }}–{{ R.maxS }} s, so stronger teams also hit longer: put your strongest together. Each
      Pokémon attacks once a day and Arceus can't.
      <template v-if="shield === 1">Types don't matter here. Same picks as the game's auto team.</template>
      <template v-else
        >A Pokémon with a type super effective on the current bar deals ×{{ R.typeBonus }} (💥). The bars' types show one at a time in the
        game: check the bar just before you attack, and pick its type above.</template
      >
    </p>
    <p v-if="shield === 2 && second?.phase === 'fallen'" class="muted">The second shield is down: these are teams for the next one.</p>
    <p v-else-if="!live1" class="muted">No attacks now: these are the teams for the next time this shield is up.</p>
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
            line: `${x.strong ? '💥 ' : ''}power ${num(x.power)} · ≈ ${num(x.dmg)}`,
          }))
        "
        clickable
        @open="(uid: string) => emit('open', uid)"
      />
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
.attacks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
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
</style>
