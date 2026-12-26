'use strict';
// Playmarco • processo principal (Electron). macOS, Linux e Windows.
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  Notification,
  dialog,
  ipcMain,
  protocol,
  nativeImage,
  nativeTheme,
  net,
  powerMonitor,
  screen,
  session,
  shell,
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const steam = require('./core/steam');
const { Config } = require('./core/config');
const { Web, newer } = require('./core/web');
const { Model, Trophies } = require('./core/model');
const { Drip } = require('./core/drip');
const { Cards } = require('./core/cards');
const { Remote } = require('./core/remote');

const args = process.argv.slice(1);
const cliAt = args.indexOf('--cli');
const preview = args.includes('--preview');
const selftest = args.includes('--selftest');
const testing = preview || selftest || args.includes('--test');
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);

app.setName('Playmarco');
// Pasta de dados alternativa: permite uma segunda cópia isolada (testes, uso portátil).
if (process.env.PLAYMARCO_DATA_DIR) app.setPath('userData', path.resolve(process.env.PLAYMARCO_DATA_DIR));
if (!testing && cliAt < 0 && !app.requestSingleInstanceLock()) app.exit(0);

protocol.registerSchemesAsPrivileged([
  { scheme: 'metas', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// ---- Idiomas ----
const localesDir = path.join(__dirname, '..', 'locales');
const locales = {};
for (const file of fs.readdirSync(localesDir)) {
  if (!file.endsWith('.json')) continue;
  try {
    locales[path.basename(file, '.json')] = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
  } catch {}
}
const FALLBACK = 'en';
let lang = FALLBACK;

function pickLanguage(wanted) {
  const list = Object.keys(locales);
  for (const w of wanted) {
    if (!w) continue;
    const exact = list.find((l) => l.toLowerCase() === w.toLowerCase());
    if (exact) return exact;
    const base = w.toLowerCase().split('-')[0];
    const near = list.find((l) => l.toLowerCase().split('-')[0] === base);
    if (near) return near;
  }
  return locales[FALLBACK] ? FALLBACK : list[0];
}
function t(key, params) {
  let s = (locales[lang] && locales[lang][key]) || (locales[FALLBACK] && locales[FALLBACK][key]) || key;
  if (params) for (const k of Object.keys(params)) s = s.split(`{${k}}`).join(String(params[k]));
  return s;
}
function i18nPayload() {
  return {
    lang,
    available: Object.keys(locales).map((code) => ({ code, name: locales[code]._name || code })),
    strings: { ...(locales[FALLBACK] || {}), ...(locales[lang] || {}) },
  };
}

let config = null;
let web = null;
let model = null;
let trophies = null;
let drip = null;
let cards = null;
let remote = null;
let win = null;
let tray = null;
let loginWin = null;
let quitting = false;
let storageDir = null;
const shell_ = { update: null, compact: false, deck: false, remoteError: '', battery: false };

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}
function appState() {
  return {
    ...shell_,
    version: app.getVersion(),
    platform: process.platform,
    config: config.visible(),
    addresses: shell_.remoteError || !config.get('remote') ? [] : addresses(),
  };
}
const pushApp = () => send('app', appState());

function addresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${config.get('remotePort')}`);
    }
  }
  return out.slice(0, 4);
}

// ---- Imagens: cache local da Steam e, na falta, a CDN pública da Steam ----
const CDN = 'https://cdn.steamstatic.com';
let imageDir = null;

// Baixa uma imagem da CDN uma única vez e a guarda na pasta de dados do app.
async function download(url, file) {
  try {
    return fs.readFileSync(file);
  } catch {}
  if (selftest) return null;
  try {
    const response = await net.fetch(url, { redirect: 'follow' });
    if (!response.ok) return null;
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length < 100 || data.length > 4 << 20) return null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return data;
  } catch {
    return null;
  }
}

function thumbnail(source) {
  const img = Buffer.isBuffer(source) ? nativeImage.createFromBuffer(source) : nativeImage.createFromPath(source);
  if (img.isEmpty()) return null;
  const size = img.getSize();
  const scale = Math.min(1, 128 / Math.max(size.width, size.height));
  return img.resize({ width: Math.max(1, Math.round(size.width * scale)), quality: 'good' }).toJPEG(86);
}

const covers = new Map();
async function cover(id) {
  if (covers.has(id)) return covers.get(id);
  let data = null;
  const file = steam.coverFile(id);
  if (file) data = thumbnail(file);
  if (!data) {
    const remoteFile = await download(`${CDN}/steam/apps/${id}/header.jpg`, path.join(imageDir, 'covers', `${id}.jpg`));
    if (remoteFile) data = thumbnail(remoteFile);
  }
  if (covers.size >= 400) covers.delete(covers.keys().next().value);
  covers.set(id, data);
  return data;
}

async function badge(appID, name) {
  const id = steam.toID(appID);
  if (id === null || !/^[0-9a-f]{40}\.(jpg|png)$/i.test(name)) return null;
  const local = steam.badgeFile(id, name);
  if (local) return fs.readFileSync(local);
  return download(
    `${CDN}/steamcommunity/public/images/apps/${id}/${name}`,
    path.join(imageDir, 'badges', String(id), name)
  );
}

function image(data) {
  if (!data) return new Response('', { status: 404 });
  return new Response(data, {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=3600' },
  });
}
async function serve(request) {
  try {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    if (url.hostname === 'cover') {
      const id = steam.toID(parts[0]);
      return image(id === null ? null : await cover(id));
    }
    if (url.hostname === 'badge') return image(await badge(parts[0], parts[1] || ''));
  } catch {}
  return new Response('', { status: 404 });
}

// ---- Menu, bandeja e notificações ----
function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return win;
}

function buildMenu() {
  const languages = Object.keys(locales).map((code) => ({
    label: locales[code]._name || code,
    type: 'radio',
    checked: code === lang,
    click: () => setLanguage(code),
  }));
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Playmarco',
        submenu: [
          { label: t('menu.palette'), accelerator: 'CmdOrCtrl+K', click: () => send('command', 'palette') },
          { label: t('menu.compact'), accelerator: 'CmdOrCtrl+Shift+M', click: () => setCompact(!shell_.compact) },
          { type: 'separator' },
          { label: t('menu.minimize'), accelerator: 'CmdOrCtrl+M', role: 'minimize' },
          { label: t('menu.close'), accelerator: 'CmdOrCtrl+W', role: 'close' },
          { type: 'separator' },
          { label: t('menu.language'), submenu: languages },
          { type: 'separator' },
          { label: t('menu.quit'), accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
        ],
      },
      {
        label: t('menu.edit'),
        submenu: [
          { label: t('menu.cut'), accelerator: 'CmdOrCtrl+X', role: 'cut' },
          { label: t('menu.copy'), accelerator: 'CmdOrCtrl+C', role: 'copy' },
          { label: t('menu.paste'), accelerator: 'CmdOrCtrl+V', role: 'paste' },
          { label: t('menu.selectAll'), accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
        ],
      },
    ])
  );
}

let trayKey = '';
function updateTray() {
  const wanted = config.get('tray') && !testing;
  if (!wanted) {
    if (tray) tray.destroy();
    tray = null;
    trayKey = '';
    return;
  }
  if (!tray) {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'tray.png')).resize({ width: 18, height: 18 });
    tray = new Tray(icon);
    tray.on('click', () => {
      if (process.platform !== 'darwin') showWindow();
    });
  }
  const running = model.active.size;
  const queued = model.plan.wanted.length + model.plan.cards.length;
  const key = `${lang}|${running}|${queued}|${model.plan.suspended}|${model.holdReason}`;
  if (key === trayKey) return;
  trayKey = key;
  const status = model.holdReason ? t(model.holdReason) : t('header.sessions', { n: running });
  tray.setToolTip(`Playmarco • ${status}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: status, enabled: false },
      { type: 'separator' },
      { label: t('tray.show'), click: () => showWindow() },
      model.plan.suspended
        ? { label: t('goals.resume'), click: () => model.resume() }
        : { label: t('goals.pauseAll'), enabled: queued > 0, click: () => model.pauseAll() },
      { label: t('goals.startSelected'), enabled: model.ready.length > 0, click: () => model.startReady() },
      { type: 'separator' },
      { label: t('menu.quit'), click: () => app.quit() },
    ])
  );
}

