/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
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
   game's phone. Everything the site does for a civilian is done here. */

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
  pin_required: 'Drop a pin on the map first.', nobody_on_duty: 'Nobody is on duty right now. Try again soon.',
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
let curTitle = '';
function show(html) {
  const top = scr.scrollTop, fresh = shownGen !== gen;
  // The first screen of an app has an iOS large title; the bar's small one fades in on scroll.
  const head = stack[stack.length - 1];
  const big = stack.length === 1 && !!head && !head.draw.plain;
  document.body.classList.toggle('lt', big);
  scr.innerHTML = (big ? `<h1 class="lt">${esc(curTitle)}</h1>` : '') + html;
  scr.scrollTop = fresh ? 0 : top; shownGen = gen;
  onScroll();
  if (fresh && navDir) { scr.classList.remove('in-fwd', 'in-back'); void scr.offsetWidth; scr.classList.add('in-' + navDir); }
  navDir = '';
}
function onScroll() {
  const y = scr.scrollTop;
  document.body.classList.toggle('scrolled', y > 2);
  document.body.classList.toggle('past', y > 30);
}
scr.addEventListener('scroll', onScroll, { passive: true });
function busy() { show('<p class="busy">Loading…</p>'); }
function title(t) {
  curTitle = t;
  document.getElementById('appName').textContent = t;
  const h = scr.querySelector('h1.lt');
  if (h) h.textContent = t;
}

/* Small line icons for list rows and big circles. */
const SVG = {
  car: '<svg viewBox="0 0 24 24"><path d="M4.5 12.5l1.7-4.6A2 2 0 0 1 8.1 6.6h7.8a2 2 0 0 1 1.9 1.3l1.7 4.6"/><rect x="3" y="12.5" width="18" height="5" rx="1.5"/><path d="M6 17.5v1.8M18 17.5v1.8M6.5 15h1.5M16 15h1.5"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  ticket: '<svg viewBox="0 0 24 24"><path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10" stroke-dasharray="2 2"/></svg>',
  cuffs: '<svg viewBox="0 0 24 24"><circle cx="7" cy="14" r="4"/><circle cx="17" cy="14" r="4"/><path d="M10 10l1.5-3h1l1.5 3"/></svg>',
  ban: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/></svg>',
  gun: '<svg viewBox="0 0 24 24"><path d="M3 8h17v4h-7l-1 2h-3l-1 4H5l1.5-6H3z"/></svg>',
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.8 3.6-5.5 7-5.5s6.2 1.7 7 5.5"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  micOff: '<svg viewBox="0 0 24 24"><path d="M15 10V6a3 3 0 0 0-5.7-1.3M9 9v2a3 3 0 0 0 5 2.2M5 11a7 7 0 0 0 11.4 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3M4 4l16 16"/></svg>',
  hang: '<svg viewBox="0 0 24 24"><path d="M3 14.5c5-4.7 13-4.7 18 0l-2.3 2.6-3.4-1.5v-2.4a10 10 0 0 0-6.6 0v2.4l-3.4 1.5z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
};
const chev = '<i class="chev"></i>';
// Only a real colour from the server goes into a style attribute.
const swatch = c => /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? String(c) : '';
const fmtDate = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); if (!m) return String(v || ''); const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };
const plateOf = v => String(v || '').toUpperCase();

/* The choices the site's forms offer (civops-civilian.js), so a value set
   here reads the same there. */
