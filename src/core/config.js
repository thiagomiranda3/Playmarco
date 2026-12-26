'use strict';
// Configurações do aplicativo, gravadas em settings.json na pasta de dados.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULTS = {
  language: '',
  theme: 'dark', // dark, light ou system
  accent: '#61e0c7',
  tray: true,
  openAtLogin: false,
  autoResume: true,
  notifications: true,
  updateCheck: true,
  compactOnTop: true,
  deck: false,
  maxConcurrent: 0, // 0 = sem limite (o teto da Steam é 32)
  rotation: false,
  rotationMinutes: 60,
  schedule: false,
  scheduleFrom: '23:00',
  scheduleTo: '07:00',
  stopAfterHours: 0,
  pauseOnGame: false,
  pauseOnBattery: false,
  pauseOnMetered: false,
  keepRecentMinutes: 30,
  autoQuery: false,
  coherence: true,
  suggestions: true,
  webApiKey: '',
  remote: false,
  remotePort: 8722,
  remotePassword: '',
  type: 'game',
  owned: false,
  account: 0,
};

// Pasta de dados quando o Electron não está disponível (linha de comando com node).
function defaultDir() {
  const home = os.homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Playmarco');
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Playmarco');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Playmarco');
}

function clean(key, value) {
  const base = DEFAULTS[key];
  if (typeof base === 'boolean') return value === true;
  if (typeof base === 'number') {
    const n = Number(value);
    if (!Number.isFinite(n)) return base;
    const limits = {
      maxConcurrent: [0, 32],
      rotationMinutes: [5, 1440],
      stopAfterHours: [0, 1000],
      keepRecentMinutes: [5, 600],
      remotePort: [1024, 65535],
      account: [0, 0xffffffff],
    }[key];
    const v = key === 'stopAfterHours' ? Math.round(n * 100) / 100 : Math.round(n);
    return limits ? Math.min(limits[1], Math.max(limits[0], v)) : v;
  }
  const text = String(value == null ? '' : value).slice(0, 200);
  if (key === 'theme') return ['dark', 'light', 'system'].includes(text) ? text : base;
  if (key === 'accent') return /^#[0-9a-fA-F]{6}$/.test(text) ? text.toLowerCase() : base;
  if (key === 'scheduleFrom' || key === 'scheduleTo') return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : base;
  if (key === 'type') return ['game', 'demo', 'mod', 'other', 'all'].includes(text) ? text : base;
  if (key === 'webApiKey') return /^[0-9A-Fa-f]{32}$/.test(text.trim()) ? text.trim().toUpperCase() : '';
  return text;
}

class Config {
  // file: caminho do settings.json; readOnly impede gravação (modo de teste).
  constructor(file, readOnly) {
    this.file = file;
    this.readOnly = !!readOnly;
    this.values = { ...DEFAULTS };
    this.listeners = [];
    if (readOnly) return;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
      for (const key of Object.keys(DEFAULTS)) {
        if (Object.prototype.hasOwnProperty.call(raw, key)) this.values[key] = clean(key, raw[key]);
      }
    } catch {}
  }
  get(key) {
    return this.values[key];
  }
  set(key, value) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) return false;
    const next = clean(key, value);
    if (next === this.values[key]) return false;
    this.values[key] = next;
    this.save();
    for (const fn of this.listeners) fn(key, next);
    return true;
  }
  onChange(fn) {
    this.listeners.push(fn);
  }
  save() {
    if (this.readOnly) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.values, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch {}
  }
  // Cópia para a interface, sem os segredos.
  visible() {
    return { ...this.values, remotePassword: this.values.remotePassword ? '•' : '', webApiKey: this.values.webApiKey ? '•' : '' };
  }
}

module.exports = { Config, DEFAULTS, defaultDir };
