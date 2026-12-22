'use strict';
process.env.TAPDUEL_REFERRAL_OPTIONAL = '1';
// TAP DUEL OVER WEBSOCKETS on the real server: a phone logs in with its first message, a wrong token is refused, a full round is played with both players only on WebSockets (taps in, both counts
// pushed out, the result and the payout the same as over HTTP), a seat that is not yours is "gone", the old HTTP sync still works at the same time, and a flood of messages is slowed down.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict'), WebSocket = require('ws');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-ws-')), PORT = 22000 + Math.floor(Math.random() * 90), KEY = 'ws-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined || m === 'GET' ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 100000, note: 't' }, null, true); return { tok: su.j.token, uid: su.j.uid }; }
// a phone on a WebSocket: call(body) sends a sync and waits for its answer; every push is collected
function phone(tok, wrong) {
  return new Promise((res, rej) => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/duel/ws'), pend = new Map(), pushes = []; let k = 0, hi = false, closed = null;
    const api = { ws, pushes, get closed() { return closed; }, call: body => new Promise((r, j) => { const id = ++k; pend.set(id, r); ws.send(JSON.stringify(Object.assign({ t: 'sync', n: id }, body))); setTimeout(() => { if (pend.delete(id)) j(new Error('no answer')); }, 5000); }) };
    ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', token: wrong ? 'not-a-real-token-1234567890' : tok })));
    ws.on('message', raw => { const m = JSON.parse(raw); if (m.t === 'hi') { hi = true; res(api); } else if ((m.t === 'view' || m.t === 'gone') && pend.has(m.n)) { const f = pend.get(m.n); pend.delete(m.n); f(m); } else pushes.push(m); });
    ws.on('close', c => { closed = c; if (!hi) res(api); });
    ws.on('error', () => {});
  });
}
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(150); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  const A = await member(), B = await member(), C = await member();
  // 0) a page of another website may not open the socket; this host's own page may
  const evil = await new Promise(res => { const w = new WebSocket('ws://127.0.0.1:' + PORT + '/duel/ws', { headers: { Origin: 'https://evil.example.com' } }); w.on('unexpected-response', (rq, rs) => res(rs.statusCode)); w.on('open', () => res('open')); w.on('error', () => {}); setTimeout(() => res('none'), 3000); });
  eq(evil, 403, 'a socket opened from another website is refused');
  const own = await new Promise(res => { const w = new WebSocket('ws://127.0.0.1:' + PORT + '/duel/ws', { headers: { Origin: 'http://127.0.0.1:' + PORT } }); w.on('open', () => { w.close(); res('open'); }); w.on('unexpected-response', (rq, rs) => res(rs.statusCode)); w.on('error', () => {}); setTimeout(() => res('none'), 3000); });
  eq(own, 'open', 'and one from this host\'s own page is accepted');
  // 1) login: the first message; a wrong token is refused and the socket is closed
  const bad = await phone('x', true); await sleep(300); eq(bad.closed, 4401, 'a wrong token is refused and the connection is closed');
  const wa = await phone(A.tok), wb = await phone(B.tok); ok(wa.ws.readyState === 1 && wb.ws.readyState === 1, 'two phones are logged in over WebSockets');
  // 2) join over HTTP (as the app does), then the whole round over WebSockets
  const cfg = (await J('GET', '/duel/config', undefined, A.tok)).j, secs = cfg.lengths[0];
  let r = await J('POST', '/duel/join', { tier: 0, seconds: secs, v: cfg.v }, A.tok); const sa = r.j.seat; r = await J('POST', '/duel/join', { tier: 0, seconds: secs, v: cfg.v }, B.tok); const sb = r.j.seat;
  let va = await wa.call({ seat: sa, taps: 0 }); ok(va.t === 'view' && va.seat === sa && typeof va.serverNow === 'number', 'a sync over the WebSocket is answered with the same picture as HTTP', va);
  let vb = await wb.call({ seat: sb, taps: 0 });
  const wait = async (w, seat, ph) => { for (let i = 0; i < 100; i++) { const v = await w.call({ seat, taps: 0 }); if (v.phase === ph) return v; await sleep(120); } throw new Error('never ' + ph); };
  va = await wait(wa, sa, 'live'); vb = await wait(wb, sb, 'live');
  const t0 = Date.now(); let stA = [], stB = [], ackA = 0, ackB = 0, offA = va.serverNow - Date.now();
  while (Date.now() < va.serverNow - offA + 0 && false) {}
  const endAt = Date.now() + va.left;
  while (Date.now() < endAt - 150) {
    const sNow = Date.now() + offA;
    for (let i = 0; i < 2; i++) stA.push(sNow - i * 45); stB.push(sNow);
    const [x, y] = await Promise.all([wa.call({ seat: sa, taps: stA.length, stamps: stA.slice(ackA), from: ackA, total: stA.length }), wb.call({ seat: sb, taps: stB.length, stamps: stB.slice(ackB), from: ackB, total: stB.length })]);
    if (typeof x.ack === 'number') ackA = x.ack; if (typeof y.ack === 'number') ackB = y.ack; await sleep(130);
  }
  ok(wa.pushes.some(m => m.t === 'opp' && m.oppTaps > 0) && wb.pushes.some(m => m.t === 'opp' && m.oppTaps > 0), 'the other player\'s count is pushed down the WebSocket', wa.pushes.slice(0, 2));
  await sleep(Math.max(0, endAt - Date.now()) + 150);
  const fa = await wa.call({ seat: sa, taps: stA.length, stamps: stA.slice(ackA), from: ackA, total: stA.length, fin: true }), fb = await wb.call({ seat: sb, taps: stB.length, stamps: stB.slice(ackB), from: ackB, total: stB.length, fin: true });
  const da = await wait(wa, sa, 'done'), db = await wait(wb, sb, 'done'); eq([da.result, db.result].sort(), ['lose', 'win'], 'the round ends with one winner and one loser');
  ok(da.myTaps > db.myTaps ? da.result === 'win' : db.result === 'win', 'the one with more taps won', [da.myTaps, db.myTaps]);
  ok(wa.pushes.some(m => m.t === 'done') && wb.pushes.some(m => m.t === 'done'), 'both phones were told the round is over');
  const win = da.result === 'win' ? da : db; ok(win.walletBalance > 100000 - 2500 - 0, 'the winner was paid', win.walletBalance);
  // 3) a seat that is not yours is gone; the HTTP way still works for the same seat
  const wc = await phone(C.tok); const g = await wc.call({ seat: sa, taps: 0 }); eq(g.t, 'gone', 'someone else\'s seat is "gone"');
  r = await J('POST', '/duel/sync', { seat: sa, taps: 0 }, A.tok); ok(r.s === 200 && r.j.phase === 'done', 'the HTTP sync still answers for the same round', r.j);
  // 4) a flood is slowed down, not allowed to run the server
  let slow = 0; wc.ws.on('message', raw => { const m = JSON.parse(raw); if (m.t === 'err' && m.code === 'SLOW') slow++; });
  for (let i = 0; i < 600; i++) wc.ws.send(JSON.stringify({ t: 'ping', n: i })); await sleep(800); ok(slow > 0, 'a flood of messages is answered with SLOW', slow);
  // 4b) one member cannot hold more than 6 sockets: the oldest are closed
  const many = []; for (let i = 0; i < 9; i++) many.push(await phone(C.tok)); await sleep(500);
  eq(many.filter(w => w.ws.readyState === 1).length, 6, 'a member keeps at most 6 sockets open (the oldest are closed)');
  many.forEach(w => { try { w.ws.close(); } catch (_) {} });
  // 5) the connection survives and the server is still healthy
  eq((await fetch(base + '/health')).ok, true, 'the server is healthy after all that');
  console.log('PASS: Tap Duel over WebSockets (' + n + ' checks)'); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
