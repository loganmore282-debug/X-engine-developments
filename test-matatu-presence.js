'use strict';
// MATATU connection rules on the real server (own database, child process, FAST mode, short limits).   node test-matatu-presence.js
//   1. BOTH phones silent longer than the limit      -> the game is ABANDONED: both entry fees back, no winner (result "draw", why "abandoned"), no ranks.
//   2. ONE phone silent longer than the limit        -> that player LOSES (why "disconnected"); the other takes the whole pot.
//   3. A player QUITS (POST /duel/quit, or {t:'quit'} on the WebSocket) -> loses at once (why "quit"); once, idempotent.
//   plus: the view fields oppWeak / graceMs, a reconnect before the limit, what counts as a sign of life (HTTP, WebSocket messages, protocol pongs), races between the rules
//   (quit vs the disconnect rule, quit twice, quit while the other is cut off, both cut off), a server that pauses, a restart mid-game, the admin setting and records,
//   and the money after every one of them: the winner is paid once, an abandoned game refunds each side once, money in = money out.
// A "phone" here is a member who calls /duel/sync now and then. Silence is simulated by simply NOT calling it (an observer must not sync the silent phone: that would be a sign of life).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-pres-')), PORT = 5400 + Math.floor(Math.random() * 90), KEY = 'matatu-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '', child = null;
function boot() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1' }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
}
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
async function up() { for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start'); }
const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const reg = await J('POST', '/register', { pin: '123456', referralCode: '' }, su.j.token); ok(reg.s === 200, 'registered', reg.j);
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid };
}
const wallet = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
const cfg = async m => (await J('GET', '/duel/config', undefined, m.tok)).j;
const sync = (m, seat) => J('POST', '/duel/sync', { seat }, m.tok);
const quit = (m, seat) => J('POST', '/duel/quit', { seat }, m.tok);
const adminList = async () => (await J('GET', '/admin/tapduel', undefined, null, true)).j;
const txOf = async (m, type) => ((await J('GET', '/transactions', undefined, m.tok)).j.transactions || []).filter(t => t.type === type);
const STAKE = 5000, POT = 10000, TIER = 1;                // SAVE.stakes = [2000, 5000, 20000]
const SAVE = { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 90, maxTimeouts: 10, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 10, pairLimit: 50, disconnectSecs: 2 };
const setLimit = async secs => { const r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { disconnectSecs: secs }), null, true); eq(r.s, 200, 'saved the limit ' + secs); };

