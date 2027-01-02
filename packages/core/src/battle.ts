// The game's 1v1 battle maths, ported from its bundle: damage (`Tt`), move choice (`Bn`, `Vn`),
// battle HP (`maxHp`), the matchup value its auto-switch uses (`Tn`), and a turn-by-turn fight with statuses (`Mo`, `Gn`, `eo`).
import { battleStats, type StatContext } from './stats.ts';
import { immuneTo, resistAfter, statusDuel, statusMoveFor, statusMovesAt, statusRules, statusStat, TRI } from './status.ts';
import { effectiveness } from './typechart.ts';
import type { GameData, Species, Stats, TypeKey } from './types.ts';

export interface Fighter {
  sp: Species;
  level: number;
  stats: Stats;
  /** Battle max HP. */
  hp: number;
  /** A boss (raid boss): boss status rules apply to it. */
  boss?: boolean;
  /** Weather damage multipliers on its moves by type (`WEATHER.TYPES[w].damage`), when the fight has weather. */
  wx?: Record<string, number>;
}

/** Battle effectiveness: the game clamps the type multiplier (CONFIG.TYPE_EFF_MIN/MAX). */
export function battleEff(data: GameData, attack: TypeKey, defender: TypeKey[]): number {
  const { typeEffMin = 0, typeEffMax = 4 } = data.rules;
  return Math.min(typeEffMax, Math.max(typeEffMin, effectiveness(data.typeChart, attack, defender)));
}

const known = new WeakMap<Species, string[][]>();
/** Damaging moves known at this level. */
export function movesAt(sp: Species, level: number): readonly string[] {
  let at = known.get(sp);
  if (!at) known.set(sp, (at = []));
  return (at[level] ??= sp.learn.filter(([lv]) => lv <= level).map(([, m]) => m));
}

/**
 * The game's move choice from base stats (`mainMove`, `bestMoveAgainst`): power × accuracy × STAB × effectiveness
 * × base Atk or SpA. With no target it is the move shown on the team screen. `mean`: HP-based power at its mean
 * (`meanPower`), for our own scores.
 */
