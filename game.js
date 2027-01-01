/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const { spawn } = require('node:child_process');
const detect = require('./detect');

// Windows wouldn't start game.exe, or it's gone. Antivirus does both.
function blocked() {
  return Object.assign(Error("game.exe, which lets the overlay see Roblox, is missing or blocked. Your antivirus may have removed it"), { blocked: true });
}

// One request at a time, including during calibration. An incomplete or
// unexpected reply invalidates the pipe, never reuse it for the next frame.
function captureClient(exe) {
  let child, queue = Promise.resolve(), stopped = false;
  function request(boxes, digit) {
    if (stopped) return null;
    let proc = child;
    // Node throws some start failures (antivirus, a damaged file) and emits others (no such file).
    try { proc ||= spawn(exe, [String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); }
    catch (e) { throw blocked(); }
    if (!child) {
      child = proc;
      proc.once('close', () => { if (child === proc) child = null; });
      proc.stdin.on('error', () => proc.kill());
    }
    const command = digit !== undefined ? 'key ' + digit : boxes.length ? boxes.map(b => [b.x, b.y, b.width, b.height].join(' ')).join(' ') : 'focus';
    const expected = boxes.length ? boxes.reduce((n, b) => n + b.width * b.height * 4, 0) : 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(), 6000);
      const header = Buffer.alloc(4);
      let body, offset = 0;
      function finish() {
        clearTimeout(timer);
        proc.stdout.off('data', read);
        proc.off('error', noStart);
        proc.off('close', closed);
      }
      const noStart = () => fail(proc.pid ? undefined : blocked());
      const closed = () => fail();
      function fail(error = Error('Roblox window capture unavailable')) {
        finish();
        if (child === proc) child = null;
        proc.kill();
        reject(error);
      }
      function read(chunk) {
        if (!body) {
          const count = chunk.copy(header, offset);
          offset += count;
          if (offset < 4) return;
          const size = header.readInt32LE();
          if (!size) { finish(); resolve(null); return; }
          if (size !== expected || size < 0 || size > 200000000) return fail();
          body = Buffer.allocUnsafe(size);
          offset = 0;
          chunk = chunk.subarray(count);
        }
        if (chunk.length > body.length - offset) return fail();
        offset += chunk.copy(body, offset);
        if (offset === body.length) { finish(); resolve(body); }
      }
      proc.once('error', noStart);
      proc.once('close', closed);
      proc.stdout.on('data', read);
      proc.stdin.write(command + '\n');
    });
  }
  return {
    read(boxes) {
      const task = queue.then(() => request(boxes));
      queue = task.catch(() => {});
      return task;
    },
    toolKey(digit) {
      if (typeof digit !== 'string' || !/^[0-9]$/.test(digit)) return Promise.reject(new Error('Invalid tool key'));
      const task = queue.then(() => request([], digit));
      queue = task.catch(() => {}); return task;
    },
    close() { stopped = true; child?.kill(); },
  };
}

function phoneWhite(buffer) {
  // Reject scenery, text and colored icons. SDR reports zero in byte four.
  const values = [];
  for (let i = 0; i < buffer.length; i += 4) {
    if (Math.min(buffer[i], buffer[i+1], buffer[i+2]) >= 235) values.push(buffer[i+3]);
  }
  if (values.length < buffer.length / 6 || !values.length) return null;
  values.sort((a, b) => a - b);
  return Math.min(4, Math.max(1, Math.round(values[values.length >> 1] / 2.5) / 20));
}

function plan(profiles, displays, patch) {
  const boxes = [], groups = [];
  for (const [name, profile] of Object.entries(profiles)) {
    const d = displays.get(profile.display);
    if (!d) continue;
    groups.push({ name, profile, start: boxes.length });
    for (const rect of profile.rects) boxes.push({
      x: d.x + Math.floor(d.width * rect.x), y: d.y + Math.floor(d.height * rect.y),
      width: Math.max(1, Math.floor(d.width * rect.w)), height: Math.max(1, Math.floor(d.height * rect.h)),
    });
  }
  if (patch) boxes.push(patch);
  function measure(data) {
    let offset = 0;
    const result = {};
    for (const { name, profile, start } of groups) {
      const sig = profile.rects.flatMap((_, i) => {
        const {width, height} = boxes[start+i];
        const bytes = data.subarray(offset, offset += width*height*4);
        return detect.signature(bytes, width, height, {x:0,y:0,w:1,h:1});
      });
      result[name] = detect.landmarkDifference(name, sig, profile.sig);
      if (name === 'phoneOpen') result.earpiece = detect.landmarkDifference(name, sig, profile.sig, true);
    }
    const phone = profiles.phoneOpen;
    // Brightness follows the phone bezel, not its changing app icons.
    const white = patch && phone && result.phoneOpen <= phone.threshold
      ? phoneWhite(data.subarray(offset)) : null;
    return { result, white };
  }
  return { boxes, measure };
}
module.exports = { captureClient, phoneWhite, plan };
