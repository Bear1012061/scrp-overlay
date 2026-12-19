'use strict';
/* SCRP's home screen inside the game's phone. Tapping an app opens it below
   a small bar; the bar's grid button comes back here, and "Phone" (or the
   phone's own home button) goes back to the game's apps. */

const root = document.documentElement.style;
const grid = document.getElementById('grid');
const NS = 'http://www.w3.org/2000/svg';
let apps = [];

function icon(app, box) {
  const spec = ICONS[app.id] || ICONS.profile;
  const b = document.createElement('button');
  b.className = 'icon';
  b.title = app.name;
  Object.assign(b.style, { left: box.x + 'px', top: box.y + 'px', width: box.size + 'px' });
  const tile = document.createElement('span');
  tile.className = 'tile';
  // A little smaller than the game's icons, so each name fits under its own.
  const t = Math.round(box.size * 0.84);
  Object.assign(tile.style, { width: t + 'px', height: t + 'px', background: `linear-gradient(160deg, ${spec.bg[0]}, ${spec.bg[1]})` });
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', spec.d);
  svg.append(path);
  tile.append(svg);
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.dataset.dot = app.id;
  tile.append(badge);
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = app.name;
  b.append(tile, label);
  b.addEventListener('click', () => open(app));
  return b;
}

function open(app) {
  document.getElementById('appName').textContent = app.name;
  document.body.classList.add('in-app');
  document.body.classList.remove('failed');
  window.overlay.phone('app', app.id);
  if (SCREENS[app.id]) nativeOpen(app.id); else nativeClose();
}

function home() {
  document.body.classList.remove('in-app', 'failed');
  nativeClose();
  window.overlay.phone('home');
}

/* ── The phone's own screens ──────────────────────────────────────
   Drawn straight from civ.scrpmdt.com's API (through main, which only
   passes on what these screens need), so they open at once and fit the
   game's phone. 911, tips and the rest still open the site's own pages. */

const scr = document.getElementById('screen');
let stack = [];          // [{draw, args}] for this app; back pops
let me = null;           // "who am I" on civ.scrpmdt.com
let timer = null;        // My orders refreshes while it is open
let web = false;         // a business's full page is showing over the screens
let gen = 0;             // a screen that finished loading after you left it stays away
const carts = {};        // business id → lines, kept while the app runs

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => '$' + Number(v || 0).toFixed(2);
const civ = req => window.overlay.civ(req);
const api = (action, params, post) => civ({ kind: 'api', action, params, post });
const cad = (endpoint, action, params, post) => civ({ kind: 'civilian', endpoint, action, params, post });
const $ = sel => scr.querySelector(sel);
const $$ = sel => Array.from(scr.querySelectorAll(sel));

const MODE_NAMES = { pickup: 'Pickup', delivery: 'Delivery', dinein: 'Dine in', appointment: 'Appointment', route: 'Delivery', onsite: 'Come to me' };
const MODE_WORDS = { rides: { pickup: 'Pickup at our stand', route: 'Ride', onsite: 'Come to me' }, security: { route: 'Transport', onsite: 'At my location' } };
const modeName = (m, o) => (o && o.modeNames && o.modeNames[m]) || (MODE_WORDS[o && o.wording] || {})[m] || MODE_NAMES[m] || m;
const WORDS = {
  food: { menu: 'Menu', place: 'Place order', thing: 'order' },
  services: { menu: 'Services', place: 'Request booking', thing: 'booking' },
  rides: { menu: 'Fares', place: 'Request ride', thing: 'trip' },
  security: { menu: 'Services', place: 'Send request', thing: 'job' },
  repair: { menu: 'Services', place: 'Book it in', thing: 'job' },
  medical: { menu: 'Services', place: 'Book appointment', thing: 'appointment' },
  realestate: { menu: 'Listings', place: 'Request viewing', thing: 'viewing' },
};
const words = o => WORDS[o && o.wording] || WORDS.services;
const STATUS = { new: 'New', accepted: 'Accepted', preparing: 'In progress', ready: 'Ready', completed: 'Completed', cancelled: 'Cancelled' };
const STEPS = ['new', 'accepted', 'preparing', 'ready', 'completed'];
const REPEATS = { daily: 'Every day', weekly: 'Every week' };
const ERRORS = {
  closed: 'They are closed right now. Try again when they open.', ordering_off: 'They are not taking online orders right now.',
  below_minimum: 'Your cart is below their minimum.', location_required: 'Add where it should go.', bad_fulfilment: 'Pick how you want it.',
  empty_cart: 'Your cart is empty.', unknown_item: 'Something in your cart is no longer on the menu.', not_signed_in: 'Sign in first.',
  pin_required: 'This one needs a pin on the map. Open the full page.', nobody_on_duty: 'Nobody is on duty right now. Try again soon.',
  too_late: 'It has already been accepted, so it can no longer be cancelled here.', network: "Couldn't reach SCRP. Check your connection.",
};
const errText = r => {
  const e = (r && r.error) || '';
  if (e.indexOf('sold_out') === 0) return 'Something in your cart just sold out.';
  if (e.indexOf('bad_options') === 0) return 'Check the options on an item in your cart.';
  return ERRORS[e] || 'That did not work. Try again.';
};
const ago = t => { const s = Math.max(0, Math.round(Date.now() / 1000 - t)); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };
const day = v => { const d = v ? new Date(String(v).replace(' ', 'T')) : null; return d && !isNaN(d) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };

let shownGen = -1;   // redrawing the same screen (an option ticked) keeps its scroll
let navDir = '';     // 'fwd' or 'back': the next new screen slides in from that side
function show(html) {
  const top = scr.scrollTop, fresh = shownGen !== gen;
  scr.innerHTML = html; scr.scrollTop = fresh ? 0 : top; shownGen = gen;
  if (fresh && navDir) { scr.classList.remove('in-fwd', 'in-back'); void scr.offsetWidth; scr.classList.add('in-' + navDir); }
  navDir = '';
}
function busy() { show('<p class="busy">Loading…</p>'); }
function title(t) { document.getElementById('appName').textContent = t; }

/* Speed: every list is kept from the last time it loaded. A screen draws
   what it has at once and redraws only if the fresh answer differs. When
   the phone opens, the lists are fetched ahead, so the first tap is
   usually instant too. Kept in memory only, never on disk. */
const cache = new Map();
const ACCENTS = { order: '#e0700f', orders: '#3d63d6', call: '#d62839', tips: '#b87508', warrants: '#6a3fd8', cases: '#1985c4',
  citations: '#13985f', vehicles: '#3b475a', firearms: '#cf4a12', profile: '#4a5563', chats: '#1f9d55' };
const READS = {
  bootstrap: { kind: 'api', action: 'bootstrap' },
  orders: { kind: 'api', action: 'my_orders' },
  citations: { kind: 'civilian', endpoint: 'civilian.php', action: 'citations' },
  vehicles: { kind: 'civilian', endpoint: 'civilian.php', action: 'vehicles' },
  record: { kind: 'record' },
  tips: { kind: 'civilian', endpoint: 'tips.php', action: 'my' },
  tipCats: { kind: 'civilian', endpoint: 'tips.php', action: 'categories' },
  warrants: { kind: 'civilian', endpoint: 'civ_warrant.php', action: 'my' },
  guns: { kind: 'civilian', endpoint: 'firearms.php', action: 'mine' },
  catalog: { kind: 'civilian', endpoint: 'firearms.php', action: 'catalog' },
  dispatch: { kind: 'civilian', endpoint: 'dispatcher_ping.php', action: '' },
  chats: { kind: 'api', action: 'chat_teams' },
};
const good = r => !!r && !r.offline && r.success !== false && !r.error;
async function fetchRead(key, req) {
  const r = await civ(req || READS[key]);
  if (good(r)) cache.set(key, r);
  return r;
}
/* Draw from the cache, then from the server if that changed anything. */
async function cached(s, key, draw, req) {
  if (!s.live()) return;   // a newer screen is up (tapped on before this one loaded)
  const hit = cache.get(key);
  if (hit) draw(hit); else busy();
  const r = await fetchRead(key, req);
  if (!s.live()) return;
  if (good(r)) { if (!hit || JSON.stringify(hit) !== JSON.stringify(r)) draw(r); }
  else if (!hit) show(failText(r));
}
function failText(r) {
  return `<p class="err">${r && r.offline ? ERRORS.network : r && r.error === 'cad_unavailable' ? 'The CAD is not answering right now. Try again in a moment.' : esc(errText(r))}</p>`;
}
let fetchedAt = 0;
async function prefetch() {
  if (Date.now() - fetchedAt < 90000) return;
  fetchedAt = Date.now();
  if (!me || !me.signedIn) me = await civ({ kind: 'session' });
  const keys = me && me.signedIn ? Object.keys(READS) : ['tipCats', 'catalog', 'dispatch'];
  await Promise.all(keys.map(k => fetchRead(k)));
}

let nativeId = '';
function nativeOpen(id) {
  web = false; nativeId = id;
  root.setProperty('--accent', ACCENTS[id] || '#0b2343');   // each app's buttons in its icon's colour
  document.body.classList.add('native');
  stack = [];
  go(SCREENS[id]);
}
function nativeClose() {
  document.body.classList.remove('native');
  stack = []; gen++;
  clearInterval(timer); timer = null;
}
function go(draw, ...args) { stack.push({ draw, args }); navDir = 'fwd'; run(); }
// The screen on top swapped for another (a form for its receipt), sliding in.
function swap(draw, ...args) { stack.splice(stack.length - 1, 1, { draw, args }); navDir = 'fwd'; run(); }
function run() {
  clearInterval(timer); timer = null;
  const top = stack[stack.length - 1];
  const mine = ++gen;
  top.draw({ live: () => mine === gen && document.body.classList.contains('native') }, ...top.args);
}
function nativeBack() {
  if (web) { web = false; window.overlay.phone('app', nativeId); run(); return; }   // hides the page, fresh screen
  if (stack.length > 1) { stack.pop(); navDir = 'back'; run(); } else home();
}

/* Signed in? Asks once, then remembers; a sign-in window the first time.
   optional: the screen works signed out too (an anonymous tip), so no prompt. */
async function signedIn(s, optional) {
  if (!me || !me.signedIn) me = await civ({ kind: 'session' });
  if (!s.live()) return false;
  if (me && me.signedIn) return true;
  if (optional) return false;
  if (me && me.offline) { show(`<p class="note">${ERRORS.network}</p><button class="cta light" id="again">Try again</button>`); $('#again').onclick = run; return false; }
  show(`<div class="note"><h3>Sign in to SCRP</h3><p>Sign in with Discord once. Your orders, citations and vehicles then show up here.</p></div>
    <button class="cta" id="signIn"><span>Sign in with Discord</span><span>›</span></button>`);
  $('#signIn').onclick = async () => {
    $('#signIn').disabled = true;
    me = await window.overlay.signIn();
    fetchedAt = 0; cache.clear();
    if (s.live()) run();
    if (me && me.signedIn) prefetch();
  };
  return false;
}

