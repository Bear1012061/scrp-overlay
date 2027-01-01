/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The bridge for ui/watch.html, the hidden page that watches the screen. */
const { contextBridge, ipcRenderer } = require('electron');

let generation;
contextBridge.exposeInMainWorld('watch', {
  onConfig: cb => ipcRenderer.on('watch-config', (_e, cfg) => { generation = cfg.generation; cb(cfg); }),
  readings: r => ipcRenderer.send('watch-readings', generation, r),
  failed: why => ipcRenderer.send('watch-failed', generation, String(why)),
});
