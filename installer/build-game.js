/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
if (process.platform === 'win32') {
  const path = require('node:path');
  const fs = require('node:fs');
  const {execFileSync} = require('node:child_process');
  const net = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319');
  const meta = path.join(process.env.SystemRoot, 'System32/WinMetadata');
  fs.mkdirSync('installer/build', {recursive:true});
  execFileSync(path.join(net, 'csc.exe'), [
    '/nologo', '/optimize+', '/nowarn:0649', '/platform:x64', '/target:exe', '/out:'+path.resolve('installer/build/game.exe'),
    ...['System.Runtime.WindowsRuntime', 'System.Runtime', 'System.Runtime.InteropServices.WindowsRuntime']
      .map(n => '/r:' + path.join(net, n + '.dll')),
    ...['Foundation','Graphics','Storage'].map(n => '/r:' + path.join(meta, 'Windows.' + n + '.winmd')),
    path.resolve('installer/game.cs'),
  ], {stdio:'inherit'});
}