function notify(title, body) {
  if (testing || !config.get('notifications') || !Notification.isSupported()) return;
  try {
    const n = new Notification({ title, body, silent: false });
    n.on('click', () => showWindow());
    n.show();
  } catch {}
}
// Eventos do registro que merecem um aviso do sistema.
function onEvent(e) {
  const name = e.name || '';
  if (e.type === 'session.done') notify(t('n.done'), name);
  else if (e.type === 'session.error') notify(t('n.error'), `${name} • ${t(e.reason)}`);
  else if (e.type === 'session.retry') notify(t('n.retry'), name);
  else if (e.type === 'cards.done') notify(t('n.cards'), name);
  else if (e.type === 'drip.unlock' && e.ok) notify(t('n.drip'), `${name} • ${e.award}`);
  else if (e.type === 'limit.stop') notify(t('n.limit'), t('log.limit.stop', { hours: e.hours }));
}

function setLanguage(code) {
  if (!locales[code] || code === lang) return;
  lang = code;
  config.set('language', code);
  buildMenu();
  trayKey = '';
  updateTray();
  if (win) win.setTitle(t('app.title'));
  send('i18n', i18nPayload());
  trophies.setLanguage(code);
}

// ---- Janela ----
function background() {
  const light = config.get('theme') === 'light' || (config.get('theme') === 'system' && !nativeTheme.shouldUseDarkColors);
  return light ? '#f4f6f8' : '#10141a';
}
function setCompact(on) {
  shell_.compact = !!on;
  if (win) {
    if (on) {
      win.setMinimumSize(320, 240);
      win.setContentSize(380, 520);
      win.setAlwaysOnTop(config.get('compactOnTop'));
    } else {
      win.setAlwaysOnTop(false);
      win.setMinimumSize(900, 560);
      win.setContentSize(1080, 720);
      win.center();
    }
  }
  pushApp();
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.max(900, Math.min(1080, area.width - 48)),
    height: Math.max(560, Math.min(720, area.height - 66)),
    minWidth: 900,
    minHeight: 560,
    useContentSize: true,
    center: true,
    show: false,
    focusable: !preview,
    fullscreen: shell_.deck && !testing,
    title: t('app.title'),
    backgroundColor: background(),
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon: path.join(__dirname, 'icon.png') } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  // Nas capturas de teste a janela aparece sem tomar o foco do teclado.
  win.once('ready-to-show', () => (preview || selftest ? win.showInactive() : win.show()));
  // Com a bandeja ligada, fechar só esconde; sem ela, sessões ativas apenas minimizam.
  win.on('close', (e) => {
    if (quitting) return;
    const pending = model.active.size + model.plan.wanted.length + model.plan.cards.length > 0;
    if (tray) {
      e.preventDefault();
      win.hide();
    } else if (pending) {
      e.preventDefault();
      win.minimize();
    }
  });
  win.on('closed', () => {
    win = null;
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (shell_.deck) win.webContents.once('did-finish-load', () => win.webContents.setZoomFactor(1.25));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (preview) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const shot = await win.webContents.capturePage();
          fs.writeFileSync(path.resolve(args[args.length - 1]), shot.toPNG());
        } catch {}
        app.quit();
      }, 1800);
    });
  }
  if (selftest) runSelftest();
  return win;
}