const OPT = {
  sex: ['', 'Male', 'Female', 'Non-binary', 'Unspecified'],
  race: ['', 'White', 'Black', 'Hispanic', 'Asian', 'Native American', 'Pacific Islander', 'Middle Eastern', 'Two or more', 'Other'],
  state: ['', 'SC', 'NC', 'GA', 'FL', 'TN', 'VA', 'AL', 'MS', 'KY', 'WV', 'MD', 'DE', 'NY', 'NJ', 'PA', 'OH', 'TX', 'CA', 'Other'],
  dlClass: ['', 'D — Regular', 'E — Chauffeur', 'M — Motorcycle', 'A — CDL Combination', 'B — CDL Heavy', 'C — CDL Small', 'Learner Permit', 'None'],
  dlStatus: ['', 'Valid', 'Expired', 'Suspended', 'Revoked', 'Restricted', 'Never issued'],
  hair: ['', 'Black', 'Brown', 'Blonde', 'Red', 'Auburn', 'Grey', 'White', 'Bald', 'Dyed / Other'],
  eyes: ['', 'Brown', 'Blue', 'Green', 'Hazel', 'Grey', 'Amber', 'Other'],
  build: ['', 'Slim', 'Average', 'Athletic', 'Heavy', 'Stocky', 'Tall and thin'],
  blood: ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'],
  bodyStyle: ['', 'Sedan', 'Coupe', 'SUV', 'Pickup', 'Van', 'Minivan', 'Wagon', 'Hatchback', 'Convertible', 'Motorcycle', 'Box Truck', 'Semi Tractor', 'Trailer', 'Bus', 'Other'],
  vehColor: ['', 'Black', 'White', 'Grey', 'Silver', 'Red', 'Blue', 'Green', 'Brown', 'Beige', 'Yellow', 'Orange', 'Gold', 'Purple', 'Maroon', 'Two-tone', 'Other'],
  regStatus: ['', 'Valid', 'Expired', 'Suspended', 'Not registered', 'Temporary tag'],
  insStatus: ['', 'Active', 'Lapsed', 'Cancelled', 'None'],
};
const optList = (key, val) => {
  const l = OPT[key] || [''], all = val && !l.includes(val) ? [...l, val] : l;
  return all.map(v => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(v || 'Not set')}</option>`).join('');
};
/* A grouped form's rows: [field, caption, type, placeholder]. type is text,
   date, area (a box of text), bool (a switch), or an OPT list. */
function formRows(rows, f) {
  return rows.map(([k, label, type, ph]) => {
    const v = f[k] == null ? '' : String(f[k]);
    if (type === 'area') return `<label class="fr tall"><span>${esc(label)}</span><textarea data-f="${k}" rows="3" maxlength="4000" placeholder="${esc(ph || '')}">${esc(v)}</textarea></label>`;
    if (type === 'bool') return `<label class="switch"><span>${esc(label)}${ph ? `<small>${esc(ph)}</small>` : ''}</span><input type="checkbox" data-f="${k}" ${Number(v) ? 'checked' : ''}><i></i></label>`;
    if (type === 'text' || type === 'date') return `<label class="fr"><span>${esc(label)}</span><input data-f="${k}" type="${type}" maxlength="255" placeholder="${esc(ph || '')}" value="${esc(v)}"></label>`;
    return `<label class="fr"><span>${esc(label)}</span><select data-f="${k}">${optList(type, v)}</select></label>`;
  }).join('');
}
function readForm(f) { $$('[data-f]').forEach(el => { f[el.dataset.f] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value; }); }
const kvCard = rows => { const r = rows.filter(x => String(x[1] == null ? '' : x[1]).trim()); return r.length ? `<div class="card"><dl class="kv">${r.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : ''; };
// The CAD's own words when it turns something down; ours when it says nothing.
const cadErr = (r, fallback) => (r && r.offline ? ERRORS.network : (r && typeof r.error === 'string' && r.error.length > 3 && !/^[a-z_]+$/.test(r.error) ? r.error : fallback || 'That did not work. Try again.'));

/* Speed: every list is kept from the last time it loaded. A screen draws
   what it has at once and redraws only if the fresh answer differs. When
   the phone opens, the lists are fetched ahead, so the first tap is
   usually instant too. Kept in memory only, never on disk. */
const cache = new Map();
const ACCENTS = { order: '#f2780c', orders: '#007aff', call: '#ff3b30', tips: '#d98a00', warrants: '#5856d6', cases: '#0a84c1',
  citations: '#25a244', vehicles: '#007aff', firearms: '#e8590c', profile: '#007aff', chats: '#30b350' };
const READS = {
  bootstrap: { kind: 'api', action: 'bootstrap' },
  orders: { kind: 'api', action: 'my_orders' },
  citations: { kind: 'civilian', endpoint: 'civilian.php', action: 'citations' },
  vehicles: { kind: 'civilian', endpoint: 'civilian.php', action: 'vehicles' },
  record: { kind: 'record' },
  prof: { kind: 'civilian', endpoint: 'civilian.php', action: 'profile' },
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
    <button class="cta" id="signIn">Sign in with Discord</button>`);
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
  show(list.length ? `<div class="list ic">${list.map((b, i) => `<button class="cell" data-i="${i}">
      <span class="ico" style="background:${swatch(b.accent) || '#8e8e93'}">${esc(initialsOf(b.name))}</span>
      <span class="cb"><span class="ct">${esc(b.name)}</span>${b.tagline || b.category ? `<span class="cs">${esc(b.tagline || b.category)}</span>` : ''}</span>
      <span class="tag ${b.open ? 'ok' : ''}">${b.open ? 'Open' : 'Closed'}</span>${chev}</button>`).join('')}</div>`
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
  if (!o.enabled || !here.length) { show(`<p class="note">${esc(r.business.name)} is not taking online orders right now.</p>`); return; }
  const cats = [];
  items.forEach(i => { if (!cats.includes(i.category)) cats.push(i.category); });
  show(`${!r.business.open && o.openOnly ? `<div class="banner">${esc(r.business.name)} is closed. You can look, and order once they open.</div>` : ''}
    ${cats.map(c => `${cats.length > 1 ? `<h4>${esc(c || 'Other')}</h4>` : ''}<div class="list">${items.map((it, i) => it.category !== c ? '' : `
      <button class="cell" data-item="${i}" ${it.available ? '' : 'disabled'}><span class="cb"><span class="ct">${esc(it.name)}</span>
        ${it.description ? `<span class="cs">${esc(it.description)}</span>` : ''}${it.available ? '' : '<span class="cs">Sold out</span>'}</span>
        <span class="cv">${money(it.price)}${it.options.length ? '+' : ''}</span></button>`).join('')}</div>`).join('')
      || `<p class="note">Nothing on the ${esc(w.menu.toLowerCase())} yet.</p>`}
    ${o.prepMinutes ? `<p class="foot-note">Usually ready in about ${Number(o.prepMinutes)} minutes</p>` : ''}
    <div class="foot" id="cartBar"></div>`);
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

const PIN_ROLES = { route: ['from', 'to'], onsite: ['at'], delivery: ['to'] };
const pinName = (role, o) => role === 'at' ? 'Where should they come?'
  : o && o.wording === 'rides' ? (role === 'from' ? 'Pick me up here' : 'Take me here')
  : (role === 'from' ? 'Collect from' : 'Deliver to');
function checkout(s, ctx) {
  const { biz, ordering: o, items, cart } = ctx, w = words(o);
  const modes = o.modes.filter(m => PHONE_MODES.includes(m));
  if (!ctx.mode || !modes.includes(ctx.mode)) ctx.mode = modes[0];
  const f = ctx.form || (ctx.form = { loc: '', when: '', notes: '', repeat: '' });
  const pins = ctx.points || (ctx.points = {});
  let problem = '';
  const draw = () => {
    const t = totals(items, cart, o.taxPercent), mode = ctx.mode, roles = PIN_ROLES[mode] || [];
    const closed = !biz.open && o.openOnly, low = o.minOrder > t.sub;
    show(`<h4>Your cart</h4><div class="list">
      ${cart.map((l, i) => { const it = items.find(x => x.id === l.id); if (!it) return '';
        const opts = it.options.flatMap((g, gi) => (l.options[gi] || []).map(ci => (g.choices[ci] ? g.choices[ci].label : ''))).filter(Boolean);
        return `<div class="line"><div><b>${esc(it.name)}</b>${opts.length ? `<div class="muted">${opts.map(esc).join(' · ')}</div>` : ''}${l.note ? `<div class="muted">“${esc(l.note)}”</div>` : ''}</div>
          <div class="qty"><button data-lq="${i}:-1" aria-label="One fewer">−</button><b>${l.qty}</b><button data-lq="${i}:1" aria-label="One more">+</button></div>
          <b>${money(unitPrice(it, l.options) * l.qty)}</b></div>`; }).join('')}</div>
      <fieldset style="margin-top:1.1em"><legend>How do you want it?</legend>${modes.map(m => `<label class="pick"><input type="radio" name="mode" value="${m}" ${m === mode ? 'checked' : ''}><span>${esc(modeName(m, o))}</span></label>`).join('')}</fieldset>
      ${mode === 'delivery' ? `<label class="field">Deliver to <input id="loc" maxlength="190" placeholder="Street and town" value="${esc(f.loc)}"></label>` : ''}
      ${mode === 'dinein' ? `<label class="field">Table or name <input id="loc" maxlength="190" placeholder="Table 4" value="${esc(f.loc)}"></label>` : ''}
      ${mode === 'appointment' || mode === 'onsite' ? `<label class="field">When <input id="when" type="datetime-local" value="${esc(f.when)}"></label>` : ''}
      ${roles.length ? `<h4>On the map${mode === 'delivery' ? ' <small>(optional)</small>' : ''}</h4><div class="list ic pins">${roles.map(role => `<button class="cell" data-pin="${role}">
          <span class="ico">${SVG.pin}</span><span class="cb"><span class="ct">${esc(pinName(role, o))}</span><span class="cs">${pins[role] ? 'Pin dropped' : 'Tap to drop a pin'}</span></span>
          ${pins[role] ? '<span class="tag ok">Set</span>' : ''}${chev}</button>`).join('')}</div>` : ''}
      ${mode === 'route' ? `<label class="field" style="margin-top:.8em">Landmarks <small>(optional)</small><input id="loc" maxlength="190" placeholder="Outside the bank, going to the hospital" value="${esc(f.loc)}"></label>` : ''}
      ${mode === 'onsite' ? `<label class="field" style="margin-top:.8em">What is it? <small>(optional)</small><input id="loc" maxlength="190" placeholder="Wedding at the park" value="${esc(f.loc)}"></label>
        <label class="field">Repeat <select id="repeat">${[['', 'Just once'], ['daily', 'Every day'], ['weekly', 'Every week']].map(([k, v]) => `<option value="${k}" ${k === f.repeat ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}
      ${o.notes ? `<label class="field">Note for ${esc(biz.name)} <textarea id="notes" maxlength="600" rows="2">${esc(f.notes)}</textarea></label>` : ''}
      <div class="sum"><span>Subtotal</span><span>${money(t.sub)}</span><span>Tax (${Number(o.taxPercent) || 0}%)</span><span>${money(t.tax)}</span>
        <span class="total">Total</span><span class="total">${money(t.total)}</span></div>
      ${low ? `<div class="banner">The minimum is ${money(o.minOrder)}.</div>` : ''}
      <p class="foot-note">Paid in roleplay, when you pick it up or it arrives.</p>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <div class="foot"><button class="cta" id="place" ${closed || low ? 'disabled' : ''}><span>${closed ? 'Closed right now' : esc(w.place)}</span><span>${money(t.total)}</span></button></div>`);
    const keep = () => { const g = id => { const el = $('#' + id); return el ? el.value : null; };
      if (g('loc') !== null) f.loc = g('loc'); if (g('when') !== null) f.when = g('when'); if (g('notes') !== null) f.notes = g('notes'); if (g('repeat') !== null) f.repeat = g('repeat'); };
    $$('[name=mode]').forEach(r => { r.onchange = () => { keep(); ctx.mode = r.value; f.loc = ''; problem = ''; draw(); }; });
    $$('[data-pin]').forEach(b => { b.onclick = () => { keep(); go(mapPick, ctx, b.dataset.pin); }; });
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
      const missing = mode === 'delivery' ? null : roles.find(r => !pins[r]);
      if (missing) { problem = 'Drop a pin for “' + pinName(missing, o) + '” first.'; draw(); return; }
      $('#place').disabled = true;
      const r = await api('order_place', { businessId: biz.id, fulfilment: mode, location: ['delivery', 'dinein', 'route', 'onsite'].includes(mode) ? f.loc : '',
        scheduledFor: mode === 'appointment' || mode === 'onsite' ? f.when : '', notes: f.notes,
        points: roles.filter(r => pins[r]).map(r => ({ role: r, px: pins[r].px, py: pins[r].py })), repeat: mode === 'onsite' ? f.repeat : '',
        items: cart.map(l => ({ id: l.id, qty: l.qty, options: l.options, note: l.note })) }, true);
      if (!s.live()) return;
      if (!r || !r.success) { problem = errText(r); draw(); return; }
      cart.length = 0; ctx.form = null; ctx.points = {}; cache.delete('orders');
      swap(orderStatus, r.order.id, { ...r.order, businessName: biz.name }, r.message || '');
    };
  };
  draw();
}

/* Drop a pin on the county map (the image the site's map uses, 3121 px
   square; a pin is a point on it). Drag to look around, tap to drop. */
const MAP_PX = 3121, MAP_IMG = 'https://cad.scrpmdt.com/fall_blank.png?v=20260928';
function mapPick(s, ctx, role) {
  title(pinName(role, ctx.ordering));
  let pin = ctx.points[role] ? { ...ctx.points[role] } : null;
  show(`<div class="map" id="map"><div class="layer" id="layer"><img src="${MAP_IMG}" alt="County map" draggable="false"><span class="pin" id="pin" hidden></span></div>
      <div class="mapzoom"><button id="zin" aria-label="Zoom in">+</button><button id="zout" aria-label="Zoom out">−</button></div></div>
    <p class="foot-note">Tap to drop the pin. Drag to move around the county.</p>
    <div class="foot"><button class="cta" id="use" ${pin ? '' : 'disabled'}>Use this spot</button>${ctx.points[role] ? '<button class="cta light warn" id="clear">Remove pin</button>' : ''}</div>`);
  const box = $('#map'), layer = $('#layer'), pinEl = $('#pin');
  layer.style.width = layer.style.height = MAP_PX + 'px';
  const W = box.clientWidth, H = box.clientHeight, fit = Math.max(W, H) / MAP_PX;
  let k = pin ? Math.max(fit, 0.32) : fit, x = 0, y = 0;
  const clamp = () => {
    const size = MAP_PX * k;
    x = size <= W ? (W - size) / 2 : Math.min(0, Math.max(W - size, x));
    y = size <= H ? (H - size) / 2 : Math.min(0, Math.max(H - size, y));
  };
  const paint = () => {
    clamp();
    layer.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    pinEl.hidden = !pin;
    if (pin) Object.assign(pinEl.style, { left: pin.px + 'px', top: pin.py + 'px', transform: `scale(${1 / k})` });
  };
  const zoom = (by, cx = W / 2, cy = H / 2) => { const nk = Math.min(1.2, Math.max(fit, k * by)); x = cx - (cx - x) * nk / k; y = cy - (cy - y) * nk / k; k = nk; paint(); };
  if (pin) { x = W / 2 - pin.px * k; y = H / 2 - pin.py * k; }
  paint();
  let down = null;
  box.onpointerdown = e => { if (e.target.closest('.mapzoom')) return; down = { x: e.clientX, y: e.clientY, ox: x, oy: y, moved: false }; box.setPointerCapture(e.pointerId); };
  box.onpointermove = e => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) down.moved = true; if (down.moved) { x = down.ox + dx; y = down.oy + dy; paint(); } };
  box.onpointerup = e => {
    if (!down) return; const was = down; down = null;
    if (was.moved) return;
    const rect = box.getBoundingClientRect();
    const px = (e.clientX - rect.left - x) / k, py = (e.clientY - rect.top - y) / k;
    if (px < 0 || py < 0 || px > MAP_PX || py > MAP_PX) return;
    pin = { px: Math.round(px * 10) / 10, py: Math.round(py * 10) / 10 };
    if (k < 0.2) zoom(0.32 / k, e.clientX - rect.left, e.clientY - rect.top); else paint();
    $('#use').disabled = false;
  };
  box.onwheel = e => { e.preventDefault(); const rect = box.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - rect.left, e.clientY - rect.top); };
  $('#zin').onclick = () => zoom(1.5);
  $('#zout').onclick = () => zoom(1 / 1.5);
  $('#use').onclick = () => { if (pin) ctx.points[role] = pin; nativeBack(); };
  const clear = $('#clear');
  if (clear) clear.onclick = () => { delete ctx.points[role]; nativeBack(); };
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
    show(list.length ? `<div class="list">${list.map(o => `<button class="cell" data-o="${esc(o.id)}"><span class="cb">
        <span class="ct">${esc(o.businessName)} <span class="muted">#${esc(o.number)}</span></span>
        ${o.status !== 'cancelled' ? `<span class="steps">${STEPS.map(x => `<i class="${STEPS.indexOf(x) <= STEPS.indexOf(o.status) ? 'done' : ''}"></i>`).join('')}</span>` : ''}
        <span class="cs">${o.status === 'cancelled' ? esc(o.reason || 'Cancelled') + ' · ' : ''}${(o.items || []).map(l => esc(l.qty + '× ' + l.name)).join(', ')} · ${money(o.total)} · ${ago(o.createdAt)}${o.repeat ? ' · ' + esc(REPEATS[o.repeat] || '') : ''}</span></span>
        <span class="tag ${o.status === 'ready' || o.status === 'completed' ? 'ok' : o.status === 'cancelled' ? 'hot' : 'on'}">${esc(STATUS[o.status] || o.status)}</span>${chev}</button>`).join('')}</div>`
      : '<p class="note">No orders yet. Order from a business in the Order app.</p>');
    $$('[data-o]').forEach(b => { b.onclick = () => go(orderStatus, b.dataset.o, null, ''); });
  };
  const refresh = () => cached(s, 'orders', draw);
  await refresh();
  if (s.live()) timer = setInterval(() => { if (s.live()) refresh(); }, 10000);
}
function alertIn(text) { const p = document.createElement('p'); p.className = 'err'; p.textContent = text; scr.prepend(p); }

/* Citations, arrests and trespass notices: read them, mark a ticket paid
   (or choose not to pay), and choose what stays on your record. */
/* Citations, arrests and trespass notices: read them, mark a ticket paid
   (or choose not to pay, and what that costs), and choose what stays on
   your record for roleplay. The same choices as the site's Citations page. */
async function citations(s) {
  title('Citations');
  if (!(await signedIn(s))) return;
  cached(s, 'citations', r => {
    const flags = r.flags || {}, cits = r.citations || [], arr = r.arrests || [], tres = r.trespass || [];
    const sub = c => [c.fine ? '$' + c.fine : '', day(c.issued_at), c.department].filter(Boolean).map(esc).join(' · ');
    show(`${flags.dl_suspended || flags.warrant ? `<div class="alert"><b>${[flags.dl_suspended ? 'Licence suspended' : '', flags.warrant ? 'Active warrant' : ''].filter(Boolean).join(' · ')}</b>
        ${flags.reason ? `<span>${esc(flags.reason)}</span>` : ''}<span>Mark the citation paid to clear it.</span></div>` : ''}
      <h4>Citations</h4>${cits.length ? `<div class="list ic">${cits.map(c => `<button class="cell" data-open="c:${esc(c.id)}">
          <span class="ico" style="background:${c.unpaid ? '#ff3b30' : '#34c759'}">${SVG.ticket}</span>
          <span class="cb"><span class="ct">${esc(c.type || 'Citation')}</span><span class="cs">${sub(c)}</span></span>
          ${c.unpaid ? '<span class="tag hot">Unpaid</span>' : ''}${chev}</button>`).join('')}</div>`
        : '<p class="empty">No citations on record.</p>'}
      <h4>Arrests</h4>${arr.length ? `<div class="list ic">${arr.map(a => `<button class="cell" data-open="a:${esc(a.id)}">
          <span class="ico" style="background:#5856d6">${SVG.cuffs}</span>
          <span class="cb"><span class="ct">${esc(a.type || 'Arrest')}</span><span class="cs">${sub(a)}</span></span>
          ${a.rp_applies ? `<span class="tag ${a.in_rp ? 'hot' : ''}">${a.in_rp ? 'On record' : 'Dropped'}</span>` : ''}${chev}</button>`).join('')}</div>`
        : '<p class="empty">No arrests on record.</p>'}
      ${tres.length ? `<h4>Trespass notices</h4><div class="list ic">${tres.map(t => `<button class="cell" data-open="t:${esc(t.case_number)}">
          <span class="ico" style="background:#ff9500">${SVG.ban}</span>
          <span class="cb"><span class="ct">${esc(t.property_name || t.property_address || 'Property')}</span><span class="cs">${[day(t.issued_at), t.department].filter(Boolean).map(esc).join(' · ')}</span></span>
          <span class="tag ${t.status === 'active' ? 'hot' : t.status === 'rescinded' ? 'ok' : ''}">${esc(TRESPASS[t.status] || t.status)}</span>${chev}</button>`).join('')}</div>` : ''}`);
    $$('[data-open]').forEach(b => { b.onclick = () => { const i = b.dataset.open.indexOf(':'); go(recordItem, b.dataset.open.slice(0, i), b.dataset.open.slice(i + 1)); }; });
  });
}
const TRESPASS = { active: 'On record', off_record: 'Off record', rescinded: 'Rescinded', expired: 'Expired' };
const whenFull = v => { const d = v ? new Date(String(v).replace(' ', 'T')) : null; return d && !isNaN(d) ? d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : String(v || ''); };

/* One ticket, arrest or notice. kind: c, a or t. */
function recordItem(s, kind, key) {
  let busyOn = '';
  const find = () => { const r = cache.get('citations') || {};
    const list = kind === 'c' ? r.citations : kind === 'a' ? r.arrests : r.trespass;
    return (list || []).find(x => String(kind === 't' ? x.case_number : x.id) === key); };
  const act = async (action, body) => {
    busyOn = action; draw();
    const r = await cad('civilian.php', action, body, true);
    if (!s.live()) return;
    busyOn = '';
    if (!good(r)) { draw(); alertIn(cadErr(r)); return; }
    await fetchRead('citations');
    if (s.live()) draw();
  };
  const draw = () => {
    const c = find();
    if (!c) { nativeBack(); return; }
    if (kind === 't') return drawNotice(c);
    title(kind === 'c' ? 'Citation' : 'Arrest');
    const state = kind === 'c' ? (c.unpaid ? (c.in_rp === false ? 'Unpaid · out of roleplay' : 'Unpaid · ' + (c.consequence === 'warrant' ? 'warrant out' : 'licence suspended')) : 'Paid') : '';
    show(`<div class="hero"><span class="big" style="background:${kind === 'a' ? '#5856d6' : c.unpaid ? '#ff3b30' : '#34c759'}">${kind === 'a' ? SVG.cuffs : SVG.ticket}</span>
        <b>${esc(c.type || (kind === 'a' ? 'Arrest' : 'Citation'))}</b>${c.fine ? `<span>$${esc(c.fine)}</span>` : ''}
        ${kind === 'c' ? `<span class="tag ${c.unpaid ? 'hot' : 'ok'}">${esc(state)}</span>` : ''}</div>
      ${kvCard([['Issued', whenFull(c.issued_at)], ['Officer', c.officer], ['Agency', c.department], ['Where', c.location], ['Plate', plateOf(c.plate)]])}
      ${c.description ? `<div class="card">${esc(c.description)}</div>` : ''}
      ${kind === 'c' ? (c.unpaid
        ? `<button class="cta" data-pay="paid" ${busyOn ? 'disabled' : ''}>${busyOn === 'citation_status' ? 'Saving…' : 'Mark paid'}</button>`
        : `<h4>Not paying?</h4><div class="list">
            <button class="cell action" data-pay="suspended" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Leave unpaid, suspend my licence</span></span></button>
            <button class="cell action" data-pay="warrant" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Leave unpaid, a warrant goes out</span></span></button></div>
           <p class="foot-note">Officers see this when they run your name or plate.</p>`) : ''}
      ${c.rp_applies ? rpControl(c, kind === 'a', busyOn) : ''}`);
    $$('[data-pay]').forEach(b => { b.onclick = () => act('citation_status', b.dataset.pay === 'paid'
      ? { ticket_id: Number(c.id), unpaid: false } : { ticket_id: Number(c.id), unpaid: true, consequence: b.dataset.pay }); });
    $$('[data-rp]').forEach(b => { b.onclick = () => { if (b.dataset.rp !== (c.rp_mode || 'auto')) act('citation_rp', { ticket_id: Number(c.id), mode: b.dataset.rp }); }; });
  };
  const drawNotice = t => {
    title('Trespass notice');
    const ends = t.indefinite ? 'until rescinded' : 'until ' + whenFull(t.expires_at);
    const live = t.status === 'active' || t.status === 'off_record';
    const record = !live ? '' : t.rp_keep ? `Kept on your record ${ends}.`
      : t.status === 'active' ? `On your record until ${whenFull(t.rp_until)}${t.rp_keepable ? ', then it drops off unless you keep it' : ''}.`
      : `Dropped off your record ${whenFull(t.rp_until)} (the 7-day roleplay limit). The notice itself runs ${ends}.`;
    show(`<div class="hero"><span class="big" style="background:#ff9500">${SVG.ban}</span><b>${esc(t.property_name || t.property_address || 'Property')}</b>
        <span class="tag ${t.status === 'active' ? 'hot' : t.status === 'rescinded' ? 'ok' : ''}">${esc(TRESPASS[t.status] || t.status)}</span></div>
      ${live ? `<div class="banner">Do not enter this property ${esc(ends)}.</div>` : ''}
      ${kvCard([['Address', [t.property_address, t.property_postal ? 'postal ' + t.property_postal : ''].filter(Boolean).join(', ')], ['Served', whenFull(t.issued_at)], ['Officer', t.officer],
        ['Agency', t.department], ['Case', t.case_number], ['Requested by', [t.complainant_name, t.complainant_title].filter(Boolean).join(', ')], ['Reason', t.reason],
        ['Rescinded', t.status === 'rescinded' ? whenFull(t.revoked_at) + (t.revoke_source === 'owner' ? ' by the owner' : '') : '']])}
      ${record ? `<p class="foot-note">${esc(record)}</p>` : ''}
      ${live && t.rp_keepable ? `<button class="cta ${t.rp_keep ? 'light' : ''}" id="keep" ${busyOn ? 'disabled' : ''}>${t.rp_keep ? 'Let it drop off after 7 days' : 'Keep it on my record'}</button>` : ''}`);
    const k = $('#keep');
    if (k) k.onclick = () => act('trespass_rp', { case_number: String(t.case_number), keep: !t.rp_keep });
  };
  draw();
}
/* On record or not: Auto keeps a ticket a week and an arrest two weeks,
   Keep holds it, Drop hides it (an arrest only once it is a week old). */
function rpControl(c, isArrest, busyOn) {
  const mode = c.rp_mode || 'auto', what = isArrest ? 'arrest' : 'ticket';
  const short = v => v ? new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  const canDrop = c.rp_can_drop !== false || mode === 'out';
  const note = mode === 'in' ? `Kept on record. Officers see this ${what} in a records search.`
    : mode === 'out' ? `Dropped. Hidden from officers${isArrest ? '' : ', and it cannot suspend your licence'}.`
    : c.in_rp ? `On record until ${short(c.rp_until)}, then it drops off by itself.` : `Dropped off by itself on ${short(c.rp_until)}.`;
  return `<h4>On your record <span class="tag ${c.in_rp ? 'hot' : ''}" style="margin-left:.4em">${c.in_rp ? 'On record' : 'Dropped'}</span></h4>
    <div class="seg" style="margin-top:0">${[['auto', 'Auto'], ['in', 'Keep'], ['out', 'Drop']].map(([m, l]) =>
      `<button data-rp="${m}" class="${mode === m ? 'on' : ''}" ${busyOn || (m === 'out' && !canDrop) ? 'disabled' : ''}>${l}</button>`).join('')}</div>
    <p class="foot-note">${esc(note)}${!canDrop ? ' You can drop it from ' + esc(short(c.rp_drop_from)) + '.' : ''}</p>`;
}

/* Vehicles: everything the site's Vehicles page does, on the phone. */
async function vehicles(s) {
  title('Vehicles');
  if (!(await signedIn(s))) return;
  cached(s, 'vehicles', r => {
    const list = r.vehicles || [];
    show(`${list.length ? `<div class="list ic">${list.map(v => { const st = String(v.status || 'registered').toLowerCase();
        return `<button class="cell" data-v="${esc(v.id)}">${carIcon(v)}
          <span class="cb"><span class="ct">${esc(v.label || 'Unlisted vehicle')}</span><span class="cs">${[plateOf(v.plate), v.plate_state].filter(Boolean).map(esc).join(' · ') || 'No plate'}</span></span>
          ${st !== 'registered' ? `<span class="tag ${st === 'stolen' ? 'hot' : st === 'recovered' ? 'ok' : ''}">${esc(VEH_STATUS[st] || st)}</span>` : vehNeeds(v) ? `<span class="tag hot">${esc(vehNeeds(v))}</span>` : ''}${chev}</button>`; }).join('')}</div>`
      : '<p class="empty">No vehicles yet. Add one so officers are not guessing at your plate.</p>'}
      <button class="cta" id="add">Add a vehicle</button>`);
    $$('[data-v]').forEach(b => { b.onclick = () => go(vehicleView, b.dataset.v); });
    $('#add').onclick = () => go(vehicleForm, '');
  });
}
const VEH_STATUS = { registered: 'Registered', stolen: 'Stolen', recovered: 'Recovered', destroyed: 'Destroyed' };
const SWATCH = { Black: '#1c1c1e', White: '#f2f2f2', Grey: '#8e8e93', Silver: '#c7c7cc', Red: '#d70015', Blue: '#0a60d0', Green: '#248a3d',
  Brown: '#7a5230', Beige: '#d8c8a8', Yellow: '#f5c400', Orange: '#f07a10', Gold: '#c9a23a', Purple: '#7d3fc6', Maroon: '#7b1e2b' };
const LIGHT = ['White', 'Silver', 'Beige', 'Yellow'];
const carIcon = (v, big) => { const c = SWATCH[v.color] || '#3a3a3c';
  return `<span class="${big ? 'big' : 'ico'}" style="background:${c};color:${LIGHT.includes(v.color) ? '#1c1c1e' : '#fff'}${LIGHT.includes(v.color) ? ';box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)' : ''}">${SVG.car}</span>`; };
// What needs doing: registration or insurance that has run out.
const vehNeeds = v => { const today = new Date().toISOString().slice(0, 10), past = d => /^\d{4}-\d{2}-\d{2}/.test(String(d || '')) && String(d).slice(0, 10) < today;
  return past(v.registration_expires) || /expired/i.test(v.registration_status || '') ? 'Expired'
    : past(v.insurance_expires) || /lapsed|cancelled|none/i.test(v.insurance_status || '') ? 'Uninsured' : ''; };
const findVehicle = id => ((cache.get('vehicles') || {}).vehicles || []).find(v => String(v.id) === String(id));
const putVehicles = r => { if (r && Array.isArray(r.vehicles)) cache.set('vehicles', { ...(cache.get('vehicles') || {}), vehicles: r.vehicles }); };
const arrestWhen = v => { const d = v ? new Date(String(v).replace(' ', 'T')) : null; return d && !isNaN(d) ? d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : String(v || ''); };

function vehicleView(s, id) {
  let busyOn = '', stealing = false, armed = '';
  const act = async (action, body, after) => {
    busyOn = action; draw();
    const r = await cad('civilian.php', action, { vehicle_id: Number(id), ...body }, true);
    if (!s.live()) { putVehicles(r); return; }
    busyOn = '';
    if (!r || !Array.isArray(r.vehicles)) { draw(); alertIn(cadErr(r)); return; }
    putVehicles(r);
    if (after) after(); else draw();
  };
  const draw = () => {
    const v = findVehicle(id);
    if (!v) { nativeBack(); return; }
    const st = String(v.status || 'registered').toLowerCase();
    title(v.label || 'Vehicle');
    const crimes = v.crimes || [];
    const other = kvCard([['Lienholder', v.lienholder], ['USDOT', v.usdot_number], ['GVWR', v.gvwr], ['Commercial', Number(v.is_commercial) ? 'Yes' : ''], ['Placard', Number(v.disability_placard) ? 'Disability placard' : '']]);
    show(`<div class="hero">${carIcon(v, true)}<b>${esc(v.label || 'Unlisted vehicle')}</b>
        ${v.plate ? `<span class="tag plate">${esc(plateOf(v.plate))}</span>` : ''}
        ${st !== 'registered' ? `<span class="tag ${st === 'stolen' ? 'hot' : st === 'recovered' ? 'ok' : ''}">${esc(VEH_STATUS[st] || st)}</span>` : ''}</div>
      ${st === 'stolen' && v.stolen_details ? `<div class="banner">${esc(v.stolen_details)}</div>` : ''}
      <h4>Vehicle</h4>${kvCard([['Plate state', v.plate_state], ['Year', v.year], ['Make', v.make], ['Model', v.model], ['Body', v.body_style], ['Colour', [v.color, v.secondary_color].filter(Boolean).join(' / ')], ['VIN', v.vin]]) || '<p class="empty">Nothing filled in.</p>'}
      <h4>Registration</h4>${kvCard([['Owner', v.registered_owner], ['Status', v.registration_status], ['Expires', fmtDate(v.registration_expires)]]) || '<p class="empty">Nothing filled in.</p>'}
      <h4>Insurance</h4>${kvCard([['Carrier', v.insurance_provider], ['Policy', v.insurance_policy], ['Status', v.insurance_status], ['Expires', fmtDate(v.insurance_expires)]]) || '<p class="empty">Nothing filled in.</p>'}
      ${other ? `<h4>Other</h4>${other}` : ''}
      ${v.notes ? `<h4>Notes</h4><div class="card">${esc(v.notes)}</div>` : ''}
      <div class="list" style="margin-top:1.4em"><button class="cell action" id="edit"><span class="cb"><span class="ct">Edit details</span></span>${chev}</button></div>
      <h4>Standing</h4>
      ${stealing ? `<div class="form"><label class="fr"><span>Taken from</span><input id="where" maxlength="255" placeholder="Optional"></label></div>
          <div class="row2"><button class="cta light" id="nevermind">Cancel</button><button class="cta red" id="report" ${busyOn ? 'disabled' : ''}>${busyOn ? 'Reporting…' : 'Report stolen'}</button></div>`
        : `<div class="list">
          ${st === 'stolen' ? `<button class="cell action" data-st="recovered" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Mark recovered</span></span></button>`
            : `<button class="cell danger" id="steal" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Report stolen</span></span></button>`}
          ${st !== 'registered' ? `<button class="cell action" data-st="registered" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Back on my record</span></span></button>` : ''}</div>`}
      <h4>Linked to</h4>
      ${crimes.length ? `<div class="list">${crimes.map(c => `<div class="cell"><span class="cb"><span class="ct">${esc(c.subject_name)}</span>
          <span class="cs">${[c.charges, arrestWhen(c.occurred_at)].filter(Boolean).map(esc).join(' · ')}</span></span>
          <button class="small-btn warn" data-un="${esc(c.id)}">${armed === 'c' + c.id ? 'Remove?' : 'Remove'}</button></div>`).join('')}</div>` : ''}
      <div class="list"><button class="cell action" id="link"><span class="cb"><span class="ct">Link an arrest</span></span>${chev}</button></div>
      <div class="list" style="margin-top:1.6em"><button class="cell danger" id="del" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">${armed === 'del' ? 'Tap again to remove this vehicle' : 'Remove vehicle'}</span></span></button></div>
      <p class="foot-note">Removing it stops officers' MDT filling in from it.</p>`);
    $('#edit').onclick = () => go(vehicleForm, id);
    $('#link').onclick = () => go(linkArrests, 'vehicle', id);
    $$('[data-st]').forEach(b => { b.onclick = () => act('vehicle_status', { status: b.dataset.st, stolen_details: '' }); });
    const steal = $('#steal'); if (steal) steal.onclick = () => { stealing = true; draw(); $('#where').focus(); };
    const no = $('#nevermind'); if (no) no.onclick = () => { stealing = false; draw(); };
    const rep = $('#report'); if (rep) rep.onclick = () => { const where = $('#where').value.trim(); stealing = false; act('vehicle_status', { status: 'stolen', stolen_details: where }); };
    $$('[data-un]').forEach(b => { b.onclick = () => { const k = 'c' + b.dataset.un;
      if (armed !== k) { armed = k; draw(); return; }
      armed = ''; act('vehicle_unlink_crime', { crime_id: Number(b.dataset.un) }); }; });
    $('#del').onclick = async () => {
      if (armed !== 'del') { armed = 'del'; draw(); return; }
      armed = ''; busyOn = 'vehicle_delete'; draw();
      const r = await cad('civilian.php', 'vehicle_delete', { vehicle_id: Number(id) }, true);
      if (!r || !r.deleted) { busyOn = ''; if (s.live()) { draw(); alertIn(cadErr(r, 'Could not remove the vehicle.')); } return; }
      putVehicles(r);
      if (s.live()) nativeBack();
    };
  };
  draw();
}

/* Recent arrests in your name, ticked and tied to a vehicle or a gun.
   The same list the site offers (the last week). */
async function linkArrests(s, kind, id) {
  title('Link an arrest');
  busy();
  const r = await cad('firearms.php', 'arrests', {});
  if (!s.live()) return;
  if (!r || r.success === false || !Array.isArray(r.arrests)) { show(`<p class="err">${esc(cadErr(r, 'Could not load your arrests.'))}</p>`); return; }
  const list = r.arrests, picked = new Set();
  let sending = false;
  const draw = () => {
    show(`${list.length ? `<div class="list">${list.map((c, i) => `<label class="pick"><input type="checkbox" data-i="${i}" ${picked.has(i) ? 'checked' : ''}>
        <span class="cb"><span class="ct">${esc(c.subject_name)}</span><span class="cs">${[c.charges, arrestWhen(c.occurred_at)].filter(Boolean).map(esc).join(' · ')}</span></span></label>`).join('')}</div>
        <p class="foot-note">Arrests in your name from the last ${esc(r.days || 7)} days.</p>
        <button class="cta" id="go" ${picked.size && !sending ? '' : 'disabled'}>${sending ? 'Linking…' : picked.size > 1 ? `Link ${picked.size} arrests` : 'Link'}</button>`
      : `<p class="empty">No arrests in your name from the last ${esc(r.days || 7)} days.</p>`}`);
    $$('[data-i]').forEach(b => { b.onchange = () => { const i = Number(b.dataset.i); b.checked ? picked.add(i) : picked.delete(i); draw(); }; });
    const g = $('#go');
    if (g) g.onclick = async () => {
      sending = true; draw();
      const crimes = [...picked].map(i => list[i]);
      const res = kind === 'vehicle'
        ? await cad('civilian.php', 'vehicle_link_crime', { vehicle_id: Number(id), crimes }, true)
        : await cad('firearms.php', 'link_crime', { firearm_id: Number(id), crimes }, true);
      sending = false;
      if (!res || !res.linked) { if (s.live()) { draw(); alertIn(cadErr(res, 'Nothing was linked.')); } return; }
      if (kind === 'vehicle') putVehicles(res); else putGun(res.firearm);
      if (s.live()) nativeBack();
    };
  };
  draw();
}


/* Add or edit a vehicle. Type the plate and the rest can be filled from
   it: only blank fields are touched, as on the site. */
const VEH_GROUPS = [
  ['Vehicle', [['plate_state', 'Plate state', 'state'], ['year', 'Year', 'text', '2019'], ['make', 'Make', 'text', 'Ford'], ['model', 'Model', 'text', 'Explorer'],
    ['body_style', 'Body', 'bodyStyle'], ['color', 'Colour', 'vehColor'], ['secondary_color', 'Second colour', 'text', 'Trim or two-tone'], ['vin', 'VIN', 'text', '17 characters']]],
  ['Registration', [['registered_owner', 'Owner', 'text', 'Defaults to you'], ['registration_status', 'Status', 'regStatus'], ['registration_expires', 'Expires', 'date']]],
  ['Insurance', [['insurance_provider', 'Carrier', 'text', 'Palmetto Mutual'], ['insurance_policy', 'Policy', 'text'], ['insurance_status', 'Status', 'insStatus'], ['insurance_expires', 'Expires', 'date']]],
  ['Other', [['lienholder', 'Lienholder', 'text', 'Bank or finance company'], ['usdot_number', 'USDOT', 'text', 'Commercial only'], ['gvwr', 'GVWR', 'text', 'Commercial only'],
    ['is_commercial', 'Commercial vehicle', 'bool', 'CDL / CVE applies'], ['disability_placard', 'Disability placard', 'bool']]],
];
const VEH_KEYS = ['plate', ...VEH_GROUPS.flatMap(g => g[1].map(r => r[0])), 'notes'];
function vehicleForm(s, id) {
  const old = id ? findVehicle(id) : null;
  if (id && !old) { nativeBack(); return; }
  title(old ? 'Edit vehicle' : 'New vehicle');
  const f = old ? Object.fromEntries(VEH_KEYS.map(k => [k, old[k] == null ? '' : old[k]]))
    : { plate_state: 'SC', registration_status: 'Valid', insurance_status: 'Active', registered_owner: (((cache.get('record') || {}).profile || {}).display_name) || '', is_commercial: 0, disability_placard: 0 };
  let problem = '', note = '', saving = false, filling = false;
  const draw = () => {
    show(`<div class="form"><label class="fr"><span>Plate</span><input data-f="plate" maxlength="16" placeholder="ABC1234" style="text-transform:uppercase" value="${esc(f.plate || '')}"></label>
        <button class="cell action" id="fill" ${filling ? 'disabled' : ''}><span class="cb"><span class="ct">${filling ? 'Filling in…' : 'Fill in from the plate'}</span></span></button></div>
      ${note ? `<p class="foot-note">${esc(note)}</p>` : ''}
      ${VEH_GROUPS.map(([h, rows]) => `<h4>${esc(h)}</h4><div class="form">${formRows(rows, f)}</div>`).join('')}
      <h4>Notes</h4><div class="form">${formRows([['notes', 'Notes', 'area', 'Modifications, damage, anything an officer would notice']], f)}</div>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <button class="cta" id="save" ${saving ? 'disabled' : ''}>${saving ? 'Saving…' : 'Save vehicle'}</button>`);
    const vin = $('[data-f="vin"]');
    vin.maxLength = 17;
    vin.oninput = () => { const c = vin.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17); if (c !== vin.value) vin.value = c; };
    $('#fill').onclick = async () => {
      readForm(f);
      const plate = String(f.plate || '').trim();
      if (plate.length < 2) { problem = 'Type the plate first. Everything else is filled from it.'; note = ''; draw(); $('[data-f="plate"]').focus(); return; }
      filling = true; problem = ''; draw();
      const r = await cad('civilian.php', 'vehicle_autofill', { plate });
      if (!s.live()) return;
      filling = false; readForm(f);
      if (!r || !r.vehicle) { problem = cadErr(r, 'Could not fill that plate in.'); note = ''; draw(); return; }
      let n = 0;
      for (const [k, val] of Object.entries(r.vehicle)) {
        if (!VEH_KEYS.includes(k) || k === 'plate' || k === 'is_commercial' || k === 'disability_placard') continue;
        if (String(f[k] == null ? '' : f[k]).trim() !== '') continue;
        if (val == null || String(val) === '') continue;
        f[k] = String(val); n++;
      }
      const seen = (r.known_from_sightings || []).length;
      note = n ? `Filled ${n} field${n === 1 ? '' : 's'}${seen ? ', ' + seen + ' from what officers have already logged' : ''}. Check it over and save.` : 'Everything was already filled in.';
      draw();
    };
    $('#save').onclick = async () => {
      readForm(f);
      const v = {};
      VEH_KEYS.forEach(k => { const x = f[k]; v[k] = k === 'is_commercial' || k === 'disability_placard' ? (Number(x) ? 1 : 0) : String(x == null ? '' : x).trim(); });
      v.plate = v.plate.toUpperCase();
      if (v.vin) v.vin = v.vin.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
      if (!v.plate && !v.make && !v.model) { problem = 'Give the vehicle at least a plate, make or model.'; draw(); return; }
      saving = true; problem = ''; draw();
      const r = await cad('civilian.php', 'vehicle_save', { vehicle_id: old ? Number(old.id) : 0, vehicle: v }, true);
      saving = false;
      if (!r || !r.saved) { if (s.live()) { problem = r && r.code === 'identity_incomplete' ? (r.error || 'Finish your profile first.') : cadErr(r, 'Could not save the vehicle.'); draw(); } return; }
      putVehicles(r);
      if (!s.live()) return;
      if (old) nativeBack(); else swap(vehicleView, r.vehicle_id);
    };
  };
  draw();
}

