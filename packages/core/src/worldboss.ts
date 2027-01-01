// World Boss (Arceus, weekly): its schedule, your attacks and the best teams. The damage is a fixed formula (the game's
// `WorldBoss.power`, `duration`, `plan`): no battle, so the best plan is exact. Whether the community has broken the shield
// lives on the game's server: the extension copies it from the World Boss tile the game shows.
import { allSpecies } from './forms.ts';
import { leagueDone } from './hunt.ts';
import type { RawSave, SaveMon } from './save.ts';
import { baseSpeciesId } from './regions.ts';
import type { GameData, Species, TypeKey, WorldBossRules } from './types.ts';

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

const ARCEUS = 493;
/** Arceus and its 17 type forms: with all 18, the second shield and the Elite are open without this week's catch. */
const arceusForms = (game: GameData) => [ARCEUS, ...(game.forms ?? []).filter((f) => f.base === ARCEUS).map((f) => f.id)];

/** What the extension read on the game's World Boss tile (`.rh-hb.wb`). */
export interface WorldBossTile {
  at: number;
  /** tease (soon), live (shield up), cap (fallen: catch window), two (the second shield, then Arceus Elite), gone. */
  kind: string;
  /** End of the tile's countdown (ms): shield end, end of the raid, or next edition (`gone`, and `two` with all caught). */
  until: number | null;
  /** Shield HP left, 0–100. */
  pct: number | null;
  caught: boolean;
  boost: number | null;
  /** `two`: the second shield is still up, its current type, and its bars' types in order (null: not shown yet). */
  up?: boolean;
  type?: string | null;
  types?: (string | null)[] | null;
}

export type WorldBossPhase = 'locked' | 'soon' | 'shield' | 'capture' | 'caught' | 'gone';

/** The second shield (v0.6.40), up from the first one's fall to the end of the raid. */
export interface SecondShield {
  /** locked: catch Arceus first. fallen: the raid lasts a day more and Arceus Elite is open. */
  phase: 'locked' | 'shield' | 'fallen';
  /** The current bar's type, and the bars' types in order (null: not known yet). */
  type: TypeKey | null;
  types: (TypeKey | null)[];
  pct: number | null;
  attacksLeft: number;
  used: Set<string>;
  dayEnd: number;
  dealt: number;
  /** The week's Arceus Elite multipliers, once the save has them. */
  hpx?: number[];
}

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
  /** End of the raid (catch, second shield, Elite), while it runs. */
  raidEnd: number | null;
  second: SecondShield | null;
}

interface SaveWb {
  ed?: number;
  day?: number;
  n?: number;
  dmg?: number;
  used?: Record<string, number>;
  caught?: number;
  /** `s2`: when the second shield fell; `types` and `hpx` come with it. */
  fight?: { first?: number; n?: number; fallAt?: number; s2?: number; types?: string[]; hpx?: number[] };
  /** Your attacks on the second shield. */
  s2?: { ed?: number; day?: number; n?: number; dmg?: number; used?: Record<string, number> };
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
    raidEnd: null as number | null,
    second: null as SecondShield | null,
  };
  if (!leagueDone(game, save, R.unlock)) return { ...base, phase: 'locked', until: null };
  const caught = n != null && wb.caught === n;
  const fight = n != null && wb.fight?.n === n ? wb.fight : undefined;
  const fellAt = fight?.fallAt;
  const savedEnd = fellAt ? fellAt + (fight.s2 ? 2 : 1) * R.captureH * 3_600_000 : null;
  // A tile whose countdown has run out, or read before the shield the save knows has fallen, is out of date.
  const seen = tile && tile.at >= start && !(tile.until && tile.until <= now) && !(tile.kind === 'live' && fellAt) ? tile : undefined;
  const two = seen?.kind === 'two' ? seen : undefined;
  const tileEnd = seen && (seen.kind === 'cap' || (two && (two.up || !two.caught))) ? seen.until : null;
  const raidEnd = Math.max(tileEnd ?? 0, savedEnd ?? 0) || null;
  const types = Object.keys(game.types);
  const typeOf = (t: string | null | undefined): TypeKey | null => (t && types.includes(t) ? (t as TypeKey) : null);
  const second = (): SecondShield => {
    let d2 = 0;
    while (at18(start, d2 + 1) <= now) d2++;
    const s2 = n != null && wb.s2?.ed === n ? wb.s2 : undefined;
    const today = s2?.day === d2 ? s2 : undefined;
    const fallen = !!fight?.s2 || (!!two && !two.up);
    const ready = caught || !!seen?.caught || !!two || arceusForms(game).every((id) => save.dex?.[id]?.caught);
    return {
      phase: fallen ? 'fallen' : ready ? 'shield' : 'locked',
      type: fallen ? null : typeOf(two?.type),
      types: (two?.types ?? fight?.types ?? []).map(typeOf),
      pct: fallen ? 0 : (two?.pct ?? null),
      attacksLeft: Math.max(0, R.perDay - (today?.n ?? 0)),
      used: new Set(Object.keys(today?.used ?? {})),
      dayEnd: at18(start, d2 + 1),
      dealt: s2?.dmg ?? 0,
      ...(fight?.hpx ? { hpx: fight.hpx } : {}),
    };
  };
  const open = R.typeBonus && raidEnd && now < raidEnd ? { raidEnd, second: second() } : {};
  if (seen) {
    const got = seen.caught || caught;
    const phase: WorldBossPhase =
      seen.kind === 'live'
        ? 'shield'
        : seen.kind === 'cap' || seen.kind === 'two'
          ? got
            ? 'caught'
            : 'capture'
          : seen.kind === 'tease'
            ? 'soon'
            : 'gone';
    return {
      ...base,
      ...open,
      phase,
      until: seen.until,
      pct: seen.kind === 'two' ? null : seen.pct,
      boost: seen.boost ?? 1,
      fromGame: true,
    };
  }
  if (raidEnd && now < raidEnd) return { ...base, ...open, phase: caught ? 'caught' : 'capture', until: raidEnd };
  if (caught) return { ...base, phase: 'caught', until: next };
  if (fellAt) return { ...base, phase: 'gone', until: next };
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
  /** `strong`: gets the second shield's type bonus. */
  mons: { mon: SaveMon; power: number; dmg: number; strong: boolean }[];
  /** Seconds, and damage (middle of the ±spread roll). */
  dur: number;
  dmg: number;
}

