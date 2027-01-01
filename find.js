/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Finding the game's MDT and phone screens in a screenshot, so lining up is
   one click (the frame still shows for nudging) and our pieces take the
   game's colours as they look on this screen.

   The game's colours aren't fixed: two players' screenshots of the same MDT
   came out about twice as bright as each other. So this looks for shapes
   and colour relations, not exact colours:
   - MDT: the gold line under the title bar. It runs from the rail to the
     screen's right edge, and the rest of the screen follows from its ends
     (erlc.js has the proportions), then each edge is checked against where
     the dark blue screen meets the grey tablet.
   - Phone: the light home screen inside the black phone, found from rows
     that are light from edge to edge with black on both sides.

   Bitmaps are BGRA, as nativeImage.toBitmap() gives them. Rects are pixels. */

const erlc = require('./erlc');

const px = (bmp, w, x, y) => { const i = (y * w + x) * 4; return [bmp[i + 2], bmp[i + 1], bmp[i]]; };
const isGold = ([r, g, b]) => { const m = Math.max(r, g); return m > 60 && (r + g) / 2 - b >= 0.3 * m && Math.abs(r - g) < 0.25 * m; };
const isNavy = ([r, g, b]) => b - r > 15 && b > r * 1.4 && b >= g;
const isDark = ([r, g, b]) => Math.max(r, g, b) < 70;
const isLight = ([r, g, b]) => Math.min(r, g, b) > 150 && Math.max(r, g, b) - Math.min(r, g, b) < 60;

/** Longest run on row y where test passes, allowing gaps of up to `gap` pixels. */
function longestRun(bmp, w, y, test, gap = 2) {
  let best = null, start = -1, last = -1;
  for (let x = 0; x <= w; x++) {
    const ok = x < w && test(px(bmp, w, x, y));
    if (ok) { if (start < 0 || x - last > gap + 1) start = x; last = x; }
    if ((!ok && start >= 0 && x - last > gap) || x === w) {
      if (start >= 0 && (!best || last - start > best.x1 - best.x0)) best = { x0: start, x1: last };
      if (!ok && x - last > gap) start = -1;
    }
  }
  return best;
}

/** Walk from (x, y) by (dx, dy) while test holds; the last pixel that passed. */
function walk(bmp, w, h, x, y, dx, dy, test, limit) {
  let n = 0;
  while (n < limit) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h || !test(px(bmp, w, nx, ny))) break;
    x = nx; y = ny; n++;
  }
  return { x, y };
}

function findMdt(bmp, w, h) {
  const { RAIL_W, HEADER_H, ASPECT } = erlc.MDT;
  // Rows with a long gold run, grouped into bands; the band with the longest run wins.
  let band = null, cur = null;
  for (let y = 0; y < h; y++) {
    const r = longestRun(bmp, w, y, isGold);
    const long = r && r.x1 - r.x0 >= w * 0.15;
    if (long && cur && Math.abs(r.x0 - cur.x0) <= 4 && Math.abs(r.x1 - cur.x1) <= 4) { cur.y1 = y; continue; }
    if (cur && (!band || cur.x1 - cur.x0 > band.x1 - band.x0) && cur.y1 - cur.y0 <= Math.max(3, h * 0.02)) band = cur;
    cur = long ? { x0: r.x0, x1: r.x1, y0: y, y1: y } : null;
  }
  if (!band) return null;
  // Above the line is the dark blue title bar. On smaller screens the line's
  // soft edge is wider, so look a few rows up for it.
  const mid = (band.x0 + band.x1) >> 1;
  let barY = band.y0 - 3;
  while (barY > 0 && barY > band.y0 - 8 && !isNavy(px(bmp, w, mid, barY))) barY--;
  if (barY < 0 || !isNavy(px(bmp, w, mid, barY))) return null;

  // From the line's ends: it starts at the rail and stops a pixel short of the screen's right edge.
  let width = (band.x1 + 2 - band.x0) / (1 - RAIL_W);
  let x = band.x1 + 2 - width;
  let y = band.y0 - HEADER_H * (width / ASPECT);
  // Then check each edge where the blue screen meets the grey tablet.
  const near = Math.round(width * 0.02);
  const railX = Math.round(x + width * RAIL_W * 0.5), railY = Math.round(y + (width / ASPECT) * 0.8);
  const left = walk(bmp, w, h, railX, railY, -1, 0, isNavy, Math.round(width * RAIL_W)).x;
  const right = walk(bmp, w, h, band.x1, barY, 1, 0, isNavy, near * 2).x;
  // (Just right of the rail: the title and any buttons are further in.)
  const top = walk(bmp, w, h, band.x0 + 4, barY, 0, -1, isNavy, Math.round(width * 0.06)).y;
  if (Math.abs(left - x) <= near && Math.abs(right + 1 - (x + width)) <= near) { x = left; width = right + 1 - left; }
  if (Math.abs(top - y) <= near) y = top;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(width / ASPECT) };
}

