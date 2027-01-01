/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Signs the overlay release waiting on the server. One file, nothing to
   install but Node 18 or newer, so it runs from a phone's terminal too:

     curl -fsSLO https://raw.githubusercontent.com/Bear1012061/scrp-overlay/main/installer/sign-remote.js
     node sign-remote.js [path to overlay.pem]

   The key defaults to ~/.scrp-signing/overlay.pem. It downloads the waiting
   latest.json (names, sizes and SHA-256 of the builds, not the builds),
   shows what it is, signs it after your passphrase, checks the signatures
   against the app's pinned public key below, and sends them back. The
   server checks them again, and every file, before the release goes live.
   The checks are updater.js's own (test/release.test.js keeps them equal). */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const URL_ = process.env.SCRP_SIGN_URL || 'https://civ.scrpmdt.com/overlay/sign.php';
const PUBLIC_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA6utVzFr0W+DOzbrg12YdoDXTOiSJrYmbYwDCmy3MtFU=\n-----END PUBLIC KEY-----\n";   // update-key.json
const PLATFORMS = ['win', 'mac-arm64', 'mac-x64', 'linux'];
const STABLE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const TEST = /^\d{1,4}\.\d{1,4}\.\d{1,4}-(beta|rc)\.\d{1,3}$/;
const FILE_NAME = {
  win: v => 'SCRP-Overlay-Setup-' + v + '.exe',
  'mac-arm64': v => 'SCRP-Overlay-' + v + '-mac-arm64.zip',
  'mac-x64': v => 'SCRP-Overlay-' + v + '-mac-x64.zip',
  linux: v => 'SCRP-Overlay-' + v + '-linux-x86_64.AppImage',
};

function readManifest(d, key, channel) {
  if (!d || typeof d !== 'object' || !Object.hasOwn(FILE_NAME, key)) return null;
  const version = String(d.version || '');
  if (channel === 'stable' ? !STABLE.test(version) || d.channel !== undefined : !TEST.test(version) || d.channel !== 'beta') return null;
  const f = key === 'win' ? d : (d.platforms && typeof d.platforms === 'object' ? d.platforms[key] : null);
  if (!f || typeof f !== 'object') return null;
  const file = String(f.file || '');
  const size = Number(f.size);
  const sha256 = String(f.sha256 || '').toLowerCase();
  if (file !== FILE_NAME[key](version)) return null;
  if (!Number.isInteger(size) || size < 1e6 || size > 600e6) return null;
  if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
  const notes = (Array.isArray(d.notes) ? d.notes : []).map(n => String(n).slice(0, 200)).filter(Boolean).slice(0, 12);
  return channel === 'stable' ? { version, key, file, size, sha256, notes } : { version, key, file, size, sha256, notes, channel };
}
const payload = m => Buffer.from('SCRP Overlay update v1\n' + JSON.stringify(m));

function password(prompt) {
  const input = process.stdin;
  if (!input.isTTY) throw Error('Use an interactive terminal. Never paste the signing password into chat.');
  readline.emitKeypressEvents(input);
  input.setRawMode(true);
  input.resume();
  process.stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let value = '';
    function press(text, key) {
      if (key.name === 'return' || key.name === 'enter' || (key.ctrl && key.name === 'c')) {
        input.removeListener('keypress', press);
        input.setRawMode(false);
        input.pause();
        process.stdout.write('\n');
        if (key.ctrl) reject(Error('Cancelled'));
        else resolve(value);
      } else if (key.name === 'backspace') value = value.slice(0, -1);
      else if (text && !key.ctrl && !key.meta && !/[\x00-\x1f]/.test(text)) value += text;
    }
    input.on('keypress', press);
  });
}

async function main() {
  const keyFile = process.argv[2] || path.join(os.homedir(), '.scrp-signing', 'overlay.pem');
  if (!fs.existsSync(keyFile)) throw Error('No signing key at ' + keyFile + '. Give its path: node sign-remote.js /path/to/overlay.pem');
  const r = await fetch(URL_, { cache: 'no-store' });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw Error((d && d.error) || 'Nothing is waiting to be signed.');
  const channel = d.channel === 'beta' ? 'beta' : 'stable';
  const ms = PLATFORMS.map(p => readManifest(d, p, channel));
  if (ms.some(m => !m)) throw Error('The waiting release is not valid. Nothing signed.');
  console.log('Release ' + d.version + ' (' + channel + ')');
  for (const m of ms) console.log('  ' + m.file + '  ' + (m.size / 1e6).toFixed(1) + ' MB  ' + m.sha256.slice(0, 16) + '…');
  for (const n of ms[0].notes) console.log('  - ' + n);
  const key = crypto.createPrivateKey({ key: fs.readFileSync(keyFile), passphrase: await password('Signing passphrase (hidden): ') });
  const pub = crypto.createPublicKey(PUBLIC_KEY);
  d.signatures = {};
  for (const m of ms) {
    const sig = crypto.sign(null, payload(m), key);
    if (!crypto.verify(null, payload(m), pub, sig)) throw Error('That key is not the one the app trusts. Nothing sent.');
    d.signatures[m.key] = sig.toString('base64');
  }
  const sent = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
  const reply = await sent.json().catch(() => ({}));
  if (!sent.ok) throw Error(reply.error || 'The server did not take it (' + sent.status + ').');
  console.log(reply.message || 'Sent.');
  for (let i = 0; i < 30; i++) {   // the server checks it within a minute or two
    await new Promise(res => setTimeout(res, 10000));
    const s = await fetch(URL_ + '?status', { cache: 'no-store' }).then(x => x.json()).catch(() => ({}));
    if (s.version === d.version && s.status === 'live') return console.log(d.version + ' is live.');
    if (s.version === d.version && s.status === 'rejected') throw Error('The server rejected it: ' + s.reason);
  }
  console.log('Not live yet. Check again later: ' + URL_ + '?status');
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { readManifest, payload, PUBLIC_KEY };
