/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Call alerts over the game (calls.js): only when someone else puts you on
   a call, or a new P1 comes in, and never for what was already there. */
const test = require('node:test');
const assert = require('node:assert');
const calls = require('../calls');
const layout = require('../layout');

const call = (id, extra = {}) => ({ id, type: 'Burglary', priority: 2, location: '14 Birch Road', postal: '204', units: [], mine: false, closed: false, ...extra });
const state = (list, status = 'Available') => ({ ok: true, me: { status }, calls: list });

test('the first reply only learns what is there', () => {
  const w = new calls.CallWatch();
  assert.deepStrictEqual(w.update(state([call(1, { priority: 1 }), call(2, { mine: true })]), 0), []);
  assert.strictEqual(w.unseen, 0);
});

test('a new P1 alerts once; P2 and P3 never do', () => {
  const w = new calls.CallWatch();
  w.update(state([]), 0);
  const out = w.update(state([call(5, { priority: 1 }), call(6, { priority: 2 }), call(7, { priority: 3 })]), 1000);
  assert.deepStrictEqual(out.map(a => [a.kind, a.call.id]), [['p1', 5]]);
  assert.deepStrictEqual(w.update(state([call(5, { priority: 1 })]), 2000), []);
  assert.strictEqual(w.unseen, 1);
});

test('being put on a call alerts, but not when I attached from the tab', () => {
  const w = new calls.CallWatch();
  w.update(state([call(1), call(2)]), 0);
  w.attached(2, 500);
  const out = w.update(state([call(1, { mine: true, units: ['Officer Reed'] }), call(2, { mine: true })]), 1000);
  assert.deepStrictEqual(out.map(a => [a.kind, a.call.id]), [['attached', 1]]);
  assert.deepStrictEqual(w.update(state([call(1, { mine: true }), call(2, { mine: true })]), 2000), []);
});

test('detached and put back on alerts again; my own attach stops counting after a while', () => {
  const w = new calls.CallWatch();
  w.update(state([call(3, { mine: true })]), 0);
  w.update(state([call(3)]), 1000);
  assert.deepStrictEqual(w.update(state([call(3, { mine: true })]), 2000).map(a => a.kind), ['attached']);
  w.attached(4, 0);
  w.update(state([call(3), call(4)]), 1000);
  assert.deepStrictEqual(w.update(state([call(4, { mine: true })]), calls.SELF_MS + 10).map(a => a.kind), ['attached']);
});

test('a new P1 that I am already on says I was attached, once', () => {
  const w = new calls.CallWatch();
  w.update(state([]), 0);
  assert.deepStrictEqual(w.update(state([call(9, { priority: 1, mine: true })]), 1000).map(a => a.kind), ['attached']);
});

test('closed calls, bad replies and the login page are ignored', () => {
  const w = new calls.CallWatch();
  w.update(state([]), 0);
  assert.deepStrictEqual(w.update(state([call(8, { priority: 1, closed: true })]), 1), []);
  assert.deepStrictEqual(w.update(null, 2), []);
  assert.deepStrictEqual(w.update({ ok: false, error: 'x' }, 3), []);
  assert.deepStrictEqual(w.update({ ok: true }, 4), []);
});

test('it keeps my status for the rail button, and looking clears the count', () => {
  const w = new calls.CallWatch();
  w.update(state([], 'Busy'), 0);
  assert.strictEqual(w.status, 'Busy');
  w.update(state([call(1, { priority: 1 })], 'Enroute'), 1);
  assert.strictEqual(w.status, 'Enroute');
  assert.strictEqual(w.unseen, 1);
  w.looked();
  assert.strictEqual(w.unseen, 0);
  w.reset();
  assert.strictEqual(w.status, '');
  assert.deepStrictEqual(w.update(state([call(2, { priority: 1 })]), 2), []);   // a new department starts fresh
});

