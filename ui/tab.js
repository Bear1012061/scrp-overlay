/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const device = new URLSearchParams(location.search).get('device');
const tab = document.getElementById('tab');
tab.className = device === 'lookup' || device === 'cad' ? 'mdt ' + device : device;   // Lookup and CAD: more buttons in the MDT rail
tab.setAttribute('aria-label', device === 'cad' ? 'CAD' : device === 'lookup' ? 'Lookup' : 'SCRP');
tab.addEventListener('click', () => window.overlay.tab(device));
const root = document.documentElement.style;
window.overlay.onActive(({ on, look, dots, status, hdrBoost, captureHdr }) => {
  setHdr(hdrBoost, captureHdr);
  tab.classList.toggle('active', !!on);
  drawDot(dots);
  drawStatus(status);
  if (device !== 'phone' && look) for (const [k, v] of Object.entries({ rail: look.rail, edge: look.edge, active: look.active, 'active-edge': look.activeEdge })) root.setProperty('--' + k, v);
});

/* CAD: a small light in the colour of my status (the CAD tab's colours),
   so it shows at a glance with the tab closed. */
const STATUS_TONE = { Available: 'green', Enroute: 'blue', Arrived: 'blue', Busy: 'amber', 'Traffic Stop': 'orange', Unavailable: 'red' };
const pip = document.createElement('span');
pip.className = 'pip';
tab.append(pip);
function drawStatus(s) {
  pip.className = 'pip' + (device === 'cad' && STATUS_TONE[s] ? ' on ' + STATUS_TONE[s] : '');
}

// The phone's SCRP app: a red dot with how many things are new inside. CAD: calls I haven't looked at.
const dot = document.createElement('span');
dot.className = 'dot';
tab.append(dot);
function drawDot(n) {
  n = Number(n) || 0;
  dot.textContent = n > 9 ? '9+' : String(n);
  dot.classList.toggle('on', n > 0 && (device === 'phone' || device === 'cad'));
}
window.overlay.onDots(drawDot);
