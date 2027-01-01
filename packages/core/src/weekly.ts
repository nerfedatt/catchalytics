// This week's activities, from the save's own markers and the game's week keys. Nothing is predicted: a pick the game
// makes on its side (this week's Deoxys form before you open its zone, the legendary Mega raid's boss) shows as unknown.
import { leagueDone } from './hunt.ts';
import type { ChromaRun, RawSave } from './save.ts';
import type { GameData, LegendZone } from './types.ts';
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

/** The boss form a zone's Elite fights use this week: a fixed weekly rotation (the game's `eliteFoe`), else its own boss. */
export const eliteForm = (zone: LegendZone, now = Date.now()): number =>
  zone.forms?.length ? zone.forms[Math.floor(Date.parse(towerWeek(now)) / (7 * 86_400_000)) % zone.forms.length] : zone.id;

/** Your Elite ✦ run against a zone's shiny boss (the game's `cxOf`): one per form when the zone rotates them (Deoxys). */
export function chromaRun(save: RawSave | null | undefined, zone: LegendZone, form: number): ChromaRun | undefined {
  const e = save?.elite?.[String(zone.id)];
  return zone.forms ? e?.cxf?.[String(form)] : e?.cx;
}

/** Paris date, as YYYY-MM-DD. */
const parisDate = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(t);
/** Paris weekday (0 Sunday … 6 Saturday). The legendary Mega raid opens on Tuesdays (`MegaRaid` day 2). */
const parisDay = (t: number) => new Date(parisDate(t) + 'T12:00:00Z').getUTCDay();
export const MEGA_RAID_DAY = 2;

/** The bosses offered together on a Mega raid Tuesday, by the species you need (the game's posters). */
export const MEGA_RAID_GROUPS = [[150], [380, 381], [382, 383, 384], [719]];

/** The Mega raid week (the game's `weekKey`): its Tuesday in Paris, as YYYY-MM-DD. */
export const megaRaidWeek = (now = Date.now()): string =>
  new Date(Date.parse(parisDate(now) + 'T12:00:00Z') - ((parisDay(now) - MEGA_RAID_DAY + 7) % 7) * 86_400_000).toISOString().slice(0, 10);

/** The Mega raid boss you chose in the game this week, if any. */
export const megaRaidPick = (save: RawSave | null, now = Date.now()): number | undefined =>
  save?.megaRaid?.pick?.w === megaRaidWeek(now) ? save.megaRaid.pick.id : undefined;

/**
 * This week's legendary Mega raid, from your own progress: the last boss you captured, beat or caught shiny since Tuesday
 * (Paris). Several are open each week and the save doesn't list them, so it's undefined until your first step, and on
 * Mondays.
 */
export function megaRaidRun(game: GameData, save: RawSave, now = Date.now()) {
  if ((parisDay(now) - MEGA_RAID_DAY + 7) % 7 === 6) return undefined;
  const tuesday = megaRaidWeek(now);
  const runs = (game.rules.legend?.zones ?? []).flatMap((zone) => {
    const e = zone.mega ? save.elite?.[String(zone.id)] : undefined;
    if (!e) return [];
    const at = Math.max(0, ...[e.mc?.caught, e.cx?.won, e.cx?.caught, ...Object.values(e.r?.ats ?? {})].map((t) => t ?? 0));
    const captured = !!e.mc?.caught || e.got?.[1] === 'capture';
    return at && parisDate(at) >= tuesday ? [{ zone, at, captured, tier: e.r?.t ?? 0, shiny: e.cx }] : [];
  });
  return runs.sort((a, b) => b.at - a.at)[0];
}

