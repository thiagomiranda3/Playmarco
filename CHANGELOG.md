# Changelog

All notable changes to Playmarco are documented here. Each release on GitHub uses
the matching section of this file as its notes.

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
