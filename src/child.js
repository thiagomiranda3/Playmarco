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

function awardHelper() {
  const app = steam.toID(args[1]);
  const account = steam.toID(args[2]);
  const parent = toInt(args[3]);
  const accounts = steam.accountIDs();
  if (
    args.length !== 4 ||
    app === null ||
    account === null ||
    parent === null ||
    parent !== process.ppid ||
    accounts.length !== 1 ||
    accounts[0] !== account
  ) {
    return 3;
  }
  const lang = process.env.METAS_LANG || 'en';
  let reply;
  let session = null;
  try {
    const list = JSON.parse(fs.readFileSync('selecao.json', 'utf8'));
    if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) throw new Error('json');
    session = new Session(app);
    const awards = new SteamAwards(session);
    session.start(account);
    reply = awards.execute(account, new Set(list), lang);
  } catch (error) {
    reply = { rows: [], message: problem(error, 'p.comm'), confirmed: false };
  } finally {
    if (session) session.stop();
  }
  try {
    atomic('resultado.json', JSON.stringify(reply));
    return 0;
  } catch {
    return 4;
  }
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
else if (args[0] === '--worker' || args[0] === '--trial') code = worker();
process.exit(code);