export function gameMove(data: GameData, sp: Species, level: number, foe?: TypeKey[], mean = false): string | null {
  let best: string | null = null,
    bv = -1;
  for (const key of movesAt(sp, level)) {
    const m = data.moves[key];
    if (!m || m.power <= 0) continue;
    const v =
      (mean ? meanPower(data, key) : m.power) *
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

/** One side of a hit, for moves whose power depends on it. */
export interface Side {
  /** HP left, as a share. */
  hp: number;
  status: string | null;
}
const FRESH: Side = { hp: 1, status: null };

/** Power multiplier of a move in this state (`ln`): CONFIG.POWER_IF and POWER_HP. 1 for every other move. */
export function powerMult(data: GameData, key: string, a: Side = FRESH, d: Side = FRESH): number {
  const { powerIf, powerHp } = data.rules.battle;
  const byHp = powerHp?.[key];
  if (byHp) {
    const power = data.moves[key].power;
    const share = (s: Side) => Math.min(1, Math.max(0, s.hp));
    if (byHp.low) {
      const left = Math.floor(48 * share(a));
      return (byHp.low.find(([cap]) => left <= cap) ?? byHp.low[byHp.low.length - 1])[1] / power;
    }
    return Math.max(1 / power, share(byHp.foe ? d : a));
  }
  const when = powerIf?.[key];
  if (!when) return 1;
  const on = when.foe ? when.foe.includes(d.status ?? '') : when.self ? when.self.includes(a.status ?? '') : d.hp <= 0.5;
  if (!on) return 1;
  return when.fullAtk ? 2 / statusStat(statusRules(data), a.status, 'atk') : 2;
}

/** The same as the move choice sees it (`as`): a move that ends the status it feeds on gets no bonus there. */
export const choiceMult = (data: GameData, key: string, a?: Side, d?: Side): number =>
  data.rules.battle.powerIf?.[key]?.cure ? 1 : powerMult(data, key, a, d);

/** The status this move's hit ends on a target that has it and survives (Wake-Up Slap, Smelling Salts). */
export function curesOn(data: GameData, key: string, status: string | null): boolean {
  const when = data.rules.battle.powerIf?.[key];
  return !!when?.cure && !!status && !!when.foe?.includes(status);
}

/** A move's power with no fight state at hand, as the game's team picker counts it (`Xe`). */
export function meanPower(data: GameData, key: string): number {
  const { powerHp, powerHpMean = 1 } = data.rules.battle;
  const byHp = powerHp?.[key];
  return data.moves[key].power * (byHp && !byHp.low ? powerHpMean : 1);
}

/** Whether a move's power changes with HP or status. */
export const shifts = (data: GameData, key: string): boolean =>
  key in (data.rules.battle.powerIf ?? {}) || key in (data.rules.battle.powerHp ?? {});

const shifty = new WeakMap<Species, boolean>();
/** Whether any of its moves changes power with HP or status: its move choice can't be cached by stats alone. */
export function hasShiftingPower(data: GameData, sp: Species): boolean {
  let v = shifty.get(sp);
  if (v == null) shifty.set(sp, (v = sp.learn.some(([, k]) => shifts(data, k))));
  return v;
}

/** Status stat cuts on the attacker's Atk/SpA and the defender's Def/SpD (`wn`), and both sides' state (fresh when left out). */
export interface StatusCuts {
  atk?: number;
  spa?: number;
  def?: number;
  spd?: number;
  own?: Side;
  foe?: Side;
}

function damageCore(data: GameData, a: Fighter, d: Fighter, key: string, mult: number, cuts: StatusCuts = {}): number {
  const m = data.moves[key];
  const phys = m.cat === 'phys';
  const atk = phys ? a.stats.atk * (cuts.atk ?? 1) : a.stats.spa * (cuts.spa ?? 1);
  const def = phys ? d.stats.def * (cuts.def ?? 1) : d.stats.spd * (cuts.spd ?? 1);
  return (((2 * a.level) / 5 + 2) * m.power * mult * atk) / Math.max(1, def) / 50 + 2;
}

/** A hit before its roll, unrounded: 0 when it does nothing. */
function hitBase(data: GameData, a: Fighter, d: Fighter, key: string, cuts?: StatusCuts): number {
  const m = data.moves[key];
  if (!m || m.power <= 0) return 0;
  const e = battleEff(data, m.type, d.sp.types);
  if (e === 0) return 0;
  const stab = (a.sp.types.includes(m.type) ? 1.5 : 1) * (a.wx?.[m.type] ?? 1);
  const gap = data.rules.battle.levelGap ** (a.level - d.level);
  return damageCore(data, a, d, key, powerMult(data, key, cuts?.own, cuts?.foe), cuts) * stab * e * gap;
}

/** Damage of one hit (game formula `Tt`), before accuracy. 0 when the target is immune. Mean roll and no crit by default. */
export function hitDamage(
  data: GameData,
  a: Fighter,
  d: Fighter,
  key: string,
  roll = data.rules.battle.rollMean,
  cuts?: StatusCuts,
): number {
  const base = hitBase(data, a, d, key, cuts);
  return base > 0 ? Math.max(1, Math.floor(base * roll)) : 0;
}

/** What a move is worth to the in-battle choice (`Vn`): its expected damage. */
function moveValue(data: GameData, a: Fighter, d: Fighter, key: string, cuts?: StatusCuts): number {
  const m = data.moves[key];
  if (!m || m.power <= 0) return 0;
  return (
    damageCore(data, a, d, key, choiceMult(data, key, cuts?.own, cuts?.foe), cuts) *
    (m.acc / 100) *
    (a.sp.types.includes(m.type) ? 1.5 : 1) *
    battleEff(data, m.type, d.sp.types)
  );
}

/** In-battle move choice against one target (`Vn`): the highest expected damage with real stats (status cuts included). */
export function battleMove(data: GameData, a: Fighter, d: Fighter, cuts?: StatusCuts): string | null {
  let best: string | null = null,
    bv = 0;
  for (const key of movesAt(a.sp, a.level)) {
    const v = moveValue(data, a, d, key, cuts);
    if (v > bv) {
      bv = v;
      best = key;
    }
  }
  return best ?? gameMove(data, a.sp, a.level, d.sp.types);
}

/** Expected damage per action, accuracy included. Both sides fresh, like the game's matchup value, unless `cuts` says otherwise. */
export function expectedHit(data: GameData, a: Fighter, d: Fighter, cuts?: StatusCuts): { move: string | null; dmg: number } {
  const move = battleMove(data, a, d, cuts);
  return { move, dmg: move ? (hitDamage(data, a, d, move, undefined, cuts) * data.moves[move].acc) / 100 : 0 };
}

/**
 * A hit as the game's team pickers weigh it: the best move's expected damage (accuracy, STAB, type, level gap), with
 * HP-based power at its mean and no roll.
 */
export function pickerHit(data: GameData, a: Fighter, d: Fighter): number {
  const gap = data.rules.battle.levelGap ** (a.level - d.level);
  let best = 0;
  for (const key of movesAt(a.sp, a.level)) {
    const m = data.moves[key];
    if (!m || m.power <= 0) continue;
    const core = damageCore(data, a, d, key, meanPower(data, key) / m.power);
    best = Math.max(best, core * (m.acc / 100) * (a.sp.types.includes(m.type) ? 1.5 : 1) * battleEff(data, m.type, d.sp.types) * gap);
  }
  return best;
}

const HP_STEPS = [0.875, 0.625, 0.375, 0.125];
/**
 * Mean damage per action over a whole KO, for moves whose power follows HP (Eruption fades, Brine and Flail grow):
 * the target's HP in four equal parts, the user losing `loss` of its own HP meanwhile. Statuses are left out.
 */
function wholeHit(data: GameData, a: Fighter, d: Fighter, fresh: number, loss: number): number {
  if (fresh <= 0 || !hasShiftingPower(data, a.sp)) return fresh;
  let rounds = 0;
  for (const hp of HP_STEPS) {
    const own = { hp: 1 - (1 - hp) * Math.min(1, loss), status: null };
    rounds += 1 / Math.max(1e-9, expectedHit(data, a, d, { own, foe: { hp, status: null } }).dmg);
  }
  return HP_STEPS.length / rounds;
}

export interface Duel {
  /** The game's matchup value (`Tn`): log2(hits the foe needs to KO me / hits I need to KO it). Auto-switch sends the highest. Ignores statuses, like the game. */
  tn: number;
  /** Rounds I need to KO the foe from full HP (1000 when I can't hurt it), statuses included. */
  kill: number;
  /** Rounds the foe needs to KO me from full HP, statuses included. */
  die: number;
  move: string | null;
  foeMove: string | null;
  /** True when a status can be involved (a status move, or a move with a status effect). */
  status: boolean;
}

/** Confusion self-hit (`Gn`): power 40, own Atk against own Def, no type, no roll. */
export const selfHitDamage = (f: Fighter): number =>
  Math.max(1, Math.floor((((2 * f.level) / 5 + 2) * 40 * f.stats.atk) / Math.max(1, f.stats.def) / 50 + 2));

/**
 * One matchup from full HP. `tn` is the game's own value (`Tn`, mean roll, no statuses, both at full HP). `kill` and `die`
 * follow HP-based move power down to the KO and add the statuses both sides can inflict (expected-value model, see
 * status.ts). No foe damage multiplier.
 */
export function duel(data: GameData, me: Fighter, foe: Fighter): Duel {
  const mine = expectedHit(data, me, foe),
    theirs = expectedHit(data, foe, me);
  const k0 = mine.dmg > 0 ? Math.max(1, foe.hp / mine.dmg) : 1000;
  const d0 = theirs.dmg > 0 ? Math.max(1, me.hp / theirs.dmg) : 1000;
  const mineAll = wholeHit(data, me, foe, mine.dmg, k0 / d0),
    theirsAll = wholeHit(data, foe, me, theirs.dmg, d0 / k0);
  const st = statusDuel(
    data,
    {
      types: me.sp.types,
      hp: me.hp,
      dmg: mineAll,
      move: mine.move,
      statusMoves: statusMovesAt(me.sp, me.level),
      selfHit: selfHitDamage(me),
    },
    {
      types: foe.sp.types,
      hp: foe.hp,
      dmg: theirsAll,
      move: theirs.move,
      statusMoves: statusMovesAt(foe.sp, foe.level),
      selfHit: selfHitDamage(foe),
      boss: foe.boss,
    },
  );
  return { tn: Math.log2(d0 / k0), kill: st.kill, die: st.die, move: mine.move, foeMove: theirs.move, status: st.any };
}

/** A Pokémon's status during a run: kept between fights until a heal (confusion ends with each battle). */
export interface StatusState {
  status: string | null;
  /** Actions taken under burn, poison or paralysis (`bit`). */
  bit: number;
  /** Actions left asleep. */
  sleep: number;
  confused: number;
}
export const cleanStatus = (): StatusState => ({ status: null, bit: 0, sleep: 0, confused: 0 });

export interface Member {
  f: Fighter;
  hp: number;
  st?: StatusState;
  /** Its last attack missed: the next one can't (the game never misses twice in a row, across fights too). */
  missed?: boolean;
}

const cutsOf = (data: GameData, att: StatusState, def: StatusState, attHp: number, defHp: number): StatusCuts => {
  const r = statusRules(data);
  return {
    atk: statusStat(r, att.status, 'atk'),
    spa: statusStat(r, att.status, 'spa'),
    def: statusStat(r, def.status, 'def'),
    spd: statusStat(r, def.status, 'spd'),
    own: { hp: attHp, status: att.status },
    foe: { hp: defHp, status: def.status },
  };
};

/**
 * One fighter's turn, shared by every kind of fight: status checks, then the most accurate move that KOs even on the
 * lowest roll (`zn`); without one, a status move 30% of the time when one can land, else the best move. Attacks roll
 * accuracy (never two misses in a row), crits and 0.85–1; then burn or poison damage. Foe damage × `foeMult`
 * (CONFIG.ENEMY_DAMAGE). `rand` is our own generator, never the game's. Move choices and matchups are remembered per
 * `Fighter`, so keep one kit for fights between the same ones; `newBattle` forgets what lasts one battle.
 */
export function fightKit(data: GameData, foeMult: number, rand: () => number) {
  const r = statusRules(data);
  let landed = new Map<object, Record<string, number>>(); // resist counters per target, this battle
  const pairs = new Map<Fighter, Map<Fighter, Pair[]>>();
  /** What `a` can do to `d` with these statuses, worked out once. */
  const pairOf = (a: Fighter, d: Fighter, as: string | null, ds: string | null): Pair => {
    let of = pairs.get(a);
    if (!of) pairs.set(a, (of = new Map()));
    let list = of.get(d);
    if (!list) of.set(d, (list = []));
    for (const p of list) if (p.as === as && p.ds === ds) return p;
    const p: Pair = { as, ds, worth: hasShiftingPower(data, a.sp) ? [] : null, base: new Map(), move: undefined, kos: null };
    list.push(p);
    return p;
  };
  /** Damage of a hit (`hitDamage`): all but the roll is remembered, unless the move's power follows HP or status. */
  const hit = (p: Pair, a: Fightable, d: Fightable, key: string, roll: number): number => {
    let base = p.base.get(key);
    if (base === undefined) p.base.set(key, (base = shifts(data, key) ? NaN : hitBase(data, a.f, d.f, key, cutsFor(a, d))));
    if (base !== base) return hitDamage(data, a.f, d.f, key, roll, cutsFor(a, d));
    return base > 0 ? Math.max(1, Math.floor(base * roll)) : 0;
  };
  const chooseMove = (p: Pair, a: Fightable, d: Fightable): string | null => {
    if (p.worth) {
      // `battleMove`, working out again only the moves whose power follows HP or status.
      const cuts = cutsFor(a, d);
      const keys = movesAt(a.f.sp, a.f.level);
      let best: string | null = null,
        bv = 0;
      for (let i = 0; i < keys.length; i++) {
        let v = (p.worth[i] ??= shifts(data, keys[i]) ? NaN : moveValue(data, a.f, d.f, keys[i], cuts));
        if (v !== v) v = moveValue(data, a.f, d.f, keys[i], cuts);
        if (v > bv) {
          bv = v;
          best = keys[i];
        }
      }
      return best ?? gameMove(data, a.f.sp, a.f.level, d.f.sp.types);
    }
    if (p.move === undefined) p.move = battleMove(data, a.f, d.f, cutsFor(a, d));
    return p.move;
  };
  // Moves by accuracy then power, with their lowest damage roll: the first that covers the target's HP is the KO move (`zn`).
  const finisher = (p: Pair, a: Fightable, d: Fightable, isFoe: boolean): string | null => {
    const low = (key: string) => {
      const n = hit(p, a, d, key, 0.85);
      return isFoe && n > 0 ? Math.max(1, Math.round(n * foeMult)) : n;
    };
    p.kos ??= movesAt(a.f.sp, a.f.level)
      .map((key) => ({ key, min: low(key), shifts: shifts(data, key) }))
      .filter((x) => x.min > 0)
      .sort((x, y) => data.moves[y.key].acc - data.moves[x.key].acc || data.moves[y.key].power - data.moves[x.key].power);
    for (const x of p.kos) if ((x.shifts ? low(x.key) : x.min) >= d.hp) return x.key;
    return null;
  };
  const inflict = (target: Fightable, status: string) => {
    const st = target.st;
    if (status === 'confusion') {
      st.confused = 2 + Math.floor(rand() * 4);
      return;
    }
    st.status = status;
    st.bit = 0;
    st.sleep = status === 'sleep' ? 1 + Math.floor(rand() * 3) : 0;
    if (r.resist.on.includes(status)) {
      const c = landed.get(target) ?? {};
      c[status] = (c[status] ?? 0) + 1;
      landed.set(target, c);
    }
  };
  const canGet = (types: string[], st: StatusState, status: string) =>
    status === 'confusion' ? !st.confused : !st.status && !immuneTo(r, types, status);
  const resist = (target: object, status: string) => resistAfter(r, status, landed.get(target)?.[status] ?? 0);
  const cutsFor = (a: Fightable, d: Fightable) => cutsOf(data, a.st, d.st, a.hp / a.f.hp, d.hp / d.f.hp);

  /** One action of `a` on `d`. Returns damage dealt to anyone (for the stall counter). */
  const act = (a: Fightable, d: Fightable, isFoe: boolean): number => {
    const ast = a.st,
      dst = d.st;
    let dealt = 0;
    // Before acting (`Gn`).
    let skip = false;
    if (ast.status === 'sleep') {
      if (ast.sleep > 0) {
        ast.sleep--;
        skip = true;
      } else ast.status = null;
    } else if (ast.status === 'freeze') {
      if (rand() >= r.thaw) skip = true;
      else ast.status = null;
    } else if (ast.status === 'paralysis') {
      ast.bit++;
      if (rand() < r.fullPara) skip = true;
    }
    if (!skip && ast.confused) {
      if (--ast.confused > 0 && rand() < r.confSelfHit) {
        const n = selfHitDamage(a.f);
        a.hp -= n;
        dealt += n;
        skip = true;
      }
    }
    if (!skip && a.hp > 0 && d.hp > 0) {
      const p = pairOf(a.f, d.f, ast.status, dst.status);
      const ko = finisher(p, a, d, isFoe);
      const sm = ko ? null : statusMoveFor(data, statusMovesAt(a.f.sp, a.f.level), d.f.sp.types, !!dst.status, !!dst.confused);
      if (sm && rand() < r.moveChance) {
        if (rand() * 100 < sm.chance * resist(d, sm.status) && canGet(d.f.sp.types, dst, sm.status)) inflict(d, sm.status);
      } else {
        const key = ko ?? chooseMove(p, a, d);
        const m = key ? data.moves[key] : undefined;
        const lands = !!m && (a.missed || rand() * 100 <= m.acc);
        if (m) a.missed = !lands;
        if (m && lands) {
          const crit = rand() < r.critChance;
          let n = hit(p, a, d, key!, (0.85 + rand() * 0.15) * (crit ? r.critMult : 1));
          if (n > 0 && isFoe) n = Math.max(1, Math.round(n * foeMult));
          if (n > 0) {
            d.hp -= n;
            dealt += n;
            if (d.hp > 0) {
              if (curesOn(data, key!, dst.status)) {
                dst.status = null;
                dst.bit = 0;
                dst.sleep = 0;
              }
              if (dst.status === 'freeze' && m.type === 'fire') dst.status = null;
              if (m.fx) {
                const s = m.fx[0] === 'tri' ? TRI[Math.floor(rand() * 3)] : m.fx[0];
                if (rand() * 100 < m.fx[1] * resist(d, s) && canGet(d.f.sp.types, dst, s)) inflict(d, s);
              }
            }
          }
        }
      }
    }
    // After acting (`eo`): paralysis wears off, burn and poison hurt.
    if (a.hp > 0) {
      if (ast.status === 'paralysis' && ast.bit >= r.paraTurns) {
        ast.status = null;
        ast.bit = 0;
      } else if (ast.status === 'burn' || ast.status === 'poison') {
        const n = Math.max(1, Math.floor(a.f.hp / r.dotDiv));
        a.hp -= n;
        dealt += n;
        if (++ast.bit >= r.dotTurns && a.hp > 0) {
          ast.status = null;
          ast.bit = 0;
        }
      }
    }
    return dealt;
  };

  /** Who `a` attacks among the foes out (`yr`): the most power × type per HP left, give or take 5%. */
  const target = (a: Fightable, foes: Fightable[]): Fightable => {
    if (foes.length === 1) return foes[0];
    let best = foes[0],
      bv = -1;
    for (const d of foes) {
      const key = chooseMove(pairOf(a.f, d.f, a.st.status, d.st.status), a, d);
      const m = key ? data.moves[key] : undefined;
      let power = 0;
      if (m) {
        const cuts = shifts(data, key!) ? cutsFor(a, d) : null;
        power = m.power * (cuts ? powerMult(data, key!, cuts.own, cuts.foe) : 1) * battleEff(data, m.type, d.f.sp.types);
      }
      const v = (power / Math.max(1, d.hp)) * (0.95 + rand() * 0.1);
      if (v > bv) {
        bv = v;
        best = d;
      }
    }
    return best;
  };

  const speed = (u: Fightable) => u.f.stats.spe * (u.st.status === 'paralysis' ? 0.25 : 1);
  const views = new Map<Fighter, Map<Fighter, FoeView>>();
  /** What the auto-switch knows of a matchup (`Dt`): mean roll, full HP, no statuses. */
  const view = (me: Fighter, foe: Fighter): FoeView => {
    let of = views.get(me);
    if (!of) views.set(me, (of = new Map()));
    let v = of.get(foe);
    if (!v) {
      const mine = expectedHit(data, me, foe),
        theirs = expectedHit(data, foe, me);
      const type = theirs.move ? data.moves[theirs.move]?.type : undefined;
      v = {
        kill: mine.dmg > 0 ? Math.max(1, foe.hp / mine.dmg) : 1000,
        die: theirs.dmg > 0 ? Math.max(1, me.hp / theirs.dmg) : 1000,
        weak: type ? battleEff(data, type, me.sp.types) : 0,
      };
      of.set(foe, v);
    }
    return v;
  };
  return { act, target, speed, view, newBattle: () => void (landed = new Map()) };
}
export type FightKit = ReturnType<typeof fightKit>;

/** A fighter in a battle, with its statuses. */
interface Fightable {
  f: Fighter;
  hp: number;
  st: StatusState;
  missed?: boolean;
}
/** One fighter against another, with given statuses. */
interface Pair {
  as: string | null;
  ds: string | null;
  /** When some of its moves follow HP or status: what each move is worth (NaN for those), instead of `move`. */
  worth: number[] | null;
  /** Damage before the roll, by move (NaN: depends on HP or status). */
  base: Map<string, number>;
  move: string | null | undefined;
  kos: { key: string; min: number; shifts: boolean }[] | null;
}
interface FoeView {
  /** Hits I need to KO it, hits it needs to KO me, and how effective its move is on me. */
  kill: number;
  die: number;
  weak: number;
}

/** Readies members for a battle: statuses stay, confusion doesn't. */
function enter(team: Member[]): asserts team is Fightable[] {
  for (const m of team) {
    m.st ??= cleanStatus();
    m.st.confused = 0;
  }
}

/** The members on the team: everyone, or with `size` the first ones standing. */
function onTeam<T extends Member>(team: T[], size?: number): T[] {
  if (!size) return team;
  const out: T[] = [];
  for (const m of team) if (m.hp > 0 && out.push(m) === size) break;
  return out;
}

const hpShare = (list: Member[]) => list.reduce((x, m) => x + Math.max(0, m.hp), 0) / list.reduce((x, m) => x + m.f.hp, 0);

/**
 * One fight against one foe, as the game runs Underground fights, turn by turn (see `fightKit`): 1v1, the auto-switch
 * sends the living member with the best `Tn`, the next best takes over when it faints. Each round both act, faster
 * first (paralysis ×0.25, random ties). After 8 rounds without damage (or 200 rounds) the fight ends without a KO and
 * the run goes on. Mutates the members' HP and statuses.
 * `survived`: the team still stands (the run goes on); `won`: the foe was KO'd or out-lasted. `actions`: moves taken by
 * both sides (the adventure spends one step on each).
 * `opts.slots`: only the first so many standing members of `team` are on the team, the next one joining when one faints
 * (Battle Tower). `opts.tn`: matchup values worked out elsewhere, to share them between fights.
 */
export function simFight(
  data: GameData,
  team: Member[],
  foe: Fighter,
  foeMult: number,
  rand: () => number,
  opts: { slots?: number; tn?: (f: Fighter) => number } = {},
): { won: boolean; survived: boolean; foeLeft: number; actions: number } {
  const r = statusRules(data);
  const kit = fightKit(data, foeMult, rand);
  enter(team);
  const foeUnit: Fightable = { f: foe, hp: foe.hp, st: cleanStatus() };
  const tnCache = new Map<Fighter, number>();
  const tnOf = (f: Fighter) => {
    if (opts.tn) return opts.tn(f);
    let v = tnCache.get(f);
    if (v == null) tnCache.set(f, (v = duel(data, f, foe).tn));
    return v;
  };
  const pick = () =>
    onTeam(team, opts.slots)
      .filter((m) => m.hp > 0)
      .sort((x, y) => tnOf(y.f) - tnOf(x.f))[0];
  let cur = pick();
  if (!cur) return { won: false, survived: false, foeLeft: 1, actions: 0 };
  let calm = 0,
    actions = 0;
  for (let round = 1; ; round++) {
    const me: Fightable = cur;
    const sm = kit.speed(me),
      sf = kit.speed(foeUnit);
    const meFirst = sm > sf || (sm === sf && rand() < 0.5);
    let dealt = 0;
    for (const mine of [meFirst, !meFirst]) {
      if (foeUnit.hp <= 0 || me.hp <= 0) break;
      actions++;
      dealt += mine ? kit.act(me, foeUnit, false) : kit.act(foeUnit, me, true);
    }
    if (foeUnit.hp <= 0) return { won: true, survived: true, foeLeft: 0, actions };
    const foeLeft = foeUnit.hp / foe.hp;
    if (me.hp <= 0) {
      me.hp = 0;
      cur = pick();
      if (!cur) return { won: false, survived: false, foeLeft, actions };
      cur.st.confused = 0;
    }
    calm = dealt > 0 ? 0 : calm + 1;
    if (calm > r.stallRounds || round > r.maxRounds) {
      // Stall (`STALL_ROUNDS`): the side with more HP left (share, fainted members at 0 since v0.6.292) wins; otherwise the
      // trainer leaves. The run goes on either way.
      return { won: hpShare(onTeam(team, opts.slots)) > foeLeft, survived: true, foeLeft, actions };
    }
  }
}

/** Foes out at a time against a trainer: 2 in a double battle (`DOUBLE_CHANCE` of those with 2 foes or more), else 1. */
export const trainerSlots = (data: GameData, foes: number, rand: () => number): 1 | 2 =>
  foes >= 2 && rand() < (data.rules.battle.doubleChance ?? 0) ? 2 : 1;

/** Cut to the auto-switch value in a double battle for a member weak to a foe's move (`aa`). */
const DOUBLE_WEAK = { x4: 1.5, x2: 0.5 };
/** Edge the auto-switch gives to the members already out. */
const STAY = 0.1;

/**
 * A whole Candy Factory or Battle Tower floor as the game plays it: one battle against all of a trainer's foes, `slots`
 * out at a time on each side. Like `simFight`, plus what several foes change: after each KO the auto-switch sends the
 * best members against the foes out (`Ca`), my side picks its target (`yr`), a foe hits any member out, whoever comes
 * in waits for the next round, and a stall lost on HP ends the run.
 * True when the floor is cleared. `size`: as `slots` in `simFight`.
 */
export function simTrainer(
  data: GameData,
  kit: FightKit,
  team: Member[],
  foes: Fighter[],
  slots: number,
  rand: () => number,
  size?: number,
): boolean {
  const r = statusRules(data);
  enter(team);
  kit.newBattle();
  const enemies: Fightable[] = foes.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
  let allies: Fightable[] = [],
    out: Fightable[] = [];
  const value = (m: Fightable) => {
    const stay = allies.includes(m) ? STAY : 0;
    if (out.length === 1) {
      const v = kit.view(m.f, out[0].f);
      return Math.log2(v.die / v.kill) + stay;
    }
    let hurt = 0,
      best = 0,
      weak = 0;
    for (const e of out) {
      const v = kit.view(m.f, e.f);
      hurt += 1 / v.die;
      best = Math.max(best, 1 / v.kill);
      weak = Math.max(weak, v.weak);
    }
    return Math.log2(best / hurt) - (weak >= 4 ? DOUBLE_WEAK.x4 : weak >= 2 ? DOUBLE_WEAK.x2 : 0) + stay;
  };
  /** Fills the places after a KO. */
  const arrange = () => {
    out = enemies.filter((e) => e.hp > 0).slice(0, slots);
    if (!out.length) return;
    const next = onTeam(team, size)
      .filter((m) => m.hp > 0)
      .map((m) => ({ m, v: value(m) }))
      .sort((x, y) => y.v - x.v)
      .slice(0, slots)
      .map((x) => x.m);
    for (const m of allies) if (!next.includes(m)) m.st.confused = 0;
    allies = next;
  };
  arrange();
  let calm = 0;
  for (let round = 1; allies.length; round++) {
    const queue = [...allies.map((u) => ({ u, foe: false })), ...out.map((u) => ({ u, foe: true }))]
      .map((x) => ({ ...x, spe: kit.speed(x.u), tie: rand() }))
      .sort((x, y) => y.spe - x.spe || x.tie - y.tie);
    let dealt = 0;
    for (const { u, foe } of queue) {
      if (u.hp <= 0 || !(foe ? out : allies).includes(u)) continue;
      const d = foe ? allies[allies.length > 1 ? Math.floor(rand() * allies.length) : 0] : kit.target(u, out);
      dealt += kit.act(u, d, foe);
      if (u.hp > 0 && d.hp > 0) continue;
      u.hp = Math.max(0, u.hp);
      d.hp = Math.max(0, d.hp);
      arrange();
      if (!out.length) return true;
      if (!allies.length) return false;
    }
    calm = dealt > 0 ? 0 : calm + 1;
    if (calm > r.stallRounds || round > r.maxRounds) return hpShare(onTeam(team, size)) > hpShare(enemies);
  }
  return false;
}
