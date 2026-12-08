# @pokecatch/extension (planned)

A Manifest V3 extension for Edge and Chrome that hands your save to the dashboard, so you don't have to export it by hand.

**Not built yet.** Design rules it must keep:

- **Read-only.** It reads one localStorage key, `gachamon-save-v1`, on the game's page. It never writes storage, clicks, injects into the page's own scripts, patches `fetch`, or calls the game's API. Since v0.6 the game treats any save change, and any tool that plays for you or reads draws in advance, as cheating.
- **Never the login token.** `sb-*-auth-token` is never read or stored.
- **Local only.** The save goes to the dashboard in the same browser and nowhere else.
- **Shared logic.** Parsing and scoring come from `@pokecatch/core`, the same code the dashboard uses.
