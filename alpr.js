/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* ALPR hits for the alert that shows over the game while the MDT panel is
   closed. The MDT's own plate watch (MainPage/plate_watch.js) shows them
   while it's open; this asks the same endpoint,
   MainPage/plate_watch_api.php?action=alpr, and follows the same rule: a
   plate alerts once, then again only after five minutes. */

const PATH = '/MainPage/plate_watch_api.php?action=alpr';
const POLL_MS = 5000;
const ALERT_AGAIN_MS = 5 * 60 * 1000;

/** The endpoint's reply, or null when it wasn't JSON (signed out: auth sends the login page). */
function parse(text) {
  let d;
  try { d = JSON.parse(text); } catch (e) { return null; }
  if (!d || d.ok !== true) return null;
  return {
    enabled: d.enabled !== false,
    inGame: d.in_game == null ? null : !!d.in_game,
    road: String(d.road || ''),
    hits: Array.isArray(d.hits) ? d.hits.filter(h => h && (h.plate || h.owner)) : [],
  };
}

const keyOf = h => (h.plate ? String(h.plate) : 'owner:' + String(h.owner || ''));

class Alerter {
  constructor() { this.at = new Map(); }
  /** Hits to alert on now; remembers them. */
  fresh(hits, now) {
    const out = [];
    for (const h of hits) {
      const k = keyOf(h), last = this.at.get(k);
      if (last != null && now - last < ALERT_AGAIN_MS) continue;
      this.at.set(k, now);
      out.push(h);
    }
    return out;
  }
}

/** What the alert shows: the plate, why, then vehicle, owner and where. */
function card(h) {
  const reasons = (h.reasons || []).map(r => String((r && r.label) || '')).filter(Boolean);
  const vehicle = [h.color, h.vehicle].filter(Boolean).join(' ');
  const where = [h.road, h.distance != null ? h.distance + ' studs' : ''].filter(Boolean).join(' · ');
  return {
    plate: String(h.plate || '—'),
    why: reasons.join(' · '),
    rows: [['VEH', vehicle], ['OWN', String(h.owner || '')], ['LOC', where]]
      .concat((h.reasons || []).filter(r => r && r.detail).map(r => [String(r.label || '').slice(0, 4).toUpperCase(), String(r.detail)]))
      .filter(([, v]) => v),
  };
}

module.exports = { PATH, POLL_MS, ALERT_AGAIN_MS, parse, keyOf, Alerter, card };