/* Order: who's taking orders → menu → item → cart → sent. */
async function businesses(s) {
  title('Order');
  if (!(await signedIn(s))) return;
  cached(s, 'bootstrap', r => drawBusinesses(r));
}
function drawBusinesses(r) {
  const list = r.businesses.slice().sort((a, b) => (b.open - a.open) || a.name.localeCompare(b.name));
  show(list.length ? list.map((b, i) => `<button class="card" data-i="${i}"><div class="t"><span>${esc(b.name)}</span>
      <span class="tag ${b.open ? 'on' : ''}">${b.open ? 'OPEN' : 'CLOSED'}</span></div>
      ${b.tagline || b.category ? `<div class="s">${esc(b.tagline || b.category)}</div>` : ''}</button>`).join('')
    : '<p class="note">Nobody is taking orders on the phone right now.</p>');
  $$('[data-i]').forEach(el => { el.onclick = () => go(menu, list[Number(el.dataset.i)]); });
  // The menus a tap away are fetched now, so opening one is instant.
  list.filter(b => b.open).slice(0, 8).forEach(b => { if (!cache.has('menu:' + b.id)) fetchRead('menu:' + b.id, menuReq(b)); });
}
const menuReq = biz => ({ kind: 'api', action: 'menu_get', params: { business: biz.id } });

function menu(s, biz) {
  title(biz.name);
  cached(s, 'menu:' + biz.id, r => drawMenu(biz, r), menuReq(biz));
}
function drawMenu(biz, r) {
  const o = r.ordering, items = r.items || [], w = words(o);
  const cart = carts[r.business.id] || (carts[r.business.id] = []);
  const here = o.modes.filter(m => PHONE_MODES.includes(m));
  const ctx = { biz: { ...biz, ...r.business }, ordering: o, items, cart };
  if (!o.enabled) { show(`<p class="note">${esc(r.business.name)} is not taking online orders right now.</p>`); return; }
  const cats = [];
  items.forEach(i => { if (!cats.includes(i.category)) cats.push(i.category); });
  show(`${!r.business.open && o.openOnly ? `<div class="banner">${esc(r.business.name)} is closed. You can look, and order once they open.</div>` : ''}
    ${here.length ? '' : `<div class="banner">${esc(r.business.name)} takes these on the county map.</div><button class="cta light" id="full">Open their full page</button>`}
    ${cats.map(c => `${cats.length > 1 ? `<h4>${esc(c || 'Other')}</h4>` : ''}${items.map((it, i) => it.category !== c ? '' : `
      <button class="card" data-item="${i}" ${it.available && here.length ? '' : 'disabled'}><div class="t"><span>${esc(it.name)}</span>
        <span>${money(it.price)}${it.options.length ? '+' : ''}</span></div>
        ${it.description ? `<div class="s">${esc(it.description)}</div>` : ''}${it.available ? '' : '<div class="s"><b>Sold out</b></div>'}</button>`).join('')}`).join('')
      || `<p class="note">Nothing on the ${esc(w.menu.toLowerCase())} yet.</p>`}
    ${o.prepMinutes ? `<p class="muted">Usually ready in about ${Number(o.prepMinutes)} minutes</p>` : ''}
    <div class="foot" id="cartBar"></div>`);
  const full = $('#full');
  if (full) full.onclick = () => openWeb(r.business.slug || biz.slug);
  $$('[data-item]').forEach(el => { el.onclick = () => go(item, ctx, items[Number(el.dataset.item)]); });
  cartBar(ctx);
}

function cartBar(ctx) {
  const t = totals(ctx.items, ctx.cart, ctx.ordering.taxPercent), bar = $('#cartBar');
  if (!bar) return;
  bar.innerHTML = ctx.cart.length ? `<button class="cta" id="toCart"><span>View cart · ${t.count}</span><span>${money(t.sub)}</span></button>` : '';
  if (ctx.cart.length) $('#toCart').onclick = () => go(checkout, ctx);
}

function item(s, ctx, it) {
  const picks = it.options.map(g => (g.required && g.max === 1 ? [0] : []));
  let qty = 1, note = '', problem = '';
  const draw = () => {
    show(`<h3>${esc(it.name)}</h3>${it.description ? `<p class="muted">${esc(it.description)}</p>` : ''}
      ${it.options.map((g, gi) => `<fieldset><legend>${esc(g.name)} <small>${g.required ? 'Required' : 'Optional'}${g.max > 1 ? ' · up to ' + g.max : ''}</small></legend>
        ${g.choices.map((c, ci) => `<label class="pick"><input type="${g.max === 1 ? 'radio' : 'checkbox'}" name="g${gi}" data-g="${gi}" value="${ci}" ${picks[gi].includes(ci) ? 'checked' : ''}>
          <span>${esc(c.label)}</span>${c.price ? `<em>${c.price > 0 ? '+' : '−'}${money(Math.abs(c.price))}</em>` : ''}</label>`).join('')}</fieldset>`).join('')}
      ${ctx.ordering.notes ? `<label class="field">Note <input id="note" maxlength="200" placeholder="No onions, please" value="${esc(note)}"></label>` : ''}
      <div class="qty"><button data-q="-1" aria-label="One fewer">−</button><b>${qty}</b><button data-q="1" aria-label="One more">+</button></div>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <div class="foot"><button class="cta" id="add"><span>Add to cart</span><span>${money(unitPrice(it, picks) * qty)}</span></button></div>`);
    const keep = () => { const n = $('#note'); if (n) note = n.value; };
    $$('[data-g]').forEach(inp => { inp.onchange = () => {
      keep(); problem = '';
      const gi = Number(inp.dataset.g), g = it.options[gi], ci = Number(inp.value);
      if (g.max === 1) picks[gi] = [ci];
      else if (inp.checked) { if (picks[gi].length >= g.max) problem = 'Up to ' + g.max + ' for ' + g.name; else picks[gi].push(ci); }
      else picks[gi] = picks[gi].filter(x => x !== ci);
      draw();
    }; });
    $$('[data-q]').forEach(b => { b.onclick = () => { keep(); qty = Math.max(1, Math.min(50, qty + Number(b.dataset.q))); draw(); }; });
    $('#add').onclick = () => {
      keep();
      const missing = it.options.findIndex((g, gi) => picks[gi].length < g.min);
      if (missing >= 0) { problem = 'Choose ' + it.options[missing].name; draw(); return; }
      ctx.cart.push({ id: it.id, qty, options: picks.map(p => p.slice()), note: note.trim() });
      nativeBack();
    };
  };
  draw();
}

function checkout(s, ctx) {
  const { biz, ordering: o, items, cart } = ctx, w = words(o);
  const modes = o.modes.filter(m => PHONE_MODES.includes(m));
  if (!ctx.mode || !modes.includes(ctx.mode)) ctx.mode = modes[0];
  const f = ctx.form || (ctx.form = { loc: '', when: '', notes: '' });
  let problem = '';
  const draw = () => {
    const t = totals(items, cart, o.taxPercent), mode = ctx.mode;
    const closed = !biz.open && o.openOnly, low = o.minOrder > t.sub;
    show(`<h3>Your cart</h3>
      ${cart.map((l, i) => { const it = items.find(x => x.id === l.id); if (!it) return '';
        const opts = it.options.flatMap((g, gi) => (l.options[gi] || []).map(ci => (g.choices[ci] ? g.choices[ci].label : ''))).filter(Boolean);
        return `<div class="line"><div><b>${esc(it.name)}</b>${opts.length ? `<div class="muted">${opts.map(esc).join(' · ')}</div>` : ''}${l.note ? `<div class="muted">“${esc(l.note)}”</div>` : ''}</div>
          <div class="qty"><button data-lq="${i}:-1" aria-label="One fewer">−</button><b>${l.qty}</b><button data-lq="${i}:1" aria-label="One more">+</button></div>
          <b>${money(unitPrice(it, l.options) * l.qty)}</b></div>`; }).join('')}
      <fieldset style="margin-top:.8em"><legend>How do you want it?</legend>${modes.map(m => `<label class="pick"><input type="radio" name="mode" value="${m}" ${m === mode ? 'checked' : ''}><span>${esc(modeName(m, o))}</span></label>`).join('')}</fieldset>
      ${mode === 'delivery' ? `<label class="field">Deliver to <input id="loc" maxlength="190" placeholder="Street and town" value="${esc(f.loc)}"></label>` : ''}
      ${mode === 'dinein' ? `<label class="field">Table or name <input id="loc" maxlength="190" placeholder="Table 4" value="${esc(f.loc)}"></label>` : ''}
      ${mode === 'appointment' ? `<label class="field">When <input id="when" type="datetime-local" value="${esc(f.when)}"></label>` : ''}
      ${o.notes ? `<label class="field">Note for ${esc(biz.name)} <textarea id="notes" maxlength="600" rows="2">${esc(f.notes)}</textarea></label>` : ''}
      <div class="sum"><span>Subtotal</span><span>${money(t.sub)}</span><span>Tax (${Number(o.taxPercent) || 0}%)</span><span>${money(t.tax)}</span>
        <span class="total">Total</span><span class="total">${money(t.total)}</span></div>
      ${low ? `<div class="banner">The minimum is ${money(o.minOrder)}.</div>` : ''}
      <p class="muted">Paid in roleplay, when you pick it up or it arrives.</p>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <div class="foot"><button class="cta" id="place" ${closed || low ? 'disabled' : ''}><span>${closed ? 'Closed right now' : esc(w.place)}</span><span>${money(t.total)}</span></button></div>`);
    const keep = () => { const g = id => { const el = $('#' + id); return el ? el.value : null; };
      if (g('loc') !== null) f.loc = g('loc'); if (g('when') !== null) f.when = g('when'); if (g('notes') !== null) f.notes = g('notes'); };
    $$('[name=mode]').forEach(r => { r.onchange = () => { keep(); ctx.mode = r.value; f.loc = ''; draw(); }; });
    $$('[data-lq]').forEach(b => { b.onclick = () => {
      keep();
      const [i, by] = b.dataset.lq.split(':').map(Number);
      cart[i].qty += by;
      if (cart[i].qty < 1) cart.splice(i, 1);
      if (!cart.length) nativeBack(); else draw();
    }; });
    $('#place').onclick = async () => {
      keep();
      if (mode === 'delivery' && !f.loc.trim()) { problem = ERRORS.location_required; draw(); return; }
      $('#place').disabled = true;
      const r = await api('order_place', { businessId: biz.id, fulfilment: mode, location: mode === 'delivery' || mode === 'dinein' ? f.loc : '',
        scheduledFor: mode === 'appointment' ? f.when : '', notes: f.notes, points: [], repeat: '',
        items: cart.map(l => ({ id: l.id, qty: l.qty, options: l.options, note: l.note })) }, true);
      if (!s.live()) return;
      if (!r || !r.success) { problem = errText(r); draw(); return; }
      cart.length = 0; ctx.form = null; cache.delete('orders');
      swap(orderStatus, r.order.id, { ...r.order, businessName: biz.name }, r.message || '');
    };
  };
  draw();
}

