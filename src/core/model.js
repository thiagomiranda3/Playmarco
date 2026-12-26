'use strict';
// Estado do aplicativo: plano de metas, sessões ativas e aba de conquistas.
// Não depende do Electron, então também roda nos testes com node.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const steam = require('./steam');

const childScript = path.join(__dirname, '..', 'child.js');
const uptime = () => Number(process.hrtime.bigint()) / 1e9;
const LORDRAN_GAME = 570940;

function tempFolder(prefix) {
  const dir = path.join(os.tmpdir(), prefix + crypto.randomUUID());
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function removeFolder(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
}

function launch(args, cwd, extraEnv) {
  return spawn(process.execPath, [childScript, ...args], {
    cwd,
    env: { ...process.env, ...extraEnv, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'ignore',
    windowsHide: true,
  });
}

// Roda um processo auxiliar em uma pasta temporária e devolve o resultado.json dele.
// Falhas ao preparar a pasta ou abrir o processo são lançadas na hora.
function runHelper(args, appID, files, env, timeoutMs) {
  const dir = tempFolder('Playmarco-Aux-');
  let child;
  try {
    fs.writeFileSync(path.join(dir, 'steam_appid.txt'), String(appID));
    for (const [name, data] of Object.entries(files || {})) {
      fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
    }
    child = launch(args, dir, env);
  } catch (e) {
    removeFolder(dir);
    throw e;
  }
  return new Promise((resolve) => {
    let finished = false;
    const timeout = setTimeout(() => {
      try {
        child.kill();
      } catch {}
    }, timeoutMs);
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      let response = null;
      try {
        response = JSON.parse(fs.readFileSync(path.join(dir, 'resultado.json'), 'utf8'));
      } catch {}
      removeFolder(dir);
      resolve(response);
    };
    child.on('exit', finish);
    child.on('error', finish);
  });
}

function output(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 8 << 20 }, (err, stdout) =>
      resolve(err ? '' : String(stdout))
    );
  });
}

// Steam aberta? E, no macOS, o app "Tempo de Lordran" está em execução?
async function detectClients() {
  if (process.platform === 'win32') {
    const out = await output(steam.systemTool('tasklist.exe'), ['/FO', 'CSV', '/NH', '/FI', 'IMAGENAME eq steam.exe']);
    return { steam: /"steam\.exe"/i.test(out), lordran: false };
  }
  if (process.platform === 'darwin') {
    const [ps, apps] = await Promise.all([
      output('/bin/ps', ['-axo', 'comm=']),
      output('/usr/bin/lsappinfo', ['list']),
    ]);
    return {
      steam: ps.split('\n').some((l) => path.basename(l.trim()) === 'steam_osx'),
      lordran: apps.includes('"local.lordran.tempo"'),
    };
  }
  const ps = await output('ps', ['-eo', 'comm=']);
  return { steam: ps.split('\n').some((l) => l.trim() === 'steam'), lordran: false };
}

// Há um jogo de verdade aberto? Processos iniciados a partir de steamapps/common.
async function detectGame() {
  if (process.platform === 'win32') {
    const out = await output(steam.systemTool('WindowsPowerShell\\v1.0\\powershell.exe'), [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { $_.ExecutablePath }',
    ]);
    return /\\steamapps\\common\\/i.test(out);
  }
  const out = await output(process.platform === 'darwin' ? '/bin/ps' : 'ps', ['-axo', 'args=']);
  return out.split('\n').some((l) => l.includes('/steamapps/common/') && !l.includes(childScript));
}

// A rede atual é tarifada? Só o Linux (NetworkManager) e o Windows informam isso.
async function detectMetered() {
  if (process.platform === 'linux') {
    const out = await output('nmcli', ['-t', '-f', 'GENERAL.METERED', 'dev', 'show']);
    return /GENERAL\.METERED:yes/i.test(out);
  }
  if (process.platform === 'win32') {
    const out = await output(steam.systemTool('WindowsPowerShell\\v1.0\\powershell.exe'), [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '[void][Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime];' +
        '[Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile().GetConnectionCost().NetworkCostType',
    ]);
    return /Fixed|Variable/i.test(out);
  }
  return false;
}

// "HH:MM" dentro da janela [from, to), que pode atravessar a meia-noite.
function inWindow(date, from, to) {
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const now = date.getHours() * 60 + date.getMinutes();
  const a = minutes(from);
  const b = minutes(to);
  if (a === b) return true;
  return a < b ? now >= a && now < b : now >= a || now < b;
}

class Run {
  // mode: 'goal' (meta de horas), 'cards' (cartas) ou 'keep' (manter em "jogado recentemente").
  constructor(id, user, base, goal, trial, mode) {
    this.mode = mode || 'goal';
    this.base = base;
    this.goal = goal;
    this.launched = uptime();
    this.since = null;
    this.stopRequested = false;
    this.running = true;
    this.status = null;
    this.folder = tempFolder('Playmarco-');
    try {
      fs.writeFileSync(path.join(this.folder, 'steam_appid.txt'), String(id));
      this.process = launch(
        [trial ? '--trial' : '--worker', String(id), String(user), String(goal - base), String(process.pid)],
        this.folder
      );
    } catch (e) {
      removeFolder(this.folder);
      throw e;
    }
    this.exited = new Promise((resolve) => {
      const end = (code) => {
        if (!this.running) return;
        this.running = false;
        this.status = code;
        resolve(code);
      };
      this.process.on('exit', (code, signal) => end(code === null ? (signal ? 15 : 1) : code));
      this.process.on('error', () => end(127));
    });
  }
  read(key) {
    try {
      return fs.readFileSync(path.join(this.folder, key), 'utf8');
    } catch {
      return null;
    }
  }
  estimate() {
    if (this.since === null) {
      const v = parseFloat(this.read('inicio') || '');
      if (Number.isFinite(v)) this.since = v;
    }
    if (this.since === null) return this.base;
    return Math.min(this.goal, this.base + Math.max(0, Math.floor(uptime() - this.since)));
  }
  stop() {
    if (this.stopRequested) return;
    this.stopRequested = true;
    try {
      fs.writeFileSync(path.join(this.folder, 'parar'), '');
    } catch {}
    const t = setTimeout(() => this.terminate(), 2000);
    if (t.unref) t.unref();
  }
  terminate() {
    if (this.running) {
      try {
        this.process.kill();
      } catch {}
    }
  }
  dispose() {
    removeFolder(this.folder);
  }
}

// Plano salvo pela versão antiga (Swift), que gravava dicionários como listas [chave, valor…].
function pairs(value) {
  const out = {};
  if (Array.isArray(value)) {
    for (let i = 0; i + 1 < value.length; i += 2) out[value[i]] = value[i + 1];
  } else if (value && typeof value === 'object') {
    Object.assign(out, value);
  }
  return out;
}

