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
    this.apps = null;
    this.owner = null;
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
      // Cliente aberto mas sem login nos servidores: é temporário, vale tentar de novo.
      const offline = !!u && !logged(u);
      this.stop();
      throw new Problem(offline ? 'p.offline' : 'p.check');
    }
    this.poll = callbacks;
    this.online = logged;
    this.user = u;
    this.apps = apps;
    this.owner = owner;
  }

  // O usuário conectado possui este app?
  owns(id) {
    return !!(this.active && this.apps && this.owner && this.owner(this.apps, id));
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
    const outBool = k.out(k.pointer('bool'));
    this.api = s;
    this.access = s.accessor('UserStats', 13);
    this.count = s.read('ISteamUserStats_GetNumAchievements', 'uint32', ['void *']);
    this.name = s.read('ISteamUserStats_GetAchievementName', 'str', ['void *', 'uint32']);
    this.attr = s.read('ISteamUserStats_GetAchievementDisplayAttribute', 'str', [
      'void *',
      'str',
      'str',
    ]);
    this.readOne = s.read('ISteamUserStats_GetAchievement', 'bool', ['void *', 'str', outBool]);
    this.readTimed = s.optional('ISteamUserStats_GetAchievementAndUnlockTime', 'bool', [
      'void *',
      'str',
      outBool,
      k.out(k.pointer('uint32')),
    ]);
    this.set = s.read('ISteamUserStats_SetAchievement', 'bool', ['void *', 'str']);
    this.clear = s.read('ISteamUserStats_ClearAchievement', 'bool', ['void *', 'str']);
    this.getInt = s.read('ISteamUserStats_GetStatInt32', 'bool', [
      'void *',
      'str',
      k.out(k.pointer('int32')),
    ]);
    this.getFloat = s.read('ISteamUserStats_GetStatFloat', 'bool', [
      'void *',
      'str',
      k.out(k.pointer('float')),
    ]);
    this.setInt = s.read('ISteamUserStats_SetStatInt32', 'bool', ['void *', 'str', 'int32']);
    this.setFloat = s.read('ISteamUserStats_SetStatFloat', 'bool', ['void *', 'str', 'float']);
    this.resetAll = s.read('ISteamUserStats_ResetAllStats', 'bool', ['void *', 'bool']);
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

  // Estado de uma conquista: obtida e, quando disponível, o horário do desbloqueio.
  has(stats, id) {
    const out = [false];
    if (this.readTimed) {
      const when = [0];
      if (this.readTimed(stats, id, out, when)) {
        return { earned: !!out[0], unlockTime: out[0] ? Number(when[0]) || 0 : 0 };
      }
    }
    return this.readOne(stats, id, out) ? { earned: !!out[0], unlockTime: 0 } : null;
  }

  value(stats, row) {
    const out = [0];
    const ok = row.kind === 'int' ? this.getInt(stats, row.id, out) : this.getFloat(stats, row.id, out);
    return ok ? Number(out[0]) : null;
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
        iconGray: '',
        unlockTime: 0,
        earned: state.earned,
        protected: false,
        hidden: field('hidden') === '1',
      };
      if (!row.title) row.title = id;
      row.earned = state.earned;
      row.unlockTime = state.earned ? state.unlockTime || row.unlockTime || 0 : 0;
      result.push(row);
    }
    return result;
  }

  // Estatísticas do esquema local com os valores atuais lidos da Steam.
  numbers(stats, account, lang) {
    const result = [];
    for (const row of steam.localStats(this.api.appID, account, lang) || []) {
      const v = this.value(stats, row);
      if (v === null) continue;
      row.value = v;
      result.push(row);
    }
    return result;
  }

  // Espera a confirmação do servidor (UserStatsStored). Devolve o código ou null.
  confirmation(pipe, tries) {
    for (let i = 0; i < tries; i++) {
      const code = this.dispatch(pipe);
      if (code !== null) return code;
      sleep(0.1);
    }
    return null;
  }

  // request: { unlock: [ids], lock: [ids], stats: { id: valor }, reset: null | { achievements } }
  // Sem pedido, apenas consulta: nenhuma função de escrita é chamada.
  execute(account, request, lang) {
    const unlock = new Set(request.unlock || []);
    const lock = new Set(request.lock || []);
    const edits = request.stats || {};
    const editIDs = Object.keys(edits);
    this.begin();
    const pipe = this.pipeID();
    const stats = pipe !== 0 ? this.access() : null;
    if (!stats) throw new Problem('p.unavailable');
    const schema = steam.localStats(this.api.appID, account, lang) || [];
    for (let i = 0; i < 60; i++) {
      this.dispatch(pipe);
      if (this.count(stats) > 0) {
        const key = this.name(stats, 0);
        if (key !== null && key !== undefined && this.has(stats, key)) break;
      } else if (schema.length > 0 && i >= 10 && this.value(stats, schema[0]) !== null) {
        break;
      }
      sleep(0.1);
    }
    const rows = this.list(stats, account, lang);
    const numbers = this.numbers(stats, account, lang);
    const reply = (message, confirmed, r, n) => ({
      rows: r || rows,
      stats: n || numbers,
      message,
      confirmed: !!confirmed,
    });
    const online = () => {
      const u = this.api.user;
      if (!u || !this.api.online || this.api.online(u) !== true) throw new Problem('p.interrupted');
    };

    if (request.reset) {
      online();
      this.dispatch(pipe);
      if (!this.resetAll(stats, request.reset.achievements === true)) {
        return reply({ code: 'a.resetFailed' });
      }
      const code = this.confirmation(pipe, 100);
      if (code !== null && code !== 1) throw new Problem('p.code', { code });
      return reply(
        { code: 'a.reset' },
        true,
        this.list(stats, account, lang),
        this.numbers(stats, account, lang)
      );
    }

    const total = unlock.size + lock.size + editIDs.length;
    if (total === 0) {
      const empty = rows.length === 0 && numbers.length === 0;
      return reply({ code: empty ? 'a.none' : 'a.updated' });
    }

    const open = rows.filter((r) => unlock.has(r.id) && !r.earned && !r.protected);
    const shut = rows.filter((r) => lock.has(r.id) && r.earned && !r.protected);
    const values = [];
    for (const id of editIDs) {
      const row = numbers.find((r) => r.id === id);
      const v = row ? steam.parseStat(row, String(edits[id])) : null;
      if (v === null) return reply({ code: 'a.changed' });
      values.push({ row, value: v });
    }
    if (open.length !== unlock.size || shut.length !== lock.size) {
      return reply({ code: 'a.changed' });
    }
    online();
    this.dispatch(pipe);
    let accepted = 0;
    for (const row of open) if (this.set(stats, row.id)) accepted += 1;
    for (const row of shut) if (this.clear(stats, row.id)) accepted += 1;
    for (const { row, value } of values) {
      const ok = row.kind === 'int' ? this.setInt(stats, row.id, value) : this.setFloat(stats, row.id, value);
      if (ok) accepted += 1;
    }
    if (accepted === 0) return reply({ code: 'a.rejected' });
    if (!this.store(stats)) throw new Problem('p.notConfirmed');
    const code = this.confirmation(pipe, 200);
    if (code === null) throw new Problem('p.noConfirmation');
    if (code !== 1) throw new Problem('p.code', { code });
    const final = this.list(stats, account, lang);
    const after = this.numbers(stats, account, lang);
    let done = final.filter((r) => (unlock.has(r.id) && r.earned) || (lock.has(r.id) && !r.earned)).length;
    for (const { row, value } of values) {
      const now = after.find((r) => r.id === row.id);
      if (now && Math.abs(now.value - value) <= Math.abs(value) * 1e-6) done += 1;
    }
    return reply({ code: 'a.confirmed', params: { added: done, total } }, done === total, final, after);
  }
}

module.exports = { Problem, Session, SteamAwards, sleep };