/* The game's phone, on its home screen. The classic phones have a black
   frame, found by their edges; the newer ones (frameless, or a coloured
   frame, and taller) are found by their app icons instead. */
function findPhone(bmp, w, h) {
  return findFramedPhone(bmp, w, h) || findPhoneByApps(bmp, w, h);
}

function lightRuns(bmp, w, y) {
  const runs = []; let start = -1;
  for (let x = 0; x <= w; x++) {
    if (x < w && isLight(px(bmp,w,x,y))) { if (start < 0) start = x; }
    else if (start >= 0) { if (x - start >= w * .05) runs.push({ x0:start, x1:x-1 }); start = -1; }
  }
  return runs;
}
function findFramedPhone(bmp, w, h) {
  const { ASPECT } = erlc.PHONE;
  // Rows that are light across with black just outside both ends: the empty
  // parts of the home screen. Count how often each pair of ends turns up.
  const ends = new Map();
  for (let y = 0; y < h; y += 2) {
    for (const r of lightRuns(bmp, w, y)) {
    if (!r || r.x1 - r.x0 < w * 0.05) continue;
    const outL = walk(bmp, w, h, r.x0, y, -1, 0, p => !isDark(p), 8).x, outR = walk(bmp, w, h, r.x1, y, 1, 0, p => !isDark(p), 8).x;
    if (outL <= 0 || outR >= w - 1 || !isDark(px(bmp, w, outL - 1, y)) || !isDark(px(bmp, w, outR + 1, y))) continue;
    const key = r.x0 + ',' + r.x1, e = ends.get(key) || { x0: r.x0, x1: r.x1, rows: [] };
    e.rows.push(y);
    ends.set(key, e);
    }
  }
  for (const best of [...ends.values()].sort((a,b) => b.rows.length - a.rows.length)) {
  if (best.rows.length < 6) continue;
  const width = best.x1 + 1 - best.x0, height = width / ASPECT;
  // Up and down the left margin (the game's icons and clock start further
  // in) to the black around the screen.
  const y0 = best.rows[0], col = best.x0 + Math.max(1, Math.round(width * 0.01));
  const top = walk(bmp, w, h, col, y0, 0, -1, isLight, Math.round(height)).y;
  const bottom = walk(bmp, w, h, col, y0, 0, 1, isLight, Math.round(height * 1.2)).y;
  const measured = bottom + 1 - top;
  if (Math.abs(measured - height) > height * 0.08) continue;   // not the phone's shape
  return { x: best.x0, y: top, width, height: measured };
  }
  return null;
}

/* Every phone lays out its apps the same way on its screen: icons a quarter
   of the screen's width in three columns, rows a fixed share of its height.
   Seven of the eight are coloured squares (911 is white), in rows of 2, 3
   and 2. Find those, then the screen around them. */
const isVivid = ([r, g, b]) => { const m = Math.max(r, g, b); return m > 120 && m - Math.min(r, g, b) > 80; };

