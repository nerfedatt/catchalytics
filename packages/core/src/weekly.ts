// This week's activities, from the save's own markers and the game's week keys. Nothing is predicted: a pick the game
// makes on its side (this week's Deoxys form before you open its zone, the legendary Mega raid's boss) shows as unknown.
import { leagueDone } from './hunt.ts';
import type { RawSave } from './save.ts';
import type { GameData } from './types.ts';
import { worldBossState } from './worldboss.ts';

export interface WeeklyItem {
  key: 'worldboss' | 'deoxys' | 'tower' | 'megaraid';
  label: string;
  icon: string;
  path?: string;
  done: boolean;
  /** Done for good: every form of it caught. */
  forever?: boolean;
  /** Short state, e.g. "Speed Forme" or "Floor 134". */
  progress: string;
  locked?: boolean;
}

/** The Battle Tower week (also Deoxys's): Monday 00:00 UTC, as YYYY-MM-DD (the game's `Tower.weekKey`). */
export function towerWeek(t = Date.now()): string {
  const d = new Date(t);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

/** Paris weekday (0 Sunday … 6 Saturday). The legendary Mega raid opens on Tuesdays (`MegaRaid` day 2). */
const parisDay = (t: number) =>
  new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(t) + 'T12:00:00Z').getUTCDay();
export const MEGA_RAID_DAY = 2;

export function weeklyChecklist(game: GameData, save: RawSave, now = Date.now()): WeeklyItem[] {
  const S = save as RawSave & {
    aurora?: { id?: number; week?: string };
    tower?: { top?: number; best?: { week?: string; floor?: number } };
    elite?: Record<string, { t?: number; r?: { t: number }; cx?: { won?: number } }>;
  };
  const caught = (id: number) => (save.dex?.[id]?.caught ?? 0) > 0;
  const nameOf = (id: number) => [...game.species, ...(game.forms ?? [])].find((s) => s.id === id);
  const out: WeeklyItem[] = [];

  // World Boss (Arceus): attacks, then the catch window. Every Arceus form caught: done for good.
  const wb = worldBossState(game, save, undefined, now);
  if (wb) {
    const arceus = [493, ...(game.forms ?? []).filter((f) => f.base === 493).map((f) => f.id)];
    const all = arceus.every(caught);
    const prog = {
      locked: 'Locked',
      soon: 'Not open yet',
      shield: wb.attacksLeft ? `${wb.attacksLeft} attack${wb.attacksLeft > 1 ? 's' : ''} left today` : 'Attacked today',
      capture: 'Shield down: catch it',
      caught: 'Caught',
      gone: 'Over',
    }[wb.phase];
    out.push({
      key: 'worldboss',
      label: 'World Boss',
      icon: '🌐',
      path: '/legends?tab=arceus',
      done: all || wb.phase === 'caught' || (wb.phase === 'shield' && !wb.attacksLeft),
      ...(all ? { forever: true } : {}),
      progress: all ? `All ${arceus.length} forms` : prog,
      ...(wb.phase === 'locked' ? { locked: true } : {}),
    });
  }

  // Deoxys: one form a week in its zone; the game picks one you don't own the first time you open it that week. With
  // every form caught the island closes and the zone runs Elite (one track, I–V then ✦), its boss form rotating by week.
  const zone = game.rules.legend?.zones.find((z) => z.id === 386 || z.forms?.includes(386));
  if (zone?.forms) {
    const week = towerWeek(now);
    const formName = (id: number) => nameOf(id)?.form ?? nameOf(id)?.name ?? `#${id}`;
    const all = zone.forms.every(caught);
    if (!all) {
      const pick = S.aurora?.week === week ? S.aurora.id : undefined;
      out.push({
        key: 'deoxys',
        label: 'Deoxys',
        icon: '🧬',
        path: '/legends?zone=386',
        done: pick != null && caught(pick),
        progress: pick != null ? `${formName(pick)}${caught(pick) ? ' (caught)' : ''}` : 'Open its zone to see',
      });
    } else {
      const e = S.elite?.[String(zone.id)];
      const best = (e?.r ? e.r.t : e?.t) ?? 0;
      const finished = best >= 5 && !!e?.cx?.won;
      // The game's `et`: the Elite boss form is forms[week index % forms], a fixed weekly rotation (what its zone line shows).
      const eliteForm = zone.forms[Math.floor(Date.parse(week) / (7 * 86_400_000)) % zone.forms.length];
      out.push({
        key: 'deoxys',
        label: 'Deoxys',
        icon: '🧬',
        path: '/legends?zone=386',
        done: finished,
        ...(finished ? { forever: true } : {}),
        progress: finished
          ? 'Every Elite beaten'
          : `${best >= 5 ? 'Elite ✦' : `Elite ${['–', 'I', 'II', 'III', 'IV', 'V'][best]}/V`} · ${formName(eliteForm)}`,
      });
    }
  }

  // Battle Tower: this week's best floor (the weekly reward pays on it).
  const best = S.tower?.best?.week === towerWeek(now) ? (S.tower.best.floor ?? 0) : 0;
  out.push({
    key: 'tower',
    label: 'Battle Tower',
    icon: '🗼',
    done: best > 0 && best >= (S.tower?.top ?? 0),
    progress: best ? `Floor ${best}${S.tower?.top ? ` / best ${S.tower.top}` : ''}` : 'Not climbed yet',
  });

  // Legendary Mega raid: Tuesdays (Paris) after the Kalos League; its boss comes from the game's server.
  const open = leagueDone(game, save, 'kalos');
  const days = (MEGA_RAID_DAY - parisDay(now) + 7) % 7;
  out.push({
    key: 'megaraid',
    label: 'Legendary Mega Raid',
    icon: '💠',
    path: '/legends',
    done: false,
    progress: !open ? 'Win the Kalos League' : days === 0 ? 'Open today' : `Tuesday, in ${days} day${days > 1 ? 's' : ''}`,
    ...(open ? {} : { locked: true }),
  });
  return out;
}
