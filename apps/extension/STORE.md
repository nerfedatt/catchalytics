# Chrome Web Store listing

Copy these fields into the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) when you submit a new version. Upload the zip from `npm run build -w @pokecatch/extension` (the contents of `apps/extension/dist`, zipped with `manifest.json` at the root).

## Store listing tab

**Name:** Catchalytics for Poke'Catch

**Summary** (132 characters max):

> Unofficial, read-only companion for Poke'Catch: shows today's to-do list and sends your save to the Catchalytics planning dashboard.

**Category:** Tools. **Language:** English.

**Description:**

> Catchalytics is an unofficial fan tool for the browser game Poke'Catch. This extension links the game to the Catchalytics dashboard (https://nerfedatt.github.io/catchalytics/), which ranks your Pokémon and plans teams for each event.
>
> What it does:
> • Copies your Poke'Catch save to the dashboard in the same browser, so you never export it by hand.
> • Reads today's event info shown on the game's home screen: the Candy Factory type, the Pokéblock boss and its taste, and your Shiny Raid boss once it is revealed. On the Battle Tower screen, it reads the week's climb types. In a team picker, it reads the list of Pokémon your friends lend you.
> • Shows today's to-do list in the toolbar popup: Candy Factory, Pokéblock, Shiny Raid and Underground expeditions, with your progress. Click a line to open the matching team planner.
>
> What it never does:
> • It never changes your save, clicks for you, plays for you, or calls the game's servers.
> • It never reads your login token.
> • It never reads anything the game keeps hidden, such as the other regions' raid bosses.
> • It sends nothing off your computer. There are no accounts, analytics or ads.
>
> Not affiliated with Poke'Catch, Nintendo, Game Freak or The Pokémon Company. Pokémon names and art belong to their owners. Source code: https://github.com/nerfedatt/catchalytics

**Screenshots** (1280×800 or 640×400 PNG, at least one, up to five). Suggested:

1. The popup over the game's home screen, with today's list.
2. The dashboard's Underground Team tab with all four bays.
3. The Shiny Raid page with today's boss and the pool cards.
4. The Pokéblock Boss ranking.
5. A Pokémon's detail card.

Use a save with no personal name visible, or crop the trainer name out of the top bar.

**Small promo tile** (440×280, optional): the Poké Ball icon on the dark background with the word Catchalytics.

## Privacy tab

**Single purpose:**

> Bring the player's own Poke'Catch save and today's event info into the Catchalytics planning dashboard and the toolbar popup, in the same browser, without changing the game.

**Permission justifications:**

- `storage`: keeps the latest copy of the player's save and today's event info (Candy Factory type, Pokéblock boss, revealed raid boss, the week's Battle Tower types, the Pokémon friends lend with the lender's name as shown) so the popup and the dashboard can show them when the game tab is closed.
- Host access to `pokecatch-online.app`: a content script reads the game's save from the site's localStorage and event info from the home screen, the Battle Tower screen and the team picker's list of friends' Pokémon. It only reads; it never writes, clicks or sends requests.
- Content script on `nerfedatt.github.io/catchalytics`: answers the dashboard's request for the save, from the same page only. (The `localhost` entries are for development; remove them from the store build if the review asks.)

**Remote code:** No. All code ships in the package.

**Data usage:** tick **Website content** (the game save and the home screen's event info). Leave every other box unticked. Then certify:

- not sold or transferred to third parties;
- not used for purposes unrelated to the single purpose;
- not used to decide creditworthiness or for lending.

**Privacy policy URL:** https://github.com/nerfedatt/catchalytics/blob/main/PRIVACY.md

## Before each submission

- Bump the version in `apps/extension/package.json` (the build writes it into the manifest).
- Build, load the unpacked `dist` once, and check the popup and the dashboard's **From extension** button.
- Retake screenshots if the popup or dashboard changed.
