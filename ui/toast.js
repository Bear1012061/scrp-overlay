/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The alert over the game: ALPR hits (click one to run its plate in
   Lookup, or open the MDT where there's no Lookup), a call from the CAD
   (click to open it in the CAD tab), or a short note from the app. It never
   takes focus from the game. */
const box = document.getElementById('box');
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const SHOW = 3;   // hits drawn in full; the rest are counted

function grid(rows) {
  const g = el('div', 'grid');
  for (const [k, v] of rows || []) g.append(el('span', '', k), el('b', '', v));
  return g;
}

function render(data) {
  box.replaceChildren();
  const cards = Array.isArray(data.cards) ? data.cards : [];
  const callCards = Array.isArray(data.calls) ? data.calls : [];
  box.className = cards.length ? 'alpr' : callCards.length ? 'calls' : '';
  if (cards.length) {
    for (const c of cards.slice(0, SHOW)) {
      const card = el('div', 'card');
      const hd = el('div', 'hd');
      hd.append(el('span', 'tag', 'ALPR'), el('span', 'plate', c.plate), el('span', 'why', c.why));
      card.append(hd, grid(c.rows));
      card.title = data.lookup ? 'Run ' + c.plate + ' in Lookup' : 'Open the MDT';
      card.addEventListener('click', () => window.overlay.toastOpen(data.lookup ? { plate: c.plate } : {}));
      box.append(card);
    }
    if (cards.length > SHOW) box.append(el('div', 'more', `+${cards.length - SHOW} more. Open the MDT to see them all.`));
  } else if (callCards.length) {
    for (const c of callCards.slice(0, SHOW)) {
      const card = el('div', 'card' + (c.tag === 'NEW P1' ? ' p1' : ''));
      const hd = el('div', 'hd');
      hd.append(el('span', 'tag', c.tag), el('span', 'title', c.title), el('span', 'why', c.why));
      card.append(hd, grid(c.rows));
      card.title = 'Open this call in the CAD tab';
      card.addEventListener('click', () => window.overlay.toastOpen({ call: c.id }));
      box.append(card);
    }
    if (callCards.length > SHOW) box.append(el('div', 'more', `+${callCards.length - SHOW} more in the CAD tab.`));
  } else {
    box.append(el('div', 'msg', data.message || ''));
  }
  requestAnimationFrame(() => window.overlay.toastHeight(box.offsetHeight + 8));
}

window.overlay.onToast(render);
