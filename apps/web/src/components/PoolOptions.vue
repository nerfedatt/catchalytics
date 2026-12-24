<script setup lang="ts">
import { usePoolOptions } from '../composables/sim.ts';
import CheckBox from './CheckBox.vue';
import PlaceIcon from './PlaceIcon.vue';

/** Who team suggestions may pick: the same three switches on every page. */
const opts = usePoolOptions();
</script>

<template>
  <span class="pool">
    <CheckBox
      v-model="opts.busy"
      title="Also pick Pokémon in the Day Care or away on an Underground expedition, as if you took them back first. They're marked on the team."
      >Include busy <PlaceIcon where="daycare" /><PlaceIcon where="underground"
    /></CheckBox>
    <CheckBox
      v-model="opts.levelUp"
      title="Weigh Pokémon below Lv100 at Lv100 (same rank, shiny and taste), as if you levelled them first: a ranked Pokémon restarts at Lv5 and only shows its rank once levelled. They're marked ⇡100 on the team."
      >Include level-ups <span class="up">⇡100</span></CheckBox
    >
    <CheckBox
      v-model="opts.rankUp"
      title="Weigh every Pokémon below rank V at rank V and Lv100 (same shiny and taste), as if you ranked it up and levelled it first. A rank-up needs Lv100, costs gems, and restarts the Pokémon at Lv5. They're marked ⇡R5 on the team."
      >Include rank-ups <span class="up">⇡R5</span></CheckBox
    >
  </span>
</template>

<style scoped>
.pool {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
}
.up {
  color: var(--green);
  font-size: var(--fs-micro);
}
</style>
