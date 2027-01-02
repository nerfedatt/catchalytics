# Changelog

Each release names the game version and bundle build its data and rules were checked against. Run `npm run extract` after a game update: it prints the version and build it found.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions: [SemVer](https://semver.org/).

## [Unreleased]

## [0.6.55] - 2027-01-02

**Game:** v0.6.421, build `app.f69a4c4cb9`

### Changed

- **Slot Budget:** "Money you have" is filled in from your save. You can still type another amount; "Use my save" goes back. Your money is the only thing the page reads from the save.

## [0.6.54] - 2027-01-02

**Game:** v0.6.421, build `app.f69a4c4cb9`

### Added

- **Slot Budget page:** enter your money, what you want to keep and a coin goal. For each bet of the Game Corner's slot machine it shows the average coins, how far luck can move them, the jackpot chance and the chance to reach your goal, then suggests a bet and when to stop. Every bet costs the same on average (₽1,082 a coin); bigger ones only swing more. Example: ₽34M buys about 31,400 coins, and 8 runs in 10 end between 25,850 and 37,390 at ₽25,000 a spin, or 17,200 and 50,500 at ₽250,000. It works from the public payout table, without your save, and never predicts a spin.
- **Extractor:** reads the slot machine's payout table.

## [0.6.53] - 2027-01-02

**Game:** v0.6.42, build `app.5af94fde34`

### Added

- **Legendary, Base fights:** a suggested team can hold a shiny and a normal of the same species, as the game allows.

### Changed

- **Legendary, suggested team:** a new search, built on the same ideas as the game's own Optimize since v0.6.42. It wins as often as the game's (58% each over 184 weak random boxes; our old search was 3 points behind) and takes about 0.5 s instead of 2.
- **Legendary, simulated fights:** 3 to 4 times faster, with the same results.
- **Legendary page:** the tile "The game's Optimize pick" is now "Best on paper (no fights)". The game no longer picks its team that way.
- **Candy Factory, suggested team:** shows 2 to 4 times sooner, with the same team. Floor fights are simulated faster, and the level-up tips and the order of the Pokémon pickers now come in just after the team.
- **Pokéblock Boss, suggested team:** also shows before its level-up tips.

## [0.6.52] - 2027-01-02

**Game:** v0.6.42, build `app.5af94fde34`

### Added

- **Power-Ups, "Not owned yet":** Full upgrade can also list the shinies you don't have, graded as shinies, with where to get each one. A shiny to get takes the place of the normal copy waiting for it. Example: with only normal Banette, Mega Banette is listed at 428 (its shiny) instead of 360. Of the Arceus types you miss, only the best is listed.

### Fixed

- **Forms and Megas, move lists:** 78 of them had missing or wrong moves, so their grades and suggested teams were off. Example: White Kyurem didn't have Glaciate, nor Mega Charizard X Fire Blast.
- **Extractor:** reads the v0.6.42 game bundle again. Its shortened names can now contain `$`.

## [0.6.51] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Fixed

- **Candy Factory, run estimate:** it was too hopeful near the end of a run. The game fights 30% of the floors two against two and ends the run on a stall lost on HP; our runs were all one against one. Teams are now compared on the same kind of floors. Example: a team put at floor 102 (53% to clear floors 96–99) is now at 98 (35%).
- **Battle Tower, climb estimate:** also fights 30% of the floors two against two.

### Changed

- **Candy Factory:** the Team page says that every run of a day meets the same foes.

## [0.6.50] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Added

- **Underground, borrowed Pokémon:** suggestions and your own picks can use the Pokémon friends lend: one per team, three a day from each friend. The extension reads them from the game's list (the friends' tab of a team picker); without it, only those already in one of your event teams are known. "Include borrowed" turns them off.
- **Underground, past runs:** each bay lists its theme's past expeditions from the game's log, with "Use again".
- **Underground, the game's team:** each bay shows the team the game itself would suggest, and "Run estimate" compares it with yours.

### Changed

- **Underground, picking by hand:** you can pick a Pokémon from another bay. The two swap places when the team rules allow it.
- **Underground, a bay's own Optimize:** looks for the best team for that bay alone, even with Pokémon from the other bays, which then get the next best. It never ends below the team already there.

### Fixed

- **Candy Factory and Pokéblock:** an earlier day's type or boss is no longer shown as today's. The pages follow the game's new day at midnight (Paris) while open, and say so when today's isn't known yet.
- **Extension:** no longer mistakes the "come back tomorrow" line for the Pokéblock boss's name, or a Candy Factory run carried past midnight for today's type.

## [0.6.49] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Fixed

- **Candy Factory and Pokéblock teams:** the suggestion can no longer score below your current team when your options allow all its members. The search now also starts from your team, and keeps it when nothing beats it.
- **Candy Factory team:** finds pairs a single swap couldn't reach, such as Black Kyurem + Reshiram in place of White Kyurem + Dialga.
- **Candy Factory and Pokéblock estimates:** the suggestion, your current team and your edits are now scored over the same number of simulated runs, and more of them for most.
- **Your current team** says when it uses Pokémon that the options leave out of suggestions.

## [0.6.48] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Changed

- **Full upgrade, Megas:** back to keeping your most advanced copy as the base form when that base form is good on its own; the next copy becomes the Mega. Each row still names the copy you keep.

## [0.6.47] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Changed

- **Full upgrade, Megas:** when a base form is worth keeping, your most advanced copy now becomes the Mega and the next one is the base form you keep, unless a copy is already rank V. Each row names the other copy.
- **Full upgrade, shinies:** a normal Pokémon now waits for its shiny, with the grade the shiny would reach and where to get it (an egg, a shiny trade, Elite ✦, the Mega raid or Arceus Elite). "Ready to start" hides these.

## [0.6.46] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Added

- **Legendary Bosses, Arceus:** attack teams for the second shield (×1.5 for a type that is super effective on its bar), and a planner for Arceus Elite and the catch fight against the raid's three types in any order. You pick the types, or the extension reads them. The HP and damage are an estimate, since the game can change them each week.
- **Arceus forms:** ranks, shinies, plates and Supreme gems per form, and the stat bonus your rank V forms give, now counted in every grade and simulation.
- **Mega raid:** the week's choice of bosses, and the one you picked. Catch odds for Mega raids and legendaries show the +0.1% per Ball from the 250th.
- **Battle Tower:** shiny foes from floor 201, in the climb table and the simulated runs.
- **Extension:** reads Arceus' second shield from the raid page.
- **Full upgrade.** Ranks your Pokémon by what they end up as: evolved, Mega Evolved, Lv100, rank V and with the best taste, with everything still needed. A base form good on its own keeps your best copy, and the next one becomes the Mega. Find it on Power-Ups (new section), Battle Tower (Show menu) and the Dashboard's Strength by type (Raise next menu).
- **Ranking pages:** an "Include fully upgraded" checkbox. Untick it to hide Pokémon you have at rank V, Lv100 with their best taste, fully fed.

### Changed

- **Battle Tower:** a Show menu instead of a row of buttons for the power-ups, and "Show more" past the first 40.

### Fixed

- **Power-Ups on phones:** the cost of each upgrade gets its own line instead of running off the screen.

## [0.6.45] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Changed

- **Day Care:** the hint for Ditto's own spot asks for a normal Ditto, since a shiny one only gives its bonus from a support place. The egg plans say that egg supports only count when an egg is laid.

## [0.6.44] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Added

- **Day Care, What to hatch.** The shinies worth getting next, and which of yours to board for them: strong Pokémon you have no shiny of, a second copy when the Mega is strong but your base form is worth keeping, and lower stages missing from your shiny dex. Copies you already have for a Mega are listed apart, and strong families you have no shiny of are left to trades. Graded by the Ranking page's Overall or Meta.

### Changed

- **Day Care:** one Supports tab with a Prioritize menu instead of a tab per goal. The list of every support is at the bottom.

### Fixed

- **Pokédex, shiny hunt:** a Day Care egg is only suggested when you own a shiny of the family that can lay it (1 egg in 16), and the page says which one. It no longer suggests hatching from a normal parent or from a family you don't own.

## [0.6.43] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Added

- **Day Care page.** The best supports you own for family EXP, eggs (or shiny eggs), money, geodes or candies, next to the ones in place, with what each pair brings a day on average. It knows which supports can be used twice, what Mew, Victini and Diancie do to the other one, and the laying berries you give. It also shows your Day Care level, how long a support must still stay, and every support with your best one and its strength at rank V.

### Fixed

- **AFK Farming, family candy:** the bonus of your EXP supports is now counted.

## [0.6.42] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Fixed

- **Underground gem values** were about 45% too low since game v0.6.40. Guard floors now have their own loot odds, and we were using the normal floors' odds, which are mostly money. Run estimates, the recommended start floor and Optimize use the right ones again: a run from 150 to about floor 359 is worth around 10,900 instead of 6,000 (9,100 before v0.6.40).

## [0.6.41] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Changed

