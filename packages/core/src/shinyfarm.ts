// AFK Farming shiny farm: which chapter loop gives the most shinies you don't have yet.
// Expected values from the game's rules (one shiny roll per wild fight, CONFIG.SHINY_RATE, ×2 once the region's dex
// is complete, ×2 with a Starf buff; capture CAPTURE_BONUS / CAPTURE_MAX). Nothing save-seeded is computed.
import { seasonAt } from './hunt.ts';
import type { RawSave } from './save.ts';
import { nightAt, slotOf, weatherAt, type SkyContext } from './sky.ts';
import type { GameData, HuntChapter, RegionKey, Species } from './types.ts';

/** Buff multipliers (CONFIG.BUFF_BERRIES): Starf shiny ×2, Razz capture ×1.25, Golden Razz ×1.5. */
export const STARF_MULT = 2;
export const CAPTURE_BERRIES: Record<string, number> = { 'razz-berry': 1.25, 'golden-razz-berry': 1.5 };

export interface FarmOptions {
  starf: boolean;
  /** Capture buff multiplier (1 = none). */
  capture: number;
  now: number;
}

export interface FarmSpecies {
  id: number;
  /** Share of the lap's wild fights that meet it (all routes, stages included). */
  share: number;
  /** No shiny of it in your dex yet. */
  isNew: boolean;
  /** Catch chance per Ball. */
  catch: number;
}

export interface FarmRow {
  chapter: number;
  name: string;
  region: RegionKey;
  wild: number;
  trainers: number;
  /** Shiny chance per wild fight. */
  rate: number;
  dexBonus: boolean;
  /** Expected shiny encounters, and new shinies caught, per lap. */
  shinyPerLap: number;
  newPerLap: number;
  /** New shinies caught per fight (wild and trainer): laps differ in length, so this ranks them. */
  newPerFight: number;
  /** New shiny species you can meet here. */
  newSpecies: number;
  species: FarmSpecies[];
  locked: boolean;
}

/** Region dex complete (the game's `fe`): every species of the region caught, in any form. Missing count. */
export function regionDexLeft(game: GameData, save: RawSave, region: RegionKey): number {
  const owned = new Set<number>();
  for (const [k, v] of Object.entries(save.dex ?? {})) if (v?.caught) owned.add(+k);
  for (const f of game.forms ?? []) if (f.base && owned.has(f.id)) owned.add(f.base);
  return game.species.filter((s) => s.region === region && !owned.has(s.id)).length;
}

/** Stage odds of a wild Pokémon over the chapter's level band (the game's `j` + `g`). */
function stages(dex: Map<number, Species>, id: number, band: [number, number], maxId: number, odds: number[]): Map<number, number> {
  const out = new Map<number, number>();
  const n = band[1] - band[0] + 1;
  for (let lv = band[0]; lv <= band[1]; lv++) {
    const chain = [id];
    for (let cur = id; chain.length < 3;) {
      const e = dex.get(cur)?.evo?.find((x) => x.level && x.level <= lv && x.to <= maxId && !dex.get(x.to)?.legendary);
      if (!e) break;
      chain.push((cur = e.to));
    }
    const w = odds.slice(0, chain.length);
    const sum = w.reduce((a, b) => a + b, 0);
    chain.forEach((c, i) => out.set(c, (out.get(c) ?? 0) + w[i] / sum / n));
  }
  return out;
}

/** A chapter's wild stage odds: for a spawn met at `band` levels in `region`, the share of its fights met as each stage. */
export function wildStages(game: GameData): (id: number, band: [number, number], region: RegionKey) => Map<number, number> {
  const dex = new Map(game.species.map((s) => [s.id, s]));
  const maxId: Partial<Record<RegionKey, number>> = {};
  for (const s of game.species) maxId[s.region] = Math.max(maxId[s.region] ?? 0, s.id);
  const order = Object.keys(maxId) as RegionKey[];
  const upTo = (r: RegionKey) => Math.max(...order.slice(0, order.indexOf(r) + 1).map((k) => maxId[k] ?? 0));
  const odds = game.hunt?.shiny?.stageOdds ?? [1];
  return (id, band, region) => stages(dex, id, band, upTo(region), odds);
}