function vividBlobs(bmp, w, h) {
  const step = w > 2400 ? 2 : 1;   // big screens: every other pixel is plenty
  const W = Math.ceil(w / step), H = Math.ceil(h / step);
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H), blobs = [];
  for (let start = 0; start < W * H; start++) {
    if (seen[start]) continue;
    seen[start] = 1;
    if (!isVivid(px(bmp, w, (start % W) * step, ((start / W) | 0) * step))) continue;
    let n = 0, top = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    stack[top++] = start;
    while (top) {
      const i = stack[--top], x = i % W, y = (i / W) | 0;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j < 0 || seen[j]) continue;
        if (isVivid(px(bmp, w, (j % W) * step, ((j / W) | 0) * step))) { seen[j] = 1; stack[top++] = j; }
      }
    }
    const bw = (x1 - x0 + 1) * step, bh = (y1 - y0 + 1) * step;
    if (bw >= 12 && bw <= w * 0.2 && bh / bw > 0.75 && bh / bw < 1.33 && n * step * step > bw * bh * 0.35)
      blobs.push({ x: x0 * step, y: y0 * step, w: bw, h: bh });
  }
  return blobs;
}

function findPhoneByApps(bmp, w, h) {
  const { ICON, COLS, ROW0, ROW_PITCH } = erlc.PHONE;
  const blobs = vividBlobs(bmp, w, h);
  const near = (x, y, s) => blobs.find(b => Math.abs(b.x - x) <= s * 0.15 && Math.abs(b.y - y) <= s * 0.15 && Math.abs(b.w - s) <= s * 0.25);
  let best = null;
  for (const a of blobs) {
    const s = a.w, colStep = s * (COLS[2] - COLS[0]) / ICON;   // first to third column
    const c = near(a.x + colStep, a.y, s);
    if (!c) continue;
    // The next row down: its first icon fixes the row pitch.
    const row1 = blobs.find(b => b !== a && Math.abs(b.x - a.x) <= s * 0.15 && b.y - a.y > s * 1.05 && b.y - a.y < s * 1.7 && Math.abs(b.w - s) <= s * 0.25);
    if (!row1) continue;
    const pitch = row1.y - a.y, mid = a.x + colStep / 2;
    const others = [near(mid, a.y + pitch, s), near(a.x + colStep, a.y + pitch, s), near(a.x, a.y + 2 * pitch, s), near(mid, a.y + 2 * pitch, s)];
    const score = 3 + others.filter(Boolean).length;
    if (score >= 6 && (!best || score > best.score)) best = { a, c, pitch, score };
  }
  if (!best) return null;
  const { a, c, pitch } = best;
  let width = (c.x + c.w - a.x) / (COLS[2] + ICON - COLS[0]);
  let x = a.x - COLS[0] * width;
  let height = pitch / ROW_PITCH, y = a.y - ROW0 * height;
  // Then measure the screen's edges where nothing is drawn, along lines that
  // reach them clear of text and icons. A line that runs on past where the
  // edge can be (into a white wall behind a frameless phone) doesn't count.
  // (A light frame, like the white pill phone's, is a little darker than its
  // screen, so the screen's own white sets how light counts.)
  const white = Math.max(...[[a.x - 0.02 * width, a.y + a.h / 2], [a.x + a.w + 0.015 * width, a.y + a.h / 2], [a.x - 0.02 * width, a.y + pitch + a.h / 2]]
    .map(([px0, py0]) => Math.round(px0) >= 0 && Math.round(py0) < h ? Math.min(...px(bmp, w, Math.round(px0), Math.round(py0))) : 0));
  const light = p => isLight(p) && Math.min(...p) > Math.max(200, white - 15);
  const edge = (lines, from, dir, to, vertical) => {
    const limit = Math.round(Math.abs(to - from));
    const ends = lines.map(Math.round).filter(l => l >= 0 && l < (vertical ? w : h))
      .filter(l => light(vertical ? px(bmp, w, l, from) : px(bmp, w, from, l)))
      .map(l => vertical ? walk(bmp, w, h, l, from, 0, dir, light, limit).y : walk(bmp, w, h, from, l, dir, 0, light, limit).x)
      .filter(e => Math.abs(e - from) < limit);
    return ends.length ? (dir < 0 ? Math.min(...ends) : Math.max(...ends)) : null;
  };
  const across = Array.from({ length: 21 }, (_, i) => x + width * (0.025 + i * 0.0475));
  const down = [0.5, 1.5, 2.5].map(r => a.y - (COLS[0] / 2) * width + r * pitch).concat([a.y + 2 * pitch + a.h * 1.3]);
  const top = edge(across, Math.round(a.y - 0.01 * height), -1, y - 0.02 * height, true);
  const bottom = edge(across, Math.round(a.y + 2 * pitch + a.h * 1.15), 1, y + 1.025 * height, true);
  const left = edge(down, Math.round(a.x - 0.02 * width), -1, x - 0.03 * width, false);
  const right = edge(down, Math.round(c.x + c.w + 0.02 * width), 1, x + 1.03 * width, false);
  if (left !== null && right !== null) { x = left; width = right + 1 - left; }
  if (top !== null && bottom !== null) { y = top; height = bottom + 1 - top; }
  else if (top !== null) y = top;
  else if (bottom !== null) y = bottom + 1 - height;
  const aspect = width / height;
  if (aspect < 0.44 || aspect > 0.64) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/**
 * A lined-up phone's own layout, measured on its home screen: where its
 * first two rows of apps are (the notch and punch-hole phones sit theirs a
 * little higher than the classic one), and whether it has a home button
 * below the screen or a grey home bar on it, and how round the screen's
 * bottom corners are (a fraction of its width). s is the lined-up screen in
 * the bitmap's pixels. Null when the apps can't be seen.
 */
function phoneGrid(bmp, w, h, s) {
  const { ICON, COLS } = erlc.PHONE;
  const size = ICON * s.width, colX = s.x + COLS[0] * s.width;
  const first = vividBlobs(bmp, w, h)
    .filter(b => Math.abs(b.x - colX) <= size * 0.2 && Math.abs(b.w - size) <= size * 0.25 && b.y > s.y && b.y < s.y + s.height * 0.6)
    .sort((a, b) => a.y - b.y);
  if (first.length < 2) return null;
  const row0 = (first[0].y - s.y) / s.height, pitch = (first[1].y - first[0].y) / s.height;
  if (row0 < 0.14 || row0 > 0.26 || pitch < 0.13 || pitch > 0.22) return null;
  // The home bar: a grey line across the middle of the screen's bottom,
  // with the screen's white either side of it.
  // A round corner leaves the frame showing along the diagonal into it,
  // r(1 - 1/√2) of it for a radius r (past whatever is behind the phone,
  // where the frame curves away from the corner too).
  const radius = (bx, by, dy) => {
    const max = s.width * 0.08;
    const lightAt = t => by + dy * t >= 0 && by + dy * t < h && bx + t < w && Math.min(...px(bmp, w, bx + t, by + dy * t)) > 200;
    let t = 0;
    while (t < max && lightAt(t)) t++;
    const frameFrom = t;
    while (t < max && !lightAt(t)) t++;
    return t < max && t > frameFrom ? Math.min(0.2, t / (1 - Math.SQRT1_2) / s.width) : 0;
  };
  const corner = radius(Math.round(s.x), Math.round(s.y + s.height) - 1, -1);
  const cornerTop = radius(Math.round(s.x), Math.round(s.y), 1);
  const at = (fx, y) => px(bmp, w, Math.round(s.x + fx * s.width), y);
  const grey = p => Math.max(...p) < 170 && Math.min(...p) > 60 && Math.max(...p) - Math.min(...p) < 30;
  const white = p => Math.min(...p) > 200;
  for (let y = Math.round(s.y + s.height * 0.95); y < Math.min(h, s.y + s.height); y++) {
    if ([0.35, 0.5, 0.65].every(f => grey(at(f, y))) && white(at(0.15, y)) && white(at(0.85, y))) {
      let end = y;
      while (end + 1 < h && grey(at(0.5, end + 1))) end++;
      return { row0, pitch, home: 'bar', barY: ((y + end) / 2 - s.y) / s.height, corner, cornerTop };
    }
  }
  return { row0, pitch, home: 'button', corner, cornerTop };
}

/**
 * The game's status bar (signal, battery, sound and the camera, whatever
 * the phone style), cut from a capture of its home screen, so SCRP's phone
 * can cover the whole screen and show it in the same place. Captures come
 * scaled to the screen's SDR white (game.exe), and the bar's white is lifted
 * to exactly 255 to match SCRP's own. Its edges, where a frame could show
 * if the line-up is a pixel or two out, are left white, as are its round
 * top corners (radius, a fraction of the width). s is the screen in the
 * bitmap's pixels; BGRA rows come back, or null.
 */
function statusStrip(bmp, w, h, s, radius = 0) {
  const { STATUS_H } = erlc.PHONE;
  const x0 = Math.round(s.x), y0 = Math.round(s.y);
  const sw = Math.round(s.width), sh = Math.round(STATUS_H * s.height);
  if (sw < 40 || sh < 6 || x0 < 0 || y0 < 0 || x0 + sw > w || y0 + sh > h) return null;
  // The bar's white: the brightest common level along it.
  const levels = [];
  for (let y = 0; y < sh; y += 2) for (let x = 0; x < sw; x += 3) levels.push(Math.max(...px(bmp, w, x0 + x, y0 + y)));
  levels.sort((a, b) => a - b);
  const white = levels[Math.floor(levels.length * 0.75)];
  if (white < 150) return null;   // not the phone's light screen
  const k = 255 / white, edgeX = Math.ceil(sw * 0.03), edgeY = Math.ceil(s.height * 0.008), r = radius * sw;
  const outside = (x, y) => { const cx = x < r ? r : x > sw - 1 - r ? sw - 1 - r : x, cy = y < r ? r : y; return Math.hypot(x - cx, y - cy) > r - 2; };
  const data = Buffer.alloc(sw * sh * 4, 255);
  for (let y = edgeY; y < sh; y++) {
    for (let x = edgeX; x < sw - edgeX; x++) {
      if (r > 2 && outside(x, y)) continue;
      const p = px(bmp, w, x0 + x, y0 + y), i = (y * sw + x) * 4;
      data[i] = Math.min(255, Math.round(p[2] * k));
      data[i + 1] = Math.min(255, Math.round(p[1] * k));
      data[i + 2] = Math.min(255, Math.round(p[0] * k));
    }
  }
  return { width: sw, height: sh, data };
}

const hex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** Average colour of a rect (pixels), skipping nothing; for flat areas. */
function average(bmp, w, h, r) {
  const s = [0, 0, 0];
  let n = 0;
  for (let y = Math.max(0, Math.round(r.y)); y < Math.min(h, Math.round(r.y + r.height)); y++) {
    for (let x = Math.max(0, Math.round(r.x)); x < Math.min(w, Math.round(r.x + r.width)); x++) {
      const p = px(bmp, w, x, y);
      s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; n++;
    }
  }
  return n ? s.map(v => v / n) : null;
}

/* The game's own colours at full brightness (measured on a real screenshot),
   used for the parts we can't sample: they're scaled by how bright the
   game's rail is on this screen. */
const GAME = {
  rail: [34, 57, 91], header: [38, 65, 104], gold: [180, 173, 112],
  edge: [83, 123, 177], active: [99, 145, 206], activeEdge: [255, 255, 144],
  phone: [255, 255, 255],
};
const DEFAULT_LOOK = {
  mdt: { rail: hex(GAME.rail), header: hex(GAME.header), gold: hex(GAME.gold), edge: hex(GAME.edge), active: hex(GAME.active), activeEdge: hex(GAME.activeEdge) },
  phone: { screen: hex(GAME.phone) },
};

/**
 * How the game's MDT or phone looks on this screen. s is the lined-up
 * screen in the bitmap's pixels.
 */
function look(name, bmp, w, h, s) {
  if (name === 'phone') {
    // The empty bottom of the home screen, below the game's apps.
    const c = average(bmp, w, h, { x: s.x + s.width * 0.3, y: s.y + s.height * 0.86, width: s.width * 0.4, height: s.height * 0.08 });
    return c ? { screen: hex(c) } : DEFAULT_LOOK.phone;
  }
  const { RAIL_W, HEADER_H, SLOT_TOP, SLOT_PITCH, USED_SLOTS } = erlc.MDT;
  const H = s.height, railX = s.x + s.width * RAIL_W * 0.2, railW = s.width * RAIL_W * 0.6;
  const below = SLOT_TOP + (USED_SLOTS + 1) * SLOT_PITCH;
  const rail = average(bmp, w, h, { x: railX, y: s.y + H * (below + 0.02), width: railW, height: H * 0.05 });
  // The title bar just right of the rail, before any back button or title.
  const header = average(bmp, w, h, { x: s.x + s.width * (RAIL_W + 0.005), y: s.y + H * HEADER_H * 0.15, width: s.width * 0.004, height: H * HEADER_H * 0.7 });
  const gold = average(bmp, w, h, { x: s.x + s.width * 0.3, y: s.y + H * (HEADER_H + 0.003), width: s.width * 0.4, height: H * 0.003 });
  if (!rail || !header || !gold || !isNavy(rail) || !isGold(gold)) return DEFAULT_LOOK.mdt;
  const gain = rail.map((v, i) => Math.max(0.3, Math.min(1.5, v / GAME.rail[i])));
  const scaled = c => hex(c.map((v, i) => v * gain[i]));
  return { rail: hex(rail), header: hex(header), gold: hex(gold), edge: scaled(GAME.edge), active: scaled(GAME.active), activeEdge: scaled(GAME.activeEdge) };
}

/**
 * How much darker (or brighter) the game draws its MDT here than the colours
 * SCRP's MDT pages were made in: the measured rail and title bar against
 * the usual ones. Pages without a measured colour of their own are scaled
 * by this. 1 = the same.
 */
function mdtShade(l) {
  if (!l) return 1;
  const sum = c => (typeof c === 'string' ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : c).reduce((a, b) => a + b, 0);
  const k = (sum(l.rail) + sum(l.header)) / (sum(GAME.rail) + sum(GAME.header));
  return Math.round(Math.max(0.4, Math.min(1, k)) * 100) / 100;
}

/** Whether a capture came from an HDR screen: game.exe puts each pixel's
    brightness in the fourth byte there, and zero on an SDR screen. */
function isHdrCapture(bmp, w, h, r) {
  let seen = 0, lit = 0;
  const x0 = Math.max(0, Math.round(r.x)), y0 = Math.max(0, Math.round(r.y));
  const x1 = Math.min(w, Math.round(r.x + r.width)), y1 = Math.min(h, Math.round(r.y + r.height));
  for (let y = y0; y < y1; y += 4) for (let x = x0; x < x1; x += 4) { seen++; if (bmp[(y * w + x) * 4 + 3]) lit++; }
  return seen > 0 && lit / seen > 0.02;
}

/** Saved looks, checked: only #rrggbb values for the known keys. */
function validLook(name, l) {
  const base = DEFAULT_LOOK[name];
  if (!base || !l || typeof l !== 'object') return null;
  const out = {};
  for (const k of Object.keys(base)) {
    if (typeof l[k] !== 'string' || !/^#[0-9a-f]{6}$/i.test(l[k])) return null;
    out[k] = l[k].toLowerCase();
  }
  return out;
}

/* The game's tool bar: a row of grey circles along the bottom. Found by
   their lower edges, where no icon reaches: the lowest row with four or more
   grey stretches of about the same width, evenly spaced. Returns the circles'
   centres and size in pixels, or null. */
// Sample the neutral interior. Tinted pavement and the translucent rim
// otherwise merge adjacent tools into a single run in darker scenes.
function isToolGrey([r, g, b], scale) {
  const m = Math.max(r, g, b);
  return m >= 40 * scale && m <= 110 * scale && m - Math.min(r, g, b) <= Math.round(5 * scale);
}
function evenChain(runs) {
  const c = runs.map(([a, b]) => (a + b) / 2), wd = runs.map(([a, b]) => b - a + 1);
  let best = [];
  for (let i = 0; i < c.length; i++) {
    for (let j = i + 1; j < c.length; j++) {
      const pitch = c[j] - c[i];
      if (pitch < wd[i] * 1.2) continue;
      const chain = [i, j];
      for (let k = j + 1; k < c.length; k++) {
        const want = c[chain[chain.length - 1]] + pitch;
        if (Math.abs(c[k] - want) <= pitch * 0.06 && Math.abs(wd[k] - wd[i]) <= wd[i] * 0.3) chain.push(k);
        else if (c[k] > want + pitch * 0.06) break;
      }
      if (chain.length > best.length) best = chain;
    }
  }
  return best.length >= 4 ? best.map(k => c[k]) : null;
}
function findHotbar(bmp, w, h, top = Math.round(h * 0.75), center = w / 2) {
  // Some desktop captures are much dimmer than the live game. Scale
  // the interior and tint limits together so the rim stays separate.
  let best = null;
  for (const scale of [1, 0.5, 0.25]) {
    const row = scanTools(bmp, w, h, top, center, scale);
    if (row && (!best || row.slots.length > best.slots.length)) best = row;
    if (best?.slots.length === 10) break;
  }
  return best;
}

function scanTools(bmp, w, h, top, center, scale) {
  let best = null;
  const minRun = Math.max(8, Math.round(w * 0.008));
  for (let y = h - 2; y >= top; y -= 2) {
    const runs = [];
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const grey = x < w && isToolGrey(px(bmp, w, x, y), scale);
      if (grey && start < 0) start = x;
      if (!grey && start >= 0) { if (x - start >= minRun && x - start < w * 0.1) runs.push([start, x - 1]); start = -1; }
    }
    if (runs.length < 4) continue;
    const slots = evenChain(runs);
    if (!slots || (best && slots.length <= best.slots.length)) continue;
    const pitch = (slots[slots.length - 1] - slots[0]) / (slots.length - 1);
    const d = pitch * 0.89;   // the circles fill about 89% of their spacing
    if (d < h * 0.04 || d > h * 0.13) continue;   // not the size of the game's tools
    // The phone and tool row share the game window's horizontal center.
    // A partial chain would put the tablet on top of another tool.
    if (Math.abs((slots[0] + slots.at(-1)) / 2 - center) > pitch * 0.25) continue;
    // Measure inside the rim. It can be bright, selected, or translucent.
    const cy = Math.round(y - d * 0.425);
    // Round, not a bar: narrow at the bottom, and the grey interior at both sides of the middle.
    const round = slots.filter(c => {
      const run = runs.find(([a, b]) => a <= c && c <= b);
      const side = k => { const x = Math.round(c + k * d * 0.39); return x >= 0 && x < w && isToolGrey(px(bmp, w, x, cy), scale); };
      return run && run[1] - run[0] < d * 0.8 && side(-1) && side(1);
    });
    if (round.length < slots.length * 0.75) continue;
    // Refine the center height using the top and bottom of the inner
    // circle, away from both the icon and the numbered corner.
    const heights = [];
    for (const c of slots) {
      const x = Math.round(c + d * 0.31);
      const grey = yy => yy >= 0 && yy < h && isToolGrey(px(bmp, w, x, yy), scale);
      if (!grey(cy)) continue;
      let a = cy, b = cy;
      while (a > cy - d / 2 && grey(a - 1)) a--;
      while (b < cy + d / 2 && grey(b + 1)) b++;
      if (b - a > 0.49 * d && b - a < 0.82 * d) heights.push((a + b) / 2);
    }
    if (heights.length < Math.ceil(slots.length / 2)) continue;
    heights.sort((a, b) => a - b);
    // A translucent rim can reveal just the middle few tools on one
    // scanline. Prefer the longest confirmed row before placing our button.
    best = { slots, pitch, d, y: Math.round(heights[Math.floor(heights.length / 2)]) };
    if (slots.length === 10) break;
  }
  return best;
}

module.exports = { findMdt, findPhone, phoneGrid, statusStrip, findHotbar, look, validLook, mdtShade, isHdrCapture, DEFAULT_LOOK, GAME };
