# @pokecatch/extension

A Manifest V3 extension for Chrome and Edge that hands your Poke'Catch save to the [Catchalytics dashboard](https://nerfedatt.github.io/catchalytics/), so you don't have to export it by hand, and shows today's to-do list in its popup.

## Install (unpacked)

1. `npm run build -w @pokecatch/extension` (or download the zip from a [release](https://github.com/nerfedatt/catchalytics/releases) and unzip it).
2. Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click **Load unpacked** and pick `apps/extension/dist` (or the unzipped folder).
3. Open [Poke'Catch](https://pokecatch-online.app) once, then the dashboard. The dashboard loads the save by itself when the extension holds a newer one, or when you click **From extension**.

## How it works

- `game.js` runs on the game's page in the extension's isolated world. It reads one localStorage key, `gachamon-save-v1`, when the page loads and whenever you leave the tab, and copies it into the extension's own storage. It also reads what the home screen shows for today: the Candy Factory type, the Pokéblock boss and taste, and your Shiny Raid boss once revealed (never the hidden draw lane). On the Battle Tower screen, it reads the week's climb: the types of each ten floors. In a team picker, it reads the Pokémon your friends lend as listed there (species, shiny, level, rank, and who lends it).
- `dashboard.js` runs on the dashboard (GitHub Pages, and `localhost:5173`/`4173` for development). It answers the page's `window.postMessage` requests, from the same origin only.
- `background.js` asks open game tabs for a fresh copy before the dashboard gets it.
- The popup (`popup/`) lists today's events with your progress (Underground expeditions out of 10) and opens the matching team planner on the dashboard.

## Rules it keeps

- **Read-only.** It never writes the game's storage, clicks, runs code in the page's own scripts, patches `fetch`, or calls the game's servers. Since v0.6 the game treats any save change, and any tool that plays for you or reads draws in advance, as cheating.
- **Never the login token.** `sb-*-auth-token` is never read or stored.
- **Local only.** The save goes to the dashboard in the same browser and nowhere else. Permissions: `storage`, plus access to the game's site.

## Publishing

[STORE.md](STORE.md) holds the Chrome Web Store listing, and [PRIVACY.md](../../PRIVACY.md) the privacy policy.

## Credits

Unofficial fan tool for [Poke'Catch](https://pokecatch-online.app). The dashboard's reference grades come from the [PokeCatch Scorer](https://github.com/Bobastic/PokeCatchScorer) by Bobastic.
