# Scoring model (v0)

Built only from the game's own data. It's a first version: expect it to change as we check it against real runs.

## One matchup

For a Pokémon against a list of foe type-sets (for example the three types of an Underground theme):

- **Stats**: the game's formula at the Pokémon's level, × (1 + shiny bonus) × 1.15^rank × taste. Pokémon of an Underground theme's types get +30% stats there.
- **Offense** against one foe: the best damaging move it can use by Lv100 (the game's move blacklist and power overrides applied): power × accuracy × STAB (1.5) × type effectiveness × Atk or SpA.
- **Bulk** against one foe: HP × Def or SpD ÷ the foe's strongest attack against it. Generic foes attack with power-90 STAB moves of each of their types, physical and special. The Pokéblock boss uses its real move list. Immunities count as ×0.25, since a foe always has another move.
- **Score** = √(offense × bulk), using geometric means over the foe list.

## Grades

Raw scores become grades where the median fully evolved, non-legendary species at Lv100 R0 scores **100**. Letters: S ≥ 160, A ≥ 130, B ≥ 105, C ≥ 85, D below.

Rankings show two numbers:

- **Species grade**: Lv100, rank 0. In shiny mode the shiny bonus is +10% without a save, or your real bonus with one.
- **Yours**: your best copy (highest rank, then level) with its level, rank, shiny bonus and taste.

## Known gaps

- Charge and recharge moves aren't penalised yet.
- Status effects, speed order and the game's per-target move choice aren't simulated.
- Elite fights (with their v0.6 rank cap) and legend zones aren't modelled yet.
- Forms use their base species' data.
- A few runtime learnset patches the game applies aren't in the extracted POKEDEX.
