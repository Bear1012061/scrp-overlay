/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const $ = id => document.getElementById(id);
const NAMES = { mdt: 'MDT', phone: 'Phone', radio: 'Radio', tablet: 'Tablet' };
const LOWER = { mdt: 'MDT', phone: 'phone' };
const ALPR_STATE = {
  off: 'Off.',
  mdt: 'The MDT is open, so it shows hits itself.',
  signin: 'Sign in to the MDT once (open it with its hotkey) and hits will show here.',
  idle: "You're not in game, so nothing is scanned.",
  scan: 'Scanning. Hits pop up at the top of the screen.',
  disabled: 'ALPR is turned off for your department.',
  error: "Couldn't reach the MDT. Trying again.",
};
let current = null;
const pages = {
  appearance: ['Appearance', 'Make the phone your own.'],
  general: ['General', 'Your department and overlay features.'],
  radio: ['Radio', 'Audio, transmission and radio keys in one place.'],
  permissions: ['Permissions', 'What the overlay can see, hear and respond to.'],
  game: ['Game & alignment', 'Connect the overlay to your in-game devices.'],
  shortcuts: ['Shortcuts', 'Choose how you open each device.'],
  notifications: ['Notifications', 'Choose which updates appear while you play.'],
  updates: ['Updates', 'Your installed version and available updates.'],
  advanced: ['Advanced', 'Site addresses.'],
};
for (const button of document.querySelectorAll('[data-settings-page]')) {
  button.addEventListener('click', () => {
    const page = button.dataset.settingsPage;
    for (const section of document.querySelectorAll('[data-page]')) section.hidden = section.dataset.page !== page;
    for (const item of document.querySelectorAll('[data-settings-page]')) item.setAttribute('aria-pressed', String(item === button));
    $('pageTitle').textContent = pages[page][0];
    $('pageDescription').textContent = pages[page][1];
    window.scrollTo(0, 0);
    if (page === 'radio') window.overlay.radioSettings({refresh:true}).then(s=>s && render(s)).catch(()=>{});
  });
}


function el(tag, attrs, text) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
}

function render(state) {
  if (!state) return;
  current = state;
  const s = state.settings;

  const dept = $('department');
  if (!dept.options.length) for (const d of state.departments) dept.append(el('option', { value: d.key }, d.name));
  dept.value = s.department;
  $('alpr').checked = s.alpr;
  const hasAlpr = (state.departments.find(d => d.key === s.department) || {}).alpr;
  $('alpr').disabled = !hasAlpr;
  $('alprState').textContent = hasAlpr ? (s.alpr ? ALPR_STATE[state.alprState] || '' : '') : 'This department has no ALPR.';
  const hasCad = (state.departments.find(d => d.key === s.department) || {}).cad;
  $('callAlerts').checked = s.callAlerts;
  $('callAlerts').disabled = !hasCad;
  $('callNote').textContent = hasCad ? 'Click it to open the call in the CAD tab. Not while the MDT or the CAD tab is open.' : 'This department has no CAD tab.';
  $('radioSize').value = s.radioSize;
  renderRadio(state);

  for (const input of document.querySelectorAll('input.key')) {
    if (!input.classList.contains('recording')) input.value = (state.hotkeyLabels || {})[input.dataset.panel] || s.hotkeys[input.dataset.panel] || 'None';
  }
  for (const b of document.querySelectorAll('[data-open]')) b.textContent = state.open[b.dataset.open] ? 'Close' : 'Open';
  $('hotkeyFailures').textContent = state.hotkeyFailures.length
    ? "Couldn't use the hotkey for " + state.hotkeyFailures.map(n => NAMES[n]).join(' and ') + '. Another app has it, or two panels share it.'
    : '';

  const capture = state.lining ? 'lining up' : !s.follow || state.watch === 'off' ? 'off' : state.windows ? ({paused:'waiting for Roblox', unavailable:"can't see Roblox", blocked:"can't see Roblox, because game.exe is missing or blocked. Your antivirus may have removed it", ok:'watching the Roblox window'}[state.watch] || 'starting') : state.watch === 'failed' ? 'taking snapshots' : 'watching the screen';
  $('privacyState').textContent = 'Right now: ' + capture + '. Keys and clicks: ' + (state.hookRunning ? 'on' : 'off') + '.';
  $('autoRow').style.display = state.windows ? '' : 'none';
  renderAppearance(s.phoneAppearance);
  $('phoneToolKey').value = s.phoneToolKey || '';
  $('autoPhoneHdr').checked = !!s.autoPhoneHdr;
  $('systemPermissions').hidden = !state.windows;
  $('follow').checked = s.follow;
  $('follow').disabled = !state.canFollow;
  $('followNote').textContent = state.windows ? 'Keep Roblox on screen while you line up.' : 'Finding the game\'s MDT and phone only works on Windows. Here, the MDT, phone and radio open as their own windows.';
  for (const id of ['radioEnabled','radioKeys','radioMic','phoneMic','autoUpdates', 'testUpdates', 'inputHook', 'notify', 'quietMdt', 'staffAlerts', 'tabletButton', 'screenshots']) $(id).checked = s[id];
  $('quietMdt').disabled = !s.notify;
  $('hotbarState').textContent = !s.screens.phone ? "Line up the phone first (Game & alignment). That also finds the game's tool bar."
    : s.hotbar ? (state.seen.hotbar ? "Found the game's tool bar. It's showing now." : "Found the game's tool bar. It's hidden right now.")
    : "Couldn't find the game's tool bar when the phone was lined up. Line it up again with the tool bar showing at the bottom.";
  for (const id of ['hdrBoost', 'mdtHdrBoost']) {
    if (document.activeElement !== $(id)) $(id).value = s[id];
    $(id + 'Value').textContent = (id === 'hdrBoost' && state.windows && s.autoPhoneHdr && s.follow ? state.autoWhite : s[id]) + '×';
  }
  for (const box of document.querySelectorAll('[data-device]')) renderDevice(box, state);

  for (const id of ['phoneUrl', 'radioUrl']) if (document.activeElement !== $(id)) $(id).value = s[id];
}