/* Profile: your licence, your character, and the whole record behind it,
   read and edited here. Switching or making characters is here too. */
const PROF_GROUPS = [
  ['Identity', [['display_name', 'Name on record', 'text', 'Full name'], ['first_name', 'First', 'text'], ['middle_name', 'Middle', 'text'], ['last_name', 'Last', 'text'],
    ['suffix', 'Suffix', 'text', 'Jr, Sr, III'], ['known_aliases', 'Aliases', 'text'], ['dob', 'Date of birth', 'date'], ['sex', 'Sex', 'sex'], ['race', 'Race', 'race']]],
  ['Contact', [['phone', 'Phone', 'text'], ['email_contact', 'Email', 'text'], ['address', 'Address', 'text', 'Street'], ['city', 'City', 'text'],
    ['state', 'State', 'state'], ['zip', 'ZIP', 'text'], ['mailing_address', 'Mailing address', 'text', 'If different']]],
  ['Driver licence', [['dl_number', 'Number', 'text'], ['dl_state', 'State', 'state'], ['dl_class', 'Class', 'dlClass'], ['dl_status', 'Status', 'dlStatus'],
    ['dl_expires', 'Expires', 'date'], ['dl_endorsements', 'Endorsements', 'text'], ['dl_restrictions', 'Restrictions', 'text'], ['glasses', 'Corrective lenses', 'bool']]],
  ['Description', [['height', 'Height', 'text', `5'10"`], ['weight', 'Weight', 'text', '170 lbs'], ['hair_color', 'Hair', 'hair'], ['eye_color', 'Eyes', 'eyes'],
    ['build', 'Build', 'build'], ['complexion', 'Complexion', 'text'], ['facial_hair', 'Facial hair', 'text'], ['scars_marks_tattoos', 'Scars, marks, tattoos', 'area'],
    ['blood_type', 'Blood type', 'blood'], ['medical_notes', 'Medical notes', 'area'], ['organ_donor', 'Organ donor', 'bool']]],
  ['Background', [['occupation', 'Occupation', 'text'], ['employer', 'Employer', 'text'], ['emergency_contact_name', 'Emergency contact', 'text'],
    ['emergency_contact_phone', 'Their phone', 'text'], ['ccw_permit', 'Concealed carry permit', 'bool'], ['ccw_permit_number', 'Permit number', 'text'],
    ['ccw_permit_expires', 'Permit expires', 'date'], ['profile_notes', 'Notes', 'area']]],
];
const PROF_TEXT = PROF_GROUPS.flatMap(g => g[1]).filter(r => r[2] !== 'bool').map(r => r[0]);
const PROF_BOOL = ['organ_donor', 'glasses', 'ccw_permit'];
const shown = (k, v) => PROF_BOOL.includes(k) ? (Number(v) ? 'Yes' : '') : /dob|expires/.test(k) ? fmtDate(v) : v;