export function weeklyChecklist(game: GameData, save: RawSave, now = Date.now()): WeeklyItem[] {
  const S = save as RawSave & {
    aurora?: { id?: number; week?: string };
    tower?: { top?: number; best?: { week?: string; floor?: number } };
  };
  const caught = (id: number) => (save.dex?.[id]?.caught ?? 0) > 0;
  const nameOf = (id: number) => [...game.species, ...(game.forms ?? [])].find((s) => s.id === id);
  const out: WeeklyItem[] = [];

  // World Boss (Arceus): attacks, then the catch, the second shield and the Elite while the raid runs (v0.6.40).
  const wb = worldBossState(game, save, undefined, now);
  if (wb) {
    const arceus = [493, ...(game.forms ?? []).filter((f) => f.base === 493).map((f) => f.id)];
    const all = arceus.every(caught);
    const s2 = wb.second;
    const e = save.elite?.['493'];
    const tier = e?.ed === wb.n ? (e?.r?.t ?? 0) : 0;
    /** What's left once you've caught it (or own every form). */
    const more =
      s2?.phase === 'shield' && s2.attacksLeft
        ? `Second shield: ${s2.attacksLeft} attack${s2.attacksLeft > 1 ? 's' : ''} left today`
        : s2?.phase === 'fallen' && tier < 5
          ? `Arceus Elite ${['–', 'I', 'II', 'III', 'IV'][tier]}/V`
          : '';
    const ready = wb.phase === 'caught' || (all && wb.phase === 'capture');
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
      done: ready ? !more : wb.phase === 'shield' && !wb.attacksLeft,
      progress: (ready && more) || prog,
      ...(wb.phase === 'locked' ? { locked: true } : {}),
    });
  }

  // Deoxys: one form a week in its zone; the game picks one you don't own the first time you open it that week. With
  // every form caught the island closes and the zone runs Elite: one I–V track, then a ✦ of its own for each form, the
  // boss form rotating by week. So after Elite V the week is done once its form's shiny is caught.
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
      const form = eliteForm(zone, now);
      const run = chromaRun(S, zone, form);
      const shinies = zone.forms.filter((f) => chromaRun(S, zone, f)?.caught).length;
      const finished = best >= 5 && shinies === zone.forms.length;
      out.push({
        key: 'deoxys',
        label: 'Deoxys',
        icon: '🧬',
        path: '/legends?zone=386',
        done: best >= 5 && !!run?.caught,
        ...(finished ? { forever: true } : {}),
        progress: finished
          ? `All ${shinies} shiny forms`
          : best >= 5
            ? `✦ ${formName(form)}${run?.caught ? ' caught' : run?.won ? ' to catch' : ''} · ${shinies}/${zone.forms.length}`
            : `Elite ${['–', 'I', 'II', 'III', 'IV', 'V'][best]}/V · ${formName(form)}`,
      });
    }
  }

  // Battle Tower: this week's best floor (the weekly reward pays on it).
  const best = S.tower?.best?.week === towerWeek(now) ? (S.tower.best.floor ?? 0) : 0;
  out.push({
    key: 'tower',
    label: 'Battle Tower',
    icon: '🗼',
    path: '/tower',
    done: best > 0 && best >= (S.tower?.top ?? 0),
    progress: best ? `Floor ${best}${S.tower?.top ? ` / best ${S.tower.top}` : ''}` : 'Not climbed yet',
  });

  // Legendary Mega raid: Tuesdays (Paris) after the Kalos League; you choose the boss among the week's.
  // Done once its shiny is caught, the last step after its capture and Elite I–V.
  const open = leagueDone(game, save, 'kalos');
  const days = (MEGA_RAID_DAY - parisDay(now) + 7) % 7;
  const raid = open ? megaRaidRun(game, save, now) : undefined;
  const pick = open ? megaRaidPick(save, now) : undefined;
  const raidDone = !!raid && raid.captured && raid.tier >= 5 && !!raid.shiny?.caught;
  const step = !raid
    ? ''
    : raidDone
      ? '✦ caught'
      : !raid.captured
        ? 'to catch'
        : raid.tier < 5
          ? `Elite ${['–', 'I', 'II', 'III', 'IV'][raid.tier]}/V`
          : raid.shiny?.won
            ? '✦ to catch'
            : '✦ to beat';
  out.push({
    key: 'megaraid',
    label: 'Legendary Mega Raid',
    icon: '💠',
    path: raid || pick ? `/legends?tab=mega&zone=${raid?.zone.id ?? pick}` : '/legends?tab=mega',
    done: raidDone,
    progress: !open
      ? 'Win the Kalos League'
      : raid && (raidDone || days === 0)
        ? `${nameOf(raid.zone.id)?.name ?? raid.zone.name} · ${step}`
        : days === 0
          ? `Open today${pick ? `: you chose ${nameOf(pick)?.name ?? 'its boss'}` : ''}`
          : `Tuesday, in ${days} day${days > 1 ? 's' : ''}`,
    ...(open ? {} : { locked: true }),
  });
  return out;
}
