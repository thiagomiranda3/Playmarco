# Playmarco

**Playtime goals and achievement management for your Steam library — on macOS, Linux and Windows.**

Playmarco reads the Steam installation on your computer, lets you set a total-hours goal for any
game and keeps a session open until the goal is reached. A second tab manages the achievements and
statistics of each game: unlock, lock, edit and reset.

![Hours tab: library on the left, playtime goals on the right](docs/screenshots/hours.png)

![Achievements tab: game list, filters, bulk actions and pending changes](docs/screenshots/achievements.png)

![Statistics tab: editable values with their limits](docs/screenshots/statistics.png)

## Features

- **Playtime goals** — pick games, type the total hours you want, start one or many sessions.
  Each session ends by itself when the goal is reached; progress survives restarts.
- **Achievements** — unlock or lock any achievement, one by one or with *Unlock all*, *Lock all*
  and *Invert all*. See icons and unlock dates, search, filter by state, and review every pending
  change before it is stored. Protected achievements are shown but cannot be changed.
- **Statistics** — view and edit a game's integer and decimal statistics, with increment-only and
  protected flags respected, or reset all statistics (and optionally achievements) at once.
- **Game list** — filter by type (games, demos, mods, tools), show only games you own, search by
  name or AppID, and add a game by AppID when it is not in your local list.
- **Cross-platform** — one codebase for macOS (Apple Silicon and Intel), Linux and Windows.
- **Multilingual** — English, Portuguese (Brazil) and Spanish, switchable at any time.
  Achievement texts follow the selected language.
- **Local only** — no account, no server, no telemetry. Playmarco talks to the Steam client
  that is already running on your machine; the only other requests download cover art and
  achievement icons from Steam's public CDN.

## Install

Download the package for your system from the
[latest release](https://github.com/thiagomiranda3/Playmarco/releases/latest):

| System | File |
| --- | --- |
| macOS (Apple Silicon) | `Playmarco-x.y.z-mac-arm64.dmg` |
| macOS (Intel) | `Playmarco-x.y.z-mac-x64.dmg` |
| Linux | `Playmarco-x.y.z-linux-x86_64.AppImage` or the `.tar.gz` |
| Windows | `Playmarco-x.y.z-win-x64-setup.exe` or the portable `.zip` |

The packages are not signed with a paid developer certificate:

- **macOS** — the first time, right-click the app and choose *Open*, or run
  `xattr -dr com.apple.quarantine /Applications/Playmarco.app`.
- **Windows** — SmartScreen shows a warning; choose *More info → Run anyway*.
- **Linux** — `chmod +x Playmarco-*.AppImage` and run it.

Steam must be installed, running and signed in.

## Disclaimer

Playmarco is not affiliated with Valve. Idling playtime and changing achievements or statistics
outside a game goes against the Steam Subscriber Agreement, and Valve may restrict accounts that do
it. Changes sent to Steam can be permanent. Use it on your own account and at your own risk.

## Build from source

Requires Node.js 22 or newer.

```sh
npm install
npm start        # run the app
npm test         # core tests; nothing is sent to Steam
npm run dist     # build packages for the current machine into dist/
```

Command-line options: `--retomar 123,456` starts the goals of those AppIDs on launch,
`--aba` opens the Achievements tab, `--idioma en` forces a language.

If Steam is installed somewhere unusual, point Playmarco at it:

- `METAS_STEAM_DIR` — the Steam installation folder.
- `METAS_STEAM_API` — full path of `libsteam_api.dylib`, `libsteam_api.so` or `steam_api64.dll`.

## Releasing

Releases are built by GitHub Actions. Add a section for the new version to `CHANGELOG.md`, set the
same version in `package.json`, push to `main` and push a matching tag:

```sh
git tag v1.2.3
git push origin main v1.2.3
```

The workflow creates the GitHub release with the changelog section as its notes, then builds every
platform and attaches the packages. If one platform's runner fails, re-run that job from the
Actions page and its packages are added to the same release.

GitHub's macOS runners are sometimes unavailable. `scripts/publish-mac.sh v1.2.3` builds the macOS
packages on a local Mac and attaches them to the release instead.

## Adding a language

Every file in `locales/` is one language. Copy `en.json`, translate the values, set `_name` to the
language's own name, and add its Steam language keys to `STEAM_LANGUAGES` in `src/core/steam.js`
so achievement texts follow it.

## Project layout

| Path | Purpose |
| --- | --- |
| `src/core/steam.js` | Finds Steam and reads playtime, the app catalog and the achievement cache |
| `src/core/steamapi.js` | Calls into Steam's native library through `koffi` |
| `src/core/model.js` | Goals, running sessions and the achievements state |
| `src/child.js` | Helper processes: one per session, one per Steam query |
| `src/main.js`, `src/preload.js`, `src/renderer/` | Window and interface |
| `legacy/MetasDeJogo.swift` | The original macOS-only app this project was rewritten from |

## License

[MIT](LICENSE)