async function profile(s) {
  title('Profile');
  if (!(await signedIn(s))) return;
  cached(s, 'prof', r => {
    if (!r.profile) { show(failText(r)); return; }
    const p = r.profile, idn = r.identity || {}, act = (r.personas || []).find(x => x.active);
    const avatar = (cache.get('record') || {}).avatar || '';
    show(`${licenceCard(p, avatar)}
      ${idn.complete === false ? `<div class="banner">Link your Roblox account on the site before you save changes.
          <button class="small-btn" id="link">Link on the site</button></div>` : ''}
      <div class="list ic"><button class="cell" id="chars"><span class="ico" style="background:#636366">${SVG.person}</span>
        <span class="cb"><span class="ct">Character</span><span class="cs">${esc((act && act.label) || p.display_name || 'Unnamed')}</span></span>
        <span class="cv">${(r.personas || []).length > 1 ? esc((r.personas || []).length) : ''}</span>${chev}</button></div>
      ${PROF_GROUPS.map(([h, rows]) => { const card = kvCard(rows.map(([k, l]) => [l, shown(k, p[k])])); return card ? `<h4>${esc(h)}</h4>${card}` : ''; }).join('')}
      <button class="cta" id="edit">Edit profile</button>`);
    $('#chars').onclick = () => go(characters);
    $('#edit').onclick = () => go(profileForm);
    const l = $('#link'); if (l) l.onclick = () => openWeb('#profile');
  });
}
/* The card an officer sees on a stop, in the site's colours. */
function licenceCard(p, avatar) {
  const flags = p.citation_flags || ((cache.get('citations') || {}).flags) || {};
  const status = flags.dl_suspended ? 'Suspended' : p.dl_status || '';
  const name = [p.last_name, [p.first_name, p.middle_name].filter(Boolean).join(' ')].filter(Boolean).join(', ') || p.display_name || '';
  return `<div class="licence"><div class="lh"><img src="../assets/icon.png" alt=""><span>SCRP · DRIVER LICENSE</span><span>${esc(p.dl_state || 'SC')}</span></div>
    <div class="lb"><span class="ph">${avatar ? `<img src="${esc(avatar)}" alt="">` : esc(initialsOf(p.display_name))}</span>
      <div><div class="nm">${esc(name.toUpperCase())}</div><dl>
        ${[['DL', p.dl_number], ['DOB', fmtDate(p.dob)], ['CLASS', String(p.dl_class || '').split(' ')[0]], ['EXP', fmtDate(p.dl_expires)],
           ['SEX', String(p.sex || '').charAt(0)], ['HGT', p.height], ['EYES', p.eye_color]].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div></div>
    ${status ? `<div class="st"><span class="tag ${/suspend|revoke|expire/i.test(status) ? 'hot' : ''}">${esc(status)}</span></div>` : ''}</div>`;
}
// After a change the profile, the record and the lists that hang off a name are fetched again.
const refreshMe = () => Promise.all(['prof', 'record', 'vehicles', 'citations'].map(k => fetchRead(k)));

