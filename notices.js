/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* What changed for the player since the app last looked: an order accepted
   or ready, a reply on a tip, a warrant request answered, a new citation.
   Each list becomes a small snapshot (key → state); comparing two snapshots
   gives the notifications, and comparing with what the player last opened
   gives the red dots. Pure functions; main.js does the fetching. */

const ORDER_OPEN = ['new', 'accepted', 'preparing', 'ready'];
const ORDER_SAYS = {
  accepted: o => ({ title: `${o.businessName} accepted your order`, body: `Order #${o.number}.` }),
  ready: o => ({ title: `Your order from ${o.businessName} is ready`, body: `Order #${o.number}.` }),
  cancelled: o => ({ title: `${o.businessName} cancelled your order`, body: o.reason ? `Order #${o.number}: ${o.reason}` : `Order #${o.number}.` }),
};
const WARRANT_SAYS = { approved: 'was approved', declined: 'was declined', expired: 'expired', failed: "couldn't be filed" };

/* Lists as the API returns them → { key: state }. */
const SNAP = {
  orders: r => Object.fromEntries((r.orders || []).map(o => [String(o.id), String(o.status)])),
  tips: r => Object.fromEntries((r.tips || []).map(t => [String(t.id),
    `${t.status}|${(t.messages || []).filter(m => m.sender_type !== 'civilian').length}`])),
  warrants: r => Object.fromEntries((r.requests || []).map(w => [String(w.id), String(w.status)])),
  citations: r => Object.fromEntries([...(r.citations || []), ...(r.arrests || [])].map(c => [`${c.type}:${c.id}`, '1'])),
};
const snapshot = (app, r) => (SNAP[app] && r && typeof r === 'object' ? SNAP[app](r) : null);

/* Notifications for what changed between two snapshots of the same list.
   The first look (no earlier snapshot) only sets the baseline. */
function changes(app, before, after, r) {
  if (!before || !after) return [];
  const out = [];
  if (app === 'orders') {
    for (const o of r.orders || []) {
      const was = before[String(o.id)], say = ORDER_SAYS[o.status];
      // Cancelling it yourself isn't news; the business cancelling is.
      if (was && was !== o.status && say && !(o.status === 'cancelled' && o.reason === 'Cancelled by the customer')) {
        out.push({ app, id: String(o.id), key: `order-${o.id}`, ...say(o) });
      }
    }
  } else if (app === 'tips') {
    for (const t of r.tips || []) {
      const was = before[String(t.id)];
      if (!was) continue;
      const replies = (t.messages || []).filter(m => m.sender_type !== 'civilian');
      if (replies.length > Number(was.split('|')[1] || 0)) {
        const m = replies[replies.length - 1];
        out.push({ app, id: String(t.id), key: `tip-${t.id}`, title: `Reply on your tip ${t.tip_ref}`, body: `${m.sender_name || 'Investigator'}: ${m.body || ''}` });
      } else if (was.split('|')[0] !== String(t.status)) {
        out.push({ app, id: String(t.id), key: `tip-${t.id}`, title: `Your tip ${t.tip_ref}`, body: `Now: ${t.status_label || t.status}` });
      }
    }
  } else if (app === 'warrants') {
    for (const w of r.requests || []) {
      const was = before[String(w.id)];
      if (was && was !== w.status && WARRANT_SAYS[w.status]) {
        out.push({ app, id: String(w.id), key: `warrant-${w.id}`, title: `Warrant request ${w.request_ref} ${WARRANT_SAYS[w.status]}`, body: `On ${w.subject_name}.` });
      } else if (!was && !w.viewer_is_requester && w.status === 'pending') {
        out.push({ app, id: String(w.id), key: `warrant-${w.id}`, title: 'A warrant request names you', body: `${w.requester_name} asked (${w.request_ref}). Answer it in Discord.` });
      }
    }
  } else if (app === 'citations') {
    for (const c of [...(r.citations || []), ...(r.arrests || [])]) {
      if (before[`${c.type}:${c.id}`]) continue;
      out.push({ app, id: `${c.type}:${c.id}`, key: `cit-${c.type}-${c.id}`, title: c.kind === 'arrest' ? 'New arrest on your record' : `New citation${c.fine ? ': $' + c.fine : ''}`,
        body: [c.type, c.officer ? 'by ' + c.officer : '', c.location].filter(Boolean).join(' · ') });
    }
  }
  return out;
}

/* What the player has seen, after a new read: anything new that wasn't
   news (an order or tip they made themselves) counts as seen already, and
   what's gone from the list is dropped. */
function settle(seen, before, after, news) {
  const noted = new Set(news.map(n => n.id)), out = {};
  for (const [k, v] of Object.entries(after)) {
    if (seen && k in seen) out[k] = seen[k];
    else if (!before || (!(k in before) && !noted.has(k))) out[k] = v;
  }
  return out;
}

/* How many items differ from what the player last opened. */
function unseen(seen, now) {
  if (!seen || !now) return 0;
  return Object.entries(now).filter(([k, v]) => seen[k] !== v).length;
}

/* Poll sooner while an order is on its way. */
const ordersOpen = r => !!r && (r.orders || []).some(o => ORDER_OPEN.includes(o.status));

module.exports = { snapshot, changes, settle, unseen, ordersOpen };
