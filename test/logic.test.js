/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const layout = require('../layout');
const detect = require('../detect');
const erlc = require('../erlc');
const alpr = require('../alpr');

const ROOT = path.join(__dirname, '..');
const REPO = path.join(ROOT, '..', '..');
// The review ZIP only contains the overlay. Run integrations in the CAD checkout.
const inCad = fs.existsSync(path.join(REPO, 'civ.scrpmdt.com', 'public_html'));
const integration = (title, fn) => test(title, { skip: inCad ? false : 'Requires the private CAD checkout' }, fn);

/* ── Settings ── */
test('settings fall back to defaults for anything missing or wrong', () => {
  const good = { rects: [{ x: 0, y: 0, w: 0.1, h: 0.1 }], sig: [1, 2, 3], display: 7 };
  const s = config.withDefaults({
    department: 'nope', phoneUrl: 'https://evil.example/', radioUrl: 'https://test.scrpmdt.com/radio/?app=1',
    hotkeys: { mdt: 'M', phone: 'Ctrl+Shift+P', radio: '' }, alpr: 'yes', follow: false,
    screens: { mdt: { x: 1, y: 2, width: 900, height: 533 }, phone: { x: 'a' } },
    bounds: { radio: { x: 5, y: 5, width: 360, height: 560 }, mdt: { x: 0, y: 0, width: 900, height: 900 } },
    learned: { mdtOpen: good, phoneHome: { rects: [{ x: 2 }], sig: [1] }, old: good },
  });
  assert.strictEqual(s.department, 'scdps');
  assert.strictEqual(s.phoneUrl, config.DEFAULTS.phoneUrl);
  assert.deepStrictEqual(s.hotkeys, { mdt: 'F7', phone: 'Ctrl+Shift+P', radio: '', tablet: '' });
  assert.strictEqual(s.alpr, true);
  assert.strictEqual(s.follow, false);
  assert.deepStrictEqual(s.screens, { mdt: { x: 1, y: 2, width: 900, height: 533 } });
  assert.deepStrictEqual(s.bounds, { radio: { x: 5, y: 5, width: 360, height: 560 } });
  assert.deepStrictEqual(Object.keys(s.learned), ['mdtOpen']);
  assert.strictEqual(s.learned.mdtOpen.display, '7');
  assert.strictEqual(s.learned.mdtOpen.threshold, detect.DEFAULT_THRESHOLD);
  assert.deepStrictEqual(config.withDefaults(null), config.withDefaults({}));
});

test('settings: notifications and the tablet button are on unless switched off', () => {
  const d = config.withDefaults({});
  assert.strictEqual(d.notify, true);
  assert.strictEqual(d.staffAlerts, true);
  assert.strictEqual(d.quietMdt, true);
  assert.strictEqual(d.tabletButton, true);
  assert.strictEqual(d.hotbar, null);
  const s = config.withDefaults({ notify: false, staffAlerts: 'no', hotkeys: { tablet: 'F10' }, hotbar: { x: 1576.4, y: 1121, d: 93 } });
  assert.strictEqual(s.notify, false);
  assert.strictEqual(s.staffAlerts, true);
  assert.strictEqual(s.hotkeys.tablet, 'F10');
  assert.deepStrictEqual(s.hotbar, { x: 1576, y: 1121, d: 93 });
  assert.strictEqual(config.withDefaults({ hotbar: { x: 1, y: 1, d: 9000 } }).hotbar, null);
});

test('hotkeys: F-keys, the numpad and a few others alone; anything that types or moves needs Ctrl or Alt', () => {
  for (const k of ['F7', 'F24', 'Ctrl+M', 'Alt+Shift+1', 'Insert', 'Ctrl+F7', 'Shift+F7', 'numadd', 'num5', 'numsub', 'Ctrl+numadd', 'Shift+numadd', 'Ctrl+Up', 'PrintScreen', 'Scrolllock', 'Ctrl+Space', 'Alt+Enter']) assert.ok(config.validHotkey(k), k);
  for (const k of ['M', '1', 'F25', 'Ctrl+', 'Ctrl+Nope', '', null, 'Space', 'Tab', 'Enter', '-', 'numenter', 'Up', 'Left', 'Shift+1', 'Shift+M', 'Shift+Space', 'Shift+Enter', 'Shift+Up']) assert.ok(!config.validHotkey(k), String(k));
  assert.strictEqual(config.withDefaults({ hotkeys: { radio: 'numadd' } }).hotkeys.radio, 'numadd');
});

test('hotkeys read the way the keyboard says', () => {
  assert.deepStrictEqual(['numadd', 'Ctrl+numsub', 'num7', 'F7', 'Scrolllock', 'Ctrl+Shift+M', ''].map(config.hotkeyLabel),
    ['Num +', 'Ctrl+Num -', 'Num 7', 'F7', 'Scroll Lock', 'Ctrl+Shift+M', '']);
});

test('panels keep SCRP sites and sign-in; everything else goes to the browser', () => {
  for (const u of ['https://fcso.scrpmdt.com/MainPage/mainpage.php', 'https://scrpmdt.com/', 'https://discord.com/oauth2/authorize?x=1', 'https://apis.roblox.com/oauth/v1/authorize']) {
    assert.ok(config.allowedInPanel(u), u);
  }
  for (const u of ['http://fcso.scrpmdt.com/', 'https://scrpmdt.com.evil.net/', 'https://evilscrpmdt.com/', 'https://youtube.com/', 'file:///C:/x', 'javascript:alert(1)']) {
    assert.ok(!config.allowedInPanel(u), u);
  }
});

integration('every department with ALPR has the plate watch endpoint in this repo', () => {
  for (const d of config.DEPARTMENTS) {
    const site = new URL(d.mdt).host;
    assert.ok(fs.existsSync(path.join(REPO, site, 'public_html', 'MainPage')), site);
    assert.strictEqual(fs.existsSync(path.join(REPO, site, 'public_html', 'MainPage', 'plate_watch_api.php')), d.alpr, site);
  }
});

