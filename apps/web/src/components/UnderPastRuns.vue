<script setup lang="ts">
import { computed } from 'vue';
import type { UnderLogEntry } from '@pokecatch/core';
import { speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';

/** A theme's past expeditions, from the game's own log in the save: the deepest first, then the latest ones. */
const props = defineProps<{
  runs: UnderLogEntry[];
  /** How many were taken back in all. */ total: number;
  /** uids you can send. */ ready: (uid: string) => boolean;
}>();
const emit = defineEmits<{ use: [uids: string[]] }>();
const { data } = useGameData();

const name = (id: number) => (data.value ? speciesById(data.value).get(id)?.name : '') ?? '';
const rows = computed(() =>
  props.runs.map(([floor, from, time, mons]) => ({
    floor,
    from,
    day: new Date(time).toLocaleDateString([], { day: 'numeric', month: 'short' }),
    mons: mons.map(([uid, id, shiny]) => ({ uid, id, shiny: !!shiny, ready: props.ready(uid) })),
  })),
);
</script>

<template>
  <details class="past">
    <summary>
      Past runs here <small class="muted">· best floor {{ rows[0].floor }} · {{ total }} in all</small>
    </summary>
    <div v-for="(r, i) in rows" :key="i" class="run">
      <span class="fl"
        >Floor <b class="gold">{{ r.floor }}</b> <small class="muted">from {{ r.from }} · {{ r.day }}</small></span
      >
      <span class="mons">
        <img
          v-for="m in r.mons"
          :key="m.uid"
          :src="spriteUrl(m.id, m.shiny)"
          :alt="name(m.id)"
          :title="`${m.shiny ? '✦ ' : ''}${name(m.id)}${m.ready ? '' : ': not available now'}`"
          :class="{ off: !m.ready }"
        />
      </span>
      <button
        class="btn small"
        :disabled="!r.mons.some((m) => m.ready)"
        @click="
          emit(
            'use',
            r.mons.filter((m) => m.ready).map((m) => m.uid),
          )
        "
      >
        Use again
      </button>
    </div>
  </details>
</template>

<style scoped>
.past {
  font-size: var(--fs-sm);
}
summary {
  cursor: pointer;
}
.run {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin-top: 4px;
}
.fl {
  min-width: 190px;
}
.mons {
  flex: 1;
  display: inline-flex;
}
.mons img {
  width: 40px;
  height: 40px;
  object-fit: contain;
  image-rendering: pixelated;
}
.mons .off {
  filter: grayscale(1) brightness(0.6);
}
</style>
