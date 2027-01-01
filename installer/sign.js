/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const { readManifest, verifiedManifest, payload, channelOf } = require('../updater');
const root = path.resolve(__dirname, '..');
const pin = path.join(root, 'update-key.json');
const privateDir = path.join(os.homedir(), '.scrp-signing');
const privateFile = path.join(privateDir, 'overlay.pem');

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

/* latest.json is a stable release, beta.json a test one (make-release.js
   names it after the version). */
const manifestName = version => (channelOf(version) === 'beta' ? 'beta.json' : 'latest.json');

function signRelease(dir, key, publicKey, name = 'latest.json') {
  const filename = path.join(dir, name);
  const channel = name === 'beta.json' ? 'beta' : 'stable';
  const d = JSON.parse(fs.readFileSync(filename, 'utf8'));
  d.signatures = {};
  if (d.platforms?.win && ['file','size','sha256'].some(k => d.platforms.win[k] !== d[k])) throw Error('Conflicting Windows metadata');
  for (const platform of new Set(['win', ...Object.keys(d.platforms || {})])) {
    const m = readManifest(d, platform, channel);
    if (!m) throw Error('Invalid ' + channel + ' release for ' + platform);
    const bytes = fs.readFileSync(path.join(dir, m.file));
    if (bytes.length !== m.size || crypto.createHash('sha256').update(bytes).digest('hex') !== m.sha256) {
      throw Error('File mismatch for ' + platform);
    }
    d.signatures[platform] = crypto.sign(null, payload(m), key).toString('base64');
    if (!verifiedManifest(d, platform, publicKey, channel)) throw Error('Signing key does not match the pinned public key.');
  }
  fs.writeFileSync(filename + '.new', JSON.stringify(d, null, 2) + '\n', { flag: 'wx' });
  fs.renameSync(filename + '.new', filename);
  return d;
}

async function main() {
  const publicKey = require('../update-key.json').publicKey;
  if (process.argv[2] === 'init') {
    if (publicKey || fs.existsSync(privateFile)) throw Error('Key already configured. Refusing to replace it.');
    const passphrase = await password('New signing passphrase (at least 16 characters, hidden): ');
    if (passphrase.length < 16 || passphrase !== await password('Confirm passphrase: ')) throw Error('Check length and confirmation.');
    const keys = crypto.generateKeyPairSync('ed25519');
    fs.mkdirSync(privateDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(privateFile, keys.privateKey.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase }), { flag: 'wx', mode: 0o600 });
    fs.writeFileSync(pin, JSON.stringify({ publicKey: keys.publicKey.export({ format: 'pem', type: 'spki' }) }, null, 2) + '\n');
    console.log('Back up the encrypted key offline from ' + privateFile + '. Only update-key.json belongs in Git.');
  } else if (process.argv[2] === 'sign' && publicKey) {
    const key = crypto.createPrivateKey({ key: fs.readFileSync(privateFile), passphrase: await password('Signing passphrase (hidden): ') });
    const name = manifestName(require('../package.json').version);
    const release = signRelease(path.join(root, 'dist', 'release'), key, publicKey, name);
    console.log('Signed and verified', release.version, '(' + name + ')', Object.keys(release.signatures).join(', '));
  } else throw Error('Run npm run sign:setup before building.');
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { signRelease, manifestName, password, privateFile };
