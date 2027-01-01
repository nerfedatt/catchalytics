<script setup lang="ts">
import { computed } from 'vue';
import { allMons, arceusBonus, arceusForm, matchups } from '@pokecatch/core';
import TypeChip from './TypeChip.vue';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { speciesGrades, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { roman } from '../ui.ts';

// Arceus and its 17 type forms: which you own, their ranks (rank V forms raise every Arceus's stats), plates and Supreme gems.
const { data } = useGameData();
const { save } = useSave();
const opts = useUndergroundOptions();

const mons = computed(() => (save.value ? allMons(save.value).map((x) => x.mon) : []));
const normalArceus = computed(() => mons.value.filter((m) => m.id === 493).length);
const under = computed(() => (save.value as { under?: { plates?: Record<string, number>; gems?: Record<string, number> } } | null)?.under);
const overall = computed(() => (data.value ? matchups(data.value, opts.value).find((m) => m.key === 'overall') : undefined));
const grades = computed(() => (data.value && overall.value ? speciesGrades(data.value, overall.value, 0) : null));
const rows = computed(() => {
  const d = data.value;
  if (!d) return [];
  const plated = (d.forms ?? []).flatMap((f) => (f.base === 493 && f.rule?.plate ? [f.rule.plate] : []));
  return ['normal', ...plated]
    .map((type) => {
      const id = arceusForm(d, type);
      const mine = mons.value.filter((m) => m.id === id);
      return {
        id,
        type,
        owned: mine.length > 0,
        caught: !!save.value?.dex?.[id]?.caught,
        rank: Math.max(0, ...mine.map((m) => m.rank ?? 0)),
        shiny: mine.some((m) => m.shiny),
        plate: id !== 493 && (under.value?.plates?.[type] ?? 0) > 0,
        gems: under.value?.gems?.[`${type}:4`] ?? 0,
        grade: grades.value?.get(id)?.grade ?? null,
      };
    })
    .sort((a, b) => (b.grade ?? 0) - (a.grade ?? 0));
});
const rankV = computed(() => rows.value.filter((r) => r.rank >= 5).length);
const bonus = computed(() => (data.value && save.value ? arceusBonus(save.value, data.value) : 0));
/** Best form you can make now: plate in the bag, form not owned, by Overall grade. */
const next = computed(() => rows.value.find((r) => r.plate && !r.owned && !r.caught) ?? null);
const typeName = (t: string) => data.value?.types[t]?.name ?? t;
</script>

<template>
  <h4>Arceus forms</h4>
  <p class="muted note">
    Give a Normal Arceus a plate from its summary screen: the plate is used up and the change is permanent, so each form needs its own
    Arceus. Plates only come from the Underground (a plate matching the bay's theme type is ×4 more likely). In battle, Arceus takes
    whichever type you own suits each opponent best, except in the Battle Tower. Each form at rank V gives all your Arceus +{{
      Math.round((data?.rules.arceusStat?.form ?? 0.01) * 100)
    }}% stats, and all {{ rows.length }} give +{{ Math.round((data?.rules.arceusStat?.all ?? 0.2) * 100) }}%.
  </p>
  <p class="muted">
    Rank V forms: <b>{{ rankV }} / {{ rows.length }}</b> (+{{ Math.round(bonus * 100) }}% stats) · Normal Arceus: <b>{{ normalArceus }}</b>
  </p>
  <p v-if="next" class="tip">
    Next: <b>{{ typeName(next.type) }}</b> (Overall grade {{ next.grade?.toFixed(0) ?? '?' }}), the best form whose plate you hold.
    {{ normalArceus ? '' : 'Catch a Normal Arceus first.' }}
  </p>
  <div class="plates">
    <div v-for="p in rows" :key="p.id" class="plate" :class="{ dim: !p.owned && !p.plate }">
      <img :src="spriteUrl(p.id, p.shiny)" alt="" loading="lazy" />
      <TypeChip :type="p.type" />
      <small class="muted">grade {{ p.grade?.toFixed(0) ?? '–' }}</small>
      <small :class="p.owned ? 'ok' : p.plate ? 'gold' : 'muted'"
        ><span v-if="p.shiny" class="gold">✦ </span
        >{{
          p.owned
            ? `✔ ${p.rank ? `rank ${roman(p.rank)}` : 'owned'}`
            : p.caught
              ? 'caught before'
              : p.plate
                ? 'plate in bag'
                : p.id === 493
                  ? 'World Boss'
                  : 'plate: Underground'
        }}</small
      >
      <small :class="p.gems ? 'gold' : 'muted'" title="Supreme gems of this type">💎 {{ p.gems }}</small>
    </div>
  </div>
</template>

<style scoped>
.ok {
  color: var(--green);
}
.gold {
  color: #f5c542;
}
.note {
  font-size: var(--fs-caption);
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
