<script setup lang="ts">
/**
 * Pixel checkbox: a real (hidden) input for keyboard and screen readers, drawn as the game's square box with a pixel tick.
 * Add class="chip" to draw it as a filter chip that lights up when checked.
 */
defineProps<{ disabled?: boolean }>();
const checked = defineModel<boolean>({ required: true });
</script>

<template>
  <label class="cbx" :class="{ on: checked, off: disabled }">
    <input v-model="checked" type="checkbox" :disabled="disabled" />
    <span class="box" aria-hidden="true" />
    <span class="txt"><slot /></span>
  </label>
</template>

<style scoped>
.cbx {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  user-select: none;
}
.cbx.off {
  opacity: 0.45;
  cursor: not-allowed;
}
input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  margin: 0;
  pointer-events: none;
}
.box {
  flex: none;
  position: relative;
  width: 20px;
  height: 20px;
  border: 2px solid var(--line-hover);
  border-radius: var(--r-xs);
  background: var(--sunken);
  box-shadow:
    inset 0 2px 0 rgba(0, 0, 0, 0.35),
    0 2px 0 rgba(0, 0, 0, 0.45);
  transition:
    background 0.1s,
    border-color 0.1s;
}
.box::after {
  content: '';
  position: absolute;
  inset: 0;
  margin: auto;
  width: 12px;
  height: 10px;
  background: var(--tick) no-repeat center / contain;
  transform: scale(0);
  transition: transform 0.1s steps(2);
}
.cbx:not(.off):hover .box {
  border-color: var(--yellow);
}
.cbx.on .box {
  background: var(--yellow);
  border-color: var(--yellow);
  box-shadow:
    inset 0 -3px 0 rgba(0, 0, 0, 0.25),
    0 2px 0 rgba(0, 0, 0, 0.45);
}
.cbx.on .box::after {
  transform: scale(1);
}
input:focus-visible + .box {
  outline: 2px solid var(--yellow);
  outline-offset: 2px;
}
.cbx:not(.off):active .box {
  transform: translateY(1px);
}
/* As a filter chip: the chip itself lights up, so the box can be smaller. */
.cbx.chip .box {
  width: 16px;
  height: 16px;
}
.cbx.chip.on {
  border-color: var(--yellow);
  color: var(--yellow);
  background: color-mix(in srgb, var(--yellow) 12%, var(--panel-2));
}
</style>
