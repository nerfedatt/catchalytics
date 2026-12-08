# Contributing

## Branches (Git Flow)

| Branch           | Use                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `main`           | Released versions only. Each merge is tagged `vX.Y.Z`.                                                    |
| `develop`        | Integration branch. Feature branches start and end here.                                                  |
| `feature/<name>` | New work, from `develop`.                                                                                 |
| `release/X.Y.Z`  | Release prep from `develop`: bump versions, finish CHANGELOG. Merged into `main` and back into `develop`. |
| `hotfix/<name>`  | Urgent fix from `main`, often after a game update breaks the extractor. Merged into `main` and `develop`. |

## Commits

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`.

- Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`.
- Scopes: `core`, `web`, `cli`, `extension`, `data` (extractor and game-data changes), `repo`.
- Example: `feat(web): grey out unowned shinies in rankings`.

## Versions

SemVer for the toolkit. Every CHANGELOG entry names the game version and bundle build it was checked against.

When the game updates: run `npm run extract`, review what changed, adjust the code, add a CHANGELOG entry with the new build.

## Before you push

```sh
npm run lint
npm run format:check
npm run typecheck
npm run build
```

## Ground rules

The toolkit is read-only. Never add code that changes a save, calls the game's API, reads the login token, automates play or predicts random draws. Never commit the game's bundle or extracted data (`data/`), or anyone's save (`private/`).
