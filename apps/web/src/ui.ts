import type { GameData } from '@pokecatch/core';

export const roman = (n?: number): string => ['', 'I', 'II', 'III', 'IV', 'V'][n ?? 0] ?? String(n);

export const GRADE_COLORS: Record<string, string> = { S: '#ffcb05', A: '#4cc96a', B: '#3b9cf5', C: '#9aa3bb', D: '#5d6480' };
export const gradeColor = (l: string): string => GRADE_COLORS[l] ?? '#888';

export const STAT_LABELS: Record<string, string> = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };
export const STAT_COLORS: Record<string, string> = {
  hp: '#4cc96a',
  atk: '#ff8f4a',
  def: '#ffcb05',
  spa: '#5aa0ff',
  spd: '#a86bff',
  spe: '#ff6b9a',
};

/** Rarity tiers shown in filters (the game's colours). Mega and unique tiers don't apply to species here. */
export const tiersOf = (d: GameData) => d.tiers.slice(0, 4).map((t, i) => ({ ...t, index: i }));

/** Rarity icons, after the game's filter panel. */
export const TIER_ICONS: Record<string, string> = { common: '●', uncommon: '◆', rare: '▲', legendary: '★', mega: '⬢' };

/** One choice of a PixelSelect. */
export interface PixelOption<V> {
  value: V;
  label: string;
  /** Section title shown above the first option of each group. */
  group?: string;
  /** Sprite or icon shown before the label. */
  img?: string;
  disabled?: boolean;
}

/**
 * Background for a type or colour badge with white text: light colours (Ice, Steel, Electric, Ground…)
 * are pushed to a deeper tone so the text stays readable.
 */
export function badgeBg(hex: string | undefined): string {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return hex ?? '#666';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  if (lum < 0.3) return hex;
  // Darken more the lighter it is (Ice and Steel most).
  const keep = Math.round(100 - Math.min(45, (lum - 0.3) * 120));
  return `color-mix(in srgb, ${hex} ${keep}%, #10131f)`;
}

/** Card glow strength per rarity, after the game's .tglow (alpha at the corner, reach). */
export const TIER_GLOW: Record<string, [number, number]> = {
  common: [20, 34],
  uncommon: [30, 48],
  rare: [38, 66],
};
