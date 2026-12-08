import { shallowRef } from 'vue';

/** One shared tooltip for every type badge on the page (cheaper than one per badge). */
export const typeTip = shallowRef<{ type: string; x: number; y: number } | null>(null);

export function showTypeTip(type: string, el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  typeTip.value = { type, x: r.left + r.width / 2, y: r.bottom };
}

export function hideTypeTip(): void {
  typeTip.value = null;
}
