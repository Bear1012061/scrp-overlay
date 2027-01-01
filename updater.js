/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Updates: civ.scrpmdt.com/overlay/latest.php says which version is out
   ({version, file, size, sha256, notes, platforms}); download.php hands
   over the file.

   Two channels. Stable (latest.php) is for everyone. Test versions
   (latest.php?channel=beta), numbered like 0.3.7-beta.1 or 0.3.7-rc.1, are
   for people who turn them on in Settings; they get whichever of the two is
   newer, so with no test version out they just get stable. A test
   manifest's signature covers its channel, so it can't pass as stable. The app downloads it and checks its size and SHA-256
   against what latest.php said before using it (main.js puts it in place).

   Nothing here touches the network itself: `fetch` and the file writer are
   handed in, so the checks can be tested on their own. */

const crypto = require('crypto');

const STABLE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const TEST = /^\d{1,4}\.\d{1,4}\.\d{1,4}-(beta|rc)\.\d{1,3}$/;
const CHANNELS = ['stable', 'beta'];

/** stable or beta, from a version number. */
const channelOf = v => (TEST.test(String(v)) ? 'beta' : 'stable');

/**
 * 1 if a is newer than b, -1 if older, 0 if the same ("1.2.10" > "1.2.9").
 * A test version comes before its release: 0.3.7-beta.2 < 0.3.7-rc.1 < 0.3.7.
 */
function compareVersions(a, b) {
  const split = v => { const [core, pre = ''] = String(v).split('-'); return [core.split('.').map(n => parseInt(n, 10) || 0), pre]; };
  const [pa, ra] = split(a), [pb, rb] = split(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (ra === rb) return 0;
  if (!ra || !rb) return ra ? -1 : 1;
  const [la, na] = ra.split('.'), [lb, nb] = rb.split('.');
  if (la !== lb) return la > lb ? 1 : -1;   // beta before rc
  const d = (parseInt(na, 10) || 0) - (parseInt(nb, 10) || 0);
  return d ? (d > 0 ? 1 : -1) : 0;
}

/** The newer of two checked manifests (either may be null). */
const newest = (a, b) => (!a ? b : !b ? a : compareVersions(b.version, a.version) > 0 ? b : a);

/** Which download this copy updates from. */
function platformKey(platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return 'win';
  if (platform === 'darwin') return arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
  if (platform === 'linux' && arch === 'x64') return 'linux';
  return null;
}
const FILE_NAME = {
  win: v => 'SCRP-Overlay-Setup-' + v + '.exe',
  'mac-arm64': v => 'SCRP-Overlay-' + v + '-mac-arm64.zip',
  'mac-x64': v => 'SCRP-Overlay-' + v + '-mac-x64.zip',
  linux: v => 'SCRP-Overlay-' + v + '-linux-x86_64.AppImage',
};

/**
 * What latest.php said, checked; null if it doesn't make sense. The
 * Windows installer is at the top level; the Mac and Linux downloads
 * are under `platforms`. `key` picks which one this copy wants, `channel`
 * which list it came from: a stable one is a plain version, a test one is
 * marked "channel": "beta" and numbered like 0.3.7-beta.1.
 */
function readManifest(d, key = 'win', channel = 'stable') {
  if (!d || typeof d !== 'object' || !Object.hasOwn(FILE_NAME, key) || !CHANNELS.includes(channel)) return null;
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
  // A stable manifest reads (and is signed) exactly as before channels.
  return channel === 'stable' ? { version, key, file, size, sha256, notes } : { version, key, file, size, sha256, notes, channel };
}

/**
 * Downloads the installer through `fetch`, writing it with `out`
 * ({write(chunk), close()}), and reports progress (0 to 1). Resolves when
 * it's all there and matches; rejects with a short reason otherwise.
 */
async function download({ fetch, url, manifest, out, progress = () => {} }) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok || !res.body) throw new Error('download_failed');
  const hash = crypto.createHash('sha256');
  const reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > manifest.size) { await out.close(); throw new Error('too_big'); }
    hash.update(value);
    await out.write(value);
    progress(got / manifest.size);
  }
  await out.close();
  if (got !== manifest.size) throw new Error('incomplete');
  if (hash.digest('hex') !== manifest.sha256) throw new Error('bad_checksum');
}

// Only the normalized fields the app uses are signed. Pin trust in the
// installed copy, never in a key supplied by the download host.
function payload(manifest) {
  return Buffer.from('SCRP Overlay update v1\n' + JSON.stringify(manifest));
}

/* The keys updates may be signed with (update-key.json): any one will do. */
function trustedKeys() {
  const pin = require('./update-key.json');
  return pin.publicKeys || [pin.publicKey];
}

function verifiedManifest(data, platform, publicKey = trustedKeys(), channel = 'stable') {
  const manifest = readManifest(data, platform, channel);
  const signature = data?.signatures?.[platform];
  if (!manifest || typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return null;
  for (const pem of [].concat(publicKey || [])) {
    try {
      const key = crypto.createPublicKey(pem);
      if (key.asymmetricKeyType === 'ed25519' && crypto.verify(null, payload(manifest), key, Buffer.from(signature, 'base64'))) return manifest;
    } catch {}
  }
  return null;
}

module.exports = { payload, trustedKeys, verifiedManifest, compareVersions, newest, channelOf, platformKey, readManifest, download };
