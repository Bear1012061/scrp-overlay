/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Following the game: is its MDT open, is its phone open, is the phone on
   its home screen?

   Nothing here touches Roblox. The app takes a small screenshot of the
   display (the same way OBS display capture does), shrinks each landmark
   (erlc.js: parts of the game's UI that don't change from page to page) to
   a 32x18 grey grid, and compares it with the grid learned when the player
   lined things up. Close enough means it's there.

   Device checks use normalized correlation. Older tool bar profiles
   use mean absolute pixel difference. */

const GRID_W = 32, GRID_H = 18;
const DEFAULT_THRESHOLD = 18;

/**
 * The grey grid for part of a BGRA bitmap (what nativeImage.toBitmap() gives
 * on Windows), or RGBA (a canvas's pixels) with rgba set. rect is fractions
 * of the bitmap: {x, y, w, h}.
 */
function signature(bitmap, width, height, rect, rgba = false) {
  const kr = rgba ? 0 : 2, kb = rgba ? 2 : 0;
  const x0 = Math.floor(rect.x * width), y0 = Math.floor(rect.y * height);
  const rw = Math.max(1, Math.floor(rect.w * width)), rh = Math.max(1, Math.floor(rect.h * height));
  const sig = new Array(GRID_W * GRID_H).fill(0);
  for (let gy = 0; gy < GRID_H; gy++) {
    const ya = y0 + Math.floor(gy * rh / GRID_H), yb = Math.max(ya + 1, y0 + Math.floor((gy + 1) * rh / GRID_H));
    for (let gx = 0; gx < GRID_W; gx++) {
      const xa = x0 + Math.floor(gx * rw / GRID_W), xb = Math.max(xa + 1, x0 + Math.floor((gx + 1) * rw / GRID_W));
      let sum = 0, n = 0;
      for (let y = ya; y < yb && y < height; y++) {
        for (let x = xa; x < xb && x < width; x++) {
          const i = (y * width + x) * 4;
          sum += 0.114 * bitmap[i + kb] + 0.587 * bitmap[i + 1] + 0.299 * bitmap[i + kr];
          n++;
        }
      }
      sig[gy * GRID_W + gx] = n ? Math.round(sum / n) : 0;
    }
  }
  return sig;
}

/** One grid per area, end to end. */
function signatureOf(bitmap, width, height, rects) {
  return [].concat(...rects.map(r => signature(bitmap, width, height, r)));
}

// A run of grey circles alone can be scenery. Require the bright digits
// against dark badge backgrounds before trusting a saved toolbar position.
function hasToolDigits(sig) {
  const n = GRID_W * GRID_H;
  if (sig?.length !== 3 * n) return false;
  let badges = 0;
  for (let i = 0; i < sig.length; i += n) {
    const values = sig.slice(i, i + n).sort((a, b) => a - b);
    const dark = values[Math.floor(n * 0.1)], light = values[Math.floor(n * 0.9)];
    if (light - dark >= 20 && light >= dark * 1.6) badges++;
  }
  return badges >= 2;
}

// Compare the shape of the status icons or phone bezel independently of exposure.
// A flat background with the same mean brightness is never evidence of a device.
function landmarkDifference(name, live, saved, omitHome = false) {
  // Three number badges. One may be obscured or change on selection.
  // Old profiles with two grey patches keep their original comparison.
  const cells = GRID_W * GRID_H;
  if (name === 'hotbar' && saved?.length === 3 * cells) {
    if (live.length !== saved.length) return 255;
    return [0, cells, 2 * cells].map(i => gridDifference(live, saved, i)).sort((a, b) => a - b)[1];
  }
  if (!['mdtOpen', 'phoneOpen', 'phoneHome'].includes(name)) return difference(live, saved);
  const n = GRID_W * GRID_H;
  if (!saved || live.length !== saved.length || live.length < n || live.length % n) return 255;
  let score = 0;
  // Hover changes the Home button. A matching earpiece alone
  // can confirm an already open phone while the pointer covers that button.
  // Older MDT profiles include a blank rail patch. It overlaps tooltips and
  // adds no useful detail. Only use the first grid for those profiles.
  const end = name === 'mdtOpen' ? n : live.length;
  const begin = omitHome && name === 'phoneOpen' && end === 2 * n ? n : 0;
  for (let start = begin; start < end; start += n) {
    score = Math.max(score, gridDifference(live, saved, start));
  }
  return score;
}

// Only relax an already-open phone while the cursor covers Home.
// Older profiles have no earpiece, so require the app grid instead.
function phoneReading(score, hovering, count, earpiece, grid) {
  if (!hovering) return score;
  const alternate = count === 2 ? earpiece : grid;
  return Number.isFinite(alternate) ? Math.min(score, alternate) : score;
}

function gridDifference(live, saved, start) {
  const n = GRID_W * GRID_H;
  let x = 0, y = 0, xx = 0, yy = 0, xy = 0;
  for (let i = start; i < start + n; i++) {
    const a = live[i], b = saved[i];
    x += a; y += b; xx += a*a; yy += b*b; xy += a*b;
  }
  const vx = xx - x*x/n, vy = yy - y*y/n;
  if (Math.min(vx, vy) < n * 4) return 255;
  const correlation = (xy - x*y/n) / Math.sqrt(vx * vy);
  if (correlation < 0.52) return 255;
  return Math.max(0, (1 - correlation) * 50);
}

/** Average difference per cell, 0 (same) to 255. */
function difference(a, b) {
  if (!a || !b || a.length !== b.length) return 255;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return d / a.length;
}

/**
 * Turns "is it on screen?" readings into 'show' and 'hide'. A change has to
 * be seen on `steady` readings in a row, so one odd frame changes nothing;
 * showing can be quicker (`steadyShow`), since a wrong show only flashes.
 */
class Latch {
  constructor(steady = 2, steadyShow = steady) { this.steady = steady; this.steadyShow = steadyShow; this.open = false; this.run = 0; }

  update(seen) {
    if (seen === this.open) { this.run = 0; return null; }
    if (++this.run < (seen ? this.steadyShow : this.steady)) return null;
    this.run = 0;
    this.open = seen;
    return seen ? 'show' : 'hide';
  }
}

// Also loaded as a plain script by ui/watch.html.
if (typeof module !== 'undefined') module.exports = { GRID_W, GRID_H, DEFAULT_THRESHOLD, signature, signatureOf, difference, hasToolDigits, landmarkDifference, phoneReading, Latch };
