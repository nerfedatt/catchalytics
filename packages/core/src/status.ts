// Status effects, after the game's battle engine (STATUS module, `Mo`, `Gn`, `eo`, `qo`, CONFIG.STATUS_FX):
// - A move's status lands with its chance (damaging moves: secondary effect, capped at 30% or 75% for signature moves).
// - A Pokémon that knows a status move the target can get uses it 30% of the time instead of attacking (the last such
//   move it learned). Sleep, freeze and paralysis land less each time in one battle (×0.6 per landing, at least ×0.25).
// - Burn: Atk ×0.75, 1/8 max HP per own action for 5 actions (bosses: 1/60 for 4, CONFIG.BOSS_STATUS). Poison: SpA ×0.75, same damage. Fire / Poison, Steel immune.
// - Paralysis: 25% chance to lose the action, Speed ×0.25, 3 actions. Electric immune (v0.6.30). Sleep: Def ×0.75, skips 1–3 actions.
// - Freeze: SpD ×0.75, 80% chance to stay frozen each action, a Fire hit thaws it. Ice immune.
// - Confusion (on top of a status): 2–5 actions, 33% chance to hit itself (power 40) instead. Cleared on switch-out.
// - Statuses stay between fights (Underground runs too) until a heal; confusion ends with the battle.
import { effectiveness } from './typechart.ts';
import type { GameData, Move, Species, StatKey, StatusRules, TypeKey } from './types.ts';

export type StatusKey = 'burn' | 'poison' | 'paralysis' | 'sleep' | 'freeze';

/** Defaults matching v0.6.1, for data files extracted before status rules were added. */
const DEFAULT_RULES: StatusRules = {
  stat: { burn: ['atk', 0.75], poison: ['spa', 0.75], sleep: ['def', 0.75], freeze: ['spd', 0.75] },
  dotTurns: 5,
  dotDiv: 8,
  boss: { hurt: 60, dotTurns: 4 },
  paraTurns: 3,
  moveChance: 0.3,
  fullPara: 0.25,
  thaw: 0.2,
  confSelfHit: 0.33,
  resist: { step: 0.6, floor: 0.25, on: ['sleep', 'freeze', 'paralysis'] },
  immune: { burn: ['fire'], poison: ['poison', 'steel'], freeze: ['ice'], paralysis: ['electric'], sleep: [], confusion: [] },
  critChance: 1 / 24,
  critMult: 1.5,
  stallRounds: 8,
  maxRounds: 200,
};
export const statusRules = (d: GameData): StatusRules => d.rules.status ?? DEFAULT_RULES;

/** Stat multiplier a status puts on its holder (`wn`). */
export function statusStat(r: StatusRules, status: string | null | undefined, stat: StatKey): number {
  const e = status ? r.stat[status] : undefined;
  return e && e[0] === stat ? e[1] : 1;
}

/** Type immunity to a status (STATUS module `o`). */
export const immuneTo = (r: StatusRules, types: TypeKey[], status: string): boolean =>
  (r.immune[status] ?? []).some((t) => types.includes(t));

/** Statuses a `tri` effect can roll (Tri Attack). */
export const TRI: StatusKey[] = ['burn', 'paralysis', 'freeze'];

/** Status moves a Pokémon can use at its level, in learn order. */
export const statusMovesAt = (sp: Species, level: number): string[] =>
  (sp.learnStatus ?? []).filter(([lv]) => lv <= level).map(([, m]) => m);

/**
 * The status move the game would use (`qo`): the last one it learned whose status the target can get right now
 * (no status yet, or not confused for confusion moves), and whose type can touch the target. Null when none.
 */