// Two fresh phones in one game. keep.A / keep.B switch their "polling" on and off; last.A / last.B hold the latest picture each polling phone saw.
async function pair(startAlive) {
  const A = await member(100000), B = await member(100000), c = await cfg(A);
  const a0 = await wallet(A), b0 = await wallet(B);
  const ja = await J('POST', '/duel/join', { tier: TIER, v: c.v }, A.tok), jb = await J('POST', '/duel/join', { tier: TIER, v: c.v }, B.tok);
  eq([ja.s, jb.s], [200, 200], 'both joined');
  const P = { A, B, sa: ja.j.seat, sb: jb.j.seat, a0, b0, keep: { A: true, B: true }, last: {}, stopped: false };
  P.timer = setInterval(() => { for (const k of ['A', 'B']) if (P.keep[k] && !P.stopped) sync(P[k], P[k === 'A' ? 'sa' : 'sb']).then(r => { if (r.j) P.last[k] = r.j; }).catch(() => {}); }, 100);
  P.stop = () => { P.stopped = true; clearInterval(P.timer); };
  // wait until the cards are on the table (both phones are polling meanwhile)
  const t0 = Date.now(); for (;;) { await sleep(60); const l = P.last.A; if (l && l.phase === 'playing' && l.dealIn === 0) break; if (Date.now() - t0 > 10000) throw new Error('the game did not start'); }
  const live = (await adminList()).live; P.gid = live.length ? live[0].id : null; ok(P.gid, 'the owner sees the game live');
  P.keep.A = P.keep.B = startAlive !== false;
  return P;
}
// the finished record of a game, found without syncing any phone
async function finished(gid, ms) {
  const t0 = Date.now(); for (;;) { const d = ((await adminList()).duels || []).find(x => x.id === gid); if (d) return d; if (Date.now() - t0 > (ms || 15000)) throw new Error('the game never finished: ' + gid + '\n' + out.split('\n').slice(-12).join('\n')); await sleep(150); }
}
async function views(P) { return { a: (await sync(P.A, P.sa)).j, b: (await sync(P.B, P.sb)).j }; }
// the same, but after both pictures say "done" (the payment is written just after the game ends; this machine may be busy)
async function doneViews(P) { let v; for (let i = 0; i < 100; i++) { v = await views(P); if (v.a.phase === 'done' && v.b.phase === 'done') return v; await sleep(100); } return v; }
// the invariants after ANY ending that had a winner: loser -stake, winner +stake, one payment of the whole pot, nothing else moved
async function checkWin(P, winner, why) {
  const L = winner === 'A' ? 'B' : 'A', v = await doneViews(P), w = winner === 'A' ? v.a : v.b, l = winner === 'A' ? v.b : v.a;
  eq([w.phase, w.result, w.why, w.payout], ['done', 'win', why, POT], 'the winner sees a win (' + why + ') and the whole pot');
  eq([l.phase, l.result, l.why, l.payout], ['done', 'lose', why, 0], 'the loser sees a loss (' + why + ')');
  eq([await wallet(P[winner]), await wallet(P[L])], [P[winner === 'A' ? 'a0' : 'b0'] + STAKE, P[L === 'A' ? 'a0' : 'b0'] - STAKE], 'winner +5,000, loser -5,000');
  eq((await txOf(P[winner], 'tapduel_win')).length, 1, 'the whole pot was paid exactly once'); eq((await txOf(P[L], 'tapduel_win')).length, 0, 'nothing paid to the loser');
  eq((await txOf(P.A, 'tapduel_refund')).length + (await txOf(P.B, 'tapduel_refund')).length, 0, 'no refund on a decided game');
  eq(await wallet(P.A) + await wallet(P.B), P.a0 + P.b0, 'money in = money out');
}
async function checkRefund(P) {
  const v = await doneViews(P);
  for (const x of [v.a, v.b]) eq([x.phase, x.result, x.why, x.payout, x.net], ['done', 'draw', 'abandoned', STAKE, 0], 'an abandoned game reads as a refunded draw');
  eq([await wallet(P.A), await wallet(P.B)], [P.a0, P.b0], 'both entry fees are back');
  eq([(await txOf(P.A, 'tapduel_refund')).length, (await txOf(P.B, 'tapduel_refund')).length], [1, 1], 'each side was refunded exactly once');
  eq((await txOf(P.A, 'tapduel_win')).length + (await txOf(P.B, 'tapduel_win')).length, 0, 'nobody was paid a win');
}
const WS = require('ws');
function phoneWs(m) {
  return new Promise((res, rej) => {
    const ws = new WS('ws://127.0.0.1:' + PORT + '/duel/ws'), st = { ws, msgs: [], n: 0 };
    ws.on('message', d => { try { const j = JSON.parse(d); st.msgs.push(j); if (j.t === 'hi' && !st.ready) { st.ready = true; res(st); } } catch (_) {} });
    ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', token: m.tok }))); ws.on('error', rej);
    st.call = (o, ms) => new Promise(r => { const id = ++st.n, t0 = Date.now(); ws.send(JSON.stringify(Object.assign({ n: id }, o))); const iv = setInterval(() => { const f = st.msgs.find(x => x.n === id); if (f || Date.now() - t0 > (ms || 3000)) { clearInterval(iv); r(f || null); } }, 25); });
  });
}