function profileForm(s) {
  title('Edit profile');
  const p = (cache.get('prof') || {}).profile;
  if (!p) { nativeBack(); return; }
  const f = {}; [...PROF_TEXT, ...PROF_BOOL].forEach(k => { f[k] = p[k] == null ? '' : p[k]; });
  let problem = '', note = '', saving = false, writing = false;
  const filled = new Set();
  const draw = () => {
    show(`<div class="list"><button class="cell action" id="ai" ${writing ? 'disabled' : ''}><span class="cb"><span class="ct">${writing ? 'Writing…' : 'Fill in the blanks'}</span>
        <span class="cs">Writes only the fields you left empty. Nothing is saved until you tap Save.</span></span></button></div>
      ${note ? `<p class="foot-note">${esc(note)}</p>` : ''}
      ${PROF_GROUPS.map(([h, rows]) => `<h4>${esc(h)}</h4><div class="form">${formRows(rows, f)}</div>`).join('')}
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <button class="cta" id="save" ${saving ? 'disabled' : ''}>${saving ? 'Saving…' : 'Save'}</button>`);
    filled.forEach(k => { const el = $(`[data-f="${k}"]`); if (el) el.closest('.fr, .switch').classList.add('ai'); });
    $('#ai').onclick = async () => {
      readForm(f);
      const draft = {}, blank = [];
      PROF_TEXT.forEach(k => { const v = String(f[k] || '').trim(); if (v) draft[k] = v; else blank.push(k); });
      if (!blank.length) { note = 'Nothing is blank, so there is nothing to fill in.'; draw(); return; }
      writing = true; problem = ''; note = ''; draw();
      const r = await cad('civilian.php', 'profile_ai_fill', { draft }, true);
      if (!s.live()) return;
      writing = false; readForm(f);
      if (!r || r.success === false || !r.filled) { problem = cadErr(r, 'Could not write that. Try again in a moment.'); draw(); return; }
      let n = 0;
      for (const [k, v] of Object.entries(r.filled)) {
        if (!blank.includes(k) || String(f[k] || '').trim() !== '' || v == null || String(v) === '') continue;
        f[k] = String(v); filled.add(k); n++;
      }
      note = n ? `Filled ${n} blank field${n === 1 ? '' : 's'}. Change anything you like, then Save.` : 'Nothing came back to fill in. Try again in a moment.';
      draw();
    };
    $('#save').onclick = async () => {
      readForm(f);
      const body = {};
      PROF_TEXT.forEach(k => { body[k] = String(f[k] == null ? '' : f[k]).trim(); });
      PROF_BOOL.forEach(k => { body[k] = Number(f[k]) ? 1 : 0; });
      saving = true; problem = ''; draw();
      const r = await cad('civilian.php', 'update', body, true);
      saving = false;
      if (!r || !r.updated) { if (s.live()) { problem = cadErr(r, 'Save failed.'); draw(); } return; }
      await refreshMe();
      if (s.live()) nativeBack();
    };
  };
  draw();
}

/* Characters: the one you are playing is the profile. Switch, start a new
   one (blank or a copy), or delete one you are not playing. */
function characters(s) {
  title('Characters');
  let making = false, name = '', from = 'blank', armed = 0, working = false, problem = '';
  const act = async (action, body) => {
    working = true; problem = ''; draw();
    const r = await cad('civilian.php', action, body, true);
    working = false;
    if (!r || r.success === false) { if (s.live()) { problem = cadErr(r, 'That did not work. Try again.'); draw(); } return false; }
    const was = cache.get('prof') || {};
    cache.set('prof', { ...was, personas: r.personas || was.personas, profile: r.profile || was.profile });
    refreshMe().then(() => { if (s.live()) draw(); });
    if (s.live()) draw();
    return true;
  };
  const draw = () => {
    const list = (cache.get('prof') || {}).personas || [];
    show(`${list.length ? `<div class="list ic">${list.map(p => { const sum = p.summary || {};
        return `<div class="cell"><span class="ico" style="background:hsl(${hueOf(p.id)} 45% 48%)">${esc(initialsOf(p.label))}</span>
          <span class="cb"><span class="ct">${esc(p.label || 'Unnamed character')}</span><span class="cs">${[sum.occupation, sum.dob ? 'Born ' + fmtDate(sum.dob) : ''].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</span></span>
          ${p.active ? '<span class="tag ok">Playing</span>' : `<button class="small-btn" data-use="${esc(p.id)}" ${working ? 'disabled' : ''}>Play</button>
            <button class="small-btn warn" data-del="${esc(p.id)}" ${working ? 'disabled' : ''}>${armed === p.id ? 'Delete?' : 'Delete'}</button>`}</div>`; }).join('')}</div>
        <p class="foot-note">Deleting a character removes everything saved on them. Citations and arrests written against that name stay on the record.</p>` : ''}
      ${making ? `<h4>New character</h4><div class="form"><label class="fr"><span>Name</span><input id="nm" maxlength="80" placeholder="Their name" value="${esc(name)}"></label></div>
          <fieldset style="margin-top:.8em"><legend>Start from</legend>
            <label class="pick"><span>Blank</span><input type="radio" name="from" value="blank" ${from === 'blank' ? 'checked' : ''}></label>
            ${list.map(p => `<label class="pick"><span>Copy ${esc(p.label || 'unnamed character')}${p.active ? ' <em>(current)</em>' : ''}</span><input type="radio" name="from" value="${esc(p.id)}" ${from === String(p.id) ? 'checked' : ''}></label>`).join('')}
          </fieldset>
          <p class="foot-note">The new character goes on the air straight away.</p>
          <div class="row2"><button class="cta light" id="cancel">Cancel</button><button class="cta" id="create" ${working ? 'disabled' : ''}>${working ? 'Creating…' : 'Create'}</button></div>`
        : `<button class="cta" id="new">New character</button>`}
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}`);
    $$('[data-use]').forEach(b => { b.onclick = () => act('persona_activate', { persona_id: Number(b.dataset.use) }); });
    $$('[data-del]').forEach(b => { b.onclick = () => { const id = Number(b.dataset.del);
      if (armed !== id) { armed = id; draw(); return; }
      armed = 0; act('persona_delete', { persona_id: id }); }; });
    const n = $('#new'); if (n) n.onclick = () => { making = true; draw(); $('#nm').focus(); };
    if (making) {
      $('#nm').oninput = e => { name = e.target.value; };
      $$('[name="from"]').forEach(r => { r.onchange = () => { from = r.value; }; });
      $('#cancel').onclick = () => { making = false; draw(); };
      $('#create').onclick = async () => {
        name = $('#nm').value.trim();
        if (!name) { problem = 'Give them a name.'; draw(); return; }
        const ok = await act('persona_create', from === 'blank' ? { name, copy: false } : { name, copy: true, copy_from: Number(from) || 0 });
        if (ok && s.live()) { making = false; name = ''; from = 'blank'; draw(); }
      };
    }
  };
  draw();
  if (!cache.get('prof')) fetchRead('prof').then(() => { if (s.live()) draw(); });
}

