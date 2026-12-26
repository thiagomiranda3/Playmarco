# Playmarco

**Playtime goals, achievements, statistics and trading cards for your Steam library — on macOS, Linux and Windows.**

Playmarco reads the Steam installation on your computer, lets you set a total-hours goal for any
game and keeps sessions running until each goal is reached. It also manages achievements and
statistics, farms trading-card drops and shows where your library stands.

![Hours tab: library on the left, playtime goals on the right](docs/screenshots/hours.png)

![Achievements tab: rarity, unlock dates, bulk actions and pending changes](docs/screenshots/achievements.png)

| | |
| --- | --- |
| ![Statistics](docs/screenshots/statistics.png) | ![Overview](docs/screenshots/overview.png) |
| ![Settings](docs/screenshots/settings.png) | ![Light theme](docs/screenshots/light.png) |

## Features

### Playtime
- **Goals** — pick games, type the total hours you want (or `+10` to add to the current time) and
  start. Every session stops by itself at its goal. Apply one goal to many games at once.
- **Queue and rotation** — limit how many sessions run together; the rest wait their turn, or
  rotate in blocks.
- **Schedule** — run only during the hours you choose, and stop after a number of hours.
- **Smart pause** — hold sessions while you play a real game, on battery or on a metered network.
- **Deadlines** — give a goal a date and see how many hours a day it needs.
- **Keep in “recently played”** — a short session every couple of weeks, without inflating totals.
- **Resilient** — sessions reconnect when Steam drops or restarts, and resume when you reopen the app.
- **Groups, favourites and Steam collections** to organise and start sets of games.

### Achievements and statistics
- **Unlock or lock** any achievement, one by one or with *Unlock all*, *Lock all*, *Invert all*.
- **Gradual unlock** — spread unlocks over hours or days at random times, in listed order, most
  common first or following a guide you paste; optionally only after a game reaches some playtime.
- **Rarity** — global percentage for every achievement, sorting by it, and a warning on ones
  almost nobody has.
- **Statistics** — edit integer and decimal statistics; reset everything for a game.
  Statistics that an achievement depends on are adjusted with it.
- **Undo, export and import** — every stored change keeps a backup you can go back to, and a
  game's state can be saved to a file as a template.
- **Compare with a friend** — see which achievements a public profile has that you do not.

### Trading cards
- Sign in on Steam's own page, see which games still have card drops and farm them until they
  run out.

### Everything else
- **Overview** of playtime and completion, and an **activity log** you can export.
- **System tray**, notifications, start at login, compact always-on-top window.
- **Command palette** (`Ctrl/Cmd+K`), keyboard shortcuts and full controller navigation, with a
  Steam Deck mode.
- **Remote control** from your phone on the local network (off by default, password required).
- **Command line** for scripts.
- **Seven languages** — English, Portuguese (Brazil), Spanish, French, German, Russian and
  Simplified Chinese — plus light and dark themes with your own accent colour.
- **Several Steam accounts** on the same computer.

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

Steam must be installed, running and signed in. Manifests for Homebrew, winget, AUR and Flatpak
are in [`packaging/`](packaging/README.md); they are not published to those registries yet.

## Disclaimer

Playmarco is not affiliated with Valve. Idling playtime, farming card drops and changing
achievements or statistics outside a game go against the Steam Subscriber Agreement, and Valve may
restrict accounts that do it. Changes sent to Steam can be permanent. Use it on your own account
and at your own risk.

## Privacy

Playmarco has no server and no telemetry. It talks to the Steam client on your machine and makes
only these outside requests:

| Request | When | What is sent |
| --- | --- | --- |
| Steam CDN | Showing covers and achievement icons | AppID and icon name |
| Steam global achievement percentages | Opening a game's achievements | AppID |
| SteamSpy | Showing other players' playtime (can be turned off) | AppID |
| GitHub | Checking for updates (can be turned off) | Nothing personal |
| Steam Web API | Comparing with a friend, importing your library | Your API key and the SteamID involved |
| steamcommunity.com | Trading cards, after you sign in there yourself | Your own Steam web session |

## Keyboard and controller

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Command palette |
| `Ctrl/Cmd+1`…`6` | Switch tab |
| `Ctrl/Cmd+F` | Search games |
| `Ctrl/Cmd+Enter` | Start every ready goal |
| `Ctrl/Cmd+.` | Pause or resume all sessions |
| `Ctrl/Cmd+Shift+M` | Compact mode |

Controller: D-pad or left stick moves, **A** selects, **B** goes back, **LB/RB** switch tabs,
**Y** opens the command palette.

## Command line

```sh
Playmarco --cli status
Playmarco --cli list "dark souls"
Playmarco --cli goal 335300 +10
Playmarco --cli run                 # runs every ready goal until done
Playmarco --cli achievements 335300 --query
Playmarco --cli unlock 335300 ACHIEVEMENT_02 --yes
```

Without `--yes`, commands that change something only print what they would do. From a source
checkout use `node src/cli.js <command>`.

Other launch options: `--retomar 123,456` starts the goals of those AppIDs, `--oculto` starts in
the tray, `--idioma en` forces a language, `--deck` forces Steam Deck mode.

If Steam is installed somewhere unusual, point Playmarco at it with `METAS_STEAM_DIR` (the Steam
folder) or `METAS_STEAM_API` (full path of `libsteam_api.dylib`, `libsteam_api.so` or
`steam_api64.dll`).

## Build from source

Requires Node.js 22 or newer.

```sh
npm install
npm start          # run the app
npm test           # core tests on a generated fake Steam installation; nothing is sent to Steam
npm run test:ui    # opens the app on the fake installation and walks through every screen
npm run dist       # build packages into dist/
```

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

To ship signed packages, add the certificates as repository secrets (`CSC_LINK`,
`CSC_KEY_PASSWORD`, `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`, and for notarization `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`). Without them the build is unsigned.

## Contributing

Translations are plain JSON files — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Project layout

| Path | Purpose |
| --- | --- |
| `src/core/steam.js` | Finds Steam and reads playtime, the app catalog, collections and the achievement cache |
| `src/core/steamapi.js` | Calls into Steam's native library through `koffi` |
| `src/core/model.js` | Goals, the session queue and the achievements state |
| `src/core/drip.js`, `cards.js`, `web.js`, `remote.js`, `config.js` | Gradual unlock, trading cards, public lookups, remote control, settings |
| `src/child.js` | Helper processes: one per session, one per Steam query |
| `src/cli.js` | Command line |
| `src/main.js`, `src/preload.js`, `src/renderer/` | Window and interface |
| `test/` | Tests and the fake Steam installation generator |
| `packaging/` | Homebrew, winget, AUR and Flatpak manifests |
| `legacy/MetasDeJogo.swift` | The original macOS-only app this project was rewritten from |

## License

[MIT](LICENSE)
