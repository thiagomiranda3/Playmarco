'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const channels = new Set(['state', 'trophies', 'i18n']);

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  catalog: () => ipcRenderer.invoke('catalog'),
  call: (name, ...args) => ipcRenderer.invoke('call', name, args),
  on: (channel, fn) => {
    if (channels.has(channel)) ipcRenderer.on(channel, (_event, data) => fn(data));
  },
});
