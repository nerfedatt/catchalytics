// World Boss (Arceus, weekly): its schedule, your attacks and the best teams. The damage is a fixed formula (the game's
// `WorldBoss.power`, `duration`, `plan`): no battle, so the best plan is exact. Whether the community has broken the shield
// lives on the game's server: the extension copies it from the World Boss tile the game shows.
import { allSpecies } from './forms.ts';
import { leagueDone } from './hunt.ts';
import type { RawSave, SaveMon } from './save.ts';
import type { GameData, Species, WorldBossRules } from './types.ts';

const DAY = 86_400_000;
const WEEK = 7 * DAY;

const PARIS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Paris',
  hourCycle: 'h23',
  weekday: 'short',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function paris(t: number) {
  const p: Record<string, string> = {};
  for (const x of PARIS.formatToParts(new Date(t))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, wd: WD.indexOf(p.weekday) };
}
const offset = (t: number) => {
  const p = paris(t);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(t / 60_000) * 60_000;
};
/** 18:00 Paris on the Paris date of `t` plus `days` (the game's `at18`). */
function at18(t: number, days = 0): number {
  const p = paris(t);
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  const u = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 18);
  return u - offset(u - offset(u));
}

/** What the extension read on the game's World Boss tile (`.rh-hb.wb`). */
export interface WorldBossTile {
  at: number;
  /** tease (soon), live (shield up), cap (fallen: catch window), gone. */
  kind: string;
  /** End of the tile's countdown (ms): shield end, catch window end, or next edition. */
  until: number | null;
  /** Shield HP left, 0–100. */
  pct: number | null;
  caught: boolean;
  boost: number | null;
}

export type WorldBossPhase = 'locked' | 'soon' | 'shield' | 'capture' | 'caught' | 'gone';

export interface WorldBossState {
  phase: WorldBossPhase;
  /** This edition's start (Friday 18:00 Paris), shield end, next edition. */
  start: number;
  shieldEnd: number;
  next: number;
  /** Edition number, when the save tells it. */
  n: number | null;
  /** Shield day (0…shieldDays−1) and when it rolls over. */
  day: number;
  dayEnd: number;
  /** End of the current phase, when known. */
  until: number | null;
  pct: number | null;
  boost: number;
  /** Phase read from the game's tile (else worked out from the clock and the save). */
  fromGame: boolean;
  attacksLeft: number;
  /** Pokémon that already attacked today. */
  used: Set<string>;
  /** Your damage this edition, from the save. */
  dealt: number;
}

interface SaveWb {
  ed?: number;
  day?: number;
  n?: number;
  dmg?: number;
  used?: Record<string, number>;
  caught?: number;
  fight?: { first?: number; n?: number; fallAt?: number };
}

export function worldBossState(game: GameData, save: RawSave, tile: WorldBossTile | undefined, now: number): WorldBossState | null {
  const R = game.rules.worldBoss;
  if (!R) return null;
  const wb = ((save as { wb?: SaveWb }).wb ?? {}) as SaveWb;
  const p = paris(now);
  let start = at18(now, -((p.wd - 5 + 7) % 7));
  if (start > now) start -= WEEK;
  start = at18(start);
  const shieldEnd = at18(start, R.shieldDays);
  const next = at18(start, 7);
  let day = 0;
  while (day < R.shieldDays - 1 && at18(start, day + 1) <= now) day++;
  const dayEnd = at18(start, day + 1);
  const first = wb.fight?.first;
  const n = first ? Math.round((start - at18(first)) / WEEK) + 1 : null;
  const sameDay = n != null && wb.ed === n && wb.day === day;
  const used = new Set(sameDay ? Object.keys(wb.used ?? {}) : []);
  const base = {
    start,
    shieldEnd,
    next,
    n,
    day,
    dayEnd,
    pct: null as number | null,
    boost: 1,
    fromGame: false,
    used,
    attacksLeft: Math.max(0, R.perDay - (sameDay ? (wb.n ?? 0) : 0)),
    dealt: n != null && wb.ed === n ? (wb.dmg ?? 0) : 0,
  };
  if (!leagueDone(game, save, R.unlock)) return { ...base, phase: 'locked', until: null };
  const caught = n != null && wb.caught === n;
  if (tile && tile.at >= start) {
    const phase: WorldBossPhase =
      tile.kind === 'live'
        ? 'shield'
        : tile.kind === 'cap'
          ? tile.caught || caught
            ? 'caught'
            : 'capture'
          : tile.kind === 'tease'
            ? 'soon'
            : 'gone';
    return { ...base, phase, until: tile.until, pct: tile.pct, boost: tile.boost ?? 1, fromGame: true };
  }
  if (caught) return { ...base, phase: 'caught', until: next };
  if (n != null && wb.fight?.n === n && wb.fight.fallAt) {
    const end = wb.fight.fallAt + R.captureH * 3_600_000;
    return { ...base, phase: now < end ? 'capture' : 'gone', until: now < end ? end : next };
  }
  return now < shieldEnd ? { ...base, phase: 'shield', until: shieldEnd } : { ...base, phase: 'gone', until: next };
}

