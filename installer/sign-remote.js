/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Signs the release waiting on the server, from any terminal that has the
   signing key (a phone connected to your computer works):

     git pull && node installer/sign-remote.js

   It downloads the waiting latest.json (names, sizes and SHA-256 of the
   builds, no builds), shows what it is, signs it after your passphrase,
   checks the signatures against update-key.json, and sends them back. The
   server checks them again, and every file, before the release goes live. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const { readManifest, payload, verifiedManifest } = require('../updater');
const { password, privateFile } = require('./sign');
const URL_ = process.env.SCRP_SIGN_URL || 'https://civ.scrpmdt.com/overlay/sign.php';
const PLATFORMS = ['win', 'mac-arm64', 'mac-x64', 'linux'];

async function main() {
  const publicKey = require('../update-key.json').publicKey;
  const r = await fetch(URL_, { cache: 'no-store' });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw Error((d && d.error) || 'Nothing is waiting to be signed.');
  const channel = d.channel === 'beta' ? 'beta' : 'stable';
  const ms = PLATFORMS.map(p => readManifest(d, p, channel));
  if (ms.some(m => !m)) throw Error('The waiting release is not valid. Nothing signed.');
  console.log('Release ' + d.version + ' (' + channel + ')');
  for (const m of ms) console.log('  ' + m.file + '  ' + (m.size / 1e6).toFixed(1) + ' MB  ' + m.sha256.slice(0, 16) + '…');
  for (const n of ms[0].notes) console.log('  - ' + n);
  const key = crypto.createPrivateKey({ key: fs.readFileSync(privateFile), passphrase: await password('Signing passphrase (hidden): ') });
  d.signatures = {};
  for (const m of ms) d.signatures[m.key] = crypto.sign(null, payload(m), key).toString('base64');
  for (const p of PLATFORMS) if (!verifiedManifest(d, p, publicKey, channel)) throw Error('Signing key does not match the pinned public key. Nothing sent.');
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
main().catch(e => { console.error(e.message); process.exitCode = 1; });
