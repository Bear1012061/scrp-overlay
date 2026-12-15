'use strict';
/* The bridge for ui/watch.html, the hidden page that watches the screen. */
const { contextBridge, ipcRenderer } = require('electron');

let generation;
contextBridge.exposeInMainWorld('watch', {
  onConfig: cb => ipcRenderer.on('watch-config', (_e, cfg) => { generation = cfg.generation; cb(cfg); }),
  readings: r => ipcRenderer.send('watch-readings', generation, r),
  failed: why => ipcRenderer.send('watch-failed', generation, String(why)),
});
