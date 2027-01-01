/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* Starting a report from the CAD tab: which form, and what goes in it.

   Only facts go in. The person the officer picked (the form then looks up
   their DL, description, address and car itself, as if their name had been
   picked from its own list), where and when the call was, a plate the call
   names, and the charges the officer kept, each of which the server already
   checked against the call's own words. A field that already has something
   in it is left alone. Narratives are never touched: they are the
   officer's. The forms are the same in every LEO MDT. */

const FORMS = {
  arrest:   { url: 'ActionForms/ArrestCreation.php',   name: 'suspectName',    street: 'arrest-street',     charges: 'suspectCharges', warrants: true },
  ticket:   { url: 'ActionForms/TicketCreation.php',   name: 'violator',       street: 'street',            plate: 'plate', ticketCharge: 'quickCharges' },
  incident: { url: 'ActionForms/IncidentCreation.php', name: 'subject-name',   street: 'location-street',   plate: 'veh-plate', date: 'inc-date', time: 'inc-time' },
  pursuit:  { url: 'ActionForms/PursuitCreation.php',  name: 'suspectName',    plate: 'suspVehPlate' },
  mva:      { url: 'ActionForms/mvaCreation.php',      name: 'u1-driver-name', street: 'collisionLocation' },
};

/* Free-text fields that are the officer's to write. Never filled, whatever asks. */
const NARRATIVE = new Set(['narrative', 'booking-notes', 'officer-notes', 'ticketDetails', 'final-notes', 'inc-narrative',
  'inc-outcome', 'officer-actions', 'subject-notes', 'followup-notes', 'pursuitNarrative', 'officerSummary',
  'officer-narrative', 'additional-notes', 'injury-summary', 'evidenceDesc', 'comments']);

const clean = (v, max = 120) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const pad = n => String(n).padStart(2, '0');

/**
 * The steps for one form. pick: { subject, plate, charges: [{ code, line, ticketable }],
 * call: { street, location, postal, time } }. Returns null for an unknown form.
 */
function plan(form, pick = {}) {
  if (!Object.prototype.hasOwnProperty.call(FORMS, form)) return null;
  const f = FORMS[form];
  const steps = [];
  const add = (id, value, how = 'text', label = '') => {
    if (!id || NARRATIVE.has(id) || value === '' || value == null || (Array.isArray(value) && !value.length)) return;
    steps.push({ id, value, how, label });
  };
  const call = pick.call || {};
  add(f.name, clean(pick.subject, 60), 'name', 'name');
  if (f.warrants && clean(pick.subject, 60)) steps[steps.length - 1].warrants = true;
  add(f.street, clean(call.location) || clean(call.street), 'text', 'location');
  add(f.plate, clean(pick.plate, 10).toUpperCase(), 'text', 'plate');
  const t = Number(call.time) * 1000;
  if (f.date && Number.isFinite(t) && t > 0) {
    const d = new Date(t);
    add(f.date, `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, 'text', 'date');
    add(f.time, `${pad(d.getHours())}:${pad(d.getMinutes())}`, 'text', 'time');
  }
  const charges = (Array.isArray(pick.charges) ? pick.charges : []).filter(c => c && clean(c.code, 40));
  if (f.charges) add(f.charges, charges.map(c => clean(c.line, 300)).filter(Boolean).slice(0, 6), 'charges', 'charges');
  if (f.ticketCharge) {
    const one = charges.find(c => c.ticketable);
    if (one) add(f.ticketCharge, clean(one.code, 40), 'ticketCharge', 'charge');
  }
  return { url: f.url, steps };
}

/**
 * The script that fills the form, run in the form's page once it has
 * loaded. It waits for the form to set itself up (and for a saved draft to
 * come back, which then wins), fills only empty fields, and says what it did.
 */
function script(steps) {
  return `(${fill.toString()})(${JSON.stringify(steps)})`;
}

/* Runs inside the MDT form page, not here. */
/* eslint-disable no-undef */
async function fill(steps) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(800);
  const fire = (el, types) => types.forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
  const done = [];
  for (const s of steps) {
    const el = document.getElementById(s.id);
    if (!el) continue;
    if (s.how === 'charges') {
      const cur = String(el.value || '').trim();
      const add = s.value.filter(l => !cur.includes(l));
      if (!add.length) continue;
      el.value = cur + (cur ? '\n' : '') + add.join('\n');
      fire(el, ['input', 'change']);
      if (typeof window.syncChargeDisplay === 'function') window.syncChargeDisplay(el.value);
      done.push(add.length === 1 ? '1 charge' : add.length + ' charges');
      continue;
    }
    if (s.how === 'ticketCharge') {
      const find = () => Array.from(el.options).find(o => { try { return JSON.parse(o.value).code === s.value; } catch (e) { return false; } });
      for (let i = 0; i < 30 && !find(); i++) await wait(200);   // the list loads after the page
      const opt = find();
      if (!opt || !window.jQuery || el.value) continue;
      window.jQuery(el).val(opt.value).trigger('change');
      window.jQuery(el).trigger({ type: 'select2:select', params: { data: { id: opt.value, text: opt.text } } });
      done.push('the charge');
      continue;
    }
    if (String(el.value || '').trim() !== '') continue;
    if (el.tagName === 'SELECT') {
      const want = String(s.value).toLowerCase();
      const opt = Array.from(el.options).find(o => o.value.toLowerCase() === want || o.text.toLowerCase() === want);
      if (!opt) continue;
      el.value = opt.value;
    } else el.value = s.value;
    fire(el, ['input', 'change', 'blur']);   // the name: the form looks the person up, as when picked from its list
    if (s.warrants && typeof window.fetchWarrantCharges === 'function') window.fetchWarrantCharges(s.value);
    if (s.how === 'name') await wait(500);
    done.push(s.label);
  }
  if (!done.length) return 0;
  const bar = document.createElement('div');
  bar.setAttribute('role', 'status');
  bar.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:99999;max-width:92vw;display:flex;gap:12px;align-items:center;'
    + 'background:#1e2f43;color:#effcff;border-left:4px solid #efc44b;border-radius:6px;padding:10px 14px;font:500 13px Montserrat,Segoe UI,Arial,sans-serif;'
    + 'box-shadow:0 8px 24px rgba(0,0,0,.5);';
  const text = document.createElement('span');
  text.textContent = 'Filled from the call: ' + done.join(', ') + '. Check it before you submit. The narrative is yours to write.';
  const x = document.createElement('button');
  x.type = 'button';
  x.textContent = 'OK';
  x.style.cssText = 'border:0;border-radius:4px;background:#efc44b;color:#13233c;font:600 12px Segoe UI,Arial,sans-serif;padding:4px 10px;cursor:pointer;';
  x.addEventListener('click', () => bar.remove());
  bar.append(text, x);
  document.body.appendChild(bar);
  setTimeout(() => bar.remove(), 15000);
  return done.length;
}

module.exports = { FORMS, NARRATIVE, plan, script };
