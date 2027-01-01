/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Where the radio and the alert open before anyone has moved them, and
   converting areas to fractions of a display. The MDT and phone follow the
   game's own (erlc.js). The game runs full screen, so these use the whole
   display, not the work area. */

/* The handheld radio's height, as a share of the display's (Settings). */
const HANDHELD = { small: 0.46, medium: 0.62, large: 0.8 };

function defaultBounds(panel, display, size = 'medium') {
  const { x, y, width: W, height: H } = display;
  const r = Math.round;
  switch (panel) {
    case 'radio':
      return { x: x + W - 380, y: y + 40, width: 360, height: 560 };
    case 'radioHandheld': {   // the handheld look: a fixed 300 x 720 drawing, scaled to the display
      const h = r(Math.min(H, 1452) * (HANDHELD[size] || HANDHELD.medium)), w = r(h * 300 / 720);   // medium tops out at 900 px
      return { x: x + W - w - 40, y: y + r((H - h) / 2), width: w, height: h };
    }
    case 'toast': {
      const w = Math.min(460, W - 40);
      return { x: x + r((W - w) / 2), y: y + 24, width: w, height: 132 };
    }
    default:
      throw new Error('unknown panel ' + panel);
  }
}

/** The handheld radio at another size, around the same middle, kept on its display. */
function resized(bounds, size, display) {
  const r = Math.round;
  const { width, height } = defaultBounds('radioHandheld', display, size);
  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
  const x = Math.min(Math.max(r(cx - width / 2), display.x), display.x + display.width - width);
  const y = Math.min(Math.max(r(cy - height / 2), display.y), display.y + display.height - height);
  return { x, y, width, height };
}

/** The handheld radio while its corner grip is dragged: the top left stays,
    the shape stays 300 x 720, and it fits on its display. */
const HANDHELD_MIN = 300;
function dragged(start, dx, dy, display) {
  const r = Math.round;
  const want = start.height + (dy + dx * 720 / 300) / 2;   // down or right, either grows it
  const room = Math.min(display.y + display.height - start.y, (display.x + display.width - start.x) * 720 / 300);
  // never smaller than it was just for starting the drag partly off the screen
  const height = r(Math.max(HANDHELD_MIN, Math.min(want, Math.max(room, start.height), display.height)));
  return { x: start.x, y: start.y, width: r(height * 300 / 720), height };
}

/** Saved bounds if enough of them still shows on a connected display to grab
    (a radio tucked mostly off the edge stays there), else the default. */
function placed(panel, saved, displays, primary, size) {
  if (saved) {
    const shows = d => Math.min(saved.x + saved.width, d.x + d.width) - Math.max(saved.x, d.x) >= 60
      && Math.min(saved.y + saved.height, d.y + d.height) - Math.max(saved.y, d.y) >= 60;
    if (displays.some(shows)) return saved;
  }
  return defaultBounds(panel, primary, size);
}

/** An area as fractions of its display (what following the game compares). */
function relativeRect(bounds, display) {
  const clamp = v => Math.min(1, Math.max(0, v));
  const x0 = clamp((bounds.x - display.x) / display.width), y0 = clamp((bounds.y - display.y) / display.height);
  const x1 = clamp((bounds.x + bounds.width - display.x) / display.width), y1 = clamp((bounds.y + bounds.height - display.y) / display.height);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function toolBounds({ x, y, d }) {
  const size = d + 2 * Math.round(d * 0.14);
  return { x: Math.round(x - size / 2), y: Math.round(y - size / 2), width: size, height: size };
}

module.exports = { toolBounds, HANDHELD, HANDHELD_MIN, defaultBounds, resized, dragged, placed, relativeRect };