/* ── 911 ─────────────────────────────────────────────────────────
   The same call the site places, text or voice, all on the phone. A voice
   call goes to the dispatcher on duty over the same audio line the site
   uses; with nobody on, the AI dispatcher answers, by voice if you called
   by voice. The call keeps running while you use other apps (a red bar on
   the home screen goes back to it). */
let call = null;          // {id, token, data, sending}
let callTimer = null, ticking = false;
let callMode = (() => { try { return localStorage.getItem('callMode') === 'voice' ? 'voice' : 'text'; } catch { return 'text'; } })();
const myName = () => { const p = (cache.get('record') || {}).profile || {}; return p.display_name || (me && me.user && me.user.name) || ''; };

// The voice side of a call: the dispatcher's line (Agora) or the AI's.
const vc = { client: null, track: null, channel: '', ai: null, wanted: false, tried: false, muted: false, blocked: false, note: '', aiState: '', left: 0, since: 0 };

async function call911(s) {
  title('911');
  if (call) { swapTo(callChat); return; }
  const f = { name: myName(), loc: '', msg: '', auto: false };
  let problem = '', busyCall = false, mic = true;
  const draw = () => {
    const d = cache.get('dispatch');
    const on = d && d.dispatcher_online === true;
    const voice = callMode === 'voice';
    show(`<div class="seg" role="tablist"><button data-m="text" class="${!voice ? 'on' : ''}">Text</button><button data-m="voice" class="${voice ? 'on' : ''}">Voice</button></div>
      <div class="list ic"><div class="cell"><span class="ico" style="background:${on ? '#34c759' : '#8e8e93'}">${voice ? SVG.mic : SVG.person}</span>
        <span class="cb"><span class="ct">${!d ? 'Checking dispatch…' : on ? 'Dispatch is on duty' : 'No dispatcher on duty'}</span>
        <span class="cs">${on ? (voice ? 'You talk to the dispatcher with your microphone.' : 'A dispatcher answers.') : (voice ? 'The AI dispatcher answers by voice. Roleplay only.' : 'The AI dispatcher answers. Roleplay only.')}</span></span></div></div>
      ${voice && !mic ? `<div class="banner" style="margin-top:.7em">The phone is not allowed to use your microphone. <button class="small-btn" id="micOn">Allow</button></div>` : ''}
      <h4>Where are you? ${f.auto ? '<span class="tag on" style="margin-left:.3em">In game</span>' : ''}</h4>
      <div class="form"><label class="fr tall"><textarea id="loc" rows="1" maxlength="190" placeholder="Street, intersection or landmark">${esc(f.loc)}</textarea></label></div>
      <h4>What's happening?</h4>
      <div class="form"><label class="fr tall"><textarea id="msg" rows="3" maxlength="1000" placeholder="${voice ? 'Optional. You can say it on the call.' : 'Who, what, anyone hurt?'}">${esc(f.msg)}</textarea></label></div>
      <h4>Your name</h4>
      <div class="form"><label class="fr"><input id="name" maxlength="80" placeholder="Caller name" style="text-align:left;color:var(--label)" value="${esc(f.name)}"></label></div>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <div class="foot"><button class="cta red" id="dial" ${busyCall || (voice && !mic) ? 'disabled' : ''}>${busyCall ? 'Connecting…' : voice ? 'Call 911' : 'Text 911'}</button></div>`);
    $$('[data-m]').forEach(b => { b.onclick = () => {
      if (b.dataset.m === callMode) return;
      keepForm(); callMode = b.dataset.m; problem = '';
      try { localStorage.setItem('callMode', callMode); } catch {}
      draw();
    }; });
    const allow = $('#micOn');
    if (allow) allow.onclick = async () => { const st = await window.overlay.save({ phoneMic: true }); mic = !!(st && st.settings && st.settings.phoneMic); if (s.live()) { keepForm(); draw(); } };
    $('#loc').oninput = () => { f.auto = false; };
    $('#dial').onclick = async () => {
      keepForm();
      const voice = callMode === 'voice';
      if (!voice && !f.loc.trim() && !f.msg.trim()) { problem = 'Say where you are, what is happening, or both.'; draw(); return; }
      busyCall = true; problem = ''; draw();
      const body = { call_type: 'text', caller_name: f.name.trim() || 'Unknown Caller', location_text: f.loc.trim(), message: f.msg.trim() };
      let note = '';
      if (voice) {
        const d = await fetchRead('dispatch');
        if (d && d.dispatcher_online === true) {
          const channel = await joinDispatchVoice();
          if (channel) { body.call_type = 'audio'; body.peer_id = channel; }
          else note = 'The voice line to dispatch did not connect, so this call is by text.';
        }
      }
      const r = await cad('calls911.php', 'submit', body, true);
      busyCall = false;
      if (!r || !r.id) {
        await leaveAgora();
        if (s.live()) { problem = r && r.offline ? ERRORS.network : "Couldn't reach dispatch. Try again."; draw(); }
        return;
      }
      startCall(r, { voiceWanted: voice, note });
      if (s.live()) swapTo(callChat);
    };
  };
  draw();
  window.overlay.state().then(st => { const m = !(st && st.settings && st.settings.phoneMic === false); if (s.live() && m !== mic) { mic = m; keepForm(); draw(); } });
  // Where you are in game, filled in unless you have typed your own.
  fetchRead('dispatch').then(() => { if (s.live() && !busyCall) { keepForm(); draw(); } });
  if (me && me.signedIn) {
    const r = await cad('calls911.php', 'my_location', {}, true);
    const loc = String((r && r.location) || '').trim();
    if (s.live() && loc && !f.loc.trim() && !busyCall) { keepForm(); f.loc = loc; f.auto = true; draw(); }
  }
  function keepForm() { const g = id => $('#' + id); if (g('loc')) { f.loc = g('loc').value; f.msg = g('msg').value; f.name = g('name').value; } }
}
const swapTo = draw => { stack.splice(stack.length - 1, 1, { draw, args: [] }); run(); };

/* The dispatcher's audio line, the same one the site joins (Agora). The
   SDK is bundled with the app; only the call itself goes over the network. */
