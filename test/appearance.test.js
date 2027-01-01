/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const config=require('../config');
test('phone appearance survives reload and rejects URLs, paths and invalid colors',()=>{
 const valid={homeColor:'#123ABC',lockColor:'#102030',homeText:'#eeeeee',lockText:'#ffffff',homeImage:true,lockImage:false,fit:'contain',customized:true};
 assert.deepEqual(config.withDefaults({phoneAppearance:valid}).phoneAppearance,{...valid,homeColor:'#123abc'});
 const bad=config.withDefaults({phoneAppearance:{homeColor:'url(file:///private)',lockColor:'#abc',homeImage:'/private/pic.png',lockImage:'https://example.com/a.png',fit:'url(x)',customized:'yes'}}).phoneAppearance;
 assert.equal(bad.homeColor,'#ffffff');assert.equal(bad.lockColor,'#1f4a85');assert.equal(bad.homeImage,false);assert.equal(bad.lockImage,false);assert.equal(bad.fit,'cover');assert.equal(bad.customized,false);
 const reset=config.withDefaults({phoneAppearance:{}}).phoneAppearance;assert.equal(reset.customized,false);
});
