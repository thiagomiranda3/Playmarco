'use strict';
// Leitura da instalação local da Steam: pastas, tempos, catálogo e cache de conquistas.
// Tudo aqui só lê arquivos; funciona igual em macOS, Linux e Windows.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const exists = (p) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

// Ferramentas do Windows pelo caminho absoluto, sem depender do PATH.
function systemTool(name) {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
}

function windowsRegistryPath() {
  for (const key of ['HKCU\\Software\\Valve\\Steam', 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam']) {
    for (const value of ['SteamPath', 'InstallPath']) {
      try {
        const out = execFileSync(systemTool('reg.exe'), ['query', key, '/v', value], {
          encoding: 'utf8',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        const m = out.match(/REG_SZ\s+(.+?)\s*$/m);
        if (m) return path.normalize(m[1]);
      } catch {}
    }
  }
  return null;
}

function rootCandidates() {
  const home = os.homedir();
  const list = [];
  if (process.env.METAS_STEAM_DIR) list.push(process.env.METAS_STEAM_DIR);
  if (process.platform === 'darwin') {
    list.push(path.join(home, 'Library/Application Support/Steam'));
  } else if (process.platform === 'win32') {
    const reg = windowsRegistryPath();
    if (reg) list.push(reg);
    for (const base of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
      if (base) list.push(path.join(base, 'Steam'));
    }
  } else {
    const data = process.env.XDG_DATA_HOME || path.join(home, '.local/share');
    list.push(
      path.join(data, 'Steam'),
      path.join(home, '.steam/steam'),
      path.join(home, '.steam/root'),
      path.join(home, '.steam/debian-installation'),
      path.join(home, '.var/app/com.valvesoftware.Steam/.local/share/Steam'),
      path.join(home, 'snap/steam/common/.local/share/Steam')
    );
  }
  return list;
}

function findRoot() {
  const list = rootCandidates();
  for (const dir of list) {
    if (exists(path.join(dir, 'userdata')) || exists(path.join(dir, 'appcache'))) {
      try {
        return fs.realpathSync(dir);
      } catch {
        return dir;
      }
    }
  }
  return list[0];
}

const root = findRoot();

// Busca limitada por um arquivo dentro de uma pasta, sem seguir links.
function search(dir, name, depth, skip, out) {
  if (out.length >= 40) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.isFile() && e.name.toLowerCase() === name) out.push(path.join(dir, e.name));
  }
  if (depth <= 0) return;
  for (const e of entries) {
    if (e.isDirectory() && !skip.has(e.name.toLowerCase())) {
      search(path.join(dir, e.name), name, depth - 1, skip, out);
    }
  }
}

// Onde procurar a biblioteca da API da Steam, em ordem de preferência.
// O cliente traz a própria cópia; os jogos instalados servem de reserva.
function* apiLibraries() {
  const seen = new Set();
  const once = function* (list) {
    for (const p of list) {
      if (p && !seen.has(p) && exists(p)) {
        seen.add(p);
        yield p;
      }
    }
  };
  if (process.env.METAS_STEAM_API) yield* once([process.env.METAS_STEAM_API]);
  let name;
  if (process.platform === 'darwin') {
    name = 'libsteam_api.dylib';
    yield* once([
      path.join(
        root,
        'Steam.AppBundle/Steam/Contents/MacOS/Frameworks/Steam Helper.app/Contents/MacOS',
        name
      ),
    ]);
  } else if (process.platform === 'win32') {
    name = 'steam_api64.dll';
    yield* once([
      path.join(root, 'bin/cef/cef.win7x64', name),
      path.join(root, 'bin/cef/cef.win64', name),
      path.join(root, 'bin', name),
      path.join(root, name),
    ]);
  } else {
    name = 'libsteam_api.so';
    yield* once([
      path.join(root, 'ubuntu12_64', name),
      path.join(root, 'linux64', name),
      path.join(root, name),
    ]);
  }
  const skip = new Set(['steamapps', 'userdata', 'appcache', 'logs', 'dumps', 'config', 'depotcache']);
  const client = [];
  search(root, name, 6, skip, client);
  yield* once(client);
  const games = [];
  search(path.join(root, 'steamapps/common'), name, 3, new Set(), games);
  yield* once(games);
}

function toID(text) {
  if (!/^\d{1,10}$/.test(String(text))) return null;
  const n = Number(text);
  return n <= 0xffffffff ? n : null;
}

function configPath(id) {
  return path.join(root, 'userdata', String(id), 'config', 'localconfig.vdf');
}

function accountIDs() {
  let names = [];
  try {
    names = fs.readdirSync(path.join(root, 'userdata'));
  } catch {}
  return names
    .map(toID)
    .filter((id) => id !== null && exists(configPath(id)));
}

// Tempo de jogo (segundos) e último uso (segundos Unix) por AppID.
function playInfo(user) {
  const info = { times: {}, last: {} };
  let source;
  try {
    source = fs.readFileSync(configPath(user), 'utf8');
  } catch {
    return info;
  }
  const stack = [];
  let pending = '';
  for (const line of source.split(/\r\n|\r|\n/)) {
    const row = line.trim();
    if (row === '{') {
      stack.push(pending);
      pending = '';
      continue;
    }
    if (row === '}') {
      stack.pop();
      continue;
    }
    const parts = row.split('"');
    if (parts.length < 3) continue;
    pending = parts[1];
    if ((pending !== 'Playtime' && pending !== 'LastPlayed') || parts.length < 5 || stack.length < 2) continue;
    if (stack[stack.length - 2].toLowerCase() !== 'apps') continue;
    const id = toID(stack[stack.length - 1]);
    if (id === null || !/^\d+$/.test(parts[3])) continue;
    const n = Number(parts[3]);
    if (pending === 'LastPlayed') info.last[id] = n;
    else if (n < 100000000) info.times[id] = n * 60;
  }
  return info;
}

// Tempo de jogo, em segundos, por AppID.
function times(user) {
  return playInfo(user).times;
}

const ID64_BASE = 76561197960265728n;

// Contas com dados neste computador: nome exibido e qual entrou por último.
function accounts() {
  const names = new Map();
  try {
    const text = fs.readFileSync(path.join(root, 'config', 'loginusers.vdf'), 'utf8');
    let current = null;
    for (const line of text.split(/\r\n|\r|\n/)) {
      const parts = line.trim().split('"');
      if (parts.length === 3 && /^\d{17}$/.test(parts[1])) {
        current = { id: Number(BigInt(parts[1]) - ID64_BASE), name: '', recent: false, stamp: 0 };
        names.set(current.id, current);
      } else if (current && parts.length >= 5) {
        if (parts[1] === 'PersonaName') current.name = parts[3];
        if (parts[1] === 'MostRecent') current.recent = parts[3] === '1';
        if (parts[1].toLowerCase() === 'timestamp') current.stamp = Number(parts[3]) || 0;
      }
    }
  } catch {}
  return accountIDs()
    .map((id) => {
      const known = names.get(id);
      return {
        id,
        id64: String(BigInt(id) + ID64_BASE),
        name: (known && known.name) || String(id),
        recent: !!(known && known.recent),
        stamp: known ? known.stamp : 0,
      };
    })
    .sort((a, b) => Number(b.recent) - Number(a.recent) || b.stamp - a.stamp);
}

// Coleções criadas no cliente Steam (categorias da biblioteca).
function collections(user) {
  const list = [];
  try {
    const file = path.join(root, 'userdata', String(user), 'config', 'cloudstorage', 'cloud-storage-namespace-1.json');
    for (const entry of JSON.parse(fs.readFileSync(file, 'utf8'))) {
      const [key, data] = Array.isArray(entry) ? entry : [];
      if (!String(key).startsWith('user-collections.') || !data || data.is_deleted || !data.value) continue;
      const value = JSON.parse(data.value);
      const apps = (value.added || []).map(Number).filter((n) => toID(n) !== null);
      if (value.id === 'hidden' || !value.name || apps.length === 0) continue;
      list.push({ id: String(value.id), name: String(value.name), apps });
    }
  } catch {}
  return list.sort((a, b) => collator.compare(a.name, b.name));
}

function normalize(s) {
  return String(s)
    .replace(/[\u2122\u00ae\u2120\u00a9]/g, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function makeGame(id, name, type) {
  return { id, name: name.trim(), search: normalize(name), type: type || 'game' };
}

// Tipos de app que podem ter conquistas e estatísticas para gerenciar.
// "other" reúne aplicativos, ferramentas e betas (o "junk" do SAM).
const TYPE_GROUPS = { game: 'game', demo: 'demo', mod: 'mod', application: 'other', tool: 'other', beta: 'other' };

function matches(game, q) {
  return q === '' || game.search.includes(q) || String(game.id) === q;
}

// Percorre um registro binário do appinfo e devolve nome e tipo de "common".
function scanApp(b, p, end, readKey) {
  const stack = [];
  let name = '';
  let type = '';
  while (p < end) {
    const code = b[p];
    p += 1;
    if (code === 8) {
      if (stack.length < 3) break;
      stack.pop();
      continue;
    }
    const k = readKey(p, end);
    if (!k) break;
    p = k.next;
    if (code === 0) {
      stack.push(k.key);
    } else if (code === 1) {
      const endStr = b.indexOf(0, p);
      if (endStr < 0 || endStr >= end) break;
      if (stack.length === 2 && stack[1] === 'common') {
        if (k.key === 'name') name = b.toString('utf8', p, endStr);
        if (k.key === 'type') type = b.toString('utf8', p, endStr).toLowerCase();
        if (name && type) break;
      }
      p = endStr + 1;
    } else if (code === 2 || code === 3 || code === 4 || code === 6) {
      p += 4;
    } else if (code === 7 || code === 10) {
      p += 8;
    } else {
      break;
    }
  }
  return name && type ? { name, type } : null;
}

// Formato em blocos: appcache/appinfo/*.vdf
function readShard(b, games) {
  if (b.length < 44) return;
  const num = (p) => b.readUInt32LE(p);
  const h = num(20);
  const width = num(28);
  const start = 44 + h + width;
  if (num(0) !== 0x0756442a || h % 80 !== 0 || start + num(32) !== b.length) return;
  const keys = b.toString('utf8', 44 + h, start).split('\0');
  const readKey = (p, end) =>
    p + 4 <= end && num(p) < keys.length ? { key: keys[num(p)], next: p + 4 } : null;
  for (let entry = 44; entry < 44 + h; entry += 80) {
    const id = num(entry);
    const off = start + num(entry + 4);
    const end = off + num(entry + 8);
    if (end > b.length || off + 20 >= end) continue;
    const app = scanApp(b, off + 20, end, readKey);
    if (app) games.set(id, app);
  }
}

// Formato antigo em arquivo único: appcache/appinfo.vdf (versões 28 e 29).
function readLegacy(b, games) {
  if (b.length < 16) return;
  const magic = b.readUInt32LE(0);
  let p;
  let readKey;
  if (magic === 0x07564429) {
    const table = Number(b.readBigInt64LE(8));
    if (table < 16 || table + 4 > b.length) return;
    const keys = b.toString('utf8', table + 4).split('\0');
    readKey = (q, end) =>
      q + 4 <= end && b.readUInt32LE(q) < keys.length
        ? { key: keys[b.readUInt32LE(q)], next: q + 4 }
        : null;
    p = 16;
  } else if (magic === 0x07564428) {
    readKey = (q, end) => {
      const e = b.indexOf(0, q);
      return e < 0 || e >= end ? null : { key: b.toString('utf8', q, e), next: e + 1 };
    };
    p = 8;
  } else {
    return;
  }
  while (p + 8 <= b.length) {
    const id = b.readUInt32LE(p);
    if (id === 0) break;
    const end = p + 8 + b.readUInt32LE(p + 4);
    if (end > b.length) break;
    const app = scanApp(b, p + 68, end, readKey);
    if (app) games.set(id, app);
    p = end;
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

// Todos os apps conhecidos pelo cliente: Map de AppID para { name, type }.
function allApps() {
  const games = new Map();
  const base = path.join(root, 'appcache', 'appinfo');
  let files = [];
  try {
    files = fs.readdirSync(base).filter((f) => path.extname(f) === '.vdf');
  } catch {}
  for (const file of files) {
    try {
      readShard(fs.readFileSync(path.join(base, file)), games);
    } catch {}
  }
  if (games.size === 0) {
    try {
      readLegacy(fs.readFileSync(path.join(root, 'appcache', 'appinfo.vdf')), games);
    } catch {}
  }
  return games;
}

// Apps gerenciáveis, em ordem alfabética, com o grupo de tipo de cada um.
function catalog(apps) {
  const list = [];
  for (const [id, app] of apps || allApps()) {
    const group = TYPE_GROUPS[app.type];
    if (group) list.push(makeGame(id, app.name, group));
  }
  return list.sort((a, b) => collator.compare(a.name, b.name));
}

// Meta digitada em horas ("25,5") convertida para segundos.
function target(raw) {
  const text = String(raw == null ? '' : raw).trim().replace(/,/g, '.');
  if (!/^[0-9]{1,6}(\.[0-9]{1,3})?$/.test(text)) return null;
  const h = Number(text);
  return h > 0 ? Math.round(h * 3600) : null;
}

// ---- Cache local de conquistas (appcache/stats) ----

class KVNode {
  constructor() {
    this.text = '';
    this.kind = 0;
    this.children = new Map();
  }
  get(key) {
    return this.children.get(key.toLowerCase());
  }
  value(key) {
    const n = this.get(key);
    return n ? n.text : '';
  }
  // Número guardado no nó; `float` diz como interpretar um valor bruto de 4 bytes.
  number(key, float, fallback) {
    const n = this.get(key);
    if (!n || n.text === '') return fallback;
    if (n.kind === 1) {
      const v = Number(n.text);
      return Number.isFinite(v) ? v : fallback;
    }
    if (n.kind === 7 || n.kind === 10) return Number(n.text);
    const raw = Number(n.text) >>> 0;
    if (n.kind === 3 || (float && n.kind !== 2)) return bitsToFloat(raw);
    return raw | 0;
  }
  localized(key, languages) {
    const node = this.get(key);
    if (!node) return '';
    for (const lang of languages) {
      const text = node.value(lang);
      if (text) return text;
    }
    return node.text;
  }
}

const scratch = Buffer.alloc(4);
function bitsToFloat(raw) {
  scratch.writeUInt32LE(raw >>> 0, 0);
  return scratch.readFloatLE(0);
}

function readKV(b) {
  let i = 0;
  const str = () => {
    const e = i < b.length ? b.indexOf(0, i) : -1;
    if (e < 0) throw new Error('incomplete text');
    const s = b.toString('utf8', i, e);
    i = e + 1;
    return s;
  };
  const read = (depth) => {
    if (depth >= 32) throw new Error('invalid file');
    const n = new KVNode();
    while (i < b.length) {
      const t = b[i];
      i += 1;
      if (t === 8) return n;
      const k = str().toLowerCase();
      if (t === 0) {
        n.children.set(k, read(depth + 1));
        continue;
      }
      const item = new KVNode();
      item.kind = t;
      if (t === 1) {
        item.text = str();
      } else {
        if (![2, 3, 4, 6, 7, 10].includes(t)) throw new Error('unknown format');
        const count = t === 7 || t === 10 ? 8 : 4;
        if (i + count > b.length) throw new Error('incomplete file');
        item.text = String(count === 8 ? b.readBigUInt64LE(i) : b.readUInt32LE(i));
        i += count;
      }
      n.children.set(k, item);
    }
    if (depth > 0) throw new Error('incomplete file');
    return n;
  };
  return read(0);
}

function loadStats(name) {
  try {
    const file = path.join(root, 'appcache', 'stats', name + '.bin');
    if (fs.statSync(file).size >= 48000000) return null;
    return readKV(fs.readFileSync(file));
  } catch {
    return null;
  }
}

// Idiomas da Steam usados para os textos das conquistas, conforme o idioma da interface.
const STEAM_LANGUAGES = {
  'pt-BR': ['brazilian', 'portuguese', 'english'],
  en: ['english'],
  es: ['spanish', 'latam', 'english'],
  fr: ['french', 'english'],
  de: ['german', 'english'],
  ru: ['russian', 'english'],
  'zh-CN': ['schinese', 'tchinese', 'english'],
};

function steamLanguages(lang) {
  return STEAM_LANGUAGES[lang] || ['english'];
}

// Conquista ligada a uma estatística: { stat, max } quando a regra é "valor da estatística".
function progressOf(field) {
  const p = field.get('progress');
  const value = p && p.get('value');
  if (!value || value.value('operation').toLowerCase() !== 'statvalue' || !value.value('operand1')) return null;
  const max = p.number('max_val', false, null);
  return max === null ? null : { stat: value.value('operand1'), max };
}

const byNumber = (a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);

function localAwards(app, account, lang) {
  const langs = steamLanguages(lang);
  const file = loadStats(`UserGameStatsSchema_${app}`);
  const top = file && file.get(String(app));
  const schema = top && top.get('stats');
  if (!schema) return null;
  const saved = loadStats(`UserGameStats_${account}_${app}`);
  const state = saved && saved.get('cache');
  const rows = [];
  const seen = new Set();
  for (const group of [...schema.children.keys()].sort(byNumber)) {
    const stats = schema.get(group);
    const bits = stats && stats.get('bits');
    if (!bits) continue;
    const cell = state && state.get(group);
    const data = cell ? cell.value('data') : '0';
    const times = cell ? cell.get('AchievementTimes') : null;
    const value = /^\d+$/.test(data) && Number(data) <= 0xffffffff ? Number(data) : 0;
    for (const bit of [...bits.children.keys()].sort(byNumber)) {
      const field = bits.get(bit);
      if (!/^\d+$/.test(bit) || Number(bit) > 31) continue;
      const index = Number(bit);
      const id = field.value('name');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const display = field.get('display');
      const title = display ? display.localized('name', langs) : '';
      const restricted = [stats, field].some((n) => !['', '0'].includes(n.value('permission')));
      rows.push({
        id,
        title: title || id,
        detail: display ? display.localized('desc', langs) : '',
        icon: display ? display.value('icon') : '',
        iconGray: display ? display.value('icon_gray') : '',
        unlockTime: times ? Number(times.value(bit)) || 0 : 0,
        progress: progressOf(field),
        earned: ((value >>> index) & 1) === 1,
        protected: restricted,
        hidden: !!display && display.value('hidden') === '1',
      });
    }
  }
  return rows;
}

const STAT_KINDS = { 1: 'int', 2: 'float', 3: 'rate', int: 'int', float: 'float', avgrate: 'rate' };

// Estatísticas numéricas do jogo, com o valor guardado no cache local.
function localStats(app, account, lang) {
  const langs = steamLanguages(lang);
  const file = loadStats(`UserGameStatsSchema_${app}`);
  const top = file && file.get(String(app));
  const schema = top && top.get('stats');
  if (!schema) return null;
  const saved = loadStats(`UserGameStats_${account}_${app}`);
  const state = saved && saved.get('cache');
  const rows = [];
  const seen = new Set();
  for (const key of [...schema.children.keys()].sort(byNumber)) {
    const stat = schema.get(key);
    const kind = STAT_KINDS[(stat.value('type_int') || stat.value('type')).toLowerCase()];
    const id = stat.value('name');
    if (!kind || !id || seen.has(id)) continue;
    seen.add(id);
    const float = kind !== 'int';
    const display = stat.get('display');
    const title = display ? display.localized('name', langs) : '';
    const def = stat.number('default', float, 0);
    const cell = state && state.get(key);
    const data = cell ? cell.get('data') : null;
    let value = def;
    if (data && data.text !== '') {
      const raw = Number(data.text) >>> 0;
      value = float ? bitsToFloat(raw) : raw | 0;
    }
    rows.push({
      id,
      title: title || id,
      kind,
      value,
      min: stat.number('min', float, null),
      max: stat.number('max', float, null),
      maxChange: stat.number('maxchange', float, null),
      incrementOnly: ['1', 'true'].includes(stat.value('incrementonly').toLowerCase()),
      protected: (Number(stat.value('permission')) & 2) !== 0,
    });
  }
  return rows;
}

// Converte o texto digitado para o valor de uma estatística; null se inválido.
function parseStat(row, raw) {
  const text = String(raw == null ? '' : raw).trim().replace(',', '.');
  if (row.protected) return null;
  let v;
  if (row.kind === 'int') {
    if (!/^[+-]?\d{1,10}$/.test(text)) return null;
    v = Number(text);
    if (v > 2147483647 || v < -2147483648) return null;
  } else {
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return null;
    v = Math.fround(Number(text));
    if (!Number.isFinite(v)) return null;
  }
  if (row.incrementOnly && v < row.value) return null;
  return v;
}

function hasStats(game, account) {
  return exists(path.join(root, 'appcache', 'stats', `UserGameStats_${account}_${game}.bin`));
}

function eligible(rows, selection) {
  return rows.filter((r) => selection.has(r.id) && !r.earned && !r.protected);
}

// Capa do jogo no cache da biblioteca.
function coverFile(id) {
  const dir = path.join(root, 'appcache', 'librarycache', String(id));
  const names = ['library_600x900.jpg', 'header.jpg'];
  for (const name of names) {
    const file = path.join(dir, name);
    if (exists(file)) return file;
  }
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      for (const name of names) {
        const file = path.join(dir, e.name, name);
        if (exists(file)) return file;
      }
    }
  } catch {}
  return null;
}

function badgeFile(app, name) {
  const id = String(name).slice(0, 40);
  if (!/^[0-9a-fA-F]{40}/.test(String(name)) || toID(app) === null) return null;
  const file = path.join(root, 'appcache', 'achievementscache', String(app), id);
  return exists(file) ? file : null;
}

module.exports = {
  root,
  systemTool,
  exists,
  apiLibraries,
  toID,
  accountIDs,
  accounts,
  playInfo,
  collections,
  times,
  normalize,
  matches,
  allApps,
  catalog,
  target,
  localAwards,
  localStats,
  parseStat,
  hasStats,
  eligible,
  coverFile,
  badgeFile,
  steamLanguages,
};
