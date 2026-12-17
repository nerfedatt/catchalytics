// AFK Farming money: which chapter loop pays the most. The game's battle-end payout (trainers 30 × the foe's top
// level, leaders' rewards, League ×1.8 until the region's League is won, replays 10% / 50%, regions behind ×0.75…,
// MONEY_GAIN, Lansat) applied to each chapter's extracted pay. A lap lasts its KOs × your pace (ms per KO, measured from
// your saves: the save keeps no laps per chapter). Wild fights pay nothing.
import { leagueDone } from './hunt.ts';
import type { RawSave } from './save.ts';
import type { GameData, RegionKey } from './types.ts';

export interface MoneyRow {
  chapter: number;
  name: string;
  region: RegionKey;
  league: boolean;
  /** A League row: the chapters its loop plays, in order (`chapter` is the first). */
  chapters?: number[];
  /** Fights per lap: wild, and trainers (route, gym and League trainers, leaders). */
  wild: number;
  trainers: number;
  /** ₽ per lap, by source, after every multiplier. */
  fromTrainers: number;
  fromLeaders: number;
  perLap: number;
  perFight: number;
  /** A lap's length (ms) at your pace, when it's known. */
  lapMs: number | null;
  perHour: number | null;
  /** Multipliers in play, in words. */
  notes: string[];
  locked: boolean;
}

interface SaveAdv {
  unlocked?: number;
  badges?: string[];
  paidLeaders?: Record<string, 1>;
  chTime?: Record<string, number>;
  gyms?: Record<string, Record<string, { w?: number; l?: number }>>;
}

/** Fights in a chapter lap: wild, route and gym trainers, trainer and leader steps. */
export function lapFights(game: GameData, chapter: number): number {
  const c = game.hunt?.chapters[chapter];
  if (!c) return 0;
  return (c.wildOther ?? 0) + c.routes.reduce((a, r) => a + (r.wild ?? 0), 0) + (c.trainers ?? 0) + (c.money?.gymTrainers ?? 0);
}

/** Your pace: one ms-per-KO for every chapter, or one per chapter (your team's lap sim, lapsim.ts). */
export type KoPace = number | readonly (number | null)[] | null | undefined;

/** A lap's length (ms) at your pace (time over foes knocked out, heals, item finds and catches included); away, without the leaders' KOs. */
export const lapMsOf = (game: GameData, chapter: number, msPerKo?: KoPace, away = false): number | null => {
  const x = game.hunt?.chapters[chapter]?.xp;
  const kos = x ? x.kos - (away ? (x.leaderKos ?? 0) : 0) : 0;
  const ms = typeof msPerKo === 'number' ? msPerKo : (msPerKo?.[chapter] ?? null);
  return ms && kos > 0 ? kos * ms : null;
};

/**
 * The chapters one lap of a region's League loop plays. The League has a single loop button: page open, each chapter
 * leads to the next (E4 1 → … → Champion), then back to the first. Away, the offline catch-up skips every leader and
 * still moves on once the region's League is won; before that it restarts the first chapter.
 */
export function leagueLap(game: GameData, save: RawSave, region: RegionKey, away: boolean): number[] {
  const chs = (game.hunt?.chapters ?? []).flatMap((c, i) => (c.league && c.region === region ? [i] : []));
  return away && !leagueDone(game, save, region) ? chs.slice(0, 1) : chs;
}

/** Replaces each region's League chapter rows with one row for the whole League loop (see `leagueLap`). */
export function mergeLeagues<T extends { chapter: number; region: RegionKey; league: boolean }>(
  game: GameData,
  save: RawSave,
  rows: T[],
  away: boolean,
  merge: (parts: T[]) => T,
): T[] {
  const out = rows.filter((r) => !r.league);
  for (const reg of new Set(rows.filter((r) => r.league).map((r) => r.region))) {
    const parts = leagueLap(game, save, reg, away)
      .map((ch) => rows.find((r) => r.chapter === ch))
      .filter((r): r is T => !!r);
    if (parts.length) out.push(parts.length === 1 ? parts[0] : merge(parts));
  }
  return out;
}