- **Move power that changes during a fight (v0.6.40).** Fights and rankings now follow the game's new rules:
  - Eruption and Water Spout weaken as the user loses HP, Crush Grip as the target does. Flail and Reversal get stronger as the user loses HP.
  - Brine doubles on a target at half HP or less, Hex on a target with a status, Venoshock on a poisoned one, and Facade when its user is burned, poisoned or paralysed.
  - Wake-Up Slap and Smelling Salts double on a sleeping or paralysed target, and wake or cure it.
- This covers legend, Elite and Mega raid bosses, the Underground, EXP Candy raids, raids and the Battle Tower. Regigigas, Typhlosion, Torkoal and Jellicent drop a little in the rankings; Manaphy, Milotic, Gorebyss and Gastrodon rise.
- Searching a team against a boss that has one of these moves, such as Groudon, takes about twice as long.

## [0.6.40] - 2027-01-01

**Game:** v0.6.41, build `app.b24eef4629`

### Added

- **World Boss:** how the second shield and the Arceus Elite work.
- **Shiny dex:** shiny Arceus, from tier V of the Arceus Elite.

### Changed

- **Game data:** updated to v0.6.41, with easier Elite tiers III–V and ✦.
- **Extractor:** reads the patch notes from the game's `/notes/` page, since the bundle no longer has them.

### Fixed

- **Day Care candy:** a shiny boarder gives ×5, not ×10. Supports no longer count as boarders.
- **Legendary Bosses:** the Elite ✦ boss gets +15% stats, and the rage gauge fills faster as your team faints.
- **Power-Ups:** Arceus ranks up with Supreme Gems.
- **Weekly checklist:** the World Boss is no longer done for good once you own every Arceus form.

## [0.6.39] - 2026-12-31

**Game:** v0.6.40, build `app.279cf4dacc`

### Added

- **Rankings:** Underground floors 300, 350 and 400 for the Meta and Underground grades. Foes reach rank V at 350, then gain 1% strength per floor.

## [0.6.38] - 2026-12-31

**Game:** v0.6.40, build `app.279cf4dacc`

### Changed

- **Game data:** updated to v0.6.40, with its new base stats (Azumarill, Diggersby, Medicham, Slaking), moves (Geomancy, Crush Grip, Heat Crash), Elite and legend zone numbers, and Underground loot.

### Fixed

- **Extractor:** reads the v0.6.40 bundle again, and applies the game's own base stat and move patches.

## [0.6.37] - 2026-12-31

**Game:** v0.6.35, build `app.443c0fff1a`

### Added

- **Power-Ups:** Taste boost has the same Overall / Meta switch as the Pokémon card. It's one choice, kept in your browser, so the list and the card give the same advice.

### Changed

- **Taste advice:** which stat to hate only counts when it changes the grade by half a point or more; otherwise it stays yours, or goes to Speed.

### Fixed

- **Power-Ups:** missing spaces in Taste boost ("LikesSweet").

## [0.6.36] - 2026-12-31

**Game:** v0.6.35, build `app.443c0fff1a`

### Fixed

- **Suggested teams:** two copies of the same Pokémon, both shiny or both normal, can no longer share a team in any event (Pokéblock boss, Candy Factory, raids, Underground); the slot pickers grey out the second copy. A shiny and a normal one still can, as in the game.

## [0.6.35] - 2026-12-30

**Game:** v0.6.35, build `app.443c0fff1a`

### Added

- **Pokémon card:** an Overall / Meta switch on Taste. It picks the same row in Grades; any other row there still works.

### Changed

- **Pokémon card:** the recommended taste is labelled "Pick" instead of "Best", since the runner-up can grade up to 1 point higher: on a tie the main attack stat is preferred.

### Fixed

- **Pokémon card:** with Meta picked, the taste advice is graded on the Meta. It used Overall.

## [0.6.34] - 2026-12-29

**Game:** v0.6.35, build `app.443c0fff1a`

### Fixed

- **Extension:** no more "Extension context invalidated" errors from tabs left open while it's reloaded or updated. Those tabs still need a refresh.

## [0.6.33] - 2026-12-29

**Game:** v0.6.35, build `app.443c0fff1a`

### Changed

- **Battle Tower power-ups:** a rank-up now goes as high as your gems allow, up to rank V, with the total gems and candies. Tick the box to see rank V for all.
- `npm run build` builds the extension too.

### Fixed

- **Battle Tower power-ups:** more rank-ups are tried, and copies that stay behind a stronger one of the same species are left out. Good rank-ups were missing.

## [0.6.32] - 2026-12-29

**Game:** v0.6.35, build `app.443c0fff1a`

### Added

- **Dashboard:** "Strength by type", a polygon of how strong your best six Pokémon of each type are, now and with everything at Lv. 100, rank V. Pick a type to see its six and which Pokémon to raise next.

## [0.6.31] - 2026-12-29

**Game:** v0.6.35, build `app.443c0fff1a`

### Fixed

- **Weekly list:** the Legendary Mega Raid now follows your save: it shows this week's boss and your step once you start, and is ticked when you catch the shiny. It always showed as not done before.

## [0.6.30] - 2026-12-28

**Game:** v0.6.35, build `app.443c0fff1a`

### Changed

- **Pokéblock Boss:** the team search runs 2.5 to 3 times faster, with the same results.
- **Team searches** (Pokéblock Boss, Legendary Bosses) run on the helper threads, so a long one no longer holds up the other pages' sims.

### Fixed

- **"Simulating…" that never ends:** if the sim thread fails, the page shows an error and the next sim starts a new thread. The threads now come with the page itself, so a tab left open across an update can still start them.
- **Pokéblock Boss:** switching boss or taste quickly no longer shows a late result for the previous one.

## [0.6.29] - 2026-12-27

**Game:** v0.6.35, build `app.443c0fff1a`

### Added

- **Underground:** the game's six new bay themes: Overgrown (Grass/Bug/Fairy), Industrial (Electric/Steel/Poison), Frozen (Ice/Water/Flying), Boneyard (Ghost/Ground/Rock), Hideout (Fighting/Dark/Normal) and Meteorite (Dragon/Fire/Psychic). Rankings, team picks, Optimize and run simulations cover them.
- **Psychic Terrain,** the game's new weather.

### Changed

- **Mega Legendary raids:** the simulator uses each arena's own damage multipliers, new in the game (Ice does half damage to Mega Rayquaza, for example).

### Fixed

- **Underground start floors** follow your all-time best floor. The game now keeps it apart from its friends' record, which restarted.
- **Extractor:** reads the new bundle, where tables are written and read under two different names.

## [0.6.28] - 2026-12-25

**Game:** v0.6.32, build `app.84d26a2ecc`

### Added

- **Battle Tower page:** the floor your box can reach this week (from 60 simulated runs), how many runs clear each ten floors, and what the foes look like there. Below, one list of rank-ups, level-ups, tastes, evolutions and Day Care returns, sorted by floors gained. All fights are simulated 1v1; the game makes some 2v2.
- **Extension:** reads the week's climb types from the game's Battle Tower screen. Open it once a week; without it, the estimate treats every type pair as equally likely.

## [0.6.27] - 2026-12-25

**Game:** v0.6.313, build `app.d2ae51c7ab`

### Changed

- **Underground team: Optimize** now simulates whole runs instead of only adding up grades. It starts from the grades' teams, tries swaps within and between bays, and keeps the plan with the most total gem value. **Optimize all** plans every free bay at once; a bay's own Optimize leaves the other bays' teams alone.

### Fixed

- **Underground team:** a Pokémon picked in one bay can no longer be picked in another. It's greyed out in the other bays' lists, and skipped when loading a preset.

## [0.6.26] - 2026-12-25

**Game:** v0.6.313, build `app.d2ae51c7ab`

### Fixed