/* ── Layout ── */
test('the radio and the alert open inside the display', () => {
  const display = { x: 1920, y: 0, width: 1920, height: 1080 };
  for (const p of ['radio', 'toast']) {
    const b = layout.defaultBounds(p, display);
    assert.ok(b.x >= display.x && b.y >= display.y && b.x + b.width <= display.x + display.width && b.y + b.height <= display.y + display.height, p);
  }
});

test('saved spots are kept unless their display is gone', () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1080 };
  const saved = { x: 2000, y: 100, width: 400, height: 800 };
  assert.deepStrictEqual(layout.placed('radio', saved, [primary, { x: 1920, y: 0, width: 1920, height: 1080 }], primary), saved);
  assert.deepStrictEqual(layout.placed('radio', saved, [primary], primary), layout.defaultBounds('radio', primary));
  // The handheld tucked mostly below the bottom edge, its top still showing, stays put.
  const tucked = { x: 1600, y: 900, width: 280, height: 670 };
  assert.deepStrictEqual(layout.placed('radioHandheld', tucked, [primary], primary), tucked);
  // A sliver too small to grab goes back to the default.
  const lost = { x: 1890, y: 1050, width: 280, height: 670 };
  assert.deepStrictEqual(layout.placed('radioHandheld', lost, [primary], primary), layout.defaultBounds('radioHandheld', primary));
});

test('an area as fractions of its display', () => {
  const r = layout.relativeRect({ x: 2400, y: 270, width: 960, height: 540 }, { x: 1920, y: 0, width: 1920, height: 1080 });
  assert.deepStrictEqual(r, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
});

/* ── Fitting into the game (erlc.js) ──
   The game's screens as measured in the reference screenshots: the MDT's
   dark blue screen at (131,121) 1458x864, the phone's at (32,76) 304x516.
   Laid out on those, ours should land on the measured pixels. */
const MDT_SCREEN = { x: 131, y: 121, width: 1458, height: 864 };
const PHONE_SCREEN = { x: 32, y: 76, width: 304, height: 516 };
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 2, `${msg}: ${a} vs ${b}`);

test('in the game\'s MDT, ours starts right of the rail and leaves its signal icons and X', () => {
  const l = erlc.mdtLayout(MDT_SCREEN, true);
  near(l.panel.x, 218, 'panel left (rail edge)');
  near(l.panel.y, 121, 'panel top');
  near(l.panel.x + l.panel.width, 1589, 'panel right');
  near(l.headerH, 60, 'title bar with gold line');
  near(l.panel.x + l.hole.x, 1436, 'game icons start');
  near(l.hole.height, 51, 'down to the gold line');
  // The free rail slots under the five buttons: Lookup, CAD, then the SCRP MDT.
  near(l.lookupTab.x, 131, 'lookup left'); near(l.lookupTab.y, 638, 'lookup top'); near(l.lookupTab.width, 87, 'lookup width'); near(l.lookupTab.height, 88, 'lookup height');
  near(l.cadTab.x, 131, 'cad left'); near(l.cadTab.y, 730, 'cad top'); near(l.cadTab.height, 88, 'cad height');
  near(l.tab.x, 131, 'tab left'); near(l.tab.y, 821, 'tab top'); near(l.tab.width, 87, 'tab width'); near(l.tab.height, 88, 'tab height');
  assert.ok(l.tab.y + l.tab.height <= MDT_SCREEN.y + MDT_SCREEN.height, 'the last button fits on the rail');
  assert.ok(!erlc.inside({ x: 170, y: 400 }, l.lookupTab));
  assert.ok(erlc.inside({ x: 170, y: 400 }, l.rail), 'the search button is on the rail');
  assert.ok(!erlc.inside({ x: 170, y: 400 }, l.tab));
  assert.ok(erlc.inside({ x: 1560, y: 150 }, l.gameClose), 'the game\'s X');
  assert.ok(!erlc.inside({ x: 860, y: 150 }, l.gameClose), 'the title is not');
});

test('on its own, ours covers the whole MDT screen with its own close', () => {
  const l = erlc.mdtLayout(MDT_SCREEN, false);
  assert.deepStrictEqual(l.panel, MDT_SCREEN);
  assert.strictEqual(l.hole, null);
});

test('in the game\'s phone, ours keeps its status bar and takes the free app slot', () => {
  const l = erlc.phoneLayout(PHONE_SCREEN, true);
  near(l.panel.y, 110, 'below the status bar');
  near(l.panel.y + l.panel.height, 592, 'to the bottom of the screen');
  // The game's eight apps, then the free slot at (238,358).
  const apps = [[54, 179], [146, 179], [238, 179], [54, 269], [146, 269], [238, 269], [54, 358], [146, 358]];
  apps.forEach(([x, y], n) => { const r = erlc.slotRect(PHONE_SCREEN, n); near(r.x, x, 'app ' + n + ' x'); near(r.y, y, 'app ' + n + ' y'); near(r.width, 76, 'app size'); });
  near(l.tab.x, 238, 'free slot x'); near(l.tab.y, 358, 'free slot y');
  assert.ok(erlc.inside({ x: 183, y: 622 }, l.homeButton), 'the home button');
  assert.ok(!erlc.inside({ x: 183, y: 560 }, l.homeButton));
  assert.strictEqual(erlc.phoneLayout(PHONE_SCREEN, false).top, l.statusH);
});

test('a newer phone uses its own measured rows and its home bar', () => {
  // The notch phone: 363x757, rows a little higher than the classic phone's.
  const screen = { x: 819, y: 227, width: 363, height: 757 };
  const grid = { row0: 0.1902, pitch: 0.1731, home: 'bar', barY: 0.9875, corner: 0.15 };
  const l = erlc.phoneLayout(screen, true, grid);
  near(erlc.slotRect(screen, 0, grid).y, 371, 'first row, where the game draws it');
  near(l.tab.y, 633, 'free slot on the third row');
  assert.ok(l.foot > 15 && l.foot < 35, 'a strip kept clear for the home bar');
  assert.ok(erlc.inside({ x: 1000, y: 980 }, l.homeButton), 'the home bar');
  assert.ok(!erlc.inside({ x: 1000, y: 1000 }, l.homeButton), 'not below the screen');
  near(l.corner, 55, 'round corners');
  // Without a measurement it's the classic phone.
  assert.strictEqual(erlc.phoneLayout(screen, true).foot, 0);
});

