'use strict';
// Builds a small fake Steam installation on disk, so the parsers in
// src/core/steam.js (and the UI on top of them) can be exercised on machines
// that have no Steam. Only Node built-ins; every path goes through path.join.
//
//   const { makeFixture } = require('./fixture');
//   const info = makeFixture(dir);
//   process.env.METAS_STEAM_DIR = info.root;   // before requiring src/core/steam
const fs = require('fs');
const path = require('path');

const ACCOUNT = 123456789;
const ACCOUNT2 = 222222222;
const STEAM_ID_BASE = 76561197960265728n;
const STEAM_ID = String(STEAM_ID_BASE + BigInt(ACCOUNT));
const STEAM_ID2 = String(STEAM_ID_BASE + BigInt(ACCOUNT2));

// The one game that has a stats schema and a per-user stats file.
const APP = 1000;

// `group` is what catalog() reports (TYPE_GROUPS in steam.js); null = not listed.
const APPS = [
  { id: 1000, name: 'Half-Fixture', type: 'game', group: 'game' },
  { id: 1010, name: 'Café Racer™ II', type: 'game', group: 'game' },
  { id: 1020, name: 'Zeta Squadron', type: 'game', group: 'game' },
  { id: 1030, name: 'Ação & Aventura: Edição Única', type: 'game', group: 'game' },
  { id: 1040, name: 'alpha protocol zero', type: 'game', group: 'game' },
  { id: 1050, name: 'Portal Fixture 10', type: 'game', group: 'game' },
  { id: 1060, name: 'Portal Fixture 2', type: 'game', group: 'game' },
  { id: 1070, name: 'Über Strategy', type: 'game', group: 'game' },
  { id: 1080, name: 'Half-Fixture Demo', type: 'demo', group: 'demo' },
  { id: 1090, name: 'Fixture Mod: Reloaded', type: 'mod', group: 'mod' },
  { id: 1100, name: 'Fixture Dedicated Server', type: 'tool', group: 'other' },
  { id: 1110, name: 'Half-Fixture - Soundtrack DLC', type: 'dlc', group: null },
];

const DLC_APP = 1110;
const ACCENTED_APP = 1010;

// Minutes, as Steam stores them. `lastPlayedDaysAgo` is relative to Date.now().
const PLAYTIMES = {
  1000: { minutes: 754, twoWeeks: 120, lastPlayedDaysAgo: 1 },
  1010: { minutes: 3600, twoWeeks: 0, lastPlayedDaysAgo: 20 },
  1020: { minutes: 15, twoWeeks: 0, lastPlayedDaysAgo: 200 },
  1080: { minutes: 42, twoWeeks: 42, lastPlayedDaysAgo: 5 },
};
const PLAYTIMES2 = {
  1000: { minutes: 90, twoWeeks: 0, lastPlayedDaysAgo: 400 },
};

// Numbered entries of the stats schema.
const ACHIEVEMENTS_ENTRY = '1';
const EARNED_MASK = 0b000101; // bits 0 and 2
const PROGRESS_MAX = 50;

const hex40 = (n) => n.toString(16).padStart(2, '0').repeat(20);

const ACHIEVEMENTS = [
  {
    bit: 0,
    id: 'ACH_FIRST_STEPS',
    title: { english: 'First Steps', brazilian: 'Primeiros Passos', spanish: 'Primeros pasos' },
    detail: {
      english: 'Finish the tutorial.',
      brazilian: 'Conclua o tutorial.',
      spanish: 'Completa el tutorial.',
    },
    earned: true,
    unlockTime: 1700000000,
  },
  {
    bit: 1,
    id: 'ACH_SECRET_ROOM',
    title: { english: 'Behind the Wall', brazilian: 'Atrás da Parede', spanish: 'Tras la pared' },
    detail: {
      english: 'Find the secret room.',
      brazilian: 'Encontre a sala secreta.',
      spanish: 'Encuentra la sala secreta.',
    },
    hidden: true,
  },
  {
    bit: 2,
    id: 'ACH_TEN_WINS',
    title: { english: 'Ten Wins', brazilian: 'Dez Vitórias', spanish: 'Diez victorias' },
    detail: {
      english: 'Win ten matches.',
      brazilian: 'Vença dez partidas.',
      spanish: 'Gana diez partidas.',
    },
    earned: true,
    unlockTime: 1700086400,
  },
  {
    bit: 3,
    id: 'ACH_SERVER_GRANTED',
    title: { english: 'Tournament Winner', brazilian: 'Campeão do Torneio', spanish: 'Campeón del torneo' },
    detail: {
      english: 'Granted by the game server.',
      brazilian: 'Concedida pelo servidor do jogo.',
      spanish: 'Otorgado por el servidor del juego.',
    },
    protected: true,
  },
  {
    bit: 4,
    id: 'ACH_FIFTY_KILLS',
    title: { english: 'Fifty Down', brazilian: 'Cinquenta Abatidos', spanish: 'Cincuenta menos' },
    detail: {
      english: 'Defeat 50 enemies.',
      brazilian: 'Derrote 50 inimigos.',
      spanish: 'Derrota a 50 enemigos.',
    },
    progress: { stat: 'stat_kills', min: 0, max: PROGRESS_MAX },
  },
  {
    bit: 5,
    id: 'ACH_FINALE',
    title: { english: 'The End', brazilian: 'O Fim', spanish: 'El fin' },
    detail: {
      english: 'Finish the game.',
      brazilian: 'Termine o jogo.',
      spanish: 'Termina el juego.',
    },
  },
].map((a) => ({
  hidden: false,
  protected: false,
  earned: false,
  unlockTime: 0,
  progress: null,
  icon: hex40(0xa0 + a.bit) + '.jpg',
  iconGray: hex40(0xb0 + a.bit) + '.jpg',
  ...a,
}));

