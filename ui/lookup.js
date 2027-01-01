/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The Lookup tab in the game's MDT (between the game's own buttons and
   the SCRP MDT button). Left: a search box and the civilians closest to
   you in game. Right: everything on file for a person or plate, laid out
   like the game's Search Records page, plus where they are in game now.

   All of it comes through the department MDT the player is signed in to
   (main.js asks from that page): plate_watch_api.php?action=nearby|locate
   for the live game, suspect_lookup.php for the records. Nothing here
   writes anything. Everything shown is set as text, never as HTML. */
(() => {
  const $ = id => document.getElementById(id);
  const main = $('lookup'), form = $('lkForm'), input = $('lkQ'), out = $('lkOut'), nearEl = $('lkNear');
  const recentEl = $('lkRecent'), title = $('title');
  const NEAR_MS = 5000;   // ER:LC's own data only changes about every 5 to 6 seconds

  let shown = false, nearTimer = null, nearPeople = [], current = null, seq = 0;
  const back = [];   // earlier searches, for the Back button

  /* ── Small helpers ── */
  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids.flat(3)) if (k != null && k !== false && k !== '') e.append(k instanceof Node ? k : String(k));
    return e;
  }
  const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const clean = s => String(s == null ? '' : s).trim();
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const looksLikePlate = q => /^[a-z0-9 -]{2,9}$/i.test(q) && /\d/.test(q) && !/\s{2}/.test(q);
  const place = p => [p.street || 'Off road', p.postal ? 'Postal ' + p.postal : ''].filter(Boolean).join(' · ');
  /* A word in the colour of what it means: red (wanted, warrant, stolen),
     orange (BOLO, trespassed), amber (expired, suspended), green (valid),
     blue (worth knowing). */
  const word = (text, tone) => h('span', 'w ' + (tone || ''), text);
  const sep = list => list.filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]));

  function when(v) {
    if (v == null || v === '') return '';
    const t = typeof v === 'number' || /^\d{9,}$/.test(String(v)) ? Number(v) * 1000 : Date.parse(String(v).replace(' ', 'T'));
    if (!Number.isFinite(t)) return String(v);
    const d = new Date(t), now = new Date();
    return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  }
  const past = v => { const t = Date.parse(String(v || '').replace(' ', 'T')); return Number.isFinite(t) && t < Date.now(); };
  function age(dob) {
    const t = Date.parse(String(dob || '')); if (!Number.isFinite(t)) return '';
    const a = Math.floor((Date.now() - t) / (365.25 * 864e5));
    return a > 0 && a < 120 ? String(a) : '';
  }

  /* A plate that runs itself when clicked. */
  function plateBtn(plate, tone, big) {
    const p = clean(plate).toUpperCase();
    if (!p) return null;
    const b = h('button', 'plate' + (tone ? ' ' + tone : '') + (big ? ' big' : ''), p);
    b.type = 'button';
    b.title = 'Run ' + p;
    b.addEventListener('click', e => { e.stopPropagation(); run(p, true, true); });
    return b;
  }
  function nameBtn(name) {
    const b = h('button', 'link', name);
    b.type = 'button';
    b.addEventListener('click', e => { e.stopPropagation(); run(name); });
    return b;
  }
  const plateTone = reasons => (reasons || []).some(r => r.code === 'stolen') ? 'red' : (reasons || []).length ? 'orange' : '';

  // Why someone or a car is flagged, as coloured words.
  const REASON_TONE = { stolen: 'red', warrant: 'red', wanted: 'red', bolo: 'orange' };
  const reasonWords = reasons => (reasons || []).map(r => word(r.code === 'wanted' ? String(r.label || '').replace('★', ' ★') : (r.label || String(r.code).toUpperCase()), r.code === 'wanted' ? 'gold' : REASON_TONE[r.code] || 'amber'));
  const dedupe = rs => { const seen = new Set(); return rs.filter(r => { const k = r.code + (r.label || ''); if (seen.has(k)) return false; seen.add(k); return true; }); };

  /* The game's pieces: a section bar, a label-and-value row, a list row. */
  const section = (name, ...kids) => h('div', 'sec', h('div', 'bh', name), kids);
  function row(label, value, opts = {}) {
    const v = value instanceof Node || Array.isArray(value) ? value : clean(value);
    const empty = v === '' || v == null || (Array.isArray(v) && !v.filter(Boolean).length);
    return h('div', 'f' + (opts.wide ? ' wide' : ''), h('span', opts.label || '', label), h('div', opts.tone || '', empty ? '—' : v));
  }
  const lrow = (d, main, sub, right) => h('div', 'lrow', h('span', 'd', d || ''), h('div', null, h('div', 't', main), sub ? h('div', 's', sub) : null), h('div', 'r', right));

  function vehicleRow(v) {
    const button = h('button', 'lrow vehicle',
      h('span', 'plate' + (v.stolen ? ' red' : v.bolo ? ' orange' : ''), v.plate),
      h('span', null, h('span', 't', v.title || 'Vehicle'),
        h('span', 's', sep([v.regExpires ? 'Reg ' + when(v.regExpires) : '', v.insurer || '', v.fromReports ? 'Seen on reports' : '']))),
      h('span', 'r', sep([v.stolen ? word('STOLEN', 'red') : null, v.bolo ? word('BOLO', 'orange') : null,
        v.known ? (v.regExpired ? word('REG EXPIRED', 'amber') : word('ON FILE', 'green')) : null,
        v.known && v.insExpired ? word('INS EXPIRED', 'amber') : null, v.out ? word('OUT NOW', 'blue') : null])));
    button.type = 'button';
    button.title = 'View registration for ' + v.plate;
    button.onclick = () => run(v.plate, true, true);
    return button;
  }

  /* ── Showing and hiding (mdt.js) ── */
  window.lookupShow = on => {
    main.hidden = !on;
    if (on && !shown) {
      shown = true;
      setTitle();
      drawRecent();
      if (!current) home();
      refreshNear();
      clearInterval(nearTimer);
      nearTimer = setInterval(refreshNear, NEAR_MS);   // keys 1 to 9 open someone nearby; letters go to the search box
    } else if (!on && shown) {
      shown = false;
      clearInterval(nearTimer);
    }
    if (on) setTitle();
  };
  window.lookupBack = () => {
    if (back.length) { const previous = back.pop(); run(previous.q, false, previous.plateOnly); return true; }
    if (current) { current = null; input.value = ''; ++seq; home(); setTitle(); return true; }
    return false;
  };
  window.lookupRun = q => run(q, true, true);
  function setTitle() { if (shown) title.textContent = current ? (current.plateOnly ? 'Plate · ' : 'Lookup · ') + current.q : 'Lookup'; }

  /* ── Nearby civilians ── */
  function signInButton() {
    const b = h('button', 'go', 'Open SCRP MDT');
    b.type = 'button';
    b.addEventListener('click', () => window.overlay.tab('mdt'));
    return b;
  }
  function nearMsg(head, body, signIn) {
    nearPeople = [];
    nearEl.replaceChildren(h('div', 'msg', h('b', null, head), body, signIn ? h('div', null, signInButton()) : null));
  }
  async function refreshNear() {
    if (!shown) return;
    const r = await window.overlay.lookup('nearby');
    if (!shown) return;
    if (r.signin) return nearMsg('Sign in to your MDT first', 'Lookup uses your department MDT sign-in.', true);
    const d = r.data;
    if (r.error || !d || d.ok === false) return nearMsg("Couldn't reach the MDT", 'Trying again in a moment.');
    if (!d.in_game) return nearMsg("You're not in the server", d.players ? plural(d.players, 'player') + ' in game right now.' : 'Nobody is in game right now.');
    nearPeople = d.people || [];
    if (!nearPeople.length) return nearEl.replaceChildren(h('div', 'msg', h('b', null, 'No civilians in game'), 'Everyone in the server is on a team.'));
    nearEl.replaceChildren(...nearPeople.map(nearRow));
  }
  function nearRow(p, i) {
    const car = (p.vehicles || [])[0];
    const reasons = dedupe([...(p.flags || []), ...(p.vehicles || []).flatMap(v => v.reasons || [])]);
    const d = Number(p.distance);
    const row = h('button', 'nrow',
      h('span', 'nkey', i < 9 ? i + 1 : ''),
      h('span', 'who' + (reasons.some(r => r.code !== 'bolo') ? ' red' : reasons.length ? ' orange' : ''), p.username),
      h('span', 'where', sep([place(p), car ? car.plate : 'No car out'])),
      h('span', 'right', h('div', 'dist', Number.isFinite(d) ? d + ' studs' : ''), reasons.length ? h('div', 'flags', reasonWords(reasons)) : null));
    row.type = 'button';
    row.title = 'Look up ' + p.username;
    row.addEventListener('click', () => run(p.username));
    return row;
  }

  /* ── Recent searches ── */
  const historyKey = 'lookup.recent';
  const sameSearch = (a, b) => a.plateOnly === b.plateOnly && a.q.toLowerCase() === b.q.toLowerCase();
  function recent() {
    try {
      return JSON.parse(localStorage.getItem(historyKey) || '[]')
        .map(x => typeof x === 'string' ? { q: x, plateOnly: false } : x)
        .filter(x => typeof x?.q === 'string' && typeof x.plateOnly === 'boolean').slice(0, 6);
    } catch { return []; }
  }
  function remember(search) {
    const list = [search, ...recent().filter(x => !sameSearch(x, search))].slice(0, 6);
    try { localStorage.setItem(historyKey, JSON.stringify(list)); } catch { /* private */ }
    drawRecent();
  }
  function drawRecent() {
    recentEl.replaceChildren();
    const list = recent();
    if (!list.length) return;
    recentEl.append(h('span', null, 'Recent'));
    for (const { q, plateOnly } of list) {
      const b = h('button', null, plateOnly ? 'Plate · ' + q : q);
      b.type = 'button';
      b.onclick = () => run(q, true, plateOnly);
      recentEl.append(b);
    }
    const clear = h('button', null, 'Clear');
    clear.type = 'button';
    clear.title = 'Clear recent searches on this device';
    clear.onclick = () => {
      try { localStorage.removeItem(historyKey); } catch { /* private */ }
      back.length = 0;
      current = null;
      ++seq;
      input.value = '';
      drawRecent();
      home();
      setTitle();
    };
    recentEl.append(clear);
  }

  /* ── Home ── */
  function home() {
    out.replaceChildren(h('div', 'msg', h('b', null, 'Search Records'),
      'Type a name, username or plate, or pick someone nearby.',
      h('p', null, '1 to 9 open someone nearby. Esc goes back.')));
  }

  /* ── A search ── */
  async function run(q, push = true, plateOnly = false) {
    q = clean(q);
    if (q.length < 2) { input.focus(); return; }
    if (plateOnly || looksLikePlate(q)) q = q.toUpperCase();
    const search = { q, plateOnly };
    if (push && current && !sameSearch(current, search)) back.push(current);
    if (back.length > 20) back.shift();
    current = search;
    input.value = q;
    input.blur();
    remember(search);
    setTitle();
    const my = ++seq;
    out.replaceChildren(h('div', 'msg', h('div', 'spin'), 'Searching…'));
    const [s, l] = await Promise.all([window.overlay.lookup('search', q), window.overlay.lookup('locate', q)]);
    if (my !== seq) return;
    if (s.signin) return out.replaceChildren(h('div', 'msg', h('b', null, 'Sign in to your MDT first'), 'Lookup uses your department MDT sign-in.', h('div', null, signInButton())));
    if (s.error || !s.data || s.data.success === false) {
      return out.replaceChildren(h('div', 'msg', h('b', null, "Couldn't search"), (s.data && s.data.error) || 'The MDT didn\'t answer. Try again.'));
    }
    const live = (l.data && Array.isArray(l.data.matches)) ? l.data.matches : [];
    out.replaceChildren(...result(q, s.data, live, plateOnly));
    out.scrollTop = 0;
  }

  /* Who the search is about: the civilian's own record and the one built
     from reports, matched by name, best match first. */
  function candidates(q, d) {
    const qk = key(q);
    const list = [];
    for (const r of d.portal || []) {
      const raw = r.raw || {};
      list.push({ name: r.name, portal: r, report: null, names: [r.name, raw.roblox_username, raw.discord_username, ...(r.name_keys || [])],
        plates: (r.vehicles || []).map(v => v.plate) });
    }
    for (const p of d.people || []) {
      const same = list.find(c => c.names.some(n => key(n) && key(n) === key(p.name)));
      if (same && !same.report) { same.report = p; same.plates.push(...(p.vehicles || []).map(v => v.plate)); continue; }
      list.push({ name: p.name, portal: null, report: p, names: [p.name], plates: (p.vehicles || []).map(v => v.plate) });
    }
    const score = c => (c.names.some(n => key(n) === qk) ? 4 : 0) + (c.plates.some(p => key(p) === qk) ? 4 : 0) + (c.names.some(n => key(n).includes(qk)) ? 1 : 0);
    return list.map((c, i) => ({ c, s: score(c), i })).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.c);
  }

  function result(q, d, live, plateOnly) {
    const nodes = [];
    const list = candidates(q, d);
    let person = list[0] || null;
    const qk = key(q);

    let registered = false;
    const plate = plateOnly || looksLikePlate(q) ||
      list.some(c => c.plates.some(p => key(p) === qk)) ||
      (d.stolen_vehicles || []).some(v => key(v.plate) === qk) ||
      live.some(m => m.matched === 'plate' && m.exact);

    // Plate return first, when a plate was run.
    if (plate) {
      const plateLive = live.find(m => m.matched === 'plate' && m.exact) || null;
      const ret = plateReturn(q, d, list, plateLive);
      if (ret) nodes.push(ret.node);
      if (ret) { person = ret.owner; registered = ret.registered; }
      if (!ret && (plateOnly || !person)) {
        nodes.push(h('div', 'msg', h('b', null, 'No record of ' + q.toUpperCase()), 'No matching registration or active vehicle found.'));
        return nodes;
      }
      if (ret && !person) return nodes;   // in game only, with nobody on file to show below it
    }

    // The person.
    const names = person ? person.names.map(key).filter(Boolean) : [qk];
    const liveP = live.find(m => names.includes(key(m.username))) || (plate ? null : live.find(m => m.exact && m.matched === 'name')) || null;
    if (!person && !liveP && !(d.warrants || []).length && !(d.citations || []).length && !(d.arrests || []).length && !(d.records || []).length) {
      nodes.push(h('div', 'msg', h('b', null, 'No records found'), 'Nothing on file for ' + q + ', and nobody in game by that name.'));
      return nodes;
    }
    if (registered) nodes.push(h('div', 'bh', 'Registered Owner'));
    nodes.push(...personBlock(q, person, liveP, d, plate ? qk : ''));
    const others = list.filter(c => c !== person).map(c => c.name).filter((n, i, a) => n && a.indexOf(n) === i);
    if (others.length) nodes.push(h('div', 'also', 'Also matched', others.slice(0, 6).map(nameBtn)));
    return nodes;
  }

  /* ── Plate return ── */
  function plateReturn(q, d, list, liveM) {
    const qk = key(q);
    let veh = null, owner = null;
    for (const c of list) {
      const pv = c.portal && (c.portal.vehicles || []).find(v => key(v.plate) === qk);
      if (pv) { veh = { title: pv.title, alert: pv.alert || {}, fields: pv.fields || [], raw: pv.raw || {} }; owner = c; break; }
    }
    if (!veh) {
      const sv = (d.stolen_vehicles || []).find(v => key(v.plate) === qk);
      if (sv) veh = { title: sv.vehicle, alert: sv, fields: [], raw: {}, ownerName: sv.owner };
    }
    if (!veh) {
      for (const c of list) {
        const rv = c.report && (c.report.vehicles || []).find(v => key(v.plate) === qk);
        if (rv) { veh = { title: [rv.year, rv.color, rv.make, rv.model || rv.name].filter(Boolean).join(' '), alert: rv.alert || {}, fields: [], raw: rv, fromReports: true }; owner = c; break; }
      }
    }
    if (!veh && !liveM) return null;

    const liveCar = liveM && (liveM.vehicles || []).find(v => key(v.plate) === qk);
    const a = (veh && veh.alert) || {};
    const reasons = (liveCar && liveCar.reasons) || [];
    const stolen = a.stolen || reasons.some(r => r.code === 'stolen');
    const bolos = reasons.filter(r => r.code === 'bolo');
    const ownerName = (owner && owner.name) || (veh && veh.ownerName) || '';
    const fv = l => clean(((veh && veh.fields) || []).find(f => f.label === l)?.value);
    const status = stolen ? word('STOLEN', 'red') : bolos.length ? word('BOLO', 'orange') : !veh ? word('NO RECORD', 'amber') : word('NO WANTS', 'green');
    const otherDriver = liveM && owner && !veh.fromReports && !owner.names.some(n => key(n) === key(liveM.username));

    const rows = [
      row('Veh', (veh && veh.title) || (liveCar && [liveCar.color, liveCar.vehicle].filter(Boolean).join(' ')), { wide: true }),
      row(veh?.fromReports ? 'Report' : 'Owner', ownerName ? nameBtn(ownerName) : 'Unknown', { wide: true }),
      row('Status', [status, a.stolen ? h('span', 'sub', ' · ' + (clean(a.stolen_details) || 'Reported stolen by the owner')) : null], { wide: true }),
      ...bolos.map(r => row('BOLO', r.detail || 'On an active BOLO', { wide: true, label: 'orange' })),
    ];
    if (owner && veh && !veh.fromReports) {
      rows.push(row('Reg', [a.reg_expired ? word('EXPIRED', 'amber') : fv('Registration expires') ? word('VALID', 'green') : 'On file', fv('Registration expires') ? h('span', 'sub', ' · ' + when(fv('Registration expires'))) : null]));
      rows.push(row('Ins', [a.ins_expired ? word('EXPIRED', 'amber') : fv('Insurance carrier') || fv('Insurance expires') ? 'On file' : 'Unknown', fv('Insurance carrier') ? h('span', 'sub', ' · ' + fv('Insurance carrier')) : null]));
      if (fv('Insurance expires')) rows.push(row('Ins expires', when(fv('Insurance expires'))));
      if (fv('VIN')) rows.push(row('VIN', fv('VIN'), { wide: true }));
      if (fv('Notes')) rows.push(row('Notes', fv('Notes'), { wide: true }));
    }
    if (liveM) {
      rows.push(h('div', 'cut'));
      rows.push(row('Driver', [nameBtn(liveM.username), otherDriver ? h('span', 'sub', ' · ') : null, otherDriver ? word('NOT THE OWNER', stolen ? 'red' : 'amber') : null], { wide: true }));
      rows.push(row('Where', place(liveM), { wide: true }));
      rows.push(row('Dist', liveM.distance != null ? liveM.distance + ' studs' : ''));
      rows.push(row('Stars', liveM.wanted_stars ? word('★'.repeat(Math.min(5, liveM.wanted_stars)), 'gold') : 'None'));
    }
    const node = section('Plate Return',
      h('div', 'hero', plateBtn(q, stolen ? 'red' : bolos.length ? 'orange' : '', true)),
      h('div', 'grid', rows));
    return { node, owner, registered: !!owner && !veh.fromReports };
  }

  /* ── Person ── */
  function sectionsOf(portal) {
    const m = {};
    for (const s of (portal && portal.sections) || []) { m[s.title] = {}; for (const f of s.fields || []) m[s.title][f.label] = f.value; }
    return m;
  }

  function personBlock(q, c, liveP, d, platePlate) {
    const nodes = [];
    const sec = sectionsOf(c && c.portal);
    const g = (s, l) => clean((sec[s] || {})[l]);
    const rep = (c && c.report) || {};
    const name = g('Identity', 'Full name') || (c && c.name) || (liveP && liveP.username) || q;
    const roblox = g('Identity', 'Roblox') || (liveP && liveP.username) || '';
    const stars = (liveP && liveP.wanted_stars) || 0;
    const warrants = d.warrants || [];
    const liveWarrant = liveP && (liveP.flags || []).some(f => f.code === 'warrant');

    // The game's top: WANTED and the stars, then "@ username".
    const status = stars > 0 ? h('div', 'status red', 'WANTED')
      : warrants.length || liveWarrant ? h('div', 'status red', 'ACTIVE WARRANT')
      : !c ? h('div', 'status', 'NO RECORD')
      : h('div', 'status green', 'NO WANTS');
    nodes.push(h('div', 'hero', status,
      liveP ? h('div', 'stars', '★'.repeat(Math.min(5, stars)), h('i', null, '★'.repeat(Math.max(0, 5 - stars)))) : null,
      h('div', 'at', h('span', null, '@'), h('div', null, roblox || name), h('span'))));

    // Alerts: only what needs attention, label in its colour.
    const alerts = [];
    const alert = (tone, label, ...text) => alerts.push(row(label, sep(text), { wide: true, label: tone }));
    for (const w of warrants) alert('red', 'Warrant', clean(w.charges) || 'Active warrant', w.name && key(w.name) !== key(name) ? w.name : '', w.dateIssued ? 'issued ' + when(w.dateIssued) : '');
    if (liveWarrant && !warrants.length) alert('red', 'Warrant', 'On the warrant board');
    const vehicles = vehiclesOf(c, liveP);
    for (const v of vehicles) if (v.stolen && key(v.plate) !== platePlate) alert('red', 'Stolen', [v.plate, v.title].filter(Boolean).join(' '), v.details);   // the plate run says it already
    for (const v of (liveP && liveP.vehicles) || []) for (const r of v.reasons || []) if (r.code === 'bolo') alert('orange', 'BOLO', v.plate, r.detail);
    const dlStatus = g('Driver Licence', 'Status');
    const dlExpires = g('Driver Licence', 'Expires');
    const dlBad = /suspend|revok|cancel|expired|invalid/i.test(dlStatus) || (dlExpires && past(dlExpires));
    if (dlBad) alert('amber', 'Licence', /suspend|revok|cancel|expired|invalid/i.test(dlStatus) ? dlStatus : 'Expired ' + when(dlExpires));
    for (const v of vehicles) {
      if (v.regExpired) alert('amber', 'Reg', v.plate + ' expired' + (v.regExpires ? ' ' + when(v.regExpires) : ''));
      if (v.insExpired) alert('amber', 'Ins', v.plate + ' expired' + (v.insExpires ? ' ' + when(v.insExpires) : ''));
    }
    for (const t of (d.trespass_notices || []).filter(t => t.status === 'active')) {
      alert('orange', 'Trespass', clean(t.property_name) || clean(t.property_address) || 'A property', t.indefinite ? 'no end date' : t.expires_at ? 'until ' + when(t.expires_at) : '');
    }
    for (const f of (d.firearms || []).filter(f => f.is_stolen)) alert('red', 'Gun', 'Stolen', f.gun_name, f.serial);
    if (alerts.length) nodes.push(section('Alerts', h('div', 'grid', alerts)));

    // Information, the game's rows with more in them.
    if (c) {
      const dl = g('Driver Licence', 'DL number') || rep.dl_number;
      const dlState = g('Driver Licence', 'Issuing state') || rep.dl_state;
      const dob = g('Identity', 'DOB') || rep.dob;
      const addr = [g('Contact', 'Address') || rep.address, g('Contact', 'City / State / ZIP') || rep.city_state_zip].filter(Boolean).join(', ');
      const pair = (a, av, b, bv, opts) => (clean(av) || clean(bv)) ? [row(a, av), row(b, bv, opts)] : [];
      const ccw = /yes/i.test(g('Background', 'CCW permit'));
      const info = [
        row('Name', name, { wide: true }),
        ...(g('Identity', 'Known aliases') ? [row('AKA', g('Identity', 'Known aliases'), { wide: true })] : []),
        ...pair('DOB', dob, 'Age', age(dob)),
        ...pair('Occ', g('Background', 'Occupation') || g('Background', 'Employer'), 'Phone', g('Contact', 'Phone') || rep.phone),
        ...(addr ? [row('Add', addr, { wide: true })] : []),
        h('div', 'cut'),
        ...(dl || dlStatus ? [row('DL', dl ? dl + (dlState ? ' (' + dlState + ')' : '') : '', { wide: true }),
          row('Lic', dlStatus ? word(dlStatus.toUpperCase(), dlBad ? 'amber' : /valid|active|good/i.test(dlStatus) ? 'green' : '') : ''),
          row('Class', g('Driver Licence', 'Class'))] : []),
        ...(ccw ? [row('CCW', [word('YES', 'blue'), g('Background', 'CCW expires') ? h('span', 'sub', ' · until ' + when(g('Background', 'CCW expires'))) : null], { wide: true })] : []),
        ...pair('Gndr', g('Identity', 'Sex') || rep.sex, 'Race', g('Identity', 'Race') || rep.race),
        ...pair('Hair', g('Physical', 'Hair') || rep.hair, 'Eyes', g('Physical', 'Eyes') || rep.eyes),
        ...pair('Hgt', g('Physical', 'Height') || rep.height, 'Wgt', g('Physical', 'Weight') || rep.weight),
        ...pair('Build', g('Physical', 'Build'), 'Skin', g('Physical', 'Complexion')),
        ...(g('Physical', 'Scars, marks, tattoos') ? [row('Marks', g('Physical', 'Scars, marks, tattoos'), { wide: true })] : []),
        ...(g('Physical', 'Medical notes') ? [row('Med', g('Physical', 'Medical notes'), { wide: true, tone: 'amber' })] : []),
      ];
      nodes.push(section('Information', h('div', 'grid', info)));
    }

    // In game right now.
    if (liveP) nodes.push(liveSection(liveP));

    nodes.push(...history(d));

    // Vehicles.
    if (vehicles.length) nodes.push(section('Vehicles', vehicles.map(vehicleRow)));

    // Warrants in full.
    if (warrants.length) {
      nodes.push(section('Warrants', warrants.map(w => lrow(when(w.dateIssued) || 'Active', clean(w.charges) || 'Warrant',
        sep([w.name, w.vehicle ? 'Vehicle: ' + w.vehicle : '', w.lastSeen ? 'Last seen: ' + w.lastSeen : '', w.address]),
        word(clean(w.flag).toUpperCase() || 'ACTIVE', 'red')))));
    }

    nodes.push(...firearms(d));
    nodes.push(...trespass(d));
    if (c && c.portal) nodes.push(fullRecord(c.portal));
    return nodes;
  }

  /* Every car tied to them: their registrations, cars seen on reports, and
     what they have out in game right now. */
  function vehiclesOf(c, liveP) {
    const byPlate = new Map();
    const add = (plate, v) => { const k = key(plate); if (!k) return; byPlate.set(k, { ...(byPlate.get(k) || { plate: clean(plate).toUpperCase() }), ...v }); };
    for (const v of (c && c.portal && c.portal.vehicles) || []) {
      const a = v.alert || {}, raw = v.raw || {};
      add(v.plate, { title: v.title, stolen: !!a.stolen, details: a.stolen_details, known: true, regExpired: !!a.reg_expired, insExpired: !!a.ins_expired,
        regExpires: a.registration_expires || raw.registration_expires, insExpires: a.insurance_expires, insurer: raw.insurance_provider });
    }
    for (const v of (c && c.report && c.report.vehicles) || []) {
      if (byPlate.has(key(v.plate))) continue;
      const a = v.alert || {};
      add(v.plate, { title: [v.year, v.color, v.make, v.model || v.name].filter(Boolean).join(' '), stolen: !!a.stolen, details: a.stolen_details,
        known: !!v.alert, regExpired: !!a.reg_expired, insExpired: !!a.ins_expired, regExpires: a.registration_expires, fromReports: !v.alert });
    }
    for (const v of (liveP && liveP.vehicles) || []) {
      const had = byPlate.get(key(v.plate));
      const rs = v.reasons || [];
      add(v.plate, { title: (had && had.title) || [v.color, v.vehicle].filter(Boolean).join(' '), out: true,
        stolen: (had && had.stolen) || rs.some(r => r.code === 'stolen'), bolo: rs.some(r => r.code === 'bolo'), fromReports: had ? had.fromReports : false });
    }
    return [...byPlate.values()].sort((a, b) => (b.stolen - a.stolen) || (b.out - a.out));
  }

  /* The game's "Active Vehicle", with where they are. */
  function liveSection(p) {
    const cars = p.vehicles || [];
    return section('In Game', h('div', 'grid',
      row('Team', p.team || ''),
      row('Dist', p.distance != null ? p.distance + ' studs' : ''),
      row('Where', place(p), { wide: true }),
      ...(cars.length ? cars.map(v => row('Car', [[v.color, v.vehicle].filter(Boolean).join(' '), ' ', plateBtn(v.plate, plateTone(v.reasons)), v.reasons && v.reasons.length ? h('span', 'sub', ' · ') : null, sep(reasonWords(v.reasons))], { wide: true }))
        : [row('Car', 'None out', { wide: true })])));
  }

  /* ── History: the game's Recent Crimes list, then arrests and citations ── */
  function listSection(name, rows, draw) {
    if (!rows.length) return null;
    const kids = rows.slice(0, 3).map(draw);
    if (rows.length > 3) {
      const more = h('button', 'more', 'Show all ' + rows.length);
      more.type = 'button';
      more.addEventListener('click', () => { more.replaceWith(...rows.slice(3).map(draw)); });
      kids.push(more);
    }
    return section(name, kids);
  }
  function history(d) {
    const cites = d.citations || [], arrests = d.arrests || [], records = d.records || [];
    if (!cites.length && !arrests.length && !records.length) return [section('Recent Crimes', h('div', 'none', 'Nothing on file'))];
    // Counted like the game: "Speeding [x3]".
    const counts = new Map();
    const bump = k => { k = clean(k); if (!k) return; counts.set(k, (counts.get(k) || 0) + 1); };
    arrests.forEach(a => String(a.charges || '').split(/[,;\n]+/).map(clean).filter(x => x && x.length < 60).forEach(bump));
    cites.forEach(c => bump(c.type));
    const crimes = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
    return [
      crimes.length ? section('Recent Crimes', h('div', 'crimes', crimes.map(([k, n]) => h('div', null, k, h('b', null, '[x' + n + ']'))))) : null,
      listSection('Arrests', arrests, a => lrow(when(a.date), clean(a.charges) || 'Arrest',
        a.trooper ? 'By ' + a.trooper : '', a.case_number || '')),
      listSection('Citations', cites, c => lrow(when(c.date), [clean(c.type) || 'Citation', c.speed && c.speed_limit ? ' · ' + c.speed + ' in a ' + c.speed_limit : ''],
        sep([c.location, c.vehicle, c.trooper ? 'By ' + c.trooper : '']),
        sep([c.plate && looksLikePlate(String(c.plate)) ? plateBtn(c.plate) : null, Number(c.fine) > 0 ? '$' + Number(c.fine).toLocaleString() : null]))),
      listSection('Reports', records, r => lrow(when(r.created_at), clean(r.summary_title) || clean(r.report_type) || 'Report',
        sep([r.report_type, r.summary_location, r.reporting_trooper ? 'By ' + r.reporting_trooper : '']),
        sep([r.case_number || null, r.status ? word(String(r.status).toUpperCase(), /open|active|pending/i.test(r.status) ? 'amber' : '') : null]))),
    ].filter(Boolean);
  }

  function firearms(d) {
    const s = listSection('Firearms', d.firearms || [], f => lrow(f.acquired_on ? when(f.acquired_on) : '', clean(f.gun_name) || 'Firearm',
      sep(['Serial ' + clean(f.serial), f.owner_name, f.acquired_from]),
      word(String(f.status_label || f.status || 'On file').toUpperCase(), f.is_stolen ? 'red' : /registered/i.test(f.status_label || '') ? 'green' : '')));
    return s ? [s] : [];
  }
  function trespass(d) {
    const s = listSection('Trespass Notices', d.trespass_notices || [], t => lrow(when(t.issued_at), clean(t.property_name) || clean(t.property_address) || 'Property',
      sep([t.property_address, t.reason, t.indefinite ? 'No end date' : t.expires_at ? 'Until ' + when(t.expires_at) : '']),
      word(String(t.status || 'On file').toUpperCase(), t.status === 'active' ? 'orange' : '')));
    return s ? [s] : [];
  }

  /* Everything the civilian filled in, for when the summary isn't enough. */
  function fullRecord(portal) {
    const more = h('button', 'more', 'Show the full record (' + (portal.field_count || 0) + ' fields)');
    more.type = 'button';
    const box = h('div', 'sec', more);
    more.addEventListener('click', () => {
      more.replaceWith(...(portal.sections || []).map(s => section(s.title,
        h('div', 'grid', (s.fields || []).map(f => row(f.label, f.value, { tone: f.bad ? 'amber' : '', wide: String(f.value).length > 20 || f.label.length > 9 }))))));
    });
    return box;
  }

  /* ── Typing ── */
  form.addEventListener('submit', e => { e.preventDefault(); run(input.value, true, e.submitter === $('lkPlate')); });
  document.addEventListener('keydown', e => {
    if (main.hidden || e.ctrlKey || e.altKey || e.metaKey) return;
    const typing = document.activeElement === input;
    if (e.key === 'Escape') {
      if (typing && input.value) { input.value = ''; return; }
      if (!window.lookupBack()) window.overlay.mdt('close');
      return;
    }
    if (typing) return;
    if (/^[1-9]$/.test(e.key) && nearPeople[Number(e.key) - 1]) { e.preventDefault(); run(nearPeople[Number(e.key) - 1].username); return; }
    if (e.key.length === 1 && /\S/.test(e.key)) { input.value = ''; input.focus(); }   // just start typing
  });
})();
