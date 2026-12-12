<script lang="ts">
import type { Evolution } from '@pokecatch/core';

/** A family member and what it evolves into. `how` is the step that leads to it from its parent. */
export interface FamilyNode {
  id: number;
  how?: Evolution;
  /** A Mega form, reached with its stone (`how.item`; none for the legendary Megas). */
  mega?: boolean;
  kids: FamilyNode[];
}
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { allSpecies } from '@pokecatch/core';
import { artUrl, itemUrl, spriteUrl, useGameData } from '../composables/gameData.ts';

const props = defineProps<{
  node: FamilyNode;
  current: number;
  shiny: boolean;
  isOwned?: (id: number) => boolean;
}>();
const emit = defineEmits<{ open: [id: number] }>();
const { data } = useGameData();

/** Species and forms (Megas are family members too). */
const byId = computed(() => new Map((data.value ? allSpecies(data.value) : []).map((s) => [s.id, s])));
const nameOf = (id: number) => byId.value.get(id)?.name ?? `No. ${id}`;
const pretty = (key: string) => data.value?.itemNames?.[key] ?? key.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
/** Still art like the game's family card; the small sprite if the art is missing. */
const artFailed = ref(false);
/** Item icons the game's site doesn't have: show the item's name instead. */
const noIcon = ref(new Set<string>());
/** Picture area of a node. */
const PIC_W = 60;
const PIC_H = 52;
/** Crop the art to its opaque box (the game's SPRITE_BOUNDS) and scale it to fill the picture area. */
const artStyle = computed(() => {
  const b = byId.value.get(props.node.id)?.artBox;
  if (!b || artFailed.value) return {};
  const [x0, y0, x1, y1] = b;
  const k = Math.min(PIC_W / (x1 - x0), PIC_H / (y1 - y0), 2.5);
  const tx = PIC_W / 2 - ((x0 + x1) / 2) * k;
  const ty = PIC_H / 2 - ((y0 + y1) / 2) * k;
  return { position: 'absolute' as const, left: 0, top: 0, transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${k})` };
});
const owned = computed(() => (props.isOwned ? props.isOwned(props.node.id) : null));
/** More than two branches wrap into two rows, so wide families (Eevee, Tyrogue) stay short. */
const cols = computed(() => (props.node.kids.length > 2 ? Math.ceil(props.node.kids.length / 2) : 1));
const howText = (e: Evolution) =>
  [
    e.level ? `Lv. ${e.level}` : '',
    e.item ? pretty(e.item) : '',
    e.party ? `with ${nameOf(e.party)} in the team` : '',
    e.weather?.length ? `in ${e.weather.join(', ')}` : '',
    e.time ? `by ${e.time}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
</script>

<template>
  <div class="branch">
    <button
      class="node"
      :class="{ cur: node.id === current, own: owned === true, miss: owned === false }"
      :title="nameOf(node.id)"
      :disabled="node.id === current"
      @click="emit('open', node.id)"
    >
      <span class="pic" :style="{ width: `${PIC_W}px`, height: `${PIC_H}px` }">
        <img
          :src="artFailed ? spriteUrl(node.id, shiny) : artUrl(node.id, shiny, true)"
          alt=""
          loading="lazy"
          :class="{ small: artFailed }"
          :style="artStyle"
          @error="artFailed = true"
        />
      </span>
      <span>{{ nameOf(node.id) }}</span>
      <i v-if="shiny" class="shiny-mark" title="Shiny">✦</i>
    </button>
    <div v-if="node.kids.length" class="kids" :style="{ gridTemplateColumns: `repeat(${cols}, auto)` }">
      <div v-for="k in node.kids" :key="k.id" class="kid">
        <div class="edge" :title="k.how ? howText(k.how) : ''">
          <img
            v-if="k.how?.item && !noIcon.has(k.how.item)"
            :src="itemUrl(k.how.item)"
            alt=""
            class="item"
            @error="noIcon = new Set(noIcon).add(k.how.item)"
          />
          <span v-else-if="k.how?.item" class="lv">{{ pretty(k.how.item) }}</span>
          <span v-else-if="k.mega" class="lv">Mega</span>
          <span v-if="k.how?.level" class="lv">Lv. {{ k.how.level }}</span>
          <img v-if="k.how?.party" :src="spriteUrl(k.how.party)" alt="" class="party" />
          <span v-if="k.how?.weather?.length" class="lv">☂</span>
          <span v-if="k.how?.time" class="lv">{{ k.how.time === 'night' ? '🌙' : '☀️' }}</span>
          <span class="arrow">→</span>
        </div>
        <FamilyBranch :node="k" :current="current" :shiny="shiny" :is-owned="isOwned" @open="emit('open', $event)" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.branch {
  display: flex;
  align-items: center;
}
.kids {
  display: grid;
  gap: 4px 6px;
  align-items: center;
}
.kid {
  display: flex;
  align-items: center;
}
.edge {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  padding: 0 3px;
  color: var(--muted);
  font-size: var(--fs-micro);
  line-height: 1.1;
  white-space: nowrap;
}
.arrow {
  font-size: 14px;
  line-height: 1;
}
.item {
  width: 22px;
  height: 22px;
  image-rendering: pixelated;
}
.party {
  width: 26px;
  height: 26px;
  object-fit: contain;
}
.node {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 68px;
  padding: 2px 2px 1px;
  border: 2px solid var(--line);
  border-radius: var(--r-sm);
  background: color-mix(in srgb, var(--panel) 70%, transparent);
  color: var(--text);
  cursor: pointer;
}
.node:hover:not(:disabled) {
  border-color: var(--line-hover);
  background: var(--panel-2);
}
.node:disabled {
  cursor: default;
}
.node.own {
  border-color: color-mix(in srgb, var(--green) 70%, var(--line));
}
.node.miss {
  border-style: dashed;
}
.node.miss img {
  filter: grayscale(1) brightness(0.65);
}
.node.cur {
  border-color: var(--yellow);
  background: color-mix(in srgb, var(--yellow) 14%, var(--panel-2));
}
.pic {
  position: relative;
  display: block;
  overflow: hidden;
}
.pic img {
  max-width: none;
  image-rendering: pixelated;
}
.pic img.small {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 75%;
}
.node > span:last-child {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-micro);
}
.shiny-mark {
  position: absolute;
  top: 1px;
  right: 3px;
  font-style: normal;
  font-size: 11px;
  color: var(--yellow);
  text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.6);
}
</style>
