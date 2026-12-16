// Today's daily activities, from the save's own markers. Shared by the dashboard and the extension's popup.
import { leagueDone } from './hunt.ts';
import { REGIONS } from './regions.ts';
import type { RawSave } from './save.ts';
import type { GameData } from './types.ts';

/** The game's day key: days roll over at midnight Paris time. */
export function gameDay(t = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(t);
}

/** Underground expeditions a day at most (since v0.6, with every bay bought). */
export const UNDER_PER_DAY = 10;

export type DailyKey = 'candy' | 'bloc' | 'raid' | 'under';

export interface DailyItem {
  key: DailyKey;
  label: string;
  icon: string;
  /** Dashboard path, with the Team tab. */
  path: string;
  done: boolean;
  /** For counted activities, e.g. "3/10". */
  progress?: string;
}

/** Today's shiny-raid region from the save: the region fought or caught today, or the redraw's target. Null when unknown. */
export function raidRegionToday(s: RawSave, day = gameDay()): string | null {
  const r = s.raids;
  const of = (rec?: Record<string, number>) =>
    Object.keys(rec ?? {})
      .find((k) => k.endsWith(`|${day}`))
      ?.split('|')[0];
  return of(r?.done) ?? of(r?.tried) ?? (r?.reroll?.day === day ? r.reroll.to : null) ?? null;
}

export type RunEvent = 'candy' | 'bloc';

/**
 * Candy Factory runs or Pokéblock boss fights a day (the game's `perDay`): one, plus one per region of the event's MORE
 * list whose League you've won. Each run pays its rewards in full.
 */
export function eventPerDay(game: GameData, s: RawSave, key: RunEvent): number {
  return 1 + eventExtraRegions(game, s, key).length;
}

/** The regions that give the event its extra daily runs, by name: the MORE ones whose League you've won. */
export function eventExtraRegions(game: GameData, s: RawSave, key: RunEvent): string[] {
  return (game.rules[key]?.MORE ?? []).filter((r) => leagueDone(game, s, r)).map((r) => REGIONS.find((x) => x.key === r)?.name ?? r);
}

/** Runs (or fights) started today, as the game counts them (`runsToday`): a run counts from its start. */
export function eventRunsToday(s: RawSave, key: RunEvent, day = gameDay()): number {
  const e = s[key];
  return e?.played === day ? (e.runs ?? 1) : 0;
}

/** Without the game data (the extension's popup) the runs a day are unknown: one run marks it done. */
export function dailyChecklist(s: RawSave, day = gameDay(), game?: GameData): DailyItem[] {
  const sent = s.under?.day === day ? (s.under?.sent ?? 0) : 0;
  const runs = (key: RunEvent, label: string, icon: string, path: string): DailyItem => {
    const n = eventRunsToday(s, key, day);
    const per = game ? eventPerDay(game, s, key) : null;
    return {
      key,
      label,
      icon,
      path,
      done: per ? n >= per : n > 0,
      ...(per && per > 1 ? { progress: `${n}/${per}` } : !per && n > 1 ? { progress: `${n} runs` } : {}),
    };
  };
  return [
    runs('candy', 'Candy Factory', '🍬', '/candy?tab=team'),
    runs('bloc', 'Pokéblock Boss', '🥊', '/pokeblock?tab=team'),
    {
      key: 'raid',
      label: 'Shiny Raid',
      icon: '✨',
      path: '/raid?tab=team',
      done: Object.keys(s.raids?.done ?? {}).some((k) => k.endsWith(`|${day}`)),
    },
    {
      key: 'under',
      label: 'Underground',
      icon: '⛏️',
      path: '/underground?tab=team',
      done: sent >= UNDER_PER_DAY,
      progress: `${sent}/${UNDER_PER_DAY}`,
    },
  ];
}
