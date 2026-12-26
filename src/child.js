'use strict';
// Processos auxiliares. Um processo por sessão de jogo e um por consulta de conquistas.
// Executado pelo próprio binário do app (ELECTRON_RUN_AS_NODE) ou pelo node nos testes.
const fs = require('fs');
const steam = require('./core/steam');
const { Problem, Session, SteamAwards, sleep } = require('./core/steamapi');

const args = process.argv.slice(2);
const uptime = () => Number(process.hrtime.bigint()) / 1e9;
const toInt = (s) => (/^-?\d+$/.test(String(s)) ? Number(s) : null);

function atomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// O processo principal ainda é o pai e continua vivo.
function parentAlive(parent) {
  if (process.ppid !== parent) return false;
  try {
    process.kill(parent, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function problem(error, fallback) {
  return error instanceof Problem
    ? { code: error.code, params: error.params }
    : { code: fallback };
}

// Argumentos comuns dos auxiliares: conta com dados neste computador e processo pai vivo.
// A sessão da Steam ainda confere, ao conectar, se é essa a conta que está logada.
function guard(account, parent, count) {
  const accounts = steam.accountIDs();
  return (
    args.length === count &&
    account !== null &&
    parent !== null &&
    parent === process.ppid &&
    accounts.includes(account)
  );
}

function finish(reply) {
  try {
    atomic('resultado.json', JSON.stringify(reply));
    return 0;
  } catch {
    return 4;
  }
}

function strings(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) throw new Error('json');
  return list;
}

// Consulta ou altera conquistas e estatísticas de um jogo.
function awardHelper() {
  const app = steam.toID(args[1]);
  const account = steam.toID(args[2]);
  const parent = toInt(args[3]);
  if (app === null || !guard(account, parent, 4)) return 3;
  const lang = process.env.METAS_LANG || 'en';
  let reply;
  let session = null;
  try {
    const raw = JSON.parse(fs.readFileSync('selecao.json', 'utf8'));
    const body = Array.isArray(raw) ? { unlock: raw } : raw || {};
    const stats = {};
    for (const [k, v] of Object.entries(body.stats || {})) {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('json');
      stats[k] = v;
    }
    const request = {
      unlock: strings(body.unlock),
      lock: strings(body.lock),
      stats,
      reset: body.reset ? { achievements: body.reset.achievements === true } : null,
    };
    session = new Session(app);
    const awards = new SteamAwards(session);
    session.start(account);
    reply = awards.execute(account, request, lang);
  } catch (error) {
    reply = { rows: [], stats: [], message: problem(error, 'p.comm'), confirmed: false };
  } finally {
    if (session) session.stop();
  }
  return finish(reply);
}

// Quais apps de uma lista pertencem à conta. Usa uma sessão do Spacewar (480).
function ownedHelper() {
  const account = steam.toID(args[1]);
  const parent = toInt(args[2]);
  if (!guard(account, parent, 3)) return 3;
  let reply;
  let session = null;
  try {
    const ids = JSON.parse(fs.readFileSync('ids.json', 'utf8'));
    if (!Array.isArray(ids) || ids.length > 200000) throw new Error('json');
    session = new Session(480);
    session.start(account);
    reply = { owned: ids.filter((id) => steam.toID(id) !== null && session.owns(Number(id))) };
  } catch (error) {
    reply = { message: problem(error, 'p.comm') };
  } finally {
    if (session) session.stop();
  }
  return finish(reply);
}

// Confere se a conta possui um app antes de adicioná-lo à lista.
function verifyHelper() {
  const app = steam.toID(args[1]);
  const account = steam.toID(args[2]);
  const parent = toInt(args[3]);
  if (app === null || !guard(account, parent, 4)) return 3;
  let reply;
  let session = null;
  try {
    session = new Session(app);
    session.start(account);
    reply = { ok: true };
  } catch (error) {
    const p = problem(error, 'p.comm');
    reply = { ok: false, message: p.code === 'p.check' ? { code: 'err.notOwned' } : p };
  } finally {
    if (session) session.stop();
  }
  return finish(reply);
}

// Encerra ao perder o processo principal ou atingir a meta.
function worker() {
  const id = steam.toID(args[1]);
  const user = steam.toID(args[2]);
  const seconds = toInt(args[3]);
  const parent = toInt(args[4]);
  if (
    args.length !== 5 ||
    id === null ||
    user === null ||
    seconds === null ||
    seconds <= 0 ||
    parent === null ||
    process.ppid !== parent
  ) {
    return 10;
  }
  const trial = args[0] === '--trial';
  let api = null;
  try {
    if (!trial) {
      api = new Session(id);
      api.start(user);
    }
  } catch (error) {
    try {
      atomic('erro', JSON.stringify(problem(error, 'p.start')));
    } catch {}
    return 11;
  }
  try {
    const since = uptime();
    try {
      atomic('inicio', String(since));
    } catch {}
    while (parentAlive(parent)) {
      if (fs.existsSync('parar')) return 2;
      if (api && !api.connected()) return 12;
      const left = seconds - (uptime() - since);
      if (left <= 0) return 0;
      sleep(Math.min(left, 0.5));
    }
    return 3;
  } finally {
    if (api) api.stop();
  }
}

let code = 64;
if (args[0] === '--conquistas') code = awardHelper();
else if (args[0] === '--posse') code = ownedHelper();
else if (args[0] === '--verificar') code = verifyHelper();
else if (args[0] === '--worker' || args[0] === '--trial') code = worker();
process.exit(code);
