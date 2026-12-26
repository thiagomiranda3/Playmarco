'use strict';
// Testes do núcleo sobre uma instalação Steam falsa: contas, coleções, fila de sessões,
// alterações de conquistas, desbloqueio gradual, cartas, configurações e controle remoto.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fx = require('./fixture');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playmarco-core-'));
fx.makeFixture(dir);
process.env.METAS_STEAM_DIR = dir;
const steam = require('../src/core/steam');
const { Config } = require('../src/core/config');
const { Model, Trophies, inWindow } = require('../src/core/model');
const { Drip } = require('../src/core/drip');
const { parseBadges, pageCount } = require('../src/core/cards');
const { newer } = require('../src/core/web');
const { Remote } = require('../src/core/remote');

(async () => {
  // Contas, coleções, último uso e vínculo conquista -> estatística.
  const accounts = steam.accounts();
  assert.deepStrictEqual(accounts.map((a) => a.id), [fx.ACCOUNT, fx.ACCOUNT2]);
  assert.strictEqual(accounts[0].id64, fx.STEAM_ID);
  assert.strictEqual(accounts[0].name, 'Fixture Player');
  assert.deepStrictEqual(steam.collections(fx.ACCOUNT).map((c) => c.name), ['Co-op', 'Favorites']);
  const info = steam.playInfo(fx.ACCOUNT);
  assert.strictEqual(info.times[fx.APP], fx.PLAYTIMES[fx.APP].minutes * 60);
  assert(info.last[fx.APP] > 0);
  const kills = steam.localAwards(fx.APP, fx.ACCOUNT, 'en').find((a) => a.id === 'ACH_FIFTY_KILLS');
  assert.deepStrictEqual(kills.progress, { stat: 'stat_kills', max: fx.PROGRESS_MAX });
  assert.strictEqual(steam.normalize('Café Racer™ II'), 'caferacerii');
  assert.strictEqual(steam.localAwards(fx.APP, fx.ACCOUNT, 'fr')[0].title, 'First Steps');

  // Configurações: valores inválidos voltam ao padrão ou ao limite.
  const config = new Config(path.join(dir, 'settings.json'), true);
  config.set('maxConcurrent', 99);
  assert.strictEqual(config.get('maxConcurrent'), 32);
  config.set('theme', 'pink');
  assert.strictEqual(config.get('theme'), 'dark');
  config.set('scheduleFrom', '25:00');
  assert.strictEqual(config.get('scheduleFrom'), '23:00');
  config.set('webApiKey', 'not-a-key');
  assert.strictEqual(config.get('webApiKey'), '');
  config.set('remotePassword', 'secret-pass');
  assert.strictEqual(config.visible().remotePassword, '•');
  config.set('maxConcurrent', 0);

  assert(inWindow(new Date(2026, 0, 1, 23, 30), '23:00', '07:00'));
  assert(inWindow(new Date(2026, 0, 1, 6, 59), '23:00', '07:00'));
  assert(!inWindow(new Date(2026, 0, 1, 12, 0), '23:00', '07:00'));
  assert(inWindow(new Date(2026, 0, 1, 12, 0), '09:00', '18:00'));
  assert(newer('2.0.0', '1.9.9') && !newer('1.1.0', '1.1.0') && !newer('1.0.9', '1.1.0'));

  // Fila de sessões: limite, rodízio, pausas e metas.
  const model = new Model({ storageDir: path.join(dir, 'data'), config, testing: true, empty: true });
  clearInterval(model.timer);
  assert.strictEqual(model.user, fx.ACCOUNT);
  assert(model.byID.has(fx.APP) && !model.byID.has(fx.DLC_APP));
  const ids = [1000, 1010, 1020, 1030];
  for (const id of ids) {
    model.toggle(id);
    model.edit(id, '5000');
  }
  assert(model.canStart(1000));
  assert(model.editRelative(1020, '+10'));
  assert.strictEqual(model.goal(1020), Math.round((model.time(1020) / 3600 + 10) * 100) / 100 * 3600);
  model.plan.wanted = [...ids];
  model.steam = false;
  assert.strictEqual(model.hold(), 'hold.steam');
  model.steam = true;
  assert.strictEqual(model.hold(), '');
  model.plan.suspended = true;
  assert.strictEqual(model.hold(), 'hold.user');
  model.plan.suspended = false;
  config.set('pauseOnBattery', true);
  model.env.battery = true;
  assert.strictEqual(model.hold(), 'hold.battery');
  model.env.battery = false;
  assert.deepStrictEqual(model.desired().map((w) => w.id), ids);
  config.set('maxConcurrent', 2);
  assert.deepStrictEqual(model.choose(model.desired()).map((w) => w.id), [1000, 1010]);
  config.set('rotation', true);
  assert.strictEqual(model.choose(model.desired()).length, 2);
  config.set('rotation', false);
  model.plan.cards = [1040];
  model.cardsLeft = { 1040: 0 };
  assert(!model.desired().some((w) => w.id === 1040));
  model.cardsLeft = { 1040: 3 };
  assert.strictEqual(model.desired().find((w) => w.id === 1040).mode, 'cards');
  // Jogo sem uso há mais de 12 dias entra para "jogado recentemente"; o de ontem não.
  model.plan.keepRecent = [1010, 1000];
  model.plan.wanted = [];
  model.plan.cards = [];
  assert.deepStrictEqual(model.desired(), [{ id: 1010, mode: 'keep' }]);
  model.saveGroup('Pair');
  assert.deepStrictEqual(model.plan.groups.Pair, model.plan.selected);
  model.setFavorite(1000, true);
  assert(model.snapshot().favorites.includes(1000));
  assert.strictEqual(model.stateOf(1000), '');
  model.plan.wanted = [1000];
  assert.strictEqual(model.stateOf(1000), 'queued');

  // Conquistas: coerência com estatísticas, arquivo de estado e desbloqueio gradual.
  const trophies = new Trophies({ model, lang: 'en', testing: true });
  trophies.drip = new Drip({ model, trophies, testing: true });
  trophies.choose(fx.APP);
  assert(trophies.trusted && trophies.rows.length === 6 && trophies.stats.length === 3);
  trophies.flip('ACH_FIFTY_KILLS');
  assert.deepStrictEqual([...trophies.edits], [['stat_kills', '50']]);
  trophies.flip('ACH_FIFTY_KILLS');
  assert.strictEqual(trophies.edits.size, 0);
  trophies.flip('ACH_SERVER_GRANTED');
  assert.strictEqual(trophies.changes.size, 0);
  const state = trophies.state(false);
  assert.strictEqual(state.achievements.ACH_FIRST_STEPS, true);
  trophies.apply({ ...state, achievements: { ...state.achievements, ACH_FINALE: true, ACH_FIRST_STEPS: false } }, 'a.imported');
  assert.deepStrictEqual(Object.fromEntries(trophies.changes), { ACH_FIRST_STEPS: false, ACH_FINALE: true });
  trophies.apply({ ...state, app: 1 }, 'a.imported');
  assert.strictEqual(trophies.notice.code, 'a.wrongGame');
  trophies.clear();
  const before = Date.now();
  assert.strictEqual(trophies.drip.schedule(fx.APP, ['ACH_FINALE', 'ACH_SECRET_ROOM'], { hours: 2, order: ['ACH_SECRET_ROOM'] }), 2);
  const queue = trophies.drip.queue(fx.APP);
  assert.deepStrictEqual(queue.ids, ['ACH_SECRET_ROOM', 'ACH_FINALE']);
  assert(queue.next > before && queue.next <= before + 2 * 3600000 + 60000);
  trophies.drip.cancel(fx.APP);
  assert.strictEqual(trophies.drip.queue(fx.APP), null);

  // Sessões de ensaio de ponta a ponta: fila com limite de uma por vez, meta alcançada e registro.
  const live = new Model({ storageDir: path.join(dir, 'live'), config, trial: true, empty: true });
  // A detecção real da Steam já está em andamento; espera terminar antes de simular a Steam aberta.
  await live.clients();
  live.clients = async () => {};
  live.steam = true;
  config.set('pauseOnBattery', false);
  config.set('maxConcurrent', 1);
  for (const id of [1000, 1020]) {
    live.toggle(id);
    live.edit(id, (live.time(id) / 3600 + 0.002).toFixed(3));
  }
  await live.start([1000, 1020]);
  assert.deepStrictEqual(live.plan.wanted, [1000, 1020]);
  assert.strictEqual(live.active.size, 1);
  assert.strictEqual(live.stateOf(1020), 'queued');
  live.pauseAll();
  assert.strictEqual(live.hold(), 'hold.user');
  live.resume();
  const deadline = Date.now() + 40000;
  while (live.plan.wanted.length > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
  assert.deepStrictEqual(live.plan.wanted, [], 'trial sessions did not finish');
  assert.strictEqual(live.history.filter((e) => e.type === 'session.done').length, 2);
  assert.strictEqual(live.history.filter((e) => e.type === 'session.start').length >= 2, true);
  assert(live.time(1000) >= live.goal(1000));
  assert(fs.existsSync(live.logFile()) && fs.existsSync(live.storageFile()));
  await live.quit();

  // Página de insígnias.
  const html =
    '<div class="badge_row is_link"><a href="/id/x/gamecards/440/"></a><span class="progress_info_bold">3 card drops remaining</span></div>' +
    '<div class="badge_row"><a href="/gamecards/570/"></a><span class="progress_info_bold">No card drops remaining</span></div><a href="?p=4">';
  assert.deepStrictEqual(parseBadges(html), { 440: 3, 570: 0 });
  assert.strictEqual(pageCount(html), 4);

  // Controle remoto: senha obrigatória, origem conferida e sessão por cookie.
  const actions = [];
  const remote = new Remote({ getState: () => ({ games: [], text: {} }), act: (name, id) => actions.push([name, id]) });
  assert.strictEqual(await remote.apply(true, 0, 'short'), 'r.weak');
  const port = 20000 + Math.floor(Math.random() * 20000);
  assert.strictEqual(await remote.apply(true, port, 'long-enough-password'), '');
  const base = `http://127.0.0.1:${port}`;
  const json = { 'content-type': 'application/json' };
  assert.strictEqual((await fetch(`${base}/api/state`)).status, 401);
  assert.strictEqual((await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: '{"password":"x"}' })).status, 401);
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: '{"password":"long-enough-password"}' });
  assert.strictEqual(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.strictEqual((await fetch(`${base}/api/state`, { headers: { cookie } })).status, 200);
  const cross = await fetch(`${base}/api/action`, { method: 'POST', headers: { ...json, cookie, origin: 'http://evil.example' }, body: '{"name":"suspend"}' });
  assert.strictEqual(cross.status, 403);
  // Host desconhecido (DNS rebinding): recusado mesmo com a sessão válida.
  const rebind = await new Promise((resolve) => {
    require('http')
      .get({ host: '127.0.0.1', port, path: '/api/state', headers: { cookie, host: `evil.example:${port}` } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      })
      .on('error', () => resolve(0));
  });
  assert.strictEqual(rebind, 403);
  for (let i = 0; i < 5; i++) await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: '{"password":"x"}' });
  const locked = await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: '{"password":"long-enough-password"}' });
  assert.strictEqual(locked.status, 429);
  await fetch(`${base}/api/action`, { method: 'POST', headers: { ...json, cookie }, body: '{"name":"pause","id":1000}' });
  await fetch(`${base}/api/action`, { method: 'POST', headers: { ...json, cookie }, body: '{"name":"format-disk","id":1}' });
  assert.deepStrictEqual(actions, [['pause', 1000]]);
  await remote.stop();

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('core OK');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
