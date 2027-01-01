/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const ACTIONS = ['ptt','toggle','next','prev','volUp','volDown','mute','panic'];
const DEFAULTS = {volume:100,mode:'hold',autoStop:true,limiter:true,rxBeep:false,panicAlarm:true,mediaKeys:true};
function preferences(value) {
  const p = {...DEFAULTS};
  if (!value || typeof value !== 'object') return p;
  if (Number.isFinite(value.volume)) p.volume = Math.round(Math.max(0,Math.min(150,value.volume)));
  if (['hold','tap','open'].includes(value.mode)) p.mode=value.mode;
  for(const k of ['autoStop','limiter','rxBeep','panicAlarm','mediaKeys']) if(typeof value[k]==='boolean') p[k]=value[k];
  return p;
}
function bindings(map) {
  const out={};
  for(const a of ACTIONS) {
    const b=map?.[a];
    if(!b) {out[a]=null;continue}
    if(b.kind==='key' && typeof b.code==='string' && /^[A-Za-z][A-Za-z0-9]{0,29}$/.test(b.code))
      out[a]={kind:'key',code:b.code};
    else if(b.kind==='mouse' && [1,3,4].includes(b.button)) out[a]={kind:'mouse',button:b.button};
    else out[a]=null;
  }
  return out;
}
// Fixed code for the SCRP radio page. It reads only radio preference keys.
// No profile identity, credentials or microphone data crosses this bridge.
function pageSettings(change) {
  const read=(k,d)=>{try{return JSON.parse(localStorage.getItem('radio.'+k))??d}catch{return d}};
  const put=(k,v)=>localStorage.setItem('radio.'+k,JSON.stringify(v));
  const controls={autoStop:'hkAuto',limiter:'hkLimit',rxBeep:'hkBeep',panicAlarm:'hkAlarm',mediaKeys:'hkMedia'};
  if(change) {
    for(const [k,v] of Object.entries(change.preferences||{})) {
      put(k==='mode'?'talkMode':k,v);
      const el=document.getElementById(k==='volume'?'volume':controls[k]);
      if(el) {
        if(k==='volume')el.value=v;else el.checked=v;
        el.dispatchEvent(new Event(k==='volume'?'input':'change',{bubbles:true}));
      }
      if(k==='mode') for(let i=0;i<3 && window.__radio?.mode!==v;i++)document.getElementById('skMode')?.click();
    }
    if(change.bindings) {
      put('hotkeys',change.bindings);
      dispatchEvent(new StorageEvent('storage',{key:'radio.hotkeys',newValue:JSON.stringify(change.bindings)}));
    }
    if(change.style) { localStorage.setItem('radio.style',change.style); }
  }
  const p={};
  for(const k of ['volume','mode','autoStop','limiter','rxBeep','panicAlarm','mediaKeys'])
    p[k]=window.__radio?.[k] ?? read(k==='mode'?'talkMode':k,null);
  return {preferences:p,bindings:read('hotkeys',null)};
}
const script = change => '('+pageSettings.toString()+')('+JSON.stringify(change||null)+')';
module.exports={ACTIONS,DEFAULTS,preferences,bindings,script};