let agoraLoad = null;
function loadAgora() {
  if (window.AgoraRTC) return Promise.resolve(window.AgoraRTC);
  agoraLoad = agoraLoad || new Promise((ok, no) => {
    const el = document.createElement('script');
    el.src = 'vendor/AgoraRTC_N-4.24.10.js';
    el.onload = () => { try { window.AgoraRTC.setLogLevel(3); } catch {} ok(window.AgoraRTC); };
    el.onerror = () => { agoraLoad = null; no(new Error('voice library')); };
    document.head.append(el);
  });
  return agoraLoad;
}
async function agoraToken(channel) {
  const r = await cad('agora_rtc_token.php', '', { channel });
  if (!r || !r.token) throw new Error((r && r.error) || 'token');
  return r;
}
async function joinDispatchVoice() {
  try {
    const AgoraRTC = await loadAgora();
    await leaveAgora();
    const channel = `911-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const cfg = await agoraToken(channel);
    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    vc.client = client; vc.channel = channel;
    client.on('user-published', async (user, kind) => {
      await client.subscribe(user, kind);
      if (kind !== 'audio' || !user.audioTrack) return;
      user.audioTrack.play();
      vc.remote = new MediaStream([user.audioTrack.getMediaStreamTrack()]);
      vc.since = vc.since || Date.now();
      redrawCall();
    });
    client.on('user-left', () => { vc.remote = null; vc.note = 'Dispatch left the line.'; redrawCall(); });
    // The token lasts an hour; a long call gets a fresh one rather than dropping.
    client.on('token-privilege-will-expire', async () => { try { await client.renewToken((await agoraToken(channel)).token); } catch {} });
    client.on('token-privilege-did-expire', async () => { try { const c = await agoraToken(channel); await client.join(c.app_id, channel, c.token, c.uid == null ? null : c.uid); } catch {} });
    await client.join(cfg.app_id, channel, cfg.token, cfg.uid == null ? null : cfg.uid);
    vc.track = await AgoraRTC.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
    await client.publish([vc.track]);
    vc.muted = false;
    return channel;
  } catch {
    await leaveAgora();
    return null;
  }
}
async function leaveAgora() {
  const { client, track } = vc;
  vc.client = null; vc.track = null; vc.remote = null; vc.channel = '';
  if (track) { try { track.stop(); } catch {} try { track.close(); } catch {} }
  if (client) { try { await client.leave(); } catch {} }
}

/* The AI dispatcher by voice: the site's own voice client (voice911.js). */
const VOICE_PICK = ['ash', 'marin', 'cedar', 'alloy', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'];
function aiVoiceName(v) {
  const offered = v && Array.isArray(v.voices) && v.voices.length ? v.voices : VOICE_PICK;
  let saved = ''; try { saved = localStorage.getItem('civ_911_voice') || ''; } catch {}
  return offered.includes(saved) ? saved : offered.includes('ash') ? 'ash' : offered[0];
}
function startAIVoice() {
  const c = call && call.data;
  if (!c || !c.ai_handling || (vc.ai && vc.ai.busy) || vc.tried) return;
  vc.tried = true;
  if (!c.ai_voice || !c.ai_voice.can_start) { vc.wanted = false; vc.note = 'AI voice is not available right now. Carry on by text.'; redrawCall(); return; }
  const access = callAccess(), id = call.id;
  vc.ai = make911Voice({
    voice: aiVoiceName(c.ai_voice),
    request: b => { const { action, ...rest } = b; return cad('calls911_voice.php', action, rest, true); },
    audio: document.getElementById('voiceOut'),
    onBlocked: blocked => { vc.blocked = blocked; redrawCall(); },
    onChange: st => {
      if (!call || call.id !== id) return;
      vc.left = st.remaining_seconds;
      if (st.note) vc.note = st.note;
      if (st.status !== vc.aiState) { vc.aiState = st.status; if (st.status === 'active') vc.since = Date.now(); redrawCall(); } else voiceTick();
    },
    onText: note => { if (!call || call.id !== id) return; vc.wanted = false; vc.note = note; pollCall(); },
  }, c.ai_voice.transport);
  vc.muted = false;
  void vc.ai.start(access);
}
const aiBusy = () => !!(vc.ai && vc.ai.busy);
const onVoice = () => !!vc.client || aiBusy();
function setMute(m) {
  vc.muted = m;
  if (vc.track) { try { vc.track.setMuted ? vc.track.setMuted(m) : vc.track.setEnabled(!m); } catch {} }
  if (vc.ai && vc.ai.stream) vc.ai.stream.getAudioTracks().forEach(t => { t.enabled = !m; });
}
async function stopVoice() {
  if (aiBusy()) void vc.ai.stop('Call ended.', false);
  await leaveAgora();
  stopMeter();
}

/* A level meter: the louder of you and dispatch, so you can see the line is live. */
let meter = null;
function startMeter() {
  const streams = [vc.track && new MediaStream([vc.track.getMediaStreamTrack()]), vc.remote, vc.ai && vc.ai.stream, vc.ai && vc.ai.remote].filter(Boolean);
  const key = streams.map(x => x.id).join();
  if (meter && meter.key === key) return;
  stopMeter();
  if (!streams.length) return;
  try {
    const ctx = new AudioContext();
    const nodes = streams.map(st => { const a = ctx.createAnalyser(); a.fftSize = 256; ctx.createMediaStreamSource(st).connect(a); return a; });
    const buf = new Uint8Array(128);
    const loop = () => {
      if (!meter) return;
      let peak = 0;
      nodes.forEach(a => { a.getByteTimeDomainData(buf); for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128); });
      $$('#lvl i').forEach((b, i) => { const w = 1 - Math.abs(i - 4) / 5; b.style.height = Math.round(18 + Math.min(1, peak * 2.6) * 82 * w * (.75 + Math.random() * .25)) + '%'; });
      meter.raf = requestAnimationFrame(loop);
    };
    meter = { ctx, key, raf: requestAnimationFrame(loop) };
  } catch { meter = null; }
}
function stopMeter() { if (!meter) return; cancelAnimationFrame(meter.raf); try { meter.ctx.close(); } catch {} meter = null; }
const mmss = sec => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;
function voiceText() {
  const c = (call && call.data) || {};
  if (aiBusy()) return vc.aiState === 'active' ? `${mmss(vc.left)} left on voice` : 'Connecting…';
  if (vc.client) return c.status === 'pending' || !c.status ? 'Calling…' : vc.since ? mmss(Math.round((Date.now() - vc.since) / 1000)) : 'Connected';
  return '';
}
function voiceTick() { const el = document.getElementById('vst'); if (el && call && onVoice()) el.textContent = voiceText(); }
setInterval(voiceTick, 1000);
const redrawCall = () => { homeBar(); if (call && document.body.classList.contains('native') && stack.length && stack[stack.length - 1].draw === callChat) drawChat(); };


function startCall(r, o) {
  o = o || {};
  call = { id: r.id, token: r.call_token, data: r.call || null };
  Object.assign(vc, { wanted: !!o.voiceWanted, tried: false, note: o.note || '', aiState: '', blocked: false, since: 0, ai: null });
  clearInterval(callTimer);
  callTimer = setInterval(pollCall, 3000);
  if (r.call) applyCall(r.call);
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
  // Not while it is talking by voice, or about to: two answers at once would cross.
  if (call && call.data && call.data.ai_handling && !ticking && !aiBusy() && !(vc.wanted && !vc.tried)) {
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
  // A person on the board took the call over from the AI.
  if (!c.ai_handling && c.status !== 'pending' && aiBusy()) { vc.wanted = false; void vc.ai.stop('A dispatcher has taken over. Carry on by text.', false); vc.note = 'A dispatcher has taken over. Carry on by text.'; }
  // The board turned a voice call into a text one.
  if (c.call_type === 'text' && vc.client) { leaveAgora(); vc.note = vc.note || 'Dispatch moved this call to text.'; }
  if (vc.ai) vc.ai.sync(c.ai_voice);
  if (c.ai_handling && vc.wanted && !vc.tried) startAIVoice();
  if (changed) redrawCall();
}
async function endCall(hangUp) {
  const was = call;
  await stopVoice();
  if (hangUp && was) await cad('calls911.php', 'close', callAccess(), true);
  call = null;
  clearInterval(callTimer); callTimer = null;
  homeBar();
  if (was && document.body.classList.contains('native') && stack.length && stack[stack.length - 1].draw === callChat) {
    show(`<div class="hero"><span class="big" style="background:#8e8e93">${SVG.hang}</span><b>Call ended</b><span>Call #${esc(was.id)}${hangUp ? '' : ' was closed by dispatch'}</span></div>
      <button class="cta" id="again">New call</button>`);
    $('#again').onclick = () => swapTo(call911);
  }
}

function callChat(s) {
  title('911');
  if (!call) { swapTo(call911); return; }
  drawChat();
}
callChat.plain = true;
function drawChat() {
  const c = call.data || {};
  const ai = !!c.ai_handling, pending = c.status === 'pending' || !c.status;
  const who = ai ? 'AI dispatcher' : pending ? 'Calling 911' : String(c.dispatcher_id || 'Dispatch');
  const typed = $('#reply') ? $('#reply').value : '';
  const voice = onVoice();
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
  const handling = ai ? (c.ai_status === 'unavailable' ? 'AI busy, your messages are saved' : { dispatcher_deferred: 'The dispatcher handed this to the AI', unanswered: 'No dispatcher answered' }[c.ai_reason] || 'No dispatcher on duty')
    : pending ? 'Waiting for dispatch. The AI answers after 30 seconds.' : 'Dispatcher';
  const initials = ai ? 'AI' : pending ? '911' : initialsOf(who);
  const relayed = c.ai_voice && c.ai_voice.transport === 'websocket';
  show(`<div class="incall ${ai ? 'ai' : 'live'}"><span class="who">${esc(initials)}</span><b>${esc(who)}</b>
      <span class="st" id="vst">${esc(voice ? voiceText() : `Call #${call.id} · ${handling}`)}</span>
      ${voice ? `<div class="lvl" id="lvl">${'<i></i>'.repeat(9)}</div>` : ''}
      ${vc.blocked ? '<button class="small-btn" id="unblock">Tap to hear dispatch</button>' : ''}
      <div class="btns">
        ${voice ? `<button class="cbtn ${vc.muted ? 'on' : ''}" id="mute"><i>${vc.muted ? SVG.micOff : SVG.mic}</i>${vc.muted ? 'Unmute' : 'Mute'}</button>` : ''}
        ${aiBusy() ? `<button class="cbtn" id="totext"><i>${SVG.person}</i>Text</button>` : ''}
        <button class="cbtn end" id="hang"><i>${SVG.hang}</i>End</button></div>
      ${vc.note ? `<p class="why">${esc(vc.note)}</p>` : ''}
      ${ai && voice ? `<p class="why">AI voice is generated, not a human dispatcher. Audio is processed by ${relayed ? 'xAI' : 'OpenAI'}; completed transcripts are saved in CAD.</p>` : ''}</div>
    <h4>${voice ? 'Transcript' : 'Messages'}</h4>
    <div class="chat">${msgs || `<p class="empty">${voice ? 'What is said shows up here.' : 'Connecting you to dispatch…'}</p>`}</div>
    <div class="foot"><div class="compose"><input id="reply" maxlength="500" placeholder="${voice ? 'Mic trouble? Type here' : 'Message'}" value="${esc(typed)}"><button class="small-btn" id="send" aria-label="Send">Send</button></div></div>`);
  if (voice) startMeter(); else stopMeter();
  const chat = $('.chat'); if (chat && chat.lastElementChild) chat.lastElementChild.scrollIntoView({ block: 'nearest' });
  const send = async () => {
    const box = $('#reply'), text = box.value.trim();
    if (!text || call.sending) return;
    // While the AI talks, typed words join the same conversation.
    if (aiBusy() && typeof vc.ai.sendText === 'function' && vc.ai.sendText(text)) { box.value = ''; setTimeout(pollCall, 1500); return; }
    if (aiBusy()) { vc.wanted = false; void vc.ai.stop(); }   // otherwise text ends AI voice, so two replies never cross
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
  const m = $('#mute'); if (m) m.onclick = () => { setMute(!vc.muted); drawChat(); };
  const t = $('#totext'); if (t) t.onclick = () => { vc.wanted = false; void vc.ai.stop(); };
  const u = $('#unblock'); if (u) u.onclick = async () => { if (vc.ai && await vc.ai.resume()) { vc.blocked = false; drawChat(); } };
  if (!voice) $('#reply').focus();
}

/* A call in progress shows on the home screen, a tap from going back. */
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
  bar.textContent = (onVoice() ? '911 voice call' : '911 call') + ' · tap to return';
}

/* ── Tips ────────────────────────────────────────────────────────── */
const PRIORITIES = { 3: ['Routine', 'No immediate danger'], 2: ['Soon', 'Needs attention soon'], 1: ['Urgent', 'Happening right now'] };
const TIP_MORE = ['subject', 'plate', 'location', 'when', 'caseRef'];
const TIP_DONE = ['closed', 'unfounded'];
const TIP_PHOTOS = 6;
function shrinkImage(file) {
  return new Promise(done => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); done(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); done(''); };
    img.src = url;
  });
}

async function tips(s, caseRef) {
  title('Tips');
  const signed = await signedIn(s, true);
  if (!s.live()) return;
  const f = { category: '', priority: '3', subject: '', plate: '', location: '', when: '', caseRef: caseRef || '', narrative: '', link: '', anon: !signed, more: !!caseRef };
  const shots = [];
  let problem = '';
  // Photos are shrunk here (a game screenshot is several MB) and sent with the tip.
  const addFiles = async files => {
    for (const file of files) {
      if (shots.length >= TIP_PHOTOS || !/^image\//.test(file.type)) continue;
      const data = await shrinkImage(file);
      if (data) shots.push({ file_name: (file.name || 'screenshot').replace(/\.\w+$/, '') + '.jpg', data_url: data });
    }
    if (s.live()) { keep(); draw(); }
  };
  scr.onpaste = e => { if (!s.live()) return; const files = Array.from((e.clipboardData && e.clipboardData.files) || []); if (files.length) { e.preventDefault(); addFiles(files); } };
  const draw = () => {
    const cats = (cache.get('tipCats') || {}).categories || { other: 'Other' };
    if (!f.category || !cats[f.category]) f.category = Object.keys(cats)[0];
    const mine = (cache.get('tips') || {}).tips || [];
    show(`${signed ? `<div class="list"><button class="cell" id="mine"><span class="cb"><span class="ct">My tips</span>
        <span class="cs">${mine.filter(t => !TIP_DONE.includes(t.status)).length} open · replies from investigators</span></span><span class="cv">${mine.length}</span>${chev}</button></div>` : ''}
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
        <label class="field">Case number <input id="caseRef" maxlength="40" placeholder="CIU-2026-0014" value="${esc(f.caseRef)}"></label></details>
      <h4>Photos and video</h4>
      <div class="card"><div class="shots">${shots.map((p, i) => `<span class="shot"><img src="${esc(p.data_url)}" alt=""><button data-drop="${i}" aria-label="Remove">✕</button></span>`).join('')}
          ${shots.length < TIP_PHOTOS ? '<button class="add" id="addShot">Add</button>' : ''}</div>
        <small class="hint">${shots.length ? `${shots.length} of ${TIP_PHOTOS}.` : `Up to ${TIP_PHOTOS} photos. You can paste a screenshot too.`}</small>
        <label class="field" style="margin-top:.6em">Video or link <input id="link" maxlength="500" placeholder="https://" value="${esc(f.link)}"></label></div>
      <input type="file" id="pick" accept="image/*" multiple hidden>
      <label class="switch"><span>File anonymously<small>${signed ? 'Your name is not attached to it.' : 'Sign in to follow replies here.'}</small></span>
        <input type="checkbox" id="anon" ${f.anon ? 'checked' : ''} ${signed ? '' : 'disabled'}><i></i></label>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <div class="foot"><button class="cta" id="send">Submit tip</button></div>`);
    const mineBtn = $('#mine');
    if (mineBtn) mineBtn.onclick = () => go(myTips);
    $('#addShot') && ($('#addShot').onclick = () => $('#pick').click());
    $('#pick').onchange = e => { const l = Array.from(e.target.files || []); e.target.value = ''; addFiles(l); };
    $$('[data-drop]').forEach(b => { b.onclick = () => { keep(); shots.splice(Number(b.dataset.drop), 1); draw(); }; });
    $('#more').ontoggle = () => { f.more = $('#more').open; };
    $$('[data-p]').forEach(b => { b.onclick = () => { keep(); f.priority = b.dataset.p; draw(); }; });
    $('#send').onclick = async () => {
      keep();
      f.anon = $('#anon').checked || !signed;
      if (f.narrative.trim().length < 15) { problem = 'Tell them what happened. A sentence or two at least.'; draw(); return; }
      $('#send').disabled = true;
      const r = await cad('tips.php', 'submit', { category: f.category, priority: Number(f.priority) || 3, subject_name: f.subject.trim(), subject_desc: '',
        vehicle_plate: f.plate.trim().toUpperCase(), vehicle_desc: '', location: f.location.trim(), occurred_at: f.when.trim(), evidence_url: f.link.trim(),
        case_ref: f.caseRef.trim().toUpperCase(), narrative: f.narrative.trim(), anonymous: f.anon ? 1 : 0, tipster_name: f.anon ? undefined : myName(),
        attachments: [...shots.map(p => ({ kind: 'image', ...p })), ...(f.link.trim() ? [{ kind: 'link', link_url: f.link.trim() }] : [])] }, true);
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
    for (const k of ['category', 'narrative', 'link', ...TIP_MORE]) { const el = $('#' + k); if (el) f[k] = el.value; }
    const a = $('#anon'); if (a && signed) f.anon = a.checked;
  }
}
function tipFiled(s, r) {
  show(`<div class="note"><h3>Tip ${esc(r.tip_ref)} filed</h3><p>Investigators have it. Keep this receipt code: it is the only way to check on an anonymous tip.</p></div>
    <div class="card" style="text-align:center"><b style="font-family:Consolas,monospace">${esc(r.tip_ref)} · ${esc(r.tip_token)}</b></div>
    <button class="cta" id="mine">My tips</button>`);
  $('#mine').onclick = () => { stack.splice(stack.length - 1, 1, { draw: myTips, args: [] }); run(); };
}
async function myTips(s) {
  title('My tips');
  if (!(await signedIn(s))) return;
  cached(s, 'tips', r => {
    const list = r.tips || [];
    show(list.length ? `<div class="list">${list.map((t, i) => `<button class="cell" data-i="${i}"><span class="cb"><span class="ct">${esc(t.category_label || 'Tip')}</span>
        <span class="cs">${[t.tip_ref, day(t.created_at), (t.messages || []).length ? t.messages.length + ' in thread' : ''].filter(Boolean).map(esc).join(' · ')}</span></span>
        ${t.is_bolo ? '<span class="tag hot">BOLO</span>' : ''}<span class="tag ${TIP_DONE.includes(t.status) ? '' : 'on'}">${esc(t.status_label || t.status)}</span>${chev}</button>`).join('')}</div>`
      : '<p class="empty">No tips filed from this account yet.</p>');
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
      ${e.eligible ? '<button class="cta" id="new">Request a warrant</button>' : e.reason ? `<div class="banner">${esc(e.reason)}</div>` : ''}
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
      <button class="cta" id="send">Send approval request</button>`);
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
      <button class="cta" id="look">Look up case</button>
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
    show(`${list.length ? `<div class="list ic">${list.map(g => `<button class="cell" data-g="${esc(g.id)}">
          <span class="ico" style="background:${g.gun_class === 'law_enforcement' ? '#0a60d0' : '#e8590c'}">${SVG.gun}</span>
          <span class="cb"><span class="ct">${esc(g.gun_name)}</span><span class="cs" style="font-family:'SF Mono',Consolas,monospace">${esc(g.serial)}</span></span>
          ${g.status !== 'registered' ? `<span class="tag ${g.status === 'stolen' ? 'hot' : g.status === 'recovered' ? 'ok' : ''}">${esc(g.status_label || g.status)}</span>` : ''}${chev}</button>`).join('')}</div>`
      : '<p class="empty">Nothing checked out yet.</p>'}
      <button class="cta" id="new">Check out a firearm</button>`);
    $('#new').onclick = () => go(gunForm);
    $$('[data-g]').forEach(el => { el.onclick = () => go(gunCard, el.dataset.g); });
  });
}
const findGun = id => ((cache.get('guns') || {}).firearms || []).find(x => String(x.id) === String(id));
const putGun = g => { if (!g || !g.id) return; const was = cache.get('guns') || { firearms: [] };
  cache.set('guns', { ...was, firearms: (was.firearms || []).map(x => String(x.id) === String(g.id) ? g : x) }); };
