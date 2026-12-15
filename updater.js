'use strict';
/* Updates: civ.scrpmdt.com/overlay/latest.php says which version is out
   ({version, file, size, sha256, notes, platforms}); download.php hands
   over the file. The app downloads it and checks its size and SHA-256
   against what latest.php said before using it (main.js puts it in place).

   Nothing here touches the network itself: `fetch` and the file writer are
   handed in, so the checks can be tested on their own. */

const crypto = require('crypto');

/** 1 if a is newer than b, -1 if older, 0 if the same ("1.2.10" > "1.2.9"). */
function compareVersions(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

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
 * are under `platforms`. `key` picks which one this copy wants.
 */
function readManifest(d, key = 'win') {
  if (!d || typeof d !== 'object' || !Object.hasOwn(FILE_NAME, key)) return null;
  const version = String(d.version || '');
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) return null;
  const f = key === 'win' ? d : (d.platforms && typeof d.platforms === 'object' ? d.platforms[key] : null);
  if (!f || typeof f !== 'object') return null;
  const file = String(f.file || '');
  const size = Number(f.size);
  const sha256 = String(f.sha256 || '').toLowerCase();
  if (file !== FILE_NAME[key](version)) return null;
  if (!Number.isInteger(size) || size < 1e6 || size > 600e6) return null;
  if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
  const notes = (Array.isArray(d.notes) ? d.notes : []).map(n => String(n).slice(0, 200)).filter(Boolean).slice(0, 12);
  return { version, key, file, size, sha256, notes };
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

function verifiedManifest(data, platform, publicKey = require('./update-key.json').publicKey) {
  try {
    const manifest = readManifest(data, platform);
    const signature = data?.signatures?.[platform];
    if (!manifest || !publicKey || typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return null;
    const key = crypto.createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519') return null;
    return crypto.verify(null, payload(manifest), key, Buffer.from(signature, 'base64')) ? manifest : null;
  } catch { return null; }
}

module.exports = { payload, verifiedManifest, compareVersions, platformKey, readManifest, download };
