/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { verifiedManifest } = require('../updater');
const [metadata, file, platform = 'win'] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(metadata, 'utf8').replace(/^\uFEFF/, ''));
// beta.json (a test version) is checked as one; latest.json as stable.
const manifest = verifiedManifest(data, platform, undefined, data && data.channel === 'beta' ? 'beta' : 'stable');
if (!manifest) throw Error('Invalid signature or manifest');
if (fs.statSync(file).size !== manifest.size ||
    crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== manifest.sha256) throw Error('File mismatch');
console.log('Verified signature and file', manifest.version, platform, manifest.sha256);
