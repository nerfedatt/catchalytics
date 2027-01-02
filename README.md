# Catchalytics

Catch + analytics. An unofficial, **read-only** companion for [Poke'Catch](https://pokecatch-online.app), the free browser Pokémon game: a dashboard of your progress and Pokémon rankings for each activity, built from the game's own public data.

> Fan project. Not affiliated with Poke'Catch, Nintendo, Game Freak or The Pokémon Company.

**Open it:** [nerfedatt.github.io/catchalytics](https://nerfedatt.github.io/catchalytics/). Load your save with the extension below, or paste it.

## Features

- **Dashboard**: resources, today's activity checklist (each item opens its event page), Pokédex and shiny-dex progress (with your shiny stat bonus per region), your strength by type and which Pokémon to raise next, your strongest Pokémon.
- **Overall ranking**: every species graded across the general matchups. Normal or shiny view; Pokémon you don't own are greyed out, as in the Pokédex. With your save loaded, each card also shows how _your_ copy scores (level, rank, shiny bonus, taste).
- **Event pages** (Underground, Pokéblock boss, Candy Factory, Shiny raid): a ranking against that event's real opponents, and a Team tab that suggests a team from your free Pokémon, compares it with your current team and your last real result, and lists the level-ups that would help most. The Pokéblock fight and the Candy Factory rules are ported from the game's code and checked against real results.
- **Battle Tower**: an estimate of the floor your box can reach this week, stage by stage, and one list of the rank-ups, level-ups, tastes and evolutions that gain the most floors.
- **Slot Budget**: what your money buys on average at each bet of the Game Corner's slot machine, how far luck can move it, and a suggested bet. It works from the public payout table, without your save, and never predicts a spin.
- **Power-ups**: rank-ups you have the gems for, level-ups, evolutions ready now, and your gem, item and Mega Stone bags.
- **Browser extension** (Chrome, Edge): hands your save to the dashboard, read-only. See [apps/extension](apps/extension/README.md).
- **Phone app**: in Safari on iPhone, tap Share, then _Add to Home Screen_. It opens full screen, with the game's bottom tab bar. To get your save there, tap _Copy for phone_ on your PC and paste the code on the phone (_From clipboard_). If you play Poke'Catch in Safari, the dashboard's _On a phone?_ section has a read-only bookmark that copies the save instead.
- **Game data extractor**: pulls species, moves, rules and update notes from the game's public bundle, and computes rarity tiers with the game's own rule.

## Fair play

The toolkit only **reads**. It never modifies your save, never calls the game's servers, never reads your login token, never plays for you and never predicts random draws. Since v0.6 the game treats all of those as cheating.

## Getting started

Requires Node.js 23.6 or newer.

```sh
npm install
npm run extract        # download and extract the current game data into data/
npm run save:export    # optional: copy your save from Edge/Chrome into private/save.json
npm run scorer         # optional: pull the old PokeCatch Scorer's grades for the "Scorer (Ref)" page
npm run dev            # open the dashboard
```

In the dashboard, load your save with **From toolkit** (dev server), **Load save file** (`private/save.json`), or **Paste save**. It stays in your browser.

## Structure

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SCORING.md](docs/SCORING.md).

| Path             | What                                                                    |
| ---------------- | ----------------------------------------------------------------------- |
| `packages/core`  | Shared TypeScript logic: stats, type chart, rarity, scoring, save model |
| `apps/web`       | Vite + Vue 3 dashboard                                                  |
| `apps/cli`       | Node scripts: extract, save export, reports                             |
| `apps/extension` | Read-only MV3 extension that hands your save to the dashboard           |

## Credits

- **[Poke'Catch](https://pokecatch-online.app)**: the game. All game data (species, moves, rules), sprites, art and item icons come from it. The dashboard extracts the data from the game's public bundle and shows the art from the game's own server.
- **[PokeCatch Scorer](https://github.com/Bobastic/PokeCatchScorer)** by Bobastic ([live page](https://bobastic.github.io/PokeCatchScorer/)): the project that inspired this one. The "Scorer (Ref)" page shows its grades as published, re-ranked and filtered by what you own. Our own scores share no code with it and are rebuilt from the game data.

## Versions

Each release in [CHANGELOG.md](CHANGELOG.md) names the game version and build it was checked against. Branching and commit conventions: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE) for the code. Game data, sprites and art belong to Poke'Catch and its owners, and the reference grades to the PokeCatch Scorer. None of them is in this repository: the published dashboard fetches them at build time and credits them on every page.
