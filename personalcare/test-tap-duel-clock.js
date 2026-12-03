'use strict';
// Tap Duel on the phone: ONE clock. The real tdLearnClock() / tdClock() from the app source run against a scripted server clock and trips. A phone whose own clock is
// wrong by many seconds still reads the server's time to within half of its best round trip, and a spell of slow trips never makes it drift (the owner's phone used to say
// "Time!" in the middle of the round because a slow answer reused an older answer's time).
const fs = require('node:fs'), assert = require('node:assert/strict');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x) : '')); };
const src = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); assert.ok(i > 0 && j > i, 'markers ' + a); return src.slice(i, j); };
const tdVar = cut('var _td = {', 'var _tdFabState'), clockFns = cut('function tdClock(){', '// Taps go to the server as soon as they are made');
function phone(skew) {
  let t = 0;   // true time (ms)
  const FD = { now: () => t + skew };
  const h = new Function('Date', tdVar + '\n' + clockFns + '\nreturn { td: _td, clock: tdClock, learn: tdLearnClock };')(FD);
  h.td.useStamps = true;
  return { h, set: v => { t = v; }, get: () => t, skew };
}
// a trip: sent at true time s, travels `up` ms, the server answers with ITS time (= true time) and the answer takes `down` ms
const trip = (P, s, up, down) => { P.set(s); const sentLocal = s + P.skew; P.set(s + up + down); P.h.learn({ serverNow: s + up }, sentLocal, P.get() + P.skew); };
const T0 = 1700000000000;
for (const skew of [0, 7000, -4000, 123456789]) {
  const P = phone(skew);
  trip(P, T0, 60, 40);                                   // one good trip (rtt 100)
  P.set(T0 + 1000); let err = P.h.clock() - P.get(); ok(Math.abs(err) <= 25, 'skew ' + skew + ' ms: after one good trip the phone reads the server clock within 25 ms (asymmetric 60/40)', err);
  // 12 seconds of slow, lopsided trips (rtt 300 to 900): the good reading is kept, nothing drifts
  for (let s = T0 + 1200; s < T0 + 12000; s += 500) trip(P, s, 100 + (s % 7) * 100, 200 + (s % 5) * 80);
  P.set(T0 + 12100); err = P.h.clock() - P.get(); ok(Math.abs(err) <= 150, 'skew ' + skew + ' ms: after a long bad spell it is still right to within 150 ms', err);
  // once the good trip is older than 15 seconds the best of the recent ones is used: still bounded by half of THAT trip
  for (let s = T0 + 12200; s < T0 + 30000; s += 400) trip(P, s, 90, 70);
  P.set(T0 + 30100); err = P.h.clock() - P.get(); ok(Math.abs(err) <= 20, 'skew ' + skew + ' ms: a later spell of good trips is used (error ' + Math.round(err) + ' ms)', err);
}
// two phones with different skews read the same instant
const a = phone(7000), b = phone(-4000); trip(a, T0, 80, 80); trip(b, T0, 150, 150); a.set(T0 + 5000); b.set(T0 + 5000);
ok(Math.abs(a.h.clock() - b.h.clock()) < 10, 'a phone 7 s fast and a phone 4 s slow show the same instant of the round (to within 10 ms)', a.h.clock() - b.h.clock());
console.log('PASS: Tap Duel clock (' + n + ' checks)');
