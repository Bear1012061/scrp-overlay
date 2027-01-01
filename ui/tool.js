/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The tablet's button beside the game's tools. Shows how many new orders
   are waiting to be accepted at the businesses you work at. */
const b = document.getElementById('b'), n = document.getElementById('n'), k = document.getElementById('k');
b.addEventListener('click', () => window.overlay.tool());
window.overlay.onTool(({ on, waiting, key }) => {
  k.textContent = key || '';
  k.classList.toggle('on', !!key);
  k.classList.toggle('long', String(key || '').length > 1);
  b.classList.toggle('on', !!on);
  const w = Number(waiting) || 0;
  n.textContent = w > 9 ? '9+' : String(w);
  n.classList.toggle('on', w > 0);
});
