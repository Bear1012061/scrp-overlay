/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The CAD tab in the game's MDT (between Lookup and the SCRP MDT button).
   Left: me and my status, the active calls, and closed calls I was on.
   Right: the picked call, its timeline, Attach or Detach, and Write Log.

   Everything goes through the department MDT the player is signed in to
   (main.js asks from that page): MainPage/cad_tab_api.php. It acts as the
   signed-in officer only. Write Log asks it which form, person, plate and
   charges the call itself supports (each checked against the call's words
   on the server), the officer picks, and the form opens with only those
   filled in. Everything shown is set as text, never as HTML. */
(() => {
  const $ = id => document.getElementById(id);
  const main = $('cad'), left = $('cdLeft'), out = $('cdOut'), title = $('title');
  const POLL_MS = 4000;

  let shown = false, timer = null, state = null, sel = null, detail = null, draft = null, seq = 0, lastRight = '';

  /* ── Small helpers (the same pieces as lookup.js) ── */
  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat(3)) if (k != null && k !== false && k !== '') e.append(k instanceof Node ? k : String(k));
    return e;
  }
  function btn(cls, text, onClick, titleText) {
    const b = h('button', cls, text);
    b.type = 'button';
    if (titleText) b.title = titleText;
    b.addEventListener('click', e => { e.stopPropagation(); onClick(b); });
    return b;
  }
  const clean = s => String(s == null ? '' : s).trim();
  const word = (text, tone) => h('span', 'w ' + (tone || ''), text);
  const section = (name, ...kids) => h('div', 'sec', h('div', 'bh', name), kids);
  function row(label, value, opts = {}) {
    const v = value instanceof Node || Array.isArray(value) ? value : clean(value);
    const empty = v === '' || v == null || (Array.isArray(v) && !v.filter(Boolean).length);
    return h('div', 'f' + (opts.wide ? ' wide' : ''), h('span', null, label), h('div', null, empty ? '—' : v));
  }
  const place = c => [clean(c.location) || clean(c.street) || 'No location', c.postal ? 'Postal ' + c.postal : ''].filter(Boolean).join(' · ');
  function clock(ts) {
    if (!ts) return '';
    return new Date(ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  function ago(ts) {
    if (!ts) return '';
    const m = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60));
    return m < 1 ? 'now' : m < 60 ? m + 'm ago' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm ago';
  }
  const TONE = { Available: 'green', Enroute: 'blue', Arrived: 'blue', Busy: 'amber', 'Traffic Stop': 'orange', Unavailable: 'red' };
  const PRIO = { 1: 'red', 2: 'amber', 3: 'green' };
  const allCalls = () => state ? [...(state.calls || []), ...(state.recent || [])] : [];

  /* ── Showing and hiding (mdt.js) ── */
  window.cadShow = on => {
    main.hidden = !on;
    if (on && !shown) {
      shown = true;
      setTitle();
      if (!state) left.replaceChildren(h('div', 'msg', h('div', 'spin'), 'Loading the CAD…'));
      refresh();
      clearInterval(timer);
      timer = setInterval(refresh, POLL_MS);
    } else if (!on && shown) {
      shown = false;
      clearInterval(timer);
    }
    if (on) setTitle();
  };
  window.cadBack = () => {
    if (draft) { draft = null; lastRight = ''; drawRight(); return true; }
    if (sel != null) { sel = null; detail = null; lastRight = ''; drawLeft(); drawRight(); return true; }
    return false;
  };
  window.cadOpen = id => {   // from a call alert
    id = Number(id);
    if (!(id > 0)) return;
    sel = null; draft = null;
    pick(id);
  };
  function setTitle() {
    if (!shown) return;
    const c = detail || allCalls().find(x => x.id === sel);
    title.textContent = draft ? 'CAD · Write Log' : c ? 'CAD · ' + c.type : 'CAD';
  }

  /* ── Reading ── */
  function signIn(head, body) {
    state = null;
    left.replaceChildren(h('div', 'msg', h('b', null, head), body,
      h('div', null, btn('go', 'Open SCRP MDT', () => window.overlay.tab('mdt')))));
    out.replaceChildren();
  }
  async function refresh() {
    if (!shown) return;
    const r = await window.overlay.cad('state');
    if (!shown) return;
    if (r.signin) return signIn('Sign in to your MDT first', 'The CAD tab uses your department MDT sign-in.');
    const d = r.data;
    if (r.error || !d || d.ok === false) {
      if (!state) left.replaceChildren(h('div', 'msg', h('b', null, "Couldn't reach the CAD"), (d && d.error) || 'Trying again in a moment.'));
      return;
    }
    state = d;
    // Open on the call I'm on, if I'm on one.
    if (sel == null) { const mine = (d.calls || []).find(c => c.mine); if (mine) sel = mine.id; }
    drawLeft();
    if (sel != null && !draft) await loadCall(sel);
    else if (sel == null) drawRight();
    setTitle();
  }
  async function loadCall(id) {
    const mySeq = ++seq;
    const r = await window.overlay.cad('call', id);
    if (mySeq !== seq || sel !== id || draft) return;
    if (r.data && r.data.ok) detail = r.data.call;
    else if (r.data && r.data.ok === false) { detail = null; sel = null; drawLeft(); }
    drawRight();
    setTitle();
  }
  function pick(id) {
    if (sel === id && !draft) return;
    sel = id; draft = null; lastRight = '';
    detail = allCalls().find(c => c.id === id) || null;   // drawn at once, the timeline follows
    drawLeft(); drawRight(); setTitle();
    loadCall(id);
  }

  /* ── Left: me, then the calls ── */
  function drawLeft() {
    if (!state) return;
    const me = state.me || {};
    const tone = TONE[me.status] || '';
    const stats = h('div', 'stats', (state.statuses || []).map(s => {
      const b = btn('sbtn ' + (TONE[s] || '') + (s === me.status ? ' on' : ''), s, async () => {
        me.status = s; drawLeft();   // shown at once; the CAD's answer follows
        const r = await window.overlay.cad('status', s);
        if (r.data && r.data.ok === false) flash(r.data.error || "The CAD didn't take that status.");
        refresh();
      });
      return b;
    }));
    const nodes = [
      section('My Unit',
        h('div', 'unit', h('div', 'who', me.name || 'Unknown', me.roblox && me.roblox.toLowerCase() !== String(me.name || '').toLowerCase() ? h('small', null, '@' + me.roblox) : null),
          word((me.status || 'Available').toUpperCase(), tone)),
        stats),
    ];
    const calls = state.calls || [];
    nodes.push(section('Active Calls' + (calls.length ? ' (' + calls.length + ')' : ''),
      calls.length ? h('div', 'clist', calls.map(callRow)) : h('div', 'none', 'No active calls')));
    if ((state.recent || []).length) nodes.push(section('Your Closed Calls', h('div', 'clist', state.recent.map(callRow))));
    left.replaceChildren(...nodes);
  }
  function callRow(c) {
    const units = c.units || [];
    const right = c.closed ? word('CLOSED', '') : c.mine ? word('ON CALL', 'blue') : units.length ? units.length + (units.length === 1 ? ' unit' : ' units') : word('NO UNITS', 'amber');
    const b = h('button', 'crow' + (c.id === sel ? ' sel' : ''),
      h('span', 'p', word('P' + c.priority, PRIO[c.priority])),
      h('div', 't', c.type),
      h('div', 's', place(c) + ' · ' + ago(c.time)),
      h('div', 'r', right));
    b.type = 'button';
    b.addEventListener('click', () => pick(c.id));
    return b;
  }

  /* ── Right: the call ── */
  function drawRight() {
    if (draft) return drawDraft();
    if (!state) return;
    const c = detail;
    if (!c) {
      lastRight = '';
      out.replaceChildren(h('div', 'msg', h('b', null, 'No call picked'), 'Pick a call on the left. The one you are on opens here by itself.'));
      return;
    }
    // Redraw only when something changed, so the list under the mouse holds still.
    const sig = JSON.stringify(c);
    if (sig === lastRight) return;
    lastRight = sig;
    const units = c.units || [];
    const acts = [];
    if (!c.closed) {
      acts.push(c.mine
        ? btn('ghost', 'Detach', () => act('detach', c.id), 'Leave this call')
        : btn('go', 'Attach', () => act('attach', c.id), 'Join this call'));
    }
    acts.push(btn('go', 'Write Log', () => startDraft(c), 'Start the report for this call'));
    const tl = (c.timeline || []).slice().reverse();
    out.replaceChildren(
      h('div', 'hero', h('div', 'ctitle', c.type),
        h('div', 'csub', word('P' + c.priority, PRIO[c.priority]), ' · #' + c.id, c.closed ? [' · ', word('CLOSED', '')] : null)),
      h('div', 'grid', [
        row('Loc', clean(c.location) || clean(c.street), { wide: true }),
        row('Postal', c.postal),
        row('Time', c.time ? clock(c.time) + ' · ' + ago(c.time) : ''),
        row('Units', units.length ? units.join(', ') : 'None yet', { wide: true }),
        row('Notes', c.notes, { wide: true }),
      ]),
      h('div', 'acts', acts),
      c.timeline ? section('Timeline', tl.length ? tl.map(e => h('div', 'tl', h('span', 'd', clock(e.ts)), h('div', 't', e.text), h('span', 'b', e.by || '')))
        : h('div', 'none', 'Nothing logged yet')) : h('div', 'msg', h('div', 'spin')));
  }
  async function act(kind, id) {
    const r = await window.overlay.cad(kind, id);
    if (r.data && r.data.ok === false) flash(r.data.error || 'That did not go through.');
    lastRight = '';
    await refresh();
  }
  function flash(text) {
    const m = h('div', 'hint red', text);
    out.prepend(m);
    setTimeout(() => m.remove(), 5000);
  }

  /* ── Write Log ── */
  async function startDraft(c) {
    draft = { call: c, data: null, form: null, subject: '', plate: '', charges: new Set(), near: [], typed: '' };
    lastRight = '';
    setTitle();
    drawDraft();
    const mine = draft;
    const [r, n] = await Promise.all([window.overlay.cad('draft', c.id), window.overlay.lookup('nearby').catch(() => ({}))]);
    if (draft !== mine) return;
    if (!r.data || r.data.ok === false) { draft.error = (r.data && r.data.error) || "Couldn't reach the CAD."; return drawDraft(); }
    const d = draft.data = r.data;
    draft.near = ((n && n.data && n.data.people) || []).slice(0, 4);
    draft.form = d.form || null;
    const who = (d.people || []).find(p => p.role === 'suspect' || p.role === 'driver');
    draft.subject = who ? who.name : '';
    draft.plate = (d.plates || [])[0] ? d.plates[0].plate : '';
    pickCharges();
    drawDraft();
  }
  // Arrest: every charge the call supports, ticked. Citation: the first one it can carry.
  function pickCharges() {
    const all = (draft.data && draft.data.charges) || [];
    const list = draft.form === 'arrest' ? all : draft.form === 'ticket' ? all.filter(c => c.ticketable).slice(0, 1) : [];
    draft.charges = new Set(list.map(c => c.code));
  }
  function chip(text, sub, on, onClick, titleText) {
    return btn('chip' + (on ? ' on' : ''), [text, sub ? h('small', null, sub) : null], onClick, titleText);
  }
  function drawDraft() {
    const dr = draft, c = dr.call, d = dr.data;
    const head = h('div', 'hero', h('div', 'ctitle', 'Write Log'), h('div', 'csub', c.type + ' · ' + place(c)));
    if (dr.error) return out.replaceChildren(head, h('div', 'msg', h('b', null, "Couldn't start the log"), dr.error));
    if (!d) return out.replaceChildren(head, h('div', 'msg', h('div', 'spin'), 'Reading the call…'));

    const nodes = [head];
    nodes.push(section('Report', h('div', 'chips', (d.forms || []).map(f =>
      chip(f.label, f.key === d.form ? 'Suggested' : '', dr.form === f.key, () => { dr.form = f.key; pickCharges(); drawDraft(); })))));

    // The person: named in the call, or near me in game, or typed.
    const people = [];
    for (const p of d.people || []) people.push({ name: p.name, sub: p.role ? p.role.charAt(0).toUpperCase() + p.role.slice(1) : 'In the call', why: '"' + p.quote + '"' });
    for (const p of dr.near) if (!people.some(x => x.name.toLowerCase() === p.username.toLowerCase())) people.push({ name: p.username, sub: p.distance + ' studs away', why: 'Near you in game' });
    const typed = h('input', 'typed');
    typed.placeholder = 'Or type a name';
    typed.maxLength = 60;
    typed.value = dr.typed;
    typed.addEventListener('input', () => { dr.typed = typed.value; dr.subject = clean(typed.value); for (const b of out.querySelectorAll('.subj .chip')) b.classList.remove('on'); });
    nodes.push(section('Subject', h('div', 'chips subj', people.map(p =>
      chip(p.name, p.sub, dr.subject === p.name, () => { dr.subject = dr.subject === p.name ? '' : p.name; dr.typed = ''; drawDraft(); }, p.why)), typed)));

    if ((d.plates || []).length && dr.form !== 'mva' && dr.form !== 'arrest') {
      nodes.push(section('Plate', h('div', 'chips', d.plates.map(p =>
        chip(p.plate, 'In the call', dr.plate === p.plate, () => { dr.plate = dr.plate === p.plate ? '' : p.plate; drawDraft(); }, '"' + p.quote + '"')))));
    }

    if (dr.form === 'arrest' || dr.form === 'ticket') {
      const list = dr.form === 'ticket' ? (d.charges || []).filter(x => x.ticketable) : (d.charges || []);
      nodes.push(section(dr.form === 'ticket' ? 'Charge' : 'Charges', list.length ? list.map(x => {
        const on = dr.charges.has(x.code);
        return btn('chg' + (on ? ' on' : ''), [h('span', 'box', on ? '✓' : '○'), h('div', null, h('div', 't', '[' + x.code + '] ' + x.charge), h('div', 's', 'From the call: "' + x.quote + '"'))], () => {
          if (dr.form === 'ticket') dr.charges = on ? new Set() : new Set([x.code]);
          else if (on) dr.charges.delete(x.code); else dr.charges.add(x.code);
          drawDraft();
        });
      }) : h('div', 'none', d.ai === 'off' ? 'Gemini did not answer, so no charges were suggested.' : d.ai === 'busy' ? 'Too many logs started in the last few minutes for suggestions. Add charges on the form.' : 'The call does not describe anything to charge. Add them on the form.')));
    }

    const fills = ['the name (the form pulls their licence, description and car)', 'the location'];
    if (dr.form === 'incident') fills.push('the date and time');
    if (dr.plate && dr.form !== 'mva' && dr.form !== 'arrest') fills.push('the plate');
    if (dr.form === 'arrest' && dr.charges.size) fills.push(dr.charges.size === 1 ? 'the charge you kept' : 'the ' + dr.charges.size + ' charges you kept');
    if (dr.form === 'ticket' && dr.charges.size) fills.push('the charge');
    nodes.push(h('div', 'hint', 'Fills ' + fills.slice(0, -1).join(', ') + ' and ' + fills[fills.length - 1] + '. Only empty fields. The narrative stays blank for you.'));

    const open = btn('go', 'Open Form', async b => {
      b.disabled = true;
      b.textContent = 'Opening…';
      const charges = (d.charges || []).filter(x => dr.charges.has(x.code)).map(x => ({ code: x.code, line: x.line, ticketable: x.ticketable }));
      const ok = await window.overlay.cadForm(dr.form, { subject: dr.subject, plate: dr.plate, charges, call: d.call });
      draft = null; lastRight = '';
      if (!ok) flash('The form opened, but nothing was filled. Check you are signed in to the MDT.');
    });
    if (!dr.form) { open.disabled = true; open.title = 'Pick a report first'; }
    nodes.push(h('div', 'acts', btn('ghost', 'Cancel', () => window.cadBack()), open));
    out.replaceChildren(...nodes);
  }
})();
