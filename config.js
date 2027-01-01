/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Settings for the overlay: which MDT, the hotkeys, where the game's MDT
   and phone screens are, and what following the game has learned. Saved as JSON in the app's user folder.
   Everything read back goes through withDefaults, so a hand-edited or old
   file can't break the app. */

const DEPARTMENTS = [
  { key: 'test', name: 'Test site (FCSO copy)', mdt: 'https://test.scrpmdt.com/', alpr: true, lookup: true, cad: true },
  { key: 'fcso', name: "Florence County Sheriff's Office", mdt: 'https://fcso.scrpmdt.com/', alpr: true, lookup: true, cad: true },
  { key: 'fpd', name: 'Florence Police Department', mdt: 'https://fpd.scrpmdt.com/', alpr: true, lookup: true, cad: true },
  { key: 'lcpd', name: 'Lake City Police Department', mdt: 'https://lcpd.scrpmdt.com/', alpr: true, lookup: true, cad: true },
  { key: 'scdps', name: 'SC Department of Public Safety (SCHP)', mdt: 'https://scdps.scrpmdt.com/', alpr: true, lookup: true, cad: true },
  { key: 'scdnr', name: 'SCDNR', mdt: 'https://scdnr.scrpmdt.com/', alpr: true, lookup: true, cad: true },
  { key: 'ffd', name: 'Florence Fire Department', mdt: 'https://ffd.scrpmdt.com/', alpr: false },
  { key: 'slfr', name: 'SLFR', mdt: 'https://slfr.scrpmdt.com/', alpr: false },
];

/* A department's name and MDT address can change without a new build: the
   app asks DEPARTMENTS_URL now and then and keeps the answer in settings
   (departmentNames). Only the name and an https://<name>.scrpmdt.com/
   address; the key, and what the department has, stay as above. */
