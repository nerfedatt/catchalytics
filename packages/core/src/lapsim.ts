// Lap time for your team: the adventure moves one step per action (ACTION_MS ÷ the speed's pace), and a battle takes
// as many actions as its fights need, so a strong team laps faster. We simulate your team against each chapter's foe
// sample (battle.ts `simFight`, our own random numbers) for the actions a KO takes, and add the steps that aren't
// attacks (battle starts, catches, heals, item finds, travel) from your measured pace: measured steps per KO in the
// chapter you looped, minus the sim's actions per KO there. Nothing here reads or predicts the game's own rolls.
import { cleanStatus, fighter, simFight, type Fighter, type Member } from './battle.ts';
import { allSpecies, speciesOf } from './forms.ts';
import { shinyBonusByRegion, statContextOf, type RawSave } from './save.ts';
import { foeFighter, mulberry32 } from './underground.ts';
import type { GameData } from './types.ts';

/** Your team as battle fighters (team order), from the save. */
export function teamFighters(game: GameData, save: RawSave): Fighter[] {
  const byId = new Map(allSpecies(game).map((x) => [x.id, x]));
  const bonus = shinyBonusByRegion(save, game);
  return (save.team ?? [])
    .map((uid) => save.mons.find((m) => m.uid === uid))
    .flatMap((m) => {
      const sp = m && speciesOf(byId, m.id);
      return m && sp ? [fighter(game, sp, statContextOf(m, bonus))] : [];
    });
}

/** Mean actions (both sides) a KO takes for this team in each chapter (null: no foe sample or no team). */
export function chapterActions(game: GameData, team: Fighter[], runs = 6, seed = 7): (number | null)[] {
  const byId = new Map(allSpecies(game).map((x) => [x.id, x]));
  const rand = mulberry32(seed);
  const foeMult = game.rules.battle.enemyDamage.trainer ?? 0.9;
  const cache = new Map<string, number>();
  const actionsVs = (id: number, level: number) => {
    const k = `${id}|${level}`;
    let v = cache.get(k);
    if (v != null) return v;
    const sp = speciesOf(byId, id);
    if (!sp) return 1;
    const foe = foeFighter(game, sp, { level, rank: 0, statMult: 1 });
    let sum = 0;
    for (let r = 0; r < runs; r++) {
      const members: Member[] = team.map((f) => ({ f, hp: f.hp, st: cleanStatus() }));
      sum += simFight(game, members, foe, foeMult, rand).actions;
    }
    cache.set(k, (v = sum / runs));
    return v;
  };
  return (game.hunt?.chapters ?? []).map((c) => {
    const foes = c.xp?.foes;
    if (!team.length || !foes?.length) return null;
    let w = 0,
      a = 0;
    for (const [id, lv, n] of foes) {
      a += n * actionsVs(id, lv);
      w += n;
    }
    return w ? a / w : null;
  });
}

/** Milliseconds per adventure step at a speed. */
export function stepMs(game: GameData, speed: number): number {
  const X = game.rules.xp;
  return (X?.actionMs ?? 2800) / (X?.speedPace?.[String(speed)] ?? Math.max(1, speed));
}

export interface LapPace {
  /** Per chapter: ms per KO for your team (null: unknown). */
  msPerKo: (number | null)[];
  /** Steps per KO that aren't attacks (from your measured pace). */
  overhead: number;
  step: number;
}

/**
 * Per-chapter ms per KO: (overhead + the sim's actions per KO there) × step. `measured`: your ms per KO in `chapter`
 * at `speed`. The overhead is never below 1 (a battle start at least).
 */
export function lapPace(
  game: GameData,
  actions: (number | null)[],
  measured: { msPerKo: number; speed: number; chapter: number },
): LapPace {
  const step = stepMs(game, measured.speed);
  const here = actions[measured.chapter] ?? 1.5;
  const overhead = Math.max(1, measured.msPerKo / step - here);
  return { msPerKo: actions.map((a) => (a == null ? null : (overhead + a) * step)), overhead, step };
}
