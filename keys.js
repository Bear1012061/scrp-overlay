/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* The radio page names the talk key the way the browser does ({kind:'key',
   code:'KeyV'} or {kind:'mouse', button:3}); the global hook (uiohook)
   numbers keys its own way. This turns one into the other. */

const MODIFIERS = {
  ShiftLeft: 'Shift', ShiftRight: 'ShiftRight', ControlLeft: 'Ctrl', ControlRight: 'CtrlRight',
  AltLeft: 'Alt', AltRight: 'AltRight', MetaLeft: 'Meta', MetaRight: 'MetaRight',
};

/** The uiohook key name for a browser KeyboardEvent.code, or null. */
function hookKeyName(code) {
  code = String(code || '');
  if (MODIFIERS[code]) return MODIFIERS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return code || null;
}

/** A matcher for uiohook events: {key: keycode} or {mouse: button}. */
function matcher(pttKey, UiohookKey) {
  if (!pttKey) return null;
  if (pttKey.kind === 'mouse') {
    // Browser buttons 3/4 (back/forward) are uiohook's 4/5; 1 (middle) is 3.
    const b = Number(pttKey.button);
    const map = { 1: 3, 3: 4, 4: 5 };
    return map[b] ? { mouse: map[b] } : null;
  }
  const name = hookKeyName(pttKey.code);
  const keycode = name && UiohookKey[name];
  return typeof keycode === 'number' ? { key: keycode } : null;
}

/** Every bound action, indexed by uiohook keycode and mouse button:
    {key: Map(keycode → [action…]), mouse: Map(button → [action…])}. */
function bindingsMatcher(bindings, UiohookKey) {
  const out = { key: new Map(), mouse: new Map() };
  for (const [action, binding] of Object.entries(bindings || {})) {
    const m = matcher(binding, UiohookKey);
    if (!m) continue;
    const [map, id] = m.key !== undefined ? [out.key, m.key] : [out.mouse, m.mouse];
    map.set(id, (map.get(id) || []).concat(action));
  }
  return out;
}

module.exports = { hookKeyName, matcher, bindingsMatcher };