const DEPARTMENTS_URL = 'https://cad.scrpmdt.com/api/overlay_departments.php';
const BUILT_IN = DEPARTMENTS.map(d => ({ key: d.key, name: d.name, mdt: d.mdt }));
function cleanDepartmentNames(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const d of BUILT_IN) {
    const r = Object.hasOwn(v, d.key) ? v[d.key] : null;
    if (!r || typeof r !== 'object') continue;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    const mdt = typeof r.mdt === 'string' ? r.mdt : '';
    if (!/^[\p{L}\p{N} .,'’()&-]{2,80}$/u.test(name) || !/^https:\/\/[a-z0-9-]{1,40}\.scrpmdt\.com\/$/.test(mdt)) continue;
    out[d.key] = { name, mdt };
  }
  return out;
}
/** What the MDT's title bar calls it: its subdomain ("FCSO"), also after a rename. */
function departmentShort(key) {
  try { return new URL(department(key).mdt).hostname.split('.')[0].toUpperCase(); } catch (e) { return String(key).toUpperCase(); }
}
/** Puts names from the server over the built-in ones (or back, for a department it no longer lists). */
function useDepartmentNames(v) {
  const names = cleanDepartmentNames(v);
  for (const d of DEPARTMENTS) {
    const b = BUILT_IN.find(x => x.key === d.key);
    d.name = names[d.key] ? names[d.key].name : b.name;
    d.mdt = names[d.key] ? names[d.key].mdt : b.mdt;
  }
  return names;
}

const PANELS = ['mdt', 'phone', 'radio', 'tablet'];
const DEVICES = ['mdt', 'phone'];
const LANDMARK_NAMES = ['mdtOpen', 'phoneOpen', 'phoneHome', 'hotbar'];

/* The phone's apps. Native ones are drawn by the phone itself from
   civ.scrpmdt.com's API (ui/phone.js, civ.js), so they open at once; the
   rest open civ.scrpmdt.com's own page at that screen (its civilian panes,
   civilian_panes.php), signed in with the same sign-in. {civops} is the
   phone address in settings. */
const PHONE_APPS = [
  { id: 'order', name: 'Order', native: true },
  { id: 'orders', name: 'My orders', native: true },
  { id: 'call', name: '911', native: true },
  { id: 'tips', name: 'Tips', native: true },
  { id: 'warrants', name: 'Warrants', native: true },
  { id: 'cases', name: 'Cases', native: true },
  { id: 'citations', name: 'Citations', native: true },
  { id: 'vehicles', name: 'Vehicles', native: true },
  { id: 'firearms', name: 'Firearms', native: true },
  { id: 'profile', name: 'Profile', native: true },
  { id: 'chats', name: 'Chats', native: true },
  { id: 'civops', name: 'CivOps', url: '{civops}' },
];

const find = require('./find');
const { hasToolDigits } = require('./detect');

/* The handheld radio's sizes, by name (layout.js turns them into pixels). */
const RADIO_SIZES = ['small', 'medium', 'large'];

const DEFAULTS = {
  department: 'scdps',
  phoneUrl: 'https://civ.scrpmdt.com/',
  radioUrl: 'https://test.scrpmdt.com/radio/?app=1',
  hotkeys: { mdt: 'F7', phone: 'F8', radio: 'F9', tablet: '' },
  alpr: true,
  callAlerts: true,   // a card when you're put on a call, or a P1 comes in (police departments)
  autoUpdates: true,
  inputHook: true,
  radioEnabled: true,
  radioKeys: true,
  radioMic: true,
  phoneMic: true,
  radioPreferences: null,
  follow: true,   // put SCRP into the game's MDT and phone once lined up
  phoneAppearance: { homeColor:'#ffffff', lockColor:'#1f4a85', homeText:'#26313c', lockText:'#ffffff', homeImage:false, lockImage:false, fit:'cover', customized:false },
  phoneToolKey: '',   // User-assigned Roblox tool digit. Blank disables notification opening.
  screenshots: false,   // show our windows in screenshots, recordings and streams
  testUpdates: false,   // also offer test versions (0.3.7-beta.1 and the like), whichever is newer
  screens: {},    // 'mdt' | 'phone' → the game's device screen, {x, y, width, height}
  bounds: {},     // 'radio', 'radioHandheld' → where it was left
  radioStyle: 'classic',   // the radio page's look: 'classic' or 'handheld' (the page reports it)
  radioSize: 'medium',     // the handheld look's size: 'small', 'medium' or 'large'
  learned: {},    // landmark → {display, rects, sig, threshold}
  looks: {},      // 'mdt' → { sdr, hdr }: the game's colours on this screen, measured at line-up (find.js)
  autoPhoneHdr: true,
  mdtHdrBoost: 1,  // independent of the phone, including on upgrade
  hdrBoost: 2,    // on an HDR screen, the phone is drawn this many times brighter (1 = as other apps)
  notify: true,       // cards in the corner when something changes
  staffAlerts: true,  // and when a business you work at gets an order, or runs low on stock
  quietMdt: true,     // no cards while the game's MDT is open (they still go on the lock screen)
  lastVersion: '',    // the version that last ran, to show what's new after an update
  tabletButton: true, // the worker tablet's button beside the game's tools
  hotbar: null,       // where that button goes: {x, y, d}, found when the phone is lined up
  phoneGrid: null,    // this phone's app rows and home control, measured when it's lined up (find.phoneGrid)
};

/* Sign-in pages a panel may show besides the SCRP sites themselves. */
const SIGN_IN_HOSTS = ['discord.com', 'www.roblox.com', 'apis.roblox.com', 'authorize.roblox.com'];

function department(key) {
  return DEPARTMENTS.find(d => d.key === key) || DEPARTMENTS.find(d => d.key === DEFAULTS.department);
}

function isScrpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'scrpmdt.com' || u.hostname.endsWith('.scrpmdt.com'));
  } catch (e) { return false; }
}

/** May a panel show this page itself? Anything else opens in the browser. */
function allowedInPanel(url) {
  if (isScrpUrl(url)) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && SIGN_IN_HOSTS.includes(u.hostname);
  } catch (e) { return false; }
}

