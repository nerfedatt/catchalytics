// AFK Farming XP: which chapter loop gives the most battle XP. Every team member gets the full XP of each KO (it isn't
// split): the game's per-KO XP (see the extractor's `koXp`: foe level and species, ×1.5 trainers, ×the League's factor)
// × active ×1.1 (members that fought) × Pinap. It depends on the foes only, never on your level or region; level costs
// do depend on your region, so we also count it in Big Exp. Candies (whose XP scales with the region like levels).
import { currentRegionIndex, lapMsOf, type KoPace } from './moneyfarm.ts';
import type { RawSave } from './save.ts';
import type { GameData, RegionKey } from './types.ts';

export interface XpRow {
  chapter: number;
  name: string;
  region: RegionKey;
  league: boolean;
  /** Expected KOs a lap. */
  kos: number;
  /** Battle XP a lap for each team member, by source, after multipliers. */
  fromWild: number;
  fromTrainers: number;
  perLap: number;
  perKo: number;
  /** The same per lap in Big Exp. Candies in your current region. */
  bigPerLap: number;
  /** A lap's length (ms) at your pace, when it's known. */
  lapMs: number | null;
  perHour: number | null;
  locked: boolean;
}

export interface XpFarm {
  rows: XpRow[];
  /** Your current region and its level-cost factor. */
  region: RegionKey;
  regionXp: number;
  /** XP in one Big Exp. Candy there. */
  bigXp: number;
}

export function xpFarm(game: GameData, save: RawSave, opts: { pinap: boolean; msPerKo?: KoPace }): XpFarm {
  const H = game.hunt,
    X = game.rules.xp;
  const adv = (save.adv ?? {}) as { unlocked?: number };
  const unlocked = adv.unlocked ?? -1;
  const order = [...new Set((H?.chapters ?? []).map((c) => c.region))];
  const region = order[currentRegionIndex(game, unlocked)] ?? 'kanto';
  const regionXp = X?.regionXp?.[region] ?? 1;
  const bigXp = (X?.candies['exp-candy-big'] ?? 1e6) * (X?.candyMult ?? 0.6) * regionXp;
  const pinap = opts.pinap ? (H?.berries?.buffs['pinap-berry']?.mult ?? 1.25) : 1;
  const k = (X?.active ?? 1.1) * pinap;
  const rows = (H?.chapters ?? [])
    .map((c, i): XpRow | null => {
      if (!c.xp || !c.xp.kos) return null;
      const fromWild = c.xp.wild * k,
        fromTrainers = c.xp.trainers * k,
        perLap = fromWild + fromTrainers;
      const lapMs = lapMsOf(game, i, opts.msPerKo);
      return {
        chapter: i,
        name: c.name,
        region: c.region,
        league: !!c.league,
        kos: c.xp.kos,
        fromWild: Math.round(fromWild),
        fromTrainers: Math.round(fromTrainers),
        perLap: Math.round(perLap),
        perKo: perLap / c.xp.kos,
        bigPerLap: perLap / bigXp,
        lapMs,
        perHour: lapMs ? (perLap * 3_600_000) / lapMs : null,
        locked: i > unlocked,
      };
    })
    .filter((r): r is XpRow => !!r)
    .sort((a, b) => b.perKo - a.perKo);
  return { rows, region, regionXp, bigXp };
}
