'use strict';
// TAP DUEL, real-time and fair (the real server, short waits): one shared clock (every answer carries the server's time and the round's absolute start / end), taps STAMPED
// by the phone in server time and counted only inside the round (nothing before GO, nothing after the end, nothing from the future, nothing twice), the round settled
// the moment both phones say they have sent everything, and the other player's count pushed on a live stream. A phone whose own clock is 7 seconds wrong plays exactly like
// one whose clock is right.
//   node test-tap-duel-live.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-live-')), PORT = 5300 + Math.floor(Math.random() * 90), KEY = 'duel-admin-key-1234567890';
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
  const A = await member(), B = await member(), C = await member();
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000], seconds: [3, 5], feePct: 10, maxTps: 12, needsDeposit: false }, null, true)).s, 200, 'the owner turns Tap Duel on');
  const v = (await J('GET', '/duel/config', undefined, A.tok)).j.v;
  const pa = phone(A, 7000), pb = phone(B, -4000);   // one phone 7 seconds fast, the other 4 seconds slow
  let r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, A.tok); pa.seat = r.j.seat; ok(typeof r.j.serverNow === 'number', 'the server tells its time in every answer');
  r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, B.tok); pb.seat = r.j.seat; eq(r.j.phase, 'countdown', 'paired');
  ok(typeof r.j.startAt === 'number' && typeof r.j.endAt === 'number' && r.j.endAt - r.j.startAt === 3000, 'the round has an absolute start and end, 3 seconds apart');
  // learn the clock during the countdown: both phones then agree on the server's time
  for (let i = 0; i < 6; i++) { await pa.sync(); await pb.sync(); await sleep(60); }
  const probe = (await J('POST', '/duel/sync', { seat: pa.seat, taps: 0 }, A.tok)).j.serverNow;
  ok(Math.abs(pa.srv() - probe) < 60 && Math.abs(pb.srv() - probe) < 60, 'phones 7 s fast and 4 s slow read the server\'s clock to within 60 ms', [pa.srv() - probe, pb.srv() - probe]);
  const start = pa.view.startAt, end = pa.view.endAt;
  // B listens to the live stream from before GO
  const streamed = []; const ac = new AbortController();
  const sres = await fetch(base + '/duel/stream?seat=' + pb.seat, { headers: { authorization: 'Bearer ' + B.tok }, signal: ac.signal });
  ok(sres.ok && /ndjson/.test(sres.headers.get('content-type')), 'the live stream opens', sres.status); ok(/no-transform/.test(sres.headers.get('cache-control')) && sres.headers.get('x-accel-buffering') === 'no', 'and is not buffered on the way');
  (async () => { const rd = sres.body.getReader(), dec = new TextDecoder(); let buf = ''; try { for (;;) { const x = await rd.read(); if (x.done) break; buf += dec.decode(x.value, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line) streamed.push(Object.assign({ at: Date.now() }, JSON.parse(line))); } } } catch (_) {} })();

  // GO: A taps 8 times a second all through the round, B 5 times a second; both also send junk: stamps before GO, after the end, and from the future
  while (pa.srv() < start) await sleep(10);
  const t0 = Date.now(), stampsA = [], stampsB = [];
  const junk = [start - 500, start - 1, end + 1, end + 400, pa.srv() + 60000];
  let nextA = 0, nextB = 0, sentFin = 0;
  while (pa.srv() <= end) {
    const el = Date.now() - t0;
    if (el >= nextA && pa.srv() <= end) { pa.stamps.push(Math.round(pa.srv())); nextA += 1000 / 8; }
    if (el >= nextB && pb.srv() <= end) { pb.stamps.push(Math.round(pb.srv())); nextB += 1000 / 5; }
    if (el > 600 * (sentFin ? 2 : 1) && sentFin < 3) { sentFin = (sentFin || 0) + 1; await pa.send(false); await pb.send(false); }
    await sleep(8);
  }
  const A_tapsInWindow = pa.stamps.length, B_tapsInWindow = pb.stamps.length;
  pa.stamps.push(...junk);   // junk is appended AFTER the real taps: it must not count
  await sleep(100);
  await sleep(0);
  const tFin = Date.now(); await Promise.all([pa.send(true), pb.send(true)]);
  r = await until(pa, 'done', 6000); const doneAt = Date.now();
  const rb = await until(pb, 'done', 6000);
  ok(doneAt - tFin < 600, 'both phones said they were finished: the round was settled at once, not after the longest wait', doneAt - tFin);
  eq(r.myTaps, A_tapsInWindow, 'A: every stamped tap inside the round counted, none of the 5 junk stamps (before GO, after the end, from the future)');
  eq(r.oppTaps, B_tapsInWindow, 'and A sees B\'s count');
  eq(rb.myTaps, B_tapsInWindow, 'B: the same count');
  ok(r.myTaps > r.oppTaps && r.result === 'win' && rb.result === 'lose', 'more taps wins', [r.myTaps, r.oppTaps]);
  // the same batch sent again counts nothing more
  const before = r.myTaps; await J('POST', '/duel/sync', { seat: pa.seat, taps: 999, stamps: pa.stamps.slice(0, 10), from: 0, total: pa.stamps.length, fin: true }, A.tok); r = await pa.sync(); eq(r.myTaps, before, 'a batch sent again changes nothing');
  await sleep(200); ac.abort();
  const opp = streamed.filter(x => x.t === 'opp'); ok(opp.length >= 2, 'the other player\'s count was pushed on the stream as it changed', streamed.length);
  ok(opp.every((x, i) => i === 0 || x.oppTaps >= opp[i - 1].oppTaps), 'and never goes backwards'); ok(streamed.some(x => x.t === 'done'), 'the end of the round was pushed too');
  ok(streamed.every(x => typeof x.serverNow === 'number'), 'every line carries the server\'s time');

  // ---- an older phone (no stamps, a running total) still plays; the wait for the last taps is the longer one ----
  r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, A.tok); const sa2 = r.j.seat; r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, C.tok); const sc2 = r.j.seat;
  const L = { m: C }; const t1 = Date.now(); let lv;
  while (true) { lv = (await J('POST', '/duel/sync', { seat: sc2, taps: Math.min(30, Math.floor((Date.now() - t1) / 120)) }, C.tok)).j; await J('POST', '/duel/sync', { seat: sa2, taps: 0 }, A.tok); if (lv.phase === 'done') break; if (Date.now() - t1 > 12000) throw new Error('legacy round never finished'); await sleep(80); }
  ok(['win', 'lose', 'draw'].includes(lv.result), 'a phone without stamps finishes its round normally', lv.result);
  // ---- matching: same stake + same length are matched even if the pair was missed at the moment of joining; different ones are told; a closed phone is never matched ----
  const D = await member(), E = await member(), F = await member();
  r = await J('POST', '/duel/join', { tier: 1, seconds: 5, v }, D.tok); const sd = r.j.seat; eq(r.j.phase, 'searching', 'D waits');
  r = await J('POST', '/duel/join', { tier: 1, seconds: 3, v }, E.tok); const se = r.j.seat; eq(r.j.phase, 'searching', 'E (same stake, other length) waits too');
  ok(r.j.online === 2 && r.j.same === 0 && r.j.others === 1, 'E is told: 2 waiting, none for the same game, 1 for another', [r.j.online, r.j.same, r.j.others]);
  // F joins the same game as D but D's phone is closed (never asks again): no match with a ghost; F is told nobody is there; D coming back is matched at once by the 0.5 s tick
  await sleep(1800);
  r = await J('POST', '/duel/join', { tier: 1, seconds: 5, v }, F.tok); const sf = r.j.seat; eq(r.j.phase, 'searching', 'F is NOT matched with D whose phone has been silent (1.5 s in the test, 6 s for real)');
  r = await J('POST', '/duel/sync', { seat: sd, taps: 0 }, D.tok); ok(r.j.phase === 'searching' || r.j.phase === 'countdown', 'D asks again', r.j.phase);
  let got = null; for (let i = 0; i < 20 && !got; i++) { await J('POST', '/duel/sync', { seat: sf, taps: 0 }, F.tok); const x = (await J('POST', '/duel/sync', { seat: sd, taps: 0 }, D.tok)).j; if (x.phase === 'countdown') got = x; await sleep(150); }
  ok(got, 'now both phones are alive and they are matched without anyone pressing anything'); await J('POST', '/duel/cancel', { seat: se }, E.tok);
  // ---- speed: a round is never cut by the general 20-a-second limit: 200 syncs in about a second all get an answer, and the stream's pushes are 1 ms apart at most ----
  { const G = await member(), H = await member(); r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, G.tok); const sg = r.j.seat; r = await J('POST', '/duel/join', { tier: 0, seconds: 3, v }, H.tok);
    const codes = await Promise.all(Array.from({ length: 200 }, () => J('POST', '/duel/sync', { seat: sg, taps: 0 }, G.tok).then(x => x.s)));
    ok(codes.every(c => c === 200), 'a phone can call sync 200 times in a second without being told to slow down', codes.filter(c => c !== 200).length);
    ok(/PUSH_MS = 1;/.test(fs.readFileSync(__dirname + '/tapduel.js', 'utf8')), 'the other player\'s count is pushed every 1 ms at most'); }
  ok(!/Tap Duel (settle|recovery)[^\n]*(Error|failed)/i.test(out), 'no errors in the server log', out.slice(-300));
  child.kill('SIGKILL');
  console.log('PASS: Tap Duel live and fair (' + n + ' checks)'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1200)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
