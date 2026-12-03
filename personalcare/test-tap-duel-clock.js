'use strict';
// Tap Duel on the phone: the end of the round is worked out from the server's "time left" and the time the answer was MADE. A slow answer must never leave an older answer's
// time in use (the owner's phone said "Time!" in the middle of the round, switched the button off and the opponent kept tapping alone).
// The real tdSyncOnce() from the app source runs here against a scripted server and a scripted clock.
const fs = require('node:fs'), assert = require('node:assert/strict');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x) : '')); };
const src = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); assert.ok(i > 0 && j > i, 'markers ' + a); return src.slice(i, j); };
const tdVar = cut('var _td = {', 'var _tdFabState'), sync = cut('function tdEvery(){', '// The server restarted, or the round is long gone');
// the round: the server says (at each answer) how much is left; the real end is at E on the SERVER's clock, which equals the phone's clock here (no skew)
const E = 1000000 + 4000 + 30000, START = 1000000;
function play(trips) {   // trips: [ [clock when sent, one-way up, one-way down], ... ]
  let clock = 0; const applied = [];
  const sandbox = new Function('post', 'tdApply', 'tdGone', 'Date', 'setTimeout', 'clearTimeout', tdVar + '\n' + sync + '\n_td.polling = true; _td.seat = "s"; _td.phase = "live"; return { td: _td, once: tdSyncOnce };');
  const fakeDate = { now: () => clock };
  let pending = null;
  const post = async () => { const t = pending; return { status: 'success', phase: 'live', seconds: 30, left: E - (t.sentAt + t.up), startIn: 0 }; };
  const h = sandbox(post, (v, got) => applied.push([v, got, h.td.ref, h.td.bestRtt]), () => {}, fakeDate, () => 0, () => {});
  return { h, run: async () => { for (const [sentAt, up, down] of trips) { clock = sentAt; pending = { sentAt, up }; const p = h.once(); clock = sentAt + up + down; await p; applied[applied.length - 1].push(sentAt); } return applied; } };
}
(async () => {
  // a good trip first (80 ms), then a spell of slow trips (350 - 500 ms, one-way each way about half) for the next 12 seconds
  const trips = [[START - 3500, 40, 40]]; for (let t = START + 500; t < START + 12000; t += 700) trips.push([t, 150 + (t % 3) * 40, 150 + (t % 5) * 20]);
  const g = play(trips), applied = await g.run();
  ok(applied.length === trips.length, 'every answer was used', applied.length);
  const bad = applied.slice(1).filter(a => { const got = a[1], ref = a[2]; return got - ref > 400; });
  ok(bad.length === 0, 'after a slow trip the time the answer was made is NOT an old one (always within 400 ms of its arrival)', bad.map(a => a[1] - a[2]));
  // what the phone concludes the end is, at every answer, against the true end (E): never earlier than the truth by more than the trip error, never late by a second
  const errs = applied.map(a => { const endAt = a[2] + a[0].left; return endAt - E; });
  ok(errs.every(e => e > -300 && e < 700), 'the end of the round worked out at every answer is within a fraction of a second of the real end', errs);
  // before the fix the end moved earlier by the time since the last good answer: this is what the old rule would have said
  const old = (() => { let ref = 0, best = 1e9; return applied.map(a => { const sentAt = a[4], got = a[1], rtt = got - sentAt; if (rtt <= best * 1.6 + 30) { ref = got - rtt / 2; best = Math.min(best, rtt); } return ref + a[0].left - E; }); })();
  ok(Math.min(...old) < -5000, 'the old rule would have ended the round more than 5 seconds early (this test reproduces the owner\'s phone)', Math.min(...old));
  console.log('PASS: Tap Duel clock (' + n + ' checks)');
})().catch(e => { console.error(e); process.exit(1); });
