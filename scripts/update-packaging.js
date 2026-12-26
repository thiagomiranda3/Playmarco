#!/usr/bin/env node
// Refresh the package manifests under packaging/ for a release.
//
//   node scripts/update-packaging.js <version> [--from-dist | --from-release] [--dist-dir <path>]
//
// Computes the sha256 of each release asset and rewrites version, URLs and
// checksums in the Homebrew cask, the winget manifests, the AUR PKGBUILD and
// the Flatpak manifest. Running it twice with the same input changes nothing.
//
//   --from-dist     hash the packages in ./dist (or --dist-dir) and the icon
//                   and LICENSE of this working tree
//   --from-release  download the packages, icon and LICENSE of tag v<version>
//                   from GitHub and hash those
//
// With neither flag, ./dist is used when it holds every package of that
// version, otherwise the release is downloaded.
//
// Nothing is published: this only edits files in packaging/.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPO = 'thiagomiranda3/Playmarco';
const ROOT = path.join(__dirname, '..');
const PACKAGING = path.join(ROOT, 'packaging');

function fail(message) {
  console.error(`update-packaging: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = { version: null, mode: null, distDir: path.join(ROOT, 'dist') };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--from-dist' || arg === '--from-release') {
      if (options.mode && options.mode !== arg) fail('use only one of --from-dist and --from-release');
      options.mode = arg;
    } else if (arg === '--dist-dir') {
      if (!argv[i + 1]) fail('--dist-dir needs a path');
      options.distDir = path.resolve(argv[++i]);
    } else if (arg.startsWith('-')) {
      fail(`unknown option ${arg}`);
    } else if (options.version === null) {
      options.version = arg.replace(/^v/, '');
    } else {
      fail(`unexpected argument ${arg}`);
    }
  }
  if (!options.version) {
    fail('usage: node scripts/update-packaging.js <version> [--from-dist | --from-release] [--dist-dir <path>]');
  }
  // pkgver in a PKGBUILD cannot hold a hyphen, so pre-release suffixes are refused.
  if (!/^\d+\.\d+\.\d+$/.test(options.version)) {
    fail(`version must look like 1.2.3, got "${options.version}"`);
  }
  return options;
}

function assetNames(version) {
  return {
    macArm: `Playmarco-${version}-mac-arm64.dmg`,
    macIntel: `Playmarco-${version}-mac-x64.dmg`,
    tarball: `Playmarco-${version}-linux-x64.tar.gz`,
    winSetup: `Playmarco-${version}-win-x64-setup.exe`,
  };
}

function sha256OfFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

async function sha256OfUrl(url) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`${url} answered ${response.status} ${response.statusText}`);
  }
  const hash = crypto.createHash('sha256');
  for await (const chunk of response.body) hash.update(chunk);
  return hash.digest('hex');
}

async function hashesFromDist(version, distDir) {
  const names = assetNames(version);
  const files = {
    icon: path.join(ROOT, 'build', 'icon.png'),
    license: path.join(ROOT, 'LICENSE'),
  };
  for (const [key, name] of Object.entries(names)) files[key] = path.join(distDir, name);
  const missing = Object.values(files).filter((file) => !fs.existsSync(file));
  if (missing.length) fail(`missing files:\n  ${missing.join('\n  ')}`);
  const hashes = {};
  for (const [key, file] of Object.entries(files)) hashes[key] = await sha256OfFile(file);
  console.log('note: icon and LICENSE were hashed from this working tree; they must be the');
  console.log(`      same files as in tag v${version}, or use --from-release once it is published.`);
  return hashes;
}

async function hashesFromRelease(version) {
  const names = assetNames(version);
  const raw = `https://raw.githubusercontent.com/${REPO}/v${version}`;
  const urls = { icon: `${raw}/build/icon.png`, license: `${raw}/LICENSE` };
  for (const [key, name] of Object.entries(names)) {
    urls[key] = `https://github.com/${REPO}/releases/download/v${version}/${name}`;
  }
  const hashes = {};
  for (const [key, url] of Object.entries(urls)) {
    console.log(`downloading ${url}`);
    try {
      hashes[key] = await sha256OfUrl(url);
    } catch (error) {
      fail(`could not download ${url}: ${error.message}`);
    }
  }
  return hashes;
}

// Applies replacements to one manifest. Every pattern has to match exactly the
// expected number of times, so a manifest that drifted from what this script
// understands is reported instead of being left half-updated.
function rewrite(relativePath, replacements) {
  const file = path.join(PACKAGING, relativePath);
  const before = fs.readFileSync(file, 'utf8');
  let text = before;
  for (const [pattern, replacement, expected = 1] of replacements) {
    const found = (text.match(pattern) || []).length;
    if (found !== expected) {
      fail(`${relativePath}: expected ${expected} match(es) of ${pattern}, found ${found}`);
    }
    text = text.replace(pattern, replacement);
  }
  if (text !== before) fs.writeFileSync(file, text);
  console.log(`${text !== before ? 'updated  ' : 'unchanged'} packaging/${relativePath}`);
}

const SHA = '[0-9a-fA-F]{64}';
const today = () => new Date().toISOString().slice(0, 10);

function updateManifests(version, hashes) {
  const names = assetNames(version);
  const download = `https://github.com/${REPO}/releases/download/v${version}`;
  const raw = `https://raw.githubusercontent.com/${REPO}/v${version}`;

  rewrite('homebrew/playmarco.rb', [
    [/^( *version +")[^"]+(")/gm, `$1${version}$2`],
    [new RegExp(`(\\barm: +")${SHA}(")`, 'g'), `$1${hashes.macArm}$2`],
    [new RegExp(`(\\bintel: +")${SHA}(")`, 'g'), `$1${hashes.macIntel}$2`],
  ]);

  const packageVersion = [/^(PackageVersion: ).*$/gm, `$1${version}`];
  rewrite('winget/ThiagoMiranda.Playmarco.yaml', [packageVersion]);
  rewrite('winget/ThiagoMiranda.Playmarco.installer.yaml', [
    packageVersion,
    [/^( *InstallerUrl: ).*$/gm, `$1${download}/${names.winSetup}`],
    [/^( *InstallerSha256: ).*$/gm, `$1${hashes.winSetup.toUpperCase()}`],
  ]);
  rewrite('winget/ThiagoMiranda.Playmarco.locale.en-US.yaml', [
    packageVersion,
    [/^(ReleaseNotesUrl: ).*$/gm, `$1https://github.com/${REPO}/releases/tag/v${version}`],
  ]);

  const desktopHash = crypto
    .createHash('sha256')
    .update(fs.readFileSync(path.join(PACKAGING, 'aur', 'playmarco.desktop')))
    .digest('hex');
  const pkgbuild = fs.readFileSync(path.join(PACKAGING, 'aur', 'PKGBUILD'), 'utf8');
  const sameVersion = new RegExp(`^pkgver=${version.replace(/\./g, '\\.')}$`, 'm').test(pkgbuild);
  const sum = (label, hash) => [new RegExp(`'${SHA}'( +# ${label})$`, 'gm'), `'${hash}'$1`];
  rewrite('aur/PKGBUILD', [
    [/^pkgver=.*$/gm, `pkgver=${version}`],
    // A new version starts again at pkgrel 1; a re-run keeps a pkgrel bumped by hand.
    [/^pkgrel=.*$/gm, (line) => (sameVersion ? line : 'pkgrel=1')],
    sum('tarball', hashes.tarball),
    sum('icon', hashes.icon),
    sum('license', hashes.license),
    sum('desktop', desktopHash),
  ]);

  const yamlSum = (label, hash) => [new RegExp(`(sha256: )${SHA}( +# ${label})$`, 'gm'), `$1${hash}$2`];
  rewrite('flatpak/io.github.thiagomiranda3.Playmarco.yml', [
    [/^( *url: )\S*-linux-x64\.tar\.gz$/gm, `$1${download}/${names.tarball}`],
    [/^( *url: )\S*\/build\/icon\.png$/gm, `$1${raw}/build/icon.png`],
    yamlSum('tarball', hashes.tarball),
    yamlSum('icon', hashes.icon),
  ]);

  // The newest release sits first in <releases>. A re-run for the same version
  // leaves its date alone; a new version is added above the older ones.
  const metainfo = 'flatpak/io.github.thiagomiranda3.Playmarco.metainfo.xml';
  const xml = fs.readFileSync(path.join(PACKAGING, metainfo), 'utf8');
  if (xml.includes(`<release version="${version}"`)) {
    console.log(`unchanged packaging/${metainfo}`);
  } else {
    rewrite(metainfo, [
      [/^( *)<releases>\n/gm, `$1<releases>\n$1  <release version="${version}" date="${today()}"/>\n`],
    ]);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  let mode = options.mode;
  if (!mode) {
    const complete = Object.values(assetNames(options.version)).every((name) =>
      fs.existsSync(path.join(options.distDir, name)));
    mode = complete ? '--from-dist' : '--from-release';
    console.log(`${options.distDir} ${complete ? 'has' : 'does not have'} every ${options.version} package, using ${mode}`);
  }
  const hashes = mode === '--from-dist'
    ? await hashesFromDist(options.version, options.distDir)
    : await hashesFromRelease(options.version);
  updateManifests(options.version, hashes);
  console.log('\nNothing was published. See packaging/README.md for the manual steps.');
}

main().catch((error) => fail(error.stack || String(error)));
