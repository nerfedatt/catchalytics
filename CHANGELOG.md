# Changelog

Each release names the game version and bundle build its data and rules were checked against. Run `npm run extract` after a game update: it prints the version and build it found.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions: [SemVer](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-08

**Game:** v0.6.1 "Kalos", build `app.d013573e60`

### Added

- `@pokecatch/core`: game data types, regions, stats formula, type chart, rarity tiers (the game's own rule), matchup scoring v0, read-only save model.
- `@pokecatch/cli`: game data extractor from the public bundle; local save export from Edge/Chrome (read-only).
- `@pokecatch/web`: Vite + Vue 3 dashboard (resources, today's checklist, Pokédex and shiny bonus, strongest Pokémon, gems) and rankings (overall, Underground themes, Pokéblock bosses; normal or shiny; unowned greyed out).
- ESLint, Prettier, EditorConfig; MIT licence.
