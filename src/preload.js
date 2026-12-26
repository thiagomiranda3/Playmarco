'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const channels = new Set(['state', 'trophies', 'cards', 'app', 'i18n', 'command']);

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  catalog: () => ipcRenderer.invoke('catalog'),
  log: () => ipcRenderer.invoke('log'),
  overview: () => ipcRenderer.invoke('overview'),
  call: (name, ...args) => ipcRenderer.invoke('call', name, args),
  on: (channel, fn) => {
    if (channels.has(channel)) ipcRenderer.on(channel, (_event, data) => fn(data));
  },
});
