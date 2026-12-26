'use strict';
// Checks that the generated fake Steam installation is read correctly by the
// real parsers. Standalone: node test/fixture.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fixture = require('./fixture');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playmarco-fixture-'));
process.on('exit', () => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
});

const info = fixture.makeFixture(dir);
// The Steam root is read once, when the module is first required.
process.env.METAS_STEAM_DIR = info.root;
const steam = require('../src/core/steam');

const { ACCOUNT, ACCOUNT2, APP } = fixture;

// Compares only the listed fields, so rows may gain new ones without breaking this.
const has = (row, expected) => {
  for (const [key, value] of Object.entries(expected)) {
    assert.deepStrictEqual(row[key], value, `${row.id}.${key}`);
  }
};

assert.strictEqual(steam.root, fs.realpathSync(info.root), 'steam root is the fixture');

// ---- accounts ----
assert.deepStrictEqual(
  steam.accountIDs().sort((a, b) => a - b),
  [ACCOUNT, ACCOUNT2]
);
assert.strictEqual(fixture.STEAM_ID, '76561198083722517');

// ---- playtimes ----
const seconds = (table) =>
  Object.fromEntries(Object.entries(table).map(([id, p]) => [id, p.minutes * 60]));
assert.deepStrictEqual(steam.times(ACCOUNT), seconds(fixture.PLAYTIMES));
assert.deepStrictEqual(steam.times(ACCOUNT2), seconds(fixture.PLAYTIMES2));
assert.strictEqual(steam.times(ACCOUNT)[APP], 754 * 60);
assert.deepStrictEqual(steam.times(999), {});

const config = fs.readFileSync(info.files.localconfig, 'utf8');
const lastPlayed = (id) => {
  const m = config.match(new RegExp(`"${id}"\\n\\t+\\{\\n\\t+"LastPlayed"\\t\\t"(\\d+)"`));
  assert.ok(m, `LastPlayed of ${id}`);
  return Number(m[1]);
};
const nowSeconds = Math.floor(info.now / 1000);
assert.strictEqual(nowSeconds - lastPlayed(1000), 86400);
assert.strictEqual(nowSeconds - lastPlayed(1010), 20 * 86400);

// ---- catalog ----
const all = steam.allApps();
assert.strictEqual(all.size, fixture.APPS.length);
for (const app of fixture.APPS) {
  assert.deepStrictEqual(all.get(app.id), { name: app.name, type: app.type });
}

const catalog = steam.catalog();
const listed = fixture.APPS.filter((a) => a.group);
assert.strictEqual(catalog.length, listed.length);
for (const app of listed) {
  const row = catalog.find((g) => g.id === app.id);
  assert.ok(row, `${app.name} is listed`);
  assert.strictEqual(row.name, app.name);
  assert.strictEqual(row.type, app.group);
}
assert.ok(!catalog.some((g) => g.id === fixture.DLC_APP), 'dlc is not listed');
const groups = (type) => catalog.filter((g) => g.type === type).map((g) => g.id);
assert.deepStrictEqual(groups('demo'), [1080]);
assert.deepStrictEqual(groups('mod'), [1090]);
assert.deepStrictEqual(groups('other'), [1100]);
assert.strictEqual(groups('game').length, 8);

// Alphabetical, accent- and case-insensitive, numbers in numeric order.
const order = catalog.map((g) => g.name);
assert.ok(order.indexOf('Portal Fixture 2') < order.indexOf('Portal Fixture 10'));
assert.ok(order.indexOf('alpha protocol zero') < order.indexOf('Café Racer™ II'));

// ---- search ----
const accented = catalog.find((g) => g.id === fixture.ACCENTED_APP);
assert.ok(steam.matches(accented, steam.normalize('CAFE racer')));
assert.ok(steam.matches(accented, steam.normalize('café')));
assert.ok(steam.matches(accented, String(fixture.ACCENTED_APP)));
assert.ok(steam.matches(accented, ''));
assert.ok(!steam.matches(accented, steam.normalize('portal')));
const hits = (text) => catalog.filter((g) => steam.matches(g, steam.normalize(text))).map((g) => g.id);
assert.deepStrictEqual(hits('acao & aventura'), [1030]);
assert.deepStrictEqual(hits('uber'), [1070]);

// ---- achievements ----
const awards = steam.localAwards(APP, ACCOUNT, 'en');
assert.ok(Array.isArray(awards));
assert.strictEqual(awards.length, 6);
fixture.ACHIEVEMENTS.forEach((a, i) => {
  has(awards[i], {
    id: a.id,
    title: a.title.english,
    detail: a.detail.english,
    icon: a.icon,
    iconGray: a.iconGray,
    unlockTime: a.unlockTime,
    earned: a.earned,
    protected: a.protected,
    hidden: a.hidden,
  });
  assert.match(a.icon, /^[0-9a-f]{40}\.jpg$/);
});
assert.deepStrictEqual(awards.filter((a) => a.earned).map((a) => a.id), ['ACH_FIRST_STEPS', 'ACH_TEN_WINS']);
assert.deepStrictEqual(awards.filter((a) => a.protected).map((a) => a.id), ['ACH_SERVER_GRANTED']);
assert.deepStrictEqual(awards.filter((a) => a.hidden).map((a) => a.id), ['ACH_SECRET_ROOM']);
assert.ok(awards.filter((a) => a.earned).every((a) => a.unlockTime > 0));
assert.ok(awards.filter((a) => !a.earned).every((a) => a.unlockTime === 0));