function gunCard(s, id) {
  let busyOn = '', armed = '', stealing = false;
  const act = async (action, body, done) => {
    busyOn = action; draw();
    const r = await cad('firearms.php', action, { firearm_id: Number(id), ...body }, true);
    busyOn = '';
    if (!r || r.success === false || r.error) { if (s.live()) { draw(); alertIn(cadErr(r)); } return; }
    if (r.firearm) putGun(r.firearm);
    if (r.firearms) cache.set('guns', { ...(cache.get('guns') || {}), firearms: r.firearms });
    if (!s.live()) return;
    if (done) done(); else draw();
  };
  const draw = () => {
    const g = findGun(id);
    if (!g) { nativeBack(); return; }
    title(g.gun_name || 'Firearm');
    const crimes = g.crimes || [];
    show(`<div class="hero"><span class="big" style="background:${g.gun_class === 'law_enforcement' ? '#0a60d0' : '#e8590c'}">${SVG.gun}</span><b>${esc(g.gun_name)}</b>
        <span style="font-family:'SF Mono',Consolas,monospace;letter-spacing:.06em">${esc(g.serial)}</span>
        ${g.status !== 'registered' ? `<span class="tag ${g.status === 'stolen' ? 'hot' : g.status === 'recovered' ? 'ok' : ''}">${esc(g.status_label || g.status)}</span>` : ''}</div>
      ${kvCard([['Classification', g.gun_class_label], ['Registered', g.acquired_on], ['Bought from', g.acquired_from], [g.status === 'stolen' ? 'Details' : 'How it was got', g.stolen_details]])}
      ${g.notes ? `<h4>Notes</h4><div class="card">${esc(g.notes)}</div>` : ''}
      <div class="list" style="margin-top:1.2em"><button class="cell action" id="edit"><span class="cb"><span class="ct">Edit details</span></span>${chev}</button></div>
      <h4>Standing</h4>
      ${stealing ? `<div class="form"><label class="fr"><span>Details</span><input id="where" maxlength="255" placeholder="Optional"></label></div>
          <div class="row2"><button class="cta light" id="nevermind">Cancel</button><button class="cta red" id="report" ${busyOn ? 'disabled' : ''}>${busyOn ? 'Reporting…' : 'Report stolen'}</button></div>`
        : `<div class="list">
          ${g.status === 'stolen' ? `<button class="cell action" data-st="recovered" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Mark recovered</span></span></button>`
            : `<button class="cell danger" id="steal" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Report stolen</span></span></button>`}
          ${g.status !== 'registered' ? `<button class="cell action" data-st="registered" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">Back on my record</span></span></button>` : ''}</div>`}
      <h4>Linked to</h4>
      ${crimes.length ? `<div class="list">${crimes.map(c => `<div class="cell"><span class="cb"><span class="ct">${esc(c.subject_name)}</span>
          <span class="cs">${[c.charges, arrestWhen(c.occurred_at)].filter(Boolean).map(esc).join(' · ')}</span></span>
          <button class="small-btn warn" data-un="${esc(c.id)}">${armed === 'c' + c.id ? 'Remove?' : 'Remove'}</button></div>`).join('')}</div>` : ''}
      <div class="list"><button class="cell action" id="link"><span class="cb"><span class="ct">Link an arrest</span></span>${chev}</button></div>
      <div class="list" style="margin-top:1.6em"><button class="cell danger" id="del" ${busyOn ? 'disabled' : ''}><span class="cb"><span class="ct">${armed === 'del' ? 'Tap again to drop this firearm' : 'Drop this firearm'}</span></span></button></div>
      <p class="foot-note">Dropping it takes the serial off your record, with any arrests linked to it.</p>`);
    $('#edit').onclick = () => go(gunEdit, id);
    $('#link').onclick = () => go(linkArrests, 'gun', id);
    $$('[data-st]').forEach(b => { b.onclick = () => act('update', { status: b.dataset.st }); });
    const st = $('#steal'); if (st) st.onclick = () => { stealing = true; draw(); $('#where').focus(); };
    const no = $('#nevermind'); if (no) no.onclick = () => { stealing = false; draw(); };
    const rep = $('#report'); if (rep) rep.onclick = () => { const d = $('#where').value.trim(); stealing = false; act('update', d ? { status: 'stolen', stolen_details: d } : { status: 'stolen' }); };
    $$('[data-un]').forEach(b => { b.onclick = () => { const k = 'c' + b.dataset.un;
      if (armed !== k) { armed = k; draw(); return; }
      armed = ''; act('unlink_crime', { crime_id: Number(b.dataset.un) }); }; });
    $('#del').onclick = () => {
      if (armed !== 'del') { armed = 'del'; draw(); return; }
      armed = ''; act('delete', {}, () => nativeBack());
    };
  };
  draw();
}
/* What you can change on a checkout: how and when you got it, and notes. */
function gunEdit(s, id) {
  const g = findGun(id);
  if (!g) { nativeBack(); return; }
  title('Edit details');
  const f = { acquired_on: g.acquired_on || '', acquired_from: g.acquired_from || '', stolen_details: g.stolen_details || '', notes: g.notes || '' };
  let problem = '', saving = false;
  const draw = () => {
    show(`<div class="form">${formRows([['acquired_on', 'When you got it', 'text', 'Jul 28, or last night'], ['acquired_from', 'Where from', 'text'],
        ['stolen_details', g.status === 'stolen' ? 'Details' : 'How you got it', 'text']], f)}</div>
      <h4>Notes</h4><div class="form">${formRows([['notes', 'Notes', 'area']], f)}</div>
      ${problem ? `<p class="err">${esc(problem)}</p>` : ''}
      <button class="cta" id="save" ${saving ? 'disabled' : ''}>${saving ? 'Saving…' : 'Save'}</button>`);
    $('#save').onclick = async () => {
      readForm(f);
      saving = true; problem = ''; draw();
      const r = await cad('firearms.php', 'update', { firearm_id: Number(id), acquired_on: f.acquired_on.trim(), acquired_from: f.acquired_from.trim(),
        stolen_details: f.stolen_details.trim(), notes: f.notes.trim() }, true);
      saving = false;
      if (!r || !r.updated) { if (s.live()) { problem = cadErr(r); draw(); } return; }
      putGun(r.firearm);
      if (s.live()) nativeBack();
    };
  };
  draw();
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
      <button class="cta" id="send">Check out firearm</button>`);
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
        <button class="cta" id="done">Done</button>`);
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
    <div class="foot"><button class="cta" id="go" disabled>${id ? 'Add' : 'Start chat'}</button></div>`);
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
  if (l.appearance) {
    const a=l.appearance; document.body.classList.toggle('personal-home',!!a.customized);document.body.classList.toggle('personal-lock',!!a.customized);
    for(const target of ['home','lock']) { root.setProperty('--'+target+'-color',a[target+'Color']);root.setProperty('--'+target+'-text',a[target+'Text']);root.setProperty('--'+target+'-wallpaper',a[target+'Source']?'url("'+a[target+'Source']+'")':'none'); }
    root.setProperty('--wallpaper-fit',a.fit);
  }
  apps = l.apps;
  prefetch();   // the phone is opening: lists ahead of the first tap
  setHdr(l.hdrBoost, l.captureHdr, true);
  const W = l.screenW, H = l.screenH, g = l.grid;
  root.setProperty('--w', W + 'px');
  if (l.look) root.setProperty('--screen', l.look.screen);
  root.setProperty('--top', l.top + 'px');
  root.setProperty('--bar', l.appBar + 'px');
  root.setProperty('--foot', (l.foot || 0) + 'px');
  const status = document.getElementById('status');
  status.style.display = 'none';   // Native symbols share the screen background and shade theme.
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
  if (p.dismissShade) { setLock(false); return; }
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