const LANDMARKS = {
  mdt: [['mdtOpen', 'MDT open']],
  phone: [['phoneOpen', 'Phone open'], ['phoneHome', 'Home screen'], ['hotbar', 'Tool bar']],
};

function scoreText(label, score, threshold) {
  return label + (score == null ? ': not on screen' : ': ' + score.toFixed(1) + ' (needs ' + threshold + ' or less)');
}

function renderDevice(box, state) {
  const name = box.dataset.device, s = state.settings, lined = s.screens[name];
  let status = 'Not lined up yet.';
  if (state.lining === name) status = 'Lining up…';
  else if (lined) {
    const open = name === 'mdt' ? state.seen.mdtOpen : state.seen.phoneOpen;
    status = !s.follow ? 'Lined up.' : open ? `Lined up. The game's ${LOWER[name]} is open.` : `Lined up. The game's ${LOWER[name]} is closed.`;
  }
  // Changes to live scores should never replace the control being edited.
  const fields = LANDMARKS[name].filter(([lm]) => s.learned[lm]);
  const structure = JSON.stringify([lined, fields]);
  if (box.dataset.structure === structure) {
    box.querySelector('.status').textContent = status;
    for (const [lm, label] of fields) {
      const input = box.querySelector('[data-landmark="' + lm + '"]');
      const reading = input.previousElementSibling;
      const d = state.diff[lm], threshold = s.learned[lm].threshold;
      reading.textContent = scoreText(label, d, threshold);
      reading.classList.toggle('good', d != null && d <= threshold);
      if (document.activeElement !== input) input.value = threshold;
    }
    return;
  }
  box.dataset.structure = structure;
  box.replaceChildren();
  const row = el('div', { class: 'row' });
  row.append(el('span', {}, NAMES[name]));
  row.append(el('span', { class: 'status' }, status));
  const lineUp = el('button', { class: 'btn primary' }, lined ? 'Line up again' : 'Line up');
  lineUp.addEventListener('click', () => window.overlay.lineUp(name).then(render));
  row.append(lineUp);
  if (lined) {
    const forget = el('button', { class: 'btn' }, 'Forget');
    forget.addEventListener('click', () => window.overlay.forget(name).then(render));
    row.append(forget);
  }
  box.append(row);
  if (!fields.length) return;
  /* The readings behind "open": lower is closer to what was learned. */
  const tune = el('details', { class: 'setting-details' });
  tune.append(el('summary', {}, 'Fine-tune detection'),
    el('p', { class: 'note' }, "Only if the SCRP button shows up at the wrong time. If it shows when the game's " + LOWER[name] + " is closed, lower the number. If it doesn't show when it's open, raise it. Green means it's matching now."));
  box.append(tune);
  for (const [lm, label] of fields) {
    const l = s.learned[lm];
    const d = state.diff[lm];
    const r = el('div', { class: 'row' });
    r.append(el('span', {}, ''));
    const reading = el('span', { class: 'reading' }, scoreText(label, d, l.threshold));
    if (d != null && d <= l.threshold) reading.classList.add('good');
    const t = el('input', { type: 'number', min: '1', max: '127', step: '1', title: 'Lower is stricter' });
    t.dataset.landmark = lm;
    t.setAttribute('aria-label', label + ' match limit');
    t.value = l.threshold;
    t.addEventListener('change', () => {
      if (!t.value || !t.validity.valid) { t.value = current.settings.learned[lm].threshold; return; }
      window.overlay.threshold(lm, t.value).then(render);
    });
    r.append(reading, t);
    tune.append(r);
  }
}