/** The sum, or null when any part is unknown (lap times). */
export const sumOrNull = (xs: (number | null)[]): number | null =>
  xs.every((x) => x != null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null;

/** Your current region: the furthest one open (the game's `currentRegion`; a linked save's `from` side aside). */
export function currentRegionIndex(game: GameData, unlocked: number): number {
  const chs = game.hunt?.chapters ?? [];
  const reg = chs[Math.min(Math.max(unlocked, 0), chs.length - 1)]?.region;
  const order = [...new Set(chs.map((c) => c.region))];
  return Math.max(0, order.indexOf(reg ?? 'kanto'));
}

/** `away`: the offline catch-up, which skips every leader (and League chapters are merged into one loop row either way). */
export function moneyFarm(game: GameData, save: RawSave, opts: { lansat: boolean; msPerKo?: KoPace; away?: boolean }): MoneyRow[] {
  const away = !!opts.away;
  const H = game.hunt,
    M = H?.money;
  if (!H || !M) return [];
  const adv = (save.adv ?? {}) as SaveAdv;
  const unlocked = adv.unlocked ?? -1;
  const order = [...new Set(H.chapters.map((c) => c.region))];
  const here = currentRegionIndex(game, unlocked);
  const done = new Map<RegionKey, boolean>(order.map((r) => [r, leagueDone(game, save, r)]));
  const badges = new Set(adv.badges ?? []);
  const paid = adv.paidLeaders ?? {};
  const buff = opts.lansat ? M.lansat : 1;

  const rows = H.chapters
    .map((c, i): MoneyRow | null => {
      const m = c.money;
      if (!m) return null;
      const notes: string[] = [];
      const behindBy = here - order.indexOf(c.region);
      const behind = behindBy > 0 ? (M.behind[Math.min(behindBy, M.behind.length) - 1] ?? 1) : 1;
      if (behind < 1) notes.push(`${behindBy} region${behindBy > 1 ? 's' : ''} behind: ×${behind}`);
      const won = done.get(c.region) ?? false;
      const k = M.gain * buff * behind;
      let trainers = m.trainers;
      if (m.league) {
        trainers += m.league * (won ? M.leagueWon : M.league);
        notes.push(won ? `League won: its trainers pay ×${M.leagueWon}` : `League trainers ×${M.league} until you win this League`);
        if (away && !won) notes.push('Away before this League is won, the loop restarts its first chapter');
      }
      let leaders = 0;
      if (away && m.gyms.length) notes.push('Away: leaders are skipped');
      for (const g of away ? [] : m.gyms) {
        const replay = (g.badge && badges.has(g.badge)) || !!paid[g.key];
        const share = replay ? (c.league && !won ? M.leagueReplay : M.replay) : 1;
        leaders += g.reward * (c.league ? M.leagueReward : 1) * share;
        if (replay && c.league && !won) notes.push(`Elite replay pays ${Math.round(share * 100)}% (not 10%) until the League is won`);
        if (!replay)
          notes.push(
            `First win pays the leader's full ₽${g.reward.toLocaleString('en')}, then ${Math.round((c.league && !won ? M.leagueReplay : M.replay) * 100)}%`,
          );
      }
      const fromTrainers = Math.round(trainers * k),
        fromLeaders = Math.round(leaders * k);
      const wild = (c.wildOther ?? 0) + c.routes.reduce((a, r) => a + (r.wild ?? 0), 0);
      const fights = (c.trainers ?? 0) + m.gymTrainers - (away ? m.gyms.length : 0);
      const perLap = fromTrainers + fromLeaders;
      const lapMs = lapMsOf(game, i, opts.msPerKo, away);
      return {
        chapter: i,
        name: c.name,
        region: c.region,
        league: !!c.league,
        wild,
        trainers: fights,
        fromTrainers,
        fromLeaders,
        perLap,
        perFight: perLap / Math.max(1, wild + fights),
        lapMs,
        perHour: lapMs ? (perLap * 3_600_000) / lapMs : null,
        notes: [...new Set(notes)],
        locked: i > unlocked,
      };
    })
    .filter((r): r is MoneyRow => !!r);
  return mergeLeagues(game, save, rows, away, (parts) => {
    const add = (k: 'wild' | 'trainers' | 'fromTrainers' | 'fromLeaders') => parts.reduce((a, r) => a + r[k], 0);
    const perLap = add('fromTrainers') + add('fromLeaders');
    const lapMs = sumOrNull(parts.map((r) => r.lapMs));
    return {
      ...parts[0],
      name: leagueName(parts),
      chapters: parts.map((r) => r.chapter),
      wild: add('wild'),
      trainers: add('trainers'),
      fromTrainers: add('fromTrainers'),
      fromLeaders: add('fromLeaders'),
      perLap,
      perFight: perLap / Math.max(1, add('wild') + add('trainers')),
      lapMs,
      perHour: lapMs ? (perLap * 3_600_000) / lapMs : null,
      notes: [...new Set(parts.flatMap((r) => r.notes))],
    };
  }).sort((a, b) => b.perFight - a.perFight);
}

/** A merged League row's name: its first and last chapters. */
export const leagueName = (parts: { name: string }[]): string => `${parts[0].name} → ${parts[parts.length - 1].name}`;