const premios = steam.localAwards(APP, ACCOUNT, 'pt-BR');
assert.deepStrictEqual(premios.map((a) => a.title), fixture.ACHIEVEMENTS.map((a) => a.title.brazilian));
assert.deepStrictEqual(premios.map((a) => a.detail), fixture.ACHIEVEMENTS.map((a) => a.detail.brazilian));
assert.strictEqual(premios[0].title, 'Primeiros Passos');
assert.strictEqual(steam.localAwards(APP, ACCOUNT, 'es')[2].title, 'Diez victorias');

// The second account has no stats file: same schema, nothing earned.
const fresh = steam.localAwards(APP, ACCOUNT2, 'en');
assert.strictEqual(fresh.length, 6);
assert.ok(fresh.every((a) => !a.earned && a.unlockTime === 0));
assert.strictEqual(steam.localAwards(1010, ACCOUNT, 'en'), null);

// ---- stats ----
const stats = steam.localStats(APP, ACCOUNT, 'en');
assert.strictEqual(stats.length, 3);
[
  {
    id: 'stat_kills',
    title: 'Enemies defeated',
    kind: 'int',
    value: 17,
    min: 0,
    max: 50,
    maxChange: null,
    incrementOnly: true,
    protected: false,
  },
  {
    id: 'stat_distance',
    title: 'stat_distance',
    kind: 'float',
    value: 12.5,
    min: 0,
    max: 1000.5,
    maxChange: null,
    incrementOnly: false,
    protected: false,
  },
  {
    id: 'stat_rank',
    title: 'stat_rank',
    kind: 'int',
    value: 3,
    min: null,
    max: null,
    maxChange: null,
    incrementOnly: false,
    protected: true,
  },
].forEach((expected, i) => has(stats[i], expected));
assert.deepStrictEqual(stats.map((s) => s.id), fixture.STATS.map((s) => s.id));
// Without a user file the values fall back to the schema default.
assert.deepStrictEqual(steam.localStats(APP, ACCOUNT2, 'en').map((s) => s.value), [0, 1.5, 0]);
// The stat behind the progress achievement exists and shares its range.
const progress = fixture.ACHIEVEMENTS.find((a) => a.progress).progress;
assert.strictEqual(stats.find((s) => s.id === progress.stat).max, progress.max);

assert.strictEqual(steam.hasStats(APP, ACCOUNT), true);
assert.strictEqual(steam.hasStats(APP, ACCOUNT2), false);
assert.strictEqual(steam.hasStats(1010, ACCOUNT), false);

// ---- covers ----
for (const id of fixture.COVER_APPS) {
  const cover = steam.coverFile(id);
  assert.strictEqual(
    cover,
    path.join(steam.root, 'appcache', 'librarycache', String(id), 'library_600x900.jpg')
  );
  const jpeg = fs.readFileSync(cover);
  assert.deepStrictEqual([jpeg[0], jpeg[1]], [0xff, 0xd8], 'JPEG start marker');
}
assert.strictEqual(steam.coverFile(1020), null);

// ---- files the app does not parse yet (accounts, collections) ----
const users = fs.readFileSync(info.files.loginusers, 'utf8');
assert.ok(users.startsWith('"users"\n{\n\t"76561198083722517"\n\t{\n\t\t"AccountName"\t\t"fixture"\n'));
assert.ok(users.includes('\t\t"PersonaName"\t\t"Fixture Player"\n\t\t"MostRecent"\t\t"1"\n'));
assert.ok(users.includes(`\t"${fixture.STEAM_ID2}"\n\t{\n`));
assert.ok(users.includes('"MostRecent"\t\t"0"'));

const cloud = JSON.parse(fs.readFileSync(info.files.cloudStorage, 'utf8'));
assert.ok(Array.isArray(cloud) && cloud.every((e) => Array.isArray(e) && e.length === 2 && e[0] === e[1].key));
const entry = (key) => new Map(cloud).get(key);
const favorite = entry('user-collections.favorite');
assert.strictEqual(favorite.version, '1');
assert.strictEqual(typeof favorite.timestamp, 'number');
assert.deepStrictEqual(JSON.parse(favorite.value), {
  id: 'favorite',
  name: 'Favorites',
  added: fixture.FAVORITES,
  removed: [],
});
assert.deepStrictEqual(JSON.parse(entry('user-collections.uc-abc123').value), {
  id: 'uc-abc123',
  name: 'Co-op',
  added: [1000, 1020, 1070],
  removed: [],
});
const deleted = entry(fixture.DELETED_COLLECTION_KEY);
assert.strictEqual(deleted.is_deleted, true);
assert.ok(!('value' in deleted));
assert.ok(cloud.some(([key]) => !key.startsWith('user-collections.')));

console.log('fixture OK');
