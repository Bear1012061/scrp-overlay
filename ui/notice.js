/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Phone cards dismiss without taking focus. History remains on the phone. */
const stack = document.getElementById('stack');
const NS = 'http://www.w3.org/2000/svg';
const MAX = 3, STAY_MS = 9000;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

const fit = () => requestAnimationFrame(() => window.overlay.noticeHeight(stack.children.length ? stack.offsetHeight : 0));

function remove(card) {
  if (card.classList.contains('out')) return;
  clearTimeout(card.timer);
  card.classList.add('out');
  card.addEventListener('animationend', () => { card.remove(); fit(); }, { once: true });
}
function arm(card) { clearTimeout(card.timer); card.timer = setTimeout(() => remove(card), STAY_MS); }

function add(n) {
  const spec = ICONS[n.app] || ICONS.profile;
  const card = el('div', 'n');
  card.dataset.key = n.key || '';
  const tile = el('span', 'tile');
  tile.style.background = `linear-gradient(160deg, ${spec.bg[0]}, ${spec.bg[1]})`;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', spec.d);
  svg.append(path);
  tile.append(svg);
  const txt = el('div', 'txt');
  const hd = el('div', 'hd');
  hd.append(el('span', '', 'SCRP · ' + (n.appName || '')), el('span', 'when', 'now'));
  txt.append(hd, el('div', 'title', n.title || ''));
  if (n.body) txt.append(el('div', 'body', n.body));
  // A staff card's Accept, or Update now: done from here, without opening anything.
  if (Array.isArray(n.actions) && n.actions.length) {
    const acts = el('div', 'acts');
    for (const [id, label] of n.actions) {
      const b = el('button', 'act', label);
      b.addEventListener('click', async e => {
        e.stopPropagation();
        clearTimeout(card.timer);
        acts.querySelectorAll('button').forEach(x => { x.disabled = true; });
        b.textContent = '…';
        const r = await window.overlay.noticeAction(n, id);
        const ok = r && r.success !== false && !r.error;
        card.done = true;   // goes on its own now, mouse over it or not
        acts.replaceChildren(el('span', ok ? 'done' : 'fail', ok ? (r && r.label) || 'Accepted' : r && r.error === 'bad_transition' ? 'Someone already took it' : "Didn't go through. Open the tablet"));
        card.timer = setTimeout(() => remove(card), ok ? (r && r.label ? 4000 : 1600) : 4000);
      });
      acts.append(b);
    }
    txt.append(acts);
  }
  const x = el('button', 'x', '×');
  x.title = 'Dismiss';
  x.addEventListener('click', e => { e.stopPropagation(); remove(card); });
  card.append(tile, txt, x);
  card.addEventListener('click', () => {
    window.overlay.noticeOpen(n);
    remove(card);
  });
  card.addEventListener('mouseenter', () => { if (!card.done) clearTimeout(card.timer); });
  card.addEventListener('mouseleave', () => { if (!card.done) arm(card); });

  // The same order or tip again (accepted, then ready): the new card replaces the old.
  for (const old of stack.children) if (n.key && old.dataset.key === n.key) old.remove();
  stack.append(card);
  while (stack.children.length > MAX) stack.firstElementChild.remove();
  arm(card);
  fit();
}

window.overlay.onNotice(add);
