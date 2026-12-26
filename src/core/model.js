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
    const out = await output('tasklist', ['/FO', 'CSV', '/NH', '/FI', 'IMAGENAME eq steam.exe']);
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

class Run {
  constructor(id, user, base, goal, trial) {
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

function cleanPlan(raw) {
  const plan = { goals: {}, selected: [], recorded: {} };
  if (!raw || typeof raw !== 'object') return plan;
  for (const [k, v] of Object.entries(pairs(raw.goals))) {
    if (steam.toID(k) !== null && typeof v === 'string') plan.goals[k] = v;
  }
  for (const [k, v] of Object.entries(pairs(raw.recorded))) {
    if (steam.toID(k) !== null && Number.isInteger(v) && v >= 0) plan.recorded[k] = v;
  }
  if (Array.isArray(raw.selected)) {
    for (const id of raw.selected) {
      if (steam.toID(id) !== null && !plan.selected.includes(Number(id))) plan.selected.push(Number(id));
    }
  }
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

class Model {
  // options: storageDir, testing, empty, onChange()
  constructor(options) {
    this.testing = !!options.testing;
    this.storageDir = options.storageDir;
    this.onChange = options.onChange || (() => {});
    const ids = steam.accountIDs();
    this.user = ids.length === 1 ? ids[0] : 0;
    this.plan = cleanPlan(null);
    this.games = [];
    this.byID = new Map();
    this.saved = {};
    this.total = {};
    this.active = new Map();
    this.messages = {};
    this.lordran = false;
    this.steam = false;
    this.ticks = 0;
    this.error = '';
    this.revision = 0;
    this.savedRev = 0;
    this.catalogRev = 0;
    this.clientsChanged = false;
    this.lordranChanged = false;
    this.checking = null;
    if (!this.testing) {
      let raw = null;
      try {
        raw = JSON.parse(fs.readFileSync(this.storageFile(), 'utf8'));
      } catch {
        raw = legacyPlan(this.user);
      }
      this.plan = cleanPlan(raw);
    }
    this.reload();
    if (this.testing && !options.empty) {
      const q = steam.normalize('dark souls');
      for (const g of this.games.filter((x) => steam.matches(x, q)).slice(0, 2)) {
        this.toggle(g.id);
        this.edit(g.id, '70');
      }
    }
    this.timer = setInterval(() => this.tick(), 1000);
  }

  storageFile() {
    return path.join(this.storageDir, `plan_${this.user}.json`);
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
    this.games = steam.catalog();
    this.byID = new Map(this.games.map((g) => [g.id, g]));
    this.catalogRev += 1;
    this.saved = steam.times(this.user);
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
    this.changed();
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
  canStart(id) {
    return (
      !this.active.has(id) &&
      !this.locked(id) &&
      (this.goal(id) || 0) > this.time(id) &&
      this.byID.has(id) &&
      this.user !== 0 &&
      Object.keys(this.saved).length > 0
    );
  }

  toggle(id) {
    if (this.active.has(id) || this.locked(id)) return;
    if (this.plan.selected.includes(id)) {
      this.plan.selected = this.plan.selected.filter((x) => x !== id);
    } else {
      this.plan.selected.unshift(id);
    }
    delete this.messages[id];
    this.persist();
    this.changed();
  }
  edit(id, text) {
    if (this.active.has(id)) return;
    this.plan.goals[id] = String(text);
    delete this.messages[id];
    this.persist();
    this.changed();
  }

  async start(ids) {
    if (this.testing) return;
    await this.clients();
    this.clientsChanged = false;
    if (!this.steam) {
      this.error = 'err.openSteam';
      this.changed();
      return;
    }
    if (this.user === 0 || Object.keys(this.saved).length === 0) return;
    this.error = '';
    const latest = steam.times(this.user);
    if (Object.keys(latest).length === 0) {
      this.error = 'err.sync';
      this.changed();
      return;
    }
    this.saved = latest;
    this.savedRev += 1;
    for (const id of ids) {
      if (!this.plan.selected.includes(id) || !this.byID.has(id)) continue;
      this.total[id] = Math.max(this.time(id), this.saved[id] || 0);
      const goal = this.goal(id);
      if (!this.canStart(id) || goal === null) continue;
      if (this.active.size + (this.lordran ? 1 : 0) >= 32) {
        this.error = 'err.limit';
        break;
      }
      try {
        delete this.messages[id];
        this.active.set(id, new Run(id, this.user, this.time(id), goal, false));
      } catch {
        this.messages[id] = { code: 'msg.spawn' };
      }
    }
    this.changed();
  }
  startReady() {
    return this.start(this.ready.map((g) => g.id));
  }

  sync(id) {
    if (this.active.has(id)) return;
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
    const run = this.active.get(id);
    if (run) run.stop();
    this.changed();
  }
  pauseAll() {
    for (const id of [...this.active.keys()]) this.pause(id);
  }

  tick() {
    this.ticks += 1;
    if (this.ticks % 3 === 0) this.clients();
    let changed = this.clientsChanged || this.active.size > 0;
    this.clientsChanged = false;
    if (this.ticks % 15 === 0 || this.lordranChanged) {
      this.lordranChanged = false;
      const updated = steam.times(this.user);
      const keys = Object.keys(updated);
      const differs =
        keys.length !== Object.keys(this.saved).length || keys.some((k) => updated[k] !== this.saved[k]);
      if (keys.length > 0 && differs) {
        this.saved = updated;
        this.savedRev += 1;
        for (const [i, v] of Object.entries(updated)) this.total[i] = Math.max(this.time(i), v);
        changed = true;
      }
    }
    const done = [];
    for (const [id, r] of this.active) {
      this.total[id] = Math.max(r.estimate(), this.time(id));
      if (r.since !== null) this.plan.recorded[id] = this.time(id);
      if (!r.running) {
        if (r.status === 0) {
          this.total[id] = Math.max(this.time(id), r.goal);
          this.plan.recorded[id] = this.time(id);
          this.messages[id] = { code: 'msg.done' };
        } else {
          let failure = null;
          try {
            failure = JSON.parse(r.read('erro'));
          } catch {}
          if (failure && failure.code) this.messages[id] = failure;
          else if (!r.stopRequested) {
            this.messages[id] = { code: r.status === 12 ? 'msg.dropped' : 'msg.interrupted' };
          }
        }
        done.push(id);
      } else if (this.time(id) >= r.goal || !this.steam || this.locked(id)) {
        r.stop();
      } else if (r.since === null && uptime() - r.launched > 35) {
        this.messages[id] = { code: 'msg.noReply' };
        r.stop();
      }
    }
    for (const id of done) {
      this.active.get(id).dispose();
      this.active.delete(id);
    }
    if (done.length > 0 || (this.active.size > 0 && this.ticks % 10 === 0)) this.persist();
    if (changed) this.changed();
  }

  async quit() {
    clearInterval(this.timer);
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

  snapshot() {
    const active = {};
    for (const [id, r] of this.active) {
      active[id] = { stopRequested: r.stopRequested, started: r.since !== null };
    }
    const goalSecs = {};
    const canStart = {};
    for (const id of this.plan.selected) {
      goalSecs[id] = this.goal(id);
      canStart[id] = this.canStart(id);
    }
    return {
      revision: this.revision,
      catalogRev: this.catalogRev,
      savedRev: this.savedRev,
      user: this.user,
      error: this.error,
      steam: this.steam,
      lordran: this.lordran,
      lordranGame: LORDRAN_GAME,
      saved: this.saved,
      total: this.total,
      goals: this.plan.goals,
      selected: this.selected.map((g) => g.id),
      goalSecs,
      canStart,
      active,
      messages: this.messages,
    };
  }
}

// Aba de conquistas. Consultas sem seleção nunca chamam SetAchievement ou StoreStats.
class Trophies {
  // options: model, testing, lang, onChange()
  constructor(options) {
    this.model = options.model;
    this.testing = !!options.testing;
    this.lang = options.lang || 'en';
    this.onChange = options.onChange || (() => {});
    this.game = null;
    this.rows = [];
    this.selection = new Set();
    this.busy = false;
    this.notice = null;
    this.trusted = false;
    this.success = false;
    this.resetRev = 0;
    this.gameRev = 0;
  }
  get chosen() {
    return steam.eligible(this.rows, this.selection);
  }
  choose(id) {
    const g = this.model.byID.get(id);
    if (this.busy || !g) return;
    if (this.game && this.game.id === g.id) return;
    this.game = g;
    this.gameRev += 1;
    this.selection.clear();
    this.rows = steam.localAwards(g.id, this.model.user, this.lang) || [];
    this.trusted = steam.hasStats(g.id, this.model.user) && this.rows.length > 0;
    this.notice = null;
    this.success = false;
    this.onChange();
  }
  flip(awardID) {
    const a = this.rows.find((r) => r.id === awardID);
    if (!a || !this.trusted || this.busy || a.earned || a.protected) return;
    if (this.selection.has(a.id)) this.selection.delete(a.id);
    else this.selection.add(a.id);
    this.notice = null;
    this.success = false;
    this.onChange();
  }
  // Seleção inicial usada apenas nas capturas de tela de teste.
  preselect() {
    this.selection = new Set(
      this.rows.filter((r) => !r.earned && !r.protected && !r.hidden).slice(0, 2).map((r) => r.id)
    );
    this.onChange();
  }
  clear() {
    if (this.busy) return;
    this.selection.clear();
    this.onChange();
  }
  // Troca de idioma: os textos vêm do cache local, o estado obtido é preservado.
  setLanguage(lang) {
    this.lang = lang;
    if (!this.game) return;
    const local = new Map(
      (steam.localAwards(this.game.id, this.model.user, lang) || []).map((r) => [r.id, r])
    );
    for (const row of this.rows) {
      const l = local.get(row.id);
      if (l) {
        row.title = l.title;
        row.detail = l.detail;
      }
    }
    this.onChange();
  }
  request(submit) {
    const account = this.model.user;
    if (this.testing || this.busy || !this.game || !(account > 0)) return;
    const keys = submit ? this.chosen.map((r) => r.id) : [];
    if (submit && (!this.trusted || keys.length === 0 || keys.length !== this.selection.size)) return;
    const g = this.game;
    this.success = false;
    let dir = null;
    try {
      dir = tempFolder('Playmarco-Conquistas-');
      fs.writeFileSync(path.join(dir, 'steam_appid.txt'), String(g.id));
      fs.writeFileSync(path.join(dir, 'selecao.json'), JSON.stringify(keys));
      const p = launch(['--conquistas', String(g.id), String(account), String(process.pid)], dir, {
        METAS_LANG: this.lang,
      });
      this.busy = true;
      this.notice = { code: submit ? 't.waiting' : 't.querying' };
      let finished = false;
      const timeout = setTimeout(() => {
        try {
          p.kill();
        } catch {}
      }, 45000);
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        let response = null;
        try {
          response = JSON.parse(fs.readFileSync(path.join(dir, 'resultado.json'), 'utf8'));
        } catch {}
        removeFolder(dir);
        this.busy = false;
        this.notice = (response && response.message) || { code: 't.aborted' };
        this.success = !!(response && response.confirmed === true);
        if (response && Array.isArray(response.rows) && response.rows.length > 0) {
          this.rows = response.rows;
          this.trusted = true;
          this.selection = new Set(steam.eligible(this.rows, this.selection).map((r) => r.id));
          if (submit) this.resetRev += 1;
        } else {
          this.trusted = false;
          this.selection.clear();
        }
        this.onChange();
      };
      p.on('exit', finish);
      p.on('error', finish);
    } catch {
      this.busy = false;
      this.notice = { code: 't.spawn' };
      if (dir) removeFolder(dir);
    }
    this.onChange();
  }
  snapshot() {
    return {
      game: this.game ? this.game.id : null,
      gameRev: this.gameRev,
      resetRev: this.resetRev,
      rows: this.rows,
      selection: [...this.selection],
      busy: this.busy,
      notice: this.notice,
      trusted: this.trusted,
      success: this.success,
    };
  }
}

module.exports = { Model, Trophies, Run, detectClients };