test('the card says what and where, as plain strings', () => {
  const c = calls.card({ kind: 'attached', call: call(41, { notes: 'Back window broken', units: ['Officer Reed', 'Deputy Cole'] }) });
  assert.strictEqual(c.id, 41);
  assert.strictEqual(c.tag, 'ON CALL');
  assert.strictEqual(c.title, 'Burglary');
  assert.strictEqual(c.why, '#41 · You were attached');
  assert.deepStrictEqual(c.rows, [['LOC', '14 Birch Road · Postal 204'], ['UNITS', 'Officer Reed, Deputy Cole'], ['NOTES', 'Back window broken']]);
  const p = calls.card({ kind: 'p1', call: call(42, { priority: 1, location: '', street: 'Main St', postal: '' }) });
  assert.strictEqual(p.tag, 'NEW P1');
  assert.deepStrictEqual(p.rows, [['LOC', 'Main St'], ['UNITS', 'None yet']]);
});

test('the handheld radio sizes, and resizing around its middle on the same display', () => {
  const d = { x: 0, y: 0, width: 1920, height: 1080 };
  const h = size => layout.defaultBounds('radioHandheld', d, size).height;
  assert.ok(h('small') < h('medium') && h('medium') < h('large'));
  assert.strictEqual(h('medium'), Math.round(1080 * 0.62));
  assert.strictEqual(layout.defaultBounds('radioHandheld', { ...d, height: 2160, width: 3840 }).height, 900);   // as before
  const was = { x: 1500, y: 200, width: 279, height: 670 };
  const big = layout.resized(was, 'large', d);
  assert.strictEqual(big.height, Math.round(1080 * 0.8));
  assert.ok(Math.abs(big.y + big.height / 2 - (was.y + was.height / 2)) <= 1);
  assert.ok(big.x + big.width <= 1920 && big.y >= 0);   // kept on the display
  const edge = layout.resized({ x: 1700, y: 900, width: 279, height: 670 }, 'large', d);
  assert.ok(edge.x + edge.width <= 1920 && edge.y + edge.height <= 1080);
});

test('settings: call alerts on by default, radio size checked', () => {
  const config = require('../config');
  assert.strictEqual(config.withDefaults(null).callAlerts, true);
  assert.strictEqual(config.withDefaults({ callAlerts: false }).callAlerts, false);
  assert.strictEqual(config.withDefaults({ callAlerts: 'no' }).callAlerts, true);
  assert.strictEqual(config.withDefaults(null).radioSize, 'medium');
  assert.strictEqual(config.withDefaults({ radioSize: 'large' }).radioSize, 'large');
  assert.strictEqual(config.withDefaults({ radioSize: 'huge' }).radioSize, 'medium');
});

test('handheld radio: the corner grip keeps its shape and top left, and stays on the screen', () => {
  const d = { x: 0, y: 0, width: 1920, height: 1080 }, from = { x: 1500, y: 200, width: 250, height: 600 };
  const grown = layout.dragged(from, 0, 100, d);
  assert.deepStrictEqual([grown.x, grown.y, grown.height], [1500, 200, 650]);
  assert.strictEqual(grown.width, Math.round(650 * 300 / 720));
  assert.strictEqual(layout.dragged(from, 0, -2000, d).height, layout.HANDHELD_MIN);
  const big = layout.dragged(from, 0, 5000, d);
  assert.ok(big.y + big.height <= 1080 && big.x + big.width <= 1920);
  // partly off the bottom of the screen: starting the drag doesn't shrink it
  const low = { x: 100, y: 400, width: 375, height: 900 };
  assert.strictEqual(layout.dragged(low, 0, 1, d).height, 900);
  assert.ok(layout.dragged(low, 0, -200, d).height < 900);
  // a small one is narrower than 200 and still comes back after a restart
  const config = require('../config');
  const small = layout.dragged(from, 0, -2000, d);
  assert.deepStrictEqual(config.withDefaults({ bounds: { radioHandheld: small } }).bounds.radioHandheld, small);
});
