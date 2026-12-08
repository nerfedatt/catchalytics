# Catchalytics

Catch + analytics. An unofficial, **read-only** companion for [Poke'Catch](https://pokecatch-online.app), the free browser Pokémon game: a dashboard of your progress and Pokémon rankings for each activity, built from the game's own public data.

> Fan project. Not affiliated with Poke'Catch, Nintendo, Game Freak or The Pokémon Company.

## Features

- **Dashboard**: resources, today's activity checklist, Pokédex and shiny-dex progress (with your shiny stat bonus per region), your strongest Pokémon, gem bag.
- **Rankings**: every species graded overall, per Underground theme and per Pokéblock boss. Normal or shiny view; Pokémon you don't own are greyed out, as in the Pokédex. With your save loaded, each card also shows how _your_ copy scores (level, rank, shiny bonus, taste).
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
| `apps/extension` | Planned browser extension                                               |

## Credits

Inspired by [PokeCatchScorer](https://github.com/Bobastic/PokeCatchScorer). This project shares no code with it: its scores are rebuilt from scratch from the game data.

## Versions

Each release in [CHANGELOG.md](CHANGELOG.md) names the game version and build it was checked against. Branching and commit conventions: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE) for the code. Game data and sprites belong to their owners and are not included in this repository.
