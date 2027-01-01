/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const config=require('../config');
test('phone tool assignment is explicit, survives reload, and rejects arbitrary keys',()=>{
 assert.equal(config.withDefaults({}).phoneToolKey,'');
 for(const digit of ['0','1','2','9'])assert.equal(config.withDefaults({phoneToolKey:digit}).phoneToolKey,digit);
 for(const bad of ['10','F2','Ctrl+1',2,null])assert.equal(config.withDefaults({phoneToolKey:bad}).phoneToolKey,'');
});
test('notification opens the configured phone digit before opening its SCRP app',async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
 const a=src.indexOf('let openingNoticePhone = false;'),b=src.indexOf('/* One Discord sign-in',a);
 let handler,open=false,sent=[],messages=[];const card={},phoneWc={isLoading:()=>false,send:(...m)=>messages.push(m)};
 const d={win:{webContents:phoneWc},view:{webContents:{}}};
 const ctx={ipcMain:{on:(_n,f)=>handler=f},fromUi:()=>true,alive:x=>!!x,noticeWin:{webContents:card},devices:{phone:d},
  config:{PHONE_APPS:[{id:'orders'}]},windows:true,settings:{follow:true,inputHook:true,phoneToolKey:'2'},
  isOpen:()=>open,latches:{phoneOpen:{open:false}},showToast(){},civClient:()=>({}),device:()=>d,
  gameClient:()=>({toolKey:async key=>{sent.push(key);ctx.latches.phoneOpen.open=true;return Buffer.from([1]);}}),
  showDevice:()=>{open=true;},Date,setTimeout};
 vm.createContext(ctx);vm.runInContext(src.slice(a,b),ctx);
 await handler({sender:card},{app:'orders'});assert.deepEqual(sent,['2']);assert.deepEqual(messages,[['open-app','orders']]);
 open=false;ctx.settings.phoneToolKey='';ctx.latches.phoneOpen.open=false;await handler({sender:card},{app:'orders'});assert.equal(sent.length,1);
});
