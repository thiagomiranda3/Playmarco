'use strict';
// Ponte para a biblioteca nativa da Steam (libsteam_api / steam_api64) via FFI.
const fs = require('fs');
const path = require('path');
const steam = require('./steam');

class Problem extends Error {
  constructor(code, params) {
    super(code);
    this.code = code;
    this.params = params || {};
  }
}

let koffi = null;
let CallbackMsg = null;
function ffi() {
  if (!koffi) {
    koffi = require('koffi');
    // CallbackMsg_t: usuário, número do callback, ponteiro dos dados e tamanho.
    CallbackMsg = koffi.struct('CallbackMsg_t', {
      user: 'int32',
      id: 'int32',
      param: 'void *',
      size: 'int32',
    });
  }
  return koffi;
}

function sleep(seconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, seconds * 1000));
}

class Session {
  constructor(id) {
    this.appID = id;
    this.active = false;
    this.shutdown = null;
    this.poll = null;
    this.online = null;
    this.user = null;
    let text = null;
    try {
      text = fs.readFileSync(path.join(process.cwd(), 'steam_appid.txt'), 'utf8');
    } catch {}
    if (text !== String(id)) throw new Problem('p.load');
    const k = ffi();
    let fallback = null;
    this.lib = null;
    for (const file of steam.apiLibraries()) {
      let lib;
      try {
        lib = k.load(file);
      } catch {
        continue;
      }
      if (!fallback) fallback = lib;
      try {
        lib.func('SteamAPI_ManualDispatch_Init', 'void', []);
        lib.func('SteamAPI_ISteamUserStats_StoreStats', 'bool', ['void *']);
        this.lib = lib;
        break;
      } catch {}
    }
    if (!this.lib) this.lib = fallback;
    if (!this.lib) throw new Problem('p.load');
  }

  optional(name, result, params) {
    try {
      return this.lib.func('SteamAPI_' + name, result, params);
    } catch {
      return null;
    }
  }

  read(name, result, params) {
    const f = this.optional(name, result, params);
    if (!f) throw new Problem('p.version');
    return f;
  }

  // Acesso a uma interface. A versão do cliente é a preferida; outras cópias da
  // biblioteca exportam um único número de versão, então as demais servem de reserva.
  accessor(name, version) {
    const tag = (v) => `Steam${name}_v${String(v).padStart(3, '0')}`;
    let f = this.optional(tag(version), 'void *', []);
    for (let v = 40; !f && v >= 5; v--) f = this.optional(tag(v), 'void *', []);
    if (!f) throw new Problem('p.version');
    return f;
  }

  start(account, dryRun) {
    const initFlat = this.optional('InitFlat', 'int', ['void *']);
    const initOld = initFlat ? null : this.read('Init', 'bool', []);
    const close = this.read('Shutdown', 'void', []);
    const callbacks = this.read('RunCallbacks', 'void', []);
    const getUser = this.accessor('User', 24);
    const getApps = this.accessor('Apps', 9);
    const getUtils = this.accessor('Utils', 11);
    const logged = this.read('ISteamUser_BLoggedOn', 'bool', ['void *']);
    const owner = this.read('ISteamApps_BIsSubscribedApp', 'bool', ['void *', 'uint32']);
    const uid = this.read('ISteamUser_GetSteamID', 'uint64', ['void *']);
    const game = this.read('ISteamUtils_GetAppID', 'uint32', ['void *']);
    if (dryRun) return;
    const ok = initFlat ? initFlat(Buffer.alloc(1024)) === 0 : initOld();
    if (!ok) throw new Problem('p.refused');
    this.shutdown = close;
    this.active = true;
    const u = getUser();
    const apps = getApps();
    const utils = getUtils();
    const valid =
      u &&
      apps &&
      utils &&
      game(utils) === this.appID &&
      Number(BigInt.asUintN(32, BigInt(uid(u)))) === account &&
      logged(u) &&
      owner(apps, this.appID);
    if (!valid) {
      this.stop();
      throw new Problem('p.check');
    }
    this.poll = callbacks;
    this.online = logged;
    this.user = u;
  }

  connected() {
    if (!this.active || !this.user) return false;
    if (this.poll) this.poll();
    return this.online ? this.online(this.user) === true : false;
  }

  stop() {
    if (this.active) {
      this.active = false;
      if (this.shutdown) this.shutdown();
    }
  }
}

