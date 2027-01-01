/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* What the radio page may ask of the app: the talk key, from anywhere on
   the computer, and the window buttons. Nothing else crosses over. */
const { contextBridge, ipcRenderer } = require('electron');

let globalKeys = true;
ipcRenderer.on('radio-global-keys',(_e,on)=>{ globalKeys=!!on; window.dispatchEvent(new Event('scrp-global-keys-changed')); });
const ACTIONS = ['ptt', 'toggle', 'next', 'prev', 'volUp', 'volDown', 'mute', 'panic'];
const clean = key => (key && typeof key === 'object' ? { kind: key.kind, code: key.code, button: key.button } : null);

contextBridge.exposeInMainWorld('radioDesktop', {
  openSettings() { ipcRenderer.send('radio-open-settings'); },
  globalKeysEnabled() { return globalKeys; },
  /* Every hotkey: {action, down}. */
  onHotkey(cb) { ipcRenderer.on('hotkey', (_e, ev) => { if (ev && ACTIONS.includes(ev.action)) cb({ action: ev.action, down: !!ev.down }); }); },
  setHotkeys(map) {
    const out = {};
    for (const a of ACTIONS) if (map && map[a]) out[a] = clean(map[a]);
    ipcRenderer.send('hotkeys', out);
  },
  /* The first version's single talk key. */
  onPtt(cb) { ipcRenderer.on('ptt', (_e, down) => cb(!!down)); },
  setPttKey(key) { ipcRenderer.send('ptt-key', clean(key)); },
  /* Which look the page is in: 'classic' or 'handheld' (the app sizes its window for it). */
  setStyle(name) { if (name === 'classic' || name === 'handheld') ipcRenderer.send('radio-style', name); },
  /* The handheld look's corner grip: 'start', then 'move' with how far the
     pointer went since (screen pixels), then 'end'. */
  resize(phase, dx, dy) {
    if (['start', 'move', 'end'].includes(phase)) ipcRenderer.send('radio-resize', phase, Number(dx) || 0, Number(dy) || 0);
  },
  minimize() { ipcRenderer.send('window', 'minimize'); },
  close() { ipcRenderer.send('window', 'close'); },
});
