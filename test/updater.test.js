/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { compareVersions, newest, channelOf, platformKey, readManifest, download } = require('../updater');

test('compareVersions orders by number, not text', () => {
  assert.strictEqual(compareVersions('1.2.10', '1.2.9'), 1);
  assert.strictEqual(compareVersions('0.2.0', '0.10.0'), -1);
  assert.strictEqual(compareVersions('0.2.0', '0.2.0'), 0);
  assert.strictEqual(compareVersions('1.0', '1.0.0'), 0);
});

const good = { version: '0.3.0', file: 'SCRP-Overlay-Setup-0.3.0.exe', size: 2e6, sha256: 'A'.repeat(64), notes: ['One', '', 'Two'] };

test('readManifest keeps a sane manifest and rejects the rest', () => {
  const m = readManifest(good);
  assert.deepStrictEqual(m, { version: '0.3.0', key: 'win', file: 'SCRP-Overlay-Setup-0.3.0.exe', size: 2e6, sha256: 'a'.repeat(64), notes: ['One', 'Two'] });
  assert.strictEqual(readManifest(null), null);
  assert.strictEqual(readManifest({ ...good, version: '0.3' }), null);
  assert.strictEqual(readManifest({ ...good, file: '../evil.exe' }), null);
  assert.strictEqual(readManifest({ ...good, file: 'SCRP-Overlay-Setup-0.3.0.exe.bat' }), null);
  assert.strictEqual(readManifest({ ...good, size: 10 }), null);
  assert.strictEqual(readManifest({ ...good, size: 1e9 }), null);
  assert.strictEqual(readManifest({ ...good, sha256: 'xyz' }), null);
  assert.strictEqual(readManifest({ ...good, notes: Array(30).fill('n') }).notes.length, 12);
});

test('test versions come before their release, and stable stays plain', () => {
  assert.strictEqual(compareVersions('0.3.7', '0.3.7-rc.1'), 1);
  assert.strictEqual(compareVersions('0.3.7-rc.1', '0.3.7-beta.2'), 1);
  assert.strictEqual(compareVersions('0.3.7-beta.10', '0.3.7-beta.9'), 1);
  assert.strictEqual(compareVersions('0.3.7-beta.1', '0.3.6'), 1);
  assert.strictEqual(compareVersions('0.3.7-beta.1', '0.3.7-beta.1'), 0);
  assert.strictEqual(channelOf('0.3.7-rc.2'), 'beta');
  assert.strictEqual(channelOf('0.3.7'), 'stable');
});

test('a test manifest only reads as a test one', () => {
  const beta = { ...good, version: '0.3.1-beta.2', file: 'SCRP-Overlay-Setup-0.3.1-beta.2.exe', channel: 'beta' };
  assert.strictEqual(readManifest(beta, 'win', 'beta').channel, 'beta');
  assert.strictEqual(readManifest(beta, 'win'), null, 'not as stable');
  assert.strictEqual(readManifest({ ...beta, channel: undefined }, 'win', 'beta'), null, 'must say it is a test one');
  assert.strictEqual(readManifest(good, 'win', 'beta'), null, 'a stable version is not a test one');
  assert.strictEqual(readManifest({ ...good, channel: 'beta' }), null);
  assert.strictEqual(readManifest(beta, 'win', 'nightly'), null);
  // Whichever is newer; with no test version out, stable.
  const s = readManifest(good), b = readManifest(beta, 'win', 'beta');
  assert.strictEqual(newest(s, b), b);
  assert.strictEqual(newest(s, null), s);
  assert.strictEqual(newest(readManifest({ ...good, version: '0.3.1', file: 'SCRP-Overlay-Setup-0.3.1.exe' }), b).version, '0.3.1');
});

test('readManifest picks the Mac or Linux file from platforms', () => {
  const sha = 'b'.repeat(64);
  const d = { ...good, platforms: {
    'mac-arm64': { file: 'SCRP-Overlay-0.3.0-mac-arm64.zip', size: 3e6, sha256: sha },
    linux: { file: 'SCRP-Overlay-0.3.0-linux-x86_64.AppImage', size: 4e6, sha256: sha },
    'mac-x64': { file: 'SCRP-Overlay-0.2.9-mac-x64.zip', size: 3e6, sha256: sha },
  } };
  assert.deepStrictEqual(readManifest(d, 'mac-arm64'), { version: '0.3.0', key: 'mac-arm64', file: 'SCRP-Overlay-0.3.0-mac-arm64.zip', size: 3e6, sha256: sha, notes: ['One', 'Two'] });
  assert.strictEqual(readManifest(d, 'linux').file, 'SCRP-Overlay-0.3.0-linux-x86_64.AppImage');
  assert.strictEqual(readManifest(d, 'mac-x64'), null);          // wrong version in the name
  assert.strictEqual(readManifest(good, 'linux'), null);         // an older latest.php: no platforms
  assert.strictEqual(readManifest(d, 'freebsd'), null);
  assert.strictEqual(readManifest({ ...d, platforms: { linux: { ...d.platforms.linux, file: '../x.AppImage' } } }, 'linux'), null);
});

test('platformKey', () => {
  assert.strictEqual(platformKey('win32', 'x64'), 'win');
  assert.strictEqual(platformKey('darwin', 'arm64'), 'mac-arm64');
  assert.strictEqual(platformKey('darwin', 'x64'), 'mac-x64');
  assert.strictEqual(platformKey('linux', 'x64'), 'linux');
  assert.strictEqual(platformKey('linux', 'arm64'), null);
});

// A fake fetch that hands the body over in a few chunks.
function fakeFetch(body, ok = true) {
  return async () => {
    const parts = [body.subarray(0, 3), body.subarray(3, 7), body.subarray(7)];
    return { ok, body: { getReader: () => ({ read: async () => (parts.length ? { done: false, value: parts.shift() } : { done: true }) }) } };
  };
}
function sink() {
  const s = { chunks: [], closed: false, write: c => { s.chunks.push(c); }, close: () => { s.closed = true; } };
  return s;
}

test('download writes the file, reports progress and checks size and SHA-256', async () => {
  const body = Buffer.from('hello installer!');
  const manifest = { size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex') };
  const out = sink();
  const seen = [];
  await download({ fetch: fakeFetch(body), url: 'x', manifest, out, progress: p => seen.push(p) });
  assert.ok(out.closed);
  assert.deepStrictEqual(Buffer.concat(out.chunks), body);
  assert.strictEqual(seen[seen.length - 1], 1);

  await assert.rejects(download({ fetch: fakeFetch(body), url: 'x', manifest: { ...manifest, sha256: '0'.repeat(64) }, out: sink() }), /bad_checksum/);
  await assert.rejects(download({ fetch: fakeFetch(body), url: 'x', manifest: { ...manifest, size: body.length + 5 }, out: sink() }), /incomplete/);
  await assert.rejects(download({ fetch: fakeFetch(body), url: 'x', manifest: { ...manifest, size: 4 }, out: sink() }), /too_big/);
  await assert.rejects(download({ fetch: fakeFetch(body, false), url: 'x', manifest, out: sink() }), /download_failed/);
});
