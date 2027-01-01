/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const find=require('../find'),erlc=require('../erlc'),config=require('../config');
const main=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
test('a phone near either edge is found beside a wider bright background',()=>{
 for(const left of [25,850]){
  const w=1100,h=500,b=Buffer.alloc(w*h*4,90),width=120,height=Math.round(width/erlc.PHONE.ASPECT);
  const rect=(x,y,ww,hh,v)=>{for(let yy=y;yy<y+hh;yy++)for(let xx=x;xx<x+ww;xx++){const i=(yy*w+xx)*4;b[i]=b[i+1]=b[i+2]=v;}};
  rect(left<100?350:5,0,650,h,255);
  rect(left-8,35,width+16,height+30,10);rect(left,45,width,height,255);
  const got=find.findPhone(b,w,h);assert.ok(got);assert.equal(got.x,left);assert.equal(got.width,width);
 }
});
test('cursor motion alone cannot move the overlay without capture confirmation',()=>{
 const start=main.indexOf('function movePhoneDrag('),end=main.indexOf('\nasync function finishPhoneDrag',start);
 const ctx={phoneDrag:{s:{x:500,y:200,width:224,height:379},pt:{x:510,y:210}},lining:null,movedPhone:null,
  phoneAt:r=>({screen:r}),isOpen:()=>true,place:n=>{ctx.placed=n;},updateTabs(){}};
 vm.createContext(ctx);vm.runInContext(main.slice(start,end),ctx);
 ctx.movePhoneDrag({x:1010,y:310});assert.equal(ctx.phoneDrag.pending.screen.x,1000);assert.equal(ctx.phoneDrag.pending.screen.y,300);assert.equal(ctx.movedPhone,null);assert.equal(ctx.placed,undefined);
 assert.equal(ctx.phoneDrag.s.x,500);
});
test('tool digits forward only outside editable fields and while the same device has focus',async()=>{
 const start=main.indexOf('function forwardToolKeys('),end=main.indexOf('/* The phone\'s own apps',start);
 let handler,typing=false,focused=true,forwarded=[];
 const wc={on:(_e,f)=>handler=f,executeJavaScript:async()=>typing,isDestroyed:()=>false};
 const ctx={windows:true,settings:{follow:true,inputHook:true},keysPaused:false,isOpen:()=>true,devices:{phone:{inGame:true}},
  EDITING_JS:'',webContents:{getFocusedWebContents:()=>focused?wc:null},gameClient:()=>({toolKey:k=>forwarded.push(k)})};
 vm.createContext(ctx);vm.runInContext(main.slice(start,end),ctx);ctx.forwardToolKeys(wc,'phone');
 const press=async extra=>{handler({},Object.assign({type:'keyDown',key:'1'},extra));await new Promise(r=>setImmediate(r));};
 await press();assert.deepEqual(forwarded,['1']);
 typing=true;await press();typing=false;await press({control:true});await press({isAutoRepeat:true});focused=false;await press();
 assert.deepEqual(forwarded,['1']);
});
test('tablet placement survives settings reload',()=>{
 const b={x:50,y:80,width:800,height:580};assert.deepEqual(config.withDefaults({bounds:{tablet:b}}).bounds.tablet,b);
});

test('live tracking rejects cursor predictions and applies only a captured match',async()=>{
 const start=main.indexOf('async function trackPhoneDrag('),end=main.indexOf('\nasync function finishPhoneDrag',start);
 let valid=false;const candidate={screen:{x:900,y:200,width:224,height:379}};
 const ctx={phoneDrag:{s:{},pending:candidate},lining:null,movedPhone:null,Date,
 screen:{getDisplayMatching:()=>({})},captureFull:async()=>({bitmap:Buffer.alloc(4),width:1,height:1}),
 phoneMatches:()=>valid,find:{findPhone:()=>null},isOpen:()=>true,place:()=>{ctx.placed=true;},updateTabs(){}};
 vm.createContext(ctx);vm.runInContext(main.slice(start,end),ctx);
 await ctx.trackPhoneDrag();assert.equal(ctx.movedPhone,null);assert.equal(ctx.placed,undefined);
 valid=true;ctx.phoneDrag.lastCaptureAt=0;await ctx.trackPhoneDrag();assert.equal(ctx.movedPhone,candidate);assert.equal(ctx.placed,true);
});
