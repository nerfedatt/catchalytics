<script setup lang="ts">
import type { SaveMon, Species } from '@pokecatch/core';
import { spriteUrl } from '../composables/gameData.ts';
import { useSave } from '../composables/save.ts';
import { roman } from '../ui.ts';
import PlaceIcon from './PlaceIcon.vue';

/** A short reason on a card; the tip shows on hover. */
export interface TeamChip {
  label: string;
  tip: string;
  tone: 'good' | 'warn' | 'info';
}

/**
 * A team as cards, at least a sixth of the row each: sprite, name, rank, level, an optional line and reason chips. A
 * Pokémon out of the PC (Day Care, Underground) gets the game's icon for where it is; `potential` marks one weighed at Lv100, `rankUp` one weighed at rank V.
 * The `below` slot (per card, with its `index`) holds controls that don't open the card.
 */
defineProps<{
  members: {
    mon: SaveMon;
    sp: Species;
    line?: string;
    tag?: string;
    /** The tag's colour: green by default ("New"), orange for a warning ("Out"). */
    tagTone?: 'warn';
    dim?: boolean;
    chips?: TeamChip[];
    potential?: boolean;
    rankUp?: boolean;
  }[];
  /** Cards open the Pokémon's detail (emits `open` with its save uid). */
  clickable?: boolean;
}>();
const emit = defineEmits<{ open: [uid: string] }>();
const { places } = useSave();
const placeOf = (uid: string) => places.value.get(uid) ?? 'pc';
</script>

<template>
  <div class="tgrid">
    <div
      v-for="(m, i) in members"
      :key="m.mon.uid"
      class="tmon"
      :class="{ dim: m.dim, click: clickable, busy: placeOf(m.mon.uid) !== 'pc' }"
      :role="clickable ? 'button' : undefined"
      :tabindex="clickable ? 0 : undefined"
      @click="clickable && emit('open', m.mon.uid)"
      @keydown.enter="clickable && emit('open', m.mon.uid)"
    >
      <span v-if="m.mon.rank" class="rank">{{ roman(m.mon.rank) }}</span>
      <span v-if="m.tag || placeOf(m.mon.uid) !== 'pc'" class="corner">
        <span v-if="m.tag" class="tag" :class="m.tagTone">{{ m.tag }}</span>
        <PlaceIcon v-if="placeOf(m.mon.uid) !== 'pc'" class="where" :where="placeOf(m.mon.uid)" />
      </span>
      <img :src="spriteUrl(m.mon.id, !!m.mon.shiny)" :alt="m.sp.name" loading="lazy" />
      <b><span v-if="m.mon.shiny" class="gold">✦</span> {{ m.sp.name }}</b>
      <small class="muted"
        >Lv. {{ m.mon.level }}<span v-if="m.rankUp" class="up" title="Weighed at rank V and Lv100: rank it up first"> ⇡R5</span
        ><span v-else-if="m.potential && m.mon.level < 100" class="up" title="Weighed at Lv100: level it up first"> ⇡100</span></small
      >
      <small v-if="m.line" class="line">{{ m.line }}</small>
      <span v-if="m.chips?.length" class="chips">
        <span v-for="c in m.chips" :key="c.label" class="chip" :class="c.tone" :title="c.tip">{{ c.label }}</span>
      </span>
      <div v-if="$slots.below" class="below" @click.stop @keydown.stop><slot name="below" :index="i" /></div>
    </div>
  </div>
</template>
<style scoped>
/* The swap picker: at the card's bottom, as wide as the card, its label cut short; the card's own sprite stands in for its icon. */
.below {
  align-self: stretch;
  min-width: 0;
  margin-top: auto;
  padding-top: 6px;
}
.below :deep(.psel) {
  display: block;
  width: 100%;
}
.below :deep(.trigger) {
  padding: 0 8px;
}
.below :deep(.trigger > .ico) {
  display: none;
}
.tgrid {
  display: grid;
  /* Six columns on wide screens (gap 8px ×5), fewer when a sixth gets narrower than 140px. */
  grid-template-columns: repeat(auto-fill, minmax(max(140px, calc((100% - 40px) / 6)), 1fr));
  gap: 8px;
}
.tmon {
  position: relative;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 8px 6px;
  border-radius: var(--r-md);
  border: 2px solid var(--line);
  background: var(--panel-2);
  box-shadow: 0 3px 0 rgba(0, 0, 0, 0.4);
  text-align: center;
}
.tmon.click {
  cursor: pointer;
}
.tmon.click:hover,
.tmon.click:focus-visible {
  border-color: var(--line-hover);
}
.tmon.busy {
  border-style: dashed;
}
/* Top-right: the tag (Out…) and the icon of where a busy Pokémon is. */
.corner {
  position: absolute;
  top: 4px;
  right: 4px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.tmon .where {
  width: 32px;
  height: 32px;
}
.up {
  color: var(--green);
}
.tmon.dim {
  opacity: 0.55;
}
.tmon img {
  width: 60px;
  height: 60px;
  object-fit: contain;
}
.tmon b {
  font-weight: 400;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.rank {
  position: absolute;
  top: 4px;
  left: 6px;
  color: var(--yellow);
}
.tag {
  padding: 0 4px;
  border-radius: var(--r-xs);
  background: var(--green);
  color: var(--ink);
  font-size: var(--fs-micro);
}
.tag.warn {
  background: var(--orange);
}
.line {
  color: var(--text-2);
  font-size: var(--fs-micro);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 3px;
  margin-top: 4px;
}
.chip {
  padding: 0 4px;
  border-radius: var(--r-xs);
  border: 1px solid var(--line);
  color: var(--text-2);
  font-size: var(--fs-micro);
  line-height: 1.3;
  cursor: help;
}
.chip.good {
  border-color: var(--green-dark);
  color: var(--green);
}
.chip.warn {
  border-color: var(--orange-dark);
  color: var(--orange);
}
</style>
