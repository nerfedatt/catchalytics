// Shiny raids, after the game's `Raids` (`St`, `Q`, `Ue`) and the battle setup (`Qt`):
// - The boss is Lv100 and shiny. Its HP is ×BOSS.HP·(500/BST)^1.8 and its damage ×BOSS.POWER·(500/BST), with a
//   per-species adjustment, so weaker species are buffed up.
// - With a full field (your MINE=2 plus ALLIES=2 trainers' 2 each) its HP gets ×(1 + ENEMY_HP_PER_ALLY·5).
// - Pool per region: every non-legendary, non-mythical species of that region minus `NO_BOSS` (the server draws the lane).
import type { FoeSpec } from './underground.ts';
import type { GameData, RaidRules, RegionKey, Species } from './types.ts';

export const raidRules = (d: GameData): RaidRules => {
  if (!d.rules.raid) throw new Error('game.json has no raid rules: run `npm run extract`.');
  return d.rules.raid;
};

export const raidPool = (d: GameData, region: RegionKey): number[] => raidRules(d).pools[region] ?? [];

/** The boss as a foe: level, ×HP and ×damage. */
export function raidBoss(d: GameData, sp: Species): FoeSpec {
  const R = raidRules(d);
  const bst = Object.values(sp.stats).reduce((a, b) => a + b, 0);
  const ratio = R.BOSS.BST_REF / bst,
    adj = R.BOSS.ADJ[sp.id] ?? 1;
  const field = 1 + R.ENEMY_HP_PER_ALLY * (R.TEAM_SIZE - 1);
  return {
    id: sp.id,
    level: R.LEVEL,
    rank: 0,
    statMult: 1,
    guard: false,
    weight: 1,
    hpMult: field * R.BOSS.HP * ratio ** R.BOSS.HP_EXP * adj,
    dmgMult: R.BOSS.POWER * ratio ** R.BOSS.POWER_EXP * adj,
    boss: true,
  };
}
