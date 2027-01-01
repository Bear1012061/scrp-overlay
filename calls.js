/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Call alerts over the game while the CAD tab isn't showing. It asks the
   CAD tab's own endpoint (MainPage/cad_tab_api.php?action=state, the same
   reply the tab draws) and says two things only:
     - someone else (dispatch, say) put you on a call;
     - a new Priority 1 call came in.
   The first reply after starting or signing in only sets what's known, so
   calls that were already there don't alert. Calls you attached yourself
   from the CAD tab don't alert either. */

const PATH = '/MainPage/cad_tab_api.php?action=state';
const POLL_MS = 15000;
const SELF_MS = 2 * 60 * 1000;   // an attach from the tab counts as yours for this long

class CallWatch {
  constructor() { this.reset(); }
  reset() {
    this.seen = null;      // call ids already known; null until the first reply
    this.mine = new Set(); // ids I'm on
    this.self = new Map(); // id -> when I attached from the tab
    this.status = '';
    this.unseen = 0;       // alerts since the CAD tab was last open
  }
  /** I attached myself from the CAD tab: no alert for that one. */
  attached(id, now) { this.self.set(Number(id), now); }
  /** The CAD tab is showing: whatever it shows has been seen. */
  looked() { this.unseen = 0; }

  /** The state reply; returns the alerts to show now. */
  update(d, now) {
    if (!d || d.ok !== true || !Array.isArray(d.calls)) return [];
    this.status = String((d.me && d.me.status) || '');
    for (const [id, t] of this.self) if (now - t > SELF_MS) this.self.delete(id);
    const calls = d.calls.filter(c => c && Number.isFinite(Number(c.id)) && !c.closed);
    const first = this.seen === null;
    const seen = this.seen || new Set();
    const out = [];
    for (const c of calls) {
      const id = Number(c.id);
      if (first) continue;
      if (c.mine && !this.mine.has(id) && !this.self.has(id)) out.push({ kind: 'attached', call: c });
      else if (!seen.has(id) && !c.mine && Number(c.priority) === 1) out.push({ kind: 'p1', call: c });
    }
    this.seen = new Set([...seen, ...calls.map(c => Number(c.id))]);
    this.mine = new Set(calls.filter(c => c.mine).map(c => Number(c.id)));
    this.unseen += out.length;
    return out;
  }
}

/** What the alert shows. */
function card(a) {
  const c = a.call;
  const where = [String(c.location || c.street || '').trim(), c.postal ? 'Postal ' + c.postal : ''].filter(Boolean).join(' · ');
  const units = Array.isArray(c.units) ? c.units : [];
  return {
    id: Number(c.id),
    tag: a.kind === 'attached' ? 'ON CALL' : 'NEW P1',
    title: String(c.type || 'Call'),
    why: '#' + c.id + (a.kind === 'attached' ? ' · You were attached' : ''),
    rows: [['LOC', where], ['UNITS', units.join(', ') || 'None yet'], ['NOTES', String(c.notes || '').trim()]].filter(([, v]) => v),
  };
}

module.exports = { PATH, POLL_MS, SELF_MS, CallWatch, card };
