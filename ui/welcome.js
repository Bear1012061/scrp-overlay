/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
/* The welcome window. The first time (and from the tray's "Setup guide") it
   walks through all of the setup, one thing per screen. After an update it
   says what's new. */
(() => {
  const q = new URLSearchParams(location.search);
  const mode = q.get('mode') === 'updated' ? 'updated' : 'first';
  const version = /^\d+\.\d+\.\d+$/.test(q.get('version') || '') ? q.get('version') : '';
  const $ = id => document.getElementById(id);
  const isMac = /Mac/.test(navigator.platform);
  const trayWhere = isMac ? 'the SCRP icon in the menu bar at the top of the screen' : 'the SCRP icon by the clock (it may be under the ^ arrow)';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function numbered(items) {
    const ul = $('steps');
    ul.replaceChildren();
    items.forEach(([b, s], i) => {
      const li = el('li');
      const t = el('div');
      t.append(el('b', null, b));
      if (s) t.append(el('span', null, s));
      li.append(el('div', 'num', i + 1), t);
      ul.append(li);
    });
  }
  const act = a => window.overlay && window.overlay.welcome(a);
  $('x').onclick = () => act('close');
  addEventListener('keydown', e => { if (e.key === 'Escape' && !document.body.classList.contains('mini')) act('close'); });

  // Photos: one at a time, fading into the next.
  const slides = [...document.querySelectorAll('.slide')];
  const dots = slides.map(() => $('dots').appendChild(document.createElement('i')));
  let at = -1;
  function nextSlide() {
    const was = slides[at];
    at = (at + 1) % slides.length;
    slides.forEach((s, i) => { s.classList.toggle('on', i === at); s.classList.toggle('was', s === was); });
    dots.forEach((d, i) => d.classList.toggle('on', i === at));
  }
  nextSlide();
  setInterval(nextSlide, matchMedia('(prefers-reduced-motion: reduce)').matches ? 9000 : 6000);

  /* ── After an update: what's new ── */
  if (mode === 'updated') {
    const title = version ? `Updated to ${version}` : 'Updated';
    document.title = title;
    $('title').textContent = title;
    $('lead').textContent = "Here's what's new.";
    // This version's changelog notes, passed in by the app.
    let notes = [];
    try { notes = JSON.parse(q.get('notes') || '[]').filter(n => typeof n === 'string').slice(0, 8); } catch {}
    numbered(notes.length ? notes.map(n => [n, '']) : [['A setup guide', 'Run through setup again any time: right-click the tray icon, then Setup guide.']]);
    $('go').textContent = 'Done';
    $('later').textContent = 'Open Settings';
    $('go').onclick = () => act('close');
    $('later').onclick = () => act('settings');
    return;
  }

  /* ── The setup guide ── */
  document.getElementById('main').classList.add('guide');
  document.title = 'Set up SCRP Overlay';
  let state = null, status = { mdt: false, phone: false }, at2 = 0, pages = [];
  const hk = name => (state && ((state.hotkeyLabels || {})[name] || state.settings.hotkeys[name])) || '';

  function build() {
    pages = [
      { id: 'hi', title: "Let's get you set up", lead: 'It takes about two minutes. One thing per screen, and you can skip anything.',
        list: [['Pick your department'], ['Sign in to your MDT and the SCRP phone'], ...(state.canFollow ? [['Put SCRP inside the game\'s MDT and phone']] : []), ['Set up the radio']],
        go: "Let's go", later: 'Not now', laterDoes: () => act('close') },
      { id: 'dept', title: 'Which department are you in?', lead: 'Click yours. This is the MDT the app opens. You can change it later.', body: deptBody },
      { id: 'mdt', title: 'Sign in to your MDT', lead: 'Click the button. Your MDT opens in a window. Sign in with Discord like you always do, then click Next here.',
        body: () => action('Open my MDT', () => window.overlay.openPanel('mdt'), status.mdt ? "You're signed in" : 'Not signed in yet', status.mdt), done: () => status.mdt },
      { id: 'phone', title: 'Sign in to the SCRP phone', lead: 'The phone is where your notifications, 911, orders and the rest live. Click the button and sign in with Discord.',
        body: () => action('Sign in with Discord', signInPhone, status.phone ? "You're signed in" : 'Not signed in yet', status.phone), done: () => status.phone },
      ...(state.canFollow ? [
        { id: 'lineMdt', title: "Put SCRP in the game's MDT", lead: '', list: [
          ['Go into ER:LC and open the MDT', 'In game, like you normally would.'],
          ['Click Line up below', 'This window gets small for 5 seconds so you can click back into the game.'],
          ['Check the gold frame, then click Save', 'It sits on the game\'s MDT. If it\'s off, drag it until the dashed boxes are on the game\'s buttons.'],
        ], body: () => action('Line up the MDT', () => lineUp('mdt'), lined('mdt') ? 'Lined up' : 'Not lined up yet', lined('mdt')), done: () => lined('mdt') },
        { id: 'linePhone', title: "Put SCRP in the game's phone", lead: '', list: [
          ['Go into ER:LC and open the phone', 'Stay on its home screen, the one with the apps. Keep the tool bar showing at the bottom.'],
          ['Click Line up below', 'This window gets small for 5 seconds again.'],
          ['Check the gold frame, then click Save', 'Same as the MDT: drag it until the dashed boxes are on the game\'s apps.'],
        ], body: () => action('Line up the phone', () => lineUp('phone'), lined('phone') ? 'Lined up' : 'Not lined up yet', lined('phone')), done: () => lined('phone') },
      ] : []),
      { id: 'radio', title: 'The radio', lead: '', list: [
        ['Open it', hk('radio') ? `Click the button below, or press ${hk('radio')} any time.` : 'Click the button below.'],
        ['Pick your channel', 'The one your department is on.'],
        ['Set your talk key', 'Click KEYS on the radio and press the key you want to hold to talk. It works while you\'re in the game.'],
      ], body: () => action('Open the radio', () => window.overlay.openPanel('radio'), '', false) },
      { id: 'done', title: "You're all set", lead: 'These keys work any time, even in the game:', body: doneBody, go: 'Finish', goDoes: () => act('close'), later: 'Open Settings', laterDoes: () => act('settings') },
    ];
  }
  const lined = name => !!(state && state.settings.screens[name]);

  function action(label, onClick, text, ok) {
    const row = el('div', 'act');
    const b = el('button', 'pri big', label);
    b.onclick = onClick;
    row.append(b);
    if (text) row.append(el('span', 'status' + (ok ? ' ok' : ''), text));
    return row;
  }
  function deptBody() {
    const grid = el('div', 'depts');
    const list = [...state.departments].sort((a, b) => (a.key === 'test') - (b.key === 'test'));
    for (const d of list) {
      const b = el('button', d.key === state.settings.department ? 'on' : '', d.name);
      b.onclick = () => window.overlay.save({ department: d.key }).then(s => { state = s; refreshStatus(); show(); });
      grid.append(b);
    }
    return grid;
  }
  function doneBody() {
    const wrap = el('div');
    const keys = el('div', 'keys');
    for (const [name, what] of [['mdt', 'Your MDT'], ['phone', 'The SCRP phone'], ['radio', 'The radio'], ['tablet', 'Work tablet (for business staff)']]) {
      if (!hk(name)) continue;
      keys.append(el('kbd', null, hk(name)), el('span', null, what));
    }
    wrap.append(keys, el('p', 'tip', `Settings and everything else: right-click ${trayWhere}. Setup guide is in there too if you want to do this again.`));
    return wrap;
  }

  async function signInPhone() {
    await window.overlay.signIn();
    await refreshStatus();
    show();
  }
  let mini = null;   // while small: {sawLining}
  function lineUp(name) {
    mini = { sawLining: false };
    document.body.classList.add('mini');
    $('miniText').textContent = name === 'mdt' ? 'Click into the game and open the MDT.' : 'Click into the game and open the phone (home screen).';
    let n = 5;
    $('count').textContent = n;
    const t = setInterval(() => { n -= 1; if (n > 0) $('count').textContent = n; else clearInterval(t); }, 1000);
    window.overlay.setupLineUp(name);
    // If the app couldn't start lining up, come back rather than stay small.
    setTimeout(async () => { const s = await window.overlay.state(); if (mini && !mini.sawLining && s && !s.lining) { mini = null; document.body.classList.remove('mini'); } }, 7000);
  }

  function show() {
    const p = pages[at2];
    $('progress').hidden = at2 === 0;
    $('stepNo').textContent = `Step ${at2} of ${pages.length - 1}`;
    $('stepBar').style.width = Math.round(at2 / (pages.length - 1) * 100) + '%';
    $('title').textContent = p.title;
    $('lead').textContent = p.lead;
    $('lead').hidden = !p.lead;
    numbered(p.list ? p.list.map(x => [x[0], x[1] || '']) : []);
    $('steps').hidden = !p.list;
    const body = $('body');
    body.replaceChildren(...(p.body ? [p.body()] : []));
    body.style.animation = 'none'; void body.offsetWidth; body.style.animation = '';
    const go = $('go'), later = $('later');
    go.textContent = p.go || (p.done && !p.done() ? 'Skip for now' : 'Next');
    go.className = p.done && !p.done() ? 'ghost' : 'pri';
    go.onclick = p.goDoes || (() => { at2 = Math.min(at2 + 1, pages.length - 1); show(); });
    later.textContent = p.later || 'Back';
    later.onclick = p.laterDoes || (() => { at2 = Math.max(at2 - 1, 0); show(); });
    $('hint').textContent = '';
  }

  async function refreshStatus() {
    try { status = (await window.overlay.setupStatus()) || status; } catch (e) { /* keep the last one */ }
  }
  window.overlay.onState(s => {
    if (!s) return;
    const before = JSON.stringify([state && state.settings.screens, state && state.lining]);
    state = s;
    if (mini && s.lining) mini.sawLining = true;
    if (mini && mini.sawLining && !s.lining) { mini = null; document.body.classList.remove('mini'); }
    if (JSON.stringify([s.settings.screens, s.lining]) !== before) { const id = pages[at2] && pages[at2].id; build(); at2 = Math.max(0, pages.findIndex(p => p.id === id)); show(); }
  });
  // Sign-ins happen in other windows; check on them while their screen is up.
  setInterval(async () => {
    const id = pages[at2] && pages[at2].id;
    if (id !== 'mdt' && id !== 'phone') return;
    const was = JSON.stringify(status);
    await refreshStatus();
    if (JSON.stringify(status) !== was) show();
  }, 2000);
  window.overlay.state().then(async s => {
    state = s;
    await refreshStatus();
    build();
    show();
  });
})();