/** A Pokémon's World Boss power: its best attacking stat at its level, shiny ×(1 + bonus), rank ×rankStat^rank. */
export function wbPower(game: GameData, R: WorldBossRules, byId: Map<number, Species>, m: SaveMon): number {
  const st = byId.get(m.id)?.stats;
  if (!st) return 0;
  const mult = (m.shiny ? 1 + R.shinyStat : 1) * game.rules.rankStat ** (m.rank ?? 0);
  const at = (b: number) => Math.floor((Math.floor((2 * b * m.level) / 100) + 5) * mult);
  return Math.max(at(st.atk), at(st.spa));
}

export interface WbRun {
  mons: { mon: SaveMon; power: number; dmg: number }[];
  /** Seconds, and damage (middle of the ±spread roll). */
  dur: number;
  dmg: number;
}

/**
 * The day's best attacks: your strongest Pokémon that haven't attacked today, six at a time, strongest first, as the
 * game's auto team picks them (one per species and shininess, one Mega, one per single-form family, no TEAM_APART pair).
 * Damage grows faster than team power (longer runs), so stacking the strongest together is best.
 */
export function wbPlan(game: GameData, save: RawSave, state: WorldBossState, runs = state.attacksLeft): WbRun[] {
  const R = game.rules.worldBoss;
  if (!R) return [];
  const byId = new Map(allSpecies(game).map((s) => [s.id, s]));
  const singles = new Set(R.singles);
  const baseOf = (id: number) => byId.get(id)?.base ?? id;
  const being = (m: SaveMon) =>
    byId.get(m.id)?.mega ? 'mega' : singles.has(baseOf(m.id)) ? `single:${baseOf(m.id)}` : `${m.shiny ? 'shiny' : 'mon'}:${m.id}`;
  const apart = (a: SaveMon, b: SaveMon) =>
    R.apart.some(([x, ys]) => (a.id === x && ys.includes(b.id)) || (b.id === x && ys.includes(a.id)));
  const pool = save.mons
    .filter((m) => !state.used.has(m.uid))
    .map((mon) => ({ mon, power: wbPower(game, R, byId, mon) }))
    .sort((a, b) => b.power - a.power);
  const out: WbRun[] = [];
  const taken = new Set<string>();
  for (let r = 0; r < runs; r++) {
    const keys = new Set<string>();
    const team: { mon: SaveMon; power: number }[] = [];
    for (const x of pool) {
      if (team.length >= R.team) break;
      if (taken.has(x.mon.uid) || keys.has(being(x.mon)) || team.some((y) => apart(x.mon, y.mon))) continue;
      keys.add(being(x.mon));
      team.push(x);
    }
    if (!team.length) break;
    team.forEach((x) => taken.add(x.mon.uid));
    const sum = team.reduce((a, x) => a + x.power, 0);
    const dur = Math.min(R.maxS, Math.max(R.minS, R.runS * (sum / R.ref) ** R.runExp));
    const mons = team.map((x) => ({ ...x, dmg: Math.round(x.power * R.dps * dur * state.boost) }));
    out.push({ mons, dur, dmg: mons.reduce((a, x) => a + x.dmg, 0) });
  }
  return out;
}