- **Raid team:** the suggested pair (and the raid planner's best pair) now keeps the team rules: one Mega, one per single-form family, no Kyurem fusion with its dragon. It could suggest two Megas.

## [0.6.25] - 2026-12-24

**Game:** v0.6.313, build `app.d2ae51c7ab`

### Fixed

- **Underground run estimates:** a run lost to a guard ended one floor too deep in our simulation, and counted that floor's loot.

## [0.6.24] - 2026-12-24

**Game:** v0.6.313, build `app.d2ae51c7ab` (bug fixes and trade tweaks; no data table changed)

### Added

- **Pokédex → Dex hunt, ✨ Shiny: “What to get first”.** It plans the shiny bonus, which counts species _registered_ shiny, not the ones you keep. One shiny of a line's lowest missing stage, evolved to the top, opens the whole line. The page shows each region's shiny dex, its bonus and how many more entries reach the next step. Then come your own shinies to evolve first, today's shiny trades left by rarity (read from the save), the picks to wish for, and a ranked list per trade rarity. That list sorts by entries opened, then the fewest evolutions, with each step's level or item, regions whose next step a pick reaches, and the other ways (egg, wild). Spare shinies to give sit under each rarity: not in a team, nothing left to open, duplicates first. The previous list is under Show → Every source.
- Game data: the trade rules the planner uses (quest Pokémon, shinies that can't be traded, wish slots).

### Fixed

- **Shiny bonus** (Dashboard, stat math): counted as the game does, without quest Pokémon (Spiritomb, Rotom, Larvesta, the Axew line…) and with a shiny form counting for its species.

## [0.6.23] - 2026-12-24

**Game:** v0.6.312, build `app.9c5cbb99cb`

### Added

- **💾 Save team** on the Legendary boss, Pokéblock and Candy Factory teams, next to ⚡ Optimize: the team shown is kept in this browser for that boss (and tier) or type, and shown next time instead of a new search (only its own estimate is run). ⚡ Optimize drops it.

### Fixed

- **Pokéblock boss grades** come from the real timed fight (the damage a Pokémon deals alone against the boss's stats and strike-backs; the day's taste on the Pokéblock page, the five tastes' mean on the Rankings), instead of the boss's types alone.
- **Chapter Mega raid grades** count the raid's weather.
- **Team pickers** sit at the bottom of each card.

## [0.6.22] - 2026-12-24

**Game:** v0.6.312, build `app.9c5cbb99cb`

### Added

- **Pokéblock and Candy Factory teams can be edited** too: pick another Pokémon under any suggested card to see the new estimate; **⚡ Optimize** goes back to the suggestion.

### Fixed

- **Legend and Mega raid grades match the fight**: they now use the boss's real stats, Elite rank, counter and rage moves, and the arena's weather and night (the game's own team value, plus weather), instead of its types alone. Mega Gyarados used to outscore Mega Slowbro against Primal Groudon though it deals about half the damage there (it hits Groudon's 160 Defense, Slowbro its 90 Sp. Def). Chapter Mega raids use a duel with the Mega's stats. Grades on the Legend page follow the tier, weather and night picked.
- **Team pickers on phones**: the picker under each card fits the card, and its menu stays on screen.

## [0.6.21] - 2026-12-24

**Game:** v0.6.312, build `app.9c5cbb99cb`

### Added

- **Include rank-ups** in the team options, next to Include busy and Include level-ups: suggestions weigh every Pokémon below rank V at rank V and Lv100, marked ⇡R5 on the team.
- **Legendary boss teams can be edited**: pick another Pokémon under any suggested card to see the new win rate, as on the Underground page. Team rules (one per species, one Mega, the legendary cap in Elite) grey out options; **⚡ Optimize** goes back to the suggestion.

## [0.6.20] - 2026-12-24

**Game:** v0.6.312, build `app.9c5cbb99cb`

### Fixed

- **Underground run estimates past floor 250**: the extra wild fights now grow floor by floor as in the game (at floor 300, a 67% chance of one more fight), instead of none until floor 325. Estimates for teams that go deep drop by about 5–10 floors, and each extra fight rolls its own foe rank.
- **Electric types can't be paralyzed** (game v0.6.30). The status table is now read from the game instead of being written in by hand.
- **Stalled battles** count fainted Pokémon at 0 HP when comparing the two sides' HP (game v0.6.292).

## [0.6.19] - 2026-12-24

**Game:** v0.6.292, build `app.34dfb8a4eb`

### Changed

- **Underground**: the Ranking tab comes first, as on the other pages.

### Fixed

- **Tabs stay where you put them**: a change that brings a page back to its default settings (Underground's Team tab, or today's type or boss in the Candy Factory and Pokéblock rankings) no longer bounces back to the previous tab or type. A filter change right after a tab switch on a slow phone no longer lands on the Team tab either. Pages reopen on the tab you left.
- **Underground opens fast**: guard checks, run estimates and theme grade scales run on the helper threads, and the scales are kept between visits, so the page no longer freezes for seconds.
- **Finished expeditions** keep their floor, bag, estimated end and gem values until you take the team back in the game.

## [0.6.18] - 2026-12-22

**Game:** v0.6.292, build `app.34dfb8a4eb`

### Added

- **Detail card Meta grade**: General has a Meta row (species, yours, move) that matches the Rankings' Meta tab. Click it for the grade per content (Legend bosses, Mega raids, Underground, Pokéblock bosses).

### Changed

- **Tastes by flavour name**: the Power-Ups Taste boost rows and the detail card's taste section name tastes by flavour (Spicy, Sour, Dry, Bitter, Sweet) in the game's colours, with the stat on hover. "Likes" is green and "Hates" red, instead of ♥ and ✗.
- **Taste boost** shows the target taste only when it differs from the current pick.
- **Detail card taste**: no more "Lv …/25" on liked stats. The Best line is just "no taste → best taste" grades; your current grade moved to its hover.
- **Power-Ups**: click a Pokémon's name to open its detail card. The shiny ✦ no longer touches the name.

## [0.6.17] - 2026-12-22

**Game:** v0.6.292, build `app.34dfb8a4eb`

### Added

- **Pokédex → Dex hunt: ✨ Shiny toggle.** Lists the species your shiny dex still lacks (shiny sprites, `?shiny=1` in the URL) and where a shiny can come from: a shiny pre-evolution to evolve, a Day Care egg of the family's base form (1/512, or 1/16 from a shiny parent, Belue doubling either), wild spots with the region's shiny rate per fight, including the stages a spawn shows up evolved as, and Elite ✦ for legends (locked until Elite V). Statics and one-off gifts aren't listed, and Arceus never is.

## [0.6.16] - 2026-12-22

**Game:** v0.6.292, build `app.34dfb8a4eb`

### Added

- **Power-Ups: Taste boost** section, between Level up and Evolve. Your strongest copies whose taste isn't their best one yet (by the detail card's Best taste): not rolled, the wrong hated or liked stat, or the liked stat below level 25. Each row says what to do (roll, reroll or feed), the blocks it takes and what you have in the bag. A change that gains under 2 grade points (a near tie) is left out, so a fully fed taste isn't thrown away for nothing.

## [0.6.15] - 2026-12-22

**Game:** v0.6.292, build `app.34dfb8a4eb`

### Changed

- **Busy-Pokémon icon** on team cards and Underground bays: 32 px instead of 16 px, easier to see.

## [0.6.14] - 2026-12-22

**Game:** v0.6.292, build `app.34dfb8a4eb`

### Fixed

- **Busy-Pokémon icon** (Day Care, Underground) on team cards: smaller, in the top-right corner next to the card's tag. It was showing at sprite size.

## [0.6.13] - 2026-12-22

**Game:** v0.6.292, build `app.34dfb8a4eb`

### Added

- **Pokéblock: a warning when your fight would be weakened.** The game computes the fight's stats wherever you are in the adventure. In an Elite zone or League, ranks above the tier count ×0.1, so at tier I a rank V Pokémon fights as rank 1.4. In a zone with a level cap, levels count up to that cap. When your save is in such a place, the page says so, and shows how far your team would get from there next to how far it gets from outside. **Leave the zone before you fight.**

### Changed

- **Faster simulations, on several threads.** Heavy simulations now spread over your processor's cores: all but two, at most 16 (4 on devices with 4 GB of memory or less). Threads start only when there's work and stop after a minute idle.
  - Candy Factory suggestion: about 12 s → 3 s on a 20-core machine. Its "why" chips: about 8 s → 1.4 s.
  - The Pokéblock level-up check and the Ranking page's Meta grades are split across threads too.
  - Results are the same as before: every simulated run keeps its own random draws, whichever thread runs it.
- **Candy Factory search:** each round now tries every swap together and keeps the best one, instead of trying them one by one. On your save it lands on the same teams.

### Fixed

- **0.6.12 didn't deploy** (a removed file was still in use). This release replaces it.

## [0.6.12] - 2026-12-22

**Game:** v0.6.29, build `app.3e8639af06`

### Added

- **Runner-up taste** on the Pokémon card, under **Best**: the best pair that likes a different stat, with its grade. **Near tie** marks a gap of 2 points or less: pick by use (the attack stat for raids and fast KOs, the weaker defence to last longer).

## [0.6.11] - 2026-12-21

**Game:** v0.6.29, build `app.3e8639af06`

### Added

- **Candy Factory: why each Pokémon is picked**, as on the Legendary Bosses page. Chips on each card explain the pick; hover one for details.
  - **+N floors** is what the team loses if the best replacement took the slot. **Swappable** means a rival does about as well.
  - Type chips: Hardest hitter, Bulkiest, Super effective, Resisted, and Weak to N foes, with the foes and the moves they use.
  - **Immune** or **Resists** to the day's type tells how many foes still hit it hard with their other moves. Each foe picks its best move against the Pokémon it faces.
  - A level below 100 gets a chip too.
  - Your current team gets the same chips. A replacement's name with **+N** means it would do better in that slot, and **Out** marks who the suggestion leaves out.
  - The chips appear a few seconds after the team.

## [0.6.10] - 2026-12-21

**Game:** v0.6.29, build `app.3e8639af06`

### Added

- **Include busy** and **Include level-ups** on every team suggestion (Underground, Legendary Bosses, Pokéblock, Candy Factory, shiny raids). They're shared across pages and kept in this browser.
  - **Include busy** also picks Pokémon in the Day Care or on an Underground expedition. Team cards mark them with the game's own icon and a dashed border.
  - **Include level-ups** weighs Pokémon below Lv100 at Lv100, with the same rank, shiny and taste. Use it to see which ranked Pokémon are worth levelling. They're marked ⇡100.
- **Rankings: your copy at Lv100.** When your copy is below Lv100, a ⇡ grade next to "You" shows what it reaches at Lv100. A new sort, "Your copy at Lv100", ranks by it.

### Fixed

- **Underground: the right bays when expeditions run short.** With fewer expeditions left than free bays, the suggestion filled the first bays. It now fills the bays whose themes suit your Pokémon best and marks the others as left out.
- **Rankings: "You" is your best copy as it is now.** It used to take your highest-rank copy, even when a higher-level copy of the same species graded better.

## [0.6.9] - 2026-12-20

**Game:** v0.6.29, build `app.3e8639af06`

### Fixed

- **Dashboard:** the Pokédex panel's bars, counts and shiny figures line up across regions, and a long name in "Your strongest" stays centred when it wraps.

## [0.6.8] - 2026-12-20

**Game:** v0.6.29, build `app.3e8639af06`

### Fixed

- **Deoxys: each form's shiny counts.** The game keeps one Elite ✦ per Deoxys form, which the tool didn't read, so a caught shiny still showed as open. The Legendary Bosses page now shows how many of the 4 you have and marks each caught form, and the Dashboard's weekly row ticks once this week's form is caught as a shiny.
- **Pika'Squette and Pikachu Illustrator** have their names back: since the game's latest update both showed as "Pikachu".

### Changed

- **Legendary Bosses:** "This week" in the Deoxys form list names the week's form and simulates it, instead of the base form.

## [0.6.7] - 2026-12-20

**Game:** v0.6.252, build `app.7babe62851`

### Added

- **Include Mega and Include Legendary** checkboxes on every ranking (Overall, Meta, Underground, Pokéblock, Candy Factory, raids) and on the Legendary Bosses page's "Our picks". Both are on by default. A team holds one Mega, and an Elite team one legendary, so untick them to see who fills the other slots.

### Changed

- **Legendary Bosses:** Deoxys's form picker sits on the first line, between the boss and the tier.

## [0.6.6] - 2026-12-20

**Game:** v0.6.252, build `app.7babe62851`

### Fixed

- **Fight sim: two battle rules were missing.** As in the game, a Pokémon (yours or the foe) that can KO even on the lowest damage roll now uses its most accurate move that does, instead of its strongest move or a status move, and an attack never misses twice in a row. Foe damage is rounded like the game's. Underground and Candy Factory estimates and the lap sim use it; for the Underground team checked, results move by about a point.

## [0.6.5] - 2026-12-18

**Game:** v0.6.252, build `app.7babe62851`

### Added

- **AFK Farming: the best loop for both money and XP.** A new row under "Money into Big candies, or battle XP?" picks the loop that gives the most in Big candies an hour for your team: battle XP for each member still below Lv100 (buddy ×1.3) plus the loop's money spent on Big. It also lists the best loop for 1 to 6 members levelling, so you know when to switch.

## [0.6.4] - 2026-12-17

**Game:** v0.6.252, build `app.7babe62851`

### Changed

- **AFK Farming: a League is one loop.** The game has a single loop button per League: its Elite Four and Champion chapters play one after another, then start again. The Money and XP tabs now show one row per League (all its chapters) instead of ranking each Elite Four member as if it could be looped alone.
- **AFK Farming: Away (page closed).** A new toggle on the Money and XP tabs, on by default. While you're away, the game's catch-up skips every leader (gym leaders, Elite Four, Champion) in every chapter, and before a region's League is won its loop restarts the first chapter. Untick it for a page left open, where leaders are fought.
- **Day Care: shinies to board next put ranked families first.** A family with a high-rank member below Lv100 comes first (a level costs ×1.5 per rank, and a candy gives the same XP whatever the rank), and the chip shows that member's rank and level.
- **Rare Candy vs Big:** the table also shows Lv70, 75 and 85.

### Fixed

- **Leader XP used the leaders' base levels.** The game scales a leader's team so its top Pokémon sits at the chapter's ace level; the extractor now does the same, so leader XP and the lap sim's leader fights match the game.

## [0.6.3] - 2026-12-17

**Game:** v0.6.251, build `app.c76e4027d8`

### Added

- **From extension in every page's header.** With the Catchalytics extension installed, the header of each page (not just the Dashboard) has a From extension button to pull the latest save in one click.

## [0.6.2] - 2026-12-17

**Game:** v0.6.251, build `app.c76e4027d8`

### Fixed

- **The detail card's shiny toggle now updates what you own.** The family row greys out the members you don't have in the mode shown (normal or shiny), and the stats, moves and taste use your copy in that mode. The big art on the left is always in color.

## [0.6.1] - 2026-12-17

**Game:** v0.6.251, build `app.c76e4027d8`

### Changed

- **Overall Ranking is now Ranking**, with the game's red tab bar (Overall · Meta) under the header, like the Underground page. The Meta tab's long explanation is gone.
- **The Meta tab is fast after the first time.** Its grades (species and your copies) are computed in a background worker, so the page never freezes, and kept in this browser until the next game update or Underground option change. They start computing as soon as the Ranking page opens.

## [0.6.0] - 2026-12-17

**Game:** v0.6.251, build `app.c76e4027d8`

### Added

- **Meta** tab on the Overall Ranking: this season's endgame instead of every type equally. It grades each Pokémon against the bosses and biomes the game has now (64 legend bosses, 18 Mega raid bosses, 6 Underground biomes, 16 Pokéblock bosses), maps each boss's grade to 0–200 like the old PokeCatch Scorer (so one crushed boss can't carry it), averages per content, weights the contents equally, and maps the result back to the usual scale. It moves when the game adds bosses. Your copy's grade, the Underground floor and regions options work there too.
- The detail card's Grades list a **Mega raids** group: the 8 Legendary Mega raid bosses (Tuesdays) and the 10 chapter Mega raids.

## [0.5.13] - 2026-12-16

**Game:** v0.6.251, build `app.c76e4027d8`

### Changed

- The detail card's **Best** taste now grades every liked/hated pair instead of picking the like first, then the hate. The search lives in core (`bestTaste`).
- Speed can be the hated stat on any Pokémon, not only slow ones (base 55 or less). No grade counts Speed, so hating it is free: up to +12.6 points (e.g. Torterra 120 → 133, likes SpD, hates Spe). On an exact tie the card keeps your copy's current hate, so it never suggests a rainbow block reroll that gains nothing.

## [0.5.12] - 2026-12-16

**Game:** v0.6.251, build `app.c76e4027d8`

### Fixed

- The detail card's **Best** taste could lower the grade: the stat to hate was picked on its own, not on top of the liked stat. Liking Def past SpD then hating SpD made SpD the weak side (Venusaur, Overall: 236 → 230). The hate is now costed with the like applied (Venusaur: likes Def, hates SpA).

## [0.5.11] - 2026-12-16

**Game:** v0.6.251, build `app.c76e4027d8`

### Added

- "On a phone?" explains how to copy the save with an iOS Shortcut (Run JavaScript on Web Page, then Copy to Clipboard), for iOS versions where Safari refuses the bookmark. A **Copy script** button gives the shortcut's read-only script. The help also says how to reach the save when you play in the game's Home Screen app: save online, then open the game in Safari.

## [0.5.10] - 2026-12-16

**Game:** v0.6.251, build `app.c76e4027d8`

### Added

- The footer (sidebar, and More on phone) shows Catchalytics' version next to the game data's, so you can tell whether a device has loaded the latest release.

## [0.5.9] - 2026-12-16

**Game:** v0.6.251, build `app.c76e4027d8`

### Fixed

- Candy Factory and Pokéblock Boss count every run of the day. Since game v0.6.24 the Kalos League adds a second run (and a second fight), each paying in full. The dashboard's daily checklist shows `1/2` and only ticks once both are done. The Candy Factory and Pokéblock pages say how many runs you get and how many you've used today, and the AFK Farming page's Candy Factory tab names the runs a day. The extension's popup has no game data, so it still ticks after one run and shows the count from two runs up.

## [0.5.8] - 2026-12-15

**Game:** v0.6.247, build `app.f62bce8f30`

### Fixed

- Team suggestions follow all of the game's team rules, not only one Mega. They now also keep one per single-form family (one Arceus of any type; one of Kyurem, White and Black Kyurem; Deoxys, Rotom, Giratina…), and never put Reshiram with White Kyurem or Zekrom with Black Kyurem. This covers Pokéblock (which could pick two Arceus), Candy Factory, Underground bays and legend zones. A bay's team picker greys out what the other slots rule out, and the legend page's "left out" list follows the same rules.

## [0.5.7] - 2026-12-15

**Game:** v0.6.247, build `app.f62bce8f30`

### Changed

- Legendary Bosses: the Legendary Mega Raid has its own **Mega Raid** tab (it sat at the bottom of the Boss list). It opens on a boss whose base species you own; a link to a Mega raid boss opens the tab.

## [0.5.6] - 2026-12-15

**Game:** v0.6.247, build `app.f62bce8f30`

### Added

- Legendary Bosses: the Legendary Mega Raid's 8 bosses (Mega Mewtwo X/Y, Mega Latias, Mega Latios, Mega Rayquaza, Mega Diancie, Primal Kyogre, Primal Groudon) in a "Legendary Mega Raid (Tuesdays)" group. Each step gets a suggested team and win rate: the capture (an Elite I fight, then 1% per Ball), Elite I–V and ✦, with one legendary per team. You pick the boss yourself, since the game's server chooses the week's boss. Rewards show as Supreme gems, plus the game's recommended Pokémon.
- Where to find: legendary Megas list the Legendary Mega Raid.

### Fixed

- AFK Farming, Candy Factory: Rare Candies follow the game's new schedule (every 10 floors up to 30, then every 20) with no daily cap, so deep floors no longer pay their candies twice.

## [0.5.5] - 2026-12-15

**Game:** v0.6.232, build `app.5718a4349b`

### Fixed

- Team suggestions keep one Mega per team, as the game does: Candy Factory, Pokéblock, Underground bays (spare Megas go to other bays) and legend zones. In a bay, the team picker greys out a second Mega.

## [0.5.4] - 2026-12-14

**Game:** v0.6.232, build `app.5718a4349b`

### Added

- Rankings: a "Whole family" switch beside the search. It also shows the rest of each match's evolution family, e.g. "chan" finds Happiny and Blissey through Chansey.
- Pokémon card: each Grades group folds. Folded, it shows its row count and best matchup. The choice is kept, and Legend bosses starts folded.

### Changed

- Checkboxes are drawn in the game's pixel style, and filter chips light up when on.

### Fixed

- Rankings search: French names only match from the start of a word, so "eve" no longer finds Chansey through "Leveinard".

## [0.5.3] - 2026-12-14

**Game:** v0.6.232, build `app.5718a4349b`

### Added

- Pokémon card: a "Legend bosses" group in Grades, with the species' grade against every legend zone boss (at its Elite level, or its Base fight when it has no Elite). Sort puts the bosses it handles best first.

## [0.5.2] - 2026-12-14

**Game:** v0.6.232, build `app.5718a4349b`

### Added

- Legendary Bosses: "Our picks" beside the game's recommended Pokémon. It ranks every species by its ranking grade against the boss: damage on the boss's types, and how many hits it takes from the boss's worst move for it (learnset, counter and rage moves). An "Owned" switch keeps only what you have.

### Changed

- Legendary Bosses: Arceus (the World Boss) has its own tab, with how to get it. Old links to it open that tab.
- Legendary Bosses: the tier is a dropdown next to the boss, so both fit on one line on a phone.

## [0.5.1] - 2026-12-14

**Game:** v0.6.232, build `app.5718a4349b`

### Added

- Pages remember how you left them. Settings such as the Legendary boss and tier, tabs and filters come back when you return from the menu, and after a restart of the Home Screen app. Picks that live only on the page, such as edited Underground teams, and the scroll position, come back while the app stays open. A link that carries its own settings still opens those.

## [0.5.0] - 2026-12-13

**Game:** v0.6.232, build `app.5718a4349b`

### Added

- Phone layout, like the game's: on screens up to 900 px wide the sidebar becomes a bottom tab bar (Home, Ranking, Pokédex, then Daily and More, which open a sheet). It leaves room for the iPhone notch and home bar.
- iPhone Home Screen app: Add to Home Screen in Safari opens Catchalytics full screen, under a see-through status bar.
- Save on a phone: _Copy for phone_ copies the loaded save as a save code (about a third of its size). Paste it in the phone app with _From clipboard_, or in _Paste save_. _From clipboard_ and _Load save file_ also take the plain save JSON.
- A Safari bookmark (dashboard, _On a phone?_) that copies the save from Poke'Catch's page when you play in Safari. It is read-only: it reads the save key only, never the login token.

### Fixed

- Mega Evolution, AFK Farming, Underground and Pokédex rows, the Pokéblock taste buttons, the Ranking and Scorer filter panels and the Shiny Raid lane header no longer run off the side of narrow screens.
- The Pokémon card is full screen on a phone, and its sections no longer overlap on narrow windows.

## [0.4.15] - 2026-12-13

**Game:** v0.6.231, build `app.95e43dca13`

### Changed

- Shiny Raid team: Pokémon are ranked by how fast they KO the boss, as long as they last 2 turns longer than that; extra survival no longer counts (raid damage doesn't carry over). One that would faint first is scaled by the share of the fight it lasts, and its "Faints in" shows in red. Against Delphox this puts Tyranitar and Gyarados ahead of Chandelure, as the game suggests. Underground and Candy Factory keep the old score, since HP carries over between their fights.

## [0.4.14] - 2026-12-13

**Game:** v0.6.232, build `app.5718a4349b`

### Fixed

- Mega Evolution page broken after the game's v0.6.232 update: the extractor now finds the Mega raid list by its shape (the game renamed it), and fails the build if it can't.

### Changed

- Game build bumped to v0.6.232 (`app.5718a4349b`): bug fixes only.

## [0.4.13] - 2026-12-13

**Game:** v0.6.231, build `app.95e43dca13`

### Fixed

- Shiny Raid: a region whose League you have won counts as raidable even before your first raid there. It was greyed out ("not in your draw") and sorted last, even when it was today's boss.

### Changed

- Shiny Raid: with "Count what I own" on, a boss whose shiny you don't have yet ranks above every boss you already own, whatever the values; the keep-or-redraw advice follows that order.

## [0.4.12] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Changed

- Mega raids: each raid shows the Mega's cropped art with its stone in the corner, and raids on now come first with a green highlight.
- Mega notifications: the Mega's art fills the icon, with its stone in the corner; the bell shows the same picture.

## [0.4.11] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: Mega Stones: a Legendary Megas section (Mega Mewtwo X/Y, Latias, Latios, Primal Kyogre and Groudon, Mega Rayquaza, Diancie) with their items and caught state, from the Legendary Mega raid.
- CLI: the legendary Megas' items (orbs, Meteorite, Mewtwonite…) from the game's Mega Stones page.

### Fixed

- Web: a stone drop listed over several places said "Now" without saying where: the places where its weather or time holds now are in green (e.g. Route 1 in Boulder Badge, not Earth Badge). Alerts name only those places.

## [0.4.10] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Changed

- Web: Mega Stones tab is a grid like the game's: every stone with its name, faded until you own a variant, ✔ (gold: ready, green: used) and ✨ marks, a green border when a source is on now. Selecting one shows the Mega (art, types), the stone, its state (to find, ready, used), your base Pokémon, the hint and how to get it; ✦ switches to the shiny stone. The URL keeps the selected stone.
- Web: Mega alerts show the Mega's sprite with its stone in the corner, and a few short lines: where (region, place, loop), how and the odds, until when.

## [0.4.9] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: AFK Farming simulates your team's laps: your team (from the save) is run against each chapter's foe sample in the background worker for the actions a KO takes there; the other steps (battle starts, catches, heals, finds, travel) come from your measured pace. Per hour now works for every loop on Money, XP and Berries.
- Web: Berries "Where to find" ranks by per hour (your team), per fight or per lap, with each loop's lap time.
- CLI: each chapter's data carries its foe sample (species, level, KOs a lap) for the lap sim.

### Fixed

- Web: 0.4.8's Pages build failed (`lapsim.ts` was exported but not committed).
- Web: Variants: a space before a spawn's %, and event forms (Pika'Squette, Pikachu Illustrator) are named instead of "Base".
- Web: AFK Farming option labels line up with their dropdowns.

## [0.4.8] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: the Pokémon card has a "Where to find it" section, like the game's dex card: wild chapters and routes by region (best share of encounters, conditions), one-off encounters and gifts, legend zones, the World Boss, evolutions (click the sprite to open it), Mega Evolution and Mega raids, and form rules.
- Web: prev / next arrows (and ← / →) on the card step through the Ranking list as filtered and sorted.
- Web: forms with their own types or stats (Darmanitan Zen Mode, Rotom, Arceus plates, Pumpkaboo sizes…) appear in the card's family tree; Arceus' 16 plates pack into a compact grid.

### Changed

- Web: Pokémon card: shorter stats block (smaller Base / Yours buttons, thinner bars, tighter rows), the whole Grades column scrolls, the taste stat-by-stat grade line is gone, and the per-opponent explanation moved to a tooltip on "per opponent".

### Fixed

- Web: in shiny mode the card's ✦ toggle no longer turns yellow, and family names keep their font size.

## [0.4.7] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: a Pokédex page (sidebar) with the Dex hunt and Variants tabs, moved out of AFK Farming. Old `/afk?tab=hunt` and `?tab=variants` links still land on them.

### Changed

- Web: regions show as coloured region chips everywhere on AFK Farming and the Pokédex, and each Dex hunt or Variants source names its region.

### Fixed

- Web: the Candy XP tab and the measured pace listed under 0.4.5 weren't in that release (the commits landed on another branch); they ship now.

## [0.4.6] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: installable as a desktop app, like the game (Chrome or Edge: the install icon in the address bar), with the Poké Ball as its icon. Opens in its own window and keeps working offline with the last game data it loaded.

## [0.4.5] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: AFK Farming has a Candy XP tab: the Candy Factory's pay at your last and best floors (and 5 and 10 floors deeper), the Day Care's family candy with hours to Lv100 for each member and shinies worth boarding next, money into Big candies against battle XP per hour, and Rare Candy against Big candies by level and rank.
- Web: your adventure pace (seconds per KO), measured between saves you load at the same speed, gives per-hour figures on the Money, XP and Berries tabs.
- Core: `candyFactoryPay` (the game's pay formula, matching real runs) and `dayCareCandy`.

### Fixed

- Core: per-hour figures were always empty: the save no longer keeps laps per chapter (`adv.gyms`).

## [0.4.4] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: AFK Farming has an XP tab: chapter loops ranked by battle XP per KO, per lap or per hour, with Pinap, the lap in Big Exp. Candies of your region, and laps to each team member's next level on the best loop.
- Extractor: per-chapter battle XP (wild and trainers) from the game's per-KO formula.

### Fixed

- Web: the Berries tab names berries properly (the game has them only in French) and lays each goal's berries out as cards across the row.

## [0.4.3] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Web: 🔔 alerts bell (top right of the header; in the Dashboard panel's header on the Dashboard). Mega raid and Mega Stone alerts are kept in this browser, with unread count, read state and Clear; desktop notifications stay optional.

### Changed

- Web: Mega alerts run on every page of the dashboard, not only on the Mega Evolution page, and a window is never told twice, even after a reload.
- Core: team-spot text says when it rolls: once per lap entering the place, at most once per 15 battles.

### Fixed

- Web: pages no longer shift sideways when the scrollbar appears or goes (the scrollbar gutter is always kept, on both sides).

## [0.4.2] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Fixed

- Pokémon detail card: opening a family member keeps the card's normal/shiny mode (and shows your copy of that variant), instead of falling back to the normal one. Family cards carry a ✦ mark in shiny mode.

## [0.4.1] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Pokémon detail card: a ✦ button (top left) switches the card and its whole family between normal and shiny.

### Changed

- Dashboard → Weekly: once every Deoxys form is caught, Deoxys tracks its Elite (I–V then ✦, with the week's Elite form) and gets the gold tick only when all of it is beaten.
- Dashboard: the Weekly list is wider so each row fits on one line; the Pokédex rows are tighter.

## [0.4.0] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

The Mega Evolution page (0.3.19) and the AFK Farming page make this a minor release.

### Added

- Dashboard: a **Weekly** list next to Daily (was Today): World Boss (attacks left, catch window, caught), this week's Deoxys form, your Battle Tower floor this week, and when the Legendary Mega Raid opens (Tuesdays). Arceus and Deoxys get a gold tick for good once every form is caught.
- Dashboard: click a Pokémon in "Your strongest" to open its detail card.
- Mega Evolution: alerts also fire when a stone drop or team spot that needs a weather or time of day opens, for a stone you still lack; the Alert button is on the Mega Stones tab too.
- Dex hunt and Variants: Deoxys shows which form is this week's (once the game has picked it); the other forms wait for another week.

### Changed

- Dashboard: your trainer name, money and counters sit in the Dashboard panel with the save buttons on the right, and Daily, Weekly and Pokédex share one row, so the page fits a large screen.
- Region tags use the Pokédex's region chip everywhere, with room around them.

## [0.3.20] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Changed

- Mega Evolution: every stone source and raid names its region with a coloured tag, places grouped by region with the chapters (badges) they're on.

## [0.3.19] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- AFK Farming → Berries: which berry to eat for each goal (money, XP, shinies, dex, catching, roamers, hordes), with what it does, how many you have and whether its buff is running; and where each berry is found, chapters ranked by finds per fight (route item finds, gated by your badges in the region), with town events and other sources.
- Mega Evolution page: the Mega raids and Mega Stones tabs, moved out of the AFK page.

### Changed

- The AFK Guide page is now **AFK Farming** (Money first, then Berries, Dex hunt, Variants and Shiny farm).

### Fixed

- Dex hunt: legend zones check every unlock condition against your save, shown with your progress (Xerneas: hatch 50 eggs after the League; Yveltal: 30,000 KOs; Zygarde: 100 Zygarde Cells). A zone you haven't opened is listed under Later, not Catch now.

## [0.3.18] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- AFK Guide → Money (the new first tab): every chapter loop ranked by ₽ per fight, per lap or per hour. Pay follows the game's battle payout: trainers (30 × the foe's top level, levels as the game draws them), leaders (full first time, 10% on replay), League trainers ×1.8 and Elite replays 50% until that League is won, regions behind ×0.75 / 0.6 / 0.5, and the Lansat toggle. Per hour uses your own time and laps in a chapter from the save.

### Changed

- AFK Guide → Variants: what a family's forms share (Arceus plates, Vivillon regions, Furfrou tastes) is said once under its name; each form's row keeps only its key detail, highlighted (which plate and whether it's in your bag, your region's odds or "trade only", which tastes).

### Fixed

- Power-Ups: the fold-out headers sit centred vertically.

## [0.3.17] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Legendary Bosses: the weekly World Boss (Arceus) is a Boss dropdown option. It shows the edition's phase (shield up, shield down to catch, caught, next edition) with countdowns, attacks left today and your damage; the day's attack teams with damage estimates (the game's formula and auto-team rules); and the 16 plates: which forms you own, which plates are in your bag, the Overall grade of each form and the next one to make.
- Extension 0.2.1: reads the game's World Boss tile (phase, countdown, shield HP, damage boost), so the page knows when the community has broken the shield.

### Changed

- AFK Guide → Variants: Arceus forms say how to get them (World Boss, then a plate on a Normal Arceus, used up) and whether the plate is in your bag; Vivillon patterns say "evolve a Spewpa" for your time-zone region and "trade only" for the others; Furfrou trims name the taste combinations.

### Fixed

- AFK Guide: the region, view and berry pickers are the site's pixel dropdowns.
- The site revalidates `game.json` on each load, so new data shows without a hard reload.

## [0.3.16] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Shiny Raid: a "Count what I own" toggle. Off, every boss is valued as if you owned nothing (base plus its line's Mega, no cut for shinies you have).

### Changed

- Shiny Raid: grades now match the Rankings page in shiny mode (Overall, Lv100, rank 0, +10% shiny bonus). They used to leave the shiny bonus out, so they read lower.

## [0.3.15] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- AFK Guide, Variants tab: every form of every species (Vivillon patterns, Furfrou trims, Unown letters, Rotom, Castform, female forms…), which you've caught (and as a shiny), and how to get the missing ones: spawns and their timing, plus the game's rule for each form (Vivillon by time-zone region with its odds, trade-only patterns, Shiny Raid forms, Furfrou trims by tastes, Castform by hatch weather, plates, seasons).
- Extractor: where each evolution item comes from, form rules, Vivillon regions, Furfrou trims, Shiny Raid forms.

### Changed

- AFK Guide, Dex hunt: lists species only (what dex completion counts); forms moved to Variants.
- AFK Guide, Mega raids: Lucario's raid says it only drops the shiny stone.

### Fixed

- AFK Guide, Dex hunt: an item evolution (Swirlix needs a Whipped Dream) is locked until you have the item, and says where the first one is and when the shop starts selling it.

## [0.3.14] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- Pokémon detail card: the family row shows each Mega after its base, with its stone on the arrow, as the game's family card does.
- Shiny Raid: clicking a boss card opens its detail card (as a shiny, with yours if you have it).

### Changed

- Shiny Raid: a boss's value adds the grade of its line's best Mega when you don't have that Mega as a shiny, on top of its base value. Each card shows that Mega's grade. With shiny Gardevoir and Gallade owned, Gallade now ranks first (its Mega is much stronger).

## [0.3.13] - 2026-12-12

**Game:** v0.6.231, build `app.95e43dca13`

### Added

- AFK Guide, Mega Stones tab: all 42 stones with every way to get them (raids, wild drops, team spots, rank 5, Battle Tower, Kangaskhan egg, Audino births, Supreme geodes, adventure gifts, Game Corner), their rates, conditions and places, which variants you own, your progress (rank, Tower floor, births) and the game's hint for each. Timed sources show when they're on, and those on right now are listed first.
- AFK Guide, Shiny farm tab: every chapter loop ranked by new shinies (species with no shiny in your dex) per fight, with Starf and Razz/Golden Razz toggles, the region-dex ×2, catch odds, the current hour's spawns and wild evolutions at the chapter's levels.
- Extractor: Mega Stone sources and hints, wild and trainer fights per lap, chapter level bands, catch rates.

### Changed

- Extractor: reads the Mega module's lists by their exported names, so a new build's renamed variables don't break it.

## [0.3.12] - 2026-12-12

**Game:** v0.6.23, build `app.221fb9ce33`

### Added

- AFK Guide page (🧭), Dex hunt tab: every Pokémon missing from your dex, with where it spawns (chapter, route, spawn %), what it needs (weather, day or night, season, moon, quest) and when: catchable now, coming up in the next 24 h, check in the game, locked, or no known source. Evolutions and legend-zone unlocks count as sources.
- AFK Guide, Mega raids tab: each raid's windows over the next 24 h, which stones you own (normal and shiny) and the odds. "Alert me" sends a browser notification when a raid you want starts while the page is open.
- Weather and Mega raid timing follow the game's own hourly schedule, computed up to 24 h ahead like the in-game forecast. Nothing is read from or predicted about your save's rolls.
- Extractor: chapters, route habitats, one-off encounters and Mega raids for the hunt.

## [0.3.11] - 2026-12-12

**Game:** v0.6.23, build `app.221fb9ce33`

### Changed

- Shiny Raid: a shiny you already own keeps its full value when its line has a Mega you don't have as a shiny yet (Gardevoir, Gallade, Alakazam…). Its card shows "Mega ✦".

### Fixed

- Shiny Raid: a game tab left open past midnight no longer passes yesterday's boss off as today's. The extension only reads home tiles drawn today (raid, Candy Factory and Pokéblock alike), and a pasted lane overrides a boss read that contradicts it.

## [0.3.10] - 2026-12-11

**Game:** v0.6.23, build `app.221fb9ce33`

### Fixed

- Pokémon details: long names such as "Darmanitan (Zen Mode)" shrink to fit the header instead of being cut off; the family tree stays in place.

## [0.3.9] - 2026-12-11

**Game:** v0.6.23, build `app.221fb9ce33`

### Fixed

- Shiny Raid: the lane reader accepts every boss the server draws. Raid pools now hold every non-legendary, non-mythical species of the region (minus the game's `NO_BOSS`), so bosses such as Crobat, Beautifly, Staraptor or Unfezant are no longer skipped.

## [0.3.8] - 2026-12-10

**Game:** v0.6.22, build `app.4a1547283b`

### Added

- Overall Ranking lists every Mega and Primal (50), the forms with their own stats or types (Rotom, Deoxys, Arceus plates, Therians, Pumpkaboo sizes…) and the event Pokémon, each with its own stats, types, moves and rarity. A form sorts right after its base species in dex order, and its card shows the base's family. Cosmetic forms (Unown letters, Vivillon patterns, flower colours…) still count as their base species.
- Rarity filter: Unique and Supreme.

### Changed

- Rarity follows the game's v0.6.22 rule: a Mega has its base species' rarity (Uncommon at least, Rare at least from 600 base stats), and the legendary Megas are **Supreme**. Opals are now Supreme gems: Power-Ups shows them as a fifth gem column, prices a Supreme Mega's rank-ups in them, and the Underground calls the Mega geode the Supreme geode.

### Fixed

- An owned Mega was read as the wrong species (Mega Charizard X as Sylveon), and other forms as their base species: each now uses its own form's stats, types and moves everywhere (rankings, teams, Underground, Candy Factory, Pokéblock).
- Pokémon details: a form shows its base dex number and form label ("No. 6 · Mega X").

## [0.3.7] - 2026-12-10

**Game:** v0.6.22, build `app.4a1547283b`

### Fixed

- Legendary Bosses: the suggestion could win less often than your current zone team, because the search started from the game's Optimize pick only. Your current team (when it's a full team the game would field) is now a starting point too, and it's kept when nothing beats it ("Your current team: nothing we tried beats it").

## [0.3.6] - 2026-12-10

**Game:** v0.6.22, build `app.4a1547283b`

### Fixed

- Pokémon details: the suggested taste now hates Speed on a Pokémon that's already slow, meaning base Speed in the slowest quarter of fully evolved species (55 or less). Escavalier: likes Atk, hates Speed. Before, Speed was never suggested.

## [0.3.5] - 2026-12-10

**Game:** v0.6.22, build `app.4a1547283b`

### Changed

- Pokémon details: a Base / Yours toggle next to Stats switches between Lv100 rank 0 and your copy's real level, rank, shiny bonus and taste. The bars follow the game's: base-stat units on a track that grows with rank, a divider every 40, and hatched segments for the shiny bonus, the rank gain, and the taste gain or loss. Each stat shows its rank gain and taste change next to its value. The "Your copy" block is gone.
- Pokémon details: a new Taste section shows the hated stat and each liked stat with its effect (e.g. Atk +11.8%, 419 → 468), its level out of 25 (a rainbow block starts at about 9.04, each flavour block adds 1) and the flavour blocks left to +20%, or says the taste isn't set yet. It also suggests the best taste for the matchup picked in Grades: the liked stat with the biggest grade gain (the main attack stat on a near-tie) and the cheapest stat to hate other than Speed, with the grade change for every option.

## [0.3.4] - 2026-12-10

**Game:** v0.6.22, build `app.4a1547283b`

### Changed

- Rarities follow v0.6.21: a species that Mega Evolves is at least as rare as its Mega (Alakazam, Gengar, Gyarados, Ampharos, Steelix, Houndoom and Aggron are Rare; Sableye and Mawile Uncommon), and a baby is never rarer than what it evolves into. The extractor reads the Mega forms from the game's Kalos data for this.

### Fixed

- Extractor: the game's v0.6.22 bundle added a statement inside its learnset builder, so `npm run extract` (and the Pages deploy, which runs it) failed with "Learnset builder not found".

## [0.3.3] - 2026-12-10

**Game:** v0.6.2, build `app.04653a29e3`

### Added

- Legendary Bosses: click a team card or one of the game's recommended Pokémon to open its detail card (your best one of that species, if you own it).

### Changed

- Team cards (Legendary Bosses, Shiny Raid, Pokéblock, Candy Factory) take at least a sixth of the row: six per row on wide screens, fewer on narrow ones.

## [0.3.2] - 2026-12-10

**Game:** v0.6.2, build `app.04653a29e3`

### Added

- Legendary Bosses page: pick a legend zone and a tier (Base, Elite I–V, Elite ✦) and get the team from your box that wins most often, shinies included, next to your current zone team's result and the game's own Optimize pick. The fight is the game's, ported: your 6 on the field at once, the boss's rage gauge, counters and rage move, Elite ranks and status resistance, the Base fight's team aura, one legendary per Elite team. The search starts from the game's Optimize pick and keeps swaps that win more often in simulation. Your Elite progress (since the v0.6 rework) marks each tier; the reward, weather, night and the game's recommended Pokémon are shown. Zone, tier, form, weather and time of day are kept in the URL.
- Extractor: legend zones (Base and Elite knobs, rage and counter moves, arena weather, day/night and moon), the Elite tables, the game's recommended Pokémon, and the bosses' forms (Giratina Origin, Kyurem fusions, Therians, Deoxys forms…) with their learnsets in `game.json`.
- Legendary Bosses: each card says why the Pokémon is there. Chips cover its damage share, super-effective moves, resistances and immunities to the boss's moves and rage move, the statuses it lands and how often it survives, plus the legendary slot, capped Elite ranks and the Base aura. **+N pts** is the win rate lost if its best replacement took the slot; **Swappable** means a rival does about as well. A note explains why tiers of one boss get different teams.

### Changed

- Underground: suggested teams are now chosen for all open bays at once (an exact assignment for the best total theme grade, no Pokémon twice), instead of bay by bay from the best pairs down, which left the last bay with leftovers. On today's save: about +6% expected gem value in total, and the weakest bay improved the most.
- Legendary Bosses: a pick's burn and poison ticks now count in its damage share. The final check replaces a member when a rival clearly wins more over 400 fights.

### Fixed

- Candy Factory: suggestions and level-up picks were mostly noise below about half a floor. Each team got its own random foes from 12 sims, so a tiny stat change could look like a gain. Now every team meets the same foes and fights the same draws. A swap must still gain 0.3 floors over 60 sims, and a level-up 0.25 floors over 100 sims. Pokéblock level-ups are re-checked over 64 sims.
- Candy Factory and Pokéblock: level-ups are no longer suggested when you already own the same species at Lv100 that's at least as strong (rank, shiny, taste). Example: leveling a normal Braviary while a shiny one is already Lv100.

## [0.3.1] - 2026-12-09

**Game:** v0.6.1 "Kalos", build `app.5d38d857f1`

### Changed

- Underground bays: "Recommended start floor" now comes from the run estimate and picks the start with the most expected gem value (geodes at the shop's gem prices plus shards, with the start bonus, counting only the floors from the start on). Before an estimate it falls back to the guard check, and says so. Each estimate row shows the median end floor, gem value and the chance to wipe within 10 floors. Guards that win under 90% of the time are flagged. One line per item, with the estimate button always on the right.
- Underground: running bays show our estimate of where the run ends (never the game's worked-out result), and finished runs say to take them back.
- Extension: reads each expedition's current floor and bag from the game's Underground screen, as the game shows them, and pushes live readings to an open dashboard. Running bays show the floor, the bag with its gem value so far, and when it was read.
- Extractor: Underground loot tables, start bonus, gem prices and geode upgrade odds in `game.json`.
- Shiny Raid page: the pool is now today's lane, one boss per region, ranked by value, with your catch status for each boss's family (caught, shiny caught). Paste the game's daily Discord post, or pick each region's boss; your drawn boss fills itself in. The lane is kept for the day, and the keep-or-redraw advice uses it.

### Fixed

- Pokémon detail header: legendaries showed the Legendary badge twice.
- Underground: running expeditions showed in the wrong bay and with the bay's next theme instead of the run's.

## [0.3.0] - 2026-12-09

**Game:** v0.6.1 "Kalos", build `app.5d38d857f1`

### Added

- Shiny Raid page: today's boss as a card (region, types, locked once fought, caught or redrawn), the regions' pools ranked by value for you (potential grade of the evolution line, ×1 when the shiny is new to you), and keep-or-redraw advice. The picked boss is kept in the URL.
- Underground Team tab: all bays at once like the game, from your save (theme, running teams, expeditions left, Pokémon already sent today). Each open bay gets a suggested team without overlap, a searchable swap list, Optimize and Preset buttons, an automatic guard check and a run estimate. Click a Pokémon for its detail card.
- Extension: reads today's Candy Factory type, Pokéblock boss and taste, and your revealed Shiny Raid boss from the game's home screen. The Candy Factory and Pokéblock pages pick them by themselves.
- Extension popup: today's to-do list with progress; each line opens its team planner.
- Chrome Web Store listing (`apps/extension/STORE.md`) and a privacy policy (`PRIVACY.md`).

### Changed

- Searchable dropdowns with bigger sprites. On the Pokéblock ranking, the boss's type badges sit next to the picker, on the Shiny button's row.
- Power-ups: each section folds; click its header to open it.
- Page names are capitalized (Overall Ranking, Pokéblock Boss, Power-Ups…). The Underground "Team check" tab is now "Team".

### Fixed

- Bosses resist statuses as in the game: burn and poison deal maxHp/60 for 4 actions instead of maxHp/8 for 5. Raid grades that leaned on burn or poison are lower.

## [0.2.1] - 2026-12-09

**Game:** v0.6.1 "Kalos", build `app.5d38d857f1`

### Changed

- Rounder pixel Poké Ball (logo, favicon and extension icons): an even outline all around, and a round centre button instead of a diamond.

## [0.2.0] - 2026-12-09

**Game:** v0.6.1 "Kalos", build `app.5d38d857f1` (same game data as `app.d013573e60`)

### Changed

- "Rankings" is now "Overall ranking" (`/ranking`) with the general matchups only; each event has its own page. The dashboard checklist links to them, and its gem table moved to Power-ups.
- Pokémon detail card: animated sprite from the game, fixed height with scrolling only in the move list, the Pokéblock boss list and the per-opponent list; slim stat bars with a dark-to-light gradient per stat and quarter dividers; the family keeps its place when switching between members; a sort-by-grade switch on the Underground and Pokéblock boss grades.
- Ice badges use a cyan tone instead of a grey one close to Steel; Electric a gold one instead of an olive one close to Ground.
- Clean URLs (`/rankings` instead of `/#/rankings`). A static host needs to serve `index.html` for unknown paths.
- Scoring uses the game's own move choice: runtime learnsets (pre-evolution moves included) run through the game's builder at extraction, battle power (signature moves, multi-hit), accuracy from power (`ACC_CURVE`), clamped type effectiveness. Moves are level-aware, so your copy's grade uses the moves it knows at its level.
- New arcade look after the game's design: Jersey pixel fonts, solid colours, hard pixel shadows, rarity glow on cards, region colours, pixel Poké Ball favicon.
- Rankings: game-style filter panel (several types with OR/AND, regions, rarities with icons; unpicked chips dim once a group has a pick), one shiny toggle, Underground and Pokéblock-boss pickers, your grade under the species grade.
- Game-style dropdowns everywhere (sections, check on the current choice, sprites in the team picker); more sort keys with a descending/ascending switch.
- Light type and region colours (Ice, Steel, Electric…) use a deeper tone so white text stays readable; no faked bold on the pixel fonts; pill-shaped progress bars.
- Dashboard checklist: cards with a pixel tick instead of crossed-out text. Removed the "Elite wins today" line (Elite has no daily limit).

### Fixed

- The Shadowy bay was called “Dark”: bay names now come from the game's English file, and item names too.
- Pokémon away on an Underground expedition count as owned again (the game moves them out of the PC while the run lasts).
- Underground: removed the +30% stat bonus for theme-type Pokémon. The game dropped it in v0.4.82.

### Added

- Browser extension (`apps/extension`, Chrome and Edge, Manifest V3): reads the save on the game's page, read-only, and hands it to the dashboard in the same browser. The dashboard loads a newer save from it on start, or with **From extension**. Load it unpacked for now.
- The dashboard is published on GitHub Pages (`https://nerfedatt.github.io/catchalytics/`): a workflow extracts the game data and pulls the reference grades at build time, then deploys on each release.
- Credits for Poke'Catch and the PokeCatch Scorer (by Bobastic) in the sidebar, on the Scorer (Ref) page, in the extension and in the README.
- Event pages, each with a Ranking tab and a Team tab built from your free Pokémon (not in the Underground, Day Care or a trade):
  - Pokéblock boss: the game's fight ported (`BlocBoss.plan`: 150 s race, member clocks, specials, boss strikes, spread moves, step ladder, weekend ladder). Pick the boss and the taste; it suggests a team, compares it with your saved team and your last real fight. Checked against a real fight: 813k damage on average vs 814k real.
  - Candy Factory: the game's rules (`CandyRun`): foe pool by type, level, rank and stat growth per floor, full heal every 5 floors. Pick the type; it suggests a team with the expected and median floor and the clear chance of each stretch. Checked against a real run: median floor 82 vs 82 real.
  - Shiny raid: boss pool per region and the game's HP and damage scaling; ranks your Pokémon against the picked boss.
  - Underground: the team check moved here, with the bay picker.
  - Level-up picks: Pokémon under Lv100 that would raise the team's result at Lv100, and whom they replace.
- Power-ups page: rank-ups you have the gems for (grade before and after, Big Candies to get back to Lv100), level-ups by grade gain, evolutions ready now. Bags open in a dialog: gems by type or by rarity, items by kind, Mega Stones (ready or in use, normal and shiny, with the species from the game's `MEGA_GEMS`).
- Simulations run in a Web Worker so the page stays responsive.
- The extractor writes the XP curve, Pokéblock, Candy Factory and raid rules, and the Mega Stone → species map to `game.json`.
- "Scorer (Ref)" page: the old PokeCatch Scorer's grades (Overall with selectable modes, Bosses, Underground, Tower, League, Giant Chasm Carry), re-ranked in our style with owned/missing, shiny, type, rarity and search filters, per-boss, per-biome and per-trainer columns with the best teams, and a per-fight breakdown. `npm run scorer` pulls its data into `data/` (not committed); state lives in the URL.
- Statuses in the Underground scoring, from the game's battle code: status moves (used 30% of the time when they can land), status effects of damaging moves, burn and poison damage, paralysis, sleep, freeze, confusion and their stat cuts. Rankings use an expected-value model; the team check now simulates fights turn by turn (misses, crits, rolls, statuses) and shows how often the team survives each guard.
- Status moves and status effects in the Pokémon detail move list.
- Evolution family in the Pokémon detail card, after the game's: branched families wrap to two rows, each step shows its level, item, partner, weather or time of day, owned members are marked, and clicking a member opens its card. Art is cropped to its opaque box like the game's (`SPRITE_BOUNDS`). The extractor now writes each species' evolutions and art bounds to `game.json`.
- Rankings state lives in the URL (matchup, shiny, search, types and AND, regions, rarities, owned/missing, sort and direction, Underground floor and regions): it survives reloads and back/forward, and links can be shared.

- Underground scoring against the real foes: the wild pool (by regions finished) and the guards (Sinnoh top-10 BST, ×2 stats, the floor's higher rank), using the game's own matchup value (`Tn`). Floor and region settings on the page.
- Underground team check: guard-by-guard results at floors 100 and 150, a start-floor hint, and a run estimate (Monte Carlo with our own random numbers).
- Core `battle.ts` (the game's damage, move choice, battle HP, auto-switch fights) and `underground.ts` (floor levels, ranks, guards, runs).
- Pokémon detail view: stats (base, Lv100, yours), every damaging move it learns (main and yours marked), grades in every matchup, per-opponent breakdown. The header stays fixed while the body scrolls.
- Type tooltip on hover (attacking and defending multipliers), as in the game.

## [0.1.0] - 2026-12-08

**Game:** v0.6.1 "Kalos", build `app.d013573e60`

### Added

- `@pokecatch/core`: game data types, regions, stats formula, type chart, rarity tiers (the game's own rule), matchup scoring v0, read-only save model.
- `@pokecatch/cli`: game data extractor from the public bundle; local save export from Edge/Chrome (read-only).
- `@pokecatch/web`: Vite + Vue 3 dashboard (resources, today's checklist, Pokédex and shiny bonus, strongest Pokémon, gems) and rankings (overall, Underground themes, Pokéblock bosses; normal or shiny; unowned greyed out).
- ESLint, Prettier, EditorConfig; MIT licence.
