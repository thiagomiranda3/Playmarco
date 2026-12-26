# Changelog

All notable changes to Playmarco are documented here. Each release on GitHub uses
the matching section of this file as its notes.

## [2.0.0] - 2026-12-26

The big one. Playmarco grows from a goal timer with an achievement tab into a full
companion for your Steam library: a real session queue, gradual unlocks, trading cards,
an overview of your progress, seven languages and a lot of quality-of-life work.

### Playtime
- **Session queue.** Starting a goal now adds it to a queue. Set how many sessions may run at
  once and the rest wait their turn — or turn on rotation to switch games in blocks.
- **Sessions that survive.** If Steam drops, restarts or signs out, sessions wait and reconnect
  instead of giving up. Queued sessions resume when you reopen the app.
- **Schedule.** Run only between the hours you choose, and optionally stop after a number of hours.
- **Smart pause.** Hold everything while you play a real game, on battery, or on a metered
  network (Windows and Linux).
- **Pause all / resume** keeps the queue intact instead of clearing it.
- **Relative goals.** Type `+10` to add ten hours to a game's current time, and apply one goal to
  every selected game in one go.
- **Deadlines.** Give a goal a date and see the hours per day it takes — with a warning when it
  no longer fits.
- **Keep in “recently played”.** A short session before a game falls out of your last two weeks.
- **Profile game.** Pick which running game is started last, so it is the one your profile shows.
- **Suggested targets.** Each goal shows other players' average and median playtime (SteamSpy).
- **Groups and favourites**, plus a filter for the collections you already have in Steam.

### Achievements and statistics
- **Gradual unlock.** Spread unlocks over hours or days at random times instead of all in the
  same second. Order them as listed, most common first, or by a guide you paste. Optionally wait
  until the game has reached a number of hours.
- **Rarity.** Global percentage on every achievement, sorting by it, and a warning on
  achievements almost nobody has, which may be unobtainable.
- **Undo.** Every stored change keeps a backup; one click loads the previous state for review.
- **Export and import.** Save a game's achievements and statistics to a file, or load one as a
  template.
- **Compare with a friend.** See what a public profile has unlocked that you have not
  (needs your free Steam Web API key).
- **Coherent statistics.** Unlocking an achievement tied to a statistic raises that statistic
  with it, so you do not end up with "kill 1000 enemies" unlocked at 3 kills.
- **Query on open** (optional), like Steam Achievement Manager.

### Trading cards
- **New Cards tab.** Sign in on Steam's own page, see which games still have card drops and farm
  them until none are left. Playmarco never sees your password.

### New screens
- **Overview.** Total playtime, games played, achievements earned, perfect games, the games
  closest to 100% and your most played.
- **Activity.** A timeline of everything Playmarco did — sessions, goals reached, stored changes,
  failures — exportable to a file.
- **Settings.** Everything in one place.

### App
- **System tray** with pause, resume and start; closing the window keeps sessions running.
- **Notifications** when a goal is reached, a session fails, cards run out or an update is out.
- **Open at login** and start hidden in the tray.
- **Compact mode.** A small always-on-top window with just the running sessions.
- **Command palette** (`Ctrl/Cmd+K`) and keyboard shortcuts for every common action.
- **Controller navigation and Steam Deck mode.**
- **Light theme and accent colour.**
- **Four more languages:** French, German, Russian and Simplified Chinese, alongside English,
  Portuguese and Spanish.
- **Several Steam accounts** on one computer, with a switcher in Settings.
- **Update check** against GitHub releases.
- **Remote control.** An optional password-protected page on your local network to watch and
  pause sessions from your phone. Off by default.
- **Command line.** `Playmarco --cli` lists games, sets goals, runs them headless and manages
  achievements and statistics; changes need an explicit `--yes`.
- **Import your whole library** from the Steam Web API, for games your local cache does not know.

### Fixed
- Searching for a game with ™ or ® in its name now works without typing the symbol
  ("dark souls remastered" finds "DARK SOULS™: REMASTERED").
- A Steam client that is open but signed out is reported as such, and sessions retry instead of
  being dropped.

### Under the hood
- Tests now run on a generated fake Steam installation, including full trial sessions through the
  queue, on macOS, Linux and Windows.
- The interface itself is tested in CI: the real app is opened and every screen is exercised on
  all three systems.
- Manifests for Homebrew, winget, AUR and Flatpak are included, ready to be submitted.
- The release workflow can sign and notarize packages once certificates are added as secrets.

### Not included
- Detecting achievements that belong to DLC you do not own: Steam's local data does not link
  achievements to DLC.

## [1.1.0] - 2026-12-26

Brings Playmarco to feature parity with Steam Achievement Manager.

### Added
- Lock (remove) achievements you already have, not only unlock new ones.
- **Unlock all**, **Lock all** and **Invert all** for the achievements currently listed.
- Statistics tab: view and edit integer and decimal statistics. Increment-only statistics cannot
  be lowered and protected ones cannot be edited. Editing has to be enabled explicitly.
- Reset all statistics of a game, optionally together with its achievements.
- Unlock date and time on every unlocked achievement.
- Achievement icons and missing game covers are downloaded from Steam's CDN and cached.
- Game list filters: by type (games, demos, mods, tools and apps) and "Owned only".
- Add a game by AppID when it is not in the local list; ownership is checked with Steam first.

### Changed
- The achievements tab now works with pending changes: tick or untick achievements, edit
  statistics, review everything in one confirmation and store it in a single step.
- The "Selection" filter became "Changes" and lists every achievement with a pending change.
- Windows system tools are called by absolute path, and the release workflow only grants write
  access to the job that publishes the release.

## [1.0.0] - 2026-12-26

First public release. Playmarco is a cross-platform rewrite of a macOS-only Swift app.

### Added
- Runs on macOS (Apple Silicon and Intel), Linux and Windows.
- Hours tab: pick games from your local Steam library, set a total playtime goal for each
  and run several sessions at once; every session stops by itself when the goal is reached.
- Achievements tab: browse a game's achievements from the local Steam cache, query Steam for
  the live state and unlock the ones you select after a confirmation step.
- Interface in English, Portuguese (Brazil) and Spanish, switchable at any time.
  Achievement names and descriptions follow the chosen language.
- Goals saved by the original macOS app are imported on first launch.
