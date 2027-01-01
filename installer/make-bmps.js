/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The installer's pictures are kept as JPEGs (installer/art); NSIS only
   shows BMPs, so this writes those into installer/build before a build. */
const fs = require('fs');
const path = require('path');
const { Jimp } = require('jimp');

const ART = path.join(__dirname, 'art'), OUT = path.join(__dirname, 'build');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(ART).filter(n => n.endsWith('.jpg'))) {
    const img = await Jimp.read(path.join(ART, f));
    await img.write(path.join(OUT, f.replace(/\.jpg$/, '.bmp')));
  }
  console.log('installer pictures ready');
})().catch(e => { console.error(e); process.exit(1); });