// `entry` is the numbered key in both the schema and the user file.
const STATS = [
  {
    entry: '2',
    id: 'stat_kills',
    title: 'Enemies defeated',
    kind: 'int',
    value: 17,
    min: 0,
    max: PROGRESS_MAX,
    incrementOnly: true,
    protected: false,
  },
  {
    entry: '3',
    id: 'stat_distance',
    title: 'stat_distance', // no display name: the parser falls back to the id
    kind: 'float',
    value: 12.5,
    min: 0,
    max: 1000.5,
    default: 1.5,
    incrementOnly: false,
    protected: false,
  },
  {
    entry: '4',
    id: 'stat_rank',
    title: 'stat_rank',
    kind: 'int',
    value: 3,
    min: null,
    max: null,
    incrementOnly: false,
    protected: true,
  },
];

const FAVORITES = [1000, 1010];
const COLLECTIONS = [
  { id: 'favorite', key: 'user-collections.favorite', name: 'Favorites', apps: FAVORITES },
  { id: 'uc-abc123', key: 'user-collections.uc-abc123', name: 'Co-op', apps: [1000, 1020, 1070] },
];
const DELETED_COLLECTION_KEY = 'user-collections.uc-deleted99';

const COVER_APPS = [1000, 1010];

// Smallest practical JPEG: 1x1 pixel, greyscale.
const TINY_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////' +
  '//////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgB' +
  'AQABPxA=';

// ---- writers ----

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
}

// Text VDF the way Steam lays it out: tabs, key on one line, "{" on the next.
// `tree` is a list of [key, value]; a value that is a list opens a block.
function textVDF(tree, depth = 0) {
  const tab = '\t'.repeat(depth);
  let out = '';
  for (const [key, value] of tree) {
    if (Array.isArray(value)) {
      out += `${tab}"${key}"\n${tab}{\n${textVDF(value, depth + 1)}${tab}}\n`;
    } else {
      out += `${tab}"${key}"\t\t"${value}"\n`;
    }
  }
  return out;
}

const int = (n) => ({ int: n });
const float = (n) => ({ float: n });

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

function f32(n) {
  const b = Buffer.alloc(4);
  b.writeFloatLE(n, 0);
  return b;
}

const cstr = (s) => Buffer.concat([Buffer.from(String(s), 'utf8'), Buffer.from([0])]);

// Binary KV body. `key` encodes a key: a NUL-terminated string in the stats
// files, a uint32 index into the key table in appinfo. Values: list = node (0),
// string (1), int(n) = int32 (2), float(n) = float32 (3). Every node ends with 8.
function binaryKV(tree, key) {
  const parts = [];
  for (const [k, value] of tree) {
    if (Array.isArray(value)) {
      parts.push(Buffer.from([0]), key(k), binaryKV(value, key));
    } else if (typeof value === 'string') {
      parts.push(Buffer.from([1]), key(k), cstr(value));
    } else if (value && 'int' in value) {
      parts.push(Buffer.from([2]), key(k), u32(value.int));
    } else if (value && 'float' in value) {
      parts.push(Buffer.from([3]), key(k), f32(value.float));
    } else {
      throw new Error(`unsupported value for "${k}"`);
    }
  }
  parts.push(Buffer.from([8]));
  return Buffer.concat(parts);
}

