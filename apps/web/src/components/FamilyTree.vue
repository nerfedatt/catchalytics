<script setup lang="ts">
import { computed } from 'vue';
import { allSpecies, type Species } from '@pokecatch/core';
import { useGameData } from '../composables/gameData.ts';
import FamilyBranch, { type FamilyNode } from './FamilyBranch.vue';

const props = defineProps<{
  speciesId: number;
  shiny: boolean;
  /** Whether you own this species (in the current normal/shiny mode); omitted without a save. */
  isOwned?: (id: number) => boolean;
}>();
const emit = defineEmits<{ open: [id: number] }>();
const { data } = useGameData();

const byId = computed(() => new Map<number, Species>((data.value ? allSpecies(data.value) : []).map((s) => [s.id, s])));
const parentOf = computed(() => {
  const m = new Map<number, number>();
  for (const s of data.value?.species ?? []) for (const e of s.evo ?? []) m.set(e.to, s.id);
  return m;
});

/** Mega forms by base species, each with its stone (`megaStones` lists a species' stones in its forms' order). */
const megasOf = computed(() => {
  const stones = new Map<number, string[]>();
  for (const [key, base] of Object.entries(data.value?.megaStones ?? {})) stones.set(base, [...(stones.get(base) ?? []), key]);
  const m = new Map<number, { id: number; item?: string }[]>();
  const forms = (data.value?.forms ?? []).filter((f) => f.mega && f.base).sort((a, b) => a.id - b.id);
  for (const f of forms) {
    const list = m.get(f.base!) ?? [];
    list.push({ id: f.id, item: stones.get(f.base!)?.[list.length] });
    m.set(f.base!, list);
  }
  return m;
});

/** A form (Rotom form…) shows its base species' family; a Mega is in the tree itself, after its base. */
const current = computed(() => {
  const s = byId.value.get(props.speciesId);
  return s?.mega ? s.id : (s?.base ?? props.speciesId);
});
const baseOfCurrent = computed(() => byId.value.get(current.value)?.base ?? current.value);

/** The whole family, from its root. */
const root = computed<FamilyNode | null>(() => {
  let id = baseOfCurrent.value;
  const seen = new Set<number>();
  while (parentOf.value.has(id) && !seen.has(id)) {
    seen.add(id);
    id = parentOf.value.get(id)!;
  }
  const build = (sid: number, depth: number): FamilyNode => ({
    id: sid,
    kids:
      depth > 4
        ? []
        : [
            ...(byId.value.get(sid)?.evo ?? []).map((e) => ({ ...build(e.to, depth + 1), how: e })),
            // Like the game's family card: each Mega hangs off its base, its stone on the arrow.
            ...(megasOf.value.get(sid) ?? []).map((x) => ({ id: x.id, how: { to: x.id, item: x.item }, mega: true, kids: [] })),
          ],
  });
  const tree = build(id, 0);
  return tree.kids.length ? tree : null;
});
const size = computed(() => {
  const count = (n: FamilyNode): number => 1 + n.kids.reduce((a, k) => a + count(k), 0);
  return root.value ? count(root.value) : 0;
});
const ownedCount = computed(() => {
  if (!props.isOwned || !root.value) return null;
  const count = (n: FamilyNode): number => (props.isOwned!(n.id) ? 1 : 0) + n.kids.reduce((a, k) => a + count(k), 0);
  return count(root.value);
});
</script>

<template>
  <div v-if="root" class="family">
    <div class="ftitle">
      Family<span v-if="ownedCount != null" class="fcount" :class="{ full: ownedCount === size }">{{ ownedCount }} / {{ size }}</span>
    </div>
    <div class="ftree">
      <FamilyBranch :node="root" :current="current" :shiny="shiny" :is-owned="isOwned" @open="emit('open', $event)" />
    </div>
  </div>
</template>

<style scoped>
.family {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.ftitle {
  display: flex;
  gap: 10px;
  align-items: baseline;
  color: var(--muted);
  font-size: var(--fs-caption);
  text-transform: uppercase;
  letter-spacing: 1px;
}
.fcount.full {
  color: var(--green);
}
.ftree {
  overflow-x: auto;
  padding-bottom: 2px;
}
</style>