test('a saved phone measurement is kept only when it makes sense', () => {
  const kept = g => config.withDefaults({ phoneGrid: g }).phoneGrid;
  assert.deepStrictEqual(kept({ row0: 0.19, pitch: 0.173, home: 'bar', barY: 0.987, corner: 0.15 }),
    { row0: 0.19, pitch: 0.173, home: 'bar', barY: 0.987, corner: 0.15, cornerTop: 0 });
  assert.deepStrictEqual(kept({ row0: 0.2, pitch: 0.175, home: 'button', barY: 0.5 }), { row0: 0.2, pitch: 0.175, home: 'button', corner: 0, cornerTop: 0 });
  assert.strictEqual(kept({ row0: 0.5, pitch: 0.17, home: 'button' }), null);
  assert.strictEqual(kept({ row0: 0.19, pitch: 0.17, home: 'bar' }), null, 'a bar needs its height');
  assert.strictEqual(kept('x'), null);
});

test('with a copy of its status bar, ours covers the whole phone screen', () => {
  const screen = { x: 819, y: 227, width: 363, height: 757 };
  const grid = { row0: 0.1902, pitch: 0.1731, home: 'bar', barY: 0.9875, corner: 0.15, cornerTop: 0.15 };
  const part = erlc.phoneLayout(screen, true, grid), full = erlc.phoneLayout(screen, true, grid, true);
  assert.ok(part.panel.y > screen.y && part.top === 0, 'without one, the game\'s bar shows');
  assert.deepStrictEqual(full.panel, screen);
  assert.strictEqual(full.top, full.statusH, 'room for the copy');
  assert.deepStrictEqual(full.tab, part.tab, 'the app slot doesn\'t move');
  near(full.cornerTop, 54, 'round top corners');
});

test('the status bar copy is the game\'s, with its white made exactly white', () => {
  const find = require('../find');
  const W = 200, H = 400, bmp = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) bmp.set([240, 240, 240, 255], i * 4);   // a screen a little dimmer than white
  const ink = (x, y) => bmp.set([90, 72, 60, 255], (y * W + x) * 4);       // navy, BGRA
  for (let y = 10; y < 16; y++) for (let x = 30; x < 40; x++) ink(x, y);
  ink(1, 12);                                                              // a frame pixel at the very edge
  const s = { x: 0, y: 0, width: W, height: H };
  const strip = find.statusStrip(bmp, W, H, s);
  assert.strictEqual(strip.width, W);
  assert.strictEqual(strip.height, Math.round(erlc.PHONE.STATUS_H * H));
  const at = (x, y) => [...strip.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
  assert.deepStrictEqual(at(100, 20), [255, 255, 255, 255], 'white is white');
  assert.deepStrictEqual(at(35, 12), [96, 77, 64, 255], 'the icon, lifted the same');
  assert.deepStrictEqual(at(1, 12), [255, 255, 255, 255], 'edges left white');
  assert.strictEqual(find.statusStrip(Buffer.alloc(W * H * 4), W, H, s), null, 'not a light screen');
});

test('first guesses keep the game\'s shapes and fit the display', () => {
  const display = { x: 0, y: 0, width: 2560, height: 1440 };
  for (const d of ['mdt', 'phone']) {
    const s = erlc.defaultScreen(d, display);
    const aspect = d === 'mdt' ? erlc.MDT.ASPECT : erlc.PHONE.ASPECT;
    assert.ok(Math.abs(s.width / s.height - aspect) < 0.01, d);
    assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.width <= 2560 && s.y + s.height <= 1440, d);
  }
});

test('landmarks never sit under our own windows', () => {
  const mdt = erlc.mdtLayout(MDT_SCREEN, true), phone = erlc.phoneLayout(PHONE_SCREEN, true);
  const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (const r of erlc.landmarkRects('mdtOpen', MDT_SCREEN)) {
    const inCutout = r.x >= mdt.panel.x + mdt.hole.x && r.y >= mdt.panel.y &&
      r.x + r.width <= mdt.panel.x + mdt.hole.x + mdt.hole.width &&
      r.y + r.height <= mdt.panel.y + mdt.hole.height;
    assert.ok(!overlap(r, mdt.tab) && !overlap(r, mdt.lookupTab) && !overlap(r, mdt.cadTab) && (inCutout || !overlap(r, mdt.panel)), 'MDT landmark vs our buttons and MDT');
  }
  for (const r of erlc.landmarkRects('phoneOpen', PHONE_SCREEN)) assert.ok(!overlap(r, phone.panel), 'phone open vs our phone');
  for (const r of erlc.landmarkRects('phoneHome', PHONE_SCREEN)) assert.ok(!overlap(r, phone.tab), 'home screen vs the SCRP app');
});

test('every phone app is drawn by the phone or opens a page that exists', () => {
  const panes = inCad && fs.readFileSync(path.join(REPO, 'civ.scrpmdt.com/public_html/civilian_panes.php'), 'utf8');
  const phone = fs.readFileSync(path.join(ROOT, 'ui/phone.js'), 'utf8');
  const s = config.withDefaults({});
  assert.ok(config.PHONE_APPS.length <= 12, 'four rows of three');
  for (const app of config.PHONE_APPS) {
    if (app.native) {
      assert.strictEqual(config.phoneAppUrl(app.id, s), null, app.id);
      assert.ok(phone.includes(`  ${app.id}: `), 'the phone draws ' + app.id);
      continue;
    }
    const url = new URL(config.phoneAppUrl(app.id, s));
    if (inCad && url.hash) assert.ok(panes.includes(`id="pane-${url.hash.slice(1)}"`), app.id);
    assert.ok(config.allowedInPanel(url.href), app.id);
  }
  assert.strictEqual(config.phoneAppUrl('nope', s), null);
});

/* ── Following the game ── */
function bitmap(w, h, paint) {
  const b = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = paint(x, y), i = (y * w + x) * 4;
    b[i] = b[i + 1] = b[i + 2] = v; b[i + 3] = 255;
  }
  return b;
}

