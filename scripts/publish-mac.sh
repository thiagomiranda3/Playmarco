#!/bin/bash
# Fallback for when GitHub has no macOS runner available: build the macOS
# packages on this Mac and attach them to an existing release.
#   scripts/publish-mac.sh v1.2.3
set -euo pipefail
tag="${1:?usage: scripts/publish-mac.sh vX.Y.Z}"
cd "$(dirname "$0")/.."
version="$(node -p "require('./package.json').version")"
if [ "v$version" != "$tag" ]; then
  echo "package.json is at $version, which does not match $tag" >&2
  exit 1
fi
rm -rf dist
npx electron-builder --mac --publish never
gh release upload "$tag" dist/*.dmg dist/*-mac-*.zip --clobber
