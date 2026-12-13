# Scoring model

Built only from the game's own data and battle code. Expect it to change as we check it against real runs.

## Shared pieces (the game's own rules)

- **Stats**: the game's formula at the Pokémon's level, × (1 + shiny bonus) × 1.15^rank × taste. Battle HP is stat HP × min(2.5, 1 + 1.5·level/100) × 1.1.
- **Moves**: the game's runtime learnset at the Pokémon's level, which includes pre-evolution moves. Power is the game's battle power: signature moves, overrides, and the average for multi-hit moves. Accuracy follows the game's curve (`ACC_CURVE`): it depends on power, not on the move's listed accuracy.
- **Damage** (the game's `Tt`): ((2·L/5 + 2) × power × A/D / 50 + 2) × STAB 1.5 × effectiveness (clamped 0–4) × 1.06^(level gap) × the mean roll 0.925.

## Underground: duels against the real foes

The Underground matchups pit each Pokémon against the actual foes of the theme at a reference floor (100 by default; set it on the page):

- **Wild foes**: the theme's pool over the regions you've finished. These are fully evolved, non-legendary, non-baby species with a theme type. A wild foe's rank is the floor's expected rank.
- **Guards**: the theme's 10 highest-BST Sinnoh species from the same filter. They have all stats ×2 and the floor's higher rank. Every 10th floor ends with a camp (full heal and revive) and then a guard, so a run ends at the first guard the team can't beat. **Guards count for half the score.**
- **Per foe**: the game's own matchup value, the one its auto-switch uses (`Tn`). It's log2 of the hits the foe needs to KO the Pokémon over the hits the Pokémon needs to KO the foe, from full HP. Each side uses its best move against the other, chosen from real damage (`Vn`).
- **Statuses** change the hits on both sides (expected-value model, `core/status.ts`). A Pokémon that knows a status move the target can get uses it 30% of the time instead of attacking. Damaging moves land their status effect at its capped chance. Burn and poison deal 1/8 max HP per action for 5 actions and cut Atk or SpA. Paralysis, sleep, freeze and confusion cost actions. Sleep and freeze also cut Def or SpD. The model is a Markov chain over each side's status, with expected damage per round. `Tn` itself ignores statuses, like the game's.
- **Score** = √(offense × bulk), with offense = 1 / rounds to KO the foe and bulk = rounds to faint, both with statuses (weighted geometric means). Without statuses this is 2^(weighted mean of `Tn` / 2).
- There is **no stat bonus** for theme-type Pokémon: the game removed it in v0.4.82.

**Team check** (Underground page, with a save): pick 3 Pokémon.

- **Guard check**: 200 simulated fights against each guard of the theme at floors 100 (rank I) and 150 (rank II), from full HP and no status. It reports how often the team survives.
  - Fights run turn by turn like the game's: 1v1, and the auto-switch sends the living member with the best `Tn`. HP carries over, and the foe deals ×0.9 damage (`ENEMY_DAMAGE.trainer`).
  - Each round both sides act, faster first (paralysis ×0.25, random ties). Misses, crits (1/24, ×1.5), the 0.85–1 damage roll and every status rule are included.
  - After 8 rounds without damage the fight ends without a KO, and the run goes on.
- **Start floor hint**: 150 if the team survives every rank II guard at least half the time, 100 the same with rank I guards, otherwise 75 (whose first guard is at floor 80, rank 0).
- **Run estimate**: a Monte Carlo over whole runs, with random wild foes and guards, the floor's ranks, camps (full heal, statuses cleared) before every guard and on 17% of floors, and extra wild fights from floor 250. Statuses stay between fights until a camp. It uses our own random numbers, never the game's: it can't predict a real run.

## Shiny raids: KO speed, if it lasts

The boss is a duel foe like the Underground's: Lv100, with HP and damage scaled by its base-stat total and HP raised for a full field. Raid damage doesn't carry over between fights and only a fast win counts, so survival past the KO is worth nothing.

- **Score** = 1 / rounds to KO the boss alone, when the Pokémon lasts at least 2 rounds longer than that (`RAID_KO_MARGIN`, for rolls, crits, statuses and turn order).
- A Pokémon that would faint sooner is scaled by the share of the fight it lasts: × (rounds to faint − 2) / rounds to KO. A very fast hitter that falls just short can still beat a slow one that lasts.
- Both counts are solo, against the boss's full-field HP, so the check is cautious: allies shorten the real fight.
- Underground and Candy Factory keep √(offense × bulk): HP carries over between their fights, so extra survival still counts there.

## Overall and Pokéblock bosses: by type

For a Pokémon against a list of foe type-sets:

- **Offense** against one foe: the move the game would pick (`bestMoveAgainst`) and its value, power × accuracy × STAB × effectiveness × Atk or SpA.
- **Bulk** against one foe: HP × Def or SpD ÷ the foe's strongest attack against it. Generic foes attack with power-90 STAB moves of each of their types, physical and special; the Pokéblock boss uses its real move list. Immunities count as ×0.25, since a foe always has another move.
- **Score** = √(offense × bulk), using geometric means over the foe list.

## Grades

Raw scores become grades where the median fully evolved, non-legendary species at Lv100 R0 scores **100**, per matchup. Letters: S ≥ 160, A ≥ 130, B ≥ 105, C ≥ 85, D below.

Rankings show two numbers:

- **Species grade**: Lv100, rank 0. In shiny mode the shiny bonus is +10% without a save, or your real bonus with one.
- **Yours**: your best copy (highest rank, then level) with its level, rank, shiny bonus and taste.

## Known gaps

- Rankings use expected values: crits and rolls averaged, statuses as probabilities. Only the team check simulates random fights.
- The status model treats a side's status and confusion as independent, ignores the lower odds of a repeat sleep, freeze or paralysis in one battle, and keeps each side's move fixed (the game re-picks it when a stat is cut).
- Elite fights (with their v0.6 rank cap) and legend zones aren't modelled yet.
- Forms use their base species' data.
