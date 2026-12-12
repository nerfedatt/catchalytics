// AFK Guide variants: every form of every species (Vivillon patterns, Furfrou trims, Unown letters, Rotom…), owned or not,
// and how each comes about. Forms don't count toward dex completion; this is for collectors. Random picks (pattern,
// gender, tastes) are shown as odds or rules, never predicted.
import { allSpecies } from './forms.ts';
import { huntTargets, type HuntSource } from './hunt.ts';
import type { RawSave } from './save.ts';
import type { GameData, Species } from './types.ts';

export interface VariantForm {
  species: Species;
  owned: boolean;
  shiny: boolean;
  /** Places and ways from the hunt list (missing forms only). */
  sources: HuntSource[];
  best?: HuntSource;
  /** The game's rule for this form, in words. */
  rules: string[];
  /** Only by trade for you (a Vivillon pattern of another time-zone region). */
  tradeOnly?: boolean;
}

export interface VariantFamily {
  base: Species;
  forms: VariantForm[];
  owned: number;
}

const STAT: Record<string, string> = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
const ZONE: Record<string, string> = {
  cn: 'China',
  east: 'East Asia',
  am: 'the Americas',
  sea: 'Southeast Asia & Oceania',
  eu: 'Europe, Africa & the rest',
};

/** Your Vivillon region: the one the save settled on, else the device's time zone (the game's `vivillonZone`). */
export function vivillonZone(game: GameData, save: RawSave): string | undefined {
  const v = game.hunt?.vivillon;
  if (!v) return undefined;
  const saved = (save as { vivz?: { z?: string } }).vivz?.z;
  if (saved && v.zones.some((z) => z.key === saved)) return saved;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  return v.zones.find((z) => new RegExp(z.tz).test(tz))?.key;
}

export function variantFamilies(game: GameData, save: RawSave, now: number): VariantFamily[] {
  const all = allSpecies(game);
  const byId = new Map(all.map((s) => [s.id, s]));
  const dex = save.dex ?? {};
  const missing = new Map(huntTargets(game, save, now, 'all').map((t) => [t.species.id, t]));
  const viv = game.hunt?.vivillon;
  const myZone = vivillonZone(game, save);
  const pct = (n: number) => `${Math.round(n * 100)}%`;

  const rulesOf = (s: Species, base: Species): { rules: string[]; tradeOnly?: boolean } => {
    const rules: string[] = [];
    let tradeOnly: boolean | undefined;
    const r = s.rule;
    if (r?.female) rules.push(`Female: half of wild, hatched and evolved ${base.name} are female (random)`);
    if (r?.weather)
      rules.push(
        `Hatch a ${base.name} egg while the Day Care's weather is ${r.weather.map((w) => game.hunt?.weathers[w]?.name ?? w).join(' or ')}`,
      );
    if (r?.plate) rules.push(`Own the ${r.plate[0].toUpperCase() + r.plate.slice(1)} Plate (Underground)`);
    if (r?.drive) rules.push(`Needs the ${game.itemNames[r.drive] ?? r.drive}`);
    if (r?.season) rules.push(`Wild ${base.name} take this form in ${r.season}`);
    if (s.unique) rules.push('Event Pokémon handed out by the developer');
    const raid = game.hunt?.raidForms?.[base.id];
    if (raid?.includes(s.id))
      rules.push(
        `Shiny Raid: when the day's boss is ${base.name}, it's one of ${raid.length} special forms (${raid.map((id) => byId.get(id)?.form ?? id).join(' or ')})`,
      );
    if (base.id === 666 && viv) {
      const z = viv.zones.find((x) => x.tiers.some((t) => t.includes(s.id)));
      if (z) {
        const tier = z.tiers.findIndex((t) => t.includes(s.id));
        const share = viv.odds[tier] / z.tiers[tier].length;
        if (z.key === myZone) rules.push(`Your time-zone region (${ZONE[z.key] ?? z.key}): ${pct(share)} of the Vivillon you get`);
        else {
          rules.push(
            `Pattern of ${ZONE[z.key] ?? z.key} (time-zone region): trade for it. Your region follows your device's time zone; a move counts after ${viv.days} days`,
          );
          tradeOnly = true;
        }
      }
    }
    if (base.id === 676 && game.hunt?.furfrou) {
      const combos = Object.entries(game.hunt.furfrou).flatMap(([like, m]) =>
        Object.entries(m)
          .filter(([, id]) => id === s.id)
          .map(([dis]) => `likes ${STAT[like] ?? like}, dislikes ${STAT[dis] ?? dis}`),
      );
      if (combos.length) rules.push(`Trim follows its tastes: ${combos.join(' or ')}`);
    }
    return { rules, ...(tradeOnly ? { tradeOnly } : {}) };
  };

  const families = new Map<number, Species[]>();
  for (const s of game.forms ?? []) {
    if (s.mega || s.base == null) continue;
    (families.get(s.base) ?? families.set(s.base, []).get(s.base)!).push(s);
  }
  return [...families]
    .map(([baseId, forms]) => {
      const base = byId.get(baseId)!;
      const list = [base, ...forms.sort((a, b) => a.id - b.id)].map((s): VariantForm => {
        const t = missing.get(s.id);
        return {
          species: s,
          owned: (dex[s.id]?.caught ?? 0) > 0,
          shiny: (dex[s.id]?.shiny ?? 0) > 0,
          sources: t?.sources ?? [],
          ...(t?.best ? { best: t.best } : {}),
          ...rulesOf(s, base),
        };
      });
      return { base, forms: list, owned: list.filter((f) => f.owned).length };
    })
    .sort((a, b) => a.base.id - b.base.id);
}