/** Shiny chance per wild fight in a chapter of `region`, before Starf: ×2 once the region's dex is complete. */
export function wildShinyRate(game: GameData, save: RawSave, region: RegionKey): number {
  const rate = game.hunt?.shiny?.rate ?? 0;
  return regionDexLeft(game, save, region) === 0 ? rate * 2 : rate;
}

/** Every chapter's loop, best first by new shinies per fight. */
export function shinyFarm(game: GameData, save: RawSave, sky: SkyContext, opts: FarmOptions): FarmRow[] {
  const hunt = game.hunt;
  const rule = hunt?.shiny;
  if (!hunt || !rule) return [];
  const dex = new Map(game.species.map((s) => [s.id, s]));
  const stageOf = wildStages(game);
  const slot = slotOf(opts.now);
  const phase = nightAt(slot) ? 'night' : 'day';
  const season = seasonAt(opts.now);
  const gifts = save.adv?.gifts ?? {};
  const dexLeft = new Map<RegionKey, number>();
  const shinyOwned = (id: number) => !!save.dex?.[id]?.shiny;
  const catchOf = (id: number) => {
    const c = dex.get(id)?.capture;
    const top = rule.captureMax * opts.capture;
    return c == null ? top : Math.min(top, ((c * rule.captureBonus) / 255) * opts.capture);
  };

  return hunt.chapters
    .map((ch: HuntChapter, i): FarmRow => {
      if (!dexLeft.has(ch.region)) dexLeft.set(ch.region, regionDexLeft(game, save, ch.region));
      const dexBonus = dexLeft.get(ch.region) === 0;
      const rate = Math.min(1, rule.rate * (dexBonus ? 2 : 1) * (opts.starf ? STARF_MULT : 1));
      const band = ch.lv ?? [5, 5];
      const mix = new Map<number, number>();
      let wild = ch.wildOther ?? 0;
      for (const r of ch.routes) {
        const n = r.wild ?? 1;
        wild += n;
        if (r.safari) continue;
        const keys = r.indoor ? [] : [phase, season, weatherAt(hunt, i, r, slot, sky) ?? ''];
        const pcts = r.spawns
          .filter((sp) => !sp.daily && (!sp.quest || gifts[sp.quest]))
          .map((sp) => {
            let p = sp.pct;
            for (const k of keys) if (sp.when?.[k] != null) p = sp.when[k];
            return [sp.id, p] as const;
          })
          .filter(([, p]) => p > 0);
        const sum = pcts.reduce((a, [, p]) => a + p, 0);
        for (const [id, p] of pcts) for (const [s, w] of stageOf(id, band, ch.region)) mix.set(s, (mix.get(s) ?? 0) + n * (p / sum) * w);
      }
      const species: FarmSpecies[] = [...mix]
        .map(([id, fights]) => ({ id, share: wild ? fights / wild : 0, isNew: !shinyOwned(id), catch: catchOf(id) }))
        .sort((a, b) => b.share - a.share);
      const newPerLap = species.reduce((a, s) => a + (s.isNew ? s.share * wild * rate * s.catch : 0), 0);
      return {
        chapter: i,
        name: ch.name,
        region: ch.region,
        wild,
        trainers: ch.trainers ?? 0,
        rate,
        dexBonus,
        shinyPerLap: wild * rate,
        newPerLap,
        newPerFight: newPerLap / Math.max(1, wild + (ch.trainers ?? 0)),
        newSpecies: species.filter((s) => s.isNew).length,
        species,
        locked: i > (save.adv?.unlocked ?? -1),
      };
    })
    .filter((r) => r.wild > 0)
    .sort((a, b) => b.newPerFight - a.newPerFight);
}
