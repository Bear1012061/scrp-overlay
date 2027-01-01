/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* civ.scrpmdt.com from the app itself, for the phone's own screens.

   One Discord sign-in on civ.scrpmdt.com (oauth.php) leaves a session cookie
   in the app. With it:
   - api.php: the CivOps API (businesses, menus, orders)
   - civilian/session.php and civilian/api.php: the civilian record, which
     civ.scrpmdt.com fetches from the CAD for the signed-in person

   The server checks everything; this only asks. Writes carry the session's
   CSRF token, fetched with "who am I" and fetched again if it went stale.

   `fetch` is handed in: the app's session fetch (cookies included) in the
   app, a cookie-keeping fetch in the tests. */

function createCiv({ base, fetch }) {
  const root = String(base).replace(/\/+$/, '');
  let csrf = '';

  async function read(res) {
    try { return await res.json(); } catch (e) { return { success: false, error: 'bad_reply', status: res.status }; }
  }
  async function send(url, opts = {}) {
    try {
      return await read(await fetch(url, { credentials: 'include', cache: 'no-store', ...opts }));
    } catch (e) {
      return { success: false, error: 'network', offline: true };
    }
  }
  const query = params => Object.entries(params || {})
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => '&' + encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('');

  /** Who is signed in: {signedIn, user: {id, name, avatar, …}}. */
  async function session() {
    const d = await send(root + '/api.php?action=session');
    csrf = d && d.csrf ? String(d.csrf) : '';
    return d;
  }

  async function write(url, body, retried) {
    if (!csrf) await session();
    const d = await send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CivOps-CSRF': csrf },
      body: JSON.stringify({ ...body, csrf }),
    });
    if (!retried && d && d.error === 'bad_csrf') { await session(); return write(url, body, true); }
    return d;
  }

  /** The CivOps API. */
  function api(action, params, post) {
    if (post) return write(root + '/api.php?action=' + encodeURIComponent(action), { action, ...params });
    return send(root + '/api.php?action=' + encodeURIComponent(action) + query(params));
  }

  /** The signed-in person's civilian record: {signedIn, name, profile}. */
  const civSession = () => send(root + '/civilian/session.php');

  /** The CAD's civilian endpoints, through civ.scrpmdt.com (it adds who you are). */
  function civilian(endpoint, action, params, post) {
    const url = root + '/civilian/api.php?endpoint=' + encodeURIComponent(endpoint) + '&action=' + encodeURIComponent(action);
    return post ? write(url, { action, ...params }) : send(url + query(params));
  }

  /** What a department has released on a case, by its number. */
  const caseStatus = ref => send(root + '/civilian/case.php?source=status&case_ref=' + encodeURIComponent(String(ref).trim().toUpperCase()));

  return { base: root, session, api, civSession, civilian, caseStatus, signInUrl: root + '/oauth.php?start=1&return=%2F' };
}

/* Ways to get an order that the phone can take. Route and "come to me" are
   placed on the county map, which needs the full site. */
const PHONE_MODES = ['pickup', 'delivery', 'dinein', 'appointment', 'route', 'onsite'];

/* What a business's order costs before tax, the way the site works it out
   for the person looking (the server prices it again itself). */
function unitPrice(item, picks) {
  let p = Number(item.price) || 0;
  (item.options || []).forEach((g, gi) => (picks[gi] || []).forEach(ci => { const c = g.choices[ci]; if (c) p += Number(c.price) || 0; }));
  return Math.max(0, Math.round(p * 100) / 100);
}
function totals(items, cart, taxPercent) {
  const sub = cart.reduce((s, l) => { const it = items.find(i => i.id === l.id); return s + (it ? unitPrice(it, l.options) * l.qty : 0); }, 0);
  const tax = Math.round(sub * (Number(taxPercent) || 0)) / 100;
  return { sub, tax, total: sub + tax, count: cart.reduce((n, l) => n + l.qty, 0) };
}

// Also loaded as a plain script by ui/phone.html, for the cart's totals.
if (typeof module !== 'undefined') module.exports = { createCiv, PHONE_MODES, unitPrice, totals };