// Teste da interface: carrega a página, percorre as telas e sai com 0 ou 1.
function runSelftest() {
  const problems = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) problems.push(`console: ${message}`);
  });
  win.webContents.on('render-process-gone', () => problems.push('renderer crashed'));
  win.webContents.once('did-fail-load', () => problems.push('page failed to load'));
  const finish = (list) => {
    const all = problems.concat(list || []);
    process.stdout.write(all.length === 0 ? 'UI selftest OK\n' : `UI selftest FAILED\n${all.join('\n')}\n`);
    const shot = value('--shot');
    const exit = () => {
      quitting = true;
      model.quit().finally(() => app.exit(all.length === 0 ? 0 : 1));
    };
    if (!shot) return exit();
    return win.webContents
      .capturePage()
      .then((img) => fs.writeFileSync(path.resolve(shot), img.toPNG()))
      .catch(() => {})
      .then(exit);
  };
  win.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      win.webContents
        .executeJavaScript('window.__selftest ? window.__selftest() : ["selftest hook missing"]')
        .then(finish, (e) => finish([`selftest threw: ${e && e.message}`]));
    }, 1200);
  });
  setTimeout(() => finish(['timeout']), 30000).unref();
}

// ---- Login web da Steam (cartas) ----
const WEB_PARTITION = 'persist:steamweb';
function steamHost(url) {
  try {
    const host = new URL(url).hostname;
    return /(^|\.)steamcommunity\.com$|(^|\.)steampowered\.com$/.test(host);
  } catch {
    return false;
  }
}
async function fetchPage(url) {
  try {
    const response = await session.fromPartition(WEB_PARTITION).fetch(url, { redirect: 'follow' });
    if (!response.ok) return null;
    return { url: response.url, text: await response.text() };
  } catch {
    return null;
  }
}
function openSteamLogin() {
  if (loginWin) return loginWin.focus();
  loginWin = new BrowserWindow({
    width: 520,
    height: 760,
    parent: win || undefined,
    title: 'Steam',
    autoHideMenuBar: true,
    webPreferences: { partition: WEB_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const guard = (e, url) => {
    if (!steamHost(url)) e.preventDefault();
  };
  loginWin.webContents.on('will-navigate', guard);
  loginWin.webContents.on('will-redirect', guard);
  loginWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Ao chegar na página de insígnias o login terminou.
  loginWin.webContents.on('did-navigate', (_e, url) => {
    if (/\/badges/.test(url) && loginWin) loginWin.close();
  });
  loginWin.on('closed', () => {
    loginWin = null;
    cards.refresh();
  });
  loginWin.loadURL('https://steamcommunity.com/login/home/?goto=my%2Fbadges');
  return undefined;
}

// ---- Arquivos escolhidos pelo usuário ----
async function saveJSON(name, data) {
  const result = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), name),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePath) return false;
  fs.writeFileSync(result.filePath, JSON.stringify(data, null, 2));
  return true;
}
async function openJSON() {
  const result = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  try {
    if (fs.statSync(result.filePaths[0]).size > 4 << 20) return {};
    return JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
  } catch {
    return {};
  }
}

