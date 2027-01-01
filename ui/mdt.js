/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const root = document.documentElement.style;
const title = document.getElementById('title');
let failed = false, mode = 'site', siteTitle = 'SCRP MDT';

window.overlay.onLayout(l => {
  root.setProperty('--h', l.headerH + 'px');
  root.setProperty('--hole', (l.holeW || 0) + 'px');
  root.setProperty('--shift', (l.titleShift || 0) + 'px');
  setHdr(l.hdrBoost, l.captureHdr);
  document.getElementById('shade').style.opacity = l.shade < 1 ? (1 - l.shade).toFixed(2) : '0';
  if (l.look) { root.setProperty('--header', l.look.header); root.setProperty('--gold', l.look.gold); }
  document.body.classList.toggle('in-game', !!l.inGame);
  if (l.dept) document.getElementById('dept').textContent = l.dept + ' \u25BE';
  // The Lookup and CAD tabs draw their own pages here, and name the bar themselves.
  const was = mode;
  mode = l.mode === 'lookup' || l.mode === 'cad' ? l.mode : 'site';
  if (mode !== was || mode === 'lookup') window.lookupShow(mode === 'lookup');
  if (mode !== was || mode === 'cad') window.cadShow(mode === 'cad');
  if (mode === 'site') { title.textContent = siteTitle; title.classList.toggle('failed', failed); }
});

window.overlay.onPage(p => {
  failed = !!p.failed;
  // MDT pages name themselves "FCSO MDT Login — TEST" and the like; the bar keeps it short.
  siteTitle = failed ? "Couldn't load the MDT. Click to try again." : (p.loading && !p.title ? 'Loading…' : (p.title || 'SCRP MDT').split(/\s+[—|-]\s+/)[0]);
  if (mode === 'site') { title.textContent = siteTitle; title.classList.toggle('failed', failed); }
});

// An alert was clicked: a plate to run in Lookup, or a call to show in the CAD tab.
window.overlay.onGo(g => {
  if (g && g.plate) window.lookupRun(g.plate);
  else if (g && g.call) window.cadOpen(g.call);
});

document.getElementById('back').addEventListener('click', () => {
  if (mode === 'lookup') { if (!window.lookupBack()) window.overlay.mdt('close'); }
  else if (mode === 'cad') { if (!window.cadBack()) window.overlay.mdt('close'); }
  else window.overlay.mdt('back');
});
document.getElementById('close').addEventListener('click', () => window.overlay.mdt('close'));
document.getElementById('dept').addEventListener('click', () => window.overlay.mdt('department'));
title.addEventListener('click', () => { if (failed && mode === 'site') window.overlay.mdt('reload'); });
