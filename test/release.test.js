/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { signRelease, manifestName } = require('../installer/sign');
const { verifiedManifest } = require('../updater');
const { phoneWhite, plan } = require('../game');
const detect = require('../detect');

test('signed updates bind the platform, metadata and actual file', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scrp-test-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const bytes = Buffer.alloc(1000000, 3);
  const manifest = {version:'1.0.0', file:'SCRP-Overlay-Setup-1.0.0.exe', size:bytes.length,
    sha256:crypto.createHash('sha256').update(bytes).digest('hex'), notes:['release']};
  const installer = path.join(dir,manifest.file);
  fs.writeFileSync(installer, bytes);
  fs.writeFileSync(path.join(dir,'latest.json'), JSON.stringify(manifest));
  const keys = crypto.generateKeyPairSync('ed25519');
  const pem = pair => pair.publicKey.export({format:'pem',type:'spki'});
  const key = pem(keys);
  assert.equal(verifiedManifest(manifest,'win',key),null);
  const signed = signRelease(dir,keys.privateKey,key);
  assert.equal(verifiedManifest(signed,'win',key).file, manifest.file);
  for (const changes of [{notes:['modified']},{size:1100000},{sha256:'0'.repeat(64)},{signatures:{}},
    {version:'1.0.1',file:'SCRP-Overlay-Setup-1.0.1.exe'}])
    assert.equal(verifiedManifest({...signed,...changes},'win',key),null);
  assert.equal(verifiedManifest(signed,'linux',key),null);
  assert.equal(verifiedManifest(signed,'win',pem(crypto.generateKeyPairSync('ed25519'))),null);
  // Any one of the trusted keys will do; none of them, or junk, won't.
  const other = pem(crypto.generateKeyPairSync('ed25519'));
  assert.equal(verifiedManifest(signed,'win',[other,key]).file, manifest.file);
  assert.equal(verifiedManifest(signed,'win',[key,other]).file, manifest.file);
  assert.equal(verifiedManifest(signed,'win',[other]),null);
  assert.equal(verifiedManifest(signed,'win',['not a key',key]).file, manifest.file);
  assert.equal(verifiedManifest(signed,'win',[]),null);
  bytes[0]++;
  fs.writeFileSync(installer,bytes);
  assert.throws(() => signRelease(dir,keys.privateKey,key), /mismatch/);
});

test('a test release is signed as one, and its signature is no good as stable', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scrp-test-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const bytes = Buffer.alloc(1000000, 5);
  const manifest = {version:'1.0.1-beta.1', channel:'beta', file:'SCRP-Overlay-Setup-1.0.1-beta.1.exe', size:bytes.length,
    sha256:crypto.createHash('sha256').update(bytes).digest('hex'), notes:['test']};
  fs.writeFileSync(path.join(dir,manifest.file), bytes);
  fs.writeFileSync(path.join(dir,'beta.json'), JSON.stringify(manifest));
  const keys = crypto.generateKeyPairSync('ed25519');
  const key = keys.publicKey.export({format:'pem',type:'spki'});
  assert.equal(manifestName('1.0.1-beta.1'), 'beta.json');
  assert.equal(manifestName('1.0.1'), 'latest.json');
  const signed = signRelease(dir,keys.privateKey,key,'beta.json');
  assert.equal(verifiedManifest(signed,'win',key,'beta').version,'1.0.1-beta.1');
  assert.equal(verifiedManifest(signed,'win',key),null);
  // Relabelled as stable with the same signature: refused.
  const asStable = {...signed, version:'1.0.1', file:'SCRP-Overlay-Setup-1.0.1.exe'};
  delete asStable.channel;
  assert.equal(verifiedManifest(asStable,'win',key),null);
  assert.throws(() => signRelease(dir,keys.privateKey,key,'latest.json'));
});

test('phone white respects SDR, rejects dark patches and limits HDR', () => {
  const patch = light => Buffer.from([255,255,255,light]);
  assert.equal(phoneWhite(patch(0)),1);
  assert.equal(phoneWhite(patch(50)),1);
  assert.equal(phoneWhite(patch(125)),2.5);
  assert.equal(phoneWhite(patch(250)),4);
  assert.equal(phoneWhite(Buffer.from([0,0,255,250])),null);
});
test('window samples reproduce calibrated grids with a negative monitor origin', () => {
  const width=128, height=72, data=crypto.randomBytes(width*height*4);
  const rects=[{x:.25,y:.25,w:.5,h:.5}];
  const sig=detect.signatureOf(data,width,height,rects);
  const p=plan({mdtOpen:{rects,sig,display:'a'}},new Map([['a',{x:-128,y:0,width,height}]]));
  assert.deepEqual(p.boxes,[{x:-96,y:18,width:64,height:36}]);
  const rows=Array.from({length:36},(_,i)=>data.subarray(((18+i)*128+32)*4,((18+i)*128+96)*4));
  assert.equal(p.measure(Buffer.concat(rows)).result.mdtOpen,0);
});

test('sign-remote.js signs exactly what the app checks, with the app\'s key', () => {
  const remote = require('../installer/sign-remote');
  const updater = require('../updater');
  assert.strictEqual(remote.PUBLIC_KEY, require('../update-key.json').publicKey);
  const d = { version: '1.2.3', file: 'SCRP-Overlay-Setup-1.2.3.exe', size: 2e6, sha256: 'a'.repeat(64), notes: ['One', '', 'x'.repeat(300)],
    platforms: { 'mac-arm64': { file: 'SCRP-Overlay-1.2.3-mac-arm64.zip', size: 3e6, sha256: 'b'.repeat(64) }, 'mac-x64': { file: 'SCRP-Overlay-1.2.3-mac-x64.zip', size: 3e6, sha256: 'c'.repeat(64) }, linux: { file: 'SCRP-Overlay-1.2.3-linux-x86_64.AppImage', size: 3e6, sha256: 'd'.repeat(64) } } };
  const beta = { ...d, version: '1.2.3-beta.1', channel: 'beta', file: 'SCRP-Overlay-Setup-1.2.3-beta.1.exe', platforms: {} };
  for (const [m, ch, keys] of [[d, 'stable', ['win', 'mac-arm64', 'mac-x64', 'linux']], [beta, 'beta', ['win']], [{ ...d, size: 5 }, 'stable', ['win']], [d, 'beta', ['win']]]) {
    for (const k of keys) {
      assert.deepStrictEqual(remote.readManifest(m, k, ch), updater.readManifest(m, k, ch), k + ' ' + ch);
      const r = remote.readManifest(m, k, ch);
      if (r) assert.ok(remote.payload(r).equals(updater.payload(r)));
    }
  }
});