test('the grey grid follows the picture inside the area only', () => {
  const full = { x: 0, y: 0, w: 1, h: 1 };
  const left = bitmap(320, 180, x => (x < 160 ? 255 : 0));
  const sig = detect.signature(left, 320, 180, full);
  assert.strictEqual(sig.length, detect.GRID_W * detect.GRID_H);
  assert.strictEqual(sig[0], 255);
  assert.strictEqual(sig[detect.GRID_W - 1], 0);
  // The right half alone is all black.
  assert.ok(detect.signature(left, 320, 180, { x: 0.5, y: 0, w: 0.5, h: 1 }).every(v => v === 0));
});

test('small changes (text on the MDT) still match; a different screen does not', () => {
  const rect = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  const mdt = (x, y) => (y < 30 ? 40 : x < 90 ? 70 : 200);
  const learned = detect.signature(bitmap(480, 270, mdt), 480, 270, rect);
  const withText = detect.signature(bitmap(480, 270, (x, y) => ((x * 7 + y * 3) % 23 === 0 ? 0 : mdt(x, y))), 480, 270, rect);
  const world = detect.signature(bitmap(480, 270, (x, y) => (x + y) % 256), 480, 270, rect);
  assert.ok(detect.difference(learned, withText) <= detect.DEFAULT_THRESHOLD);
  assert.ok(detect.difference(learned, world) > detect.DEFAULT_THRESHOLD);
  assert.strictEqual(detect.difference(learned, [1, 2]), 255);
});

test('a change counts after two readings in a row', () => {
  const l = new detect.Latch();
  assert.strictEqual(l.update(true), null);
  assert.strictEqual(l.update(true), 'show');
  assert.strictEqual(l.update(true), null);
  assert.strictEqual(l.update(false), null);
  assert.strictEqual(l.update(true), null, 'one odd reading changes nothing');
  assert.strictEqual(l.update(false), null);
  assert.strictEqual(l.update(false), 'hide');
});

test('the app\'s latch shows on the first match and still hides only after two misses', () => {
  const l = new detect.Latch(2, 1);
  assert.strictEqual(l.update(true), 'show');
  assert.strictEqual(l.update(false), null, 'one odd reading closes nothing');
  assert.strictEqual(l.update(true), null);
  assert.strictEqual(l.update(false), null);
  assert.strictEqual(l.update(false), 'hide');
});

test('several areas make one grid', () => {
  const b = bitmap(320, 180, x => (x < 160 ? 255 : 0));
  const sig = detect.signatureOf(b, 320, 180, [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }]);
  assert.strictEqual(sig.length, 2 * detect.GRID_W * detect.GRID_H);
  assert.ok(sig.slice(0, sig.length / 2).every(v => v === 255) && sig.slice(sig.length / 2).every(v => v === 0));
});

/* ── ALPR ── */
test('the plate watch reply, and the login page when signed out', () => {
  const hit = { plate: 'ABC123', vehicle: 'Falcon Stallion', color: 'Black', owner: 'Jane Doe', road: 'Main Street', distance: 42,
    reasons: [{ code: 'stolen', label: 'Stolen' }, { code: 'warrant', label: 'Warrant', detail: 'Owner has an active warrant' }] };
  const d = alpr.parse(JSON.stringify({ ok: true, enabled: true, in_game: true, road: 'Main Street', hits: [hit, null, {}] }));
  assert.deepStrictEqual(d, { enabled: true, inGame: true, road: 'Main Street', hits: [hit] });
  assert.strictEqual(alpr.parse('<!doctype html><title>FCSO MDT Login</title>'), null);
  assert.strictEqual(alpr.parse(JSON.stringify({ ok: false })), null);
  assert.deepStrictEqual(alpr.parse(JSON.stringify({ ok: true, enabled: false, hits: [] })), { enabled: false, inGame: null, road: '', hits: [] });

  assert.deepStrictEqual(alpr.card(hit), {
    plate: 'ABC123', why: 'Stolen · Warrant',
    rows: [['VEH', 'Black Falcon Stallion'], ['OWN', 'Jane Doe'], ['LOC', 'Main Street · 42 studs'], ['WARR', 'Owner has an active warrant']],
  });
});

test('a plate alerts once, then again after five minutes', () => {
  const a = new alpr.Alerter();
  const h = { plate: 'ABC123' }, o = { owner: 'Jane Doe' };
  assert.deepStrictEqual(a.fresh([h, o], 0), [h, o]);
  assert.deepStrictEqual(a.fresh([h, o], 60000), []);
  assert.deepStrictEqual(a.fresh([h], alpr.ALERT_AGAIN_MS), [h]);
});

integration('ALPR asks the same endpoint the MDT does', () => {
  const page = fs.readFileSync(path.join(REPO, 'fcso.scrpmdt.com/public_html/MainPage/plate_watch.js'), 'utf8');
  assert.ok(page.includes("var API = 'plate_watch_api.php'") && page.includes("API + '?action=alpr'"));
  assert.strictEqual(alpr.PATH, '/MainPage/plate_watch_api.php?action=alpr');
});

/* ── Shared with the SCRP Radio app ── */
integration('the overlay retains the radio app key mapping and bridge methods', () => {
  const radio = path.join(REPO, 'tools', 'radio-desktop');
  assert.strictEqual(fs.readFileSync(path.join(ROOT, 'keys.js'), 'utf8'), fs.readFileSync(path.join(radio, 'keys.js'), 'utf8'));
  for (const method of ['onHotkey','setHotkeys','setStyle','onPtt','setPttKey']) assert.ok(fs.readFileSync(path.join(ROOT, 'preload-radio.js'),'utf8').includes(method));
});

test('every file the build needs is listed', () => {
  const files = require('../package.json').build.files;
  for (const f of fs.readdirSync(ROOT).filter(f => f.endsWith('.js'))) assert.ok(files.includes(f), f);
  assert.ok(files.includes('ui/**') && files.includes('assets/**'));
});

