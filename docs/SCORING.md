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
- **Score** = 2^(weighted mean of `Tn` / 2), i.e. √(offense × bulk) with offense = 1 / hits to KO and bulk = hits to faint (weighted geometric means).
- There is **no stat bonus** for theme-type Pokémon: the game removed it in v0.4.82.

**Team check** (Underground page, with a save): pick 3 Pokémon.

- **Guard check**: each guard of the theme at floors 100 (rank I) and 150 (rank II), from full HP. Fights are 1v1 with the game's auto-switch, which sends the living member with the best `Tn`. HP carries over, and the foe deals ×0.9 damage (`ENEMY_DAMAGE.trainer`). Speed decides who hits first; ties go to the foe.
- **Start floor hint**: 150 if the team beats every rank II guard, 100 if it beats every rank I guard, otherwise 75 (whose first guard is at floor 80, rank 0).
- **Run estimate**: a Monte Carlo over whole runs, with random wild foes and guards, the floor's ranks, camps before every guard and on 17% of floors, and extra wild fights from floor 250. It uses our own random numbers, never the game's: it can't predict a real run.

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

- Statuses (burn, poison, paralysis, sleep, confusion) aren't simulated. The old PokeCatchScorer modelled them, and they matter in the Dark theme (Poison foes).
- Crits and damage rolls are averaged. Expected damage replaces accuracy rolls.
- Elite fights (with their v0.6 rank cap) and legend zones aren't modelled yet.
- Forms use their base species' data.
