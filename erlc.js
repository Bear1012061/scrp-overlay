/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Where things are on ERLC's MDT and phone, so ours can sit inside them.

   Everything is a fraction of the device's screen: the dark blue area inside
   the MDT tablet's bezel, or the light area inside the phone's. The player
   lines that rectangle up once (Settings, then Line up); the rest follows.
   Measured from screenshots of the game (MDT screen 1458x864, phone screen
   304x516). The game scales its UI evenly, so the fractions hold at other
   sizes. Re-measure here if ERLC moves things. */

const MDT = {
  ASPECT: 1458 / 864,
  RAIL_W: 87 / 1458,          // the icon rail down the left, with its border
  HEADER_H: 51 / 864,         // title bar, down to the gold line
  CONTENT_TOP: 60 / 864,      // below the gold line
  SLOT_TOP: 60 / 864,         // first rail button
  SLOT_PITCH: 92.75 / 876,
  SLOT_H: 88 / 864,
  USED_SLOTS: 5,              // home, calls, search, aircraft, cameras
  STATUS_X: 0.895,            // the game's signal icons and X, top right
};

const PHONE = {
  ASPECT: 304 / 516,
  STATUS_H: 34 / 516,         // signal and battery
  TOP_ROW_END: 92 / 516,      // weather and clock, down to the line
  ICON: 76 / 304,             // app icon size, as a fraction of the width
  COLS: [22 / 304, 114 / 304, 206 / 304],
  ROW0: 103 / 516,
  ROW_PITCH: 89.5 / 516,
  FREE_SLOT: 8,               // the game has 8 apps; ours takes the 9th
  HOME_BUTTON: { x: 0.40, y: 1.012, w: 0.2, h: 0.095 },   // below the screen
  // The newer phones have no button: a grey bar near the bottom of the
  // screen instead. Ours keeps that strip clear and draws the bar there.
  HOME_BAR: { x: 0.2, w: 0.6, above: 0.02 },
};

/* A lined-up phone's own rows (they differ a little between the phone
   styles) and home control, or the classic phone's. */
const gridOf = g => g ? { row0: g.row0, pitch: g.pitch, home: g.home, barY: g.barY, corner: g.corner || 0, cornerTop: g.cornerTop || 0 }
  : { row0: PHONE.ROW0, pitch: PHONE.ROW_PITCH, home: 'button', corner: 0, cornerTop: 0 };

/* What auto-follow looks at, per landmark: parts of the game's UI that look
   the same whatever page is showing. Our own windows never sit on these. */
const LANDMARKS = {
  mdtOpen: { device: 'mdt', rects: [
    { x: 0.897, y: 0.004, w: 0.099, h: 0.053 }, // Wi-Fi, LTE and close in the panel cutout
  ] },
  // The status bar (signal on the left, battery and sound on the right) is
  // the same on every phone style and every app page. Its middle is left
  // out: the newer phones put their camera there.
  phoneOpen: { device: 'phone', rects: [
    { x: 0.04, y: 0.008, w: 0.27, h: 0.055 },
    { x: 0.69, y: 0.008, w: 0.27, h: 0.055 },
  ] },
  phoneHome: { device: 'phone', rects: [{ x: 0.06, y: 0.19, w: 0.88, h: 0.34 }] },  // first two rows of apps
};

const at = (screen, f) => ({
  x: Math.round(screen.x + f.x * screen.width), y: Math.round(screen.y + f.y * screen.height),
  width: Math.round(f.w * screen.width), height: Math.round(f.h * screen.height),
});

/** First guesses for the device screens on a display, before lining up. */
function defaultScreen(device, display) {
  const { x, y, width: W, height: H } = display;
  if (device === 'mdt') {
    const w = Math.min(W * 0.72, H * 0.76 * MDT.ASPECT), h = w / MDT.ASPECT;
    return { x: Math.round(x + (W - w) / 2), y: Math.round(y + (H - h) / 2), width: Math.round(w), height: Math.round(h) };
  }
  const h = H * 0.48, w = h * PHONE.ASPECT;
  return { x: Math.round(x + W - w - W * 0.06), y: Math.round(y + (H - h) / 2), width: Math.round(w), height: Math.round(h) };
}