integration('the panel\'s frame fix matches every MDT login page', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  for (const sel of ['.outer-frame', '.inner-frame']) assert.ok(main.includes(sel), sel);
  for (const d of config.DEPARTMENTS) {
    const page = fs.readFileSync(path.join(REPO, new URL(d.mdt).host, 'public_html', 'index.htm'), 'utf8');
    assert.ok(page.includes('class="outer-frame"') && page.includes('class="inner-frame"') && page.includes('--container-dark'), d.key);
  }
});

/* ── Finding the game's screens (find.js) ── */
// A drawn stand-in for a screenshot: BGRA, filled with `bg`, plus rects.
function picture(w, h, bg, rects, dim = 1) {
  const bmp = Buffer.alloc(w * h * 4);
  const fill = (r, [R, G, B]) => {
    for (let y = Math.round(r.y); y < Math.round(r.y + r.h); y++) for (let x = Math.round(r.x); x < Math.round(r.x + r.w); x++) {
      const i = (y * w + x) * 4;
      bmp[i] = B * dim; bmp[i + 1] = G * dim; bmp[i + 2] = R * dim; bmp[i + 3] = 255;
    }
  };
  fill({ x: 0, y: 0, w, h }, bg);
  for (const [r, c] of rects) fill(r, c);
  return bmp;
}
function gameMdt(s) {
  const M = erlc.MDT, rail = s.width * M.RAIL_W, head = s.height * M.HEADER_H, line = s.height * 0.009;
  return [
    [{ x: s.x - 30, y: s.y - 30, w: s.width + 60, h: s.height + 60 }, [120, 120, 118]],   // the tablet
    [{ x: s.x, y: s.y, w: s.width, h: s.height }, [46, 73, 118]],                        // a page
    [{ x: s.x, y: s.y, w: rail, h: s.height }, [33, 57, 90]],                            // rail
    [{ x: s.x + rail, y: s.y, w: s.width - rail, h: head }, [38, 66, 104]],              // title bar
    [{ x: s.x + rail + 1, y: s.y + head, w: s.width - rail - 2, h: line }, [178, 174, 112]], // gold line
  ];
}

test('finds the game\'s MDT, at any brightness, and not where there is none', () => {
  const find = require('../find');
  const W = 2000, H = 1250, s = { x: 423, y: 263, width: 1155, height: 684 };
  for (const dim of [1, 0.5]) {
    const bmp = picture(W, H, [90, 80, 70], gameMdt(s), dim);
    const r = find.findMdt(bmp, W, H);
    assert.ok(r, 'found at ' + dim);
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(r[k] - s[k]) <= 2, `${k} ${r[k]} vs ${s[k]} at ${dim}`);
    const look = find.look('mdt', bmp, W, H, r);
    assert.deepStrictEqual(find.validLook('mdt', look), look);
    if (dim === 1) assert.strictEqual(look.rail, '#21395a');
    else assert.ok(parseInt(look.edge.slice(1, 3), 16) < 60, 'dimmer game, dimmer button edge: ' + look.edge);
  }
  assert.strictEqual(find.findMdt(picture(W, H, [90, 80, 70], []), W, H), null);
  assert.strictEqual(find.findPhone(picture(W, H, [90, 80, 70], gameMdt(s)), W, H), null);
});

test('finds the game\'s phone on its home screen', () => {
  const find = require('../find');
  const W = 2000, H = 1250, s = { x: 825, y: 309, width: 349, height: 592 };
  const bmp = picture(W, H, [200, 160, 120], [
    [{ x: s.x - 20, y: s.y - 70, w: s.width + 40, h: s.height + 150 }, [20, 20, 20]],   // the phone
    [{ x: s.x, y: s.y, w: s.width, h: s.height }, [255, 255, 255]],                     // its screen
    [{ x: s.x + 25, y: s.y + 120, w: 88, h: 88 }, [0, 255, 197]],                       // an app
  ]);
  const r = find.findPhone(bmp, W, H);
  assert.deepStrictEqual(r, s);
  assert.deepStrictEqual(find.look('phone', bmp, W, H, r), { screen: '#ffffff' });
  assert.strictEqual(find.findMdt(bmp, W, H), null);
});

test('saved colours are checked', () => {
  const find = require('../find');
  assert.strictEqual(find.validLook('mdt', { ...find.DEFAULT_LOOK.mdt, rail: 'red; x' }), null);
  const s = config.withDefaults({ looks: { mdt: { sdr: find.DEFAULT_LOOK.mdt, hdr: { rail: '#000' } }, phone: { sdr: { screen: 'url(x)' } } } });
  assert.deepStrictEqual(s.looks, { mdt: { sdr: find.DEFAULT_LOOK.mdt } });
  assert.deepStrictEqual(config.withDefaults({ looks: { mdt: find.DEFAULT_LOOK.mdt } }).looks, {}, 'the old single set is dropped');
});

test('the game\'s MDT measured darker (an SDR screen) darkens the pages without colours of their own', () => {
  const find = require('../find');
  assert.strictEqual(find.mdtShade(null), 1, 'not measured: as made');
  assert.strictEqual(find.mdtShade(find.DEFAULT_LOOK.mdt), 1);
  // The same MDT, drawn at 60% (the dimmer SDR picture).
  const W = 2000, H = 1250, s = { x: 423, y: 263, width: 1155, height: 684 };
  const dim = find.look('mdt', picture(W, H, [90, 80, 70], gameMdt(s), 0.6), W, H, s);
  assert.ok(Math.abs(find.mdtShade(dim) - 0.6) < 0.03, String(find.mdtShade(dim)));
  const bmp = Buffer.alloc(W * H * 4);
  assert.strictEqual(find.mdtShade({ ...find.DEFAULT_LOOK.mdt, rail: '#ffffff', header: '#ffffff' }), 1, 'never brighter');
  assert.strictEqual(find.mdtShade({ ...find.DEFAULT_LOOK.mdt, rail: '#000000', header: '#000000' }), 0.4, 'never black');
  // game.exe: brightness in the fourth byte on HDR, zero on SDR.
  const r = { x: 0, y: 0, width: W, height: H };
  assert.strictEqual(find.isHdrCapture(bmp, W, H, r), false);
  for (let i = 3; i < bmp.length; i += 4) bmp[i] = 20;
  assert.strictEqual(find.isHdrCapture(bmp, W, H, r), true);
});