export function statusMoveFor(
  d: GameData,
  moves: string[],
  target: TypeKey[],
  targetHasStatus: boolean,
  targetConfused: boolean,
): { key: string; move: Move; status: string; chance: number } | null {
  const r = statusRules(d);
  let out: { key: string; move: Move; status: string; chance: number } | null = null;
  for (const key of moves) {
    const m = d.moves[key];
    if (!m?.fx) continue;
    const [status, chance] = m.fx;
    const can = status === 'confusion' ? !targetConfused : !targetHasStatus && !immuneTo(r, target, status);
    if (can && effectiveness(d.typeChart, m.type, target) !== 0) out = { key, move: m, status, chance };
  }
  return out;
}

/** Chance multiplier for sleep, freeze and paralysis after `n` earlier landings on the same target in this battle. */
export const resistAfter = (r: StatusRules, status: string, n: number): number =>
  r.resist.on.includes(status) ? Math.max(r.resist.floor, r.resist.step ** n) : 1;

// ---- Expected-value duel with statuses (for scoring) ----

/** One side of a duel, for the expected-value model. */
export interface StatusSide {
  types: TypeKey[];
  hp: number;
  /** Expected damage per action with no status involved (accuracy included), and the move used. */
  dmg: number;
  move: string | null;
  /** Status moves known (learn order). */
  statusMoves: string[];
  /** Confusion self-hit damage (`Gn`: power 40, own Atk vs own Def). */
  selfHit: number;
  /** A boss (raid boss): burn and poison use the boss rules (1/60 of max HP, 4 actions). */
  boss?: boolean;
}

// Status chain states for one Pokémon: none, burn/poison by actions taken, paralysis by actions, sleep by actions left, freeze.
const NONE = 0,
  BURN = 1, // 1..5: bit 0..4
  POIS = 6, // 6..10
  PARA = 11, // 11..13: bit 0..2
  SLEEP = 14, // 14..17: 3, 2, 1, 0 actions left asleep
  FREEZE = 18,
  N = 19;
/** Status order for the per-round infliction arrays. */
const SK = ['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion'];
const SI: Record<string, number> = Object.fromEntries(SK.map((k, i) => [k, i]));
const kindOf = (i: number): string | null =>
  i === NONE ? null : i < POIS ? 'burn' : i < PARA ? 'poison' : i < SLEEP ? 'paralysis' : i < FREEZE ? 'sleep' : 'freeze';

/**
 * Expected hits-to-KO with statuses, as rounds of one action each: a Markov chain over each side's status (and
 * confusion), expected damage per round. Damage scales with the Atk/Def cuts as a ratio. Without any status source
 * it gives exactly hp / dmg. Returns 1000 when a side can't be KO'd.
 */
