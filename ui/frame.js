/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The line-up frame: drag it over the game's MDT or phone screen. Moving and
   sizing happen in main (the window moves under the pointer, so the drag is
   measured in screen coordinates from where it started). */
const WHAT = {
  mdt: "Open the game's MDT (any page) and click Find it, or fit this to the dark blue screen inside the tablet's frame.",
  phone: "Open the game's phone on its home screen and click Find it, or fit this to the phone's light screen.",
};
const FOUND = 'Found it. Check the dashed boxes sit on the game\'s, then Save.';
// Roblox itself couldn't be seen, so trying again or moving the frame won't help.
const PROBLEMS = {
  blocked: "The overlay can't see Roblox: its game.exe is missing or blocked. Your antivirus may have removed it. Check its quarantine, then reinstall SCRP Overlay.",
  unavailable: "The overlay couldn't get a picture of Roblox. Restart Roblox and SCRP Overlay, then try again.",
  paused: 'The overlay couldn\'t see Roblox. Open Roblox, keep it on screen (not minimized), then click Find it.',
};
let device = null;

window.overlay.onFrame(f => {
  if (f.device) device = f.device;
  document.getElementById('what').textContent = f.found ? FOUND : PROBLEMS[f.problem] || (f.again ? "Couldn't find it. " : '') + (WHAT[device] || '');
  if (!f.guides) return;   // a Find it answer
  document.getElementById('head').textContent = 'Line up the ' + f.title;
  document.getElementById('guides').replaceChildren(...f.guides.map(g => {
    const d = document.createElement('div');
    d.className = 'g ' + g.kind;
    Object.assign(d.style, { left: g.x * 100 + '%', top: g.y * 100 + '%', width: g.w * 100 + '%' });
    if (g.square) d.style.aspectRatio = '1'; else d.style.height = g.h * 100 + '%';
    return d;
  }));
});

function drag(el, mode) {
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const sx = e.screenX, sy = e.screenY;
    window.overlay.frame('start');
    const move = m => window.overlay.frame('drag', mode, m.screenX - sx, m.screenY - sy);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
}
drag(document.getElementById('edge'), 'move');
drag(document.getElementById('card'), 'move');
drag(document.getElementById('corner'), 'resize');

document.addEventListener('keydown', e => {
  const step = e.shiftKey ? 10 : 1;
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (moves[e.key]) { e.preventDefault(); window.overlay.frame('nudge', 'move', ...moves[e.key]); }
  else if (e.key === '+' || e.key === '=') window.overlay.frame('nudge', 'resize', step, 0);
  else if (e.key === '-' || e.key === '_') window.overlay.frame('nudge', 'resize', -step, 0);
  else if (e.key === 'Enter') window.overlay.frame('done', true);
  else if (e.key === 'Escape') window.overlay.frame('done', false);
});
document.getElementById('save').addEventListener('click', () => window.overlay.frame('done', true));
document.getElementById('find').addEventListener('click', () => window.overlay.frame('find'));
document.getElementById('cancel').addEventListener('click', () => window.overlay.frame('done', false));