test('notices: what changed becomes a card, and a dot until opened', () => {
  const notices = require('../notices');
  const order = (status, reason = '') => ({ orders: [{ id: '5', number: 12, businessName: 'The Diner', status, reason }] });
  const s0 = notices.snapshot('orders', order('new'));
  // The first look only sets the baseline.
  assert.deepStrictEqual(notices.changes('orders', undefined, s0, order('new')), []);
  const s1 = notices.snapshot('orders', order('ready'));
  const ready = notices.changes('orders', s0, s1, order('ready'));
  assert.strictEqual(ready.length, 1);
  assert.match(ready[0].title, /The Diner is ready/);
  assert.strictEqual(notices.unseen(notices.settle(s0, s0, s1, ready), s1), 1);
  // Cancelling your own order isn't news.
  const own = order('cancelled', 'Cancelled by the customer');
  assert.deepStrictEqual(notices.changes('orders', s0, notices.snapshot('orders', own), own), []);
  assert.strictEqual(notices.changes('orders', s0, notices.snapshot('orders', order('cancelled', 'Out of buns')), order('cancelled', 'Out of buns')).length, 1);
  // A tip you filed yourself gets no dot; a reply from an investigator does.
  const tip = msgs => ({ tips: [{ id: 3, tip_ref: 'TIP-3', status: 'new', messages: msgs }] });
  const t0 = notices.snapshot('tips', { tips: [] }), t1 = notices.snapshot('tips', tip([]));
  const filed = notices.changes('tips', t0, t1, tip([]));
  assert.deepStrictEqual(filed, []);
  const seen = notices.settle({}, t0, t1, filed);
  assert.strictEqual(notices.unseen(seen, t1), 0);
  const replied = tip([{ sender_type: 'civilian', body: 'hi' }, { sender_type: 'officer', sender_name: 'Det. Ray', body: 'What car?' }]);
  const t2 = notices.snapshot('tips', replied);
  const reply = notices.changes('tips', t1, t2, replied);
  assert.strictEqual(reply.length, 1);
  assert.match(reply[0].body, /Det\. Ray: What car\?/);
  assert.strictEqual(notices.unseen(notices.settle(seen, t1, t2, reply), t2), 1);
  // A new citation is news on its own.
  const cit = { citations: [{ id: 9, type: 'Speeding', kind: 'citation', fine: 150 }] };
  const c1 = notices.snapshot('citations', cit), c0 = notices.snapshot('citations', { citations: [] });
  const cnews = notices.changes('citations', c0, c1, cit);
  assert.strictEqual(cnews.length, 1);
  assert.strictEqual(notices.unseen(notices.settle({}, c0, c1, cnews), c1), 1);
  assert.strictEqual(notices.ordersOpen(order('preparing')), true);
  assert.strictEqual(notices.ordersOpen(order('completed')), false);
});

test('the game\'s tool bar is found by its circles, and a flat bar is not', () => {
  const find = require('../find');
  const W = 1000, H = 625;
  const canvas = fill => { const b = Buffer.alloc(W * H * 4); for (let i = 0; i < W * H; i++) b.set(fill, i * 4); return b; };
  const dot = (b, x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) b.set([c[2], c[1], c[0], 255], (y * W + x) * 4); };
  // Ten tools 52 px apart, 46 px across: a light rim, a darker inside, a white icon.
  const bar = canvas([220, 222, 228, 255]);
  for (let k = 0; k < 10; k++) {
    const cx = 264 + k * 52, cy = 560;
    for (let y = cy - 23; y <= cy + 23; y++) for (let x = cx - 23; x <= cx + 23; x++) {
      const r = Math.hypot(x - cx, y - cy);
      if (r <= 23) dot(bar, x, y, r > 20 ? [95, 93, 96] : Math.abs(x - cx) < 9 && Math.abs(y - cy) < 9 ? [255, 255, 255] : [72, 72, 72]);
    }
  }
  const hb = find.findHotbar(bar, W, H);
  assert.ok(hb, 'found');
  assert.strictEqual(hb.slots.length, 10);
  assert.ok(Math.abs(hb.slots[9] - 732) <= 1 && Math.abs(hb.pitch - 52) <= 1 && Math.abs(hb.y - 560) <= 4, JSON.stringify(hb));
  // A grey band across the bottom (an MDT's frame) isn't the tool bar.
  const flat = canvas([220, 222, 228, 255]);
  for (let y = 540; y < 600; y++) for (let x = 0; x < W; x++) dot(flat, x, y, (x % 50) < 44 ? [90, 90, 92] : [200, 200, 200]);
  assert.strictEqual(find.findHotbar(flat, W, H), null);
});

test('device shapes survive exposure changes and reject blank or unrelated panels', () => {
  const n = detect.GRID_W * detect.GRID_H;
  const shape = Array.from({ length: n }, (_, i) => i % 7 < 2 ? 130 : 30);
  const dim = shape.map(v => v * 0.35 + 8);
  const blank = shape.map(() => 58);
  const score = detect.landmarkDifference;
  assert.ok(score('mdtOpen', dim, shape) < 1);
  assert.equal(score('mdtOpen', blank, shape), 255);
  assert.equal(score('mdtOpen', shape.map(v => 160 - v), shape), 255);
  assert.equal(score('phoneOpen', dim.concat(blank), shape.concat(shape)), 255);
  assert.ok(score('phoneOpen', dim.concat(dim), shape.concat(shape)) < 1);
  assert.ok(score('mdtOpen', dim.concat(blank), shape.concat(dim)) < 1);
  assert.equal(score('phoneHome', blank, shape), 255);
  const badges = shape.concat(shape, shape);
  assert.ok(score('hotbar', dim.concat(blank, dim), badges) < 1);
  assert.equal(score('hotbar', blank.concat(blank, dim), badges), 255);
  assert.equal(score('hotbar', blank.concat(blank), blank.concat(blank)), 0);
});