// appcache/appinfo/appinfo_NN.vdf, the sharded format read by readShard():
//   0  magic 0x0756442a        20 entry-table bytes (80 per app)
//   28 key-table bytes         32 data bytes
//   44 entries | key table (NUL-separated) | data
// Entry: appid +0, data offset +4, data length +8. Record: 20 bytes, then KV.
function appinfoShard(apps) {
  const keys = [];
  const key = (name) => {
    let i = keys.indexOf(name);
    if (i < 0) i = keys.push(name) - 1;
    return u32(i);
  };
  const records = apps.map((app) =>
    Buffer.concat([
      Buffer.alloc(20),
      binaryKV([['appinfo', [['common', [['name', app.name], ['type', app.type]]]]]], key),
    ])
  );
  const entries = Buffer.alloc(80 * apps.length);
  let offset = 0;
  records.forEach((record, i) => {
    entries.writeUInt32LE(apps[i].id, i * 80);
    entries.writeUInt32LE(offset, i * 80 + 4);
    entries.writeUInt32LE(record.length, i * 80 + 8);
    offset += record.length;
  });
  const table = Buffer.concat(keys.map(cstr));
  const data = Buffer.concat(records);
  const header = Buffer.alloc(44);
  header.writeUInt32LE(0x0756442a, 0);
  header.writeUInt32LE(1, 4); // universe: public
  header.writeUInt32LE(apps.length, 16);
  header.writeUInt32LE(entries.length, 20);
  header.writeUInt32LE(keys.length, 24);
  header.writeUInt32LE(table.length, 28);
  header.writeUInt32LE(data.length, 32);
  return Buffer.concat([header, entries, table, data]);
}

const languages = (texts) => Object.entries(texts);

function schemaTree() {
  const bits = ACHIEVEMENTS.map((a) => {
    const bit = [
      ['name', a.id],
      [
        'display',
        [
          ['name', languages(a.title)],
          ['desc', languages(a.detail)],
          ['hidden', int(a.hidden ? 1 : 0)],
          ['icon', a.icon],
          ['icon_gray', a.iconGray],
        ],
      ],
    ];
    if (a.protected) bit.push(['permission', int(1)]);
    if (a.progress) {
      bit.push([
        'progress',
        [
          ['min_val', int(a.progress.min)],
          ['max_val', int(a.progress.max)],
          ['value', [['operation', 'statvalue'], ['operand1', a.progress.stat]]],
        ],
      ]);
    }
    return [String(a.bit), bit];
  });
  const [kills, distance, rank] = STATS;
  return [
    [
      String(APP),
      [
        ['gamename', APPS.find((a) => a.id === APP).name],
        ['version', '7'],
        [
          'stats',
          [
            [ACHIEVEMENTS_ENTRY, [['type', 'ACHIEVEMENTS'], ['bits', bits]]],
            [
              kills.entry,
              [
                ['type', 'INT'],
                ['name', kills.id],
                ['min', int(kills.min)],
                ['max', int(kills.max)],
                ['incrementonly', int(1)],
                ['display', [['name', kills.title]]],
              ],
            ],
            [
              distance.entry,
              [
                ['type', 'FLOAT'],
                ['name', distance.id],
                ['min', float(distance.min)],
                ['max', float(distance.max)],
                ['default', float(distance.default)],
              ],
            ],
            [rank.entry, [['type', 'INT'], ['name', rank.id], ['permission', int(2)]]],
          ],
        ],
      ],
    ],
  ];
}

function userStatsTree() {
  const cache = [
    [
      ACHIEVEMENTS_ENTRY,
      [
        ['data', int(EARNED_MASK)],
        [
          'AchievementTimes',
          ACHIEVEMENTS.filter((a) => a.earned).map((a) => [String(a.bit), int(a.unlockTime)]),
        ],
      ],
    ],
  ];
  for (const s of STATS) {
    // A float is stored as its raw float32 bits in an int32 field.
    const raw = s.kind === 'float' ? f32(s.value).readUInt32LE(0) : s.value;
    cache.push([s.entry, [['data', int(raw)]]]);
  }
  return [['cache', cache]];
}

function localconfig(playtimes, now) {
  const apps = Object.entries(playtimes).map(([id, p]) => [
    id,
    [
      ['LastPlayed', Math.floor(now / 1000) - p.lastPlayedDaysAgo * 86400],
      ['Playtime2wks', p.twoWeeks],
      ['Playtime', p.minutes],
    ],
  ]);
  return textVDF([
    ['UserLocalConfigStore', [['Software', [['Valve', [['Steam', [['apps', apps]]]]]]]]],
  ]);
}