(async () => {
  boot(); await up(); await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);

  // ===== the owner's setting =====
  let r = await J('GET', '/admin/tapduel', undefined, null, true); eq(r.j.rules.disconnectSecs, 10, 'the limit is 10 seconds until the owner changes it');
  for (const bad of [0, -1, 61, 1.5, 'x', null]) { r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { disconnectSecs: bad }), null, true); ok(r.s === 400, 'refused limit ' + JSON.stringify(bad), r.s); }
  eq((await J('POST', '/admin/tapduel/save', SAVE, (await member(0)).tok)).s, 401, 'a member cannot save');
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { disconnectSecs: undefined }), null, true); eq(r.s, 200, 'an old admin page that does not send the field still saves (10)');
  eq((await adminList()).rules.disconnectSecs, 10, 'and the limit is 10');
  await setLimit(2); eq((await adminList()).rules.disconnectSecs, 2, 'the owner sets 2 seconds (tests only: the live minimum is 5)');
  const m0 = await member(0); eq((await cfg(m0)).rules.disconnectSecs, 2, 'the members\' config carries the limit');
  await J('POST', '/admin/settings/update', { settings: { tapDuelDisconnectSecs: 55 } }, null, true); eq((await adminList()).rules.disconnectSecs, 2, 'the general settings route cannot change the limit');
  ok(!/Disconnect/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'public settings do not carry it');

  // ===== 1. both silent: abandoned =====
  let P = await pair();
  let v = await views(P);
  eq([v.a.oppWeak, v.b.oppWeak, v.a.graceMs, v.b.graceMs], [false, false, 2000, 2000], 'a healthy game: oppWeak false, graceMs 2000');
  eq(typeof v.a.oppWeak, 'boolean', 'oppWeak is a boolean');
  P.keep.A = P.keep.B = false; const t0 = Date.now();
  let rec = await finished(P.gid); const took = Date.now() - t0;
  ok(took >= 1500 && took < 6000, 'abandoned after about the limit (2 s + a tick), not at once and not late', took);
  eq([rec.reason, rec.voided, rec.draw, rec.payout, rec.winner], ['abandoned', true, true, 0, -1], 'the owner\'s record: abandoned, cancelled, no winner');
  await checkRefund(P); const a1 = await wallet(P.A); await sleep(1500); await doneViews(P); eq(await wallet(P.A), a1, 'asking again and waiting changes nothing');
  r = await J('GET', '/admin/tapduel/game?id=' + P.gid, undefined, null, true); eq([r.s, r.j.outcome.reason, r.j.moves.some(x => x[1] === 'abandoned')], [200, 'abandoned', true], 'the full record says abandoned');
  eq((await J('POST', '/admin/tapduel/void', { id: P.gid }, null, true)).s, 404, 'the owner cannot void it again');
  ok(!(await J('GET', '/duel/live', undefined, P.A.tok)).j.recent.some(x => x.id === P.gid), 'an abandoned game is not shown as a result in the live list');
  eq((await J('GET', '/ranks', undefined, P.A.tok)).j.me, null, 'an abandoned game does not count as played for the ranks');
  eq((await cfg(P.A)).active, null, 'the member is free to play again'); P.stop();

  // ===== 2. one silent: that player loses, the other takes the pot =====
  P = await pair(); P.keep.A = false;            // A goes silent, B keeps polling
  let sawWeak = false, sawGrace = 0, tEnd = 0; const t1 = Date.now();
  while (Date.now() - t1 < 8000) { const b = P.last.B; if (b && b.phase === 'playing') { if (b.oppWeak) sawWeak = true; sawGrace = b.graceMs; } if (b && b.phase === 'done') { tEnd = Date.now() - t1; break; } await sleep(50); }
  ok(sawWeak, 'B was told the other phone is weak BEFORE it was lost (oppWeak true)'); eq(sawGrace, 2000, 'graceMs is the limit in milliseconds');
  ok(tEnd >= 1500 && tEnd < 6000, 'lost after about the limit', tEnd);
  await checkWin(P, 'B', 'disconnected'); rec = await finished(P.gid);
  eq([rec.reason, rec.voided, rec.draw, rec.payout, rec.winner], ['disconnected', false, false, POT, 1], 'the record: disconnected, B won the pot');
  await sleep(2200); ok((await J('GET', '/ranks', undefined, P.B.tok)).j.me, 'a game decided by a lost connection counts as played (the winner is in the ranks)');
  const h = (await cfg(P.A)).history[0]; eq([h.result, h.why, h.net], ['lose', 'disconnected', -STAKE], 'A\'s history shows the loss and why');
  P.stop();

  // ===== 3. quit =====
  r = await J('POST', '/duel/quit', { seat: 'x' }); eq(r.s, 401, 'quit needs a login');
  P = await pair(); r = await quit(P.B, P.sa); eq([r.s, r.j.code], [404, 'GONE'], 'nobody can quit for somebody else\'s seat');
  r = await quit(P.A, 'nonsense'); eq([r.s, r.j.code], [404, 'GONE'], 'a seat that does not exist');
  r = await J('POST', '/duel/quit', {}, P.A.tok); eq(r.s, 404, 'no seat at all');
  // two quits at the same moment, then again after: one loss, one payment
  const both = await Promise.all([quit(P.A, P.sa), quit(P.A, P.sa), quit(P.A, P.sa)]); eq(both.map(x => x.s), [200, 200, 200], 'quit three times at once: all answered, one effect');
  eq(both.map(x => x.j.phase === 'settling' || x.j.phase === 'done'), [true, true, true], 'the answer is the finished-game picture');
  r = await quit(P.A, P.sa); eq(r.s, 200, 'quitting again later is answered the same (idempotent)');
  r = await quit(P.B, P.sb); eq([r.s, r.j.code], [409, 'OVER'], 'the other player cannot quit a game that is already over');
  await checkWin(P, 'B', 'quit'); rec = await finished(P.gid); eq([rec.reason, rec.payout, rec.winner], ['quit', POT, 1], 'the record: quit, B won the pot');
  r = await quit(P.A, P.sa); eq(r.s, 200, 'after the result is settled, still the same answer'); eq(await wallet(P.B), P.b0 + STAKE, 'and still paid once');
  eq((await cfg(P.A)).history[0].why, 'quit', 'history shows quit'); P.stop();
  // searching (no opponent yet): quit is not for that, backing out is
  { const S = await member(100000), c = await cfg(S), s0 = await wallet(S); const j = await J('POST', '/duel/join', { tier: TIER, v: c.v }, S.tok);
    r = await quit(S, j.j.seat); eq([r.s, r.j.code], [409, 'NODUEL'], 'quit while still searching is refused (use Leave)'); eq(await wallet(S), s0 - STAKE, 'the fee is still held');
    await J('POST', '/duel/cancel', { seat: j.j.seat }, S.tok); eq(await wallet(S), s0, 'and Leave gives it back'); }
  // during the dealing countdown: refused (no free refund, no pot won for nothing), then an ordinary loss
  { const A = await member(100000), B = await member(100000), c = await cfg(A), a0 = await wallet(A), b0 = await wallet(B);
    const ja = await J('POST', '/duel/join', { tier: TIER, v: c.v }, A.tok), jb = await J('POST', '/duel/join', { tier: TIER, v: c.v }, B.tok);
    const early = await quit(A, ja.j.seat);
    ok((early.s === 409 && early.j.code === 'DEALING') || early.s === 200, 'quit while the cards are dealt is refused (DEALING)' + (early.s === 200 ? ' [the machine was slow: the countdown was already over]' : ''), early);
    if (early.s === 409) { eq([await wallet(A), await wallet(B)], [a0 - STAKE, b0 - STAKE], 'nothing moved, both fees still in the pot'); await sleep(450); r = await quit(A, ja.j.seat); eq(r.s, 200, 'a moment later the quit is accepted'); }
    let vb; for (let i = 0; i < 60; i++) { vb = (await sync(B, jb.j.seat)).j; if (vb.phase === 'done') break; await sleep(100); }
    eq([vb.result, vb.why], ['win', 'quit'], 'then it is an ordinary loss for the quitter'); eq([await wallet(A), await wallet(B)], [a0 - STAKE, b0 + STAKE], 'the fees went to the winner, once'); }

  // ===== 4. a reconnect before the limit cancels the loss =====
  await setLimit(3); P = await pair(); P.keep.A = false; eq(P.last.B.graceMs, 3000, 'graceMs follows the setting');
  let weakSeen = false; const t2 = Date.now(); while (Date.now() - t2 < 2300) { if (P.last.B && P.last.B.oppWeak) weakSeen = true; await sleep(40); }
  ok(weakSeen, 'B saw the weak connection after about 1.5 s of silence'); P.keep.A = true;   // 2.3 s of silence, limit 3 s: A is back
  await sleep(900); eq(P.last.B.oppWeak, false, 'the warning goes away when the phone is back'); eq(P.last.B.phase, 'playing', 'the game goes on');
  await sleep(2500); ok(P.last.B.phase === 'playing' && P.last.A.phase === 'playing', 'still playing well past the limit: the silence was reset', [P.last.A.phase, P.last.B.phase]);
  eq((await adminList()).live.some(x => x.id === P.gid), true, 'the owner still sees it live'); eq([await wallet(P.A), await wallet(P.B)], [P.a0 - STAKE, P.b0 - STAKE], 'nobody was paid or refunded');
  // and the turn clock of a silent phone is the existing one: still no money moves
  quit(P.A, P.sa).catch(() => {}); await sleep(300); await checkWin(P, 'B', 'quit'); P.stop();
  await setLimit(2);

  // ===== what counts as a sign of life =====
  // game X: A speaks only in WebSocket protocol pong frames, B only in WebSocket {t:'ping'}; later A switches to HTTP, then falls silent
  { P = await pair(false);
    const wa = await phoneWs(P.A), wb = await phoneWs(P.B);
    ok((await wa.call({ t: 'sync', seat: P.sa })).t === 'view', 'A subscribed over the WebSocket'); ok((await wb.call({ t: 'sync', seat: P.sb })).t === 'view', 'B subscribed');
    const ia = setInterval(() => { try { wa.ws.pong(); } catch (_) {} }, 300), ib = setInterval(() => { try { wb.ws.send(JSON.stringify({ t: 'ping', n: 1 })); } catch (_) {} }, 300);
    await sleep(3600);   // longer than the limit (2 s) once and a half
    eq((await adminList()).live.some(x => x.id === P.gid), true, 'only pong frames / pings for 3.6 s: the game is still running (they count as presence)');
    clearInterval(ia); wa.ws.close(); await sleep(150);   // A\'s socket closes but its phone polls over HTTP
    P.keep.A = true; await sleep(3200); eq((await adminList()).live.some(x => x.id === P.gid), true, 'WebSocket closed but still polling over HTTP: still connected');
    P.keep.A = false; await J('POST', '/duel/react', { seat: P.sa, emoji: '\u{1F44D}' }, P.A.tok);   // an emoji is a sign of life too
    await sleep(1200); eq((await adminList()).live.some(x => x.id === P.gid), true, 'an emoji sent over HTTP counts as presence');
    rec = await finished(P.gid, 9000); clearInterval(ib); wb.ws.close();
    eq([rec.reason, rec.winner], ['disconnected', 1], 'A went completely silent: A lost, B (still pinging) won'); await checkWin(P, 'B', 'disconnected'); P.stop(); }
  // game Y: quit over the WebSocket
  { P = await pair(); const wa = await phoneWs(P.A); await wa.call({ t: 'sync', seat: P.sa });
    const q = await wa.call({ t: 'quit', seat: P.sa }); ok(q && q.t === 'view' && (q.phase === 'settling' || q.phase === 'done'), 'quit over the WebSocket answers with the picture', q);
    const q2 = await wa.call({ t: 'quit', seat: P.sa }); ok(q2 && q2.t === 'view', 'and again: same answer');
    const q3 = await wa.call({ t: 'quit', seat: 'nope' }); eq([q3.t, q3.code], ['err', 'GONE'], 'a seat that is not yours: error'); wa.ws.close();
    await finished(P.gid); await checkWin(P, 'B', 'quit'); P.stop(); }

  // ===== the rules racing each other (limit 2 s): whatever order they land in, ONE loser, ONE payment, money in = money out =====
  for (const off of [-500, -150, 0, 150, 500]) {
    P = await pair(); P.keep.A = false; const tA = Date.now();
    await sleep(Math.max(0, 2000 + off - (Date.now() - tA)));
    const rr = await quit(P.A, P.sa);   // A (silent) quits at the moment the disconnect rule is about to fire
    ok(rr.s === 200 || (rr.s === 409 && rr.j.code === 'OVER'), 'quit near the limit (' + off + ' ms): accepted or already over', rr);
    rec = await finished(P.gid); ok(['quit', 'disconnected'].includes(rec.reason) && rec.winner === 1, 'A lost either way (' + off + ' ms): ' + rec.reason, rec);
    await checkWin(P, 'B', rec.reason); P.stop();
  }
  for (const off of [-300, 0, 300]) {     // the player who is still connected quits just as the other one is cut off: one of the two loses, never both, never neither
    P = await pair(); P.keep.A = false; const tA = Date.now();
    await sleep(Math.max(0, 2000 + off - (Date.now() - tA)));
    const rr = await quit(P.B, P.sb); ok(rr.s === 200 || (rr.s === 409 && rr.j.code === 'OVER'), 'B quits near the cut-off of A (' + off + ' ms)', rr);
    rec = await finished(P.gid); ok(['quit', 'disconnected'].includes(rec.reason), 'decided: ' + rec.reason, rec);
    const winner = rec.winner === 0 ? 'A' : 'B'; eq(winner, rec.reason === 'quit' ? 'A' : 'B', 'the quitter loses; a cut-off loses (' + off + ' ms)');
    await checkWin(P, winner, rec.reason); P.stop();
  }
  // both cut off: even when one went quiet a little before the other, it is ONE outage = abandoned (tie window); when they are far apart, the first one loses (limit 4 s: tie window 0.6 s)
  await setLimit(4);
  P = await pair(); P.keep.A = false; await sleep(400); P.keep.B = false; rec = await finished(P.gid, 20000); eq(rec.reason, 'abandoned', 'B went quiet 0.4 s after A: one outage, abandoned, not a loss for the first'); await checkRefund(P); P.stop();
  P = await pair(); P.keep.A = false; await sleep(1500); P.keep.B = false; rec = await finished(P.gid, 20000); eq([rec.reason, rec.winner], ['disconnected', 1], 'B went quiet 1.5 s after A: A lost its connection first and alone'); await checkWin(P, 'B', 'disconnected'); P.stop();
  await setLimit(2);
  // quit while both are cut off: the game is decided once
  P = await pair(); P.keep.A = P.keep.B = false; await sleep(1900); const qq = await Promise.all([quit(P.A, P.sa), quit(P.B, P.sb)]);
  ok(qq.every(x => x.s === 200 || x.s === 409), 'two quits at the edge of the limit', qq.map(x => x.s)); rec = await finished(P.gid);
  const v3 = await doneViews(P); const res3 = [v3.a.result, v3.b.result].sort().join(); ok(res3 === 'lose,win' || res3 === 'draw,draw', 'one winner or a refunded draw, never two payments', res3);
  eq(await wallet(P.A) + await wallet(P.B), P.a0 + P.b0, 'money in = money out'); eq((await txOf(P.A, 'tapduel_win')).length + (await txOf(P.B, 'tapduel_win')).length + (await txOf(P.A, 'tapduel_refund')).length + (await txOf(P.B, 'tapduel_refund')).length, res3 === 'draw,draw' ? 2 : 1, 'exactly the right number of payments'); P.stop();

  // ===== the server itself paused (event loop stalled): nobody is blamed =====
  await setLimit(2); P = await pair(); P.stopped = true; await sleep(300);
  child.kill('SIGSTOP'); await sleep(3500); child.kill('SIGCONT'); P.stopped = false;
  await sleep(1200); eq((await adminList()).live.some(x => x.id === P.gid), true, 'the server was frozen for 3.5 s (limit 2 s): the game is still on, nobody was cut off for it');
  await sleep(300); P.keep.A = false; rec = await finished(P.gid); eq(rec.reason, 'disconnected', 'and the rule works again afterwards'); await checkWin(P, 'B', 'disconnected'); P.stop();

  // ===== a restart in the middle of a game: both fees back, once =====
  P = await pair(); const preA = await wallet(P.A); eq(preA, P.a0 - STAKE, 'in the game'); P.stop();
  child.kill('SIGKILL'); await sleep(500); boot(); await up(); await sleep(2500);
  eq([await wallet(P.A), await wallet(P.B)], [P.a0, P.b0], 'after the restart both entry fees are back'); await sleep(3000); eq([await wallet(P.A), await wallet(P.B)], [P.a0, P.b0], 'and nothing moved again later (no second refund, no loss rule)');
  eq([(await txOf(P.A, 'tapduel_refund')).length, (await txOf(P.B, 'tapduel_refund')).length], [1, 1], 'one refund each'); eq((await cfg(P.A)).active, null, 'nobody is stuck in the game');
  // the rule works on the restarted server too
  await setLimit(2); P = await pair(); P.keep.B = false; rec = await finished(P.gid); eq(rec.reason, 'disconnected', 'after a restart the rule still works'); await checkWin(P, 'A', 'disconnected'); P.stop();

  console.log(`all ${n} checks pass`); child.kill(); process.exit(0);
})().catch(e => { console.error('FAIL', e.message); console.error(out.split('\n').slice(-25).join('\n')); try { child.kill('SIGCONT'); child.kill(); } catch (_) {} process.exit(1); });