test('device latch ignores single hits and brief drops, then clears', () => {
  const latch = new detect.Latch(3, 2);
  const events = [true,false,true,true,false,false,true,false,false,false].map(v => latch.update(v));
  assert.deepStrictEqual(events, [null,null,null,'show',null,null,null,null,null,'hide']);
});

test('live video reads the same odd-pixel crop as calibration', async () => {
  const vm = require('node:vm');
  const width = 80, height = 60;
  const pixels = Buffer.alloc(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.fill((i / 4 * 37) % 256, i, i + 3);
  const frame = {
    displayWidth: width, displayHeight: height, format: 'NV12', colorSpace: { fullRange: true },
    allocationSize: ({ rect }) => rect.width * rect.height,
    copyTo(buf, { rect }) {
      assert.equal((rect.x | rect.y | rect.width | rect.height) % 2, 0);
      for (let i = 0; i < buf.length; i++) {
        buf[i] = pixels[4 * ((rect.y + Math.floor(i / rect.width)) * width + rect.x + i % rect.width)];
      }
      return [{ offset: 0, stride: rect.width }];
    },
  };
  const grey = vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'ui/watch.js'), 'utf8') + '\ngrey', {
    signature: detect.signature, window: { watch: { onConfig() {} } }, setInterval() {},
    OffscreenCanvas: class { getContext() { return {}; } },
  });
  const live = await grey(frame, 3, 5, 63, 39);
  const saved = detect.signature(pixels, width, height, { x: 3/width, y: 5/height, w: 63/width, h: 39/height });
  assert.deepStrictEqual(live, saved);
});

test('rail guide follows the five game buttons on the 1479 by 876 MDT', () => {
  const { SLOT_TOP, SLOT_PITCH } = erlc.MDT;
  [398, 491, 583, 676, 769].forEach((y, i) =>
    near(337 + (SLOT_TOP + i * SLOT_PITCH) * 876, y, 'button ' + i));
  near(erlc.mdtLayout({ x: 541, y: 337, width: 1479, height: 876 }, true).lookupTab.y, 862, 'below camera');
});

test('tablet follows slot 0 with bright rims, selected phone and offset game window', () => {
  const find = require('../find');
  const w = 2560, h = 1600, cy = 1435;
  const bmp = Buffer.alloc(w * h * 4, 255);
  for (let i = 0; i < 10; i++) {
    const cx = 677 + 134 * i;
    for (let y = -60; y <= 60; y++) for (let x = -60; x <= 60; x++) {
      const r = Math.hypot(x, y);
      if (r > 60 || (Math.abs(x) < 26 && Math.abs(y) < 26)) continue;
      const offset = ((cy + y) * w + cx + x) * 4;
      bmp.set(r <= 53 ? [76,76,76,255] : i ? [150,145,145,255] : [126,255,255,255], offset);
    }
    if (i === 4) assert.equal(find.findHotbar(bmp, w, h, 1200, 1280), null, 'partial row');
  }
  const hb = find.findHotbar(bmp, w, h, 1200, 1280);
  assert.equal(hb.slots.length, 10);
  near(hb.slots.at(-1) + hb.pitch, 2017, 'tablet center');
  near(hb.y, cy, 'tablet height');
  near(hb.d, 120, 'tablet diameter');
  assert.equal(find.findHotbar(bmp, w, h, 1200, 1050), null, 'wrong window');
});

test('tablet uses the full row and hides when the number badges disappear', () => {
  const d = 60;
  const hb = layout.toolBounds({ x: 1009, y: 718, d });
  assert.equal(hb.x + hb.width / 2, 1009);
  assert.equal(hb.y + hb.height / 2, 718);
  assert.ok(hb.x > 942 + d / 2 - 2);
  const n = detect.GRID_W * detect.GRID_H;
  const digits = Array.from({ length: 3 * n }, (_, i) => i % 9 < 4 ? 55 : 230);
  const missing = digits.map(() => 68);
  const latch = new detect.Latch(2, 1);
  const show = frame => latch.update(detect.landmarkDifference('hotbar', frame, digits) <= detect.DEFAULT_THRESHOLD);
  assert.equal(show(digits), 'show');
  assert.equal(show(missing), null);
  assert.equal(show(missing), 'hide');
  assert.equal(show(digits), 'show');
});

test('upgrading preserves the phone boost without brightening MDT controls', () => {
  const upgraded = config.withDefaults({ hdrBoost: 2.45 });
  assert.equal(config.brightness(upgraded, 'phone'), 2.45);
  assert.equal(config.brightness(upgraded, 'mdt'), 1);
  const saved = config.withDefaults({ ...upgraded, mdtHdrBoost: 1.15 });
  assert.equal(config.brightness(saved, 'phone'), 2.45);
  assert.equal(config.brightness(saved, 'mdt'), 1.15);
  assert.equal(config.withDefaults({ mdtHdrBoost: 9 }).mdtHdrBoost, 1);
});

test('tinted pavement behind the toolbar does not join the buttons', () => {
  const w = 1280, h = 800;
  const bmp = Buffer.alloc(w * h * 4, Buffer.from([58, 60, 69, 255]));
  for (let i = 0; i < 10; i++) {
    const cx = 339 + 67 * i;
    for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) {
      const r = Math.hypot(x, y);
      if (r > 30 || (Math.abs(x) < 10 && Math.abs(y) < 10)) continue;
      bmp.set(r <= 26 ? [70, 70, 71, 255] : [75, 77, 86, 255], ((717+y)*w + cx+x)*4);
    }
  }
  const hb = require('../find').findHotbar(bmp, w, h);
  assert.equal(hb.slots.length, 10);
  near(hb.slots.at(-1) + hb.pitch, 1009, 'next tool');
  near(hb.y, 717, 'tool height');
  const dim = require('../find').findHotbar(bmp.map(v => Math.round(v / 4)), w, h);
  assert.equal(dim.slots.length, 10);
  near(dim.slots.at(-1) + dim.pitch, 1009, 'dim capture');
});

