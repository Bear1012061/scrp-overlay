/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The worker tablet: for the businesses you work at, the orders queue (who's
   on duty, accept, make, ready, complete), the service desk (ring up a sale)
   and the stock. All of it is CivOps's own API; the server checks your role
   at each business, and the tablet only shows what that role allows. */

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + (Number(n) || 0).toFixed(2);
const ago = t => { const s = Math.max(0, Math.round(Date.now() / 1000 - t)); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };
const good = r => !!r && r.success !== false && !r.error;
const api = (action, params) => window.overlay.civ({ kind: 'api', action, params });

const ERRORS = {
  forbidden: "Your role at this business can't do that.", bad_transition: 'Someone already moved that order on.', changed: 'Someone else just changed that order.',
  crew_full: 'That job has a full crew.', sold_out: 'Something in the sale just sold out.', bad_options: 'Check the options on an item.',
  bad_sale: "That sale didn't add up. Check the items.", bad_inventory_item: "That stock entry isn't valid.", network: "Couldn't reach SCRP. Check your connection.",
  not_signed_in: 'Sign in first.',
};
const errText = r => ERRORS[(r && r.error) || ''] || 'That did not work. Try again.';

const SECTIONS = [
  { id: 'orders', name: 'Orders', cap: 'orders', bg: '#3d63d6', d: 'M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21z M10 8h4 M10 12h4 M10 16h2', page: 'orders' },
  { id: 'desk', name: 'Service desk', cap: 'pos', bg: '#13985f', d: 'M4 7h16v12H4z M8 7V4h8v3 M8 12h2 M14 12h2 M8 15h8', page: 'pos' },
  { id: 'stock', name: 'Stock', cap: 'inventory', bg: '#cf4a12', d: 'M3 8l9-5 9 5v8l-9 5-9-5z M3 8l9 5 9-5 M12 13v8', page: 'inventory' },
];
const MODES = { pickup: 'Pickup', delivery: 'Delivery', dinein: 'Dine in', appointment: 'Appointment' };
const NEXT = {
  new: [['accepted', 'Accept', 'pri']],
  accepted: [['preparing', 'Start'], ['ready', 'Ready', 'pri']],
  preparing: [['ready', 'Ready', 'pri']],
  ready: [['completed', 'Complete', 'pri']],
};

let teams = [], biz = null, section = 'orders', me = null, timer = null, gen = 0, web = false;
let waiting = {};   // business → new orders, for the sidebar
const pane = $('#pane');