export function statusDuel(d: GameData, me: StatusSide, foe: StatusSide, maxRounds = 40): { kill: number; die: number; any: boolean } {
  const r = statusRules(d);
  const plain = (hp: number, dmg: number) => (dmg > 0 ? Math.max(1, hp / dmg) : 1000);
  const fxOf = (s: StatusSide) => (s.move ? d.moves[s.move]?.fx : undefined);
  const sides = [me, foe];
  const physOf = (s: StatusSide) => (s.move ? d.moves[s.move]?.cat === 'phys' : true);
  // Status move each side would use, by the target's state: clean; clean but confused; statused but not confused.
  const smCases = sides.map((A, a) =>
    (
      [
        [false, false],
        [false, true],
        [true, false],
      ] as const
    ).map(([has, conf]) => statusMoveFor(d, A.statusMoves, sides[1 - a].types, has, conf)),
  );
  const fxApplies = (A: StatusSide, T: StatusSide) => {
    const fx = fxOf(A);
    if (!fx || A.dmg <= 0) return false;
    return (fx[0] === 'tri' ? TRI : [fx[0]]).some((x) => x === 'confusion' || !immuneTo(r, T.types, x));
  };
  const any = fxApplies(me, foe) || fxApplies(foe, me) || smCases.some((c) => c.some(Boolean));
  if (!any) return { kill: plain(foe.hp, me.dmg), die: plain(me.hp, foe.dmg), any: false };

  // Status chain and confusion (0..5 actions left) per side, independent.
  const st = sides.map(() => {
    const v = new Float64Array(N);
    v[NONE] = 1;
    return v;
  });
  const cf = sides.map(() => {
    const v = new Float64Array(6);
    v[0] = 1;
    return v;
  });
  // Double buffers for the next states, and inflictions per round.
  const bufSt = [0, 1].map(() => [new Float64Array(N), new Float64Array(N)]);
  const bufCf = [0, 1].map(() => [new Float64Array(6), new Float64Array(6)]);
  const inflict = [new Float64Array(6), new Float64Array(6)];
  const phys = sides.map(physOf);
  const dealt = [0, 0]; // damage taken by side i so far
  const ko = [0, 0];
  const last = [0, 0];

  for (let round = 1; round <= maxRounds && (!ko[0] || !ko[1]); round++) {
    const taken = [0, 0];
    // Probability per unit of the mass that can get it, by status (SI order).
    inflict[0].fill(0);
    inflict[1].fill(0);
    const thaw = [0, 0];
    const nextSt = [bufSt[round & 1][0].fill(0), bufSt[round & 1][1].fill(0)];
    const nextCf = [bufCf[round & 1][0].fill(0), bufCf[round & 1][1].fill(0)];
    for (let a = 0; a < 2; a++) {
      const t = 1 - a,
        A = sides[a],
        T = sides[t],
        S = st[a],
        C = cf[a];
      // Confusion: acts unless it hits itself; the counter runs down each action.
      const confHit = (C[2] + C[3] + C[4] + C[5]) * r.confSelfHit;
      nextCf[a][0] += C[0] + C[1];
      for (let c = 2; c <= 5; c++) nextCf[a][c - 1] += C[c];
      taken[a] += confHit * A.selfHit;
      // Status: chance to act and own transitions.
      let act = 0,
        atkCut = 0; // probability mass acting while its attack stat is cut
      const cutStat = phys[a] ? 'burn' : 'poison';
      for (let i = 0; i < N; i++) {
        const p = S[i];
        if (!p) continue;
        const k = kindOf(i);
        if (k === 'burn' || k === 'poison') {
          act += p;
          if (k === cutStat) atkCut += p;
          const bit = i - (k === 'burn' ? BURN : POIS) + 1;
          const dot = A.boss && r.boss ? r.boss : { hurt: r.dotDiv, dotTurns: r.dotTurns };
          taken[a] += p * Math.max(1, Math.floor(A.hp / dot.hurt));
          if (bit >= dot.dotTurns) nextSt[a][NONE] += p;
          else nextSt[a][(k === 'burn' ? BURN : POIS) + bit] += p;
        } else if (k === 'paralysis') {
          act += p * (1 - r.fullPara);
          const bit = i - PARA + 1;
          if (bit >= r.paraTurns) nextSt[a][NONE] += p;
          else nextSt[a][PARA + bit] += p;
        } else if (k === 'sleep') {
          const left = 3 - (i - SLEEP);
          if (left > 0) nextSt[a][i + 1] += p;
          else {
            act += p;
            nextSt[a][NONE] += p;
          }
        } else if (k === 'freeze') {
          act += p * r.thaw;
          nextSt[a][NONE] += p * r.thaw;
          nextSt[a][FREEZE] += p * (1 - r.thaw);
        } else {
          act += p;
          nextSt[a][NONE] += p;
        }
      }
      const actC = act * (1 - (C[2] + C[3] + C[4] + C[5]) * r.confSelfHit);
      // Status move use depends on the target's state: clean, or already statused / confused.
      const tNone = st[t][NONE],
        tConf = 1 - cf[t][0];
      const cases = [tNone * (1 - tConf), tNone * tConf, (1 - tNone) * (1 - tConf)];
      let useMove = 0;
      for (let ci = 0; ci < 3; ci++) {
        const w = cases[ci];
        if (w <= 0) continue;
        const sm = smCases[a][ci];
        if (!sm) continue;
        const u = actC * w * r.moveChance;
        useMove += u;
        const land = (u * sm.chance) / 100;
        // Landing is conditional on the target's case; normalise per unit of the mass that can get it.
        const per = sm.status === 'confusion' ? 1 - tConf : tNone;
        if (per > 0) inflict[t][SI[sm.status]] += land / per;
      }
      // Attacks.
      const attack = Math.max(0, actC - useMove);
      const defCut = phys[a] ? 'sleep' : 'freeze';
      let defMul = 0;
      for (let i = 0; i < N; i++) defMul += st[t][i] * (kindOf(i) === defCut ? 1 / (r.stat[defCut]?.[1] ?? 1) : 1);
      const atkMul = act > 0 ? 1 - (atkCut / act) * (1 - (r.stat[cutStat]?.[1] ?? 1)) : 1;
      taken[t] += attack * A.dmg * atkMul * defMul;
      const m = A.move ? d.moves[A.move] : undefined;
      if (m) {
        const hit = (attack * m.acc) / 100;
        if (m.type === 'fire') thaw[t] += hit;
        if (m.fx) {
          const [s0, ch] = m.fx;
          const list = s0 === 'tri' ? TRI : [s0];
          for (const s of list) {
            if (s !== 'confusion' && immuneTo(r, T.types, s)) continue;
            // `hit` is spread over the target's states; the effect only lands on the part that can get it.
            inflict[t][SI[s]] += (hit * ch) / 100 / list.length;
          }
        }
      }
    }
    // Apply the opponent's inflictions and fire thaws to each side's next state.
    for (let i = 0; i < 2; i++) {
      const v = nextSt[i];
      const th = Math.min(1, thaw[i]);
      if (th > 0 && v[FREEZE] > 0) {
        v[NONE] += v[FREEZE] * th;
        v[FREEZE] *= 1 - th;
      }
      let total = 0;
      for (let k = 0; k < 5; k++) total += inflict[i][k];
      const scale = total > 1 ? 1 / total : 1;
      const base = v[NONE];
      for (let k = 0; k < 6; k++) {
        const p0 = inflict[i][k];
        if (!p0) continue;
        const s = SK[k];
        if (s === 'confusion') {
          const c = nextCf[i];
          const move = c[0] * Math.min(1, p0);
          c[0] -= move;
          for (let k = 2; k <= 5; k++) c[k] += move / 4;
          continue;
        }
        const p = base * p0 * scale;
        v[NONE] -= p;
        if (s === 'burn') v[BURN] += p;
        else if (s === 'poison') v[POIS] += p;
        else if (s === 'paralysis') v[PARA] += p;
        else if (s === 'freeze') v[FREEZE] += p;
        else if (s === 'sleep') {
          // Asleep for 1–3 actions (STATUS.inflict): 3, 2 or 1 actions left.
          v[SLEEP] += p / 3;
          v[SLEEP + 1] += p / 3;
          v[SLEEP + 2] += p / 3;
        }
      }
      st[i] = v;
      cf[i] = nextCf[i];
      if (ko[i]) continue;
      const before = dealt[i];
      dealt[i] += taken[i];
      last[i] = taken[i];
      if (dealt[i] >= sides[i].hp) ko[i] = round - 1 + (sides[i].hp - before) / taken[i];
    }
  }
  const finish = (k: number) => {
    if (ko[k]) return Math.max(1, ko[k]);
    if (last[k] <= 0) return 1000;
    return Math.min(1000, maxRounds + (sides[k].hp - dealt[k]) / last[k]);
  };
  // `dealt[0]` is damage to me: rounds until I faint. `dealt[1]` damage to the foe: rounds until it faints.
  return { kill: finish(1), die: finish(0), any: true };
}