test('reject a floating tablet learned from three grey areas without numbers', () => {
  const n = detect.GRID_W * detect.GRID_H;
  const rects = [0.58,0.63,0.69].map(x => ({ x, y: 0.8, w: 0.011, h: 0.018 }));
  const sig = Array.from({ length: 3*n }, (_, i) => 38 + i % 18);
  const saved = { hotbar: { x: 975, y: 670, d: 60 }, learned: { hotbar: { display: '1', rects, sig } } };
  assert.equal(config.withDefaults(saved).hotbar, null);
  assert.equal(config.withDefaults(saved).learned.hotbar, undefined);
  for (let i = 0; i < 3*n; i++) sig[i] = i % 4 ? 18 : 64;
  assert.deepStrictEqual(config.withDefaults(saved).hotbar, saved.hotbar);
});

test('Home hover uses a second landmark only while the phone is open and hovered', () => {
  assert.equal(detect.phoneReading(255, true, 1, 255, 3), 3);
  assert.equal(detect.phoneReading(255, true, 2, 4, 255), 4);
  assert.equal(detect.phoneReading(255, false, 2, 4, 3), 255);
  assert.equal(detect.phoneReading(255, true, 1, 255, undefined), 255);
  assert.equal(detect.phoneReading(255, true, 2, 255, 255), 255);
  const ok = Array.from({ length: 576 }, (_, i) => i % 55);
  const hover = Array(576).fill(255).concat(ok);
  assert.equal(detect.landmarkDifference('phoneOpen', hover, ok.concat(ok)), 255);
  assert.ok(detect.landmarkDifference('phoneOpen', hover, ok.concat(ok), true) < 1);
});

test('opt-outs survive config reload without disabling manual panel hotkeys', () => {
  const saved = config.withDefaults({ inputHook: false, autoUpdates: false, follow: false });
  assert.equal(saved.inputHook, false);
  assert.equal(saved.autoUpdates, false);
  assert.equal(saved.follow, false);
  assert.ok(saved.hotkeys.phone);
});

test('SDR and 1x never request a GPU boost', async () => {
  for (const matches of [false, true]) {
    const context = { matchMedia: () => ({ matches, addEventListener() {} }) };
    require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'ui/hdr.js'), 'utf8'), context);
    await context.setHdr(matches ? 1 : 2.45);
  }
});

test('disabling follow stops capture even without another frame', async () => {
  let configure, stopped = false;
  const track = { stop() { stopped = true; }, addEventListener() {} };
  const context = {
    setInterval() {}, window: { watch: { onConfig(cb) { configure = cb; } } },
    OffscreenCanvas: class { getContext() { return {}; } },
    navigator: { mediaDevices: { getUserMedia: async () => ({ getVideoTracks: () => [track] }) } },
    MediaStreamTrackProcessor: class { readable = { getReader: () => ({ read: () => new Promise(() => {}) }) }; },
  };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'ui/watch.js'), 'utf8'), context);
  configure({ displays: [{ id: '1' }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stopped, false);
  configure({ displays: [] });
  assert.equal(stopped, true);
});

test('watcher discards a pending stream when the phone calibration changes', async () => {
  let configure, resolve;
  const pending = new Promise(done => { resolve = done; });
  const calls = [];
  const context = {
    setInterval() {}, window: { watch: { onConfig(cb) { configure = cb; }, failed: () => calls.push('failed') } },
    OffscreenCanvas: class { getContext() { return {}; } },
    navigator: { mediaDevices: { getUserMedia: () => pending } },
  };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'ui/watch.js'), 'utf8'), context);
  configure({ displays: [{ id: '1' }] });
  configure({ displays: [] });
  resolve({ getVideoTracks: () => [{ stop: () => calls.push('stopped') }] });
  await new Promise(done => setImmediate(done));
  assert.deepEqual(calls, ['stopped']);
});

test('the isolated watcher bridge tags scores and errors with the current calibration', () => {
  let configHandler, watch;
  const sent = [];
  const electron = {
    contextBridge: { exposeInMainWorld(_, obj) { watch = obj; } },
    ipcRenderer: { on(_, fn) { configHandler = fn; }, send(...args) { sent.push(args); } },
  };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'preload-watch.js'), 'utf8'), { require: () => electron });
  watch.onConfig(() => {});
  configHandler(null, { generation: 5 });
  watch.readings({ phoneOpen: 255 });
  configHandler(null, { generation: 6 });
  watch.failed('ended');
  assert.deepEqual(sent, [['watch-readings', 5, { phoneOpen: 255 }], ['watch-failed', 6, 'ended']]);
});

test('department names from the server: only a name and an scrpmdt.com address, and back again', () => {
  const lc = () => config.DEPARTMENTS.find(d => d.key === 'lcpd');
  const before = { ...lc() };
  const got = config.cleanDepartmentNames({
    lcpd: { name: 'Example Police Department', mdt: 'https://example.scrpmdt.com/' },
    fpd: { name: 'Bad', mdt: 'https://example.com/' },
    ffd: { name: '<b>x</b>', mdt: 'https://ffd2.scrpmdt.com/' },
    nope: { name: 'Nobody', mdt: 'https://nobody.scrpmdt.com/' },
    __proto__: { name: 'Proto Police', mdt: 'https://proto.scrpmdt.com/' },
  });
  assert.deepStrictEqual(Object.keys(got), ['lcpd']);
  for (const bad of [null, [], 'x', { lcpd: 'x' }, { lcpd: { name: 'Fine Name', mdt: 'https://a.scrpmdt.com/MainPage/' } }]) assert.deepStrictEqual(config.cleanDepartmentNames(bad), {});
  config.useDepartmentNames(got);
  assert.strictEqual(lc().name, 'Example Police Department');
  assert.strictEqual(config.department('lcpd').mdt, 'https://example.scrpmdt.com/');
  assert.strictEqual(lc().cad, true);   // what it has stays
  assert.strictEqual(config.departmentShort('lcpd'), 'EXAMPLE');   // the MDT's title bar
  assert.deepStrictEqual(config.withDefaults({ departmentNames: got }).departmentNames, got);
  config.useDepartmentNames({});
  assert.deepStrictEqual({ ...lc() }, before);
  assert.strictEqual(config.departmentShort('lcpd'), 'LCPD');
});