/**
 * The day's best attacks: your strongest Pokémon that haven't attacked today, six at a time, strongest first, as the
 * game's auto team picks them (one per species and shininess, one Mega, one per single-form family, no TEAM_APART pair).
 * Damage grows faster than team power (longer runs), so stacking the strongest together is best. Arceus stays out.
 * `second`: for the second shield, where a Pokémon with a type super effective on the bar's `type` deals ×typeBonus.
 */
export function wbPlan(
  game: GameData,
  save: RawSave,
  state: WorldBossState,
  second?: { type: TypeKey | null; used: Set<string>; attacksLeft: number },
): WbRun[] {
  const R = game.rules.worldBoss;
  if (!R) return [];
  const byId = new Map(allSpecies(game).map((s) => [s.id, s]));
  const singles = new Set(R.singles);
  const baseOf = (id: number) => byId.get(id)?.base ?? id;
  const being = (m: SaveMon) =>
    byId.get(m.id)?.mega ? 'mega' : singles.has(baseOf(m.id)) ? `single:${baseOf(m.id)}` : `${m.shiny ? 'shiny' : 'mon'}:${m.id}`;
  const apart = (a: SaveMon, b: SaveMon) =>
    R.apart.some(([x, ys]) => (a.id === x && ys.includes(b.id)) || (b.id === x && ys.includes(a.id)));
  const { used, attacksLeft: runs } = second ?? state;
  const boost = second ? 1 : state.boost;
  const on = second?.type;
  const strong = (m: SaveMon) => !!on && !!byId.get(m.id)?.types.some((t) => (game.typeChart[t]?.[on] ?? 1) > 1);
  const bonus = (x: { strong: boolean }) => (x.strong ? (R.typeBonus ?? 1) : 1);
  const pool = save.mons
    .filter((m) => !used.has(m.uid) && baseSpeciesId(m.id) !== ARCEUS)
    .map((mon) => ({ mon, power: wbPower(game, R, byId, mon), strong: strong(mon) }))
    .sort((a, b) => b.power * bonus(b) - a.power * bonus(a));
  const out: WbRun[] = [];
  const taken = new Set<string>();
  for (let r = 0; r < runs; r++) {
    const keys = new Set<string>();
    const team: typeof pool = [];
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
    const mons = team.map((x) => ({ ...x, dmg: Math.round(x.power * R.dps * dur * boost * bonus(x)) }));
    out.push({ mons, dur, dmg: mons.reduce((a, x) => a + x.dmg, 0) });
  }
  return out;
}