$('phoneToolKey').onchange = e => save({ phoneToolKey: e.target.value });
$('autoPhoneHdr').onchange = e => save({ autoPhoneHdr: e.target.checked });
const save = async next => {
  $('saveState').textContent = 'Saving…';
  $('saveState').classList.remove('bad');
  try {
    const state = await window.overlay.save(next);
    render(state);
    $('saveState').textContent = 'All changes saved.';
    return state;
  } catch {
    $('saveState').textContent = 'Could not save. Try your change again.';
    $('saveState').classList.add('bad');
  }
};
$('phonePreset').onclick = () => save({ autoPhoneHdr: false, hdrBoost: 2.45 });
$('phoneReset').onclick = () => save({ autoPhoneHdr: false, hdrBoost: 1 });
const hdrDisplay = matchMedia('(dynamic-range: high)');
function hdrControls() {
  for (const id of ['phonePreset', 'phoneReset', 'hdrBoost', 'mdtHdrBoost']) $(id).disabled = !hdrDisplay.matches;
}
hdrDisplay.addEventListener('change', hdrControls);
hdrControls();

$('department').addEventListener('change', e => save({ department: e.target.value }));
$('alpr').addEventListener('change', e => save({ alpr: e.target.checked }));
$('callAlerts').addEventListener('change', e => save({ callAlerts: e.target.checked }));
$('radioSize').addEventListener('change', e => save({ radioSize: e.target.value }));
$('follow').addEventListener('change', e => save({ follow: e.target.checked }));
for (const id of ['radioEnabled','radioKeys','radioMic','phoneMic','autoUpdates', 'testUpdates', 'inputHook', 'notify', 'quietMdt', 'staffAlerts', 'tabletButton', 'screenshots']) $(id).addEventListener('change', e => save({ [id]: e.target.checked }));
$('noticeTest').addEventListener('click', () => window.overlay.noticeTest());
for (const id of ['hdrBoost', 'mdtHdrBoost']) {
  $(id).addEventListener('input', e => save({ ...(id === 'hdrBoost' ? {autoPhoneHdr:false} : {}), [id]: Number(e.target.value) }));
}
for (const id of ['phoneUrl', 'radioUrl']) $(id).addEventListener('change', e => save({ [id]: e.target.value.trim() }));
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => window.overlay.openPanel(b.dataset.open));

/* Hotkey boxes: the app's own hotkeys are paused while one is being set,
   or pressing F7 here would open the MDT instead of being recorded. */
const NUMPAD = { '+': 'numadd', '-': 'numsub', '*': 'nummult', '/': 'numdiv', '.': 'numdec', ',': 'numdec' };
const PUNCT = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
const ARROWS = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };
function accelerator(e) {
  let key = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return null;
  if (/^Numpad/.test(e.code) && /^[0-9]$/.test(key)) key = 'num' + key;   // with Num Lock off these are arrows and Home/End, below
  else if (/^Numpad/.test(e.code) && NUMPAD[key]) key = NUMPAD[key];
  else if (/^F([1-9]|1\d|2[0-4])$/.test(key)) { /* as is */ }
  else if (/^[a-z]$/i.test(key)) key = key.toUpperCase();   // letters as the keyboard's layout has them (AZERTY's A is A)
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);   // by position, so Ctrl+Shift+1 is that, not "!"
  else if (PUNCT[e.code]) key = PUNCT[e.code];
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);   // a layout without Latin letters
  else if (/^[0-9]$/.test(key)) key = key.toUpperCase();
  else if (['Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Delete', 'PrintScreen'].includes(key)) { /* as is */ }
  else if (ARROWS[key]) key = ARROWS[key];
  else if (key === 'ScrollLock') key = 'Scrolllock';
  else if (key === ' ') key = 'Space';
  else if (key === 'Tab' || key === 'Enter') { /* as is */ }
  else return null;
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  return mods.concat(key).join('+');
}

