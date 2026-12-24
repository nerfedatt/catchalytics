<script setup lang="ts" generic="T extends string | number">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { PixelOption } from '../ui.ts';

/** The game's sort menu: a button that opens a list with section titles, the current choice in yellow with a check. */
const props = defineProps<{
  options: PixelOption<T>[];
  /** Text before the current value on the button, e.g. "Sort". */
  prefix?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Shows the Descending / Ascending switch on top (v-model:desc). */
  withDir?: boolean;
  align?: 'left' | 'right';
  /** Shows a search field on top of the list that filters the options by label. */
  searchable?: boolean;
  /** Bigger sprites (Pokémon pickers). */
  big?: boolean;
}>();
const model = defineModel<T>({ required: true });
const desc = defineModel<boolean>('desc', { default: true });

const open = ref(false);
const root = ref<HTMLElement | null>(null);
const current = computed(() => props.options.find((o) => o.value === model.value));
const query = ref('');
const search = ref<HTMLInputElement | null>(null);
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const shown = computed(() => {
  const q = fold(query.value.trim());
  return q ? props.options.filter((o) => fold(o.label).includes(q) || fold(o.group ?? '').includes(q)) : props.options;
});
/** Sideways shift (px) that keeps the open menu on screen, e.g. from a picker in a right-hand card on a phone. */
const shift = ref(0);
const menu = ref<HTMLElement | null>(null);
watch(open, async (o) => {
  shift.value = 0;
  if (!o) return;
  query.value = '';
  await nextTick();
  const r = menu.value?.getBoundingClientRect();
  if (r) {
    const room = document.documentElement.clientWidth - 8;
    shift.value = r.right > room ? Math.max(room - r.right, 8 - r.left) : 0;
  }
  if (props.searchable) search.value?.focus();
});
const onSearchKey = (e: KeyboardEvent) => {
  if (e.key === 'Enter' && shown.value.length) pick(shown.value[0]);
};
const pick = (o: PixelOption<T>) => {
  if (o.disabled) return;
  model.value = o.value;
  open.value = false;
};
const showGroup = (i: number) => {
  const g = shown.value[i].group;
  return !!g && (i === 0 || shown.value[i - 1].group !== g);
};

const onDoc = (e: MouseEvent) => {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false;
};
const onKey = (e: KeyboardEvent) => {
  if (open.value && e.key === 'Escape') open.value = false;
};
onMounted(() => {
  document.addEventListener('mousedown', onDoc);
  document.addEventListener('keydown', onKey);
});
onUnmounted(() => {
  document.removeEventListener('mousedown', onDoc);
  document.removeEventListener('keydown', onKey);
});
</script>

<template>
  <div ref="root" class="psel" :class="{ open, big }">
    <button type="button" class="trigger" :disabled="disabled" :aria-expanded="open" @click="open = !open">
      <img v-if="current?.img" :src="current.img" alt="" class="ico" />
      <span class="val">
        <span v-if="prefix" class="pre">{{ prefix }}</span>
        {{ current?.label ?? placeholder ?? '–' }}
        <span v-if="withDir" class="dir">{{ desc ? '↓' : '↑' }}</span>
      </span>
      <i class="chev" />
    </button>
    <div
      v-if="open"
      ref="menu"
      class="menu"
      :class="align ?? 'left'"
      :style="shift ? { transform: `translateX(${shift}px)` } : undefined"
      role="listbox"
    >
      <div v-if="withDir" class="dirs">
        <button type="button" :class="{ on: desc }" @click="desc = true">↓ Descending</button>
        <button type="button" :class="{ on: !desc }" @click="desc = false">↑ Ascending</button>
      </div>
      <input
        v-if="searchable"
        ref="search"
        v-model="query"
        class="input search"
        type="search"
        placeholder="Search…"
        aria-label="Search the options"
        @keydown="onSearchKey"
      />
      <div class="list">
        <p v-if="!shown.length" class="none">No match</p>
        <template v-for="(o, i) in shown" :key="String(o.value)">
          <span v-if="showGroup(i)" class="grp">{{ o.group }}</span>
          <button
            type="button"
            class="item"
            role="option"
            :aria-selected="o.value === model"
            :class="{ on: o.value === model }"
            :disabled="o.disabled"
            @click="pick(o)"
          >
            <img v-if="o.img" :src="o.img" alt="" class="ico" />
            <span class="lbl">{{ o.label }}</span>
            <span v-if="o.value === model" class="tick">✓</span>
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.psel {
  position: relative;
  display: inline-block;
  min-width: 0;
}
.trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: var(--control-h);
  padding: 0 12px;
  border: 2px solid var(--line);
  border-radius: var(--r-sm);
  background: var(--panel-2);
  font-size: var(--fs-sm);
  cursor: pointer;
  box-shadow: 0 3px 0 rgba(0, 0, 0, 0.45);
}
.trigger:hover:not(:disabled),
.open .trigger {
  border-color: var(--yellow);
}
.trigger:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.val {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.pre {
  color: var(--muted);
  margin-right: 2px;
}
.dir {
  color: var(--yellow);
  margin-left: 2px;
}
.chev {
  flex: none;
  width: 10px;
  height: 6px;
  background: var(--chevron) no-repeat center / contain;
  transition: transform 0.12s;
}
.open .chev {
  transform: rotate(180deg);
}
.ico {
  flex: none;
  width: 28px;
  height: 28px;
  margin: -4px 0;
  object-fit: contain;
}
.big .ico {
  width: 40px;
  height: 40px;
  margin: -8px -2px;
  image-rendering: pixelated;
}
.big .item .ico {
  width: 48px;
  height: 48px;
  margin: -6px -4px;
}
.big .item {
  min-height: 44px;
}
.search {
  width: 100%;
  margin-bottom: 6px;
}
.none {
  margin: 6px 10px;
  color: var(--muted);
  font-size: var(--fs-sm);
}
.menu {
  position: absolute;
  top: calc(100% + 8px);
  z-index: 45;
  min-width: max(100%, 220px);
  max-width: calc(100vw - 16px);
  padding: 8px;
  background: var(--panel);
  border: 2px solid var(--line);
  border-radius: var(--r-md);
  box-shadow: 0 8px 0 rgba(0, 0, 0, 0.5);
}
.menu.left {
  left: 0;
}
.menu.right {
  right: 0;
}
.dirs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  margin-bottom: 6px;
  border-radius: var(--r-sm);
  background: var(--panel-2);
}
.dirs button {
  height: 32px;
  border: 2px solid transparent;
  border-radius: var(--r-sm);
  background: none;
  color: var(--text-2);
  font-size: var(--fs-sm);
  white-space: nowrap;
  cursor: pointer;
}
.dirs button:hover {
  color: var(--text);
}
.dirs button.on {
  border-color: var(--yellow);
  color: var(--yellow);
}
.list {
  display: flex;
  flex-direction: column;
  max-height: 340px;
  overflow-y: auto;
}
.grp {
  padding: 8px 10px 4px;
  font-size: var(--fs-micro);
  letter-spacing: 1px;
  text-transform: uppercase;
  color: var(--muted);
}
.item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 4px 10px;
  border: 0;
  border-radius: var(--r-sm);
  background: none;
  font-size: var(--fs-sm);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.item:hover:not(:disabled) {
  background: var(--panel-2);
}
.item.on {
  background: color-mix(in srgb, var(--yellow) 12%, var(--panel-2));
  color: var(--yellow);
}
.item:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.lbl {
  flex: 1;
}
.tick {
  color: var(--yellow);
}
</style>
