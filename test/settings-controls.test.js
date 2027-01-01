/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const radio=require('../radio-settings');
test('radio preferences clamp volume, reject unknown modes and keep boolean switches',()=>{
 assert.deepEqual(radio.preferences({volume:900,mode:'javascript',limiter:false}),{...radio.DEFAULTS,volume:150,limiter:false});
 const b=radio.bindings({ptt:{kind:'key',code:'KeyV',extra:'ignored'},panic:{kind:'mouse',button:4},bad:{kind:'key',code:'KeyX'}});
 assert.deepEqual(b.ptt,{kind:'key',code:'KeyV'});assert.deepEqual(b.panic,{kind:'mouse',button:4});assert.equal(b.bad,undefined);
 assert.equal(radio.bindings({ptt:{kind:'key',code:'x();'}}).ptt,null);
});
test('radio bridge migrates existing choices and updates controls without reading unrelated storage',()=>{
 const stored=new Map([['radio.volume','62'],['radio.talkMode','"tap"'],['radio.hotkeys','{"ptt":{"kind":"key","code":"KeyV"}}']]);
 const reads=[],events=[],controls={volume:{},hkLimit:{}};
 const context={localStorage:{getItem:k=>{reads.push(k);return stored.get(k)??null},setItem:(k,v)=>stored.set(k,v)},
   document:{getElementById:id=>controls[id]},window:{},Event:class{constructor(type){this.type=type}},StorageEvent:class{constructor(type,value){this.type=type;Object.assign(this,value)}},dispatchEvent:e=>events.push(e)};
 for(const c of Object.values(controls))c.dispatchEvent=e=>events.push(e);
 const before=vm.runInNewContext(radio.script(),context);
 assert.equal(before.preferences.volume,62);assert.equal(before.preferences.mode,'tap');assert.equal(before.bindings.ptt.code,'KeyV');
 vm.runInNewContext(radio.script({preferences:{volume:74,limiter:false},bindings:{ptt:{kind:'key',code:'KeyB'}}}),context);
 assert.equal(controls.volume.value,74);assert.equal(controls.hkLimit.checked,false);
 assert(events.some(e=>e.type==='input'));assert(events.some(e=>e.key==='radio.hotkeys'));
 assert(reads.every(k=>k.startsWith('radio.')));
});
test('permission gates reject screen sharing, camera and disabled microphones',()=>{
 const source=fs.readFileSync(require.resolve('../main'),'utf8');
 const code=source.slice(source.indexOf('function permissions()'),source.indexOf('\nfunction onTop'));
 const handlers={};const radioPage={isDestroyed:()=>false,getURL:()=> 'https://test.scrpmdt.com/radio/'};
 const context={settings:{radioEnabled:true,radioMic:false,phoneMic:false,notify:true,radioUrl:radioPage.getURL(),phoneUrl:'https://civ.scrpmdt.com/'},radioPage:()=>radioPage,devices:{},
 config:require('../config'),URL,session:{defaultSession:{
 setPermissionRequestHandler:fn=>handlers.request=fn,setPermissionCheckHandler:fn=>handlers.check=fn,setDisplayMediaRequestHandler:fn=>handlers.capture=fn}}};
 vm.runInNewContext(code+';permissions()',context);
 let allowed;handlers.request(radioPage,'media',v=>allowed=v,{requestingUrl:radioPage.getURL(),mediaTypes:['audio'],isMainFrame:true});assert.equal(allowed,false);
 context.settings.radioMic=true;
 handlers.request(radioPage,'media',v=>allowed=v,{requestingUrl:radioPage.getURL(),mediaTypes:['audio'],isMainFrame:true});assert.equal(allowed,true);
 handlers.request(radioPage,'media',v=>allowed=v,{requestingUrl:radioPage.getURL(),mediaTypes:['video'],isMainFrame:true});assert.equal(allowed,false);
 let capture;handlers.capture({},v=>capture=v);assert.equal(Object.keys(capture).length,0);
 assert(!source.includes('desktopCapturer'));
});