/* ── The frame: clock, sidebar, close ── */
function clock() {
  const now = new Date();
  $('#shadeTime').textContent = $('#clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('#shadeDate').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}
clock();
setInterval(clock, 15000);
$('#close').onclick = () => window.overlay.tablet('close');
document.addEventListener('keydown', e => {
  if (e.repeat) return;
  if (shadeOpen) {
    if (e.key === 'Escape') setShade(false);
    return;
  }
  if (e.key === 'Escape') { if ($('#sheet').classList.contains('on')) closeSheet(); else window.overlay.tablet('close'); return; }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '');
  // 1, 2, 3: Orders, Service desk, Stock (the ones your role has).
  if (!typing && !e.ctrlKey && !e.altKey && !e.metaKey && /^[1-3]$/.test(e.key) && !$('#sheet').classList.contains('on')) {
    const x = SECTIONS.filter(y => can(y.cap))[Number(e.key) - 1];
    if (x) { e.preventDefault(); go(x.id); }
    return;
  }
  // Enter rings up the sale on the service desk.
  if (e.key === 'Enter' && section === 'desk' && !web && !$('#sheet').classList.contains('on')) {
    const b = $('#charge');
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
  }
});

const can = cap => !!biz && biz.caps.includes(cap);
function drawSide() {
  const team = t => `<button class="row ${biz && t.id === biz.id ? 'sel' : ''}" data-biz="${esc(t.id)}">
      <span class="ic" style="background:${esc(t.accent || '#0b2343')}">${esc((t.mark || t.name || '?').slice(0, 2).toUpperCase())}</span>
      <span class="nm">${esc(t.name)}</span>${waiting[t.id] ? `<span class="ct">${waiting[t.id]}</span>` : ''}</button>`;
  const sec = x => `<button class="row ${x.id === section && !web ? 'sel' : ''}" data-sec="${x.id}">
      <span class="ic" style="background:${x.bg}"><svg viewBox="0 0 24 24"><path d="${x.d}"/></svg></span>
      <span class="nm">${x.name}</span>${x.id === 'orders' && biz && waiting[biz.id] ? `<span class="ct">${waiting[biz.id]}</span>` : ''}</button>`;
  $('#side').innerHTML = `<h1>Work</h1>
    ${teams.length > 1 ? `<h2>Business</h2>${teams.map(team).join('')}` : ''}
    ${biz ? `<h2>${esc(biz.name)}</h2>${SECTIONS.filter(x => can(x.cap)).map(sec).join('')}
      <button class="row ${web ? 'sel' : ''}" id="full"><span class="ic" style="background:#5d6672"><svg viewBox="0 0 24 24"><path d="M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6"/></svg></span><span class="nm">Open in CivOps</span></button>` : ''}`;
  $$('[data-biz]').forEach(b => { b.onclick = () => pick(teams.find(t => t.id === b.dataset.biz), null); });
  $$('[data-sec]').forEach(b => { b.onclick = () => go(b.dataset.sec); });
  const full = $('#full');
  if (full) full.onclick = openWeb;
}

function pick(t, want) {
  biz = t || null;
  if (biz) { try { localStorage.setItem('tablet.biz', biz.id); } catch (e) { /* private */ } }
  document.documentElement.style.setProperty('--accent', (biz && /^#[0-9a-f]{3,8}$/i.test(biz.accent) ? biz.accent : '#0b2343'));
  $('#where').textContent = biz ? biz.name : 'SCRP';
  const first = SECTIONS.find(x => can(x.cap));
  go(want && can((SECTIONS.find(x => x.id === want) || {}).cap) ? want : (SECTIONS.find(x => x.id === section && can(x.cap)) || first || {}).id || 'orders');
}

function go(id) {
  if (web) { web = false; window.overlay.tablet('native'); }
  section = id;
  clearInterval(timer); timer = null;
  const mine = ++gen;
  const live = () => mine === gen && !web;
  drawSide();
  $('#tools').innerHTML = '';
  if (!biz) return;
  if (id === 'orders') orders(live);
  else if (id === 'desk') desk(live);
  else if (id === 'stock') stock(live);
}

function openWeb() {
  const r = $('#main').getBoundingClientRect(), page = (SECTIONS.find(x => x.id === section) || SECTIONS[0]).page;
  web = true; gen++;
  clearInterval(timer); timer = null;
  drawSide();
  window.overlay.tablet('web', { page, rect: { x: r.left, y: r.top, width: r.width, height: r.height } });
}

/* ── Opening: who you work for ── */
window.overlay.onTabletOpen(async ({ biz: want, section: wantSection }) => {
  if (shadeOpen) setShade(false);
  if (!me) me = await window.overlay.civ({ kind: 'session' });
  if (!me || !me.signedIn) return signedOut();
  teams = await window.overlay.teams();
  if (!teams.length) {
    biz = null; drawSide();
    $('#title').textContent = 'Work';
    pane.innerHTML = `<p class="note">You're not on the team at a business yet, or your role there doesn't cover orders, the service desk or stock. An owner or manager can change that on CivOps.</p>`;
    return;
  }
  let saved = '';
  try { saved = localStorage.getItem('tablet.biz') || ''; } catch (e) { /* private */ }
  const t = teams.find(x => x.id === want) || teams.find(x => x.id === (biz && biz.id)) || teams.find(x => x.id === saved) || teams[0];
  if (want || !biz || biz.id !== t.id || !web) pick(t, want ? (wantSection === 'stock' ? 'stock' : 'orders') : null);
});

function signedOut() {
  biz = null; drawSide();
  $('#title').textContent = 'Work';
  pane.innerHTML = `<p class="note">Sign in with Discord to see the businesses you work at.</p><button class="btn pri" id="signIn">Sign in</button>`;
  $('#signIn').onclick = async () => { me = await window.overlay.signIn(); if (me && me.signedIn) { teams = await window.overlay.teams(); if (teams.length) pick(teams[0], null); } };
}

/* ── Orders ── */
async function orders(live) {
  $('#title').textContent = 'Orders';
  let cancelling = '', refreshing = false;
  const load = async () => {
    if (refreshing) return;
    refreshing = true;
    const r = await api('orders_queue', { business_id: biz.id });
    refreshing = false;
    if (!live()) return;
    if (!good(r)) { pane.innerHTML = `<div class="err">${esc(errText(r))}</div>`; return; }
    draw(r);
  };
  const act = async (action, params) => {
    const r = await api(action, { businessId: biz.id, ...params });
    if (!live()) return;
    if (!good(r)) pane.insertAdjacentHTML('afterbegin', `<div class="err">${esc(errText(r))}</div>`);
    load();
  };
  const card = o => {
    const crew = o.crew || [], mine = me && me.user && crew.some(c => String(c.id) === String(me.user.id));
    const steps = (NEXT[o.status] || []).map(([to, label, cls]) => `<button class="btn sm ${cls || ''}" data-to="${esc(to)}" data-id="${esc(o.id)}">${label}</button>`).join('');
    const crewBtn = o.fulfilment === 'delivery' ? (mine ? `<button class="btn sm" data-leave="${esc(o.id)}">Leave job</button>`
      : `<button class="btn sm" data-claim="${esc(o.id)}">${crew.length ? 'Join crew' : 'Take it'}</button>`) : '';
    // A new order goes amber after 5 minutes waiting, red after 10.
    const wait = o.status === 'new' ? Date.now() / 1000 - o.createdAt : 0;
    const late = wait >= 600 ? 'late2' : wait >= 300 ? 'late1' : '';
    return `<div class="card ${late}">
      <div class="t"><span>#${esc(o.number)} · ${esc(o.customerName)}</span><small class="age">${esc(ago(o.createdAt))}</small></div>
      <div class="s">${esc(MODES[o.fulfilment] || o.fulfilment)}${o.location ? ' · ' + esc(o.location) : ''}${o.scheduledFor ? ' · ' + esc(o.scheduledFor.replace('T', ' ')) : ''} · ${money(o.total)}</div>
      <ul>${(o.items || []).map(l => `<li>${esc(l.qty)}× ${esc(l.name)}${l.options && l.options.length ? ` <span class="note">(${l.options.map(esc).join(', ')})</span>` : ''}</li>`).join('')}</ul>
      ${o.notes ? `<div class="s">“${esc(o.notes)}”</div>` : ''}
      ${crew.length ? `<div class="s">Crew: ${crew.map(c => esc(c.name)).join(', ')}</div>` : ''}
      ${cancelling === String(o.id)
        ? `<div class="why"><div class="chips">${['Sold out', 'Closing up', ...(o.fulfilment === 'delivery' ? ["Can't deliver there"] : [])].map(w => `<button class="chip" data-why="${esc(w)}">${esc(w)}</button>`).join('')}</div>
            <input id="why" maxlength="300" placeholder="Why? The customer sees this"><button class="btn sm warn" data-cancel="${esc(o.id)}">Cancel order</button><button class="btn sm" data-keep>Keep</button></div>`
        : `<div class="acts">${steps}${crewBtn}<button class="btn sm warn" data-ask="${esc(o.id)}">Cancel</button></div>`}
    </div>`;
  };
  const today = done => {
    const ok = done.filter(o => o.status === 'completed');
    return `${ok.length} completed · ${money(ok.reduce((a, o) => a + (Number(o.total) || 0), 0))}`;
  };
  const draw = r => {
    const list = r.orders || [];
    const lane = (title, sts) => { const l = list.filter(o => sts.includes(o.status)); return `<div class="lane"><h3>${title} <span class="tag">${l.length}</span></h3>${l.length ? l.map(card).join('') : '<div class="empty">Nothing here.</div>'}</div>`; };
    const done = list.filter(o => o.status === 'completed' || o.status === 'cancelled').reverse();
    const duty = r.onDuty || [];
    pane.innerHTML = `${can('orders') ? `<div class="duty"><button class="switch ${r.meOnDuty ? 'on' : ''}" id="duty" title="On duty for two hours"></button>
        <b>On duty</b><span class="who">${duty.length ? 'Now: ' + duty.map(d => esc(d.name)).join(', ') : 'Nobody is on duty. Customers can still order unless the business takes orders only while someone is.'}</span></div>` : ''}
      <div class="lanes">${lane('New', ['new'])}${lane('In progress', ['accepted', 'preparing'])}${lane('Ready', ['ready'])}</div>
      ${done.length ? `<div class="done"><h3>Done today <span class="today">${today(done)}</span></h3>${done.map(o => `<div class="line"><span>#${esc(o.number)} · ${esc(o.customerName)}</span><span class="tag ${o.status === 'completed' ? 'ok' : 'hot'}">${o.status === 'completed' ? 'Completed' : 'Cancelled'}</span><span>${money(o.total)}</span></div>`).join('')}</div>` : ''}`;
    const d = $('#duty');
    if (d) d.onclick = () => act('duty_set', { on: !r.meOnDuty });
    $$('[data-to]').forEach(b => { b.onclick = () => { b.disabled = true; act('order_update', { id: b.dataset.id, status: b.dataset.to }); }; });
    $$('[data-claim]').forEach(b => { b.onclick = () => act('order_claim', { id: b.dataset.claim }); });
    $$('[data-leave]').forEach(b => { b.onclick = () => act('order_leave', { id: b.dataset.leave }); });
    $$('[data-ask]').forEach(b => { b.onclick = () => { cancelling = b.dataset.ask; draw(r); const w = $('#why'); if (w) w.focus(); }; });
    $$('[data-why]').forEach(b => { b.onclick = () => { const w = $('#why'); if (w) { w.value = b.dataset.why; w.focus(); } }; });
    $$('[data-keep]').forEach(b => { b.onclick = () => { cancelling = ''; draw(r); }; });
    $$('[data-cancel]').forEach(b => { b.onclick = () => { const why = ($('#why') || {}).value || ''; cancelling = ''; act('order_update', { id: b.dataset.cancel, status: 'cancelled', reason: why.trim() }); }; });
    waiting[biz.id] = list.filter(o => o.status === 'new').length;
    drawSide();
  };
  pane.innerHTML = '<p class="note">Loading…</p>';
  await load();
  // Kept current while it's open; not while a reason is being typed.
  if (live()) timer = setInterval(() => { if (live() && !cancelling) load(); }, 8000);
}

/* ── Service desk: ring up a sale ── */
let cart = [], customer = '';
async function desk(live) {
  $('#title').textContent = 'Service desk';
  pane.innerHTML = '<p class="note">Loading…</p>';
  const r = await api('service_state', { business_id: biz.id });
  if (!live()) return;
  if (!good(r)) { pane.innerHTML = `<div class="err">${esc(errText(r))}</div>`; return; }
  const menu = r.menu || [], tax = Number(r.taxPercent) || 0;
  let sales = r.sales || [], problem = '';
  if (cart.biz !== biz.id) { cart = []; cart.biz = biz.id; customer = ''; }
  const byId = id => menu.find(i => i.id === id);
  const optText = (it, picks) => (it.options || []).flatMap((g, gi) => (picks[gi] || []).map(ci => (g.choices[ci] || {}).label)).filter(Boolean).join(', ');
  const draw = () => {
    const cats = [...new Set(menu.map(i => i.category || 'Menu'))];
    const t = totals(menu, cart, tax);
    pane.innerHTML = `<div class="desk"><div>${menu.length ? cats.map(c => `<div class="cat">${esc(c)}</div><div class="tiles">${menu.filter(i => (i.category || 'Menu') === c).map(i =>
        `<button class="tile" data-item="${esc(i.id)}"><b>${esc(i.name)}</b><span>${money(i.price)}${i.options && i.options.length ? ' · options' : ''}</span></button>`).join('')}</div>`).join('')
        : '<p class="note">Nothing on the menu yet. Add items on CivOps (Menu).</p>'}</div>
      <div class="cart"><h3>Sale</h3>
        ${problem ? `<div class="err">${esc(problem)}</div>` : ''}
        ${cart.length ? cart.map((l, k) => { const it = byId(l.id); return it ? `<div class="cl"><div class="nm">${esc(it.name)}${optText(it, l.options) ? `<small>${esc(optText(it, l.options))}</small>` : ''}</div>
            <div class="qty"><button data-dec="${k}">−</button><b>${l.qty}</b><button data-inc="${k}">+</button></div><b>${money(unitPrice(it, l.options) * l.qty)}</b></div>` : ''; }).join('')
          : '<p class="note">Tap items to add them.</p>'}
        <label class="field">Customer<input id="cust" maxlength="120" placeholder="Walk-in" value="${esc(customer)}"></label>
        <div class="sum"><span>Subtotal</span><span>${money(t.sub)}</span></div>
        <div class="sum"><span>Tax (${tax}%)</span><span>${money(t.tax)}</span></div>
        <div class="sum total"><span>Total</span><span>${money(t.total)}</span></div>
        <button class="btn pri charge" id="charge" ${cart.length ? '' : 'disabled'}>Charge ${money(t.total)}</button>
        ${sales.length ? `<div class="recent"><div class="cat">Recent sales</div>${sales.slice(0, 6).map(x => `<div class="line"><span>${esc(x.customer)}</span><span>${money(x.total)}</span></div>`).join('')}</div>` : ''}
      </div></div>`;
    $$('[data-item]').forEach(b => { b.onclick = () => { const it = byId(b.dataset.item); if (it.options && it.options.length) options(it); else add(it.id, []); }; });
    $$('[data-inc]').forEach(b => { b.onclick = () => { cart[b.dataset.inc].qty++; draw(); }; });
    $$('[data-dec]').forEach(b => { b.onclick = () => { const l = cart[b.dataset.dec]; if (--l.qty < 1) cart.splice(b.dataset.dec, 1); draw(); }; });
    $('#cust').oninput = e => { customer = e.target.value; };
    $('#charge').onclick = charge;
  };
  const add = (id, picks) => {
    const same = cart.find(l => l.id === id && JSON.stringify(l.options) === JSON.stringify(picks));
    if (same) same.qty++; else cart.push({ id, qty: 1, options: picks });
    problem = ''; draw();
  };
  const options = it => {
    const picks = it.options.map(g => (g.required && g.max === 1 ? [0] : []));
    const box = $('#sheetBox');
    const paint = (msg) => {
      box.innerHTML = `<h3>${esc(it.name)}</h3><div class="note">${money(unitPrice(it, picks))}</div>
        ${it.options.map((g, gi) => `<fieldset><legend>${esc(g.name)} <small>${g.required ? 'Required' : 'Optional'}${g.max > 1 ? ' · up to ' + g.max : ''}</small></legend>
          ${g.choices.map((c, ci) => `<label class="pick"><input type="${g.max === 1 ? 'radio' : 'checkbox'}" name="g${gi}" data-g="${gi}" value="${ci}" ${picks[gi].includes(ci) ? 'checked' : ''}>
            <span>${esc(c.label)}</span>${c.price ? `<em>+${money(c.price)}</em>` : ''}</label>`).join('')}</fieldset>`).join('')}
        ${msg ? `<div class="err" style="margin-top:.8rem">${esc(msg)}</div>` : ''}
        <div class="sheetActs"><button class="btn" id="sx">Cancel</button><button class="btn pri" id="sa">Add · ${money(unitPrice(it, picks))}</button></div>`;
      box.querySelectorAll('[data-g]').forEach(inp => { inp.onchange = () => {
        const gi = Number(inp.dataset.g), g = it.options[gi], ci = Number(inp.value);
        if (g.max === 1) picks[gi] = [ci];
        else if (inp.checked) { if (picks[gi].length >= g.max) { inp.checked = false; return; } picks[gi].push(ci); }
        else picks[gi] = picks[gi].filter(x => x !== ci);
        paint();
      }; });
      $('#sx').onclick = closeSheet;
      $('#sa').onclick = () => {
        const missing = it.options.findIndex((g, gi) => picks[gi].length < (g.min || (g.required ? 1 : 0)));
        if (missing >= 0) { paint('Choose ' + it.options[missing].name); return; }
        closeSheet(); add(it.id, picks.map(p => p.slice()));
      };
    };
    paint();
    $('#sheet').classList.add('on');
  };
  const charge = async () => {
    $('#charge').disabled = true;
    const x = await api('sale_create', { businessId: biz.id, customer: customer.trim() || 'Walk-in', items: cart.map(l => ({ id: l.id, qty: l.qty, options: l.options })) });
    if (!live()) return;
    if (!good(x)) { problem = errText(x); draw(); return; }
    cart.length = 0; customer = ''; problem = '';
    sales = [{ customer: 'Just now · ' + (x.items || []).map(l => l.qty + '× ' + l.name).join(', '), total: x.total }, ...sales];
    draw();
    $('#sheetBox').innerHTML = `<h3>Sale complete</h3><div class="big">${money(x.total)}</div>
      <div class="note">${(x.items || []).map(l => esc(l.qty + '× ' + l.name)).join('<br>')}</div>
      <div class="sum"><span>Subtotal</span><span>${money(x.subtotal)}</span></div><div class="sum"><span>Tax (${esc(x.taxPercent)}%)</span><span>${money(x.tax)}</span></div>
      <div class="sheetActs"><button class="btn pri" id="sx">Next sale</button></div>`;
    $('#sx').onclick = closeSheet;
    $('#sheet').classList.add('on');
  };
  draw();
}
function closeSheet() { $('#sheet').classList.remove('on'); $('#sheetBox').innerHTML = ''; }

/* ── Stock ── */
async function stock(live) {
  $('#title').textContent = 'Stock';
  pane.innerHTML = '<p class="note">Loading…</p>';
  const r = await api('service_state', { business_id: biz.id });
  if (!live()) return;
  if (!good(r)) { pane.innerHTML = `<div class="err">${esc(errText(r))}</div>`; return; }
  const items = r.inventory || [];
  // Ingredients and supplies usually aren't sold on their own: no price column then.
  const priced = items.some(i => Number(i.price) > 0);
  const draw = msg => {
    pane.innerHTML = `${msg ? `<div class="err">${esc(msg)}</div>` : ''}${items.length ? `<table><thead><tr><th>Item</th><th>Category</th><th>In stock</th><th>Restock at</th>${priced ? '<th>Price</th>' : ''}</tr></thead><tbody>
      ${items.map((i, k) => { const low = Number(i.stock) <= Number(i.min_stock); return `<tr class="${low ? 'low' : ''}"><td><b>${esc(i.name)}</b>${low ? ' <span class="tag hot">Low</span>' : ''}</td><td>${esc(i.category)}</td>
        <td class="num"><span class="qty"><button data-dec="${k}">−</button><b>${esc(i.stock)}</b><button data-inc="${k}">+</button></span></td><td class="num">${esc(i.min_stock)}</td>${priced ? `<td class="num">${Number(i.price) > 0 ? money(i.price) : '—'}</td>` : ''}</tr>`; }).join('')}
      </tbody></table>` : '<p class="note">No stock items yet. Add them on CivOps (Inventory).</p>'}`;
    const change = async (k, by) => {
      const i = items[k], next = Math.max(0, Number(i.stock) + by);
      const x = await api('inventory_save', { businessId: biz.id, id: i.id, name: i.name, category: i.category, stock: next, minStock: Number(i.min_stock), cost: Number(i.cost), price: Number(i.price) });
      if (!live()) return;
      if (!good(x)) { draw(errText(x)); return; }
      i.stock = next; draw();
    };
    $$('[data-inc]').forEach(b => { b.onclick = () => change(Number(b.dataset.inc), 1); });
    $$('[data-dec]').forEach(b => { b.onclick = () => change(Number(b.dataset.dec), -1); });
  };
  draw();
}

// The shade shares the phone's history. Only work alerts navigate here.
let shadeOpen = false, historyItems = [];
function drawAlerts(items) {
  historyItems = Array.isArray(items) ? items : [];
  $('#count').textContent = historyItems.length || '';
  if (!shadeOpen) return;
  $('#alerts').innerHTML = historyItems.map((n, i) => {
    const work = n.app === 'work' && teams.some(t => t.id === n.biz);
    const message = '<b>' + esc(n.title) + '</b>' + esc(n.body);
    return '<article class="alert"><header><strong>' + esc(n.appName || 'SCRP') + '</strong>' +
      esc(ago(n.at / 1000)) + '<button data-dismiss="' + i + '" aria-label="Dismiss notification">×</button></header>' +
      (work ? '<button class="message" data-work="' + i + '">' + message + '</button>'
        : '<div class="message">' + message + '</div>') + '</article>';
  }).join('') || '<p>No notifications</p>';
}
window.overlay.onHistory(drawAlerts);
window.overlay.noticeHistory().then(drawAlerts);
$('#alerts').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.dismiss != null) {
    const n = historyItems[b.dataset.dismiss];
    if (n) window.overlay.noticeDismiss(n.key);
  } else {
    const n = historyItems[b.dataset.work];
    const t = n && teams.find(item => item.id === n.biz);
    if (t) { setShade(false); pick(t, n.section === 'stock' ? 'stock' : 'orders'); }
  }
};
function setShade(open) {
  if (open === shadeOpen || (open && $('#sheet').classList.contains('on'))) return;
  shadeOpen = open;
  if (web) window.overlay.tablet(open ? 'shade' : 'resume');
  $('#shade').inert = !open;
  $('#body').inert = $('#status').inert = open;
  $('#shade').classList.toggle('open', open);
  $('#bell').setAttribute('aria-expanded', String(open));
  if (open) {
    clock();
    drawAlerts(historyItems);
    $('#alerts').scrollTop = 0;
    $('#shadeDone').focus();
  } else $('#bell').focus();
}
$('#bell').onclick = () => setShade(true);
$('#shadeDone').onclick = $('#shadeClose').onclick = () => setShade(false);
function swipe(el, direction) {
  let start;
  el.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary || e.target.closest('#close')) return;
    start = e.clientY;
    e.target.setPointerCapture(e.pointerId);
  };
  el.onpointercancel = () => { start = undefined; };
  el.onpointerup = e => {
    if ((e.clientY - start) * direction > 22) setShade(direction > 0);
    start = undefined;
  };
}
swipe($('#status'), 1);
swipe($('#shadeTop'), -1);
swipe($('#shadeClose'), -1);