function idList(value) {
  const out = [];
  if (Array.isArray(value)) {
    for (const id of value) {
      if (steam.toID(id) !== null && !out.includes(Number(id))) out.push(Number(id));
    }
  }
  return out;
}

function cleanPlan(raw) {
  const plan = {
    goals: {},
    selected: [],
    recorded: {},
    custom: {},
    wanted: [],
    suspended: false,
    deadlines: {},
    favorites: [],
    groups: {},
    keepRecent: [],
    kept: {},
    featured: 0,
    cards: [],
    drip: {},
  };
  if (!raw || typeof raw !== 'object') return plan;
  const object = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  for (const [k, v] of Object.entries(pairs(raw.goals))) {
    if (steam.toID(k) !== null && typeof v === 'string') plan.goals[k] = v;
  }
  for (const [k, v] of Object.entries(pairs(raw.recorded))) {
    if (steam.toID(k) !== null && Number.isInteger(v) && v >= 0) plan.recorded[k] = v;
  }
  for (const [k, v] of Object.entries(object(raw.custom))) {
    if (steam.toID(k) !== null && typeof v === 'string') plan.custom[k] = v.slice(0, 200);
  }
  for (const [k, v] of Object.entries(object(raw.deadlines))) {
    if (steam.toID(k) !== null && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) plan.deadlines[k] = v;
  }
  for (const [k, v] of Object.entries(object(raw.kept))) {
    if (steam.toID(k) !== null && Number.isFinite(v)) plan.kept[k] = v;
  }
  for (const [name, ids] of Object.entries(object(raw.groups))) {
    const list = idList(ids);
    if (name.trim() && list.length > 0) plan.groups[name.trim().slice(0, 60)] = list;
  }
  for (const [app, d] of Object.entries(object(raw.drip))) {
    if (steam.toID(app) === null || !d || !Array.isArray(d.items)) continue;
    const items = d.items
      .filter((i) => i && typeof i.id === 'string' && Number.isFinite(i.due))
      .map((i) => ({ id: i.id, due: i.due }));
    if (items.length > 0) plan.drip[app] = { items, minHours: Math.max(0, Number(d.minHours) || 0) };
  }
  plan.selected = idList(raw.selected);
  plan.wanted = idList(raw.wanted).filter((id) => plan.selected.includes(id));
  plan.favorites = idList(raw.favorites);
  plan.keepRecent = idList(raw.keepRecent);
  plan.cards = idList(raw.cards);
  plan.suspended = raw.suspended === true;
  plan.featured = steam.toID(raw.featured) || 0;
  return plan;
}

