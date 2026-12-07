'use strict';
// TAP DUEL COUNTING: the numbers the phones show are the taps made up to a moment ago BY THE TIME ON EACH TAP, not by when they reached the server. A player whose taps arrive late
// (slow network) is no longer shown as behind and then jump ahead at the end: once the late taps arrive, the count for every earlier moment includes them, and the count at the end of the round
// is exactly the result.
//   node test-tap-duel-asof.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-asof-')), PORT = 5800 + Math.floor(Math.random() * 90), KEY = 'duel-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_COUNTDOWN_MS: '1500' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { pin: '123456', referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 100000, note: 'test' }, null, true); return { tok: su.j.token, uid: su.j.uid }; }
const wallet = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
// a phone: its own clock is wrong by `skew` ms; it learns the server's clock the way the app does (the shortest trip's reading)
function phone(m, skew) {
  const p = { m, skew, off: 0, best: 1e9, stamps: [], ack: 0, seat: null, view: null };
  p.local = () => Date.now() + skew;
  p.srv = () => p.local() + p.off;     // the phone's reading of the server's clock
  p.sync = async (extra) => { const sent = p.local(); const body = Object.assign({ seat: p.seat, taps: p.stamps.length }, extra || {}); const r = await J('POST', '/duel/sync', body, m.tok); const got = p.local(); const rtt = got - sent;
    if (r.j && typeof r.j.serverNow === 'number' && rtt <= p.best) { p.best = rtt; p.off = r.j.serverNow + rtt / 2 - got; } if (r.j && typeof r.j.ack === 'number') p.ack = r.j.ack; p.view = r.j; return r.j; };
  p.send = (fin) => p.sync({ stamps: p.stamps.slice(p.ack, p.ack + 240), from: p.ack, total: p.stamps.length, fin: !!fin });
  return p;
}
async function until(p, phase, ms) { const t0 = Date.now(); let v; while (Date.now() - t0 < (ms || 15000)) { v = await p.sync(); if (v && v.phase === phase) return v; await sleep(40); } throw new Error('never reached ' + phase + ' (' + (v && v.phase) + ')'); }

(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  const A = await member(), B = await member();
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000], seconds: [3, 5], feePct: 10, maxTps: 12, needsDeposit: false }, null, true)).s, 200, 'the owner turns Tap Duel on');
  const v = (await J('GET', '/duel/config', undefined, A.tok)).j.v, pa = phone(A, 0), pb = phone(B, 0);
  let r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, A.tok); pa.seat = r.j.seat;
  r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, B.tok); pb.seat = r.j.seat; eq(r.j.phase, 'countdown', 'paired');
  for (let i = 0; i < 6; i++) { await pa.sync(); await pb.sync(); await sleep(60); }
  const start = pa.view.startAt, end = pa.view.endAt;
  while (pa.srv() < start) await sleep(10);
  // A is on a good network: taps 7 a second and sends as it goes. B is on a bad one: taps 6 a second but nothing reaches the server until 2 seconds into the round, and the rest only after the end
  const t0 = Date.now(); let nextA = 0, nextB = 0, deliveredMid = false, midView = null, mid = null;
  while (pa.srv() <= end) {
    const el = Date.now() - t0;
    if (el >= nextA && pa.srv() <= end) { pa.stamps.push(Math.round(pa.srv())); nextA += 1000 / 7; }
    if (el >= nextB && pb.srv() <= end) { pb.stamps.push(Math.round(pb.srv())); nextB += 1000 / 6; }
    if (el % 150 < 12) await pa.send(false);
    if (!deliveredMid && pb.srv() >= start + 2000) { deliveredMid = true; mid = pb.stamps.slice(); await pb.send(false); await sleep(20); midView = await pa.send(false); }
    await sleep(8);
  }
  ok(!!midView && typeof midView.asOf === 'number' && typeof midView.aMe === 'number' && typeof midView.aOpp === 'number', 'the answer carries the counts as of a moment ago', midView);
  ok(midView.asOf <= midView.serverNow - 100 && midView.asOf >= start, 'the moment is a little before now', [midView.serverNow - midView.asOf]);
  // the late taps are in the number for the earlier moment they were made, although they arrived later
  const want = mid.filter(t => t <= midView.asOf).length;
  eq(midView.aOpp, want, 'B\'s taps that arrived late are counted at the moment they were made (' + want + ' taps up to then)');
  ok(midView.aOpp > 5, 'and that is a real number of taps, not nothing', midView.aOpp);
  // after the end: A has already had its full round on screen; B's last taps now arrive
  await pb.send(true); await pa.send(true);
  const fin = await until(pa, 'done', 8000);
  const total = pa.stamps.length;
  const resA = fin.myTaps, resB = fin.oppTaps;
  eq(resB, pb.stamps.length, 'the final count for the slow player is everything that was tapped inside the round'); eq(resA, total, 'and for the fast player too');
  // arrival counts still there for older phones
  ok(typeof midView.myTaps === 'number' && typeof midView.oppTaps === 'number', 'older phones still get the arrival counts', midView);
  console.log('PASS: Tap Duel counts by tap time (' + n + ' checks)'); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