for (const input of document.querySelectorAll('input.key')) {
  input.addEventListener('focus', () => { input.classList.add('recording'); input.value = 'Press a key…'; window.overlay.pauseHotkeys(true); });
  input.addEventListener('blur', () => { input.classList.remove('recording'); window.overlay.pauseHotkeys(false); render(current); });
  input.addEventListener('keydown', e => {
    e.preventDefault();
    if (e.key === 'Escape') { input.blur(); return; }
    const panel = input.dataset.panel;
    const value = e.key === 'Backspace' ? '' : accelerator(e);
    if (value === null) return;
    const last = value.split('+').pop();
    if (!/(^|\+)(Ctrl|Alt)\+/.test(value) && /^(Up|Down|Left|Right)$/.test(last)) { input.value = 'Add Ctrl or Alt (the game uses it)'; return; }   // stays recording
    if (!/(^|\+)(Ctrl|Alt)\+/.test(value) && /^([A-Z0-9]|Space|Tab|Enter|[`\-=\[\];',./\\])$/.test(last)) { input.value = 'Add Ctrl or Alt (it types in chat)'; return; }
    input.classList.remove('recording');
    save({ hotkeys: Object.assign({}, current.settings.hotkeys, { [panel]: value }) }).then(() => input.blur());
  });
}

'use strict';
const RADIO_LABELS={ptt:'Push to talk',toggle:'Toggle talk',next:'Next channel',prev:'Previous channel',volUp:'Volume up',volDown:'Volume down',mute:'Silence incoming radio',panic:'Panic (hold)'};
const RADIO_DEFAULTS={volume:100,mode:'hold',autoStop:true,limiter:true,rxBeep:false,panicAlarm:true,mediaKeys:true};
const radioOptions={radioAutoStop:'autoStop',radioLimiter:'limiter',radioRxBeep:'rxBeep',radioPanicAlarm:'panicAlarm',radioMediaKeys:'mediaKeys'};
function renderRadio(state) {
  const p=state.settings.radioPreferences||RADIO_DEFAULTS;
  $('radioStyle').value=state.settings.radioStyle;
  if(document.activeElement!==$('radioVolume'))$('radioVolume').value=p.volume;
  $('radioVolumeValue').textContent=p.volume+'%';
  $('radioMode').value=p.mode;
  for(const [id,key]of Object.entries(radioOptions))$(id).checked=!!p[key];
  $('radioConnection').textContent=!state.settings.radioEnabled?'Radio is disabled.':state.radioConnected?'Radio settings are connected.':'Open the radio once to import your existing settings.';
  $('radioKeys').disabled=!state.settings.inputHook;
  for(const input of document.querySelectorAll('[data-radio-action]')) {
    if(document.activeElement===input)continue;
    const b=state.radioBindings?.[input.dataset.radioAction];
    input.value=!b?'None':b.kind==='mouse'?({1:'Middle mouse',3:'Mouse back',4:'Mouse forward'}[b.button]):b.code.replace(/^Key|^Digit/,'');
  }
}
const radioSave=p=>save({radioPreferences:{...(current.settings.radioPreferences||RADIO_DEFAULTS),...p}});
$('radioVolume').addEventListener('change',e=>radioSave({volume:Number(e.target.value)}));
$('radioVolume').addEventListener('input',e=>$('radioVolumeValue').textContent=e.target.value+'%');
$('radioMode').onchange=e=>radioSave({mode:e.target.value});
$('radioStyle').onchange=e=>save({radioStyle:e.target.value});
for(const[id,key]of Object.entries(radioOptions))$(id).onchange=e=>radioSave({[key]:e.target.checked});
$('refreshRadio').onclick=()=>window.overlay.radioSettings({refresh:true}).then(s=>s&&render(s)).catch(()=>{$('radioConnection').textContent='Open the radio and try refreshing again.'});
$('systemPermissions').onclick=()=>window.overlay.systemPermissions();
function assignRadio(action,binding,input) {
  const map={...(current.radioBindings||{})};
  if(binding) for(const[k,v]of Object.entries(map))
    if(k!==action && JSON.stringify(v)===JSON.stringify(binding))map[k]=null;
  map[action]=binding;
  window.overlay.radioSettings({bindings:map}).then(s=>{if(s)render(s);input.blur()});
}
for(const[action,label]of Object.entries(RADIO_LABELS)) {
  const row=el('label',{class:'row'});
  row.append(el('span',{},label));
  const input=el('input',{type:'text',readonly:'',class:'radio-key','aria-label':label+' key'});
  input.dataset.radioAction=action;
  input.onfocus=()=>{input.value='Press a key…';window.overlay.pauseHotkeys(true)};
  input.onblur=()=>{window.overlay.pauseHotkeys(false);if(current)renderRadio(current)};
  input.onkeydown=e=>{
    e.preventDefault();e.stopPropagation();
    if(e.key==='Escape')return input.blur();
    if(e.key==='Backspace')return assignRadio(action,null,input);
    if(e.code && !e.repeat)assignRadio(action,{kind:'key',code:e.code},input);
  };
  input.onmousedown=e=>{
    if(![1,3,4].includes(e.button))return;
    e.preventDefault();input.focus();assignRadio(action,{kind:'mouse',button:e.button},input);
  };
  input.oncontextmenu=e=>e.preventDefault();
  row.append(input);$('radioKeyFields').append(row);
}
window.overlay.onSettingsPage?.(page=>document.querySelector('[data-settings-page="'+page+'"]')?.click());

window.overlay.onState(render);
window.overlay.state().then(render);

/* ── Updates ── */
let up = null;
function renderUpdate(u) {
  up = u;
  const btn = $('upBtn'), text = $('upText'), bar = $('upBar'), latest = u.latest || {};
  const say = {
    idle: `You have version ${u.current}.`,
    checking: 'Checking for updates…',
    current: `You're up to date (version ${u.current}).`,
    available: `${latest.channel === 'beta' ? 'Test version' : 'Version'} ${latest.version} is ready. You have ${u.current}.`,
    downloading: `Downloading version ${latest.version}… ${Math.round((u.progress || 0) * 100)}%`,
    installing: 'Installing. SCRP Overlay closes and opens again on its own.',
    error: { signature: "This update couldn't be confirmed as coming from SCRP, so it wasn't installed.", check: "Couldn't check for updates. Try again in a bit.", download: "The download didn't finish. Try again.", checksum: "The download didn't come through right. Try again." }[u.error] || 'Something went wrong. Try again.',
  };
  text.textContent = say[u.state] || say.idle;
  text.className = u.state === 'available' ? 'good' : u.state === 'error' ? 'bad' : '';
  btn.textContent = u.state === 'available' ? (u.canInstall ? 'Update now' : 'Download') : u.state === 'current' ? 'Check again' : u.state === 'error' ? 'Try again' : 'Check for updates';
  btn.className = 'btn' + (u.state === 'available' ? ' primary' : '');
  btn.disabled = ['checking', 'downloading', 'installing'].includes(u.state);
  bar.classList.toggle('on', u.state === 'downloading' || u.state === 'installing');
  bar.firstElementChild.style.width = Math.round((u.progress || 0) * 100) + '%';
  const notes = $('upNotes');
  notes.replaceChildren(...(u.state === 'available' ? (latest.notes || []) : []).map(n => { const li = document.createElement('li'); li.textContent = n; return li; }));
}
$('upBtn').addEventListener('click', () => {
  if (up && up.state === 'available') window.overlay.updateInstall();
  else window.overlay.updateCheck().then(u => { if (u) renderUpdate(u); });
});
window.overlay.onUpdate(renderUpdate);
window.overlay.updateState().then(u => { if (u) renderUpdate(u); });

let wallpaperPreviewKey = '';
function renderAppearance(a) {
  if (!a) return;
  for (const key of ['homeColor','lockColor','homeText','lockText']) $(key).value = a[key];
  $('wallpaperFit').value = a.fit;
  const key = JSON.stringify(a);
  if (key !== wallpaperPreviewKey) { wallpaperPreviewKey = key; window.overlay.wallpaper('preview').then(r => { if(r.success) paintWallpaperPreview(r.appearance); }); }
}
function paintWallpaperPreview(a) {
  for (const target of ['home','lock']) {
    const el=$(target+'Preview'); el.style.backgroundColor=a[target+'Color']; el.style.color=a[target+'Text'];
    el.style.backgroundImage=a[target+'Source'] ? 'url("'+a[target+'Source']+'")' : 'none'; el.style.backgroundSize=a.fit;
    $(target+'Remove').disabled=!a[target+'Image'];
  }
}
for (const key of ['homeColor','lockColor','homeText','lockText']) $(key).onchange = e => save({phoneAppearance:{...current.settings.phoneAppearance,[key]:e.target.value,customized:true}});
$('wallpaperFit').onchange=e=>save({phoneAppearance:{...current.settings.phoneAppearance,fit:e.target.value,customized:true}});
for (const target of ['home','lock']) for (const action of ['pick','remove']) $(target+(action==='pick'?'Pick':'Remove')).onclick=async()=>{
 const r=await window.overlay.wallpaper(action,target); $('wallpaperFeedback').textContent=r.success?'Saved locally.':r.error||'Could not change wallpaper.';
 if(r.success){paintWallpaperPreview(r.appearance);render(await window.overlay.state());}
};
$('appearanceReset').onclick=()=>save({phoneAppearance:{}});