/* One order: where it is, live. Opened right after ordering, and from My orders. */
function orderStatus(s, id, placed, message) {
  let armed = false;
  const find = () => ((cache.get('orders') || {}).orders || []).find(o => o.id === id) || placed;
  const draw = () => {
    const o = find();
    if (!o) { show('<p class="note">This order is no longer in your list.</p>'); return; }
    const biz = o.businessName || 'the business', at = STEPS.indexOf(o.status), crew = (o.crew || []).map(c => c.name).filter(Boolean);
    title('#' + o.number);
    const head = {
      new: ['Sent to ' + biz, 'Waiting for them to accept it.'],
      accepted: ['Accepted', crew.length ? crew.join(', ') + ' took it.' : biz + ' has it.'],
      preparing: ['In progress', crew.length ? crew.join(', ') + ' is on it.' : biz + ' is working on it.'],
      ready: [o.fulfilment === 'pickup' ? 'Ready to pick up' : 'Ready', o.fulfilment === 'pickup' ? 'Head over to ' + biz + '.' : ''],
      completed: ['Completed', ''],
      cancelled: ['Cancelled', o.reason || ''],
    }[o.status] || [STATUS[o.status] || o.status, ''];
    const when = { new: o.createdAt, [o.status]: o.updatedAt };
    show(`<div class="hero ${o.status === 'cancelled' ? 'off' : o.status === 'ready' || o.status === 'completed' ? 'ok' : ''}">
        <b>${esc(head[0])}</b>${head[1] ? `<span>${esc(head[1])}</span>` : ''}</div>
      ${o.status !== 'cancelled' ? `<div class="card"><ol class="track">${STEPS.map((x, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">
        <i></i><span>${x === 'new' ? 'Sent' : esc(STATUS[x])}</span>${when[x] && i <= at ? `<small>${esc(ago(when[x]))}</small>` : ''}</li>`).join('')}</ol></div>` : ''}
      <div class="card"><div class="t"><span>${esc(biz)}</span><span>${money(o.total)}</span></div>
        ${(o.items || []).map(l => `<div class="s">${esc(l.qty + '× ' + l.name)}</div>`).join('')}
        <div class="s">${esc(MODE_NAMES[o.fulfilment] || o.fulfilment)}${o.location ? ' · ' + esc(o.location) : ''}${o.repeat ? ' · ' + esc(REPEATS[o.repeat] || '') : ''}</div>
        ${o.notes ? `<div class="d">“${esc(o.notes)}”</div>` : ''}</div>
      ${message && o.status === 'new' ? `<p class="muted">${esc(message)}</p>` : ''}
      ${o.status === 'new' ? `<button class="cta light warn" id="cancel">${armed ? 'Tap again to cancel' : 'Cancel order'}</button>` : ''}
      ${o.repeat ? `<button class="cta light" id="norepeat">Stop repeating</button>` : ''}`);
    const cancel = $('#cancel'), norepeat = $('#norepeat');
    if (cancel) cancel.onclick = async () => {
      if (!armed) { armed = true; draw(); return; }
      armed = false; cancel.disabled = true;
      const x = await api('order_cancel', { id: o.id }, true);
      if (!s.live()) return;
      if (!x || !x.success) { draw(); alertIn(errText(x)); } else refresh();
    };
    if (norepeat) norepeat.onclick = async () => {
      norepeat.disabled = true;
      const x = await api('order_stop_repeat', { id: o.id }, true);
      if (!s.live()) return;
      if (!x || !x.success) { draw(); alertIn(errText(x)); } else refresh();
    };
  };
  const refresh = async () => {
    const before = JSON.stringify(find());
    await fetchRead('orders');
    if (s.live() && JSON.stringify(find()) !== before) draw();
  };
  draw();
  refresh();
  timer = setInterval(() => { if (s.live()) refresh(); }, 5000);
}

/* My orders: where each one is, refreshed while it is open. Tap one for its status. */
async function orders(s) {
  title('My orders');
  if (!(await signedIn(s))) return;
  const draw = r => {
    const list = r.orders || [];
    show(list.length ? list.map(o => `<button class="card" data-o="${esc(o.id)}"><div class="t"><span>${esc(o.businessName)} · #${esc(o.number)}</span>
        <span class="tag ${o.status === 'ready' || o.status === 'completed' ? 'ok' : o.status === 'cancelled' ? 'hot' : ''}">${esc(STATUS[o.status] || o.status)}</span><span class="chev">›</span></div>
      ${o.status !== 'cancelled' ? `<div class="steps">${STEPS.map(x => `<i class="${STEPS.indexOf(x) <= STEPS.indexOf(o.status) ? 'done' : ''}"></i>`).join('')}</div>` : `<div class="s">${esc(o.reason || 'Cancelled')}</div>`}
      <div class="s">${(o.items || []).map(l => esc(l.qty + '× ' + l.name)).join(', ')} · ${money(o.total)} · ${ago(o.createdAt)}${o.repeat ? ' · ' + esc(REPEATS[o.repeat] || '') : ''}</div></button>`).join('')
      : '<p class="note">No orders yet. Order from a business in the Order app.</p>');
    $$('[data-o]').forEach(b => { b.onclick = () => go(orderStatus, b.dataset.o, null, ''); });
  };
  const refresh = () => cached(s, 'orders', draw);
  await refresh();
  if (s.live()) timer = setInterval(() => { if (s.live()) refresh(); }, 10000);
}
function alertIn(text) { const p = document.createElement('p'); p.className = 'err'; p.textContent = text; scr.prepend(p); }

/* Citations and arrests: read here; paying and the record are on the full page. */
async function citations(s) {
  title('Citations');
  if (!(await signedIn(s))) return;
  cached(s, 'citations', r => {
    const flags = r.flags || {}, cits = r.citations || [], arr = r.arrests || [], tres = r.trespass || [];
    const meta = c => [day(c.issued_at), c.officer ? 'by ' + c.officer : '', c.department, c.location].filter(Boolean).map(esc).join(' · ');
    show(`${flags.dl_suspended || flags.warrant ? `<div class="err"><b>${[flags.dl_suspended ? 'Licence suspended' : '', flags.warrant ? 'Active warrant' : ''].filter(Boolean).join(' · ')}</b>${flags.reason ? '<br>' + esc(flags.reason) : ''}</div>` : ''}
      <h4>Citations · ${cits.length}</h4>
      ${cits.map(c => `<div class="card"><div class="t"><span>${esc(c.type || 'Citation')}${c.fine ? ' · $' + esc(c.fine) : ''}</span>
          ${c.unpaid ? `<span class="tag hot">UNPAID</span>` : '<span class="tag ok">PAID</span>'}</div>
        <div class="s">${meta(c)}</div>${c.plate ? `<div class="d"><span class="tag plate">${esc(String(c.plate).toUpperCase())}</span></div>` : ''}
        ${c.description ? `<div class="d">${esc(c.description)}</div>` : ''}</div>`).join('') || '<p class="muted">No citations on record.</p>'}
      <h4>Arrests · ${arr.length}</h4>
      ${arr.map(a => `<div class="card"><div class="t"><span>${esc(a.type || 'Arrest')}</span>${a.rp_applies ? `<span class="tag ${a.in_rp ? 'hot' : ''}">${a.in_rp ? 'ON RECORD' : 'DROPPED'}</span>` : ''}</div>
        <div class="s">${meta(a)}</div>${a.description ? `<div class="d">${esc(a.description)}</div>` : ''}</div>`).join('') || '<p class="muted">No arrests on record.</p>'}
      ${tres.length ? `<h4>Trespass notices · ${tres.length}</h4>${tres.map(t => `<div class="card"><div class="t"><span>${esc(t.property_name || t.property_address || 'Property')}</span>
        <span class="tag ${t.status === 'active' ? 'hot' : ''}">${esc(String(t.status || '').replace('_', ' ').toUpperCase())}</span></div>
        <div class="s">${[day(t.issued_at), t.department, t.case_number].filter(Boolean).map(esc).join(' · ')}</div></div>`).join('')}` : ''}
      <button class="cta light" id="full">Pay or manage on the full page</button>`);
    $('#full').onclick = () => openWeb('#citations');
  });
}

async function vehicles(s) {
  title('Vehicles');
  if (!(await signedIn(s))) return;
  cached(s, 'vehicles', r => {
    show(`${(r.vehicles || []).map(v => { const st = String(v.status || 'registered').toLowerCase();
        return `<div class="card"><div class="t"><span>${esc(v.label || 'Unlisted vehicle')}</span>${v.plate ? `<span class="tag plate">${esc(String(v.plate).toUpperCase())}</span>` : ''}</div>
        <div class="d">${st !== 'registered' ? `<span class="tag ${st === 'stolen' ? 'hot' : ''}">${esc(st.toUpperCase())}</span> ` : '<span class="tag ok">REGISTERED</span> '}${Number(v.is_commercial) ? '<span class="tag">CMV</span>' : ''}</div>
        ${v.notes ? `<div class="s">${esc(v.notes)}</div>` : ''}</div>`; }).join('') || '<p class="note">No vehicles yet. Add one so officers are not guessing at your plate.</p>'}
      <button class="cta light" id="full">Add or change on the full page</button>`);
    $('#full').onclick = () => openWeb('#vehicles');
  });
}

async function profile(s) {
  title('Profile');
  if (!(await signedIn(s))) return;
  cached(s, 'record', r => {
    if (!r.signedIn) { show(failText(r)); return; }
    const p = r.profile || {};
    const rows = [['Roblox', p.roblox_username], ['Date of birth', p.dob], ['Address', p.address], ['Height', p.height], ['Weight', p.weight],
      ['Hair', p.hair_color], ['Eyes', p.eye_color]].filter(x => x[1]);
    show(`<div class="who">${r.avatar ? `<img src="${esc(r.avatar)}" alt="">` : ''}<div><b>${esc(p.display_name || r.name || '')}</b><span class="muted">Signed in with Discord</span></div></div>
      ${rows.length ? `<div class="card"><dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : '<p class="muted">Your character details are not filled in yet.</p>'}
      <button class="cta light" id="full">Edit on the full page</button>`);
    $('#full').onclick = () => openWeb('#profile');
  });
}

/* ── 911 ─────────────────────────────────────────────────────────
   A text call, the same call the site places: the board answers it, or the
   AI dispatcher when nobody is on. It keeps running while you use other
   apps (a red bar on the home screen goes back to it). A voice call is the
   site's own call screen, opened here in the phone with voice picked: it
   needs the microphone, and the human dispatcher's audio runs there. */
let call = null;          // {id, token, data, sending}
let callTimer = null, ticking = false;
let callMode = (() => { try { return localStorage.getItem('callMode') === 'voice' ? 'voice' : 'text'; } catch { return 'text'; } })();
const myName = () => { const p = (cache.get('record') || {}).profile || {}; return p.display_name || (me && me.user && me.user.name) || ''; };

async function call911(s) {
  title('911');
  if (call) { stack.splice(stack.length - 1, 1, { draw: callChat, args: [] }); run(); return; }
  const f = { name: myName(), loc: '', msg: '', auto: false };
  let problem = '', busyCall = false, mic = true;
  const draw = () => {
    const d = cache.get('dispatch');
    const on = d && d.dispatcher_online === true;
    const status = `<div class="card"><div class="t"><span>${!d ? 'Dispatch status unknown' : on ? 'Dispatch is on duty' : 'No dispatcher on duty'}</span>
        <span class="dot" style="background:${on ? '#2f9e6a' : '#9aa3ad'}"></span></div>
        <div class="s">${on ? 'A dispatcher will answer.' : 'The AI dispatcher answers. Roleplay only.'}</div></div>`;
    const seg = `<div class="seg" role="tablist"><button data-m="text" class="${callMode === 'text' ? 'on' : ''}">Text</button><button data-m="voice" class="${callMode === 'voice' ? 'on' : ''}">Voice</button></div>`;
    if (callMode === 'voice') {
      show(`${seg}${status}
        <div class="voice"><span class="mic"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span>
          <p>Talk to dispatch with your microphone. The call screen opens right here on the phone.</p></div>
        ${mic ? '' : `<div class="banner">The phone isn't allowed to use your microphone. <button class="small-btn" id="micOn">Allow</button></div>`}
        <div class="foot"><button class="cta" id="voice" ${mic ? '' : 'disabled'}><span>Call 911</span><span>›</span></button></div>`);
    } else {
      show(`${seg}${status}
      <label class="field">Where are you? ${f.auto ? '<span class="tag on">IN GAME</span>' : ''}<input id="loc" maxlength="190" placeholder="Street, intersection or landmark" value="${esc(f.loc)}"></label>
      <label class="field">What's happening? <textarea id="msg" rows="3" maxlength="1000" placeholder="Who, what, anyone hurt?">${esc(f.msg)}</textarea></label>
      <label class="field">Your name <input id="name" maxlength="80" placeholder="Caller name" value="${esc(f.name)}"></label>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <div class="foot"><button class="cta" id="dial" ${busyCall ? 'disabled' : ''}><span>${busyCall ? 'Connecting…' : 'Call 911'}</span><span>›</span></button></div>`);
    }
    $$('[data-m]').forEach(b => { b.onclick = () => {
      if (b.dataset.m === callMode) return;
      keepForm(); callMode = b.dataset.m; problem = '';
      try { localStorage.setItem('callMode', callMode); } catch {}
      draw();
    }; });
    if (callMode === 'voice') {
      $('#voice').onclick = () => openWeb('#call-voice');
      const allow = $('#micOn');
      if (allow) allow.onclick = async () => { const st = await window.overlay.save({ phoneMic: true }); mic = !!(st && st.settings && st.settings.phoneMic); if (s.live()) draw(); };
      return;
    }
    const keep = () => { f.loc = $('#loc').value; f.msg = $('#msg').value; f.name = $('#name').value; };
    $('#loc').oninput = () => { f.auto = false; };
    $('#dial').onclick = async () => {
      keep();
      if (!f.loc.trim() && !f.msg.trim()) { problem = 'Say where you are, what is happening, or both.'; draw(); return; }
      busyCall = true; problem = ''; draw();
      const r = await cad('calls911.php', 'submit', { call_type: 'text', caller_name: f.name.trim() || 'Unknown Caller', location_text: f.loc.trim(), message: f.msg.trim() }, true);
      busyCall = false;
      if (!s.live()) { if (r && r.id) startCall(r); return; }
      if (!r || !r.id) { problem = r && r.offline ? ERRORS.network : "Couldn't reach dispatch. Try again."; draw(); return; }
      startCall(r);
      stack.splice(stack.length - 1, 1, { draw: callChat, args: [] });
      run();
    };
  };
  draw();
  window.overlay.state().then(st => { const m = !(st && st.settings && st.settings.phoneMic === false); if (s.live() && m !== mic) { mic = m; keepForm(); draw(); } });
  // Where you are in game, filled in unless you have typed your own.
  if (!cache.get('dispatch')) fetchRead('dispatch').then(() => { if (s.live() && !busyCall) { keepForm(); draw(); } });
  if (me && me.signedIn) {
    const r = await cad('calls911.php', 'my_location', {}, true);
    const loc = String((r && r.location) || '').trim();
    if (s.live() && loc && !f.loc.trim() && !busyCall) { keepForm(); f.loc = loc; f.auto = true; draw(); }
  }
  function keepForm() { const g = id => $('#' + id); if (g('loc')) { f.loc = g('loc').value; f.msg = g('msg').value; f.name = g('name').value; } }
}

function startCall(r) {
  call = { id: r.id, token: r.call_token, data: r.call || null };
  clearInterval(callTimer);
  callTimer = setInterval(pollCall, 3000);
  pollCall();
  homeBar();
}
const callAccess = () => ({ id: call.id, call_token: call.token });
async function pollCall() {
  if (!call) return;
  const id = call.id;
  const r = await cad('calls911.php', 'poll', callAccess(), true);
  if (!call || call.id !== id || !r || !r.call) return;
  applyCall(r.call);
  // With nobody on the board the AI dispatcher answers; it is asked each time, as the site does.
  if (call && r.call.ai_handling && !ticking) {
    ticking = true;
    const t = await cad('calls911.php', 'ai_tick', callAccess(), true);
    ticking = false;
    if (call && call.id === id && t && t.call) applyCall(t.call);
  }
}
function applyCall(c) {
  if (!call) return;
  const changed = JSON.stringify(call.data) !== JSON.stringify(c);
  call.data = c;
  if (c.status === 'closed') { endCall(false); return; }
  if (changed && document.body.classList.contains('native') && stack.length && stack[stack.length - 1].draw === callChat) drawChat();
}
async function endCall(hangUp) {
  const was = call;
  if (hangUp && was) await cad('calls911.php', 'close', callAccess(), true);
  call = null;
  clearInterval(callTimer); callTimer = null;
  homeBar();
  if (was && document.body.classList.contains('native') && stack.length && stack[stack.length - 1].draw === callChat) {
    show(`<div class="note"><h3>Call ended</h3><p>Call #${esc(was.id)}${hangUp ? '' : ' was closed by dispatch'}.</p></div>
      <button class="cta" id="again"><span>New call</span><span>›</span></button>`);
    $('#again').onclick = () => { stack.splice(stack.length - 1, 1, { draw: call911, args: [] }); run(); };
  }
}

function callChat(s) {
  title('911');
  if (!call) { stack.splice(stack.length - 1, 1, { draw: call911, args: [] }); run(); return; }
  drawChat();
}
function drawChat() {
  const c = call.data || {};
  const who = c.ai_handling ? 'AI dispatcher' : c.status === 'pending' || !c.status ? 'Waiting for dispatch' : String(c.dispatcher_id || 'Dispatch');
  const typed = $('#reply') ? $('#reply').value : '';
  const msgs = (c.messages || []).map(m => {
    let kind = m.sender_type || 'system', text = String(m.message || '');
    if (kind === 'officer') kind = 'dispatcher';
    if (kind === 'civilian' && text.startsWith('(typed) ')) text = text.slice(8);
    if (kind === 'system') {
      const ref = /CAD incident #(\d+)/.exec(text);
      return `<div class="sys">${ref ? `<b>Units notified</b> · Incident #${esc(ref[1])}` : esc(text)}</div>`;
    }
    return `<div class="bubble ${kind === 'civilian' ? 'me' : ''}">${kind !== 'civilian' ? `<small>${esc(m.sender_name || 'Dispatch')}</small>` : ''}${esc(text)}</div>`;
  }).join('');
  show(`<div class="callhead"><b>Call #${esc(call.id)}</b><span>${esc(who)}</span></div>
    ${c.ai_handling ? '<p class="muted" style="margin:.3em 0">No dispatcher is on, so the AI dispatcher is answering. Roleplay only.</p>' : ''}
    <div class="chat">${msgs || '<p class="muted">Connecting you to dispatch…</p>'}</div>
    <div class="foot"><div class="compose"><input id="reply" maxlength="500" placeholder="Message" value="${esc(typed)}"><button class="small-btn" id="send">Send</button></div>
      <button class="cta" id="hang"><span>End call</span><span>✕</span></button></div>`);
  scr.scrollTop = scr.scrollHeight;
  const send = async () => {
    const box = $('#reply'), text = box.value.trim();
    if (!text || call.sending) return;
    call.sending = true;
    const r = await cad('calls911.php', 'send_message', { ...callAccess(), sender_type: 'civilian', sender_name: myName() || 'Caller', message: text }, true);
    if (call) call.sending = false;
    if (!r || !r.sent) { alertIn("That message didn't send. Try again."); return; }
    if ($('#reply')) $('#reply').value = '';
    pollCall();
  };
  $('#send').onclick = send;
  $('#reply').onkeydown = e => { if (e.key === 'Enter') send(); };
  $('#hang').onclick = () => endCall(true);
  $('#reply').focus();
}

/* A call in progress shows on the home screen, a tap from going back. */
function homeBar() {
  let bar = document.getElementById('callBar');
  if (!call) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('button');
    bar.id = 'callBar';
    bar.onclick = () => open(apps.find(a => a.id === 'call') || { id: 'call', name: '911' });
    document.getElementById('home').append(bar);
  }
  bar.textContent = '911 call in progress · tap to return';
}

/* ── Tips ────────────────────────────────────────────────────────── */
const PRIORITIES = { 3: ['Routine', 'No immediate danger'], 2: ['Soon', 'Needs attention soon'], 1: ['Urgent', 'Happening right now'] };
const TIP_MORE = ['subject', 'plate', 'location', 'when', 'caseRef'];
const TIP_DONE = ['closed', 'unfounded'];

async function tips(s, caseRef) {
  title('Tips');
  const signed = await signedIn(s, true);
  if (!s.live()) return;
  const f = { category: '', priority: '3', subject: '', plate: '', location: '', when: '', caseRef: caseRef || '', narrative: '', anon: !signed, more: !!caseRef };
  let problem = '';
  const draw = () => {
    const cats = (cache.get('tipCats') || {}).categories || { other: 'Other' };
    if (!f.category || !cats[f.category]) f.category = Object.keys(cats)[0];
    const mine = (cache.get('tips') || {}).tips || [];
    show(`${signed ? `<button class="card" id="mine"><div class="t"><span>My tips</span><span class="tag">${mine.length}</span></div>
        <div class="s">${mine.filter(t => !TIP_DONE.includes(t.status)).length} open · replies from investigators</div></button>` : ''}
      <h4>New tip</h4>
      <label class="field">What is it about? <select id="category">${Object.entries(cats).map(([k, v]) => `<option value="${esc(k)}" ${k === f.category ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <div class="field">How urgent?<div class="seg">${Object.entries(PRIORITIES).reverse().map(([k, v]) => `<button data-p="${k}" class="${k === f.priority ? 'on' + (k === '1' ? ' hot' : '') : ''}">${esc(v[0])}</button>`).join('')}</div>
        <small class="hint">${esc(PRIORITIES[f.priority][1])}${f.priority === '1' ? '. If someone is in danger, call 911.' : ''}</small></div>
      <label class="field">What happened? <textarea id="narrative" rows="4" maxlength="4000" placeholder="What you saw or know. A sentence or two at least.">${esc(f.narrative)}</textarea></label>
      <details id="more" ${f.more || TIP_MORE.some(k => f[k].trim()) ? 'open' : ''}><summary><span>More details</span><small>Who, plate, where, when, case</small></summary>
        <label class="field">Who? <input id="subject" maxlength="120" placeholder="Name or description" value="${esc(f.subject)}"></label>
        <label class="field">Plate <input id="plate" maxlength="12" value="${esc(f.plate)}"></label>
        <label class="field">Where? <input id="location" maxlength="190" value="${esc(f.location)}"></label>
        <label class="field">When? <input id="when" maxlength="80" placeholder="About 10 minutes ago" value="${esc(f.when)}"></label>
        <label class="field">Case number <input id="caseRef" maxlength="40" placeholder="CIU-2026-0014" value="${esc(f.caseRef)}"></label>
        <button class="link" id="full">Have photos? Add them on the full page ›</button></details>
      <label class="switch"><span>File anonymously<small>${signed ? 'Your name is not attached to it.' : 'Sign in to follow replies here.'}</small></span>
        <input type="checkbox" id="anon" ${f.anon ? 'checked' : ''} ${signed ? '' : 'disabled'}><i></i></label>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <div class="foot"><button class="cta" id="send"><span>Submit tip</span><span>›</span></button></div>`);
    const mineBtn = $('#mine');
    if (mineBtn) mineBtn.onclick = () => go(myTips);
    $('#full').onclick = () => openWeb('#tips');
    $('#more').ontoggle = () => { f.more = $('#more').open; };
    $$('[data-p]').forEach(b => { b.onclick = () => { keep(); f.priority = b.dataset.p; draw(); }; });
    $('#send').onclick = async () => {
      keep();
      f.anon = $('#anon').checked || !signed;
      if (f.narrative.trim().length < 15) { problem = 'Tell them what happened. A sentence or two at least.'; draw(); return; }
      $('#send').disabled = true;
      const r = await cad('tips.php', 'submit', { category: f.category, priority: Number(f.priority) || 3, subject_name: f.subject.trim(), subject_desc: '',
        vehicle_plate: f.plate.trim().toUpperCase(), vehicle_desc: '', location: f.location.trim(), occurred_at: f.when.trim(), evidence_url: '',
        case_ref: f.caseRef.trim().toUpperCase(), narrative: f.narrative.trim(), anonymous: f.anon ? 1 : 0, tipster_name: f.anon ? undefined : myName(), attachments: [] }, true);
      if (!s.live()) return;
      if (!r || !r.filed) { problem = (r && r.error) || "Couldn't file the tip. Try again."; draw(); return; }
      cache.delete('tips');
      swap(tipFiled, r);
    };
  };
  draw();
  const later = [];
  if (!cache.get('tipCats')) later.push(fetchRead('tipCats'));
  if (signed && !cache.get('tips')) later.push(fetchRead('tips'));
  if (later.length) Promise.all(later).then(() => { if (s.live()) { keep(); draw(); } });
  function keep() {
    for (const k of ['category', 'narrative', ...TIP_MORE]) { const el = $('#' + k); if (el) f[k] = el.value; }
    const a = $('#anon'); if (a && signed) f.anon = a.checked;
  }
}
function tipFiled(s, r) {
  show(`<div class="note"><h3>Tip ${esc(r.tip_ref)} filed</h3><p>Investigators have it. Keep this receipt code: it is the only way to check on an anonymous tip.</p></div>
    <div class="card" style="text-align:center"><b style="font-family:Consolas,monospace">${esc(r.tip_ref)} · ${esc(r.tip_token)}</b></div>
    <button class="cta" id="mine"><span>My tips</span><span>›</span></button>`);
  $('#mine').onclick = () => { stack.splice(stack.length - 1, 1, { draw: myTips, args: [] }); run(); };
}
async function myTips(s) {
  title('My tips');
  if (!(await signedIn(s))) return;
  cached(s, 'tips', r => {
    const list = r.tips || [];
    show(list.map((t, i) => `<button class="card" data-i="${i}"><div class="t"><span>${esc(t.tip_ref)} · ${esc(t.category_label || 'Tip')}</span>
        ${t.is_bolo ? '<span class="tag hot">BOLO</span>' : ''}<span class="tag ${TIP_DONE.includes(t.status) ? '' : 'on'}">${esc(String(t.status_label || t.status).toUpperCase())}</span></div>
        <div class="s">${esc(day(t.created_at))}${(t.messages || []).length ? ' · ' + t.messages.length + ' in thread' : ''}</div></button>`).join('')
      || '<p class="note">No tips filed from this account yet.</p>');
    $$('[data-i]').forEach(el => { el.onclick = () => go(tipThread, list[Number(el.dataset.i)].id); });
  });
}
function tipThread(s, id) {
  const t = ((cache.get('tips') || {}).tips || []).find(x => x.id === id);
  if (!t) { nativeBack(); return; }
  title(t.tip_ref);
  const kv = [['Category', t.category_label], ['Subject', t.subject_name], ['Plate', t.vehicle_plate], ['Location', t.location], ['When', t.occurred_at], ['Assigned', t.assigned_dept]].filter(x => x[1]);
  const done = TIP_DONE.includes(t.status);
  show(`<div class="card">${kv.length ? `<dl class="kv">${kv.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
      ${t.narrative ? `<div class="d">${esc(t.narrative)}</div>` : ''}</div>
    <h4>Thread</h4><div class="chat">${(t.messages || []).map(m => `<div class="bubble ${m.sender_type === 'civilian' || m.sender_type === 'tipster' ? 'me' : ''}"><small>${esc([m.sender_name, m.sender_dept].filter(Boolean).join(' · '))}</small>${esc(m.body || '')}</div>`).join('') || '<p class="muted">No replies yet.</p>'}</div>
    ${done ? `<p class="muted">This tip is ${esc(t.status_label || t.status)}. The thread is read only.</p>`
      : `<div class="foot"><div class="compose"><input id="reply" maxlength="1000" placeholder="Add something for investigators"><button class="small-btn" id="send">Send</button></div></div>`}`);
  const send = $('#send');
  if (!send) return;
  const go2 = async () => {
    const text = $('#reply').value.trim();
    if (!text) return;
    send.disabled = true;
    const r = await cad('tips.php', 'reply', { tip_id: t.id, message: text }, true);
    if (!s.live()) return;
    send.disabled = false;
    if (!r || !r.sent) { alertIn((r && r.error) || "That didn't send. Try again."); return; }
    await fetchRead('tips');
    if (s.live()) run();
  };
  send.onclick = go2;
  $('#reply').onkeydown = e => { if (e.key === 'Enter') go2(); };
}

/* ── Warrants ─────────────────────────────────────────────────────── */
const fmtLeft = sec => { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? `${h}h ${m}m left` : `${m}m left`; };
async function warrants(s) {
  title('Warrants');
  if (!(await signedIn(s))) return;
  let armed = '';
  const draw = r => {
    const e = r.eligibility || {}, list = r.requests || [];
    const openings = e.openings == null ? (e.board_count == null ? null : Math.max(0, e.board_limit - e.board_count)) : e.openings;
    show(`<div class="card"><dl class="kv">
        <dt>Active warrants</dt><dd>${e.board_count == null ? '—' : esc(e.board_count)}</dd>
        <dt>Room on the board</dt><dd>${openings == null ? '—' : esc(openings)}</dd>
        <dt>How long it runs</dt><dd>${e.duration_days ? esc(e.duration_days * 24) + ' hours' : '—'}</dd></dl></div>
      ${e.eligible ? '<button class="cta" id="new"><span>Request a warrant</span><span>›</span></button>' : e.reason ? `<div class="banner">${esc(e.reason)}</div>` : ''}
      <h4>Your requests</h4>
      ${list.map(w => `<div class="card"><div class="t"><span>${esc(w.request_ref)} · ${esc(w.subject_name)}${w.is_self_request ? ' (self)' : ''}</span>
          <span class="tag ${w.status === 'approved' ? 'hot' : w.status === 'pending' ? 'on' : ''}">${esc(String(w.status_label || w.status).toUpperCase())}</span></div>
        ${w.charges ? `<div class="d">${esc(w.charges)}</div>` : ''}
        <div class="s">${esc(day(w.created_at))}${w.status === 'approved' && w.expires_in_seconds != null ? ' · ' + esc(fmtLeft(w.expires_in_seconds)) : ''}${w.error ? ' · ' + esc(w.error) : ''}</div>
        ${w.status === 'pending' ? `<div class="s">Waiting on ${esc(w.subject_name)} to approve in Discord.</div>` : ''}
        ${w.status === 'pending' && w.viewer_is_requester ? `<div class="row2"><button class="small-btn warn" data-cancel="${esc(w.id)}">${armed === String(w.id) ? 'Tap again to withdraw' : 'Withdraw'}</button></div>` : ''}</div>`).join('')
        || '<p class="muted">No warrant requests yet.</p>'}`);
    const nb = $('#new');
    if (nb) nb.onclick = () => go(warrantForm, e);
    $$('[data-cancel]').forEach(b => { b.onclick = async () => {
      if (armed !== b.dataset.cancel) { armed = b.dataset.cancel; draw(r); return; }
      armed = '';
      const x = await cad('civ_warrant.php', 'cancel', { request_id: Number(b.dataset.cancel) }, true);
      if (!x || !x.cancelled) alertIn((x && x.error) || "Couldn't withdraw it."); else cached(s, 'warrants', draw);
    }; });
  };
  cached(s, 'warrants', draw);
}
async function warrantForm(s, e) {
  title('Request a warrant');
  const f = { q: '', subject: '', charges: '', vehicle: '', seen: '', narrative: '' };
  let subjects = [], problem = '', timer2 = null;
  const draw = () => {
    const self = subjects.find(x => x.is_self), others = subjects.filter(x => !x.is_self);
    show(`<p class="muted">Whoever you name has to accept it in Discord first. Once they do, officers are after them for ${esc((e.duration_days || 1) * 24)} hours.</p>
      <label class="field">Find someone <input id="q" maxlength="60" placeholder="Character name or Discord ID" value="${esc(f.q)}"></label>
      <label class="field">Who? <select id="subject"><option value="${self ? esc(self.civ_id) : ''}">Myself${self ? ' · ' + esc(self.name) : ''}</option>
        ${others.map(x => `<option value="${esc(x.civ_id)}" ${String(x.civ_id) === f.subject ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field">Charges <textarea id="charges" rows="2" maxlength="500">${esc(f.charges)}</textarea></label>
      <label class="field">Vehicle <small>(optional)</small><input id="vehicle" maxlength="120" value="${esc(f.vehicle)}"></label>
      <label class="field">Last seen <small>(optional)</small><input id="seen" maxlength="190" value="${esc(f.seen)}"></label>
      <label class="field">What happened <small>(optional)</small><textarea id="narrative" rows="3" maxlength="2000">${esc(f.narrative)}</textarea></label>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <button class="cta" id="send"><span>Send approval request</span><span>›</span></button>`);
    $('#q').oninput = () => { clearTimeout(timer2); timer2 = setTimeout(() => { keep(); load(); }, 300); };
    $('#send').onclick = async () => {
      keep();
      if (f.charges.trim().length < 4) { problem = 'List the charges being asked for.'; draw(); return; }
      $('#send').disabled = true;
      const r = await cad('civ_warrant.php', 'request', { subject_civ_id: Number(f.subject) || 0, charges: f.charges.trim(), vehicle: f.vehicle.trim(),
        location_last_seen: f.seen.trim(), narrative: f.narrative.trim() }, true);
      if (!s.live()) return;
      if (!r || !r.requested) { problem = (r && r.error) || "Couldn't send the request."; draw(); return; }
      cache.delete('warrants');
      nativeBack();
    };
  };
  function keep() { for (const k of ['q', 'subject', 'charges', 'vehicle', 'seen', 'narrative']) { const el = $('#' + k); if (el) f[k] = el.value; } }
  async function load() {
    const r = await cad('civ_warrant.php', 'subjects', f.q.trim() ? { q: f.q.trim() } : {});
    if (!s.live()) return;
    if (r && r.subjects) subjects = r.subjects;
    const focus = document.activeElement && document.activeElement.id;
    draw();
    if (focus === 'q') { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }
  draw();
  load();
}

/* ── Cases ────────────────────────────────────────────────────────── */
function cases(s, ref) {
  title('Cases');
  let num = ref || '', note = '';
  const draw = (d) => {
    const c = d && d.case;
    show(`<label class="field">Case number <input id="num" maxlength="40" placeholder="CIU-2026-0014" value="${esc(num)}"></label>
      <button class="cta" id="look"><span>Look up case</span><span>›</span></button>
      ${note ? `<p class="${d === null ? 'err' : 'muted'}">${esc(note)}</p>` : ''}
      ${c ? `<div class="card" style="margin-top:.8em"><div class="t"><span>${esc(c.title || 'Case')}</span>${c.status_label ? `<span class="tag on">${esc(String(c.status_label).toUpperCase())}</span>` : ''}</div>
          <dl class="kv" style="margin-top:.4em">${[['Case number', c.case_ref], ['Agency', d.department], ['Unit', c.unit_label], ['Offense', c.offense_type], ['Occurred', c.occurred_at]]
            .filter(x => String(x[1] || '').trim()).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
          ${c.summary ? `<div class="d">${esc(c.summary)}</div>` : ''}</div>
        <h4>Public updates</h4>${(d.updates || []).map(u => `<div class="card"><div class="s">${esc(u.created_at)}</div><div class="d">${esc(u.body)}</div></div>`).join('')
          || '<p class="muted">No updates have been released on this case yet.</p>'}
        <button class="cta light" id="tip">I have information about this case</button>` : ''}`);
    $('#num').onkeydown = e => { if (e.key === 'Enter') look(); };
    $('#look').onclick = look;
    const tip = $('#tip');
    if (tip) tip.onclick = () => go(tips, c.case_ref || num);
  };
  async function look() {
    num = $('#num').value.trim().toUpperCase();
    if (!num) { note = 'Enter a case number.'; draw(null); return; }
    $('#look').disabled = true;
    const d = await civ({ kind: 'case', params: { ref: num } });
    if (!s.live()) return;
    if (d && d.success) { note = ''; draw(d); return; }
    note = d && d.offline ? ERRORS.network : (d && d.error) || 'No public information is available for that case number.';
    draw(d && d.offline ? null : undefined);
  }
  draw();
  if (num) look();
}

/* ── Firearms ─────────────────────────────────────────────────────── */
async function firearms(s) {
  title('Firearms');
  if (!(await signedIn(s))) return;
  cached(s, 'guns', r => {
    const list = r.firearms || [];
    show(`<button class="cta" id="new"><span>Check out a firearm</span><span>›</span></button>
      <h4>Your serials · ${list.length}</h4>
      ${list.map((g, i) => `<button class="card" data-i="${i}"><div class="t"><span>${esc(g.gun_name)}</span>
          ${g.gun_class === 'law_enforcement' ? '<span class="tag">LEO</span>' : ''}
          <span class="tag ${g.status === 'stolen' ? 'hot' : g.status === 'registered' ? 'ok' : ''}">${esc(String(g.status_label || g.status).toUpperCase())}</span></div>
        <div class="s" style="font-family:Consolas,monospace">${esc(g.serial)}</div></button>`).join('') || '<p class="muted">Nothing checked out yet.</p>'}`);
    $('#new').onclick = () => go(gunForm);
    $$('[data-i]').forEach(el => { el.onclick = () => go(gunCard, list[Number(el.dataset.i)].id); });
  });
}
function gunCard(s, id) {
  const g = ((cache.get('guns') || {}).firearms || []).find(x => x.id === id);
  if (!g) { nativeBack(); return; }
  title(g.serial);
  const kv = [['Serial number', g.serial], ['Firearm', g.gun_name], ['Classification', g.gun_class_label], ['Registered', g.acquired_on], ['Bought from', g.acquired_from], ['How it was got', g.stolen_details]].filter(x => x[1]);
  show(`<div class="card"><dl class="kv">${kv.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${g.notes ? `<div class="d">${esc(g.notes)}</div>` : ''}</div>
    ${(g.crimes || []).length ? `<h4>Linked to</h4>${g.crimes.map(c => `<div class="card"><b>${esc(c.subject_name)}</b>${c.charges ? ' · ' + esc(c.charges) : ''}</div>`).join('')}` : ''}
    ${g.status === 'stolen' ? '<button class="cta" data-st="recovered"><span>Mark recovered</span><span>›</span></button>' : '<button class="cta" data-st="stolen"><span>Report stolen</span><span>›</span></button>'}
    ${g.status !== 'registered' ? '<button class="cta light" data-st="registered">Back on my record</button>' : ''}
    <button class="cta light" id="full">Link arrests or remove on the full page</button>`);
  $('#full').onclick = () => openWeb('#firearms');
  $$('[data-st]').forEach(b => { b.onclick = async () => {
    b.disabled = true;
    const r = await cad('firearms.php', 'update', { firearm_id: g.id, status: b.dataset.st }, true);
    if (!s.live()) return;
    if (!r || !r.updated) { b.disabled = false; alertIn((r && r.error) || 'That did not work. Try again.'); return; }
    await fetchRead('guns');
    if (s.live()) run();
  }; });
}
function gunForm(s) {
  title('Check out a firearm');
  const f = { gun: '', status: 'registered', acquired: '', from: '', stolen: '', notes: '' };
  let problem = '';
  const draw = () => {
    const cat = Object.values((cache.get('catalog') || {}).catalog || {});
    const g = cat.find(x => x.key === f.gun);
    const group = (label, cls) => { const l = cat.filter(x => x.class === cls); return l.length ? `<optgroup label="${esc(label)}">${l.map(x => `<option value="${esc(x.key)}" ${x.key === f.gun ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>` : ''; };
    const spec = g ? [g.price != null ? '$' + Number(g.price).toLocaleString('en-US') : '', g.access, g.rank, g.mag != null ? g.mag + '-round mag' : '', g.rpm != null ? g.rpm + ' RPM' : ''].filter(Boolean).join(' · ') : '';
    show(`<label class="field">Firearm <select id="gun"><option value="">${cat.length ? 'Pick a firearm…' : 'Loading the list…'}</option>${group('Civilian guns', 'civilian')}${group('Law enforcement guns', 'law_enforcement')}</select></label>
      ${spec ? `<p class="muted">${esc(spec)}</p>` : ''}${g && g.class === 'law_enforcement' ? '<div class="banner">This is a police weapon. Officers will treat it that way.</div>' : ''}
      <fieldset><legend>Status</legend><label class="pick"><input type="radio" name="st" value="registered" ${f.status === 'registered' ? 'checked' : ''}><span>Registered to me</span></label>
        <label class="pick"><input type="radio" name="st" value="stolen" ${f.status === 'stolen' ? 'checked' : ''}><span>Stolen</span></label></fieldset>
      ${f.status === 'stolen' ? `<label class="field">How did you get it? <input id="stolen" maxlength="190" value="${esc(f.stolen)}"></label>` : ''}
      <label class="field">When did you get it? <small>(optional)</small><input id="acquired" maxlength="60" placeholder="Jul 28, or last night" value="${esc(f.acquired)}"></label>
      <label class="field">Where from? <small>(optional)</small><input id="from" maxlength="120" value="${esc(f.from)}"></label>
      <label class="field">Notes <small>(optional)</small><input id="notes" maxlength="300" value="${esc(f.notes)}"></label>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <button class="cta" id="send"><span>Check out firearm</span><span>›</span></button>`);
    $('#gun').onchange = () => { keep(); draw(); };
    $$('[name=st]').forEach(r => { r.onchange = () => { keep(); f.status = r.value; draw(); }; });
    $('#send').onclick = async () => {
      keep();
      if (!f.gun) { problem = 'Pick a firearm from the list first.'; draw(); return; }
      $('#send').disabled = true;
      const r = await cad('firearms.php', 'checkout', { gun_key: f.gun, status: f.status, acquired_on: f.acquired.trim(), acquired_from: f.from.trim(),
        stolen_details: f.status === 'stolen' ? f.stolen.trim() : '', notes: f.notes.trim(), crimes: [] }, true);
      if (!s.live()) return;
      if (!r || !r.checked_out) { problem = (r && r.error) || "Couldn't check that firearm out."; draw(); return; }
      await fetchRead('guns');
      if (!s.live()) return;
      show(`<div class="note"><h3>${esc((r.firearm && r.firearm.gun_name) || 'Firearm')} checked out</h3><p>This is its serial number. An officer who runs it sees who holds it and how you got it.</p></div>
        <div class="card" style="text-align:center"><b style="font-family:Consolas,monospace;font-size:1.2em">${esc(r.serial)}</b></div>
        <button class="cta" id="done"><span>Done</span><span>›</span></button>`);
      $('#done').onclick = nativeBack;
    };
  };
  function keep() { for (const k of ['gun', 'acquired', 'from', 'stolen', 'notes']) { const el = $('#' + k); if (el) f[k] = el.value; } }
  draw();
  if (!cache.get('catalog')) fetchRead('catalog').then(() => { if (s.live()) { keep(); draw(); } });
}

/* ── Chats: your group chats and your business teams' channels ─────
   The same chats as CivOps on the web (Messages, and each team's chat),
   so a conversation carries on wherever you are. */
const initialsOf = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
const hueOf = id => { let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 360; };
const faceOf = (p, cls) => p && p.avatar
  ? `<img class="face ${cls || ''}" src="${esc(p.avatar)}" alt="">`
  : `<span class="face ${cls || ''}" style="--h:${hueOf(p ? p.id : '')}">${esc(initialsOf(p ? p.name : '?'))}</span>`;
const chatWhen = t => { const d = t ? new Date(/Z$/.test(t) ? t : String(t).replace(' ', 'T') + 'Z') : null; if (!d || isNaN(d)) return '';
  return Date.now() - d < 864e5 && d.getDate() === new Date().getDate() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
function chatEntry(id) {
  const d = cache.get('chats') || {};
  const g = (d.groups || []).find(x => x.id === id);
  if (g) return { group: g };
  for (const t of d.teams || []) { const c = (t.chats || []).find(x => x.id === id); if (c) return { team: t, chat: c }; }
  return null;
}

async function chats(s) {
  title('Chats');
  if (!(await signedIn(s))) return;
  const draw = r => {
    const me2 = String(r.me || '');
    const groups = r.groups || [], teams = r.teams || [];
    const groupRow = g => {
      const others = (g.members || []).filter(m => m.id !== me2);
      const last = g.last ? (g.last.mine ? 'You: ' : g.last.who && (g.members || []).length > 2 ? g.last.who.split(' ')[0] + ': ' : '') + g.last.text : '';
      return `<button class="chatrow ${g.unread ? 'unread' : ''}" data-chat="${esc(g.id)}">
        <span class="faces">${others.length > 1 ? faceOf(others[0], 'a') + faceOf(others[1], 'b') : faceOf(others[0] || (g.members || [])[0])}</span>
        <span class="ct"><span class="cn"><b>${esc(g.name)}</b><time>${esc(chatWhen(g.last && g.last.at))}</time></span><span class="cl">${esc(last)}</span></span>
        ${g.unread ? '<i class="udot"></i>' : ''}</button>`;
    };
    const teamRow = (t, c) => `<button class="chatrow ${c.unread ? 'unread' : ''}" data-chat="${esc(c.id)}">
        <span class="hash">#</span>
        <span class="ct"><span class="cn"><b>${esc(c.name)}</b><time>${esc(chatWhen(c.last && c.last.at))}</time></span>
          <span class="cl">${c.last ? esc((c.last.who ? c.last.who.split(' ')[0] + ': ' : '') + c.last.text) : 'No messages yet'}</span></span>
        ${c.mentions ? `<i class="ubadge">${c.mentions}</i>` : c.unread ? '<i class="udot"></i>' : ''}</button>`;
    show(`<button class="cta light" id="newChat">New chat</button>
      ${groups.length ? `<h4>Group chats</h4><div class="chatlist">${groups.map(groupRow).join('')}</div>` : ''}
      ${teams.map(t => (t.chats || []).length ? `<h4>${esc(t.name)}</h4><div class="chatlist">${t.chats.map(c => teamRow(t, c)).join('')}</div>` : '').join('')}
      ${!groups.length && !teams.length ? '<p class="note">No chats yet. Start one with anyone who has signed in to CivOps.</p>' : ''}`);
    $('#newChat').onclick = () => go(chatPeople, '');
    $$('[data-chat]').forEach(b => { b.onclick = () => go(chatThread, b.dataset.chat); });
  };
  const refresh = () => cached(s, 'chats', draw);
  await refresh();
  if (s.live()) timer = setInterval(() => { if (s.live()) refresh(); }, 8000);
}

function chatThread(s, id) {
  const e = chatEntry(id);
  if (!e) { nativeBack(); return; }
  const g = e.group, me2 = String((cache.get('chats') || {}).me || '');
  title(g ? g.name : '#' + e.chat.name);
  const many = !g || (g.members || []).length > 2;
  let msgs = [], loaded = false, sending = false, polls = 0;
  show(`${g ? `<div class="chathead"><span>${(g.members || []).length} people</span>
      <button class="small-btn ${g.dm ? 'on' : ''}" id="bell">${g.dm ? 'DMs on' : 'DMs off'}</button><button class="small-btn" id="info">Details</button></div>`
      : `<div class="chathead"><span>${esc(e.team.name)}</span></div>`}
    <div class="chat" id="log"><p class="busy">Loading…</p></div>
    <div class="foot"><div class="compose"><input id="reply" maxlength="4000" placeholder="Message"><button class="small-btn" id="send">Send</button></div></div>`);
  if (g) {
    $('#info').onclick = () => go(chatInfo, id);
    $('#bell').onclick = async () => {
      const b = $('#bell'); b.disabled = true;
      const r = await api('chat_group_dm', { id, on: !g.dm }, true);
      if (!s.live()) return;
      b.disabled = false;
      if (!good(r)) { alertIn(errText(r)); return; }
      g.dm = !!r.dm;
      b.textContent = g.dm ? 'DMs on' : 'DMs off'; b.classList.toggle('on', g.dm);
      if (g.dm && !r.dmReady) alertIn('DMs need your Discord linked to a civilian profile on the CAD.');
    };
  }
  const drawLog = () => {
    const log = $('#log');
    if (!log) return;
    const near = scr.scrollHeight - scr.scrollTop - scr.clientHeight < 80;
    let prev = null;
    log.innerHTML = msgs.map(m => {
      if (m.authorId === 'system') { prev = m; return `<div class="sys">${esc(m.body)}</div>`; }
      const mine = m.authorId === me2, head = many && !mine && (!prev || prev.authorId !== m.authorId);
      prev = m;
      const pics = (m.attachments || []).length && !m.body ? '<i>Sent a picture</i>' : '';
      const reacts = (m.reactions || []).map(x => esc(x.emoji) + (x.count > 1 ? x.count : '')).join(' ');
      return `<div class="bubble ${mine ? 'me' : ''}">${head ? `<small>${esc(m.authorName)}</small>` : ''}${m.deleted ? '<i>Message deleted</i>' : esc(m.body) + pics}${reacts ? `<span class="rx">${reacts}</span>` : ''}</div>`;
    }).join('') || '<p class="muted">No messages yet. Say hello.</p>';
    if (near || !loaded) scr.scrollTop = scr.scrollHeight;
  };
  const poll = async full => {
    const have = msgs.length ? msgs[msgs.length - 1].id : 0;
    polls++;
    const delta = !full && have && polls % 5 !== 0;
    const r = await api('chat_messages', delta ? { channel: id, after: have } : { channel: id });
    if (!s.live()) return;
    if (!good(r)) { if (!loaded) $('#log').innerHTML = failText(r); if (r && r.error === 'forbidden') { cache.delete('chats'); nativeBack(); } return; }
    const before = JSON.stringify(msgs);
    if (delta) for (const m of r.messages || []) { const i = msgs.findIndex(x => x.id === m.id); if (i >= 0) msgs[i] = m; else msgs.push(m); }
    else { const first = (r.messages || [])[0]; msgs = msgs.filter(m => first && m.id < first.id && loaded).concat(r.messages || []); }
    if (!loaded || JSON.stringify(msgs) !== before) { drawLog(); loaded = true; }
    const ent = chatEntry(id);
    if (ent) { (ent.group || ent.chat).unread = 0; (ent.group || ent.chat).mentions = 0; }
  };
  const send = async () => {
    const box = $('#reply'), text = box.value.trim();
    if (!text || sending) return;
    sending = true; $('#send').disabled = true;
    const r = await api('chat_send', { channel: id, body: text }, true);
    if (!s.live()) return;
    sending = false; $('#send').disabled = false;
    if (!good(r)) { alertIn(r && r.error === 'announce_only' ? 'Only editors can post in this channel.' : r && r.error === 'business_locked' ? 'This business is locked, so its chat is read only.' : "That didn't send. Try again."); return; }
    box.value = '';
    if (r.message && !msgs.some(m => m.id === r.message.id)) msgs.push(r.message);
    drawLog(); scr.scrollTop = scr.scrollHeight;
  };
  $('#send').onclick = send;
  $('#reply').onkeydown = ev => { if (ev.key === 'Enter') send(); };
  poll(true);
  timer = setInterval(() => { if (s.live()) poll(false); }, 2000);
}

function chatInfo(s, id) {
  const e = chatEntry(id);
  if (!e || !e.group) { nativeBack(); return; }
  const g = e.group, me2 = String((cache.get('chats') || {}).me || '');
  title('Details');
  show(`<div class="card"><div class="t"><span>${esc(g.name)}</span></div>
      ${(g.members || []).map(m => `<div class="person">${faceOf(m)}<span>${esc(m.id === me2 ? m.name + ' (you)' : m.name)}</span>${m.id === g.createdBy ? '<small>started it</small>' : ''}</div>`).join('')}</div>
    <button class="cta light" id="add">Add people</button>
    <label class="switch"><span>Discord DMs<small>New messages here come to you as a DM. Only you see this.</small></span>
      <input type="checkbox" id="dm" ${g.dm ? 'checked' : ''}><i></i></label>
    <button class="cta light" id="leave">Leave chat</button>
    ${g.mine ? '<button class="cta light warn" id="del">Delete for everyone</button>' : ''}`);
  $('#add').onclick = () => go(chatPeople, id);
  $('#dm').onchange = async () => {
    const box = $('#dm'); box.disabled = true;
    const r = await api('chat_group_dm', { id, on: box.checked }, true);
    if (!s.live()) return;
    box.disabled = false;
    if (!good(r)) { box.checked = g.dm; alertIn(errText(r)); return; }
    g.dm = !!r.dm; box.checked = g.dm;
    if (g.dm && !r.dmReady) alertIn('DMs need your Discord linked to a civilian profile on the CAD.');
  };
  const out = async (action, ask, el) => {
    if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = ask; return; }   // tap twice
    const r = await api(action, { id }, true);
    if (!s.live()) return;
    if (!good(r)) { alertIn(errText(r)); return; }
    cache.delete('chats');
    stack.splice(stack.length - 2, 2);
    navDir = 'back'; run();
  };
  $('#leave').onclick = () => out('chat_group_leave', 'Tap again to leave', $('#leave'));
  if ($('#del')) $('#del').onclick = () => out('chat_group_delete', 'Tap again to delete it for everyone', $('#del'));
}

/* Pick people: for a new chat (id ''), or to add to one. */
function chatPeople(s, id) {
  const e = id ? chatEntry(id) : null;
  title(id ? 'Add people' : 'New chat');
  const have = e && e.group ? (e.group.members || []).map(m => m.id) : [String((cache.get('chats') || {}).me || '')];
  const picked = [];
  show(`<div class="chips" id="chips"></div>
    <div class="field"><input id="q" placeholder="Search by name" autocomplete="off"></div>
    <div id="found"><p class="muted">Type two letters of a name.</p></div>
    ${id ? '' : '<div class="field"><input id="name" maxlength="64" placeholder="Chat name (optional)"></div>'}
    <div class="foot"><button class="cta" id="go" disabled><span>${id ? 'Add' : 'Start chat'}</span><span>›</span></button></div>`);
  const drawChips = () => {
    $('#chips').innerHTML = picked.map(p => `<button class="chip" data-out="${esc(p.id)}">${esc(p.name)} ✕</button>`).join('');
    $$('[data-out]').forEach(b => { b.onclick = () => { picked.splice(picked.findIndex(p => p.id === b.dataset.out), 1); drawChips(); find(); }; });
    $('#go').disabled = !picked.length;
  };
  let seq = 0, t = 0;
  const find = async () => {
    const q = $('#q').value.trim();
    if (q.length < 2) { $('#found').innerHTML = '<p class="muted">Type two letters of a name.</p>'; return; }
    const mine = ++seq;
    const r = await api('people_search', { q });
    if (!s.live() || mine !== seq) return;
    const list = ((r && r.people) || []).filter(p => !have.includes(String(p.id)));
    $('#found').innerHTML = list.length ? list.map(p => `<button class="person add ${picked.some(x => x.id === String(p.id)) ? 'on' : ''}" data-pick="${esc(p.id)}">${faceOf({ id: String(p.id), name: p.name, avatar: p.avatar })}<span>${esc(p.name)}</span><i>${picked.some(x => x.id === String(p.id)) ? '✓' : '＋'}</i></button>`).join('')
      : '<p class="muted">Nobody by that name has signed in yet.</p>';
    $$('[data-pick]').forEach(b => { b.onclick = () => {
      const p = list.find(x => String(x.id) === b.dataset.pick), i = picked.findIndex(x => x.id === String(p.id));
      if (i >= 0) picked.splice(i, 1); else picked.push({ id: String(p.id), name: p.name });
      drawChips(); find();
    }; });
  };
  $('#q').oninput = () => { clearTimeout(t); t = setTimeout(find, 200); };
  $('#q').focus();
  $('#go').onclick = async () => {
    $('#go').disabled = true;
    const r = id ? await api('chat_group_add', { id, members: picked.map(p => p.id) }, true)
      : await api('chat_group_create', { members: picked.map(p => p.id), name: $('#name').value }, true);
    if (!s.live()) return;
    if (!good(r)) { $('#go').disabled = false; alertIn(r && r.error === 'too_many_people' ? 'A chat holds 25 people at most.' : errText(r)); return; }
    await fetchRead('chats');
    if (!s.live()) return;
    if (id) { stack.pop(); navDir = 'back'; run(); }
    else swap(chatThread, r.group.id);
  };
}

/* The site's own page over the screens; back returns here. */
function openWeb(where) {
  web = true;
  window.overlay.openWeb(where);
}

const SCREENS = {
  order: businesses,
  orders: orders,
  call: call911,
  tips: tips,
  warrants: warrants,
  cases: cases,
  citations: citations,
  vehicles: vehicles,
  firearms: firearms,
  profile: profile,
  chats: chats,
};

window.overlay.onLayout(l => {
  apps = l.apps;
  prefetch();   // the phone is opening: lists ahead of the first tap
  setHdr(l.hdrBoost);
  const W = l.screenW, H = l.screenH, g = l.grid;
  root.setProperty('--w', W + 'px');
  if (l.look) root.setProperty('--screen', l.look.screen);
  root.setProperty('--top', l.top + 'px');
  root.setProperty('--bar', l.appBar + 'px');
  root.setProperty('--foot', (l.foot || 0) + 'px');
  const status = document.getElementById('status');
  if (l.status) { if (status.src !== l.status) status.src = l.status; status.style.display = 'block'; }
  else status.style.display = 'none';
  const homeBar = document.getElementById('homeBar');
  homeBar.style.display = l.foot ? 'block' : 'none';
  if (l.foot) {
    const thick = Math.max(2, Math.round(H * 0.0066));
    homeBar.style.height = thick + 'px';
    homeBar.style.top = Math.round(l.barY * H - l.originY - thick / 2) + 'px';
  }
  // The top row sits where the game's weather and clock do.
  const row = document.getElementById('topRow');
  row.style.top = l.top + 'px';
  row.style.height = Math.round(g.topRowEnd * H) - Math.max(l.originY, 0) - l.top + 'px';
  const size = Math.round(g.icon * W);
  grid.replaceChildren(...apps.map((app, n) => icon(app, {
    x: Math.round(g.cols[n % 3] * W),
    y: Math.round((g.row0 + Math.floor(n / 3) * g.pitch) * H) - l.originY,
    size,
  })));
  drawDots(l.dots);
});

/* Red dots: what changed since the app was last opened (main.js keeps count). */
let dots = {};
function drawDots(d) {
  if (d && typeof d === 'object') dots = d;
  for (const el of document.querySelectorAll('[data-dot]')) {
    const n = Number(dots[el.dataset.dot]) || 0;
    el.textContent = n > 9 ? '9+' : String(n);
    el.classList.toggle('on', n > 0);
  }
}
window.overlay.onDots(drawDots);
// A notification in the corner was clicked: straight to its app.
window.overlay.onOpenApp(id => { const app = apps.find(a => a.id === id); if (app) open(app); });

window.overlay.onPage(p => {
  if (p.notifications) { setLock(true); return; }
  if (p.home) { document.body.classList.remove('in-app', 'failed'); nativeClose(); return; }
  const fail = document.getElementById('fail');
  document.body.classList.toggle('failed', !!p.failed);
  fail.textContent = p.failed ? "Couldn't load this. Check your connection and try again." : '';
});

document.getElementById('toGame').addEventListener('click', () => window.overlay.phone('close'));
document.getElementById('back').addEventListener('click', () => {
  if (document.body.classList.contains('native')) nativeBack(); else window.overlay.phone('back');
});
document.getElementById('apps').addEventListener('click', home);
// Escape leaves a text field, then goes back a screen, then puts the phone away.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.repeat) return;
  if (lockOpen) { setLock(false); return; }
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
  else document.getElementById(document.body.classList.contains('in-app') ? 'back' : 'toGame').click();
});

/* ── The lock screen: pull down from the top of the phone ── */
const lock = document.getElementById('lock');
let lockOpen = false, recent = [], drag = null;
window.overlay.noticeHistory().then(h => { recent = Array.isArray(h) ? h : []; });
window.overlay.onHistory(h => { recent = Array.isArray(h) ? h : []; if (lockOpen) drawLock(); });
const since = at => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? 'now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
function drawLock() {
  const now = new Date();
  document.getElementById('lkTime').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  document.getElementById('lkDate').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const list = document.getElementById('lkList');
  list.innerHTML = recent.length ? recent.map((n, k) => {
    const spec = ICONS[n.app] || ICONS.profile;
    return `<button class="lk-item" data-n="${k}"><span class="tl" style="background:linear-gradient(160deg, ${spec.bg[0]}, ${spec.bg[1]})"><svg viewBox="0 0 24 24"><path d="${spec.d}"/></svg></span>
      <span class="tx"><span class="hd"><span>${esc(n.appName || '')}</span><span>${esc(since(n.at))}</span></span><b>${esc(n.title)}</b>${n.body ? `<span class="bd">${esc(n.body)}</span>` : ''}</span>
      <span class="lk-x" data-x="${k}" title="Clear" aria-label="Clear">×</span></button>`;
  }).join('') : '<div class="lk-none">No notifications</div>';
  document.getElementById('lkClear').style.visibility = recent.length ? 'visible' : 'hidden';
  list.querySelectorAll('[data-n]').forEach(b => { b.onclick = e => {
    const n = recent[Number(b.dataset.n)];
    if (e.target.closest('[data-x]')) { dismissItem(b, 1); return; }
    setLock(false); if (n) window.overlay.noticeOpen(n);
  }; });
}
/* A notification slides off the side it was pushed to, then the gap closes. */
function dismissItem(el, dir) {
  const n = recent[Number(el.dataset.n)];
  if (!n || el.classList.contains('out')) return;
  el.classList.add('out');
  el.style.transition = 'transform .18s ease-in, opacity .18s ease-in';
  el.style.transform = `translateX(${dir * 110}%)`; el.style.opacity = '0';
  setTimeout(() => {
    el.style.height = el.offsetHeight + 'px'; void el.offsetHeight;
    el.style.transition = 'height .16s ease, padding .16s ease, margin .16s ease';
    el.style.height = '0'; el.style.paddingTop = el.style.paddingBottom = '0'; el.style.marginBottom = 'calc(var(--w) * -0.022)';
  }, 170);
  setTimeout(() => { recent = recent.filter(h => h !== n); window.overlay.noticeDismiss(n.key); if (lockOpen) drawLock(); }, 340);
}
// "5m ago" keeps up while it's open.
setInterval(() => { if (lockOpen && !drag) drawLock(); }, 30000);
function setLock(open) {
  lockOpen = open;
  window.overlay.phone('shade', open);
  lock.classList.remove('dragging');
  if (open) { drawLock(); lock.classList.add('show'); lock.style.transform = 'translateY(0)'; }
  else { lock.style.transform = 'translateY(-100%)'; setTimeout(() => { if (!lockOpen) lock.classList.remove('show'); }, 240); }
}
document.getElementById('lkClear').onclick = () => {
  const items = [...document.querySelectorAll('#lkList .lk-item')];
  items.forEach((el, i) => setTimeout(() => { el.style.transition = 'transform .2s ease-in, opacity .2s ease-in'; el.style.transform = 'translateX(110%)'; el.style.opacity = '0'; }, Math.min(i, 8) * 35));
  setTimeout(() => { recent = []; window.overlay.noticeClear(); if (lockOpen) drawLock(); }, items.length ? Math.min(items.length, 8) * 35 + 200 : 0);
};
document.getElementById('lkDone').onclick = () => setLock(false);
document.getElementById('pull').onclick = () => setLock(true);
document.addEventListener('wheel', e => {
  if (lockOpen) {
    // Back up: scrolling up with the list already at its top.
    const list = document.getElementById('lkList');
    if (e.deltaY < 0 && (!e.target.closest('#lkList') || list.scrollTop <= 0)) { e.preventDefault(); setLock(false); }
    return;
  }
  const home = !document.body.classList.contains('in-app');
  if (e.deltaY > 0 && (home || e.clientY <= Math.max(28, innerHeight * .16))) {
    e.preventDefault();
    setLock(true);
  }
}, { passive: false });
document.addEventListener('pointercancel', () => {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.from === 'item') { d.el.style.transform = ''; d.el.style.opacity = ''; } else setLock(lockOpen);
});
// Mouse or touch: from the top edge of the phone down, or the lock screen back up.
document.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  if (lockOpen) {
    const item = e.target.closest('.lk-item');
    if (item && !e.target.closest('[data-x]')) drag = { x0: e.clientX, y0: e.clientY, from: 'item', el: item, id: e.pointerId };
    else if (!e.target.closest('button')) drag = { y0: e.clientY, from: 'open', id: e.pointerId };
    return;
  }
  if (e.clientY > innerHeight * 0.16 || e.target.closest('input, textarea, select')) return;
  drag = { y0: e.clientY, from: 'closed', id: e.pointerId };
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.from === 'item') {
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moving) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; }   // a scroll, not a swipe
      document.body.setPointerCapture(e.pointerId);
      drag.moving = true;
      drag.el.style.transition = 'none';
    }
    drag.el.style.transform = `translateX(${dx}px)`;
    drag.el.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / drag.el.offsetWidth));
    return;
  }
  const dy = e.clientY - drag.y0;
  if (!drag.moving && Math.abs(dy) < 8) return;
  if (!drag.moving) {
    if (drag.from === 'closed' && dy < 0) return;
    document.body.setPointerCapture(e.pointerId);
    window.overlay.phone('shade', true);
    drag.moving = true;
    if (drag.from === 'closed') drawLock();
    lock.classList.add('show', 'dragging');
  }
  const y = drag.from === 'closed' ? Math.min(0, -innerHeight + dy) : Math.min(0, dy);
  lock.style.transform = `translateY(${y}px)`;
});
document.addEventListener('pointerup', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - (drag.x0 || 0), dy = e.clientY - drag.y0, moved = drag.moving, from = drag.from, el = drag.el;
  drag = null;
  if (!moved) return;
  // Swallow the click that ends a pull or a swipe, so nothing under it fires.
  const suppress = ev => { ev.stopPropagation(); ev.preventDefault(); };
  window.addEventListener('click', suppress, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', suppress, true), 0);
  if (from === 'item') {
    if (Math.abs(dx) > el.offsetWidth * 0.3) dismissItem(el, Math.sign(dx));
    else { el.style.transition = 'transform .18s cubic-bezier(.2, .8, .3, 1), opacity .18s'; el.style.transform = ''; el.style.opacity = ''; }
    return;
  }
  setLock(from === 'closed' ? dy > Math.min(36, innerHeight * 0.1) : dy > -innerHeight * 0.12);
});
// The phone put away and opened again starts on its home screen, not the lock.
window.overlay.onPage(p => { if (p && p.home && lockOpen) setLock(false); });
