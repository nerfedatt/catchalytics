<script setup lang="ts">
import type { SaveMon, Species } from '@pokecatch/core';
import { spriteUrl } from '../composables/gameData.ts';
import { roman } from '../ui.ts';

/** A short reason on a card; the tip shows on hover. */
export interface TeamChip {
  label: string;
  tip: string;
  tone: 'good' | 'warn' | 'info';
}

/** A team as cards: sprite, name, rank, level, an optional line (damage share, grade…) and optional reason chips. */
defineProps<{ members: { mon: SaveMon; sp: Species; line?: string; tag?: string; dim?: boolean; chips?: TeamChip[] }[] }>();
</script>

<template>
  <div class="tgrid">
    <div v-for="m in members" :key="m.mon.uid" class="tmon" :class="{ dim: m.dim }">
      <span v-if="m.mon.rank" class="rank">{{ roman(m.mon.rank) }}</span>
      <span v-if="m.tag" class="tag">{{ m.tag }}</span>
      <img :src="spriteUrl(m.mon.id, !!m.mon.shiny)" :alt="m.sp.name" loading="lazy" />
      <b><span v-if="m.mon.shiny" class="gold">✦</span> {{ m.sp.name }}</b>
      <small class="muted">Lv. {{ m.mon.level }}</small>
      <small v-if="m.line" class="line">{{ m.line }}</small>
      <span v-if="m.chips?.length" class="chips">
        <span v-for="c in m.chips" :key="c.label" class="chip" :class="c.tone" :title="c.tip">{{ c.label }}</span>
      </span>
    </div>
  </div>
</template>
<style scoped>
.tgrid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(108px, 1fr));
  gap: 8px;
}
.tmon {
  position: relative;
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
  position: absolute;
  top: 4px;
  right: 4px;
  padding: 0 4px;
  border-radius: var(--r-xs);
  background: var(--green);
  color: var(--ink);
  font-size: var(--fs-micro);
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