/**
 * The MDT panel and its pieces, in screen coordinates.
 * inGame: the game's MDT is open, so ours leaves its rail and status icons
 * showing. Otherwise ours covers the whole screen and has its own close.
 */
function mdtLayout(screen, inGame) {
  const railW = Math.round(MDT.RAIL_W * screen.width);
  const panel = inGame ? { x: screen.x + railW, y: screen.y, width: screen.width - railW, height: screen.height } : { ...screen };
  const headerH = Math.round(MDT.CONTENT_TOP * screen.height);
  const holeX = Math.round(screen.x + MDT.STATUS_X * screen.width) - panel.x;
  const holeH = Math.round(MDT.HEADER_H * screen.height);
  const slot = n => at(screen, { x: 0, y: MDT.SLOT_TOP + n * MDT.SLOT_PITCH, w: MDT.RAIL_W, h: MDT.SLOT_H });
  return {
    panel,
    headerH,
    // Window-relative: the part of the header left to the game (its icons and X).
    hole: inGame ? { x: holeX, y: 0, width: panel.width - holeX, height: holeH } : null,
    // Ours, under the game's buttons: Lookup, CAD, then the department MDT.
    lookupTab: slot(MDT.USED_SLOTS),
    cadTab: slot(MDT.USED_SLOTS + 1),
    tab: slot(MDT.USED_SLOTS + 2),
    rail: at(screen, { x: 0, y: MDT.SLOT_TOP, w: MDT.RAIL_W, h: 1 - MDT.SLOT_TOP }),
    gameClose: at(screen, { x: MDT.STATUS_X, y: 0, w: 1 - MDT.STATUS_X, h: MDT.HEADER_H }),
  };
}

/**
 * The phone panel and its pieces. inGame: in the game's phone, where ours
 * leaves the game's status bar showing, unless full: then ours covers the
 * whole screen and shows a copy of that bar (find.statusStrip), so there's
 * no seam between the game's white and ours. grid: the lined-up phone's
 * measured layout (null: the classic phone's). foot is the strip at the
 * bottom kept for the home bar; corner and cornerTop the radii of the
 * screen's round corners.
 */
function phoneLayout(screen, inGame, grid = null, full = false) {
  const g = gridOf(grid);
  const statusH = Math.round(PHONE.STATUS_H * screen.height);
  const panel = inGame && !full ? { x: screen.x, y: screen.y + statusH, width: screen.width, height: screen.height - statusH } : { ...screen };
  const barTop = g.home === 'bar' ? g.barY - PHONE.HOME_BAR.above : 1;
  return {
    panel,
    top: inGame && !full ? 0 : statusH,   // room the page leaves for a status bar of its own
    statusH,
    grid: g,
    foot: Math.round((1 - barTop) * screen.height),
    corner: Math.round(g.corner * screen.width),
    cornerTop: Math.round(g.cornerTop * screen.width),
    tab: slotRect(screen, PHONE.FREE_SLOT, grid),
    homeButton: g.home === 'bar'
      ? at(screen, { x: PHONE.HOME_BAR.x, y: barTop, w: PHONE.HOME_BAR.w, h: 1 - barTop })
      : at(screen, PHONE.HOME_BUTTON),
  };
}

/** App slot n (0 = top left, three across) on the phone screen. */
function slotRect(screen, n, grid = null) {
  const g = gridOf(grid);
  const size = Math.round(PHONE.ICON * screen.width);
  return {
    x: Math.round(screen.x + PHONE.COLS[n % 3] * screen.width),
    y: Math.round(screen.y + (g.row0 + Math.floor(n / 3) * g.pitch) * screen.height),
    width: size, height: size,
  };
}

/** A landmark's areas in screen coordinates. */
function landmarkRects(name, screen) {
  return LANDMARKS[name].rects.map(f => at(screen, f));
}

const inside = (p, r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

module.exports = { MDT, PHONE, LANDMARKS, defaultScreen, mdtLayout, phoneLayout, slotRect, landmarkRects, inside };
