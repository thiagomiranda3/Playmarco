# Packaging

Manifests that let Playmarco be installed with one command through each platform's package
manager. They all repackage the files attached to a
[GitHub release](https://github.com/thiagomiranda3/Playmarco/releases); none of them builds from
source.

**Nothing here is published automatically.** The release workflow does not read this folder.
Until the maintainer completes the manual steps below for a package manager, its install command
does not work.

| Folder | What it is | Install command once published |
| --- | --- | --- |
| `homebrew/playmarco.rb` | Homebrew Cask for macOS (Apple Silicon and Intel `.dmg`) | `brew install --cask thiagomiranda3/playmarco/playmarco` |
| `winget/` | Windows Package Manager manifests (version, installer, default locale) for the NSIS installer | `winget install ThiagoMiranda.Playmarco` |
| `aur/` | Arch Linux `playmarco-bin` package built from the Linux `.tar.gz` | `yay -S playmarco-bin` (or `paru -S playmarco-bin`) |
| `flatpak/` | Flatpak manifest, desktop entry and AppStream metadata, built from the Linux `.tar.gz` | `flatpak install flathub io.github.thiagomiranda3.Playmarco` |

## Refreshing the manifests for a release

The committed files carry version `2.0.0` and all-zero checksums as placeholders. After a release
is published, run:

```sh
node scripts/update-packaging.js 2.0.0 --from-release
```

This downloads the release packages (plus the icon and `LICENSE` at tag `v2.0.0`), computes their
sha256 and rewrites version, URLs and checksums in every manifest in place. Use `--from-dist` to
hash the packages in `./dist` instead of downloading them; that needs the macOS, Linux and Windows
packages of that version to all be there. With neither flag the script picks `--from-dist` when
`./dist` is complete and `--from-release` otherwise. Running it again with the same input changes
nothing.

Commit the result, then publish each package manager by hand as described below.

## Publishing steps

### Homebrew

1. Once: create a public GitHub repository named `thiagomiranda3/homebrew-playmarco`.
2. Copy `homebrew/playmarco.rb` to `Casks/playmarco.rb` in that repository, commit and push.
3. Check it: `brew install --cask thiagomiranda3/playmarco/playmarco`.
4. For each new release, copy the refreshed file again and push.

The app is ad-hoc signed and not notarized, so the cask prints a caveat explaining how to clear
the quarantine attribute (`xattr -dr com.apple.quarantine /Applications/Playmarco.app`). For the
same reason it would not be accepted into the official `homebrew/cask` repository; a personal tap
is the only option until the app is notarized.

### winget

1. Fork [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs).
2. Copy the three files from `winget/` into `manifests/t/ThiagoMiranda/Playmarco/<version>/` in
   the fork, keeping their names.
3. On Windows, check them: `winget validate --manifest <that folder>` and
   `winget install --manifest <that folder>` (local manifests must be enabled first with
   `winget settings --enable LocalManifestFiles` from an administrator terminal).
4. Open a pull request against `microsoft/winget-pkgs` and wait for the automated validation and
   a moderator review. The installer is not code-signed, so validation may flag it (SmartScreen).
5. For each new release, repeat with a new `<version>` folder.

### AUR

1. Once: create an account on <https://aur.archlinux.org> and add an SSH public key to it.
2. Once: `git clone ssh://aur@aur.archlinux.org/playmarco-bin.git` (cloning a name that does not
   exist yet creates the package on first push).
3. Copy `aur/PKGBUILD` and `aur/playmarco.desktop` into the clone.
4. On Arch Linux, in the clone: `makepkg -si` to build and try it, then
   `makepkg --printsrcinfo > .SRCINFO`.
5. `git add PKGBUILD playmarco.desktop .SRCINFO`, commit and `git push` (the AUR branch is
   `master`).
6. For each new release, repeat steps 3 to 5.

### Flatpak / Flathub

1. On Linux, build and try it locally from the `flatpak/` folder:
   ```sh
   flatpak install flathub org.freedesktop.Platform//24.08 org.freedesktop.Sdk//24.08 org.electronjs.Electron2.BaseApp//24.08
   flatpak-builder --user --install --force-clean build-dir io.github.thiagomiranda3.Playmarco.yml
   flatpak run io.github.thiagomiranda3.Playmarco
   ```
2. Confirm it really works against a running Steam client. The sandbox is given access to the
   host Steam folders, but talking to the Steam client from inside a sandbox may not work fully;
   if playtime sessions or achievement changes fail there, do not submit it.
3. Follow the [Flathub submission guide](https://docs.flathub.org/docs/for-app-authors/submission):
   fork [flathub/flathub](https://github.com/flathub/flathub), create a branch from `new-pr`, add
   the three files from `flatpak/` plus a `flathub.json` containing
   `{"only-arches": ["x86_64"]}`, and open a pull request against the `new-pr` branch.
4. Expect review questions: Flathub prefers apps built from source, and reviewers look closely at
   broad `--filesystem` permissions.
5. After acceptance Flathub creates `flathub/io.github.thiagomiranda3.Playmarco`; each new release
   is a pull request there with the refreshed files.
