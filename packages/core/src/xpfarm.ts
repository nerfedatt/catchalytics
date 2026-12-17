// AFK Farming XP: which chapter loop gives the most battle XP. Every team member gets the full XP of each KO (it isn't
// split): the game's per-KO XP (see the extractor's `koXp`: foe level and species, ×1.5 trainers, ×the League's factor)
// × active ×1.1 (members that fought) × Pinap. It depends on the foes only, never on your level or region; level costs
// do depend on your region, so we also count it in Big Exp. Candies (whose XP scales with the region like levels).
// A region's League is one loop (all its chapters); away, the offline catch-up skips every leader.
import { currentRegionIndex, lapMsOf, leagueName, mergeLeagues, sumOrNull, type KoPace } from './moneyfarm.ts';
import type { RawSave } from './save.ts';
import type { GameData, RegionKey } from './types.ts';

export interface XpRow {
  chapter: number;
  name: string;
  region: RegionKey;
  league: boolean;
  /** A League row: the chapters its loop plays, in order (`chapter` is the first). */
  chapters?: number[];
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

export function xpFarm(game: GameData, save: RawSave, opts: { pinap: boolean; msPerKo?: KoPace; away?: boolean }): XpFarm {
  const H = game.hunt,
    X = game.rules.xp,
    away = !!opts.away;
  const adv = (save.adv ?? {}) as { unlocked?: number };
  const unlocked = adv.unlocked ?? -1;
  const order = [...new Set((H?.chapters ?? []).map((c) => c.region))];
  const region = order[currentRegionIndex(game, unlocked)] ?? 'kanto';
  const regionXp = X?.regionXp?.[region] ?? 1;
  const bigXp = (X?.candies['exp-candy-big'] ?? 1e6) * (X?.candyMult ?? 0.6) * regionXp;
  const pinap = opts.pinap ? (H?.berries?.buffs['pinap-berry']?.mult ?? 1.25) : 1;
  const k = (X?.active ?? 1.1) * pinap;
  const finish = (r: Omit<XpRow, 'perKo' | 'bigPerLap' | 'perHour' | 'perLap'>): XpRow => {
    const perLap = r.fromWild + r.fromTrainers;
    return {
      ...r,
      perLap,
      perKo: perLap / r.kos,
      bigPerLap: perLap / bigXp,
      perHour: r.lapMs ? (perLap * 3_600_000) / r.lapMs : null,
    };
  };
  const rows = (H?.chapters ?? [])
    .map((c, i): XpRow | null => {
      const x = c.xp;
      const kos = x ? x.kos - (away ? (x.leaderKos ?? 0) : 0) : 0;
      if (!x || kos <= 0) return null;
      return finish({
        chapter: i,
        name: c.name,
        region: c.region,
        league: !!c.league,
        kos,
        fromWild: Math.round(x.wild * k),
        fromTrainers: Math.round((x.trainers - (away ? (x.leader ?? 0) : 0)) * k),
        lapMs: lapMsOf(game, i, opts.msPerKo, away),
        locked: i > unlocked,
      });
    })
    .filter((r): r is XpRow => !!r);
  const merged = mergeLeagues(game, save, rows, away, (parts) =>
    finish({
      ...parts[0],
      name: leagueName(parts),
      chapters: parts.map((r) => r.chapter),
      kos: parts.reduce((a, r) => a + r.kos, 0),
      fromWild: parts.reduce((a, r) => a + r.fromWild, 0),
      fromTrainers: parts.reduce((a, r) => a + r.fromTrainers, 0),
      lapMs: sumOrNull(parts.map((r) => r.lapMs)),
    }),
  ).sort((a, b) => b.perKo - a.perKo);
  return { rows: merged, region, regionXp, bigXp };
}
