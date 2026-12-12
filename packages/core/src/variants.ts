// AFK Farming variants: every form of every species (Vivillon patterns, Furfrou trims, Unown letters, Rotom…), owned or not,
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
  /** The game's rule for this form, in words. `**…**` marks the key detail (which plate, taste or region). */
  rules: string[];
  /** Only by trade for you (a Vivillon pattern of another time-zone region). */
  tradeOnly?: boolean;
}

export interface VariantFamily {
  base: Species;
  forms: VariantForm[];
  owned: number;
  /** What all the family's forms share, said once (same `**…**` marks). */
  note?: string;
}

const STAT: Record<string, string> = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
const ZONE: Record<string, string> = {
  cn: 'China',
  east: 'East Asia',
  am: 'Americas',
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
  const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  const plates = (save as { under?: { plates?: Record<string, number> } }).under?.plates ?? {};

  const rulesOf = (s: Species, base: Species): { rules: string[]; tradeOnly?: boolean } => {
    const rules: string[] = [];
    let tradeOnly: boolean | undefined;
    const r = s.rule;
    if (r?.female) rules.push(`**Female**: half of wild, hatched and evolved ${base.name} are female (random)`);
    if (r?.weather)
      rules.push(
        `Hatch a ${base.name} egg while the Day Care's weather is ${r.weather.map((w) => `**${game.hunt?.weathers[w]?.name ?? w}**`).join(' or ')}`,
      );
    if (s.id === 493 && game.rules.worldBoss)
      rules.push(
        `**Weekly World Boss**: help break its shield, then ${pct(game.rules.worldBoss.catch)} per Ball for ${game.rules.worldBoss.captureH} h (Legendary Bosses → World Boss)`,
      );
    if (r?.plate) {
      const P = `${cap(r.plate)} Plate`;
      rules.push((plates[r.plate] ?? 0) > 0 ? `**${P}**: in your bag` : `**${P}**: not in your bag, dig it in the Underground`);
    }
    if (r?.drive) rules.push(`Needs the **${game.itemNames[r.drive] ?? r.drive}**`);
    if (r?.season) rules.push(`Wild ${base.name} take this form in **${r.season}**`);
    if (s.unique) rules.push('**Event** Pokémon handed out by the developer');
    const raid = game.hunt?.raidForms?.[base.id];
    if (raid?.includes(s.id)) rules.push(`**Shiny Raid**, on days its boss is ${base.name}: one of ${raid.length} special forms`);
    if (base.id === 666 && viv) {
      const z = viv.zones.find((x) => x.tiers.some((t) => t.includes(s.id)));
      if (z) {
        const tier = z.tiers.findIndex((t) => t.includes(s.id));
        const share = viv.odds[tier] / z.tiers[tier].length;
        if (z.key === myZone) rules.push(`**Your region**: ${pct(share)} of your Vivillon`);
        else {
          rules.push(`**Trade only**: a pattern of the ${ZONE[z.key] ?? z.key} region`);
          tradeOnly = true;
        }
      }
    }
    if (base.id === 676 && game.hunt?.furfrou) {
      const likes = new Map<string, string[]>();
      for (const [like, m] of Object.entries(game.hunt.furfrou))
        for (const [dis, id] of Object.entries(m)) if (id === s.id) likes.set(like, [...(likes.get(like) ?? []), dis]);
      for (const [like, dis] of likes)
        rules.push(`Likes **${STAT[like] ?? like}**, dislikes ${dis.map((d) => `**${STAT[d] ?? d}**`).join(' or ')}`);
    }
    return { rules, ...(tradeOnly ? { tradeOnly } : {}) };
  };

  const noteOf = (id: number): string | undefined => {
    if (id === 493)
      return 'Catch Arceus in the weekly **World Boss**, then give a **Normal Arceus** a plate from its summary. The plate is used up and the change is permanent, so each form needs its own Arceus. Plates come only from the **Underground** (×4 more likely in a bay of that type).';
    if (id === 386)
      return "One form a week in its zone (Birth Island): the first time you open it in a Battle Tower week (from Monday 00:00 UTC), the game picks a form you don't own, the base form first. The pick is kept for the week; it's never predicted here.";
    if (id === 666 && viv)
      return `The pattern is set when a **Spewpa evolves** (or a Vivillon is caught or hatched), from your device's time-zone region: **${ZONE[myZone ?? ''] ?? myZone ?? '?'}** (${viv.odds.map(pct).join(' / ')} by rarity). The game moves you to a new time zone's region only after **${viv.days} days** there, on server time. Other regions' patterns: **trade only**.`;
    if (id === 676 && game.hunt?.furfrou)
      return "A Furfrou's trim follows its **tastes**: the stat it likes and the one it dislikes, set when you get it. Tastes are random and never predicted here.";
    return undefined;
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
      const note = noteOf(baseId);
      return { base, forms: list, owned: list.filter((f) => f.owned).length, ...(note ? { note } : {}) };
    })
    .sort((a, b) => a.base.id - b.base.id);
}
