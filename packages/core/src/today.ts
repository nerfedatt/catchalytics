// Today's daily activities, from the save's own markers. Shared by the dashboard and the extension's popup.
import type { RawSave } from './save.ts';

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

export function dailyChecklist(s: RawSave, day = gameDay()): DailyItem[] {
  const sent = s.under?.day === day ? (s.under?.sent ?? 0) : 0;
  return [
    { key: 'candy', label: 'Candy Factory', icon: '🍬', path: '/candy?tab=team', done: s.candy?.played === day },
    { key: 'bloc', label: 'Pokéblock Boss', icon: '🥊', path: '/pokeblock?tab=team', done: s.bloc?.played === day },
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
