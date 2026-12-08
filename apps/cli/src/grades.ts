// @ts-nocheck: legacy script built on the old PokeCatchScorer output. It will be replaced by @pokecatch/core scoring, not typed.
// Mode grades (bosses/underground/tower) from PokeCatchScorer's published scores.js (personal use, credited),
// turned into *personal* grades for a given owned Pokémon: its real level, shiny and rank.
// Upstream: https://github.com/Bobastic/PokeCatchScorer (no license: we read its output, we don't copy its code).
import fs from 'node:fs';
import vm from 'node:vm';

export function loadScorer(file) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), ctx);
  const S = ctx.window.SCORES;
  const byDex = new Map(S.pokemon.map((p, i) => [p.dex, i]));
  return { S, byDex };
}

// Grades are 200·xᵏ/(xᵏ+medᵏ), k = log2 3 (median = 100). Scaling the underlying index x by f:
const K = Math.log2(3);
export function scaleGrade(g, f) {
  if (g <= 0) return 0;
  if (g >= 200) return 200;
  const r = (g / (200 - g)) * f ** K;
  return (200 * r) / (1 + r);
}

/** Stat multiplier of an owned Pokémon relative to the scorer's assumption (level 100, rank 0, shiny if eligible). */
export function statMult(mon, sp) {
  const level = Math.min(100, mon.level || 100) / 100; // ponytail: ~linear in level, ignores the +5/+L+10 offsets
  const shiny = sp.shiny && !mon.shiny ? 1 / 1.1 : 1; // scorer assumes shiny when eligible
  const rank = 1.15 ** (mon.rank || 0); // Game: UNDERGROUND.RANK_STAT 1.15 per rank
  return level * shiny * rank; // ponytail: tastes not applied yet
}

/** Personal grade in one matchup m = {o, d, s?} for species index i. Offense ∝ m, defense ∝ m² (HP × Def). */
export function personalGrade(m, i, mult) {
  const parts = [scaleGrade(m.o[i], mult), scaleGrade(m.d[i], mult * mult)];
  if (m.s) parts.push(m.s[i]);
  return parts.reduce((a, b) => a + b, 0) / parts.length;
}

// ---- Simple matchup model for raid bosses (not in the scorer): expected best hit, both ways. ----
function effectiveness(S, moveType, defTypes) {
  const [sup, res, imm] = S.chart[moveType];
  return defTypes.reduce((e, t) => e * (imm.includes(t) ? 0 : sup.includes(t) ? 2 : res.includes(t) ? 0.5 : 1), 1);
}
function bestHit(S, att, attMult, def, defMult) {
  let best = 0,
    move = null;
  for (const j of att.mv) {
    const [type, power, cat, , , acc] = S.mdata[j];
    if (!power) continue;
    const phys = cat === 'physical';
    const A = att.stats[phys ? 1 : 3] * attMult,
      D = def.stats[phys ? 2 : 4] * defMult;
    const v = power * (acc ?? 1) * (att.types.includes(type) ? 1.5 : 1) * effectiveness(S, type, def.types) * (A / D);
    if (v > best) {
      best = v;
      move = S.moves[j];
    }
  }
  return { best, move };
}
/** Offense = best hit on the boss; survival = own HP / boss's best hit. Relative numbers only. */
export function raidMatchup(S, cand, mult, boss) {
  const off = bestHit(S, cand, mult, boss, 1);
  const inc = bestHit(S, boss, 1, cand, mult);
  return { offense: off.best, move: off.move, survival: inc.best ? (cand.stats[0] * mult) / inc.best : Infinity };
}
