/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* SCRP Overlay.

   SCRP inside the game's own MDT and phone. Once the player has lined them
   up (Settings), an SCRP button sits in the free slot of the game's MDT
   rail and an SCRP app in the free slot of its phone. Clicking one opens
   ours inside the game's screen; clicking the game's own buttons (rail,
   X, the phone's home button) hands back to the game. Hotkeys open them
   too, and the radio. ALPR hits pop up while the MDT is closed.

   Nothing here reads or changes Roblox. The panels are ordinary windows
   kept on top. Following the game means small screenshots (detect.js) and
   watching where the mouse clicks, through the same global hook that gives
   the radio its talk keys (tools/radio-desktop). Nothing is injected. */

const {
  app, BrowserWindow, WebContentsView, Menu, Tray, dialog,
  globalShortcut, ipcMain, nativeImage, screen, session, shell, webContents,
} = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const config = require('./config');
const layout = require('./layout');
const detect = require('./detect');
const erlc = require('./erlc');
const find = require('./find');
const { createCiv } = require('./civ');
const alpr = require('./alpr');
const calls = require('./calls');
const logfill = require('./logfill');
const { bindingsMatcher } = require('./keys');
const notices = require('./notices');
const updater = require('./updater');
const radioSettings = require('./radio-settings');
const { spawn } = require('child_process');

if (!app.requestSingleInstanceLock()) app.quit();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const TITLES = { mdt: 'MDT', phone: 'Phone', radio: 'Radio', tablet: 'Tablet' };
/* Putting SCRP inside the game's MDT and phone needs the game's window seen
   on its own (game.exe captures just the Roblox window). Windows can; elsewhere
   the panels open as their own windows. */
const testEnv = key => app.isPackaged ? undefined : process.env[key];
const CAN_FOLLOW = process.platform === 'win32' || testEnv('SCRP_OVERLAY_TEST_FOLLOW') === '1';   // the env is for tests
const ICON = path.join(__dirname, 'assets', 'icon.png');
const UI = f => path.join(__dirname, 'ui', f);
const CAPTURE = { width: 960, height: 540 };
const PHONE_APP_BAR = 0.075;   // the bar over a phone app, as a fraction of the phone screen's height
const LANDMARKS_OF = { mdt: ['mdtOpen'], phone: ['phoneOpen', 'phoneHome'] };
// Require two hits to open and tolerate two transient misses.
const newLatch = name => name === 'hotbar' ? new detect.Latch(2, 1) : new detect.Latch(3, 2);
/* The MDT login pages draw a tablet frame of their own (.outer-frame and
   .inner-frame, the same on every department's index.htm). Inside the
   game's MDT that's a frame in a frame, so in the panel only it goes; the
   websites keep it. */
const MDT_IN_PANEL_CSS = `
  .outer-frame { clip-path: none !important; background: var(--container-dark) !important; }
  .outer-frame::before { display: none !important; }
  .inner-frame { width: 100% !important; height: 100% !important; border-top: 0 !important; border-bottom: 0 !important; }
`;

let settings, quitting = false, tray = null, settingsWin = null, toastWin = null, toastTimer = null;
let hotkeyFailures = [], alprState = 'off', lining = null;
const devices = {};       // 'mdt' | 'phone' → {win, view, inGame}
const tabs = {};          // 'mdt' | 'lookup' | 'cad' | 'phone' → our buttons inside the game's UI
let radioWin = null, frameWin = null;
let radioStyleChecked = false, radioStyleFixed = false;
let updateRadioBindings = () => {}, stopHook = () => {}, releaseRadio = () => {}, keysPaused = false;
const latches = Object.fromEntries(config.LANDMARK_NAMES.map(n => [n, newLatch(n)]));
const diff = {};          // last reading per landmark, shown in settings
const alerter = new alpr.Alerter();
const callWatch = new calls.CallWatch();

/* ── Settings ────────────────────────────────────────────────── */
const file = name => path.join(app.getPath('userData'), name);
function readJson(name) { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch (e) { return null; } }
function writeJson(name, data) { try { fs.writeFileSync(file(name), JSON.stringify(data, null, 1)); } catch (e) { /* read-only */ } }
const save = () => writeJson('overlay.json', settings);

const primary = () => screen.getPrimaryDisplay().bounds;
let movedPhone = null, phoneDrag = null;
const screenOf = device => (device === 'phone' && movedPhone?.screen) || settings.screens[device] || erlc.defaultScreen(device, primary());
const inGame = device => !!(settings.follow && settings.screens[device] && latches[device === 'mdt' ? 'mdtOpen' : 'phoneOpen'].open);
const fromUi = e => { try { return new URL(e.senderFrame.url).protocol === 'file:'; } catch (x) { return false; } };
const alive = w => !!(w && !w.isDestroyed());

/* ── Site pages: what they may open and use ──────────────────── */
/* For trying the phone against a local copy of civ.scrpmdt.com only: its
   address, and the page that signs a test person in there. */
const TEST_CIV = testEnv('SCRP_OVERLAY_CIV_BASE') || '';
const TEST_SIGN_IN = testEnv('SCRP_OVERLAY_SIGN_IN') || '';
const inPanel = url => config.allowedInPanel(url) || (!!TEST_CIV && String(url).startsWith(TEST_CIV));

function guard(wc) {
  wc.on('will-navigate', (e, url) => {
    if (!inPanel(url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  /* SCRP pop-outs (the ALPR pop-out, report windows) open as small windows of
     their own, kept on top; anything else goes to the browser. */
  wc.setWindowOpenHandler(({ url }) => {
    if (inPanel(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { alwaysOnTop: true, autoHideMenuBar: true, icon: ICON,
        webPreferences: { contextIsolation: true, sandbox: true } } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', child => { child.setAlwaysOnTop(true, 'screen-saver'); guard(child.webContents); });
}

/* Microphone (radio, 911 calls) and notifications, for SCRP sites only. */
function permissions() {
  function audioAllowed(wc, url) {
    if (!wc || wc.isDestroyed()) return false;
    try {
      const origin = new URL(url).origin;
      if (origin !== new URL(wc.getURL()).origin) return false;
      if (wc === radioPage()) return settings.radioEnabled && settings.radioMic && origin === new URL(settings.radioUrl).origin;
      return settings.phoneMic && wc === devices.phone?.view.webContents && devices.phone.app === 'web:#call' &&
        origin === new URL(settings.phoneUrl).origin;
    } catch { return false; }
  }
  /* The phone's own 911 screen, for a voice call: our page, in the phone's
     window, with the phone's microphone setting on. */
  function phonePageMic(wc, url) {
    try {
      return !!settings.phoneMic && !!devices.phone && alive(devices.phone.win) && wc === devices.phone.win.webContents &&
        new URL(url).href.split(/[?#]/)[0] === pathToFileURL(path.join(__dirname, 'ui', 'phone.html')).href;
    } catch { return false; }
  }
  session.defaultSession.setDisplayMediaRequestHandler((_request,callback)=>callback({}));
  const allowed = ['media', 'notifications', 'clipboard-sanitized-write'];
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const url = details.requestingUrl || wc?.getURL();
    const audioOnly = details.mediaTypes?.length && details.mediaTypes.every(t => t === 'audio');
    if (permission === 'media' && audioOnly && phonePageMic(wc, url)) return cb(true);
    cb((permission!=='notifications'||settings.notify) && config.isScrpUrl(url) && allowed.includes(permission) && (permission !== 'media' || (audioOnly && details.isMainFrame !== false && audioAllowed(wc, url))));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => {
    if (permission === 'media' && details?.mediaType !== 'video' && wc && phonePageMic(wc, wc.getURL())) return true;
    return (permission!=='notifications'||settings.notify) && config.isScrpUrl(origin) && allowed.includes(permission) &&
      (permission !== 'media' || (details?.mediaType !== 'video' && audioAllowed(wc, origin)));
  });
}

function onTop(win) {
  win.setAlwaysOnTop(true, 'screen-saver');   // above full-screen games
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
}

/* ── The MDT and phone ───────────────────────────────────────── */
function makeDevice(name) {
  const win = new BrowserWindow({
    ...screenOf(name), frame: false, show: false, resizable: false, skipTaskbar: true, icon: ICON,
    transparent: name === 'mdt',
    thickFrame: false, hasShadow: false,   // no Windows 11 border, rounded corners or shadow
    title: 'SCRP ' + TITLES[name], backgroundColor: name === 'mdt' ? '#00000000' : '#e8eef1',
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  onTop(win);
  protect(win, settings.follow);
  win.loadFile(UI(name + '.html'));
  win.webContents.on('did-finish-load', () => { if (devices[name]) devices[name].appearanceRevision = -1; place(name); });

  // Left to slow down while hidden: the MDT's own animations shouldn't cost anything then.
  const view = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true } });
  win.contentView.addChildView(view);
  guard(view.webContents);
  forwardToolKeys(win.webContents, name);
  forwardToolKeys(view.webContents, name);
  let failed = '';
  const info = () => {
    if (!alive(win)) return;
    const wc = view.webContents;
    win.webContents.send('page', { title: wc.getTitle(), failed, canGoBack: wc.navigationHistory.canGoBack(), loading: wc.isLoading() });
  };
  view.webContents.on('did-start-loading', () => { failed = ''; });
  view.webContents.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (isMain && code !== -3) { failed = desc || 'error ' + code; info(); }   // -3: replaced by another load
  });
  for (const ev of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated']) view.webContents.on(ev, info);

  if (name === 'mdt') {
    view.webContents.on('dom-ready', () => {
      view.webContents.insertCSS(MDT_IN_PANEL_CSS).catch(() => {});
      const d = devices.mdt;   // a new page: its shade again
      if (d) { const k = d.shade; d.shade = 1; d.shadeKey = null; shadeView(d, k ?? 1); }
    });
    view.webContents.loadURL(config.department(settings.department).mdt);
  }
  else {
    // The phone opens on its home screen. The site loads behind it now, so
    // 911, Tips and the rest only switch pages when picked.
    view.setVisible(false);
    const c = civClient();
    view.webContents.loadURL(c.base + '/');
  }
  win.on('close', e => { if (!quitting) { e.preventDefault(); hideDevice(name); } });
  win.on('show', sendState);
  win.on('hide', sendState);
  // The MDT shows the department's site, or our Lookup or CAD page (ui/lookup.js, ui/cad.js) in its place.
  return (devices[name] = { win, view, inGame: false, app: null, mode: 'site' });
}

const device = name => (devices[name] && alive(devices[name].win) ? devices[name] : makeDevice(name));
const isOpen = name => name === 'radio' ? alive(radioWin) && radioWin.isVisible()
  : name === 'tablet' ? alive(tabletWin) && tabletWin.isVisible()
  : !!(devices[name] && alive(devices[name].win) && devices[name].win.isVisible());

/* Size and place a device panel for where the game is now, and tell its page. */
function place(name) {
  const d = device(name), s = screenOf(name), ig = inGame(name);
  d.inGame = ig;
  let page, viewTop;
  if (name === 'mdt') {
    const l = erlc.mdtLayout(s, ig);
    d.win.setBounds(l.panel);
    // The game's signal icons and X show through, and take their own clicks.
    if (process.platform !== 'darwin') {
      d.win.setShape(l.hole ? [
        { x: 0, y: 0, width: l.hole.x, height: l.panel.height },
        { x: l.hole.x, y: l.hole.height, width: l.panel.width - l.hole.x, height: l.panel.height - l.hole.height },
      ] : []);
    }
    viewTop = l.headerH;
    page = { inGame: ig, headerH: l.headerH, holeW: l.hole ? l.hole.width : 0, titleShift: ig ? -(l.panel.x - s.x) / 2 : 0, mode: d.mode };
    d.view.setBounds({ x: 0, y: viewTop, width: l.panel.width, height: l.panel.height - viewTop });
    d.view.setVisible(d.mode === 'site');
    d.view.webContents.setZoomFactor(Math.max(0.6, Math.min(1, l.panel.width / 1280)));
  } else {
    const full = ig;   // Our UI owns the whole phone, including its status bar.
    const l = erlc.phoneLayout(s, ig, settings.phoneGrid, full);
    d.win.setBounds(l.panel);
    // Round corners, like the newer phones' screens, so the frame shows.
    if (process.platform !== 'darwin') d.win.setShape(ig ? roundCorners(l.panel.width, l.panel.height, full ? l.cornerTop : 0, l.corner) : []);
    const appBar = Math.round(PHONE_APP_BAR * s.height);
    viewTop = l.top + appBar;
    page = {
      inGame: ig, top: l.top, appBar, originY: l.panel.y - s.y, screenW: s.width, screenH: s.height,
      grid: { cols: erlc.PHONE.COLS, row0: l.grid.row0, pitch: l.grid.pitch, icon: erlc.PHONE.ICON, topRowEnd: erlc.PHONE.TOP_ROW_END },
      foot: ig ? l.foot : 0, barY: l.grid.barY,
      status: full ? phoneStatus() : null,   // the game's status bar, copied at line-up
      apps: config.PHONE_APPS.map(a => ({ id: a.id, name: a.name })),
    };
    d.view.setBounds({ x: 0, y: viewTop, width: l.panel.width, height: l.panel.height - viewTop - page.foot });
    d.view.webContents.setZoomFactor(Math.max(0.5, Math.min(1, l.panel.width / 360)));
  }
  page.look = lookOf(name);
  page.hdrBoost = boostFor(name);
  page.captureHdr = gameHdr;
  if (name === 'mdt') { page.shade = mdtShade(); shadeView(d, page.shade); page.dept = config.departmentShort(settings.department); }
  if (name === 'phone') {
    page.dots = dotCounts();
    if (d.appearanceRevision !== wallpaperRevision) { page.appearance = phoneAppearance(); d.appearanceRevision = wallpaperRevision; }
  }
  d.win.webContents.send('layout', page);
}

/* A window shape with its corners rounded off (radius top and bottom), in 2px bands. */
function roundCorners(width, height, top, bottom) {
  const fits = r => r >= 3 && r * 2 <= Math.min(width, height);
  const rt = fits(top) ? top : 0, rb = fits(bottom) ? bottom : 0;
  if (!rt && !rb) return [];
  const band = (y, h, dy, r) => {
    const inset = Math.ceil(r - Math.sqrt(Math.max(0, r * r - dy * dy)));
    return { x: inset, y, width: width - 2 * inset, height: h };
  };
  const rects = [];
  for (let y = 0; y < rt; y += 2) rects.push(band(y, Math.min(2, rt - y), rt - y, rt));   // above the top corners' centres
  rects.push({ x: 0, y: rt, width, height: height - rt - rb });
  for (let y = height - rb; y < height; y += 2) {
    const h = Math.min(2, height - y);
    rects.push(band(y, h, y + h - (height - rb), rb));   // below the bottom corners' centres
  }
  return rects;
}

/* The game's status bar, cut from the line-up capture (find.statusStrip)
   and kept as phone-status.png, so SCRP's phone can cover the whole screen.
   A data: URL for the page, or null when there isn't one. */
let statusCache;
function phoneStatus() {
  if (!settings.phoneGrid) return null;
  if (statusCache === undefined) {
    const img = nativeImage.createFromPath(file('phone-status.png'));
    statusCache = img.isEmpty() ? null : img.toDataURL();
  }
  return statusCache;
}
function savePhoneStatus(strip) {
  statusCache = null;
  try {
    if (!strip) { fs.rmSync(file('phone-status.png'), { force: true }); return; }
    const img = nativeImage.createFromBitmap(strip.data, { width: strip.width, height: strip.height });
    fs.writeFileSync(file('phone-status.png'), img.toPNG());
    statusCache = img.toDataURL();
  } catch (e) { statusCache = null; }
}

/* mode, for the MDT: 'site' (the department's MDT), 'lookup' or 'cad'. */
function showDevice(name, mode = 'site') {
  const d = device(name);
  if (name === 'mdt') d.mode = mode === 'lookup' && hasLookup() ? 'lookup' : mode === 'cad' && hasCad() ? 'cad' : 'site';
  place(name);
  d.win.show();
  d.win.focus();
  if ((name === 'mdt' && d.mode === 'site') || (d.app && !nativeApp(d.app))) d.view.webContents.focus();
  updateTabs();
}
const hasLookup = () => !!config.department(settings.department).lookup;
const hasCad = () => !!config.department(settings.department).cad;
const mdtMode = () => (devices.mdt && devices.mdt.mode) || 'site';

const pausedDevices = new Map();
function hideDevice(name, suspend = false) {
  if (!suspend) {
    pausedDevices.delete(name);
    if (name === 'phone' && alive(devices.phone?.win)) devices.phone.win.webContents.send('page', { dismissShade:true });
  }
  if (devices[name] && alive(devices[name].win)) devices[name].win.hide();
  if (name === 'mdt' && !suspend && mdtMoves) moveMdt();
  updateTabs();
}

function toggle(name) {
  if (name === 'radio') { if (isOpen('radio')) radioWin.hide(); else showRadio(); return; }
  if (name === 'tablet') { if (isOpen('tablet')) hideTablet(); else showTablet(null); return; }
  if (name === 'mdt' && isOpen('mdt') && mdtMode() !== 'site') { showDevice('mdt'); return; }   // from Lookup or CAD to the MDT
  if (isOpen(name)) hideDevice(name); else showDevice(name);
}

/* Number tools reach Roblox only from an open device, never a typing field. */
function forwardToolKeys(wc, name) {
  let sending = false;
  wc.on('before-input-event', (_event, input) => {
    if (!windows || !settings.follow || !settings.inputHook || keysPaused || sending ||
        input.type !== 'keyDown' || input.isAutoRepeat || !/^[0-9]$/.test(input.key) ||
        input.control || input.alt || input.meta || input.shift || !isOpen(name) || !devices[name]?.inGame) return;
    sending = true;
    wc.executeJavaScript(EDITING_JS).then(typing => {
      if (typing || wc.isDestroyed() || webContents.getFocusedWebContents() !== wc || !isOpen(name)) return;
      return gameClient().toolKey(input.key);
    }).catch(() => {}).finally(() => { sending = false; });
  });
}

/* The phone's own apps, by id; the address comes from config. */
const nativeApp = id => config.PHONE_APPS.some(a => a.id === id && a.native);
function phoneApp(id) {
  const d = device('phone');
  if (id === null) { d.app = null; d.view.setVisible(false); d.win.webContents.send('page', { home: true }); d.win.webContents.focus(); return; }
  if (nativeApp(id)) { d.app = id; d.view.setVisible(false); d.win.webContents.focus(); noticeSeen(id); return; }   // phone.js draws it
  const url = config.phoneAppUrl(id, { phoneUrl: civClient().base + '/' });   // the page loaded behind the phone, so only its pane changes
  if (!url) return;
  if (d.app !== id) d.view.webContents.loadURL(url);
  d.app = id;
  d.view.setVisible(true);
  d.view.webContents.focus();
}

/* ── The SCRP buttons inside the game's MDT rail and phone ───── */
function makeTab(name) {   // 'mdt' | 'lookup' | 'cad' | 'phone'
  const win = new BrowserWindow({
    width: 60, height: 60, frame: false, show: false, resizable: false, focusable: false, skipTaskbar: true,
    thickFrame: false, transparent: name === 'phone', hasShadow: false, backgroundColor: name === 'phone' ? '#00000000' : '#121e34',
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  onTop(win);
  protect(win);
  win.webContents.once('did-finish-load', () => { win.tabReady = true; updateTabs(); });
  win.loadFile(UI('tab.html'), { query: { device: name } });
  return (tabs[name] = win);
}

function updateTabs() {
  const RAIL = { mdt: 'tab', lookup: 'lookupTab', cad: 'cadTab' };
  for (const name of ['mdt', 'lookup', 'cad', 'phone']) {
    const dev = name === 'phone' ? 'phone' : 'mdt';
    const want = inGame(dev) && (dev === 'mdt' ? name === 'mdt' || (name === 'lookup' ? hasLookup() : hasCad()) : latches.phoneHome.open && !isOpen('phone'));
    let t = tabs[name];
    if (!want) { if (alive(t)) t.hide(); continue; }
    if (!alive(t)) t = makeTab(name);
    if (!t.tabReady) continue;
    const s = screenOf(dev);
    const r = name === 'phone' ? erlc.phoneLayout(s, true, settings.phoneGrid, !!phoneStatus()).tab : erlc.mdtLayout(s, true)[RAIL[name]];
    // The phone icon gets room below for its shadow.
    t.setBounds(name === 'phone' ? { ...r, height: r.height + Math.round(r.height * 0.08) } : r);
    const on = isOpen(dev) && (dev !== 'mdt' || mdtMode() === (name === 'mdt' ? 'site' : name));
    const dots = name === 'phone' ? Object.values(dotCounts()).reduce((a, b) => a + b, 0) : name === 'cad' ? callWatch.unseen : 0;
    t.webContents.send('active', { on, look: lookOf(dev), hdrBoost: boostFor(dev), captureHdr: gameHdr, dots, status: name === 'cad' ? callWatch.status : '' });
    if (!t.isVisible()) t.showInactive();
    // Built (hidden) the first time its button shows, so the first click opens it at once.
    if (!devices[dev] || !alive(devices[dev].win)) device(dev);
  }
  updateTool();
}

/* ── Following the game ──────────────────────────────────────── */

/* A transition the game made: its MDT or phone opened or closed, or the
   phone went to or left its home screen. */
function onGame(landmark, act) {
  if (landmark === 'mdtOpen' && act === 'hide') hideDevice('mdt');
  else if (landmark === 'phoneOpen' && act === 'hide') {
    hideDevice('phone');
    if (movedPhone) { movedPhone = null; configureWatcher(); }
  } else if (landmark === 'mdtOpen' && isOpen('mdt')) place('mdt');      // ours was open on its own: fit it in
  else if (landmark === 'phoneOpen' && isOpen('phone')) place('phone');
  updateTabs();
}

let hookRunning = false;
/* Roblox window capture. No display or screenshot fallback. */
let watchState = 'off';
const game = require('./game');
const windows = process.platform === 'win32';
let client, pollTimer, autoWhite = 1;
const boostFor = name => windows && name === 'phone' && settings.autoPhoneHdr && settings.follow
  ? autoWhite : config.brightness(settings, name);

function physical(display) {
  const { bounds, scaleFactor } = display;
  return { ...screen.dipToScreenPoint({ x: bounds.x, y: bounds.y }),
    width: Math.round(bounds.width * scaleFactor), height: Math.round(bounds.height * scaleFactor) };
}
function gameClient() {
  return client ||= game.captureClient(app.isPackaged ? path.join(process.resourcesPath, 'game.exe')
    : path.join(__dirname, 'installer', 'build', 'game.exe'));
}
function pauseGame(state) {
  if (watchState === state) return;
  const was = watchState;
  watchState = state;
  if (was === 'paused' || state === 'paused') registerHotkeys();   // Roblox isn't in front: let other games have the keys
  phoneDrag = null;
  for (const name of config.LANDMARK_NAMES) {
    delete diff[name];
    latches[name] = newLatch(name);
  }
  for (const name of config.DEVICES) if (devices[name]?.inGame && isOpen(name)) {
    if (state === 'paused' && settings.screenshots) pausedDevices.set(name, { mode: devices[name].mode, misses: 0 });
    hideDevice(name, true);
  }
  if (state !== 'paused') pausedDevices.clear();
  updateTabs();
  sendState();
}
async function pollGame(generation) {
  if (quitting || generation !== watchGeneration || !settings.follow) return;
  try {
    if (lining) return;
    if (phoneDrag) await trackPhoneDrag();
    const displays = new Map(screen.getAllDisplays().map(d => [String(d.id), physical(d)]));
    const profiles = {};
    for (const name of config.LANDMARK_NAMES) {
      const l = movedPhone?.[name] || settings.learned[name];
      if (l && displays.has(l.display)) profiles[name] = l;
    }
    let patch;
    if (settings.autoPhoneHdr && profiles.phoneHome && profiles.phoneOpen) {
      const p = screenOf('phone');
      const point = (x, y) => screen.dipToScreenPoint({ x: Math.round(p.x + x*p.width), y: Math.round(p.y + y*p.height) });
      const a = point(.25, .92), b = point(.75, .96);
      if (b.x > a.x && b.y > a.y) patch = { ...a, width: b.x-a.x, height: b.y-a.y };
    }
    const plan = game.plan(profiles, displays, patch);
    const data = await gameClient().read(plan.boxes);
    if (quitting || generation !== watchGeneration || lining) return;
    if (!data) return pauseGame('paused');
    // SDR or HDR now (game.exe's fourth byte), for the colours measured on each.
    let lit = 0, seen = 0;
    for (let i = 3; i < data.length; i += 64) { seen++; if (data[i]) lit++; }
    const hdrNow = seen > 0 && lit / seen > 0.02;
    if (hdrNow === gameHdr) hdrVotes = 0;
    else if (++hdrVotes >= 5) { gameHdr = hdrNow; hdrVotes = 0; if (isOpen('mdt')) place('mdt'); updateTabs(); }
    const { result, white } = plan.measure(data);
    for (const name of config.LANDMARK_NAMES) if (!profiles[name] && settings.learned[name]) result[name] = 255;
    if (white !== null && Math.abs(white-autoWhite) >= .095) {
      autoWhite = white;
      if (isOpen('phone')) place('phone');
      updateTabs();
    }
    onReadings(result);
    await recoverPhone(generation);
  } catch (e) {
    if (generation === watchGeneration && !quitting) pauseGame(e.blocked ? 'blocked' : 'unavailable');
  } finally {
    if (!quitting && generation === watchGeneration && settings.follow)
      pollTimer = setTimeout(() => pollGame(generation), ['unavailable', 'blocked'].includes(watchState) ? 3000 :
        lining || watchState === 'paused' || !Object.keys(settings.learned).length ? 200 : 55);
  }
}

function startWatcher() { configureWatcher(); }
let watchGeneration = 0, watchTimeout;
async function configureWatcher() {
  const generation = ++watchGeneration;
  clearTimeout(pollTimer);
  if (!windows || !settings.follow) {
    const was = watchState;
    client?.close(); client=null; watchState='off';
    pausedDevices.clear();
    if (was === 'paused') registerHotkeys();
    return;
  }
  pollGame(generation);
}
let lastStateSent = 0;
function onReadings(r) {
  if (!settings.follow) return;
  if (watchState !== 'ok') { clearTimeout(watchTimeout); const was = watchState; watchState = 'ok'; if (was === 'paused') registerHotkeys(); }
  for (const [name, d] of Object.entries(r)) {
    const l = movedPhone?.[name] || settings.learned[name];
    if (!l || typeof d !== 'number') continue;
    if (phoneDrag && name.startsWith('phone')) continue;
    const reading = name === 'phoneOpen' ? detect.phoneReading(d, overHome(), l.rects.length, r.earpiece, r.phoneHome) : d;
    diff[name] = reading;
    if (lining) continue;
    const act = latches[name].update(reading <= l.threshold);
    if (act) onGame(name, act);
  }
  for (const [name, resume] of pausedDevices) {
    if (inGame(name)) {
      pausedDevices.delete(name);
      showDevice(name, resume.mode);
    } else if (Number.isFinite(r[name === 'phone' ? 'phoneOpen' : 'mdtOpen']) && ++resume.misses >= 3) {
      pausedDevices.delete(name);
    }
  }
  if (Date.now() - lastStateSent > 200) { lastStateSent = Date.now(); sendState(); }
}

function overHome() {
  return inGame('phone') && erlc.inside(screen.getCursorScreenPoint(), erlc.phoneLayout(screenOf('phone'), true, settings.phoneGrid).homeButton);
}

// Follow a drag only if the game actually moved both bezel landmarks.
// Never shift the saved calibration, the toolbar or the MDT.
function phoneAt(target) {
  const display = screen.getDisplayMatching(target), candidate = { screen: target };
  for (const name of LANDMARKS_OF.phone) {
    const saved = settings.learned[name]; if (!saved) return null;
    const rects = erlc.landmarkRects(name, target).slice(0, saved.rects.length).map(r => layout.relativeRect(r, display.bounds));
    if (rects.some(r => !r.w || !r.h)) return null;
    candidate[name] = { ...saved, display: String(display.id), rects };
  }
  return candidate;
}
function phoneMatches(candidate, shot) {
  const l = candidate.phoneOpen;
  return detect.landmarkDifference('phoneOpen', detect.signatureOf(shot.bitmap, shot.width, shot.height, l.rects), l.sig) <= l.threshold;
}
function movePhoneDrag(point, force = false) {
  const drag = phoneDrag; if (!drag || lining) return;
  if (!force && Date.now() - (drag.lastMoveAt || 0) < 16) return;
  drag.lastMoveAt = Date.now();
  const target = { ...drag.s, x: drag.s.x + point.x - drag.pt.x, y: drag.s.y + point.y - drag.pt.y };
  const candidate = phoneAt(target); if (!candidate) return;
  drag.pending = candidate;
}
async function trackPhoneDrag() {
  const drag = phoneDrag;
  if (!drag || Date.now() - (drag.lastCaptureAt || 0) < 65) return;
  drag.lastCaptureAt = Date.now();
  const shot = await captureFull(screen.getDisplayMatching(drag.s));
  if (!shot || phoneDrag !== drag || lining) return;
  let candidate = drag.pending;
  if (!candidate || !phoneMatches(candidate, shot)) {
    const found = find.findPhone(shot.bitmap, shot.width, shot.height);
    candidate = found && phoneAt(toScreen(shot, found));
  }
  if (!candidate || !phoneMatches(candidate, shot)) return;
  movedPhone = candidate;
  if (isOpen('phone')) place('phone');
  updateTabs();
}
async function finishPhoneDrag() {
  const drag = phoneDrag; if (!drag) return;
  let confirmed = false;
  try {
    movePhoneDrag(screen.getCursorScreenPoint(), true);
    drag.lastCaptureAt = 0;
    await trackPhoneDrag();
    await new Promise(resolve => setTimeout(resolve, 75));
    if (phoneDrag !== drag || lining || !movedPhone) return;
    const candidate = movedPhone;
    const shot = await captureFull(screen.getDisplayMatching(candidate.screen));
    if (phoneDrag !== drag || !shot || !phoneMatches(candidate, shot)) return;
    confirmed = true;
  } finally {
    if (phoneDrag === drag) {
      if (!confirmed) movedPhone = drag.previous;
      phoneDrag = null;
      if (isOpen('phone')) place('phone');
      updateTabs(); configureWatcher();
    }
  }
}
let lastPhoneSearch = 0;
async function recoverPhone(generation) {
  if (phoneDrag || lining || latches.phoneOpen.open || !settings.learned.phoneOpen || Date.now()-lastPhoneSearch < 1800) return;
  lastPhoneSearch = Date.now();
  for (const display of screen.getAllDisplays()) {
    const shot = await captureFull(display);
    if (!shot || generation !== watchGeneration || phoneDrag || lining) return;
    const found = find.findPhone(shot.bitmap, shot.width, shot.height); if (!found) continue;
    const candidate = phoneAt(toScreen(shot, found));
    if (candidate && phoneMatches(candidate, shot)) { movedPhone = candidate; return; }
  }
}

/* Clicks on the game's own buttons hand back to the game: its MDT rail and
   X, and the phone's home button. Only the click's position is looked at. */
function onClick(p) {
  const pt = process.platform === 'win32' ? screen.screenToDipPoint(p) : p;
  if (isOpen('mdt') && devices.mdt.inGame) {
    const l = erlc.mdtLayout(screenOf('mdt'), true);
    const ours = erlc.inside(pt, l.tab) || (hasLookup() && erlc.inside(pt, l.lookupTab)) || (hasCad() && erlc.inside(pt, l.cadTab));
    if ((erlc.inside(pt, l.rail) && !ours) || erlc.inside(pt, l.gameClose)) hideDevice('mdt');
  }
  if (inGame('phone') && !lining) {
    const s = screenOf('phone'), l = erlc.phoneLayout(s, true, settings.phoneGrid, true);
    if (erlc.inside(pt, l.homeButton)) { if (isOpen('phone')) hideDevice('phone'); return; }
    const bezel = { x: s.x - s.width * .06, y: s.y - s.height * .14, width: s.width * 1.12, height: s.height * 1.28 };
    if (erlc.inside(pt, bezel) && (!isOpen('phone') || !erlc.inside(pt, l.panel))) {
      const drag = phoneDrag = { pt, s, previous: movedPhone };
      setTimeout(() => { if (phoneDrag === drag) finishPhoneDrag().catch(() => {}); }, 15000);
    }
  }
}

/* Line up: a see-through frame with guides, dragged over the game's MDT or
   phone screen. Saving it also learns the landmarks, so the game's MDT (any
   page) or phone (on its home screen) has to be open underneath. */
function lineUp(name) {
  if (!windows || !settings.follow) { showToast({message:'Enable Follow Roblox in Permissions before lining up devices.'},5000); return; }
  if (lining) return;
  lining = name;
  hideDevice(name);
  for (const t of Object.values(tabs)) if (alive(t)) t.hide();
  if (alive(settingsWin)) settingsWin.hide();
  if (alive(welcomeWin)) welcomeWin.hide();
  frameWin = new BrowserWindow({
    ...screenOf(name), frame: false, show: false, transparent: true, resizable: false, hasShadow: false, skipTaskbar: true,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  onTop(frameWin);
  protect(frameWin);
  frameWin.loadFile(UI('frame.html'));
  frameWin.webContents.on('did-finish-load', async () => {
    const guides = name === 'mdt'
      ? [
          { x: 0, y: 0, w: erlc.MDT.RAIL_W, h: 1, kind: 'line' },
          { x: 0, y: 0, w: 1, h: erlc.MDT.HEADER_H, kind: 'line' },
          ...Array.from({ length: erlc.MDT.USED_SLOTS }, (_, i) => ({ x: 0, y: erlc.MDT.SLOT_TOP + i * erlc.MDT.SLOT_PITCH, w: erlc.MDT.RAIL_W, h: erlc.MDT.SLOT_H, kind: 'slot' })),
          { x: erlc.MDT.STATUS_X, y: 0, w: 1 - erlc.MDT.STATUS_X, h: erlc.MDT.HEADER_H, kind: 'slot' },
        ]
      : [
          { x: 0, y: 0, w: 1, h: erlc.PHONE.STATUS_H, kind: 'line' },
          { x: 0, y: 0, w: 1, h: erlc.PHONE.TOP_ROW_END, kind: 'line' },
          // The game's apps: square, whatever the phone's shape.
          ...Array.from({ length: erlc.PHONE.FREE_SLOT }, (_, i) => ({
            x: erlc.PHONE.COLS[i % 3], y: erlc.PHONE.ROW0 + Math.floor(i / 3) * erlc.PHONE.ROW_PITCH,
            w: erlc.PHONE.ICON, square: true, kind: 'slot',
          })),
        ];
    const { found, problem } = await findOnScreen(name);
    if (!alive(frameWin)) return;
    if (found) frameWin.setBounds(found);
    frameWin.webContents.send('frame', { device: name, title: TITLES[name], guides, found: !!found, problem });
    frameWin.show();
    frameWin.focus();
  });
}

/* A full-size screenshot of one display, for finding the game's screens. */
async function captureFull(display) {
  const size = { width: Math.round(display.bounds.width * display.scaleFactor), height: Math.round(display.bounds.height * display.scaleFactor) };
  if (windows) {
    if (!settings.follow) return null;
    const bitmap = await gameClient().read([physical(display)]);
    return bitmap && { bitmap, ...size, display };
  }
  return null;
}
// Screenshot pixels ↔ screen coordinates.
const toScreen = (shot, r) => {
  const k = shot.display.bounds.width / shot.width;
  return { x: Math.round(shot.display.bounds.x + r.x * k), y: Math.round(shot.display.bounds.y + r.y * k), width: Math.round(r.width * k), height: Math.round(r.height * k) };
};
const toShot = (shot, r) => {
  const k = shot.width / shot.display.bounds.width;
  return { x: (r.x - shot.display.bounds.x) * k, y: (r.y - shot.display.bounds.y) * k, width: r.width * k, height: r.height * k };
};

/* Look for the game's MDT or phone on every display (the frame and our
   other windows are hidden from screenshots). With nothing found, problem
   says when that's because Roblox couldn't be seen at all. */
async function findOnScreen(name) {
  let seen = false;
  try {
    for (const display of [screen.getDisplayMatching(screenOf(name)), ...screen.getAllDisplays()]) {
      const shot = await captureFull(display);
      if (!shot) continue;
      seen = true;
      const r = name === 'mdt' ? find.findMdt(shot.bitmap, shot.width, shot.height) : find.findPhone(shot.bitmap, shot.width, shot.height);
      if (r) return { found: toScreen(shot, r) };
    }
  } catch (e) {
    console.error('find:', e.message);
    return { found: null, problem: e.blocked ? 'blocked' : 'unavailable' };
  }
  return { found: null, problem: seen ? undefined : 'paused' };
}

async function findAgain() {
  if (!alive(frameWin) || !lining) return;
  const name = lining;
  frameWin.hide();
  await new Promise(r => setTimeout(r, 250));
  const { found, problem } = await findOnScreen(name);
  if (!alive(frameWin) || lining !== name) return;
  if (found) frameWin.setBounds(found);
  frameWin.webContents.send('frame', { found: !!found, problem, again: true });
  frameWin.show();
  frameWin.focus();
}

/* The game's colours, measured when the device was lined up: one set for
   an SDR screen and one for HDR, where the game draws its MDT brighter. */
let gameHdr = false, hdrVotes = 0;
const lookOf = name => ((settings.looks || {})[name] || {})[gameHdr ? 'hdr' : 'sdr'] || find.DEFAULT_LOOK[name];
const mdtShade = () => find.mdtShade(((settings.looks || {}).mdt || {})[gameHdr ? 'hdr' : 'sdr']);
/* The department's site, darkened to match (it has its own colours). */
const shadeCss = k => `html::after { content: ""; position: fixed; inset: 0; background: rgba(0, 0, 0, ${(1 - k).toFixed(2)}); pointer-events: none; z-index: 2147483647; }`;
async function shadeView(d, k) {
  if (d.shade === k) return;
  d.shade = k;
  const wc = d.view.webContents;
  if (d.shadeKey) { wc.removeInsertedCSS(d.shadeKey).catch(() => {}); d.shadeKey = null; }
  if (k < 1) d.shadeKey = await wc.insertCSS(shadeCss(k)).catch(() => null);
}

let frameStart = null;
function frameMove(mode, dx, dy) {
  if (!alive(frameWin) || !lining) return;
  const b = frameStart || frameWin.getBounds();
  if (mode === 'move') frameWin.setBounds({ ...b, x: Math.round(b.x + dx), y: Math.round(b.y + dy) });
  else if (lining === 'phone' && frameStart) {   // phones come in several shapes: drag the corner freely
    frameWin.setBounds({ x: b.x, y: b.y, width: Math.max(120, Math.round(b.width + dx)), height: Math.max(200, Math.round(b.height + dy)) });
  } else {   // resize from the bottom-right corner, keeping the MDT's shape (or, from the keyboard, the phone's)
    const aspect = lining === 'mdt' ? erlc.MDT.ASPECT : b.width / b.height;
    const width = Math.max(120, Math.round(b.width + dx));
    frameWin.setBounds({ x: b.x, y: b.y, width, height: Math.round(width / aspect) });
  }
}

async function finishLineUp(keep) {
  const name = lining;
  if (!name || !alive(frameWin)) return;
  try {
    if (keep) {
      const s = frameWin.getBounds();
      frameWin.hide();
      await new Promise(r => setTimeout(r, 350));
      const display = screen.getDisplayMatching(s);
      const full = await captureFull(display);
      if (!full || (windows && !full.bitmap.some(v => v))) throw new Error('Keep Roblox visible on this display');
      if (name === 'phone') movedPhone = phoneDrag = null;
      settings.screens[name] = s;
      for (const lm of LANDMARKS_OF[name]) {
        const rects = erlc.landmarkRects(lm, s).map(r => layout.relativeRect(r, display.bounds))
          .filter(r => r.w > 0 && r.h > 0);
        if (!rects.length) throw new Error('Keep the device and bezel on one display');
        const old = settings.learned[lm];
        settings.learned[lm] = { display: String(display.id), rects, sig: detect.signatureOf(full.bitmap, full.width, full.height, rects), threshold: old ? old.threshold : detect.DEFAULT_THRESHOLD };
        latches[lm] = newLatch();
      }
      const inShot = toShot(full, s);
      gameHdr = find.isHdrCapture(full.bitmap, full.width, full.height, inShot);
      hdrVotes = 0;
      if (name === 'mdt') {
        // The game's MDT colours here, kept for this kind of screen (SDR or HDR).
        const l = find.look('mdt', full.bitmap, full.width, full.height, inShot);
        if (l !== find.DEFAULT_LOOK.mdt) settings.looks.mdt = { ...(settings.looks.mdt || {}), [gameHdr ? 'hdr' : 'sdr']: l };
      }
      if (name === 'phone') {
        // This phone's own rows and home control (the styles differ a little).
        settings.phoneGrid = find.phoneGrid(full.bitmap, full.width, full.height, inShot);
        savePhoneStatus(settings.phoneGrid && find.statusStrip(full.bitmap, full.width, full.height, inShot, settings.phoneGrid.cornerTop));
        learnHotbar(full, display, s);
      }
      save();
      configureWatcher();
      showToast({ message: name === 'mdt' ? 'MDT lined up. Look for the SCRP button in its rail.' : 'Phone lined up. Look for the SCRP app on its home screen.' }, 6000);
    }
  } catch (e) {
    showToast({ message: `Couldn't save that: ${e.message}` }, 6000);
  } finally {
    if (alive(frameWin)) frameWin.destroy();
    frameWin = null;
    lining = null;
    if (windows && !settings.follow) configureWatcher();
    frameStart = null;
    if (alive(settingsWin)) settingsWin.showInactive();
    if (alive(welcomeWin)) { if (setupBounds) welcomeWin.setBounds(setupBounds); setupBounds = null; welcomeWin.show(); welcomeWin.focus(); }
    sendState();
  }
}

/* ── The radio ───────────────────────────────────────────────── */
/* The radio page draws its own frame and buttons (it's built for the SCRP
   Radio app), so it gets a plain window and the same bridge as that app.
   In its handheld look the window is see-through around the radio and
   sized to it; the page says which look it's in. */
function showRadio() {
  if (!settings.radioEnabled) return;
  if (!alive(radioWin)) {
    const handheld = settings.radioStyle === 'handheld';
    const key = handheld ? 'radioHandheld' : 'radio';
    const webPreferences = { preload: path.join(__dirname, 'preload-radio.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false };
    const bounds = layout.placed(key, settings.bounds[key], screen.getAllDisplays().map(d => d.bounds), primary(), settings.radioSize);
    radioWin = new BrowserWindow(handheld
      ? { ...bounds, frame: false, show: false, transparent: true, resizable: false, hasShadow: false, backgroundColor: '#00000000', icon: ICON, title: 'SCRP Radio', webPreferences }
      : { ...bounds, minWidth: 300, minHeight: 420, frame: false, show: false, icon: ICON, title: 'SCRP Radio', backgroundColor: '#15181d', webPreferences });
    onTop(radioWin);
    guard(radioWin.webContents);
    radioStyleFixed = false;
    radioWin.webContents.on('did-start-loading', () => { radioStyleChecked = false; });
    radioWin.webContents.on('did-finish-load', () => syncRadio().catch(()=>{}));
    radioWin.webContents.on('did-finish-load',()=>radioPage()?.send('radio-global-keys',settings.radioKeys && settings.inputHook));
    radioWin.loadURL(settings.radioUrl);
    let t = null;
    const remember = () => { clearTimeout(t); t = setTimeout(() => { if (alive(radioWin)) { settings.bounds[key] = radioWin.getBounds(); save(); } }, 400); };
    radioWin.on('move', remember);
    radioWin.on('resize', remember);
    radioWin.on('close', e => { if (!quitting) { e.preventDefault(); radioWin.hide(); } });
    radioWin.on('show', sendState);
    radioWin.on('hide', sendState);
    radioWin.once('ready-to-show', () => radioWin.show());
    return;
  }
  radioWin.show();
  radioWin.focus();
}

/* Settings changed the handheld radio's size: the open one changes around its middle. */
function resizeRadio() {
  if (settings.radioStyle !== 'handheld') return;
  const was = alive(radioWin) ? radioWin.getBounds() : settings.bounds.radioHandheld;
  if (!was) return;
  const next = layout.resized(was, settings.radioSize, screen.getDisplayMatching(was).bounds);
  settings.bounds.radioHandheld = next;
  save();
  if (alive(radioWin)) radioWin.setBounds(next);
}

const radioPage = () => (alive(radioWin) ? radioWin.webContents : null);
const radioControlPage = () => {
  const wc=radioPage();
  try { return wc && new URL(wc.getURL()).origin===new URL(settings.radioUrl).origin ? wc : null; } catch { return null; }
};
const fromRadio = e => !!radioPage() && e.sender === radioPage();
async function syncRadio() {
  const wc=radioControlPage();
  if (!wc || !config.isScrpUrl(wc.getURL())) return;
  const prefs=settings.radioPreferences;
  const loaded=await wc.executeJavaScript(radioSettings.script(prefs ? {preferences:prefs,
    bindings:radioSettings.bindings((readJson('radio-keys.json')||{}).hotkeys || {ptt:{kind:'key',code:'Backquote'}})} : null));
  if (!prefs) {
    settings.radioPreferences=radioSettings.preferences(loaded?.preferences);
    if(loaded?.bindings)writeJson('radio-keys.json',{hotkeys:radioSettings.bindings(loaded.bindings)});
    save();
  }
  sendState();
}
ipcMain.on('hotkeys',(e,map)=>{
  if(!fromRadio(e) || !map || typeof map!=='object')return;
  const clean=radioSettings.bindings(map);
  updateRadioBindings(clean);
  if(Object.keys(map).length)writeJson('radio-keys.json',{hotkeys:clean});
  sendState();
});
ipcMain.on('ptt-key',(e,key)=>{
  if(!fromRadio(e))return;
  const map=radioSettings.bindings({...((readJson('radio-keys.json')||{}).hotkeys||{}),ptt:key});
  writeJson('radio-keys.json',{hotkeys:map});updateRadioBindings(map);sendState();
});
ipcMain.handle('radio-settings',async(e,change)=>{
  if(!alive(settingsWin) || e.sender!==settingsWin.webContents || !fromUi(e))return null;
  if(change?.bindings) {
    const map=radioSettings.bindings(change.bindings);
    writeJson('radio-keys.json',{hotkeys:map});updateRadioBindings(map);
    if(radioControlPage()) await radioControlPage().executeJavaScript(radioSettings.script({bindings:map})).catch(()=>{});
  }
  if(change?.refresh && radioControlPage()) {
    const loaded=await radioControlPage().executeJavaScript(radioSettings.script()).catch(()=>null);
    if(loaded){settings.radioPreferences=radioSettings.preferences(loaded.preferences);save();}
  }
  return state();
});
ipcMain.handle('system-permissions',(e)=>{
  if(!alive(settingsWin)||e.sender!==settingsWin.webContents||!fromUi(e))return false;
  if(process.platform==='win32')shell.openExternal('ms-settings:privacy-microphone');
  return process.platform==='win32';
});

/* The radio page's own minimize and close buttons hide it; it keeps playing. */
ipcMain.on('radio-open-settings',e=>{if(fromRadio(e))openSettings('radio');});
/* The handheld radio's corner grip. The window can't be resized by its
   edges (it's see-through around the drawing), so the page asks. */
let radioResizeFrom = null;
ipcMain.on('radio-resize', (e, phase, dx, dy) => {
  if (!fromRadio(e) || settings.radioStyle !== 'handheld' || !alive(radioWin)) return;
  if (phase === 'start') { radioResizeFrom = radioWin.getBounds(); return; }
  if (!radioResizeFrom) return;
  if (phase === 'move' && Number.isFinite(dx) && Number.isFinite(dy)) {
    radioWin.setBounds(layout.dragged(radioResizeFrom, dx, dy, screen.getDisplayMatching(radioResizeFrom).bounds));
  } else if (phase === 'end') {
    radioResizeFrom = null;
    settings.bounds.radioHandheld = radioWin.getBounds();
    save();
  }
});
ipcMain.on('window', (e, what) => { if (fromRadio(e) && (what === 'minimize' || what === 'close')) radioWin.hide(); });
/* The page switched looks: remember it and open the radio again in the
   right window. */
ipcMain.on('radio-style', (e, style) => {
  if (!fromRadio(e) || (style !== 'classic' && style !== 'handheld')) return;
  /* The page says its look as it loads. If Settings changed the look since,
     the page catches up instead (once, so a page that can't save it doesn't loop). */
  const first = !radioStyleChecked;
  radioStyleChecked = true;
  if (style === settings.radioStyle) return;
  if (first && !radioStyleFixed && radioControlPage()) {
    radioStyleFixed = true;
    radioControlPage().executeJavaScript(radioSettings.script({style:settings.radioStyle})).then(()=>radioPage()?.reload()).catch(()=>{});
    return;
  }
  settings.radioStyle = style;
  save();
  const was = radioWin.isVisible();
  radioWin.destroy();
  radioWin = null;
  if (was) showRadio();
  sendState();
});

/* Whether a page of ours has a text field focused. Read-only; a page that
   doesn't answer quickly counts as not typing, so the radio key still works. */
const EDITING_JS = `(() => {
  let a = document.activeElement;
  try { while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
        while (a && a.contentDocument) a = a.contentDocument.activeElement; } catch (e) {}
  if (!a) return false;
  if (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
  return a.tagName === 'INPUT' && !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i.test(a.type);
})()`;
function editing(wc) {
  return Promise.race([
    wc.executeJavaScript(EDITING_JS).then(v => v === true, () => false),
    new Promise(r => setTimeout(() => r(false), 80)),
  ]);
}

/* ── The global hook: radio keys and clicks on the game's buttons ── */
function startHook() {
  let hook;
  try { hook = require('uiohook-napi'); } catch (e) { console.error('Global key hook unavailable:', e.message); return; }
  const { uIOhook, UiohookKey } = hook;

  /* The radio's talk keys and other radio hotkeys, heard anywhere (the same
     key mapping as tools/radio-desktop). Only the bound keys' press and
     release are passed on. */
  const saved = readJson('radio-keys.json') || {};
  let match = bindingsMatcher(saved.hotkeys || { ptt: { kind: 'key', code: 'Backquote' } }, UiohookKey);
  const held = new Set();
  const press = (actions, down) => {
    if (down && (keysPaused || !settings.radioEnabled || !settings.radioKeys)) return;
    const wc = radioPage();
    for (const action of actions) {
      if (down === held.has(action)) continue;   // key repeat, or a release never seen pressed
      if (down) held.add(action); else held.delete(action);
      if (!wc) continue;
      wc.send('hotkey', { action, down });
      if (action === 'ptt') wc.send('ptt', down);
    }
  };
  const releaseAll = () => { typed.clear(); press([...held], false); };
  releaseRadio = releaseAll;
  updateRadioBindings = map => { releaseAll(); match=bindingsMatcher(map,UiohookKey); };

  /* Typing in one of our own windows (a 911 chat, a tip, an MDT report)
     doesn't key up the radio. Only when one of ours has focus is the page
     asked; the game and other apps get the key at once, as before. */
  const typed = new Map();   // keycode → 'asking' | 'typing', kept until its release
  uIOhook.on('keydown', e => {
    const actions = match.key.get(e.keycode);
    if (!actions || typed.has(e.keycode)) return;
    const wc = webContents.getFocusedWebContents();
    if (!wc || wc === radioPage() || actions.every(a => held.has(a))) return press(actions, true);
    typed.set(e.keycode, 'asking');
    editing(wc).then(typing => {
      if (typed.get(e.keycode) !== 'asking') return;   // let go, or the keys changed, meanwhile
      if (typing) typed.set(e.keycode, 'typing');
      else { typed.delete(e.keycode); press(actions, true); }
    });
  });
  uIOhook.on('keyup', e => {
    if (typed.delete(e.keycode)) return;   // its press never went to the radio
    press(match.key.get(e.keycode) || [], false);
  });
  uIOhook.on('mousedown', e => {
    press(match.mouse.get(e.button) || [], true);
    if (e.button === 1) { try { onClick({ x: e.x, y: e.y }); } catch (x) { console.error('click:', x.message); } }
  });
  uIOhook.on('mousemove', e => {
    if (phoneDrag) movePhoneDrag(windows ? screen.screenToDipPoint({ x:e.x, y:e.y }) : { x:e.x, y:e.y });
  });
  uIOhook.on('mouseup', e => {
    press(match.mouse.get(e.button) || [], false);
    if (e.button === 1 && phoneDrag) finishPhoneDrag().catch(e => console.error('phone drag:', e.message));
  });

  /* On a Mac this needs the Accessibility permission (System Settings ›
     Privacy & Security); without it the radio's talk keys and following
     clicks don't work, and everything else does. */
  try { uIOhook.start(); } catch (e) { console.error('Global key hook could not start:', e.message); return; }
  hookRunning = true;
  stopHook = () => { releaseAll(); uIOhook.stop(); uIOhook.removeAllListeners(); hookRunning=false; };
}

/* ── Hotkeys ─────────────────────────────────────────────────── */
/* While following the game, the keys only belong to SCRP when Roblox (or
   SCRP itself) is in front. Otherwise a key like F8 goes to whatever else
   is running, such as another game's clip key. */
const robloxAway = () => windows && settings.follow && watchState === 'paused' && !BrowserWindow.getFocusedWindow();
for (const event of ['browser-window-focus', 'browser-window-blur']) {
  app.on(event, () => setImmediate(() => { if (!quitting && settings && windows && settings.follow && watchState === 'paused') registerHotkeys(); }));
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyFailures = [];
  if (keysPaused || robloxAway()) { buildTray(); return; }
  for (const name of config.PANELS) {
    const key = settings.hotkeys[name];
    if (!key) continue;
    let ok = false;
    try { ok = globalShortcut.register(key, () => toggle(name)); } catch (e) { /* bad accelerator */ }
    if (!ok) hotkeyFailures.push(name);   // taken by another app, or used twice here
  }
  buildTray();
}

/* ── Alerts over the game ────────────────────────────────────── */
function toast() {
  if (alive(toastWin)) return toastWin;
  toastWin = new BrowserWindow({
    ...layout.defaultBounds('toast', primary()), frame: false, show: false, transparent: true,
    resizable: false, focusable: false, skipTaskbar: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  onTop(toastWin);
  protect(toastWin);
  toastWin.loadFile(UI('toast.html'));
  return toastWin;
}

/** {cards} for ALPR hits, or {message} for the app's own notes. */
function showToast(payload, ms = 12000) {
  const t = toast();
  const send = () => { t.webContents.send('toast', payload); t.showInactive(); };
  if (t.webContents.isLoading()) t.webContents.once('did-finish-load', send); else send();
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { if (alive(t)) t.hide(); }, ms);
}

/* Asked from the department's MDT page itself, so it goes with the MDT
   sign-in. The reply's text; null when the MDT isn't on its own site yet
   (loading, or signing in elsewhere); false when the ask failed. */
async function mdtFetch(pathAndQuery, init = {}) {
  const dept = config.department(settings.department);
  const wc = device('mdt').view.webContents;
  let origin = '';
  try { origin = new URL(wc.getURL()).origin; } catch (e) { /* blank */ }
  if (wc.isLoading() || origin !== new URL(dept.mdt).origin) return null;
  try {
    const opts = { ...init, credentials: 'same-origin', cache: 'no-store' };
    return await wc.executeJavaScript(`fetch(${JSON.stringify(pathAndQuery)}, ${JSON.stringify(opts)}).then(r => r.text())`);
  } catch (e) { return false; }
}

/* The Lookup page's questions: who's near me, who has this plate or name
   in game, and the records search. All through the department MDT. */
const LOOKUP_PATHS = {
  nearby: () => '/MainPage/plate_watch_api.php?action=nearby',
  locate: q => '/MainPage/plate_watch_api.php?action=locate&q=' + encodeURIComponent(q),
  search: q => '/MainPage/suspect_lookup.php?q=' + encodeURIComponent(q),
};
ipcMain.handle('lookup', async (e, kind, q) => {
  if (!fromUi(e) || !devices.mdt || e.sender !== devices.mdt.win.webContents || !Object.hasOwn(LOOKUP_PATHS, kind)) return { error: 'bad' };
  q = String(q || '').trim().slice(0, 120);
  if (kind !== 'nearby' && q.length < 2) return { error: 'short' };
  const text = await mdtFetch(LOOKUP_PATHS[kind](q));
  if (text === null) return { signin: true };
  if (text === false) return { error: 'failed' };
  try { return { data: JSON.parse(text) }; } catch (x) { return { signin: true } ; }   // not JSON: the login page
});

/* The CAD tab: my status and the calls, through the department MDT, as the
   signed-in officer. Writes only ever act for that officer (cad_tab_api.php
   takes the name from the session, not from us). */
const CAD_API = '/MainPage/cad_tab_api.php';
const CAD_STATUSES = ['Available', 'Enroute', 'Arrived', 'Busy', 'Traffic Stop', 'Unavailable'];
ipcMain.handle('cad', async (e, kind, arg) => {
  if (!fromUi(e) || !devices.mdt || e.sender !== devices.mdt.win.webContents) return { error: 'bad' };
  let text;
  if (kind === 'state') text = await mdtFetch(CAD_API + '?action=state');
  else if (kind === 'call') text = await mdtFetch(CAD_API + '?action=call&id=' + (parseInt(arg, 10) || 0));
  else if (['status', 'attach', 'detach', 'draft'].includes(kind)) {
    const body = kind === 'status' ? { action: kind, status: CAD_STATUSES.includes(arg) ? arg : '' } : { action: kind, id: parseInt(arg, 10) || 0 };
    text = await mdtFetch(CAD_API, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CAD-Tab': '1' }, body: JSON.stringify(body) });
  } else return { error: 'bad' };
  if (text === null) return { signin: true };
  if (text === false) return { error: 'failed' };
  let data;
  try { data = JSON.parse(text); } catch (x) { return { signin: true }; }
  if (kind === 'attach' && data && data.ok) callWatch.attached(arg, Date.now());
  if (kind === 'state' || kind === 'status') {   // the tab shows the calls itself; the rail button shows the status
    const before = callWatch.status + '/' + callWatch.unseen;
    if (kind === 'state') callWatch.update(data, Date.now());
    else if (data && data.ok) callWatch.status = String(data.status || '');
    callWatch.looked();
    if (callWatch.status + '/' + callWatch.unseen !== before) updateTabs();
  }
  return { data };
});

/* Start the report: open the form in the MDT and fill in what the officer
   picked (logfill.js says what may go where). */
ipcMain.handle('cad-form', async (e, form, pick) => {
  if (!fromUi(e) || !devices.mdt || e.sender !== devices.mdt.win.webContents) return false;
  const p = logfill.plan(String(form), pick && typeof pick === 'object' ? pick : {});
  if (!p) return false;
  const dept = config.department(settings.department);
  const url = new URL('/MainPage/' + p.url, dept.mdt).href;
  const wc = device('mdt').view.webContents;
  showDevice('mdt', 'site');
  const filled = new Promise(resolve => {
    const stop = () => { wc.removeListener('did-finish-load', done); wc.removeListener('did-fail-load', failed); clearTimeout(timer); };
    const done = () => {
      stop();
      if (new URL(wc.getURL()).pathname !== new URL(url).pathname) return resolve(false);   // the sign-in page, say
      wc.executeJavaScript(logfill.script(p.steps)).then(n => resolve(n > 0), () => resolve(false));
    };
    const failed = (_e, code, _d, _u, mainFrame) => { if (mainFrame && code !== -3) { stop(); resolve(false); } };   // -3: replaced by another load
    const timer = setTimeout(() => { stop(); resolve(false); }, 30000);
    wc.on('did-finish-load', done);
    wc.on('did-fail-load', failed);
  });
  wc.loadURL(url).catch(() => {});
  return filled;
});

async function alprTick() {
  const dept = config.department(settings.department);
  if (!settings.alpr || !dept.alpr) { alprState = 'off'; return; }
  const d = device('mdt');
  if (d.win.isVisible() && d.mode === 'site') { alprState = 'mdt'; return; }   // the MDT shows its own alerts
  const text = await mdtFetch(alpr.PATH);
  if (text === null) { alprState = 'signin'; return; }
  if (text === false) { alprState = 'error'; return; }
  const r = alpr.parse(text);
  if (!r) { alprState = 'signin'; return; }
  alprState = !r.enabled ? 'disabled' : r.inGame === false ? 'idle' : 'scan';
  const fresh = alerter.fresh(r.hits, Date.now());
  if (fresh.length) showToast({ cards: fresh.map(alpr.card), lookup: hasLookup() });
}

/* Call alerts: put on a call by someone else, or a new P1, while the CAD
   tab isn't showing (it polls for itself then). Not over our own MDT. */
let callBusy = false;
async function callTick() {
  const d = devices.mdt;
  if (callBusy || !hasCad() || !d || !alive(d.win)) return;
  if (d.win.isVisible() && d.mode === 'cad') return;
  callBusy = true;
  try {
    const text = await mdtFetch(calls.PATH);
    if (typeof text !== 'string') return;
    let data;
    try { data = JSON.parse(text); } catch (e) { return; }   // the login page: signed out
    if (!alive(d.win)) return;   // quitting
    const before = callWatch.status + '/' + callWatch.unseen;
    const out = callWatch.update(data, Date.now());
    const watching = d.win.isVisible() && d.mode === 'site';   // looking at the MDT already
    if (out.length && settings.callAlerts && !watching) showToast({ calls: out.map(calls.card) }, 20000);
    else if (watching) callWatch.looked();
    if (callWatch.status + '/' + callWatch.unseen !== before) updateTabs();
  } finally { callBusy = false; }
}

/* ── Settings window and tray ────────────────────────────────── */
function state() {
  const open = {};
  for (const n of config.PANELS) open[n] = isOpen(n);
  return {
    settings: {
      ...settings,
      screens: Object.fromEntries(config.DEVICES.map(d => [d, !!settings.screens[d]])),
      learned: Object.fromEntries(Object.entries(settings.learned).map(([k, l]) => [k, { threshold: l.threshold }])),
    },
    radioBindings: radioSettings.bindings((readJson('radio-keys.json')||{}).hotkeys || {ptt:{kind:'key',code:'Backquote'}}),
    hotkeyLabels: Object.fromEntries(config.PANELS.map(p => [p, config.hotkeyLabel(settings.hotkeys[p])])),
    radioConnected: !!radioPage(), departments: config.DEPARTMENTS, hotkeyFailures, alprState, diff, open, lining, hookRunning, windows, autoWhite, watch: watchState, canFollow: CAN_FOLLOW,
    seen: Object.fromEntries(config.LANDMARK_NAMES.map(n => [n, latches[n].open])),
  };
}
function sendState() {
  if (alive(settingsWin) && settingsWin.isVisible()) settingsWin.webContents.send('state', state());
  if (alive(welcomeWin) && welcomeWin.isVisible()) welcomeWin.webContents.send('state', state());
}

function openSettings(page) {
  const target=typeof page==='string' ? page : null;
  if (alive(settingsWin)) { settingsWin.show(); settingsWin.focus(); if(target)settingsWin.webContents.send('settings-page',target); return; }
  settingsWin = new BrowserWindow({
    width: 860, height: 760, minWidth: 540, minHeight: 500, show: false, icon: ICON, title: 'SCRP Overlay settings',
    autoHideMenuBar: true, backgroundColor: '#0b1422',
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  onTop(settingsWin);
  settingsWin.webContents.once('did-finish-load',()=>{if(target)settingsWin.webContents.send('settings-page',target);});
  settingsWin.loadFile(UI('settings.html'));
  settingsWin.once('ready-to-show', () => settingsWin.show());
}

/* Our windows stay out of screenshots, recordings and streams unless
   Settings says to show them. The app's own capture never sees them. */
const protectedWindows = new Map();   // window → hidden from captures unless Settings shows them
function protect(win, hidden = true) {
  if (!protectedWindows.has(win)) win.once('closed', () => protectedWindows.delete(win));
  protectedWindows.set(win, hidden);
  win.setContentProtection(hidden && !settings.screenshots);
}
function reprotect() {
  for (const [win, hidden] of protectedWindows) if (alive(win)) win.setContentProtection(hidden && !settings.screenshots);
}

function apply(next) {
  const before = settings;
  settings = config.withDefaults({ ...settings, ...next, screens: settings.screens, bounds: settings.bounds, learned: settings.learned, hotbar: settings.hotbar, phoneGrid: settings.phoneGrid, departmentNames: settings.departmentNames });
  if (!CAN_FOLLOW) settings.follow = false;
  save();
  if (before.department !== settings.department) callWatch.reset();
  if (before.department !== settings.department && devices.mdt) devices.mdt.view.webContents.loadURL(config.department(settings.department).mdt);
  if (before.inputHook !== settings.inputHook) {
    if (settings.inputHook) startHook(); else stopHook();
  }
  if (!settings.radioKeys) releaseRadio();
  if (before.radioKeys!==settings.radioKeys || before.inputHook!==settings.inputHook) radioPage()?.send('radio-global-keys',settings.radioKeys && settings.inputHook);
  if (before.radioEnabled !== settings.radioEnabled && !settings.radioEnabled && alive(radioWin)) {
    releaseRadio(); radioWin.destroy(); radioWin=null;
  }
  if (before.radioMic !== settings.radioMic && radioPage()) { releaseRadio(); radioPage().reload(); }
  if (before.phoneMic !== settings.phoneMic && devices.phone) devices.phone.view.webContents.reload();
  if (before.radioStyle !== settings.radioStyle && alive(radioWin)) {
    const reopen = () => {
      if (!alive(radioWin)) return;
      const visible=radioWin.isVisible(); releaseRadio(); radioWin.destroy(); radioWin=null; if(visible)showRadio();
    };
    const page = radioControlPage();
    if (page) page.executeJavaScript(radioSettings.script({style:settings.radioStyle})).then(reopen, reopen);
    else reopen();
  }
  if (JSON.stringify(before.radioPreferences)!==JSON.stringify(settings.radioPreferences) && radioPage())
    syncRadio().catch(()=>{});
  if (before.radioSize !== settings.radioSize) resizeRadio();
  if (JSON.stringify(before.phoneAppearance) !== JSON.stringify(settings.phoneAppearance)) { wallpaperRevision++; if (isOpen('phone')) place('phone'); }
  if (before.screenshots !== settings.screenshots) reprotect();
  if (before.testUpdates !== settings.testUpdates) checkUpdate(false);
  if (before.phoneUrl !== settings.phoneUrl && devices.phone) { devices.phone.app = null; phoneApp(null); }
  if (before.radioUrl !== settings.radioUrl && alive(radioWin)) radioWin.loadURL(settings.radioUrl);
  if (before.autoPhoneHdr !== settings.autoPhoneHdr || before.hdrBoost !== settings.hdrBoost) { if (isOpen('phone')) place('phone'); updateTabs(); }
  if (before.mdtHdrBoost !== settings.mdtHdrBoost) {
    if (isOpen('mdt')) place('mdt');
    updateTabs();
  }
  if (before.follow !== settings.follow) {
    movedPhone = phoneDrag = null;
    configureWatcher();
    if (!settings.follow) {
      for (const name of config.LANDMARK_NAMES) delete diff[name];
      for (const name of config.DEVICES) if (isOpen(name) && devices[name].inGame) hideDevice(name);
    }
    for (const n of config.DEVICES) if (devices[n] && alive(devices[n].win)) protect(devices[n].win, settings.follow);
    if (alive(tabletWin)) protect(tabletWin, settings.follow);
    for (const n of config.LANDMARK_NAMES) latches[n] = newLatch(n);
    updateTabs();
  }
  updateTool();
  registerHotkeys();
}

function buildTray() {
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
    tray.setToolTip('SCRP Overlay');
    tray.on('click', openSettings);
  }
  const key = n => (settings.hotkeys[n] ? `  (${config.hotkeyLabel(settings.hotkeys[n])})` : '');
  tray.setContextMenu(Menu.buildFromTemplate([
    ...config.PANELS.map(n => ({ label: TITLES[n] + key(n), click: () => toggle(n) })),
    { type: 'separator' },
    { label: 'Settings', click: openSettings },
    { label: 'Setup guide', click: () => openWelcome('first') },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

/* ── What the app's own pages may ask ────────────────────────── */
ipcMain.handle('state', e => (fromUi(e) ? state() : null));
/* civ.scrpmdt.com sends visitors without this cookie to the public
   civilian portal. Everyone with the app gets it, so the phone, CivOps
   and updates work without a link. It is a curtain, not a lock: the
   site checks the account on every action. */
function letThrough() {
  return session.defaultSession.cookies.set({
    url: 'https://civ.scrpmdt.com/', name: 'civops_tester', value: 'yes',
    secure: true, httpOnly: true, sameSite: 'lax', expirationDate: Date.now() / 1000 + 90 * 86400,
  }).catch(() => {});
}
let wallpaperRevision = 0;
const wallpaperCache = {};
function phoneAppearance() {
  const out = { ...settings.phoneAppearance };
  for (const target of ['home','lock']) {
    if (!out[target+'Image']) continue;
    if (wallpaperCache[target] === undefined) {
      try { const image = nativeImage.createFromPath(file('wallpaper-'+target+'.png')); wallpaperCache[target] = image.isEmpty() ? '' : image.toDataURL(); }
      catch { wallpaperCache[target] = ''; }
    }
    out[target+'Source'] = wallpaperCache[target];
  }
  return out;
}
ipcMain.handle('wallpaper', async (e, action, target) => {
  if (!alive(settingsWin) || e.sender !== settingsWin.webContents || !fromUi(e)) return { success:false };
  if (action === 'preview') return { success:true, appearance:phoneAppearance() };
  if (!['home','lock'].includes(target) || !['pick','remove'].includes(action)) return { success:false };
  try {
    if (action === 'pick') {
      const picked = await dialog.showOpenDialog(settingsWin, { title:'Choose '+target+' wallpaper', properties:['openFile'], filters:[{name:'Images',extensions:['png','jpg','jpeg','webp']}] });
      if (picked.canceled || !picked.filePaths[0]) return { success:true, appearance:phoneAppearance() };
      const source = picked.filePaths[0];
      if (fs.statSync(source).size > 12*1024*1024) return { success:false, error:'Choose an image smaller than 12 MB.' };
      let image = nativeImage.createFromPath(source);
      if (image.isEmpty()) return { success:false,error:'That image could not be opened.' };
      const size = image.getSize(), scale = Math.min(1,2048/Math.max(size.width,size.height));
      if (scale < 1) image = image.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale))});
      // Re-encode pixels only. Original path, filename and EXIF are not retained.
      fs.writeFileSync(file('wallpaper-'+target+'.png'), image.toPNG());
      settings.phoneAppearance[target+'Image'] = true;
    } else { fs.rmSync(file('wallpaper-'+target+'.png'),{force:true}); settings.phoneAppearance[target+'Image'] = false; }
    settings.phoneAppearance.customized = true;
    delete wallpaperCache[target]; wallpaperRevision++; save();
    if (isOpen('phone')) place('phone');
    return { success:true, appearance:phoneAppearance() };
  } catch { return {success:false,error:'Could not save that wallpaper. Try a different image.'}; }
});
ipcMain.handle('save', (e, next) => { if (fromUi(e) && next && typeof next === 'object') apply(next); return state(); });
ipcMain.handle('line-up', (e, name) => { if (fromUi(e) && config.DEVICES.includes(name)) lineUp(name); return state(); });
ipcMain.handle('forget', (e, name) => {
  if (fromUi(e) && config.DEVICES.includes(name)) {
    if (name === 'phone') movedPhone = phoneDrag = null;
    delete settings.screens[name];
    delete settings.looks[name];
    for (const lm of LANDMARKS_OF[name]) { delete settings.learned[lm]; delete diff[lm]; latches[lm] = newLatch(); }
    if (name === 'phone') { settings.hotbar = null; settings.phoneGrid = null; savePhoneStatus(null); delete settings.learned.hotbar; delete diff.hotbar; latches.hotbar = newLatch('hotbar'); }
    save();
    configureWatcher();
    updateTabs();
  }
  return state();
});
ipcMain.handle('threshold', (e, name, value) => {
  const l = settings.learned[name], v = Number(value);
  if (fromUi(e) && config.LANDMARK_NAMES.includes(name) && l && Number.isInteger(v) && v > 0 && v < 128) {
    l.threshold = v;
    if (movedPhone?.[name]) movedPhone[name].threshold = v;
    save();
  }
  return state();
});
ipcMain.on('frame', (e, what, a, b, c) => {
  if (!fromUi(e)) return;
  if (what === 'start') frameStart = alive(frameWin) ? frameWin.getBounds() : null;
  else if (what === 'drag') frameMove(a, Number(b) || 0, Number(c) || 0);
  else if (what === 'nudge') { frameStart = null; frameMove(a, Number(b) || 0, Number(c) || 0); }
  else if (what === 'done') finishLineUp(!!a);
  else if (what === 'find') findAgain();
});
ipcMain.on('mdt', (e, action) => {
  if (!fromUi(e) || !devices.mdt) return;
  const wc = devices.mdt.view.webContents;
  if (action === 'close') hideDevice('mdt');
  else if (action === 'back') { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); else hideDevice('mdt'); }
  else if (action === 'reload') wc.reload();
  else if (action === 'department') {
    // The same as picking it in Settings, from the MDT itself: the new department's MDT opens in its place.
    Menu.buildFromTemplate(config.DEPARTMENTS.map(d => ({
      label: d.name, type: 'radio', checked: d.key === settings.department,
      click: () => {
        if (d.key === settings.department) return;
        apply({ department: d.key });
        if (isOpen('mdt')) showDevice('mdt');
      },
    }))).popup({
      window: devices.mdt.win,
      // A Mac draws menus below the MDT's always-on-top level: lower it while the menu is open.
      callback: () => { if (process.platform === 'darwin' && alive(devices.mdt?.win)) onTop(devices.mdt.win); },
    });
    if (process.platform === 'darwin') devices.mdt.win.setAlwaysOnTop(true, 'floating');
  }
});
ipcMain.on('phone', (e, action, id) => {
  if (!fromUi(e) || !devices.phone) return;
  const wc = devices.phone.view.webContents;
  if (e.sender !== devices.phone.win.webContents) return;
  if (action === 'shade') {
    if (devices.phone.app && !nativeApp(devices.phone.app)) {
      devices.phone.view.setVisible(!id);
      if (id) devices.phone.win.webContents.focus();
      else devices.phone.view.webContents.focus();
    }
  } else if (action === 'close') hideDevice('phone');
  else if (action === 'app') phoneApp(String(id));
  else if (action === 'home') phoneApp(null);
  else if (action === 'back') { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); else phoneApp(null); }
  else if (action === 'reload') wc.reload();
});
/* ── civ.scrpmdt.com for the phone's own screens ── */
let civ = null;
function civClient() {
  const base = (TEST_CIV || settings.phoneUrl).replace(/\/+$/, '');
  if (!civ || civ.base !== base) {
    civ = createCiv({ base, fetch: (url, opts) => session.defaultSession.fetch(url, opts) });
    // Access comes from the user's authenticated session.
  }
  return civ;
}

/* What the phone page may ask civ.scrpmdt.com, and nothing else. */
const CIV_READS = ['bootstrap', 'menu_get', 'my_orders', 'orders_queue', 'service_state',
  // Chats: your teams' channels and your group chats; the server checks you're in each one
  'chat_teams', 'chat_messages', 'people_search'];
const CIV_WRITES = ['order_place', 'order_cancel', 'order_stop_repeat',
  'chat_send', 'chat_group_create', 'chat_group_add', 'chat_group_leave', 'chat_group_delete', 'chat_group_dm',
  // the tablet, for staff: the server checks their role at that business
  'order_update', 'order_claim', 'order_leave', 'duty_set', 'sale_create', 'inventory_save'];
// The CAD's civilian side, as civ.scrpmdt.com uses it: endpoint → reads and writes.
const CIV_CIVILIAN = {
  'civilian.php': { get: ['vehicles', 'citations', 'profile', 'personas', 'vehicle_autofill'],
    post: ['update', 'profile_ai_fill', 'vehicle_save', 'vehicle_status', 'vehicle_link_crime', 'vehicle_unlink_crime', 'vehicle_delete', 'citation_status', 'citation_rp', 'trespass_rp',
      'persona_create', 'persona_activate', 'persona_delete'] },
  'dispatcher_ping.php': { get: [''], post: [] },
  'calls911.php': { get: [], post: ['my_location', 'submit', 'poll', 'ai_tick', 'send_message', 'close'] },
  // 911 by voice: the AI dispatcher's call, and a token for a human dispatcher's
  'calls911_voice.php': { get: [], post: ['ready', 'start', 'stop', 'relay_start'] },
  'agora_rtc_token.php': { get: [''], post: [] },
  'tips.php': { get: ['categories', 'my'], post: ['submit', 'reply'] },
  'civ_warrant.php': { get: ['my', 'subjects'], post: ['request', 'cancel'] },
  'firearms.php': { get: ['catalog', 'mine', 'arrests'], post: ['checkout', 'update', 'link_crime', 'unlink_crime', 'delete'] },
};
async function civCall(req) {
  const c = civClient(), r = req && typeof req === 'object' ? req : {};
  const params = r.params && typeof r.params === 'object' ? r.params : {};
  if (r.kind === 'session') return c.session();
  if (r.kind === 'record') return c.civSession();
  if (r.kind === 'civilian') {
    const ep = CIV_CIVILIAN[r.endpoint], action = String(r.action || '');
    if (ep && ep[r.post ? 'post' : 'get'].includes(action)) return c.civilian(r.endpoint, action, params, !!r.post);
  }
  if (r.kind === 'case' && typeof params.ref === 'string' && params.ref.length <= 100) return c.caseStatus(params.ref);
  if (r.kind === 'api' && CIV_WRITES.includes(r.action)) return c.api(r.action, params, true);
  if (r.kind === 'api' && CIV_READS.includes(r.action)) {
    const d = await c.api(r.action, params);
    // The directory is big; the phone needs who takes orders.
    if (r.action === 'bootstrap' && d && Array.isArray(d.businesses)) {
      return { success: true, businesses: d.businesses.filter(b => b.ordering && b.ordering.enabled)
        .map(b => ({ id: b.id, slug: b.slug, name: b.name, category: b.category || '', tagline: b.tagline || '', accent: b.accent || b.accentColor || '', open: !!(b.open ?? b.isOpen) })) };
    }
    return d;
  }
  return { success: false, error: 'not_allowed' };
}
ipcMain.handle('civ', async (e, req) => {
  if (!fromUi(e)) return { success: false, error: 'not_allowed' };
  const d = await civCall(req);
  const app = noticeAppOf(req);
  if (app) noticeRead(app, d);   // the phone's own reads count too
  if (req && req.kind === 'api' && req.action === 'orders_queue' && req.params) staffRead(String(req.params.business_id || ''), d);
  if (req && req.kind === 'api' && req.action === 'chat_teams') chatsRead(d, true);
  if (req && req.kind === 'api' && ['order_update', 'duty_set'].includes(req.action)) updateTool();
  // A new order: watch it closely from now, not at the next slow look.
  if (req && req.kind === 'api' && req.action === 'order_place' && good(d) && noticeOn) { ordersBusy = true; clearTimeout(noticeTimer); noticeTimer = setTimeout(pollNotices, NOTICE_FAST_MS); }
  return d;
});

/* ── Notifications: orders, tip replies, warrant requests, citations, and
   the CivOps inbox. A card in the corner of the screen when something
   changes, and a red dot on the app until it's opened. ── */
const NOTICE_APPS = {
  orders: { name: 'My orders', read: c => c.api('my_orders') },
  tips: { name: 'Tips', read: c => c.civilian('tips.php', 'my', {}, false) },
  warrants: { name: 'Warrants', read: c => c.civilian('civ_warrant.php', 'my', {}, false) },
  citations: { name: 'Citations', read: c => c.civilian('civilian.php', 'citations', {}, false) },
};
const NOTICE_FAST_MS = 20000, NOTICE_MS = 60000, NOTICE_SLOW_MS = 120000;
const noticeAppOf = r => {
  if (!r || typeof r !== 'object') return null;
  if (r.kind === 'api' && r.action === 'my_orders') return 'orders';
  if (r.kind !== 'civilian' || r.post) return null;
  return { 'tips.php:my': 'tips', 'civ_warrant.php:my': 'warrants', 'civilian.php:citations': 'citations' }[r.endpoint + ':' + r.action] || null;
};
let noticeState = null, noticeTimer = null, noticeOn = false, ordersBusy = false;
const readAt = {};
let inboxUnread = 0;
const noticeData = () => {
  if (!noticeState) { noticeState = readJson('notices.json') || {}; noticeState.seen = noticeState.seen || {}; noticeState.known = noticeState.known || {}; }
  return noticeState;
};
const good = d => !!d && d.success !== false && !d.offline && !d.error;

function dotCounts() {
  const s = noticeData(), out = { civops: inboxUnread, chats: chatsUnread };
  for (const app of Object.keys(NOTICE_APPS)) out[app] = notices.unseen(s.seen[app], s.known[app]);
  return out;
}
function sendDots() {
  const d = dotCounts(), total = Object.values(d).reduce((a, b) => a + b, 0);
  if (devices.phone && alive(devices.phone.win)) devices.phone.win.webContents.send('dots', d);
  if (alive(tabs.phone)) tabs.phone.webContents.send('dots', total);
}

/* A fresh list: notify what changed, and count what's new since last opened. */
function noticeRead(app, d) {
  if (!NOTICE_APPS[app] || !good(d)) return;
  const snap = notices.snapshot(app, d);
  if (!snap) return;
  const s = noticeData(), before = s.known[app];
  readAt[app] = Date.now();
  s.known[app] = snap;
  const news = notices.changes(app, before, snap, d);
  s.seen[app] = notices.settle(s.seen[app], before, snap, news);
  // Looking at it on the phone right now: it's seen, and no card is needed.
  if (isOpen('phone') && devices.phone.app === app) s.seen[app] = snap;
  else for (const n of news) notify({ ...n, appName: NOTICE_APPS[app].name });
  if (app === 'orders') ordersBusy = notices.ordersOpen(d);
  writeJson('notices.json', s);
  sendDots();
  if (!noticeOn) startNotices(true);   // the phone signed in: keep watching from here
}
/* Opening an app on the phone clears its dot. */
function noticeSeen(app) {
  const s = noticeData();
  if (!NOTICE_APPS[app] || !s.known[app]) return;
  s.seen[app] = s.known[app];
  writeJson('notices.json', s);
  sendDots();
}

/* Chats: a dot for every chat with something unread (a group chat, or a
   team channel that pinged you), and a card when a group chat has a new
   message while you aren't looking at Chats. Mentions already come as
   inbox cards, so channels don't get a second one. */
let chatsUnread = 0;
function chatsRead(d, fromPhone) {
  if (!good(d)) return;
  const groups = Array.isArray(d.groups) ? d.groups : [], teams = Array.isArray(d.teams) ? d.teams : [];
  chatsUnread = groups.filter(g => g.unread > 0).length
    + teams.reduce((n, t) => n + (t.chats || []).filter(c => c.mentions > 0).length, 0);
  const s = noticeData(), seen = s.chatLast || {}, first = !s.chatLast;
  const looking = isOpen('phone') && devices.phone.app === 'chats';
  for (const g of groups) {
    const key = g.last ? String(g.last.at) + '|' + String(g.last.text) : '';
    if (!first && key && seen[g.id] !== key && g.unread > 0 && !g.last.mine && !looking && !fromPhone) {
      notify({ app: 'chats', appName: 'Chats', key: 'chat-' + g.id, title: String(g.name || 'Group chat'),
               body: (g.last.who ? String(g.last.who).split(' ')[0] + ': ' : '') + String(g.last.text || '') });
    }
    seen[g.id] = key;
  }
  s.chatLast = seen;
  writeJson('notices.json', s);
  sendDots();
}

/* The CivOps inbox (chat mentions, events, applications, new orders for a
   business you work at): its unread count, and a card for each new one.
   Order updates are left to My orders above, so they don't come twice. */
async function readInbox() {
  const d = await civClient().api('notify_list');
  if (!good(d) || !Array.isArray(d.items)) return;
  const s = noticeData(), top = Math.max(0, ...d.items.map(i => Number(i.id) || 0));
  if (s.inboxTop != null) {
    for (const i of d.items.slice().reverse()) {
      // Order news comes from My orders and the staff alerts below, so not twice.
      if (Number(i.id) > s.inboxTop && !i.read && i.kind !== 'order_update' && !(i.kind === 'order_new' && settings.staffAlerts)) {
        notify({ app: 'civops', appName: 'CivOps', key: 'inbox-' + i.id, inboxId: Number(i.id), link: String(i.link || ''), title: String(i.title || ''), body: String(i.body || '') });
      }
    }
  }
  s.inboxTop = Math.max(s.inboxTop || 0, top);
  inboxUnread = Math.max(0, Number(d.unread) || 0);
  writeJson('notices.json', s);
  sendDots();
}

/* The businesses you work at, from the CivOps sign-in, with what your
   role may do there that the tablet covers. Looked up every ten minutes. */
const WORK_CAPS = ['orders', 'pos', 'inventory'];
let teams = [], teamsAt = 0, myId = '';
async function readTeams(force) {
  if (!force && Date.now() - teamsAt < 600000) return teams;
  const who = await civClient().session();
  if (!who || !who.signedIn || !who.user) return teams;
  myId = String(who.user.id || '');
  teams = (who.user.teams || []).filter(t => t && !t.locked && !t.archived).map(t => ({
    id: String(t.id), name: String(t.name || ''), accent: String(t.accentColor || ''), mark: String(t.logoMark || ''),
    caps: who.user.isAdmin ? WORK_CAPS.slice() : (t.capabilities || []).filter(c => WORK_CAPS.includes(c)),
  })).filter(t => t.caps.length);
  teamsAt = Date.now();
  updateTool();
  return teams;
}
ipcMain.handle('teams', async e => (fromUi(e) ? readTeams(true) : []));

/* New customer orders at those businesses: a card for each, and the count
   waiting to be accepted on the tablet's button. */
const waitingBy = {}, dutyBy = {};
const staffWaiting = () => Object.values(waitingBy).reduce((a, b) => a + b, 0);
function staffRead(bizId, d) {
  const t = teams.find(x => x.id === bizId);
  if (!t || !good(d) || !Array.isArray(d.orders)) return;
  const s = noticeData();
  s.staff = s.staff || {};
  const before = s.staff[bizId];
  const looking = alive(tabletWin) && tabletWin.isVisible();   // it's already in front of them
  for (const o of d.orders) {
    if (!before || o.status !== 'new' || before.includes(String(o.id)) || String(o.customerId) === myId || !settings.staffAlerts) continue;
    const n = (o.items || []).reduce((a, l) => a + (Number(l.qty) || 0), 0);
    notify({ app: 'work', appName: t.name, biz: bizId, orderId: String(o.id), actions: [['accept', 'Accept']], key: 'staff-' + o.id, title: `New order #${o.number}`,
      body: [o.customerName, `${n} item${n === 1 ? '' : 's'}`, '$' + Number(o.total || 0).toFixed(2), o.fulfilment === 'delivery' ? 'Delivery' : o.fulfilment === 'pickup' ? 'Pickup' : ''].filter(Boolean).join(' · ') }, looking);
  }
  s.staff[bizId] = d.orders.map(o => String(o.id));
  waitingBy[bizId] = d.orders.filter(o => o.status === 'new').length;
  dutyBy[bizId] = !!d.meOnDuty;
  writeJson('notices.json', s);
  updateTool();
}
async function readStaff() {
  await readTeams(false);
  for (const t of teams.filter(x => x.caps.includes('orders'))) staffRead(t.id, await civClient().api('orders_queue', { business_id: t.id }));
  if (Date.now() - stockAt >= STOCK_MS) { stockAt = Date.now(); await readStock(); }
}
/* Stock running low, for whoever looks after it: a card the first time an
   item drops to its restock level, not again until it's been restocked. */
const STOCK_MS = Number(testEnv('SCRP_OVERLAY_STOCK_MS')) || 5 * 60000;   // the env is for tests
let stockAt = 0;
async function readStock() {
  const s = noticeData();
  s.low = s.low || {};
  for (const t of teams.filter(x => x.caps.includes('inventory'))) {
    const d = await civClient().api('service_state', { business_id: t.id });
    if (!good(d) || !Array.isArray(d.inventory)) continue;
    const low = d.inventory.filter(i => Number(i.min_stock) > 0 && Number(i.stock) <= Number(i.min_stock));
    const before = s.low[t.id];
    if (before && settings.staffAlerts) {
      for (const i of low) if (!before.includes(String(i.id))) {
        notify({ app: 'work', appName: t.name, biz: t.id, section: 'stock', key: 'low-' + i.id, title: `Low stock: ${i.name}`, body: `${Number(i.stock)} left · restock at ${Number(i.min_stock)}` });
      }
    }
    s.low[t.id] = low.map(i => String(i.id));
  }
  writeJson('notices.json', s);
}

/* Watching starts once signed in, and stops if the sign-in goes. Orders on
   their way are looked at every 20 seconds; the rest every minute or two. */
async function startNotices(signedIn) {
  if (noticeOn) return;
  if (!signedIn) {
    const c = civClient();

    const who = await c.session();
    if (!who || !who.signedIn) return;
  }
  noticeOn = true;
  pollNotices();
}
let slowAt = 0;
async function pollNotices() {
  clearTimeout(noticeTimer);
  const c = civClient(), now = Date.now();
  const due = ['orders'];
  if (now - slowAt >= NOTICE_SLOW_MS) { slowAt = now; due.push('tips', 'warrants', 'citations', 'inbox'); }
  due.push('staff', 'chats');
  for (const app of due) {
    if (app !== 'inbox' && now - (readAt[app] || 0) < 10000) continue;   // the phone just read it
    try {
      if (app === 'inbox') { await readInbox(); continue; }
      if (app === 'staff') { await readStaff(); continue; }
      if (app === 'chats') { chatsRead(await c.api('chat_teams'), false); continue; }
      const d = await NOTICE_APPS[app].read(c);
      if (d && d.error === 'not_signed_in') { noticeOn = false; return; }
      noticeRead(app, d);
    } catch (e) { console.error('notices:', e.message); }
  }
  // Quicker while an order of yours is on its way, or you're on duty somewhere.
  noticeTimer = setTimeout(pollNotices, ordersBusy || Object.values(dutyBy).some(Boolean) ? NOTICE_FAST_MS : NOTICE_MS);
}

/* The corner card: bottom right of the game's screen, clear of its hotbar. */
let noticeWin = null;
const NOTICE_W = 300;
function noticeWindow() {
  if (alive(noticeWin)) return noticeWin;
  noticeWin = new BrowserWindow({
    width: NOTICE_W, height: 10, frame: false, show: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true,
    thickFrame: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  onTop(noticeWin);
  protect(noticeWin);
  noticeWin.loadFile(UI('notice.html'));
  return noticeWin;
}
/* Every notification goes on the phone's lock screen; a card shows too
   unless they're switched off in Settings. */
const HISTORY_MAX = 40;
const mdtUp = () => isOpen('mdt') || latches.mdtOpen.open;
function notify(n, quiet = false) {
  const s = noticeData();
  s.history = [{ ...n, at: Date.now() }, ...(s.history || []).filter(h => h.key !== n.key)].slice(0, HISTORY_MAX);
  writeJson('notices.json', s);
  sendHistory();
  if (!settings.notify || quiet || (settings.quietMdt && mdtUp())) return;
  showCard(n);
}
function sendHistory() {
  for (const win of [devices.phone?.win, tabletWin]) {
    if (alive(win)) win.webContents.send('history', noticeData().history || []);
  }
}
function showCard(n) {
  const w = noticeWindow();
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', () => w.webContents.send('notice', n));
  else w.webContents.send('notice', n);
}
ipcMain.handle('notice-history', e => (fromUi(e) ? noticeData().history || [] : []));
ipcMain.on('notice-clear', e => { if (fromUi(e)) { noticeData().history = []; writeJson('notices.json', noticeData()); sendHistory(); } });
ipcMain.on('notice-dismiss', (e, key) => {
  if (!fromUi(e) || typeof key !== 'string') return;
  const s = noticeData();
  s.history = (s.history || []).filter(h => h.key !== key);
  writeJson('notices.json', s);
  sendHistory();
});
// From Settings: what a card looks like and where it shows. Not kept.
ipcMain.on('notice-test', e => {
  if (!fromUi(e)) return;
  showCard({ app: 'profile', appName: 'Settings', key: 'test', title: 'This is a notification', body: 'Click to dismiss. Pull down on the SCRP phone to see recent alerts.' });
});
/* A button on a card: Accept on a staff card, Update now on the update card. */
ipcMain.handle('notice-action', async (e, n, action) => {
  if (fromUi(e) && n && typeof n === 'object' && n.app === 'update' && action === 'update') {
    installUpdate();
    return { success: true, label: 'Updating. The app will open again in a minute.' };
  }
  if (!fromUi(e) || !n || typeof n !== 'object' || n.app !== 'work' || action !== 'accept') return { success: false, error: 'not_allowed' };
  const t = teams.find(x => x.id === n.biz && x.caps.includes('orders'));
  if (!t || typeof n.orderId !== 'string' || !n.orderId || n.orderId.length > 64) return { success: false, error: 'not_allowed' };
  const d = await civClient().api('order_update', { businessId: t.id, id: n.orderId, status: 'accepted' }, true);
  readStaff().catch(() => {});
  return d;
});
ipcMain.on('notice-height', (e, h) => {
  if (!fromUi(e) || !alive(noticeWin)) return;
  const height = Math.min(420, Math.round(Number(h) || 0));
  if (!height) { noticeWin.hide(); return; }
  const wa = screen.getDisplayMatching(screenOf('phone')).workArea;
  noticeWin.setBounds({ x: wa.x + wa.width - NOTICE_W - 8, y: wa.y + wa.height - height - 8, width: NOTICE_W, height });
  if (!noticeWin.isVisible()) noticeWin.showInactive();
});
/* A notification was clicked (a card, or one on the lock screen): open
   what it's about. An inbox one is marked read on CivOps, and opens there. */
let openingNoticePhone = false;
ipcMain.on('notice-open', async (e, n) => {
  if (!fromUi(e) || !n || typeof n !== 'object') return;
  const app = String(n.app || '');
  if (app === 'update') { openSettings(); return; }
  if (app === 'work') { showTablet(typeof n.biz === 'string' ? n.biz : null, n.section === 'stock' ? 'stock' : 'orders'); return; }
  const fromCard = alive(noticeWin) && e.sender === noticeWin.webContents;
  const fromPhone = alive(devices.phone?.win) && e.sender === devices.phone.win.webContents;
  if ((!fromCard && !fromPhone) || !config.PHONE_APPS.some(a => a.id === app)) return;
  if (fromCard && !isOpen('phone')) {
    if (!windows || !settings.follow || !settings.inputHook || openingNoticePhone) return;
    if (!/^[0-9]$/.test(settings.phoneToolKey)) { showToast({message:'Set your Roblox phone number key in Settings, Game & alignment.'},5000); return; }
    openingNoticePhone = true;
    try {
      if (!latches.phoneOpen.open) {
        const sent = await gameClient().toolKey(settings.phoneToolKey);
        if (!sent || sent[0] !== 1) return;
      }
      const until = Date.now() + 3000;
      while (settings.follow && !latches.phoneOpen.open && Date.now() < until) await new Promise(r => setTimeout(r,60));
      if (!settings.follow || !latches.phoneOpen.open) { showToast({message:'Phone not detected. Check its assigned number key and alignment in Settings.'},5000); return; }
      showDevice('phone');
    } catch { return; } finally { openingNoticePhone = false; }
  }
  if (!isOpen('phone')) return;
  const c = civClient();
  if (app === 'civops' && Number.isInteger(n.inboxId) && n.inboxId > 0) {
    c.api('notify_read', { id: n.inboxId }, true).then(() => readInbox()).catch(() => {});
  }
  const d = device('phone');
  const go = () => {
    if (!isOpen('phone')) return;
    // The page it links to on CivOps (its own paths only), loaded first so
    // opening the app keeps it.
    const link = typeof n.link === 'string' ? n.link : '';
    if (app === 'civops' && /^\/[^/\\]/.test(link) && link.length < 300) { d.app = 'civops'; d.view.webContents.loadURL(c.base + link); }
    d.win.webContents.send('open-app', app);
  };
  if (d.win.webContents.isLoading()) d.win.webContents.once('did-finish-load', go); else go();
});

/* One Discord sign-in, in a window of its own; the phone's screens and the
   civ.scrpmdt.com pages then share it. Resolves with "who am I". */
let signInWin = null;
function signIn() {
  const c = civClient();
  if (alive(signInWin)) { signInWin.show(); signInWin.focus(); return new Promise(r => signInWin.once('closed', () => r(c.session()))); }
  signInWin = new BrowserWindow({
    width: 480, height: 720, show: false, icon: ICON, title: 'Sign in to SCRP', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  onTop(signInWin);
  guard(signInWin.webContents);
  const win = signInWin;
  return new Promise(resolve => {
    let done = false;
    const finish = async () => { if (done) return; const who = await c.session(); if (who && who.signedIn) { done = true; resolve(who); startNotices(true); if (alive(win)) win.close(); } };
    // Back on civ.scrpmdt.com after Discord: signed in?
    win.webContents.on('did-navigate', (e, url) => { if (url.startsWith(c.base) && !/\/oauth\.php/.test(url)) finish(); });
    win.on('closed', async () => { signInWin = null; if (!done) { done = true; resolve(await c.session()); } });
    win.once('ready-to-show', () => win.show());
    win.loadURL(TEST_SIGN_IN || c.signInUrl);
  });
}
ipcMain.handle('sign-in', async e => (fromUi(e) ? signIn() : null));
ipcMain.handle('open-web', (e, where) => {
  // A business's full page, for what the phone can't do itself (map pins).
  // Or one of the civilian pages ("#citations"), to pay, edit and the rest.
  if (!fromUi(e) || typeof where !== 'string') return;
  const voice = where === '#call-voice';
  if (voice) where = '#call';
  const pane = /^#(call|tips|warrants|cases|firearms|citations|vehicles|profile)$/.test(where);
  if (!pane && !/^[a-z0-9-]{1,80}$/.test(where)) return;
  const d = device('phone'), wc = d.view.webContents;
  const url = civClient().base + (pane ? '/' + where : '/b/' + where);
  d.app = 'web:' + where;
  // Voice: the call page with voice picked. The page sets Text as its
  // civilian view starts, after load, then shows the pane: wait for that.
  // Back on a call page that is still open, it is shown as it is: loading
  // it again would hang up a call going there.
  const pickVoice = "(() => { let n = 0; const t = setInterval(() => { const p = document.getElementById('pane-call');"
    + " if (p && p.classList.contains('active') && typeof setCallType === 'function') { clearInterval(t); try { setCallType('voice'); } catch (e) {} }"
    + " else if (++n > 100) clearInterval(t); }, 100); })()";
  if (!(where === '#call' && wc.getURL() === url && !wc.isLoading() && !wc.isCrashed())) {
    wc.loadURL(url);
    if (voice) wc.once('did-finish-load', () => { if (!wc.isDestroyed() && wc.getURL() === url) wc.executeJavaScript(pickVoice).catch(() => {}); });
  }
  d.view.setVisible(true);
  wc.focus();
});

/* ── The worker tablet ──────────────────────────────────────── */
/* For people who work at a business: its orders, the service desk (the
   till) and its stock, drawn like an iPad over the game. Opened from its
   own button beside the game's tools, its hotkey, or a new-order card. */
let tabletWin = null, tabletView = null, toolWin = null;
function tabletBounds() {
  const saved = settings.bounds.tablet;
  if (saved && screen.getAllDisplays().some(d => { const a=d.workArea; return saved.x < a.x+a.width-40 && saved.x+saved.width > a.x+40 && saved.y >= a.y && saved.y < a.y+a.height-40; })) return saved;
  const wa = screen.getDisplayMatching(settings.screens.phone || screenOf('phone')).workArea;
  // Above the game's tool bar when it's known, so its button stays in reach.
  const hb = settings.hotbar;
  const bottom = hb && hb.y > wa.y + wa.height / 2 ? Math.min(wa.y + wa.height, hb.y - hb.d / 2 - 14) : wa.y + wa.height;
  const top = wa.y + wa.height * 0.04;
  const height = Math.round(Math.min(wa.height * 0.82, bottom - top, (wa.width * 0.86) / 1.38));
  const width = Math.round(height * 1.38);
  return { x: Math.round(wa.x + (wa.width - width) / 2), y: Math.round(top + (bottom - top - height) / 2), width, height };
}
function makeTablet() {
  tabletWin = new BrowserWindow({
    ...tabletBounds(), frame: false, show: false, transparent: true, resizable: false, skipTaskbar: true, icon: ICON, title: 'SCRP Tablet',
    thickFrame: false, hasShadow: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  onTop(tabletWin);
  protect(tabletWin, settings.follow);
  tabletWin.loadFile(UI('tablet.html'));
  // CivOps's own pages, for what the tablet doesn't draw itself.
  tabletView = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true } });
  tabletWin.contentView.addChildView(tabletView);
  tabletView.setVisible(false);
  guard(tabletView.webContents);
  tabletWin.on('close', e => { if (!quitting) { e.preventDefault(); hideTablet(); } });
  tabletWin.on('moved', () => { settings.bounds.tablet = tabletWin.getBounds(); save(); });
  tabletWin.on('show', updateTool);
  tabletWin.on('hide', updateTool);
}
function showTablet(biz, section) {
  if (!alive(tabletWin)) makeTablet();
  tabletWin.setBounds(tabletBounds());
  const open = () => { tabletWin.webContents.send('tablet-open', { biz, section: section || null }); tabletWin.show(); tabletWin.focus(); };
  if (tabletWin.webContents.isLoading()) tabletWin.webContents.once('did-finish-load', open); else open();
}
function hideTablet() {
  if (alive(tabletWin)) tabletWin.hide();
}
ipcMain.on('tablet', (e, action, data) => {
  if (!fromUi(e) || !alive(tabletWin) || e.sender !== tabletWin.webContents) return;
  if (action === 'close') hideTablet();
  else if (action === 'web') {
    // A CivOps page in the tablet's screen, below its own bar.
    const r = data && data.rect, page = String((data && data.page) || '');
    if (!r || !/^[a-z-]{1,30}$/.test(page)) return;
    const b = ['x', 'y', 'width', 'height'].map(k => Math.max(0, Math.round(Number(r[k]) || 0)));
    tabletView.setBounds({ x: b[0], y: b[1], width: b[2], height: b[3] });
    tabletView.webContents.loadURL(civClient().base + '/#' + page);
    tabletView.setVisible(true);
    tabletView.webContents.focus();
  } else if (action === 'native') tabletView.setVisible(false);
  else if (action === 'shade') {
    tabletView.setVisible(false);
    tabletWin.webContents.focus();
  } else if (action === 'resume' && tabletView.webContents.getURL()) tabletView.setVisible(true);
});

/* Its button: one more circle after the last of the game's tools, where
   lining up the phone found them. Only for business staff, only while the
   game's tools are on screen. */
// Pre-0.2.5 calibration could stop at slot 5. Never draw from those
// coordinates or rely on the old colour match to start a fresh measurement.
let checkingTools = false, toolRetry = null;
const hasToolCalibration = () => !!settings.hotbar && settings.learned.hotbar?.rects.length === 3;
async function refreshToolCalibration() {
  if (checkingTools || toolRetry) return;
  checkingTools = true;
  try {
    const phone = settings.screens.phone;
    const display = screen.getDisplayMatching(phone);
    const full = await captureFull(display);
    if (!full || lining || !settings.follow || !settings.tabletButton || !teams.length ||
        settings.screens.phone !== phone || hasToolCalibration()) return;
    if (learnHotbar(full, display, phone, true)) {
      save();
      await configureWatcher();
      sendState();
    }
  } catch (e) { console.error('Toolbar calibration:', e.message); }
  finally {
    checkingTools = false;
    if (!quitting && !hasToolCalibration())
      toolRetry = setTimeout(() => { toolRetry = null; updateTool(); }, 2500);
  }
}

function updateTool() {
  const hb = settings.hotbar;
  const want = settings.follow && settings.tabletButton && settings.screens.phone && teams.length > 0 && !lining && !quitting;
  if (!want) { if (alive(toolWin)) toolWin.hide(); return; }
  if (!hasToolCalibration()) {
    if (alive(toolWin)) toolWin.hide();
    refreshToolCalibration();
    return;
  }
  if (!hb || !latches.hotbar.open) {
    if (alive(toolWin)) toolWin.hide();
    return;
  }
  const bounds = layout.toolBounds(hb);
  if (!alive(toolWin)) {
    toolWin = new BrowserWindow({
      ...bounds, frame: false, show: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true,
      thickFrame: false, hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
    });
    onTop(toolWin);
    protect(toolWin);
    toolWin.loadFile(UI('tool.html'));
    toolWin.webContents.on('did-finish-load', updateTool);
  }
  toolWin.setBounds(bounds);
  // Its hotkey in the corner, like the game's numbers on its own tools.
  const key = config.hotkeyLabel(String(settings.hotkeys.tablet || '').split('+').pop()).replace(/^Num /, '');
  toolWin.webContents.send('tool', { on: isOpen('tablet'), waiting: staffWaiting(), key: key.length <= 3 ? key : '' });
  if (!toolWin.isVisible()) toolWin.showInactive();
}
ipcMain.on('tool', e => { if (fromUi(e)) toggle('tablet'); });

/* Lining up the phone also finds the game's tool bar below it, for the
   tablet's button, and learns how it looks to tell when it's showing. */
function learnHotbar(full, display, phoneScreen, preserve = false) {
  const below = toShot(full, phoneScreen);
  const top = Math.max(Math.round(below.y + below.height), Math.round(full.height * 0.75));
  const hb = find.findHotbar(full.bitmap, full.width, full.height, top, below.x + below.width / 2);
  const k = display.bounds.width / full.width;
  const old = settings.learned.hotbar;
  if (!hb || (hb.slots[hb.slots.length - 1] + hb.pitch + hb.d / 2) > full.width) {
    if (!preserve) { settings.hotbar = null; delete settings.learned.hotbar; }
    return false;
  }
  const last = hb.slots[hb.slots.length - 1];
  // The number badges stay put when tools change or a rim is selected.
  const rects = hb.slots.slice(-3).map(c => layout.relativeRect({
    x: display.bounds.x + (c - hb.d * 0.50) * k, y: display.bounds.y + (hb.y - hb.d * 0.50) * k,
    width: hb.d * 0.24 * k, height: hb.d * 0.24 * k,
  }, display.bounds));
  const sig = detect.signatureOf(full.bitmap, full.width, full.height, rects);
  if (!detect.hasToolDigits(sig)) {
    if (!preserve) { settings.hotbar = null; delete settings.learned.hotbar; }
    return false;
  }
  settings.hotbar = { x: Math.round(display.bounds.x + (last + hb.pitch) * k), y: Math.round(display.bounds.y + hb.y * k), d: Math.round(hb.d * k) };
  settings.learned.hotbar = { display: String(display.id), rects, sig, threshold: old ? old.threshold : detect.DEFAULT_THRESHOLD };
  latches.hotbar = newLatch('hotbar');
  return true;
}

ipcMain.on('tab', (e, name) => {
  if (!fromUi(e)) return;
  if (name === 'mdt' || name === 'lookup' || name === 'cad') {
    const mode = name === 'mdt' ? 'site' : name;
    if (isOpen('mdt') && mdtMode() === mode) hideDevice('mdt'); else showDevice('mdt', mode);
  } else if (name === 'phone') showDevice('phone');
});
ipcMain.on('pause-hotkeys', (e, paused) => { if (fromUi(e)) { keysPaused = !!paused; if (paused) { releaseRadio(); globalShortcut.unregisterAll(); } else registerHotkeys(); } });
/* A click on the alert: a plate opens in Lookup, a call in the CAD tab, anything else the MDT. */
ipcMain.on('toast-open', (e, target) => {
  if (!fromUi(e)) return;
  toast().hide();
  const t = target && typeof target === 'object' ? target : {};
  const plate = String(t.plate || '').trim().slice(0, 12), id = parseInt(t.call, 10);
  const go = g => {   // after the page is there to hear it
    const wc = device('mdt').win.webContents;
    if (wc.isLoading()) wc.once('did-finish-load', () => wc.send('mdt-go', g)); else wc.send('mdt-go', g);
  };
  if (plate && hasLookup()) { showDevice('mdt', 'lookup'); go({ plate }); }
  else if (id > 0 && hasCad()) { showDevice('mdt', 'cad'); go({ call: id }); }
  else showDevice('mdt');
});
ipcMain.on('toast-height', (e, h) => {
  if (!fromUi(e) || !alive(toastWin)) return;
  const b = toastWin.getBounds();
  toastWin.setBounds({ ...b, height: Math.max(60, Math.min(420, Math.round(Number(h) || 0))) });
});
ipcMain.on('open-panel', (e, name) => { if (fromUi(e) && config.PANELS.includes(name)) toggle(name); });

/* ── Start ───────────────────────────────────────────────────── */
/* ── Updates: checked a little after start and every few hours; a card
   when a new version is out, installed from Settings ── */
const UPDATE_BASE = () => testEnv('SCRP_OVERLAY_UPDATE_BASE') || (app.isPackaged ? 'https://civ.scrpmdt.com' : civClient().base) + '/overlay';
const UPDATE_EVERY = 6 * 3600e3;
let update = { state: 'idle', latest: null, error: '', progress: 0 };   // idle, checking, current, available, downloading, installing, error
// The installed app updates itself; a copy run from source, or one that
// can't replace itself where it is, opens the download page instead.
const UPDATE_KEY = updater.platformKey();
const writable = p => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch (e) { return false; } };
// The Mac app: /Applications/SCRP Overlay.app, not one macOS is running from a quarantine copy.
const macBundle = () => path.resolve(app.getPath('exe'), '../../..');
const selfUpdates = () => {
  if (!app.isPackaged) return false;
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_FILE;
  if (process.platform === 'darwin') {
    const b = macBundle();
    return b.endsWith('.app') && !b.includes('/AppTranslocation/') && writable(b) && writable(path.dirname(b));
  }
  if (process.platform === 'linux') {
    const f = process.env.APPIMAGE;
    return !!f && path.isAbsolute(f) && writable(f) && writable(path.dirname(f));
  }
  return false;
};
const canInstall = () => !!update.latest && update.latest.key === UPDATE_KEY && selfUpdates();
const updateView = () => ({ current: app.getVersion(), ...update, canInstall: canInstall() });
function sendUpdate() { if (alive(settingsWin)) settingsWin.webContents.send('update', updateView()); }
// The download lives on civ.scrpmdt.com.
const updateUrl = page => UPDATE_BASE() + '/' + page;
async function checkUpdate(quiet) {
  if (['checking', 'downloading', 'installing'].includes(update.state)) return updateView();
  update = { ...update, state: 'checking', error: '' };
  sendUpdate();
  const read = async page => {
    try { const r = await session.defaultSession.fetch(updateUrl(page), { cache: 'no-store' }); return r.ok ? await r.json() : null; }
    catch (e) { return null; }
  };
  // Stable, and with test versions on, whichever is newer of stable and the
  // test version (there may be no test version out).
  const [d, t] = await Promise.all([read('latest.php'), settings.testUpdates ? read('latest.php?channel=beta') : null]);
  const m = UPDATE_KEY && updater.newest(updater.verifiedManifest(d, UPDATE_KEY),
    t ? updater.verifiedManifest(t, UPDATE_KEY, undefined, 'beta') : null);
  if (!m) {
    update = { ...update, latest: null, state: 'error', error: d || t ? 'signature' : 'check' };
    sendUpdate();
    return updateView();
  }
  update = { ...update, latest: m, state: updater.compareVersions(m.version, app.getVersion()) > 0 ? 'available' : 'current' };
  sendUpdate();
  const s = noticeData();
  if (quiet && update.state === 'available' && s.updateSeen !== m.version) {
    s.updateSeen = m.version;
    writeJson('notices.json', s);
    const one = canInstall();
    showCard({ app: 'update', appName: 'Updates', key: 'update', title: `${m.channel === 'beta' ? 'Test version' : 'Version'} ${m.version} is ready`,
      body: one ? 'It takes about a minute, then the app opens again.' : 'Click to get it from the download page.',
      actions: one ? [['update', 'Update now']] : [] });
  }
  return updateView();
}
// Runs once this copy has quit: puts the new one in place and opens it.
// $1 = this process, $2 = the new copy, $3 = where it goes.
const SWAP = {
  darwin: 'while kill -0 "$1" 2>/dev/null; do sleep 0.3; done\n'
    + 'rm -rf "$3.old"\n'
    + 'if mv "$3" "$3.old"; then if mv "$2" "$3"; then rm -rf "$3.old"; else mv "$3.old" "$3"; fi; fi\n'
    + 'xattr -dr com.apple.quarantine "$3" 2>/dev/null\n'
    + 'open "$3"\n',
  linux: 'while kill -0 "$1" 2>/dev/null; do sleep 0.3; done\n'
    + 'mv -f "$2" "$3"\n'
    + 'exec "$3"\n',
};
function swapAfterQuit(from, to) {
  const env = { ...process.env };
  for (const k of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']) delete env[k];   // the new AppImage sets its own
  spawn('/bin/sh', ['-c', SWAP[process.platform], 'sh', String(process.pid), from, to], { detached: true, stdio: 'ignore', env }).unref();
}
const run = (cmd, args) => new Promise((ok, fail) => {
  const p = spawn(cmd, args, { stdio: 'ignore' });
  p.on('error', fail);
  p.on('exit', code => (code === 0 ? ok() : fail(new Error('exit ' + code))));
});
async function installUpdate() {
  const m = update.latest;
  if (!m || update.state !== 'available') return;
  if (!canInstall()) { shell.openExternal(updateUrl('')); return; }
  // Windows: the installer, in temp. Linux: next to the AppImage, so it can be renamed over it.
  const dir = process.platform === 'linux' ? path.dirname(process.env.APPIMAGE) : app.getPath('temp');
  let file, staging, fh;
  update = { ...update, state: 'downloading', progress: 0 };
  sendUpdate();
  let last = 0;
  try {
    staging = await fs.promises.mkdtemp(path.join(dir, '.scrp-update-'));
    file = path.join(staging, m.file);
    fh = await fs.promises.open(file, 'wx', 0o600);
    await updater.download({
      fetch: (u, o) => session.defaultSession.fetch(u, o),
      url: updateUrl('download.php?v=' + m.version + (m.key === 'win' ? '' : '&p=' + m.key) + (m.channel === 'beta' ? '&channel=beta' : '')), manifest: m,
      out: { write: c => fh.writeFile(c), close: () => fh.close().catch(() => {}) },
      progress: p => { update.progress = p; if (Date.now() - last > 250) { last = Date.now(); sendUpdate(); } },
    });
  } catch (e) {
    if (fh) await fh.close().catch(() => {});
    if (file) await fs.promises.unlink(file).catch(() => {});
    if (staging) await fs.promises.rmdir(staging).catch(() => {});
    update = { ...update, state: 'error', error: e.message === 'bad_checksum' ? 'checksum' : 'download' };
    sendUpdate();
    return;
  }
  update = { ...update, state: 'installing', progress: 1 };
  sendUpdate();
  try {
    if (process.platform === 'win32') {
      // The installer closes this copy, installs over it and starts the new one.
      spawn(file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      const out = path.join(staging, 'expanded');
      await run('/usr/bin/ditto', ['-x', '-k', file, out]);
      fs.promises.unlink(file).catch(() => {});
      const fresh = path.join(out, 'SCRP Overlay.app');
      if (!fs.existsSync(path.join(fresh, 'Contents', 'MacOS', 'SCRP Overlay'))) throw new Error('unpack');
      swapAfterQuit(fresh, macBundle());
    } else {
      await fs.promises.chmod(file, 0o755);
      swapAfterQuit(file, process.env.APPIMAGE);
    }
  } catch (e) {
    fs.promises.unlink(file).catch(() => {});
    update = { ...update, state: 'error', error: 'download' };
    sendUpdate();
    return;
  }
  setTimeout(() => { quitting = true; app.quit(); }, 800);
}
ipcMain.handle('update-check', e => (fromUi(e) ? checkUpdate(false) : null));
ipcMain.handle('update-state', e => (fromUi(e) ? updateView() : null));
ipcMain.on('update-install', e => { if (fromUi(e)) installUpdate(); });

/* ── Welcome: the setup guide the first time (and from the tray), what's
   new after an update ── */
let welcomeWin = null, setupBounds = null, setupTimer = null;
function openWelcome(mode) {
  if (alive(welcomeWin)) { welcomeWin.show(); welcomeWin.focus(); return; }
  welcomeWin = new BrowserWindow({
    width: 980, height: 600, frame: false, transparent: true, resizable: false, show: false, center: true, icon: ICON,
    title: mode === 'first' ? 'Set up SCRP Overlay' : 'SCRP Overlay', backgroundColor: '#00000000', hasShadow: true,
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true },
  });
  if (mode === 'first') {
    onTop(welcomeWin);                      // stays over the game while you set it up
    protect(welcomeWin);
  }
  welcomeWin.on('closed', () => { clearTimeout(setupTimer); welcomeWin = null; setupBounds = null; });
  let notes = [];
  try { if (mode === 'updated') notes = require('./installer/changelog.json').find(c => c.version === app.getVersion())?.notes || []; } catch {}
  welcomeWin.loadFile(UI('welcome.html'), { query: { mode, version: app.getVersion(), notes: JSON.stringify(notes) } });
  welcomeWin.once('ready-to-show', () => welcomeWin.show());
}
ipcMain.on('welcome', (e, action) => {
  if (!alive(welcomeWin) || e.sender !== welcomeWin.webContents) return;
  welcomeWin.close();
  if (action === 'settings') openSettings();
});
/* What the setup guide shows as done: signed in to the MDT (its sign-in
   cookie for the department's site) and to the SCRP phone. */
ipcMain.handle('setup-status', async e => {
  if (!alive(welcomeWin) || e.sender !== welcomeWin.webContents) return null;
  let mdt = false, phone = false;
  try {
    const url = config.department(settings.department).mdt;
    const got = await session.defaultSession.cookies.get({ url, name: 'sessionToken' });
    mdt = got.some(c => c.value);
  } catch (x) { /* not signed in */ }
  try { const who = await civClient().session(); phone = !!(who && who.signedIn); } catch (x) { /* not signed in */ }
  return { mdt, phone };
});
/* Line up from the guide: it shrinks to a countdown at the top of the
   screen for 5 seconds, so you can click back into the game and open its
   MDT or phone, then the frame comes up. It comes back when that's done. */
ipcMain.on('setup-line-up', (e, name) => {
  if (!alive(welcomeWin) || e.sender !== welcomeWin.webContents || !config.DEVICES.includes(name) || lining || setupTimer) return;
  setupBounds = welcomeWin.getBounds();
  const area = screen.getDisplayMatching(setupBounds).workArea;
  welcomeWin.setBounds({ x: Math.round(area.x + (area.width - 420) / 2), y: area.y + 12, width: 420, height: 96 });
  setupTimer = setTimeout(() => {
    setupTimer = null;
    if (!alive(welcomeWin)) return;
    lineUp(name);
    // Lining up couldn't start (it says why): back to the full setup window.
    if (!lining && setupBounds) { welcomeWin.setBounds(setupBounds); setupBounds = null; }
  }, 5000);
});

/* Department names and MDT addresses from the server (config.js), so a
   renamed department's MDT moves without a new build. Kept in settings, so
   it's the same from the start next time, also offline. */
const DEPARTMENTS_EVERY = 10 * 60 * 1000;
async function refreshDepartments() {
  let names;
  try {
    const r = await session.defaultSession.fetch(testEnv('SCRP_OVERLAY_DEPARTMENTS_URL') || config.DEPARTMENTS_URL, { cache: 'no-store' });
    if (!r.ok) return;
    const got = await r.json();
    if (!got || typeof got.departments !== 'object') return;
    names = config.cleanDepartmentNames(got.departments);
  } catch (e) { return; }   // offline: keep what we have
  if (JSON.stringify(names) === JSON.stringify(settings.departmentNames)) return;
  const was = config.department(settings.department).mdt;
  settings.departmentNames = config.useDepartmentNames(names);
  save();
  sendState();
  if (config.department(settings.department).mdt !== was && devices.mdt) {
    callWatch.reset();
    if (isOpen('mdt') || pausedDevices.has('mdt')) mdtMoves = true;   // in use, maybe mid-report: when it's closed
    else moveMdt();
  }
}
let mdtMoves = false;
function moveMdt() {
  mdtMoves = false;
  if (devices.mdt) devices.mdt.view.webContents.loadURL(config.department(settings.department).mdt);
}

app.whenReady().then(letThrough).then(() => {
  const saved = readJson('overlay.json');
  settings = config.withDefaults(saved);
  config.useDepartmentNames(settings.departmentNames);
  if (!CAN_FOLLOW) settings.follow = false;
  permissions();
  registerHotkeys();
  if (settings.inputHook) startHook();
  const dept = config.department(settings.department);
  if ((settings.alpr && dept.alpr) || (settings.callAlerts && dept.cad)) device('mdt');   // signed in and ready for ALPR and call alerts
  setInterval(alprTick, alpr.POLL_MS);
  setInterval(callTick, calls.POLL_MS);
  refreshDepartments();
  setInterval(refreshDepartments, DEPARTMENTS_EVERY);
  startWatcher();
  startNotices(false).catch(() => {});
  // First run: a welcome, then Settings to pick a department. After an
  // update: what's new.
  const was = settings.lastVersion;
  if (!saved) openWelcome('first');
  else if (!was || updater.compareVersions(app.getVersion(), was) > 0) openWelcome('updated');
  if (was !== app.getVersion()) { settings.lastVersion = app.getVersion(); save(); }
  if (app.isPackaged || testEnv('SCRP_OVERLAY_UPDATE_BASE')) {
    setTimeout(() => settings.autoUpdates && checkUpdate(true), 20000);
    setInterval(() => settings.autoUpdates && checkUpdate(true), UPDATE_EVERY);
  }
});
app.on('second-instance', openSettings);
app.on('before-quit', () => { quitting = true; clearTimeout(pollTimer); client?.close(); });
app.on('will-quit', () => { stopHook(); globalShortcut.unregisterAll(); });
app.on('window-all-closed', () => { /* keeps running in the tray */ });