function legacyPlan(user) {
  if (process.platform !== 'darwin') return null;
  try {
    const { execFileSync } = require('child_process');
    const xml = execFileSync('/usr/bin/defaults', ['export', 'local.metasdejogo', '-'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const m = xml.match(new RegExp(`<key>plan_${user}</key>\\s*<data>([^<]*)</data>`));
    if (!m) return null;
    return JSON.parse(Buffer.from(m[1].replace(/\s+/g, ''), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

const KEEP_DAYS = 12; // refaz a sessão antes de o jogo sair das "últimas duas semanas"
const HARD_FAILURES = ['p.check', 'p.load', 'p.version'];

class Model {
  // options: storageDir, config, web, testing, empty, onChange(), onEvent(entry)
  constructor(options) {
    this.testing = !!options.testing;
    this.passive = !!options.passive; // não inicia sessões sozinho (linha de comando)
    this.trial = !!options.trial; // sessões de ensaio, sem conectar à Steam (testes)
    this.storageDir = options.storageDir;
    this.config = options.config;
    this.web = options.web || null;
    this.onChange = options.onChange || (() => {});
    this.onEvent = options.onEvent || (() => {});
    this.accounts = steam.accounts();
    const wanted = this.config.get('account');
    const pick = this.accounts.find((a) => a.id === wanted) || this.accounts[0];
    this.user = pick ? pick.id : 0;
    this.games = [];
    this.byID = new Map();
    this.apps = new Map();
    this.saved = {};
    this.last = {};
    this.total = {};
    this.active = new Map();
    this.retry = new Map();
    this.messages = {};
    this.suggest = {};
    this.cardsLeft = {}; // AppID -> cartas restantes, preenchido pela aba de cartas
    this.env = { game: false, battery: false, metered: false };
    this.holdReason = '';
    this.sessionStart = null;
    this.lordran = false;
    this.steam = false;
    this.ticks = 0;
    this.error = '';
    this.revision = 0;
    this.savedRev = 0;
    this.catalogRev = 0;
    this.logRev = 0;
    this.clientsChanged = false;
    this.lordranChanged = false;
    this.checking = null;
    this.ownedBusy = false;
    this.adding = false;
    this.importing = false;
    this.loadUser();
    if (this.testing && !options.empty) {
      const q = steam.normalize('dark souls');
      for (const g of this.games.filter((x) => steam.matches(x, q)).slice(0, 2)) {
        this.toggle(g.id);
        this.edit(g.id, '70');
      }
    }
    this.timer = setInterval(() => this.tick(), 1000);
  }

  // Carrega tudo o que pertence à conta escolhida.
  loadUser() {
    this.plan = cleanPlan(null);
    this.owned = null;
    this.history = [];
    this.messages = {};
    this.suggest = {};
    if (!this.testing) {
      try {
        const list = JSON.parse(fs.readFileSync(this.ownedFile(), 'utf8'));
        if (Array.isArray(list)) this.owned = idList(list);
      } catch {}
      let raw = null;
      try {
        raw = JSON.parse(fs.readFileSync(this.storageFile(), 'utf8'));
      } catch {
        raw = legacyPlan(this.user);
      }
      this.plan = cleanPlan(raw);
      if (!this.config.get('autoResume')) {
        this.plan.wanted = [];
        this.plan.cards = [];
        this.plan.suspended = false;
      }
      try {
        const lines = fs.readFileSync(this.logFile(), 'utf8').split('\n').filter(Boolean);
        for (const line of lines.slice(-2000)) {
          try {
            this.history.push(JSON.parse(line));
          } catch {}
        }
      } catch {}
    }
    this.reload();
  }

  storageFile() {
    return path.join(this.storageDir, `plan_${this.user}.json`);
  }
  ownedFile() {
    return path.join(this.storageDir, `owned_${this.user}.json`);
  }
  logFile() {
    return path.join(this.storageDir, `activity_${this.user}.jsonl`);
  }
  persist() {
    if (this.testing) return;
    try {
      fs.mkdirSync(this.storageDir, { recursive: true });
      const tmp = this.storageFile() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.plan));
      fs.renameSync(tmp, this.storageFile());
    } catch {}
  }
  changed() {
    this.revision += 1;
    this.onChange();
  }

  // Registro de atividade: guarda, grava em disco e avisa quem estiver ouvindo.
  log(type, data) {
    const entry = { t: Date.now(), type, ...(data || {}) };
    if (entry.id !== undefined && entry.name === undefined) {
      const g = this.byID.get(entry.id);
      if (g) entry.name = g.name;
    }
    this.history.push(entry);
    if (this.history.length > 2000) this.history.splice(0, this.history.length - 2000);
    this.logRev += 1;
    if (!this.testing) {
      try {
        fs.mkdirSync(this.storageDir, { recursive: true });
        fs.appendFileSync(this.logFile(), JSON.stringify(entry) + '\n');
      } catch {}
    }
    try {
      this.onEvent(entry);
    } catch {}
  }
  clearLog() {
    this.history = [];
    this.logRev += 1;
    if (!this.testing) {
      try {
        fs.rmSync(this.logFile(), { force: true });
      } catch {}
    }
    this.changed();
  }

  clients() {
    if (!this.checking) {
      this.checking = detectClients()
        .then((c) => {
          if (c.steam !== this.steam || c.lordran !== this.lordran) this.clientsChanged = true;
          if (c.lordran !== this.lordran) this.lordranChanged = true;
          this.steam = c.steam;
          this.lordran = c.lordran;
        })
        .catch(() => {})
        .then(() => {
          this.checking = null;
        });
    }
    return this.checking;
  }

  get selected() {
    return this.plan.selected.map((id) => this.byID.get(id)).filter(Boolean);
  }
  get ready() {
    return this.selected.filter((g) => this.canStart(g.id));
  }

  reload() {
    this.clients().then(() => {
      if (this.clientsChanged) {
        this.clientsChanged = false;
        this.changed();
      }
    });
    this.accounts = steam.accounts();
    this.apps = steam.allApps();
    this.games = steam.catalog(this.apps);
    this.mergeCustom();
    this.byID = new Map(this.games.map((g) => [g.id, g]));
    this.catalogRev += 1;
    this.collections = steam.collections(this.user);
    const info = steam.playInfo(this.user);
    this.saved = info.times;
    this.last = info.last;
    this.savedRev += 1;
    this.total = { ...this.saved };
    for (const [id, seconds] of Object.entries(this.plan.recorded)) {
      this.total[id] = Math.max(seconds, this.total[id] || 0);
    }
    for (const [id, run] of this.active) {
      this.total[id] = Math.max(run.estimate(), this.total[id] || 0);
    }
    if (this.user === 0) this.error = 'err.account';
    else if (this.games.length === 0 || Object.keys(this.saved).length === 0) this.error = 'err.library';
    else this.error = '';
    for (const id of this.plan.selected) this.fetchSuggestion(id);
    this.changed();
  }

  // Troca de conta: encerra as sessões e carrega o plano da outra conta.
  async setAccount(id) {
    if (id === this.user || !this.accounts.some((a) => a.id === id)) return;
    await this.stopRuns();
    this.user = id;
    this.config.set('account', id);
    this.retry.clear();
    this.loadUser();
  }

  // Jogos adicionados pelo AppID que não aparecem no catálogo local.
  mergeCustom() {
    const known = new Set(this.games.map((g) => g.id));
    for (const [id, name] of Object.entries(this.plan.custom)) {
      if (known.has(Number(id))) continue;
      const app = this.apps.get(Number(id));
      const title = app ? app.name : name;
      this.games.push({ id: Number(id), name: title, search: steam.normalize(title), type: 'custom' });
    }
  }
  rebuildCatalog() {
    this.games = steam.catalog(this.apps);
    this.mergeCustom();
    this.byID = new Map(this.games.map((g) => [g.id, g]));
    this.catalogRev += 1;
  }
  saveOwned() {
    try {
      fs.mkdirSync(this.storageDir, { recursive: true });
      fs.writeFileSync(this.ownedFile(), JSON.stringify(this.owned));
    } catch {}
  }

  // Descobre, com a Steam aberta, quais jogos do catálogo pertencem à conta.
  async checkOwned() {
    if (this.testing || this.ownedBusy || this.user === 0) return;
    await this.clients();
    if (!this.steam) {
      this.error = 'err.openSteam';
      this.changed();
      return;
    }
    let pending;
    try {
      pending = runHelper(
        ['--posse', String(this.user), String(process.pid)],
        480,
        { 'ids.json': this.games.map((g) => g.id) },
        {},
        60000
      );
    } catch {
      this.error = 'msg.spawn';
      this.changed();
      return;
    }
    this.ownedBusy = true;
    this.error = '';
    this.changed();
    const reply = await pending;
    this.ownedBusy = false;
    if (reply && Array.isArray(reply.owned)) {
      this.owned = reply.owned.map(Number);
      this.saveOwned();
    } else {
      this.error = (reply && reply.message && reply.message.code) || 'p.comm';
    }
    this.changed();
  }

  // Adiciona um jogo pelo AppID depois de conferir, na Steam, que a conta o possui.
  async addGame(id) {
    if (this.testing || this.adding || this.user === 0 || this.byID.has(id)) return;
    await this.clients();
    if (!this.steam) {
      this.error = 'err.openSteam';
      this.changed();
      return;
    }
    let pending;
    try {
      pending = runHelper(['--verificar', String(id), String(this.user), String(process.pid)], id, {}, {}, 45000);
    } catch {
      this.error = 'msg.spawn';
      this.changed();
      return;
    }
    this.adding = true;
    this.error = '';
    this.changed();
    const reply = await pending;
    this.adding = false;
    if (reply && reply.ok === true) {
      const app = this.apps.get(id);
      this.plan.custom[id] = app ? app.name : `AppID ${id}`;
      if (this.owned && !this.owned.includes(id)) this.owned.push(id);
      this.persist();
      this.rebuildCatalog();
    } else {
      this.error = (reply && reply.message && reply.message.code) || 'p.comm';
    }
    this.changed();
  }

  // Importa a lista de jogos da conta pela Web API da Steam (precisa da chave do usuário).
  async importOwned() {
    const key = this.config.get('webApiKey');
    const account = this.accounts.find((a) => a.id === this.user);
    if (this.testing || this.importing || !this.web || !account) return;
    if (!key) {
      this.error = 'f.needKey';
      this.changed();
      return;
    }
    this.importing = true;
    this.error = '';
    this.changed();
    const list = await this.web.ownedGames(account.id64, key);
    this.importing = false;
    if (!list) {
      this.error = 'f.failed';
    } else {
      let added = 0;
      for (const g of list) {
        if (!this.byID.has(g.id) && !this.plan.custom[g.id]) {
          this.plan.custom[g.id] = g.name;
          added += 1;
        }
      }
      this.owned = list.map((g) => g.id);
      this.saveOwned();
      this.persist();
      this.rebuildCatalog();
      this.log('library.import', { count: list.length, added });
    }
    this.changed();
  }

  // Média e mediana de tempo de jogo dos donos, como referência para a meta.
  fetchSuggestion(id) {
    if (this.testing || !this.web || !this.config.get('suggestions') || this.suggest[id] !== undefined) return;
    this.suggest[id] = null;
    this.web.playtime(id).then((r) => {
      if (r && (r.average > 0 || r.median > 0)) {
        this.suggest[id] = r;
        this.changed();
      }
    });
  }

  time(id) {
    return this.total[id] || 0;
  }
  goal(id) {
    return steam.target(this.plan.goals[id] || '');
  }
  locked(id) {
    return this.lordran && id === LORDRAN_GAME;
  }
  runnable(id) {
    return !this.locked(id) && (this.goal(id) || 0) > this.time(id) && this.byID.has(id) && this.user !== 0;
  }
  canStart(id) {
    return !this.plan.wanted.includes(id) && this.runnable(id);
  }
  busy(id) {
    return this.plan.wanted.includes(id) || this.active.has(id);
  }

  toggle(id) {
    if (this.busy(id) || this.locked(id)) return;
    if (this.plan.selected.includes(id)) {
      this.plan.selected = this.plan.selected.filter((x) => x !== id);
    } else {
      this.plan.selected.unshift(id);
      this.fetchSuggestion(id);
    }
    delete this.messages[id];
    this.persist();
    this.changed();
  }
  edit(id, text) {
    if (this.plan.wanted.includes(id)) return;
    this.plan.goals[id] = String(text);
    delete this.messages[id];
    this.persist();
    this.changed();
  }
  // "+10" soma dez horas ao tempo atual do jogo. Devolve true se o texto era relativo.
  editRelative(id, text) {
    const m = String(text).trim().match(/^\+\s*(\d{1,5}(?:[.,]\d{1,3})?)$/);
    if (!m) return false;
    const hours = this.time(id) / 3600 + Number(m[1].replace(',', '.'));
    this.edit(id, String(Math.round(hours * 100) / 100));
    return true;
  }
  // Aplica a mesma meta (absoluta ou "+N") a todos os jogos selecionados que não estão em sessão.
  setAllGoals(text) {
    for (const id of this.plan.selected) {
      if (this.plan.wanted.includes(id)) continue;
      if (!this.editRelative(id, text)) this.edit(id, String(text).trim());
    }
  }
  setDeadline(id, date) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(date))) this.plan.deadlines[id] = date;
    else delete this.plan.deadlines[id];
    this.persist();
    this.changed();
  }
  flag(list, id, on) {
    const has = this.plan[list].includes(id);
    if (on === has) return;
    this.plan[list] = on ? [...this.plan[list], id] : this.plan[list].filter((x) => x !== id);
    this.persist();
    this.changed();
  }
  setFavorite(id, on) {
    this.flag('favorites', id, on === true);
  }
  setKeepRecent(id, on) {
    this.flag('keepRecent', id, on === true);
  }
  // Jogo que deve aparecer no perfil: é sempre o último a ser iniciado.
  setFeatured(id) {
    this.plan.featured = this.plan.featured === id ? 0 : id;
    const run = this.active.get(id);
    if (this.plan.featured === id && run && this.active.size > 1) {
      run.preempted = true;
      run.stop();
    }
    this.persist();
    this.changed();
  }
  saveGroup(name) {
    const key = String(name).trim().slice(0, 60);
    if (!key || this.plan.selected.length === 0) return;
    this.plan.groups[key] = [...this.plan.selected];
    this.persist();
    this.changed();
  }
  deleteGroup(name) {
    delete this.plan.groups[name];
    this.persist();
    this.changed();
  }
  // Coloca os jogos do grupo na seleção e, se pedido, inicia todos.
  loadGroup(name, start) {
    const ids = (this.plan.groups[name] || []).filter((id) => this.byID.has(id));
    for (const id of ids) {
      if (!this.plan.selected.includes(id)) this.plan.selected.push(id);
      this.fetchSuggestion(id);
    }
    this.persist();
    this.changed();
    if (start) return this.start(ids);
    return undefined;
  }

  // ---- Sessões: o usuário diz o que quer rodando; reconcile() decide o que roda agora ----

  async start(ids) {
    if (this.testing) return;
    const info = steam.playInfo(this.user);
    if (Object.keys(info.times).length > 0) {
      this.saved = info.times;
      this.last = info.last;
      this.savedRev += 1;
    }
    let added = false;
    for (const id of ids) {
      if (!this.plan.selected.includes(id) || !this.byID.has(id)) continue;
      this.total[id] = Math.max(this.time(id), this.saved[id] || 0);
      if (!this.canStart(id)) continue;
      this.plan.wanted.push(id);
      this.retry.delete(id);
      delete this.messages[id];
      added = true;
    }
    if (added) {
      this.plan.suspended = false;
      this.error = '';
      this.persist();
    }
    await this.clients();
    this.reconcile();
    this.changed();
  }
  startReady() {
    return this.start(this.ready.map((g) => g.id));
  }
  // Cartas: roda o jogo até as cartas acabarem.
  setCards(id, on) {
    if (this.testing || !this.byID.has(id)) return;
    this.flag('cards', id, on === true);
    if (on) this.plan.suspended = false;
    else {
      const run = this.active.get(id);
      if (run && run.mode === 'cards') run.stop();
    }
    this.reconcile();
    this.changed();
  }

  sync(id) {
    if (this.busy(id)) return;
    const actual = steam.times(this.user)[id];
    if (actual === undefined) return;
    this.saved[id] = actual;
    this.savedRev += 1;
    this.total[id] = actual;
    delete this.plan.recorded[id];
    delete this.messages[id];
    this.persist();
    this.changed();
  }
  pause(id) {
    const had = this.plan.wanted.includes(id) || this.plan.cards.includes(id);
    this.plan.wanted = this.plan.wanted.filter((x) => x !== id);
    this.plan.cards = this.plan.cards.filter((x) => x !== id);
    this.retry.delete(id);
    const run = this.active.get(id);
    if (run) run.stop();
    if (had) this.log('session.stop', { id });
    this.persist();
    this.changed();
  }
  // Pausa geral: mantém a fila, mas nada roda até retomar.
  pauseAll() {
    if (this.plan.suspended) return;
    this.plan.suspended = true;
    this.persist();
    this.reconcile();
    this.changed();
  }
  resume() {
    this.plan.suspended = false;
    this.sessionStart = null;
    this.persist();
    this.reconcile();
    this.changed();
  }

  // Motivo pelo qual nada pode rodar agora ('' quando pode).
  hold() {
    const c = this.config;
    if (this.plan.suspended) return 'hold.user';
    if (!this.steam) return 'hold.steam';
    if (c.get('schedule') && !inWindow(new Date(), c.get('scheduleFrom'), c.get('scheduleTo'))) return 'hold.schedule';
    if (c.get('pauseOnGame') && this.env.game) return 'hold.game';
    if (c.get('pauseOnBattery') && this.env.battery) return 'hold.battery';
    if (c.get('pauseOnMetered') && this.env.metered) return 'hold.metered';
    return '';
  }
  keepDue(id) {
    const last = Math.max(this.last[id] || 0, this.plan.kept[id] || 0);
    return Date.now() / 1000 - last > KEEP_DAYS * 86400;
  }
  // Tudo o que deveria estar rodando, em ordem de prioridade.
  desired() {
    const list = [];
    const seen = new Set();
    const add = (id, mode) => {
      if (seen.has(id) || !this.byID.has(id) || this.locked(id)) return;
      seen.add(id);
      list.push({ id, mode });
    };
    for (const id of this.plan.wanted) if (this.runnable(id)) add(id, 'goal');
    for (const id of this.plan.cards) if (this.cardsLeft[id] !== 0) add(id, 'cards');
    for (const id of this.plan.keepRecent) {
      const run = this.active.get(id);
      if ((run && run.mode === 'keep') || this.keepDue(id)) add(id, 'keep');
    }
    return list;
  }
  capacity() {
    const limit = this.config.get('maxConcurrent') || 32;
    return Math.max(0, Math.min(limit, 32) - (this.lordran ? 1 : 0));
  }
  // Aplica o limite de sessões simultâneas e, se ligado, o rodízio em blocos.
  choose(list) {
    const cap = this.capacity();
    if (list.length <= cap) return list;
    if (!this.config.get('rotation')) return list.slice(0, cap);
    const block = this.config.get('rotationMinutes') * 60000;
    const offset = Math.floor(Date.now() / block) % list.length;
    return Array.from({ length: cap }, (_, i) => list[(offset + i) % list.length]);
  }
  reconcile() {
    if (this.testing || this.passive) return;
    const hold = this.hold();
    const pending = this.plan.wanted.length + this.plan.cards.length > 0;
    if (hold !== this.holdReason) {
      if (pending) this.log(hold ? 'hold.on' : 'hold.off', { reason: hold || this.holdReason });
      this.holdReason = hold;
    }
    const want = hold ? [] : this.choose(this.desired());
    const modes = new Map(want.map((w) => [w.id, w.mode]));
    for (const [id, r] of this.active) {
      if (modes.get(id) !== r.mode && !r.stopRequested) {
        r.preempted = true;
        r.stop();
      }
    }
    const now = uptime();
    const starting = want.filter((w) => !this.active.has(w.id) && !((this.retry.get(w.id) || {}).at > now));
    starting.sort((a, b) => Number(a.id === this.plan.featured) - Number(b.id === this.plan.featured));
    for (const w of starting) {
      if (this.active.size + (this.lordran ? 1 : 0) >= 32) break;
      const id = w.id;
      const base = this.time(id);
      const goal =
        w.mode === 'goal'
          ? this.goal(id)
          : base + (w.mode === 'keep' ? this.config.get('keepRecentMinutes') * 60 : 12 * 3600);
      try {
        this.active.set(id, new Run(id, this.user, base, goal, this.trial, w.mode));
        delete this.messages[id];
        if (this.sessionStart === null) this.sessionStart = Date.now();
        if (!this.retry.has(id)) this.log('session.start', { id, mode: w.mode });
      } catch {
        this.messages[id] = { code: 'msg.spawn' };
        this.retry.set(id, { at: now + 60, count: 1 });
      }
    }
  }
  // Uma sessão caiu sem ter sido pedida: tenta de novo com espera crescente.
  failed(id, code) {
    if (HARD_FAILURES.includes(code)) {
      this.plan.wanted = this.plan.wanted.filter((x) => x !== id);
      this.plan.cards = this.plan.cards.filter((x) => x !== id);
      this.messages[id] = { code };
      this.log('session.error', { id, reason: code });
      return;
    }
    const count = ((this.retry.get(id) || {}).count || 0) + 1;
    this.retry.set(id, { at: uptime() + Math.min(300, 10 * 2 ** count), count });
    this.messages[id] = { code: 'msg.retrying' };
    if (count === 1) this.log('session.retry', { id, reason: code });
  }

  tick() {
    this.ticks += 1;
    const c = this.config;
    if (this.ticks % 3 === 0) this.clients();
    if (this.ticks % 10 === 1 && c.get('pauseOnGame')) {
      detectGame().then((v) => {
        this.env.game = v;
      });
    } else if (!c.get('pauseOnGame')) {
      this.env.game = false;
    }
    if (this.ticks % 60 === 2 && c.get('pauseOnMetered')) {
      detectMetered().then((v) => {
        this.env.metered = v;
      });
    }
    let changed = this.clientsChanged || this.active.size > 0;
    this.clientsChanged = false;
    if (this.ticks % 15 === 0 || this.lordranChanged) {
      this.lordranChanged = false;
      const info = steam.playInfo(this.user);
      const updated = info.times;
      const keys = Object.keys(updated);
      const differs =
        keys.length !== Object.keys(this.saved).length || keys.some((k) => updated[k] !== this.saved[k]);
      if (keys.length > 0 && differs) {
        this.saved = updated;
        this.last = info.last;
        this.savedRev += 1;
        for (const [i, v] of Object.entries(updated)) this.total[i] = Math.max(this.time(i), v);
        changed = true;
      }
    }
    const done = [];
    for (const [id, r] of this.active) {
      this.total[id] = Math.max(r.estimate(), this.time(id));
      if (r.since !== null) {
        this.plan.recorded[id] = this.time(id);
        if (!r.connected) {
          r.connected = true;
          this.retry.delete(id);
        }
      }
      if (!r.running) {
        if (r.status === 0) {
          this.total[id] = Math.max(this.time(id), r.goal);
          this.plan.recorded[id] = this.time(id);
          if (r.mode === 'keep') {
            this.plan.kept[id] = Math.floor(Date.now() / 1000);
            this.log('keep.done', { id });
          }
        } else if (!r.stopRequested || r.timedOut) {
          let failure = null;
          try {
            failure = JSON.parse(r.read('erro'));
          } catch {}
          const code =
            (failure && failure.code) || (r.timedOut ? 'msg.noReply' : r.status === 12 ? 'msg.dropped' : 'msg.interrupted');
          this.failed(id, code);
        }
        done.push(id);
      } else if (r.since === null && !r.stopRequested && uptime() - r.launched > 35) {
        r.timedOut = true;
        r.stop();
      }
    }
    for (const id of done) {
      this.active.get(id).dispose();
      this.active.delete(id);
    }
    // Metas alcançadas saem da fila.
    for (const id of [...this.plan.wanted]) {
      const goal = this.goal(id);
      if (goal !== null && this.time(id) >= goal) {
        this.plan.wanted = this.plan.wanted.filter((x) => x !== id);
        this.messages[id] = { code: 'msg.done' };
        this.log('session.done', { id, seconds: this.time(id) });
        done.push(id);
      } else if (!this.plan.selected.includes(id) || !this.byID.has(id)) {
        this.plan.wanted = this.plan.wanted.filter((x) => x !== id);
      }
    }
    // Cartas esgotadas saem da fila.
    for (const id of [...this.plan.cards]) {
      if (this.cardsLeft[id] === 0) {
        this.plan.cards = this.plan.cards.filter((x) => x !== id);
        this.log('cards.done', { id });
        done.push(id);
      }
    }
    const hours = c.get('stopAfterHours');
    if (hours > 0 && this.sessionStart !== null && this.active.size > 0) {
      if (Date.now() - this.sessionStart > hours * 3600000 && !this.plan.suspended) {
        this.plan.suspended = true;
        this.log('limit.stop', { hours });
        done.push(0);
      }
    }
    if (this.plan.wanted.length + this.plan.cards.length === 0 && this.active.size === 0) this.sessionStart = null;
    const before = this.active.size;
    const held = this.holdReason;
    this.reconcile();
    if (before !== this.active.size || held !== this.holdReason) changed = true;
    if (done.length > 0 || (this.active.size > 0 && this.ticks % 10 === 0)) this.persist();
    if (changed || done.length > 0) this.changed();
  }

  async stopRuns() {
    const runs = [...this.active.entries()];
    for (const [id, r] of runs) {
      this.plan.recorded[id] = Math.max(this.time(id), r.estimate());
      r.stop();
    }
    this.persist();
    await Promise.race([
      Promise.all(runs.map(([, r]) => r.exited)),
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]);
    for (const [, r] of runs) {
      r.terminate();
      r.dispose();
    }
    this.active.clear();
  }
  async quit() {
    clearInterval(this.timer);
    await this.stopRuns();
  }

  // Estado de cada jogo em relação às sessões.
  stateOf(id) {
    const r = this.active.get(id);
    if (r) return r.stopRequested ? 'stopping' : r.since === null ? 'connecting' : 'running';
    const queued = this.plan.wanted.includes(id) || this.plan.cards.includes(id);
    if (!queued) return '';
    return this.holdReason ? 'held' : 'queued';
  }

  snapshot() {
    const active = {};
    for (const [id, r] of this.active) {
      active[id] = { stopRequested: r.stopRequested, started: r.since !== null, mode: r.mode };
    }
    const goalSecs = {};
    const canStart = {};
    const states = {};
    const last = {};
    const ids = new Set([...this.plan.selected, ...this.plan.cards, ...this.active.keys()]);
    for (const id of ids) {
      goalSecs[id] = this.goal(id);
      canStart[id] = this.canStart(id);
      states[id] = this.stateOf(id);
      last[id] = Math.max(this.last[id] || 0, this.plan.kept[id] || 0);
    }
    return {
      revision: this.revision,
      catalogRev: this.catalogRev,
      savedRev: this.savedRev,
      logRev: this.logRev,
      user: this.user,
      accounts: this.accounts.map((a) => ({ id: a.id, name: a.name })),
      error: this.error,
      steam: this.steam,
      lordran: this.lordran,
      lordranGame: LORDRAN_GAME,
      owned: this.owned,
      ownedBusy: this.ownedBusy,
      adding: this.adding,
      importing: this.importing,
      saved: this.saved,
      total: this.total,
      goals: this.plan.goals,
      selected: this.selected.map((g) => g.id),
      wanted: this.plan.wanted,
      suspended: this.plan.suspended,
      hold: this.holdReason,
      deadlines: this.plan.deadlines,
      favorites: this.plan.favorites,
      groups: this.plan.groups,
      keepRecent: this.plan.keepRecent,
      featured: this.plan.featured,
      cards: this.plan.cards,
      collections: this.collections,
      suggest: this.suggest,
      goalSecs,
      canStart,
      states,
      last,
      active,
      messages: this.messages,
    };
  }
}

// Aba de conquistas e estatísticas. Uma consulta nunca chama funções de escrita.
class Trophies {
  // options: model, testing, lang, onChange()
  constructor(options) {
    this.model = options.model;
    this.testing = !!options.testing;
    this.lang = options.lang || 'en';
    this.onChange = options.onChange || (() => {});
    this.drip = null; // preenchido pelo desbloqueio gradual
    this.game = null;
    this.rows = [];
    this.stats = [];
    this.changes = new Map(); // id da conquista -> estado desejado (true = obtida)
    this.edits = new Map(); // id da estatística -> texto digitado
    this.auto = new Set(); // estatísticas ajustadas sozinhas para acompanhar conquistas
    this.rarity = null;
    this.friend = null;
    this.friendBusy = false;
    this.busy = false;
    this.notice = null;
    this.trusted = false;
    this.success = false;
    this.resetRev = 0;
    this.gameRev = 0;
  }
  get pending() {
    return this.changes.size + this.edits.size;
  }
  get config() {
    return this.model.config;
  }
  choose(id) {
    const g = this.model.byID.get(id);
    if (this.busy || !g) return;
    if (this.game && this.game.id === g.id) return;
    this.game = g;
    this.gameRev += 1;
    this.changes.clear();
    this.edits.clear();
    this.auto.clear();
    this.rarity = null;
    this.friend = null;
    this.rows = steam.localAwards(g.id, this.model.user, this.lang) || [];
    this.stats = steam.localStats(g.id, this.model.user, this.lang) || [];
    this.trusted =
      steam.hasStats(g.id, this.model.user) && (this.rows.length > 0 || this.stats.length > 0);
    this.notice = null;
    this.success = false;
    if (this.model.web && this.rows.length > 0) {
      this.model.web.rarity(g.id).then((r) => {
        if (r && this.game && this.game.id === g.id) {
          this.rarity = r;
          this.onChange();
        }
      });
    }
    this.onChange();
    if (this.config && this.config.get('autoQuery') && this.model.steam) this.request('query');
  }
  editable() {
    return this.trusted && !this.busy;
  }
  // Mantém as estatísticas coerentes com as conquistas que serão desbloqueadas.
  coherence() {
    if (!this.config || !this.config.get('coherence')) return;
    const need = new Map();
    for (const row of this.rows) {
      if (!row.progress || this.changes.get(row.id) !== true) continue;
      need.set(row.progress.stat, Math.max(need.get(row.progress.stat) || 0, row.progress.max));
    }
    for (const id of [...this.auto]) {
      if (!need.has(id)) {
        this.edits.delete(id);
        this.auto.delete(id);
      }
    }
    for (const [id, max] of need) {
      const stat = this.stats.find((s) => s.id === id);
      if (!stat || stat.protected || stat.value >= max) continue;
      if (this.edits.has(id) && !this.auto.has(id)) continue;
      this.edits.set(id, String(max));
      this.auto.add(id);
    }
  }
  touched() {
    this.coherence();
    this.notice = null;
    this.success = false;
    this.onChange();
  }
  want(row, desired) {
    if (row.protected) return;
    if (row.earned === desired) this.changes.delete(row.id);
    else this.changes.set(row.id, desired);
  }
  // Alterna o estado desejado de uma conquista (desbloquear ou bloquear).
  flip(awardID) {
    const a = this.rows.find((r) => r.id === awardID);
    if (!a || !this.editable() || a.protected) return;
    const now = this.changes.has(a.id) ? this.changes.get(a.id) : a.earned;
    this.want(a, !now);
    this.touched();
  }
  // mode: 'unlock', 'lock' ou 'invert', aplicado às conquistas informadas.
  mark(mode, ids) {
    if (!this.editable() || !Array.isArray(ids)) return;
    const wanted = new Set(ids.map(String));
    for (const a of this.rows) {
      if (!wanted.has(a.id) || a.protected) continue;
      const now = this.changes.has(a.id) ? this.changes.get(a.id) : a.earned;
      this.want(a, mode === 'unlock' ? true : mode === 'lock' ? false : !now);
    }
    this.touched();
  }
  editStat(statID, text) {
    const row = this.stats.find((r) => r.id === statID);
    if (!row || !this.editable() || row.protected) return;
    const value = String(text).slice(0, 40);
    const parsed = steam.parseStat(row, value);
    this.auto.delete(row.id);
    if (value.trim() === '' || (parsed !== null && parsed === row.value)) this.edits.delete(row.id);
    else this.edits.set(row.id, value);
    this.touched();
  }
  // Seleção inicial usada apenas nas capturas de tela de teste.
  preselect() {
    for (const r of this.rows.filter((x) => !x.earned && !x.protected && !x.hidden).slice(0, 2)) {
      this.changes.set(r.id, true);
    }
    this.onChange();
  }
  clear() {
    if (this.busy) return;
    this.changes.clear();
    this.edits.clear();
    this.auto.clear();
    this.onChange();
  }
  // Troca de idioma: os textos vêm do cache local, o estado obtido é preservado.
  setLanguage(lang) {
    this.lang = lang;
    if (!this.game) return;
    const names = (list) => new Map((list || []).map((r) => [r.id, r]));
    const awards = names(steam.localAwards(this.game.id, this.model.user, lang));
    const stats = names(steam.localStats(this.game.id, this.model.user, lang));
    for (const row of this.rows) {
      const l = awards.get(row.id);
      if (l) {
        row.title = l.title;
        row.detail = l.detail;
      }
    }
    for (const row of this.stats) {
      const l = stats.get(row.id);
      if (l) row.title = l.title;
    }
    this.onChange();
  }
  // Mantém só as alterações que ainda fazem sentido depois de uma resposta da Steam.
  prune() {
    const rows = new Map(this.rows.map((r) => [r.id, r]));
    for (const [id, desired] of [...this.changes]) {
      const r = rows.get(id);
      if (!r || r.protected || r.earned === desired) this.changes.delete(id);
    }
    const stats = new Map(this.stats.map((r) => [r.id, r]));
    for (const [id, text] of [...this.edits]) {
      const r = stats.get(id);
      const v = r ? steam.parseStat(r, text) : null;
      if (!r || r.protected || (v !== null && Math.abs(v - r.value) <= Math.abs(v) * 1e-6)) {
        this.edits.delete(id);
        this.auto.delete(id);
      }
    }
  }

  // ---- Cópias de segurança, desfazer e modelos ----
  backupDir() {
    return path.join(this.model.storageDir, 'backups', String(this.model.user), String(this.game.id));
  }
  // Estado atual (ou desejado, com as alterações pendentes) no formato de arquivo.
  state(withPending) {
    const achievements = {};
    for (const r of this.rows) {
      achievements[r.id] = withPending && this.changes.has(r.id) ? this.changes.get(r.id) : r.earned;
    }
    const stats = {};
    for (const r of this.stats) {
      const edited = withPending && this.edits.has(r.id) ? steam.parseStat(r, this.edits.get(r.id)) : null;
      stats[r.id] = edited === null ? r.value : edited;
    }
    return {
      format: 'playmarco-state',
      version: 1,
      app: this.game.id,
      name: this.game.name,
      time: Date.now(),
      achievements,
      stats,
    };
  }
  saveBackup() {
    if (this.testing || !this.game || !this.trusted) return;
    try {
      const dir = this.backupDir();
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${Date.now()}.json`), JSON.stringify(this.state(false)));
      const old = fs.readdirSync(dir).sort().reverse().slice(20);
      for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
    } catch {}
  }
  hasBackup() {
    try {
      return !!this.game && fs.readdirSync(this.backupDir()).some((f) => f.endsWith('.json'));
    } catch {
      return false;
    }
  }
  // Carrega um estado como alterações pendentes; nada é enviado até o usuário gravar.
  apply(data, noticeCode) {
    if (!this.game || !this.editable()) return;
    if (!data || data.format !== 'playmarco-state' || typeof data.achievements !== 'object') {
      this.notice = { code: 'a.badFile' };
      this.onChange();
      return;
    }
    if (data.app !== undefined && Number(data.app) !== this.game.id) {
      this.notice = { code: 'a.wrongGame', params: { name: String(data.name || data.app).slice(0, 80) } };
      this.onChange();
      return;
    }
    this.changes.clear();
    this.edits.clear();
    this.auto.clear();
    let skipped = 0;
    for (const r of this.rows) {
      const want = data.achievements[r.id];
      if (typeof want !== 'boolean' || want === r.earned) continue;
      if (r.protected) skipped += 1;
      else this.changes.set(r.id, want);
    }
    for (const r of this.stats) {
      const want = (data.stats || {})[r.id];
      if (typeof want !== 'number' || Math.abs(want - r.value) <= Math.abs(want) * 1e-6) continue;
      if (steam.parseStat(r, String(want)) === null) skipped += 1;
      else this.edits.set(r.id, String(want));
    }
    this.notice = { code: noticeCode, params: { n: this.pending, skipped } };
    this.success = false;
    this.onChange();
  }
  // Prepara a volta ao estado de antes da última gravação.
  undo() {
    if (!this.game) return;
    try {
      const dir = this.backupDir();
      const latest = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().pop();
      this.apply(JSON.parse(fs.readFileSync(path.join(dir, latest), 'utf8')), 'a.undoReady');
    } catch {
      this.notice = { code: 'a.noBackup' };
      this.onChange();
    }
  }

  // ---- Comparação com um amigo (Web API, perfil público) ----
  async compare(text) {
    const web = this.model.web;
    const key = this.config.get('webApiKey');
    if (!this.game || !web || this.friendBusy) return;
    if (!key) {
      this.notice = { code: 'f.needKey' };
      this.onChange();
      return;
    }
    const g = this.game;
    this.friendBusy = true;
    this.onChange();
    const id64 = await web.resolveProfile(text, key);
    const result = id64 ? await web.playerAchievements(id64, g.id, key) : { error: 'f.notFound' };
    this.friendBusy = false;
    if (this.game && this.game.id === g.id) {
      if (result.error) {
        this.friend = null;
        this.notice = { code: result.error };
      } else {
        this.friend = result;
        this.notice = { code: 'f.loaded', params: { name: result.name, n: result.earned.length } };
      }
    }
    this.onChange();
  }
  clearFriend() {
    this.friend = null;
    this.onChange();
  }

  // Atualiza a lista com uma resposta da Steam vinda de fora (desbloqueio gradual).
  absorb(app, response) {
    if (!this.game || this.game.id !== app || this.busy) return;
    const rows = response && Array.isArray(response.rows) ? response.rows : [];
    if (rows.length === 0) return;
    this.rows = rows;
    this.stats = Array.isArray(response.stats) ? response.stats : this.stats;
    this.trusted = true;
    this.prune();
    this.onChange();
  }

  // kind: 'query' (só leitura), 'store' (envia as alterações) ou 'reset'.
  // options.drip: { hours, order: [ids], minHours } agenda os desbloqueios em vez de enviá-los já.
  request(kind, options) {
    const account = this.model.user;
    const opts = options && typeof options === 'object' ? options : { achievements: options === true };
    if (this.testing || this.busy || !this.game || !(account > 0)) return;
    const body = { unlock: [], lock: [], stats: {}, reset: null };
    const g = this.game;
    if (kind === 'store') {
      if (!this.trusted || this.pending === 0) return;
      for (const [id, desired] of this.changes) (desired ? body.unlock : body.lock).push(id);
      for (const [id, text] of this.edits) {
        const row = this.stats.find((r) => r.id === id);
        const v = row ? steam.parseStat(row, text) : null;
        if (v === null) {
          this.notice = { code: 'a.badStat', params: { name: row ? row.title : id } };
          this.success = false;
          this.onChange();
          return;
        }
        body.stats[id] = v;
      }
      if (opts.drip && this.drip && body.unlock.length > 0) {
        const count = this.drip.schedule(g.id, body.unlock, opts.drip);
        for (const id of body.unlock) this.changes.delete(id);
        // Estatísticas ajustadas por coerência acompanham os desbloqueios, não vão agora.
        for (const id of [...this.auto]) {
          delete body.stats[id];
          this.edits.delete(id);
        }
        this.auto.clear();
        body.unlock = [];
        if (body.lock.length + Object.keys(body.stats).length === 0) {
          this.notice = { code: 'd.scheduled', params: { n: count } };
          this.success = true;
          this.resetRev += 1;
          this.onChange();
          return;
        }
      }
    } else if (kind === 'reset') {
      if (!this.trusted) return;
      body.reset = { achievements: opts.achievements === true };
    } else if (kind !== 'query') {
      return;
    }
    if (kind !== 'query') this.saveBackup();
    this.success = false;
    let pending;
    try {
      pending = runHelper(
        ['--conquistas', String(g.id), String(account), String(process.pid)],
        g.id,
        { 'selecao.json': body },
        { METAS_LANG: this.lang },
        45000
      );
    } catch {
      this.notice = { code: 't.spawn' };
      this.onChange();
      return;
    }
    this.busy = true;
    this.notice = { code: kind === 'query' ? 't.querying' : 't.waiting' };
    this.onChange();
    pending.then((response) => {
      this.busy = false;
      this.notice = (response && response.message) || { code: 't.aborted' };
      this.success = !!(response && response.confirmed === true);
      const rows = response && Array.isArray(response.rows) ? response.rows : [];
      const stats = response && Array.isArray(response.stats) ? response.stats : [];
      if (kind !== 'query') {
        this.model.log(kind === 'reset' ? 'awards.reset' : 'awards.store', {
          id: g.id,
          ok: this.success,
          unlock: body.unlock.length,
          lock: body.lock.length,
          stats: Object.keys(body.stats).length,
        });
      }
      if (rows.length > 0 || stats.length > 0) {
        this.rows = rows;
        this.stats = stats;
        this.trusted = true;
        if (kind === 'reset' && this.success) {
          this.changes.clear();
          this.edits.clear();
        }
        this.prune();
        if (kind !== 'query') this.resetRev += 1;
      } else {
        this.trusted = false;
        this.changes.clear();
        this.edits.clear();
        this.auto.clear();
      }
      this.onChange();
    });
  }
  snapshot() {
    return {
      game: this.game ? this.game.id : null,
      gameRev: this.gameRev,
      resetRev: this.resetRev,
      rows: this.rows,
      stats: this.stats,
      changes: Object.fromEntries(this.changes),
      edits: Object.fromEntries(this.edits),
      auto: [...this.auto],
      rarity: this.rarity,
      friend: this.friend,
      friendBusy: this.friendBusy,
      canUndo: this.hasBackup(),
      drip: this.drip && this.game ? this.drip.queue(this.game.id) : null,
      busy: this.busy,
      notice: this.notice,
      trusted: this.trusted,
      success: this.success,
    };
  }
}

module.exports = { Model, Trophies, Run, runHelper, detectClients, inWindow };
