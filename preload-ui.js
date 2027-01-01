/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The bridge for the app's own pages (ui/): the MDT header, the phone, the
   SCRP buttons in the game's UI, the line-up frame, settings and the alert.
   The SCRP sites inside the panels never get it. */
const { contextBridge, ipcRenderer } = require('electron');

const on = channel => cb => ipcRenderer.on(channel, (_e, data) => cb(data));

contextBridge.exposeInMainWorld('overlay', {
  radioSettings: change => ipcRenderer.invoke('radio-settings', change),
  systemPermissions: () => ipcRenderer.invoke('system-permissions'),
  wallpaper: (action, target) => ipcRenderer.invoke('wallpaper', action, target),
  state: () => ipcRenderer.invoke('state'),
  save: next => ipcRenderer.invoke('save', next),
  lineUp: device => ipcRenderer.invoke('line-up', device),
  forget: device => ipcRenderer.invoke('forget', device),
  threshold: (landmark, value) => ipcRenderer.invoke('threshold', landmark, value),
  pauseHotkeys: paused => ipcRenderer.send('pause-hotkeys', !!paused),
  openPanel: name => ipcRenderer.send('open-panel', name),
  mdt: action => ipcRenderer.send('mdt', action),
  lookup: (kind, q) => ipcRenderer.invoke('lookup', kind, q),
  cad: (kind, arg) => ipcRenderer.invoke('cad', kind, arg),
  cadForm: (form, pick) => ipcRenderer.invoke('cad-form', form, pick),
  phone: (action, id) => ipcRenderer.send('phone', action, id),
  tab: device => ipcRenderer.send('tab', device),
  civ: req => ipcRenderer.invoke('civ', req),
  signIn: () => ipcRenderer.invoke('sign-in'),
  openWeb: where => ipcRenderer.invoke('open-web', where),
  frame: (what, a, b, c) => ipcRenderer.send('frame', what, a, b, c),
  toastOpen: target => ipcRenderer.send('toast-open', target),
  toastHeight: h => ipcRenderer.send('toast-height', h),
  noticeOpen: n => ipcRenderer.send('notice-open', n),
  noticeHistory: () => ipcRenderer.invoke('notice-history'),
  noticeClear: () => ipcRenderer.send('notice-clear'),
  noticeDismiss: key => ipcRenderer.send('notice-dismiss', key),
  noticeTest: () => ipcRenderer.send('notice-test'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateState: () => ipcRenderer.invoke('update-state'),
  updateInstall: () => ipcRenderer.send('update-install'),
  onUpdate: on('update'),
  welcome: action => ipcRenderer.send('welcome', action),
  setupStatus: () => ipcRenderer.invoke('setup-status'),
  setupLineUp: device => ipcRenderer.send('setup-line-up', device),
  noticeAction: (n, action) => ipcRenderer.invoke('notice-action', n, action),
  teams: () => ipcRenderer.invoke('teams'),
  tablet: (action, data) => ipcRenderer.send('tablet', action, data),
  tool: () => ipcRenderer.send('tool'),
  noticeHeight: h => ipcRenderer.send('notice-height', h),
  onSettingsPage: on('settings-page'),
  onState: on('state'),
  onLayout: on('layout'),
  onPage: on('page'),
  onActive: on('active'),
  onFrame: on('frame'),
  onToast: on('toast'),
  onGo: on('mdt-go'),
  onNotice: on('notice'),
  onDots: on('dots'),
  onOpenApp: on('open-app'),
  onHistory: on('history'),
  onTabletOpen: on('tablet-open'),
  onTool: on('tool'),
});