// ---- Atualização, início com o sistema e controle remoto ----
async function checkUpdate(manual) {
  if (testing || (!manual && !config.get('updateCheck'))) return;
  const latest = await web.latestRelease();
  const found = latest && newer(latest.version, app.getVersion()) ? latest : null;
  const fresh = found && (!shell_.update || shell_.update.version !== found.version);
  shell_.update = found;
  shell_.updateChecked = Date.now();
  if (fresh) notify(t('n.update'), t('up.available', { version: found.version }));
  pushApp();
}

function applyLoginItem() {
  if (testing || !app.isPackaged) return;
  const open = config.get('openAtLogin');
  if (process.platform === 'linux') {
    const file = path.join(os.homedir(), '.config', 'autostart', 'playmarco.desktop');
    try {
      if (open) {
        const exec = process.env.APPIMAGE || process.execPath;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Playmarco\nExec="${exec}" --oculto\nX-GNOME-Autostart-enabled=true\n`);
      } else {
        fs.rmSync(file, { force: true });
      }
    } catch {}
  } else {
    app.setLoginItemSettings({ openAtLogin: open, openAsHidden: true, args: ['--oculto'] });
  }
}

function remoteState() {
  const s = model.snapshot();
  const ids = [...new Set([...s.selected, ...s.cards])];
  return {
    steam: s.steam,
    suspended: s.suspended,
    hold: s.hold ? t(s.hold) : '',
    running: Object.keys(s.active).length,
    games: ids.map((id) => {
      const g = model.byID.get(id);
      return {
        id,
        name: g ? g.name : String(id),
        time: s.total[id] || 0,
        goal: s.goalSecs[id] || 0,
        state: s.states[id] ? t(`state.${s.states[id]}`) : '',
        queued: s.wanted.includes(id) || s.cards.includes(id),
        canStart: !!s.canStart[id],
      };
    }),
    text: {
      steamOpen: t('steam.open'),
      steamClosed: t('steam.closed'),
      sessions: t('r.sessions'),
      pauseAll: t('goals.pauseAll'),
      resume: t('goals.resume'),
      pause: t('goals.pause'),
      start: t('goals.start'),
    },
  };
}
async function applyRemote() {
  if (testing) return;
  shell_.remoteError = await remote.apply(config.get('remote'), config.get('remotePort'), config.get('remotePassword'));
  pushApp();
}

// ---- Chamadas vindas da interface ----
const id = (v) => {
  const n = steam.toID(v);
  if (n === null) throw new Error('id');
  return n;
};
const LINKS = {
  apikey: 'https://steamcommunity.com/dev/apikey',
  repo: 'https://github.com/thiagomiranda3/Playmarco',
};
const actions = {
  toggle: (v) => model.toggle(id(v)),
  edit: (v, text) => model.edit(id(v), String(text).slice(0, 32)),
  editRelative: (v, text) => model.editRelative(id(v), String(text).slice(0, 32)),
  setAllGoals: (text) => model.setAllGoals(String(text).slice(0, 32)),
  start: (v) => model.start([id(v)]),
  startReady: () => model.startReady(),
  sync: (v) => model.sync(id(v)),
  pause: (v) => model.pause(id(v)),
  pauseAll: () => model.pauseAll(),
  resume: () => model.resume(),
  // Atualizar também refaz a checagem de posse quando o filtro está ligado.
  reload: () => {
    model.reload();
    if (config.get('owned')) model.checkOwned();
  },
  setDeadline: (v, date) => model.setDeadline(id(v), String(date)),
  setFavorite: (v, on) => model.setFavorite(id(v), on),
  setKeepRecent: (v, on) => model.setKeepRecent(id(v), on),
  setFeatured: (v) => model.setFeatured(id(v)),
  saveGroup: (name) => model.saveGroup(String(name)),
  deleteGroup: (name) => model.deleteGroup(String(name)),
  loadGroup: (name, start) => model.loadGroup(String(name), start === true),
  setCards: (v, on) => model.setCards(id(v), on),
  choose: (v) => trophies.choose(id(v)),
  flip: (award) => trophies.flip(String(award)),
  mark: (mode, ids) => trophies.mark(String(mode), ids),
  editStat: (stat, text) => trophies.editStat(String(stat), String(text)),
  clearSelection: () => trophies.clear(),
  request: (kind, options) => trophies.request(String(kind), options),
  undo: () => trophies.undo(),
  exportState: async () => {
    if (!trophies.game) return;
    await saveJSON(`playmarco-${trophies.game.id}.json`, trophies.state(true));
  },
  importState: async () => {
    const data = await openJSON();
    if (data) trophies.apply(data, 'a.imported');
  },
  compare: (text) => trophies.compare(String(text).slice(0, 200)),
  clearFriend: () => trophies.clearFriend(),
  cancelDrip: () => trophies.game && drip.cancel(trophies.game.id),
  checkOwned: () => model.checkOwned(),
  addGame: (v) => model.addGame(id(v)),
  importOwned: () => model.importOwned(),
  setAccount: (v) => model.setAccount(id(v)),
  setConfig: (key, v) => config.set(String(key), v),
  setLanguage: (code) => setLanguage(String(code)),
  cardsRefresh: () => cards.refresh(),
  cardsLogin: () => openSteamLogin(),
  cardsLogout: async () => {
    await session.fromPartition(WEB_PARTITION).clearStorageData();
    cards.loggedOut();
  },
  clearLog: () => model.clearLog(),
  exportLog: () => saveJSON('playmarco-activity.json', model.history),
  open: (name) => (LINKS[name] ? shell.openExternal(LINKS[name]) : undefined),
  openUpdate: () => (shell_.update ? shell.openExternal(shell_.update.url) : undefined),
  checkUpdate: () => checkUpdate(true),
  setCompact: (on) => setCompact(on === true),
};

function onConfig(key) {
  if (key === 'tray') updateTray();
  if (key === 'openAtLogin') applyLoginItem();
  if (key.startsWith('remote')) applyRemote();
  if (key === 'compactOnTop' && win && shell_.compact) win.setAlwaysOnTop(config.get('compactOnTop'));
  if (key === 'theme') {
    nativeTheme.themeSource = config.get('theme');
    if (win) win.setBackgroundColor(background());
  }
  if (key === 'updateCheck' && config.get('updateCheck')) checkUpdate(false);
  if (['maxConcurrent', 'rotation', 'schedule', 'scheduleFrom', 'scheduleTo'].includes(key)) model.reconcile();
  pushApp();
  if (model) model.changed();
}

function isDeck() {
  if (args.includes('--deck') || process.env.SteamDeck === '1') return true;
  if (process.platform !== 'linux') return false;
  try {
    return /^ID=steamos$/m.test(fs.readFileSync('/etc/os-release', 'utf8'));
  } catch {
    return false;
  }
}

app.on('second-instance', () => showWindow());

app.whenReady().then(async () => {
  storageDir = app.getPath('userData');
  if (cliAt >= 0) {
    const code = await require('./cli').run(args.slice(cliAt + 1), { storageDir });
    app.exit(code);
    return;
  }
  protocol.handle('metas', serve);
  imageDir = path.join(storageDir, 'images');
  config = new Config(path.join(storageDir, 'settings.json'), testing);
  web = new Web(path.join(storageDir, 'cache'), selftest);
  lang = pickLanguage([value('--idioma'), config.get('language'), app.getLocale(), ...app.getPreferredSystemLanguages()]);
  if (value('--tema')) config.values.theme = value('--tema') === 'light' ? 'light' : 'dark';
  nativeTheme.themeSource = config.get('theme');
  shell_.deck = config.get('deck') || isDeck();

  model = new Model({
    storageDir,
    config,
    web,
    testing,
    empty: args.includes('--empty'),
    onChange: () => {
      if (!model) return;
      send('state', model.snapshot());
      if (tray || config.get('tray')) updateTray();
    },
    onEvent,
  });
  trophies = new Trophies({
    model,
    testing,
    lang,
    onChange: () => trophies && send('trophies', trophies.snapshot()),
  });
  drip = new Drip({ model, trophies, testing });
  trophies.drip = drip;
  cards = new Cards({ model, fetchPage, testing, onChange: () => cards && send('cards', cards.snapshot()) });
  remote = new Remote({
    getState: remoteState,
    act: (name, v) => {
      if (name === 'suspend') return model.pauseAll();
      if (name === 'resume') return model.resume();
      if (name === 'pause') return model.pause(v);
      return model.start([v]);
    },
  });
  config.onChange(onConfig);

  const page = { '--aba': 1, '--estatisticas': 1, '--cartas': 2, '--painel': 3, '--atividade': 4, '--ajustes': 5 };
  const statsPreview = testing && args.includes('--estatisticas');
  const start = Object.keys(page).find((flag) => args.includes(flag));
  if (statsPreview) {
    const g = model.games.find(
      (x) => steam.hasStats(x.id, model.user) && (steam.localStats(x.id, model.user, lang) || []).length >= 5
    );
    if (g) trophies.choose(g.id);
  } else if (testing && start === '--aba') {
    const g = model.games.find((x) => steam.matches(x, steam.normalize('dark souls')));
    if (g) {
      trophies.choose(g.id);
      trophies.preselect();
    }
  }

  ipcMain.handle('init', () => ({
    i18n: i18nPayload(),
    state: model.snapshot(),
    trophies: trophies.snapshot(),
    cards: cards.snapshot(),
    app: appState(),
    games: model.games,
    page: start ? page[start] : 0,
    testing,
    preview,
    statsPreview,
    compactPreview: testing && args.includes('--compacto'),
  }));
  ipcMain.handle('catalog', () => model.games);
  ipcMain.handle('log', () => model.history.slice(-500));
  // Resumo de conquistas dos jogos com dados locais, para o painel.
  ipcMain.handle('overview', () => {
    const rows = [];
    for (const g of model.games) {
      if (!steam.hasStats(g.id, model.user)) continue;
      const list = steam.localAwards(g.id, model.user, lang);
      if (!list || list.length === 0) continue;
      rows.push({ id: g.id, total: list.length, earned: list.filter((a) => a.earned).length });
    }
    return rows;
  });
  ipcMain.handle('call', async (_event, name, list) => {
    const fn = Object.prototype.hasOwnProperty.call(actions, name) ? actions[name] : null;
    if (!fn) return false;
    try {
      await fn(...(Array.isArray(list) ? list : []));
    } catch {}
    return true;
  });

  buildMenu();
  updateTray();
  applyLoginItem();
  applyRemote();
  if (!args.includes('--oculto') || !config.get('tray')) createWindow();
  if (testing && args.includes('--compacto')) setCompact(true);

  shell_.battery = powerMonitor.isOnBatteryPower();
  model.env.battery = shell_.battery;
  const power = (on) => {
    shell_.battery = on;
    model.env.battery = on;
    pushApp();
  };
  powerMonitor.on('on-battery', () => power(true));
  powerMonitor.on('on-ac', () => power(false));
  nativeTheme.on('updated', () => win && win.setBackgroundColor(background()));

  if (!testing && value('--retomar')) {
    const wanted = new Set(String(value('--retomar')).split(',').map(steam.toID).filter((v) => v !== null));
    model.start(model.selected.filter((g) => wanted.has(g.id)).map((g) => g.id));
  }
  setTimeout(() => checkUpdate(false), 8000);
  setInterval(() => checkUpdate(false), 12 * 3600 * 1000).unref();
});

app.on('window-all-closed', () => {
  if (!tray) app.quit();
});
app.on('activate', () => {
  if (model) showWindow();
});

// Ao encerrar: pede a parada das sessões, salva o plano e espera um instante.
app.on('before-quit', (e) => {
  if (quitting || !model) return;
  e.preventDefault();
  quitting = true;
  Promise.all([model.quit(), remote ? remote.stop() : null]).finally(() => app.exit(0));
});
