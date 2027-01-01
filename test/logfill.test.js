/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
'use strict';
/* What Write Log may put in a report form (logfill.js). */
const test = require('node:test');
const assert = require('node:assert');
const logfill = require('../logfill');

const CALL = { street: 'Oak Lane', location: '12 Oak Lane', postal: '311', time: Date.UTC(2026, 5, 3, 14, 7) / 1000 };
const CHARGES = [
  { code: '16-11-311', line: '[16-11-311] Burglary (Felony) – 5 years', ticketable: false },
  { code: '56-5-1520', line: '[56-5-1520] Speeding (Infraction) – $150', ticketable: true },
];
const ids = p => p.steps.map(s => s.id);

test('an arrest gets the person, the location and the kept charges, and asks for warrant charges', () => {
  const p = logfill.plan('arrest', { subject: 'John Fake', plate: 'SKX282', charges: CHARGES, call: CALL });
  assert.equal(p.url, 'ActionForms/ArrestCreation.php');
  assert.deepEqual(ids(p), ['suspectName', 'arrest-street', 'suspectCharges']);
  assert.equal(p.steps[0].warrants, true);
  assert.equal(p.steps[1].value, '12 Oak Lane');   // the address, when the call has one
  assert.deepEqual(p.steps[2].value, CHARGES.map(c => c.line));
});

test('a citation gets one charge, and only one it can carry', () => {
  const p = logfill.plan('ticket', { subject: 'John Fake', plate: 'skx282', charges: CHARGES, call: CALL });
  assert.deepEqual(ids(p), ['violator', 'street', 'plate', 'quickCharges']);
  assert.equal(p.steps[2].value, 'SKX282');
  assert.equal(p.steps[3].value, '56-5-1520');
  assert.deepEqual(ids(logfill.plan('ticket', { subject: 'A', charges: [CHARGES[0]], call: CALL })), ['violator', 'street']);
});

test('an incident gets the call\'s date and time; collisions and pursuits their own fields', () => {
  const p = logfill.plan('incident', { subject: 'John Fake', plate: 'SKX282', call: CALL });
  assert.deepEqual(ids(p), ['subject-name', 'location-street', 'veh-plate', 'inc-date', 'inc-time']);
  const d = new Date(CALL.time * 1000);
  assert.equal(p.steps[3].value, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  assert.match(p.steps[4].value, /^\d\d:\d\d$/);
  assert.deepEqual(ids(logfill.plan('mva', { subject: 'A', plate: 'SKX282', call: CALL })), ['u1-driver-name', 'collisionLocation']);
  assert.deepEqual(ids(logfill.plan('pursuit', { subject: 'A', plate: 'SKX282', call: CALL })), ['suspectName', 'suspVehPlate']);
});

test('nothing picked, nothing filled; unknown forms open nothing', () => {
  assert.deepEqual(logfill.plan('arrest', {}).steps, []);
  assert.deepEqual(logfill.plan('arrest', { call: { street: 'Mall Road' } }).steps.map(s => s.value), ['Mall Road']);
  assert.equal(logfill.plan('homicide', { subject: 'A' }), null);
  assert.equal(logfill.plan('__proto__', {}), null);
});

test('narratives are never filled, whichever form', () => {
  for (const form of Object.keys(logfill.FORMS)) {
    const f = logfill.FORMS[form];
    for (const [k, id] of Object.entries(f)) if (k !== 'url' && typeof id === 'string') assert.ok(!logfill.NARRATIVE.has(id), form + ' ' + k);
    const p = logfill.plan(form, { subject: 'John Fake', plate: 'SKX282', charges: CHARGES, call: CALL });
    for (const s of p.steps) assert.ok(!logfill.NARRATIVE.has(s.id), form + ' ' + s.id);
  }
});

test('values are cut to size and the fill script carries them as data', () => {
  const p = logfill.plan('arrest', { subject: 'x'.repeat(500) + '");alert(1);//', call: CALL });
  assert.ok(p.steps[0].value.length <= 60);
  const src = logfill.script([{ id: 'suspectName', value: '");alert(1);//', how: 'name', label: 'name' }]);
  assert.ok(src.startsWith('(async function fill(steps)'));
  assert.ok(src.endsWith('(' + JSON.stringify([{ id: 'suspectName', value: '");alert(1);//', how: 'name', label: 'name' }]) + ')'));
});
