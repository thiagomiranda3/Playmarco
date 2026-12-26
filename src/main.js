'use strict';
// Playmarco • processo principal (Electron). macOS, Linux e Windows.
const { app, BrowserWindow, Menu, ipcMain, protocol, nativeImage, net, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const steam = require('./core/steam');
const { Model, Trophies } = require('./core/model');

const args = process.argv.slice(1);
const preview = args.includes('--preview');
const testing = preview || args.includes('--test');

app.setName('Playmarco');
if (!testing && !app.requestSingleInstanceLock()) app.exit(0);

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
function t(key) {
  return (locales[lang] && locales[lang][key]) || (locales[FALLBACK] && locales[FALLBACK][key]) || key;
}
function i18nPayload() {
  return {
    lang,
    available: Object.keys(locales).map((code) => ({ code, name: locales[code]._name || code })),
    strings: { ...(locales[FALLBACK] || {}), ...(locales[lang] || {}) },
  };
}

// ---- Configurações ----
let settingsFile = null;
let settings = {};
function saveSettings() {
  if (testing) return;
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings));
  } catch {}
}

let model = null;
let trophies = null;
let win = null;
let quitting = false;

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

// ---- Imagens: cache local da Steam e, na falta, a CDN pública da Steam ----
const CDN = 'https://cdn.steamstatic.com';
let imageDir = null;

// Baixa uma imagem da CDN uma única vez e a guarda na pasta de dados do app.
async function download(url, file) {
  try {
    return fs.readFileSync(file);
  } catch {}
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
    const remote = await download(
      `${CDN}/steam/apps/${id}/header.jpg`,
      path.join(imageDir, 'covers', `${id}.jpg`)
    );
    if (remote) data = thumbnail(remote);
  }
  if (covers.size >= 400) covers.delete(covers.keys().next().value);
  covers.set(id, data);
  return data;
}

async function badge(app, name) {
  const id = steam.toID(app);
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

// ---- Menu ----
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

function setLanguage(code) {
  if (!locales[code] || code === lang) return;
  lang = code;
  settings.language = code;
  saveSettings();
  buildMenu();
  if (win) win.setTitle(t('app.title'));
  send('i18n', i18nPayload());
  trophies.setLanguage(code);
}

// ---- Chamadas vindas da interface ----
const id = (v) => {
  const n = steam.toID(v);
  if (n === null) throw new Error('id');
  return n;
};
const actions = {
  toggle: (v) => model.toggle(id(v)),
  edit: (v, text) => model.edit(id(v), String(text).slice(0, 32)),
  start: (v) => model.start([id(v)]),
  startReady: () => model.startReady(),
  sync: (v) => model.sync(id(v)),
  pause: (v) => model.pause(id(v)),
  pauseAll: () => model.pauseAll(),
  // Atualizar também refaz a checagem de posse quando o filtro está ligado.
  reload: () => {
    model.reload();
    if (settings.owned) model.checkOwned();
  },
  choose: (v) => trophies.choose(id(v)),
  flip: (award) => trophies.flip(String(award)),
  mark: (mode, ids) => trophies.mark(String(mode), ids),
  editStat: (stat, text) => trophies.editStat(String(stat), String(text)),
  clearSelection: () => trophies.clear(),
  request: (kind, flag) => trophies.request(String(kind), flag === true),
  checkOwned: () => model.checkOwned(),
  addGame: (v) => model.addGame(id(v)),
  setFilters: (type, owned) => {
    settings.type = ['game', 'demo', 'mod', 'other', 'all'].includes(type) ? type : 'game';
    settings.owned = owned === true;
    saveSettings();
  },
  setLanguage: (code) => setLanguage(String(code)),
};

function createWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.max(840, Math.min(1030, area.width - 48)),
    height: Math.max(526, Math.min(710, area.height - 66)),
    minWidth: 840,
    minHeight: 526,
    useContentSize: true,
    center: true,
    show: false,
    focusable: !preview,
    title: t('app.title'),
    backgroundColor: '#10141a',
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
  win.once('ready-to-show', () => (preview ? win.showInactive() : win.show()));
  // Com sessões ativas, fechar a janela apenas minimiza.
  win.on('close', (e) => {
    if (!quitting && model.active.size > 0) {
      e.preventDefault();
      win.minimize();
    }
  });
  win.on('closed', () => {
    win = null;
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (preview) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const shot = await win.webContents.capturePage();
          fs.writeFileSync(path.resolve(args[args.length - 1]), shot.toPNG());
        } catch {}
        app.quit();
      }, 1500);
    });
  }
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  protocol.handle('metas', serve);
  const storageDir = app.getPath('userData');
  settingsFile = path.join(storageDir, 'settings.json');
  imageDir = path.join(storageDir, 'images');
  try {
    settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {};
  } catch {}
  const forced = args.includes('--idioma') ? args[args.indexOf('--idioma') + 1] : null;
  lang = pickLanguage([forced, settings.language, app.getLocale(), ...app.getPreferredSystemLanguages()]);

  model = new Model({
    storageDir,
    testing,
    empty: args.includes('--empty'),
    onChange: () => model && send('state', model.snapshot()),
  });
  trophies = new Trophies({
    model,
    testing,
    lang,
    onChange: () => trophies && send('trophies', trophies.snapshot()),
  });
  const statsPreview = testing && args.includes('--estatisticas');
  const page = args.includes('--aba') || statsPreview ? 1 : 0;
  if (statsPreview) {
    const g = model.games.find(
      (x) => steam.hasStats(x.id, model.user) && (steam.localStats(x.id, model.user, lang) || []).length >= 5
    );
    if (g) trophies.choose(g.id);
  } else if (testing && page === 1) {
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
    games: model.games,
    page,
    testing,
    statsPreview,
    filters: { type: settings.type || 'game', owned: settings.owned === true },
  }));
  ipcMain.handle('catalog', () => model.games);
  ipcMain.handle('call', async (_event, name, list) => {
    const fn = Object.prototype.hasOwnProperty.call(actions, name) ? actions[name] : null;
    if (!fn) return false;
    try {
      await fn(...(Array.isArray(list) ? list : []));
    } catch {}
    return true;
  });

  buildMenu();
  createWindow();

  if (!testing && args.includes('--retomar')) {
    const wanted = new Set(
      String(args[args.indexOf('--retomar') + 1] || '')
        .split(',')
        .map(steam.toID)
        .filter((v) => v !== null)
    );
    model.start(model.selected.filter((g) => wanted.has(g.id)).map((g) => g.id));
  }
});

app.on('window-all-closed', () => app.quit());

// Ao encerrar: pede a parada das sessões, salva o plano e espera um instante.
app.on('before-quit', (e) => {
  if (quitting || !model) return;
  e.preventDefault();
  quitting = true;
  model.quit().finally(() => app.exit(0));
});
