/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const detect = require('../detect');
const root = path.join(__dirname, '..');

test('phone white updates on a changed game app and rejects an absent bezel', () => {
  const context = { Buffer, module: { exports: {} }, require: name => name === './detect' ? {
    signature: bytes => [bytes[0]], landmarkDifference: (_name, live, saved) => Math.abs(live[0] - saved[0]),
  } : require(name) };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'game.js'), 'utf8'), context);
  const profile = sig => ({ display: '1', rects: [{ x: 0, y: 0, w: 1, h: 1 }], sig: [sig], threshold: 10 });
  const plan = context.module.exports.plan({ phoneOpen: profile(10), phoneHome: profile(200) },
    new Map([['1', { x: 0, y: 0, width: 1, height: 1 }]]), { x: 0, y: 0, width: 1, height: 1 });
  const result = plan.measure(Buffer.from([10,10,10,0, 20,20,20,0, 255,255,255,125]));
  assert.equal(result.white, 2.5);
  assert.ok(result.result.phoneHome > 10);
  assert.equal(plan.measure(Buffer.from([90,90,90,0,20,20,20,0,255,255,255,125])).white, null);
});

test('screenshot focus pauses and resumes the same phone app and MDT mode only after matching', () => {
  const source = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const functions = ['pauseGame', 'onReadings'].map((name, i) => {
    const start = source.indexOf('function ' + name + '(');
    const end = source.indexOf(i ? '\nfunction overHome' : '\nasync function pollGame', start);
    return source.slice(start, end);
  }).join('\n');
  const ctx = { Map, Date, Number, detect, clearTimeout() {},
    config: { DEVICES: ['mdt','phone'], LANDMARK_NAMES: ['mdtOpen','phoneOpen'] },
    settings: { follow: true, screenshots: true, learned: { mdtOpen: { threshold: 10 }, phoneOpen: { threshold: 10, rects: [] } } },
    devices: { phone: { inGame: true, app: 'chats', mode: 'site' }, mdt: { inGame: true, mode: 'lookup' } },
    pausedDevices: new Map(), diff: {}, latches: {}, watchState: 'ok', phoneDrag: null, movedPhone: null,
    lining: null, watchTimeout: null, lastStateSent: 0, visible: new Set(['phone','mdt']), restored: [],
    newLatch: () => new detect.Latch(3,2), registerHotkeys() {}, updateTabs() {}, sendState() {}, overHome: () => false,
    isOpen(name) { return ctx.visible.has(name); },
    hideDevice(name) { ctx.visible.delete(name); },
    inGame(name) { return ctx.latches[name === 'phone' ? 'phoneOpen' : 'mdtOpen'].open; },
    showDevice(name, mode) { ctx.restored.push([name,mode]); }, onGame() {},
  };
  vm.createContext(ctx); vm.runInContext(functions, ctx);
  ctx.pauseGame('paused'); assert.equal(ctx.visible.size,0);
  ctx.onReadings({ phoneOpen: 0, mdtOpen: 0 }); assert.equal(ctx.restored.length,0);
  ctx.onReadings({ phoneOpen: 0, mdtOpen: 0 });
  assert.deepEqual(ctx.restored, [['mdt','lookup'],['phone','site']]);
  assert.equal(ctx.devices.phone.app,'chats');
  ctx.restored.length=0; ctx.visible.add('phone'); ctx.pauseGame('paused');
  for(let i=0;i<3;i++)ctx.onReadings({phoneOpen:255,mdtOpen:255});
  assert.equal(ctx.pausedDevices.size,0); assert.equal(ctx.restored.length,0);
});

test('capture-confirmed HDR works when Chromium reports standard dynamic range', async () => {
  let requests=0;
  const context={matchMedia:()=>({matches:false,addEventListener(){}}),navigator:{gpu:{requestAdapter:async()=>{requests++;return null;}}},console:{error(){}}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'ui/hdr.js'),'utf8'),context);
  await context.setHdr(2.5); assert.equal(requests,0);
  await context.setHdr(2.5,true); assert.equal(requests,1);
  await context.setHdr(1,true); assert.equal(requests,1);
});
