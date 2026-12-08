// The game's 1v1 battle maths, ported from its bundle: damage (`Tt`), move choice (`Bn`, `Vn`),
// battle HP (`maxHp`) and the matchup value its auto-switch uses (`Tn`). No random rolls: expectations only.
import { battleStats, type StatContext } from './stats.ts';
import { effectiveness } from './typechart.ts';
import type { GameData, Species, Stats, TypeKey } from './types.ts';

export interface Fighter {
  sp: Species;
  level: number;
  stats: Stats;
  /** Battle max HP. */
  hp: number;
}

/** Battle effectiveness: the game clamps the type multiplier (CONFIG.TYPE_EFF_MIN/MAX). */
export function battleEff(data: GameData, attack: TypeKey, defender: TypeKey[]): number {
  const { typeEffMin = 0, typeEffMax = 4 } = data.rules;
  return Math.min(typeEffMax, Math.max(typeEffMin, effectiveness(data.typeChart, attack, defender)));
}

/** Damaging moves known at this level. */
export function movesAt(sp: Species, level: number): string[] {
  return sp.learn.filter(([lv]) => lv <= level).map(([, m]) => m);
}

/**
 * The game's move choice from base stats (`mainMove`, `bestMoveAgainst`): power × accuracy × STAB × effectiveness
 * × base Atk or SpA. With no target it is the move shown on the team screen.
 */
export function gameMove(data: GameData, sp: Species, level: number, foe?: TypeKey[]): string | null {
  let best: string | null = null,
    bv = -1;
  for (const key of movesAt(sp, level)) {
    const m = data.moves[key];
    if (!m || m.power <= 0) continue;
    const v =
      m.power *
      (m.acc / 100) *
      (sp.types.includes(m.type) ? 1.5 : 1) *
      (foe ? battleEff(data, m.type, foe) : 1) *
      (m.cat === 'phys' ? sp.stats.atk : sp.stats.spa);
    if (v > bv) {
      bv = v;
      best = key;
    }
  }
  return best;
}

/** Battle HP: stat HP × min(HP_LEVEL_MAX, 1 + HP_LEVEL_SCALE·L/100) × HP_BOOST. */
export function battleHp(data: GameData, statHp: number, level: number): number {
  const b = data.rules.battle;
  return Math.floor(statHp * Math.min(b.hpLevelMax, 1 + (b.hpLevelScale * level) / 100) * b.hpBoost);
}

export function fighter(data: GameData, sp: Species, ctx: StatContext): Fighter {
  const level = Math.min(100, ctx.level);
  const stats = battleStats(sp.stats, ctx, data.rules.rankStat);
  return { sp, level, stats, hp: battleHp(data, stats.hp, level) };
}

function damageCore(data: GameData, a: Fighter, d: Fighter, key: string): number {
  const m = data.moves[key];
  const phys = m.cat === 'phys';
  const atk = phys ? a.stats.atk : a.stats.spa;
  const def = phys ? d.stats.def : d.stats.spd;
  return (((2 * a.level) / 5 + 2) * m.power * atk) / Math.max(1, def) / 50 + 2;
}

/** Damage of one hit (game formula `Tt`, mean roll, no crit), before accuracy. 0 when the target is immune. */
export function hitDamage(data: GameData, a: Fighter, d: Fighter, key: string): number {
  const m = data.moves[key];
  if (!m || m.power <= 0) return 0;
  const e = battleEff(data, m.type, d.sp.types);
  if (e === 0) return 0;
  const stab = a.sp.types.includes(m.type) ? 1.5 : 1;
  const gap = data.rules.battle.levelGap ** (a.level - d.level);
  return Math.max(1, Math.floor(damageCore(data, a, d, key) * stab * e * gap * data.rules.battle.rollMean));
}

/** In-battle move choice against one target (`Vn`): the highest expected damage with real stats. */
export function battleMove(data: GameData, a: Fighter, d: Fighter): string | null {
  let best: string | null = null,
    bv = 0;
  for (const key of movesAt(a.sp, a.level)) {
    const m = data.moves[key];
    if (!m || m.power <= 0) continue;
    const v = damageCore(data, a, d, key) * (m.acc / 100) * (a.sp.types.includes(m.type) ? 1.5 : 1) * battleEff(data, m.type, d.sp.types);
    if (v > bv) {
      bv = v;
      best = key;
    }
  }
  return best ?? gameMove(data, a.sp, a.level, d.sp.types);
}

/** Expected damage per action, accuracy included. */
export function expectedHit(data: GameData, a: Fighter, d: Fighter): { move: string | null; dmg: number } {
  const move = battleMove(data, a, d);
  return { move, dmg: move ? (hitDamage(data, a, d, move) * data.moves[move].acc) / 100 : 0 };
}

export interface Duel {
  /** The game's matchup value (`Tn`): log2(hits the foe needs to KO me / hits I need to KO it). Auto-switch sends the highest. */
  tn: number;
  /** Hits I need to KO the foe from full HP (1000 when I can't hurt it). */
  kill: number;
  /** Hits the foe needs to KO me from full HP. */
  die: number;
  move: string | null;
  foeMove: string | null;
}

/** One matchup as the game's auto-switch rates it (`Tn`, `Da`): no foe damage multiplier, mean roll. */
export function duel(data: GameData, me: Fighter, foe: Fighter): Duel {
  const mine = expectedHit(data, me, foe),
    theirs = expectedHit(data, foe, me);
  const kill = mine.dmg > 0 ? Math.max(1, foe.hp / mine.dmg) : 1000;
  const die = theirs.dmg > 0 ? Math.max(1, me.hp / theirs.dmg) : 1000;
  return { tn: Math.log2(die / kill), kill, die, move: mine.move, foeMove: theirs.move };
}

export interface Member {
  f: Fighter;
  hp: number;
}

/**
 * One fight against one foe, as the game runs Underground fights: 1v1, the auto-switch sends the living member with
 * the best matchup, the next best takes over when it faints, HP carries over. Speed decides who hits first
 * (ties go to the foe). Foe damage × `foeMult` (CONFIG.ENEMY_DAMAGE). Mutates the members' HP.
 */
export function fight(data: GameData, team: Member[], foe: Fighter, foeMult: number): { won: boolean; foeLeft: number } {
  let foeHp = foe.hp;
  for (;;) {
    const alive = team.filter((m) => m.hp > 0);
    if (!alive.length) return { won: false, foeLeft: foeHp / foe.hp };
    const cur = alive.map((m) => ({ m, tn: duel(data, m.f, foe).tn })).sort((x, y) => y.tn - x.tn)[0].m;
    const mine = expectedHit(data, cur.f, foe).dmg;
    const theirs = expectedHit(data, foe, cur.f).dmg * foeMult;
    const tKill = mine > 0 ? Math.ceil(foeHp / mine) : Infinity;
    const tDie = theirs > 0 ? Math.ceil(cur.hp / theirs) : Infinity;
    if (tKill === Infinity && tDie === Infinity) return { won: false, foeLeft: 1 }; // stalemate: the game's round limit
    const first = cur.f.stats.spe > foe.stats.spe;
    if (first ? tKill <= tDie : tKill < tDie) {
      cur.hp -= (first ? tKill - 1 : tKill) * theirs;
      return { won: true, foeLeft: 0 };
    }
    foeHp -= (first ? tDie : tDie - 1) * mine;
    cur.hp = 0;
  }
}
