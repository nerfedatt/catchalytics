<script setup lang="ts">
import type { MonPlace } from '@pokecatch/core';

/** The game's own icon for where a busy Pokémon is (its Guide uses them for the Day Care and the Underground). */
defineProps<{ where: MonPlace }>();
const ICON: Partial<Record<MonPlace, { src: string; label: string }>> = {
  daycare: { src: 'https://pokecatch-online.app/assets/items/mystery-egg.png', label: 'In the Day Care' },
  underground: { src: 'https://pokecatch-online.app/assets/ui/explorer-kit.png', label: 'On an Underground expedition' },
  trade: { src: 'https://pokecatch-online.app/assets/ui/link-cable.svg', label: 'Offered in a trade' },
};
</script>

<template>
  <img v-if="ICON[where]" class="place" :src="ICON[where]!.src" :alt="ICON[where]!.label" :title="ICON[where]!.label" />
</template>

<style scoped>
.place {
  width: 18px;
  height: 18px;
  object-fit: contain;
  image-rendering: pixelated;
  vertical-align: middle;
}
</style>
