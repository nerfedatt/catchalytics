<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { allSpecies } from '@pokecatch/core';
import { artUrl, itemUrl, spriteUrl, useGameData } from '../composables/gameData.ts';

/** A Pokémon's still art cropped to its opaque box (as on the family card), with an item (its stone) in the corner. */
const props = withDefaults(defineProps<{ id: number; shiny?: boolean; item?: string; size?: number }>(), {
  shiny: false,
  item: undefined,
  size: 56,
});
const { data } = useGameData();
const box = computed(() => (data.value ? allSpecies(data.value).find((s) => s.id === props.id)?.artBox : undefined));
const failed = ref(false);
watch(
  () => props.id,
  () => (failed.value = false),
);
/** The art keeps room for the stone in the bottom-right corner. */
const area = computed(() => Math.round(props.size * (props.item ? 0.82 : 1)));
const style = computed(() => {
  const b = box.value;
  if (!b || failed.value) return { width: `${area.value}px`, height: `${area.value}px` };
  const [x0, y0, x1, y1] = b;
  const a = area.value;
  const k = Math.min(a / (x1 - x0), a / (y1 - y0), 3);
  const tx = a / 2 - ((x0 + x1) / 2) * k;
  const ty = a / 2 - ((y0 + y1) / 2) * k;
  return { position: 'absolute' as const, left: 0, top: 0, transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${k})` };
});
/** Item PNGs are 32×32 with a small gem in the middle: scaled up and centred on the bottom-right corner of the box. */
const stoneStyle = computed(() => {
  const w = Math.round(props.size * 0.9);
  const at = Math.round(props.size * 0.8 - w / 2);
  return { width: `${w}px`, height: `${w}px`, left: `${at}px`, top: `${at}px` };
});
</script>

<template>
  <span class="mon-pic" :style="{ width: `${size}px`, height: `${size}px` }">
    <span class="art" :style="{ width: `${area}px`, height: `${area}px` }">
      <img
        :src="failed ? spriteUrl(id, shiny) : artUrl(id, shiny, true)"
        alt=""
        loading="lazy"
        :class="{ fit: failed || !box }"
        :style="style"
        @error="failed = true"
      />
    </span>
    <img v-if="item" class="stone" :src="itemUrl(item)" alt="" :style="stoneStyle" />
  </span>
</template>

<style scoped>
.mon-pic {
  position: relative;
  display: inline-block;
  flex: none;
}
.art {
  position: absolute;
  left: 0;
  top: 0;
  overflow: hidden;
}
.art img {
  max-width: none;
  image-rendering: pixelated;
}
.art img.fit {
  object-fit: contain;
}
.stone {
  position: absolute;
  max-width: none;
  pointer-events: none;
  image-rendering: pixelated;
}
</style>