function cloudStorage(now) {
  const timestamp = Math.floor(now / 1000) - 3600;
  const entries = COLLECTIONS.map((c) => [
    c.key,
    {
      key: c.key,
      timestamp,
      value: JSON.stringify({ id: c.id, name: c.name, added: c.apps, removed: [] }),
      version: '1',
    },
  ]);
  entries.push(
    [
      DELETED_COLLECTION_KEY,
      { key: DELETED_COLLECTION_KEY, timestamp, is_deleted: true, version: '2' },
    ],
    [
      'showcases-version',
      { key: 'showcases-version', timestamp, value: '3', version: '1' },
    ]
  );
  return JSON.stringify(entries);
}

// Creates the fake installation under `dir` and describes what was written.
// `options.now` (ms) fixes the clock used for the relative timestamps.
function makeFixture(dir, options = {}) {
  const now = options.now == null ? Date.now() : options.now;
  const root = path.resolve(dir);
  const at = (...parts) => path.join(root, ...parts);
  const files = {};

  files.localconfig = write(
    at('userdata', String(ACCOUNT), 'config', 'localconfig.vdf'),
    localconfig(PLAYTIMES, now)
  );
  files.localconfig2 = write(
    at('userdata', String(ACCOUNT2), 'config', 'localconfig.vdf'),
    localconfig(PLAYTIMES2, now)
  );
  files.appinfo = write(at('appcache', 'appinfo', 'appinfo_00.vdf'), appinfoShard(APPS));
  files.schema = write(
    at('appcache', 'stats', `UserGameStatsSchema_${APP}.bin`),
    binaryKV(schemaTree(), cstr)
  );
  files.userStats = write(
    at('appcache', 'stats', `UserGameStats_${ACCOUNT}_${APP}.bin`),
    binaryKV(userStatsTree(), cstr)
  );
  files.loginusers = write(
    at('config', 'loginusers.vdf'),
    textVDF([
      [
        'users',
        [
          [
            STEAM_ID,
            [
              ['AccountName', 'fixture'],
              ['PersonaName', 'Fixture Player'],
              ['MostRecent', '1'],
              ['timestamp', Math.floor(now / 1000) - 600],
            ],
          ],
          [
            STEAM_ID2,
            [
              ['AccountName', 'fixture2'],
              ['PersonaName', 'Second Player'],
              ['MostRecent', '0'],
              ['timestamp', Math.floor(now / 1000) - 30 * 86400],
            ],
          ],
        ],
      ],
    ])
  );
  files.cloudStorage = write(
    at('userdata', String(ACCOUNT), 'config', 'cloudstorage', 'cloud-storage-namespace-1.json'),
    cloudStorage(now)
  );
  files.covers = COVER_APPS.map((id) =>
    write(
      at('appcache', 'librarycache', String(id), 'library_600x900.jpg'),
      Buffer.from(TINY_JPEG_BASE64, 'base64')
    )
  );

  const stamp = (table) =>
    Object.fromEntries(
      Object.entries(table).map(([id, p]) => [
        id,
        {
          ...p,
          seconds: p.minutes * 60,
          lastPlayed: Math.floor(now / 1000) - p.lastPlayedDaysAgo * 86400,
        },
      ])
    );

  return {
    root,
    now,
    account: ACCOUNT,
    account2: ACCOUNT2,
    accounts: [
      { id: ACCOUNT, steamId: STEAM_ID, accountName: 'fixture', personaName: 'Fixture Player', mostRecent: true },
      { id: ACCOUNT2, steamId: STEAM_ID2, accountName: 'fixture2', personaName: 'Second Player', mostRecent: false },
    ],
    apps: APPS,
    statsApp: APP,
    achievements: ACHIEVEMENTS,
    earnedMask: EARNED_MASK,
    stats: STATS,
    playtimes: { [ACCOUNT]: stamp(PLAYTIMES), [ACCOUNT2]: stamp(PLAYTIMES2) },
    collections: COLLECTIONS,
    deletedCollectionKey: DELETED_COLLECTION_KEY,
    coverApps: COVER_APPS,
    files,
  };
}

module.exports = {
  makeFixture,
  ACCOUNT,
  ACCOUNT2,
  STEAM_ID,
  STEAM_ID2,
  APP,
  APPS,
  DLC_APP,
  ACCENTED_APP,
  PLAYTIMES,
  PLAYTIMES2,
  ACHIEVEMENTS,
  ACHIEVEMENTS_ENTRY,
  EARNED_MASK,
  PROGRESS_MAX,
  STATS,
  FAVORITES,
  COLLECTIONS,
  DELETED_COLLECTION_KEY,
  COVER_APPS,
  TINY_JPEG_BASE64,
};
