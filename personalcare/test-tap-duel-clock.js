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


// ---- the same numbers on both phones at the same time ----
const snapSrc = cut('var TD_SHOW_MS = 120;', 'async function tdSyncOnce(){');
function shownPhone() { return new Function('var _td = { hist: [] };\n' + snapSrc + '\nreturn { td: _td, snap: tdSnap, pick: tdPickSnap, SHOW: TD_SHOW_MS };')(); }
const SERVER_T0 = 1700000000000, aOf = t => Math.max(0, Math.floor((t - SERVER_T0) / 125)), bOf = t => Math.max(0, Math.floor((t - SERVER_T0) / 200));   // A taps 8 a second, B 5 a second
// the server pushes a line for every change, to both players, stamped with its own time; phone A hears it after latA ms, phone B after latB ms
const events = []; for (let t = SERVER_T0; t <= SERVER_T0 + 10000; t++) if (aOf(t) !== aOf(t - 1) || bOf(t) !== bOf(t - 1)) events.push(t);
function run(latA, latB) {
  const PA = shownPhone(), PB = shownPhone(); let ia = 0, ib = 0; const rows = [];
  for (let t = SERVER_T0 + 300; t <= SERVER_T0 + 10000; t += 37) {   // a frame at every server instant t (both phones read the same instant through the shared clock)
    const la = typeof latA === 'function' ? latA : () => latA, lb = typeof latB === 'function' ? latB : () => latB;
    // deliver every line that has arrived by t
    const arrivedA = []; for (const e of events) if (e + la(e) <= t) arrivedA.push(e); const arrivedB = []; for (const e of events) if (e + lb(e) <= t) arrivedB.push(e);
    PA.td.hist.length = 0; PB.td.hist.length = 0;
    for (const e of arrivedA.sort((x, y) => x - y)) PA.snap(e, aOf(e), bOf(e));   // A: me = A's count, opp = B's
    for (const e of arrivedB.sort((x, y) => x - y)) PB.snap(e, bOf(e), aOf(e));   // B: me = B's count, opp = A's
    const da = PA.pick(t - PA.SHOW), db = PB.pick(t - PB.SHOW); rows.push({ t, a: [da.me, da.opp], b: [db.opp, db.me] });
  }
  return rows;
}
let rows = run(40, 95);
ok(rows.every(r => r.a[0] === r.b[0] && r.a[1] === r.b[1]), 'with 40 ms and 95 ms of latency both phones show EXACTLY the same two numbers at every instant', rows.filter(r => r.a[0] !== r.b[0] || r.a[1] !== r.b[1]).slice(0, 3));
ok(rows.some(r => r.a[0] > 10), 'and the numbers really run', rows[rows.length - 1]);
// a bad spell on one phone (its lines arrive 400 ms late for a second): it is briefly behind, never ahead, and catches up to the same numbers
rows = run(40, e => (e > SERVER_T0 + 4000 && e < SERVER_T0 + 5000) ? 400 : 95);
const ahead = rows.filter(r => r.b[0] > r.a[0] || r.b[1] > r.a[1]), behind = rows.filter(r => r.b[0] < r.a[0] || r.b[1] < r.a[1]);
ok(ahead.length === 0 && behind.length > 0 && behind.length < 40, 'a late spell on one phone: it is only ever BEHIND the other for a moment, never ahead', [ahead.length, behind.length]);
ok(rows.slice(-20).every(r => r.a[0] === r.b[0] && r.a[1] === r.b[1]), 'and it is back on the same numbers afterwards');
// counts never go backwards on screen
let mono = true; for (let i = 1; i < rows.length; i++) if (rows[i].a[0] < rows[i - 1].a[0] || rows[i].a[1] < rows[i - 1].a[1] || rows[i].b[0] < rows[i - 1].b[0] || rows[i].b[1] < rows[i - 1].b[1]) mono = false;
ok(mono, 'a number on screen never goes down');
console.log('PASS: Tap Duel clock (' + n + ' checks)');