/* Electron accelerators: a key on its own, or modifiers plus one key ("Ctrl+Shift+M"). */
/* Keys that can be a hotkey on their own. The numpad ones type in chat with
   Num Lock on, but people asked for them (they're by the mouse). */
const ALONE = 'F([1-9]|1\\d|2[0-4])|Insert|Home|End|PageUp|PageDown|Delete|num[0-9]|numadd|numsub|nummult|numdiv|numdec|PrintScreen|Scrolllock';
const ACCEL = new RegExp("^((Ctrl|Control|Alt|Shift|Super|CommandOrControl)\\+)*(" + ALONE + "|Up|Down|Left|Right|[A-Z0-9]|Num[0-9]|Space|Tab|Enter|`|-|=|\\[|\\]|;|'|,|\\.|\\/|\\\\)$");
function validHotkey(s) {
  if (typeof s !== 'string' || !ACCEL.test(s)) return false;
  if (new RegExp('^((Shift|Super)\\+)*(' + ALONE + ')$').test(s)) return true;
  // Anything else needs Ctrl or Alt: a letter, number, Space or punctuation
  // (Shift too: that's a capital or a symbol) would fire while typing in the
  // game's chat, and the arrows move you and the camera.
  return /(^|\+)(Ctrl|Control|Alt|CommandOrControl)\+/.test(s);
}