class SteamAwards {
  constructor(s) {
    const k = ffi();
    this.api = s;
    this.access = s.accessor('UserStats', 13);
    this.count = s.read('ISteamUserStats_GetNumAchievements', 'uint32', ['void *']);
    this.name = s.read('ISteamUserStats_GetAchievementName', 'str', ['void *', 'uint32']);
    this.attr = s.read('ISteamUserStats_GetAchievementDisplayAttribute', 'str', [
      'void *',
      'str',
      'str',
    ]);
    this.readOne = s.read('ISteamUserStats_GetAchievement', 'bool', [
      'void *',
      'str',
      k.out(k.pointer('bool')),
    ]);
    this.set = s.read('ISteamUserStats_SetAchievement', 'bool', ['void *', 'str']);
    this.store = s.read('ISteamUserStats_StoreStats', 'bool', ['void *']);
    this.begin = s.read('ManualDispatch_Init', 'void', []);
    this.pipeID = s.read('GetHSteamPipe', 'int32', []);
    this.frame = s.read('ManualDispatch_RunFrame', 'void', ['int32']);
    this.receive = s.read('ManualDispatch_GetNextCallback', 'bool', [
      'int32',
      k.out(k.pointer(CallbackMsg)),
    ]);
    this.release = s.read('ManualDispatch_FreeLastCallback', 'void', ['int32']);
  }

  has(stats, id) {
    const out = [false];
    return this.readOne(stats, id, out) ? { earned: !!out[0] } : null;
  }

  // ISteamUserStats::UserStatsStored_t. Confere o AppID e o resultado do servidor.
  dispatch(pipe) {
    const k = ffi();
    this.frame(pipe);
    let answer = null;
    for (;;) {
      const msg = {};
      if (!this.receive(pipe, msg)) break;
      try {
        if (msg.id !== 1102 || msg.size < 12 || !msg.param) continue;
        if (BigInt(k.decode(msg.param, 'uint64')) !== BigInt(this.api.appID)) continue;
        answer = k.decode(msg.param, 8, 'int32');
      } finally {
        this.release(pipe);
      }
    }
    return answer;
  }

  list(stats, account, lang) {
    const n = this.count(stats);
    if (n >= 100000) throw new Problem('p.format');
    const local = new Map(
      (steam.localAwards(this.api.appID, account, lang) || []).map((r) => [r.id, r])
    );
    const result = [];
    const seen = new Set();
    for (let j = 0; j < n; j++) {
      const id = this.name(stats, j);
      if (id === null || id === undefined) throw new Problem('p.notLoaded');
      const state = id && !seen.has(id) ? this.has(stats, id) : null;
      if (!state) throw new Problem('p.verify');
      seen.add(id);
      const field = (name) => this.attr(stats, id, name) || '';
      const row = local.get(id) || {
        id,
        title: field('name'),
        detail: field('desc'),
        icon: '',
        earned: state.earned,
        protected: false,
        hidden: field('hidden') === '1',
      };
      if (!row.title) row.title = id;
      row.earned = state.earned;
      result.push(row);
    }
    return result;
  }

  // Sem seleção, apenas consulta: nunca chama SetAchievement nem StoreStats.
  execute(account, ids, lang) {
    this.begin();
    const pipe = this.pipeID();
    const stats = pipe !== 0 ? this.access() : null;
    if (!stats) throw new Problem('p.unavailable');
    for (let i = 0; i < 60; i++) {
      this.dispatch(pipe);
      if (this.count(stats) > 0) {
        const key = this.name(stats, 0);
        if (key !== null && key !== undefined && this.has(stats, key)) break;
      }
      sleep(0.1);
    }
    const rows = this.list(stats, account, lang);
    if (ids.size === 0) {
      return {
        rows,
        message: { code: rows.length === 0 ? 'a.none' : 'a.updated' },
        confirmed: false,
      };
    }
    const chosen = steam.eligible(rows, ids);
    if (chosen.length !== ids.size) {
      return { rows, message: { code: 'a.changed' }, confirmed: false };
    }
    const u = this.api.user;
    if (!u || !this.api.online || this.api.online(u) !== true) throw new Problem('p.interrupted');
    this.dispatch(pipe);
    const accepted = chosen.filter((row) => this.set(stats, row.id));
    if (accepted.length === 0) {
      return { rows, message: { code: 'a.rejected' }, confirmed: false };
    }
    if (!this.store(stats)) throw new Problem('p.notConfirmed');
    for (let i = 0; i < 200; i++) {
      const code = this.dispatch(pipe);
      if (code !== null) {
        if (code !== 1) throw new Problem('p.code', { code });
        const final = this.list(stats, account, lang);
        const added = final.filter((r) => ids.has(r.id) && r.earned).length;
        return {
          rows: final,
          message: { code: 'a.confirmed', params: { added, total: ids.size } },
          confirmed: added === ids.size,
        };
      }
      sleep(0.1);
    }
    throw new Problem('p.noConfirmation');
  }
}

module.exports = { Problem, Session, SteamAwards, sleep };
