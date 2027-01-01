/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { captureClient } = require('../game');

const box = [{ x: 0, y: 0, width: 1, height: 1 }];

test('a capture helper that is gone or will not start is reported as blocked, every time', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scrp-game-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const damaged = path.join(dir, 'damaged.exe');
  fs.writeFileSync(damaged, 'not a program');
  for (const exe of [path.join(dir, 'gone.exe'), damaged]) {
    const client = captureClient(exe);
    // The app keeps asking, so a second request has to say the same.
    for (let i = 0; i < 2; i++) await assert.rejects(client.read(box), e => e.blocked === true && /antivirus/.test(e.message));
    client.close();
  }
});

test('a helper that starts and then quits is not called blocked', async () => {
  // Node given a process id as its script: starts, then exits.
  const client = captureClient(process.execPath);
  await assert.rejects(client.read(box), e => !e.blocked && /unavailable/.test(e.message));
  client.close();
});

test('lining up says when Roblox could not be seen, not just that nothing was found', () => {
  let onFrame;
  const els = {};
  const document = {
    getElementById: id => els[id] ||= { addEventListener() {}, replaceChildren() {} },
    addEventListener() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../ui/frame.js'), 'utf8'),
    { document, window: { overlay: { onFrame: f => { onFrame = f; }, frame() {} } } });
  const says = f => { onFrame(f); return els.what.textContent; };
  assert.match(says({ device: 'mdt', found: false, problem: 'blocked', again: true }), /antivirus/);
  assert.match(says({ found: false, problem: 'paused', again: true }), /Open Roblox/);
  assert.match(says({ found: false, again: true }), /^Couldn't find it\. Open the game's MDT/);
  assert.match(says({ found: true }), /^Found it/);
});