/** How a hotkey reads on screen: "numadd" is "Num +". */
const NUM_NAMES = { numadd: 'Num +', numsub: 'Num -', nummult: 'Num *', numdiv: 'Num /', numdec: 'Num .' };
function hotkeyLabel(s) {
  if (!s) return '';
  return String(s).split('+').map(k => NUM_NAMES[k] || (/^num[0-9]$/.test(k) ? 'Num ' + k.slice(3) : k === 'Scrolllock' ? 'Scroll Lock' : k === 'PrintScreen' ? 'Print Screen' : k)).join('+');
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
function cleanBounds(b, min = 200) {
  if (!b || typeof b !== 'object') return null;
  const out = { x: num(b.x), y: num(b.y), width: num(b.width), height: num(b.height) };
  return Object.values(out).every(v => v !== null) && out.width >= min && out.height >= min ? out : null;
}

function cleanLearned(l) {
  if (!l || typeof l !== 'object' || !Array.isArray(l.sig) || !l.sig.length || !Array.isArray(l.rects) || !l.rects.length) return null;
  if (!l.sig.every(v => typeof v === 'number' && v >= 0 && v <= 255)) return null;
  const rects = l.rects.map(r => ['x', 'y', 'w', 'h'].map(k => (r || {})[k]));
  if (!rects.every(r => r.every(v => typeof v === 'number' && v >= 0 && v <= 1))) return null;
  const threshold = typeof l.threshold === 'number' && l.threshold > 0 && l.threshold < 128 ? l.threshold : 18;
  return {
    display: l.display == null ? null : String(l.display),
    rects: rects.map(([x, y, w, h]) => ({ x, y, w, h })), sig: l.sig.slice(), threshold,
  };
}

function withDefaults(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  if (DEPARTMENTS.some(d => d.key === s.department)) out.department = s.department;
  out.departmentNames = cleanDepartmentNames(s.departmentNames);
  for (const k of ['phoneUrl', 'radioUrl']) if (isScrpUrl(s[k])) out[k] = s[k];
  for (const k of ['radioEnabled','radioKeys','radioMic','phoneMic','autoPhoneHdr', 'autoUpdates', 'inputHook', 'alpr', 'callAlerts', 'follow', 'notify', 'staffAlerts', 'quietMdt', 'tabletButton', 'screenshots', 'testUpdates']) if (typeof s[k] === 'boolean') out[k] = s[k];
  const appearance = s.phoneAppearance;
  if (appearance && typeof appearance === 'object') {
    for (const key of ['homeColor','lockColor','homeText','lockText']) if (typeof appearance[key] === 'string' && /^#[a-f0-9]{6}$/i.test(appearance[key])) out.phoneAppearance[key] = appearance[key].toLowerCase();
    for (const key of ['homeImage','lockImage','customized']) if (typeof appearance[key] === 'boolean') out.phoneAppearance[key] = appearance[key];
    if (appearance.fit === 'contain') out.phoneAppearance.fit = 'contain';
  }
  if (typeof s.phoneToolKey === 'string' && /^[0-9]?$/.test(s.phoneToolKey)) out.phoneToolKey = s.phoneToolKey;
  if (typeof s.lastVersion === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}(-(beta|rc)\.\d{1,3})?$/.test(s.lastVersion)) out.lastVersion = s.lastVersion;
  const pg = s.phoneGrid, num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  if (pg && num(pg.row0, 0.14, 0.26) && num(pg.pitch, 0.13, 0.22) && (pg.home === 'button' || (pg.home === 'bar' && num(pg.barY, 0.94, 1))))
    out.phoneGrid = { row0: pg.row0, pitch: pg.pitch, home: pg.home, ...(pg.home === 'bar' ? { barY: pg.barY } : {}),
      corner: num(pg.corner, 0, 0.2) ? pg.corner : 0, cornerTop: num(pg.cornerTop, 0, 0.2) ? pg.cornerTop : 0 };
  const hb = s.hotbar;
  if (hb && typeof hb === 'object' && [hb.x, hb.y, hb.d].every(v => typeof v === 'number' && Number.isFinite(v)) && hb.d >= 16 && hb.d <= 400) {
    out.hotbar = { x: Math.round(hb.x), y: Math.round(hb.y), d: Math.round(hb.d) };
  }
  if (s.radioPreferences) out.radioPreferences = require('./radio-settings').preferences(s.radioPreferences);
  const hk = s.hotkeys || {};
  for (const p of PANELS) if (hk[p] === '' || validHotkey(hk[p])) out.hotkeys[p] = hk[p];
  for (const d of DEVICES) { const b = cleanBounds((s.screens || {})[d], 100); if (b) out.screens[d] = b; }
  for (const k of ['radio', 'radioHandheld', 'tablet']) { const b = cleanBounds((s.bounds || {})[k], k === 'radioHandheld' ? 100 : 200); if (b) out.bounds[k] = b; }   // a small handheld is narrower than 200
  if (s.radioStyle === 'handheld') out.radioStyle = 'handheld';
  if (RADIO_SIZES.includes(s.radioSize)) out.radioSize = s.radioSize;
  for (const n of LANDMARK_NAMES) { const l = cleanLearned((s.learned || {})[n]); if (l) out.learned[n] = l; }
  if (out.learned.hotbar && (!out.hotbar || !hasToolDigits(out.learned.hotbar.sig))) {
    out.hotbar = null;
    delete out.learned.hotbar;
  }
  for (const d of DEVICES) {
    const saved = (s.looks || {})[d] || {}, both = {};
    for (const mode of ['sdr', 'hdr']) { const l = find.validLook(d, saved[mode]); if (l) both[mode] = l; }
    if (Object.keys(both).length) out.looks[d] = both;
  }
  for (const key of ['hdrBoost', 'mdtHdrBoost']) {
    const value = s[key];
    if (typeof value === 'number' && value >= 1 && value <= 4) out[key] = Math.round(value * 20) / 20;
  }
  return out;
}

/** The address a phone app opens (none for the phone's own screens). */
function phoneAppUrl(id, settings) {
  const app = PHONE_APPS.find(a => a.id === id);
  return app && app.url ? app.url.replace('{civops}', settings.phoneUrl) : null;
}

function brightness(settings, device) {
  return device === 'mdt' ? settings.mdtHdrBoost : settings.hdrBoost;
}

module.exports = {
  brightness,
  DEPARTMENTS, DEPARTMENTS_URL, cleanDepartmentNames, useDepartmentNames, departmentShort, PANELS, DEVICES, LANDMARK_NAMES, PHONE_APPS, DEFAULTS, RADIO_SIZES,
  department, isScrpUrl, allowedInPanel, validHotkey, hotkeyLabel, withDefaults, phoneAppUrl,
};
