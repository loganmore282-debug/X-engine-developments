'use strict';
// TAP DUEL on the real server (own database, child process, short waits): pairing, the stake leaving the wallet, the winner being paid once, draws and "nobody found"
// giving the stake back, the tap ceiling, one duel at a time, the owner's settings, and a restart in the middle of a round returning both stakes.
//   node test-tap-duel.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-duel-')), PORT = 5200 + Math.floor(Math.random() * 90), KEY = 'duel-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '', child = null;
function boot() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1' }) });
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
const join = (m, tier, seconds, v) => J('POST', '/duel/join', { tier, seconds, v }, m.tok);
const sync = (m, seat, taps) => J('POST', '/duel/sync', { seat, taps }, m.tok);
async function untilPhase(m, seat, phase, ms) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 15000)) { r = await sync(m, seat, 0); if (r.j && r.j.phase === phase) return r.j; await sleep(120); } throw new Error('never reached ' + phase + ': ' + JSON.stringify(r && r.j)); }
// both members tap for the whole round, A at rateA taps/second and B at rateB (sent as running totals, like the app), then wait for the result
async function play(A, sa, B, sb, rateA, rateB, secs) {
  await untilPhase(A, sa, 'live'); const t0 = Date.now(); let last = [null, null];
  while (Date.now() - t0 < secs * 1000 + 300) {
    const el = (Date.now() - t0) / 1000;
    last = [(await sync(A, sa, Math.floor(Math.min(el, secs) * rateA))).j, (await sync(B, sb, Math.floor(Math.min(el, secs) * rateB))).j];
    await sleep(150);
  }
  return [await untilPhase(A, sa, 'done'), await untilPhase(B, sb, 'done')];
}
const txs = async m => (await J('GET', '/transactions', undefined, m.tok)).j;

(async () => {
  boot(); await up();
  const A = await member(100000), B = await member(100000), C = await member(100000), Poor = await member(0), Fresh = await member(0);
  const a0 = await wallet(A), b0 = await wallet(B);   // (the welcome bonus is in there too)
  let r = await J('GET', '/duel/config'); eq(r.s, 401, 'the config needs a login');
  r = await cfg(A); eq([r.enabled, r.feePct, r.tiers.map(t => t.stake), r.lengths], [true, 10, [2500, 5000, 15000, 50000, 200000, 500000], [10, 20, 30]], 'on by default with the owner\'s stakes and lengths');
  eq(r.tiers[0].win, 4750, '2,500 each: the winner takes 5,000 less 10% of the loser\'s 2,500');
  ok(!/duelKeys|tapDuel/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'public settings do not carry Tap Duel');
  // the owner's page, checked whole
  for (const bad of [{ stakes: [], seconds: [2] }, { stakes: [50], seconds: [2] }, { stakes: [2500, 2500], seconds: [2] }, { stakes: [2500], seconds: [0] }, { stakes: [2500], seconds: [99] }, { stakes: [2500], seconds: [2], feePct: 60 }, { stakes: [2500], seconds: [2], maxTps: 2 }, { stakes: [2500.5], seconds: [2] }]) {
    r = await J('POST', '/admin/tapduel/save', Object.assign({ enabled: true, feePct: 10, maxTps: 12, needsPurchase: false }, bad), null, true); ok(r.s === 400, 'refused: ' + JSON.stringify(bad), r.s);
  }
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500], seconds: [2] }, A.tok)).s, 401, 'a member cannot save');
  await J('POST', '/admin/settings/update', { settings: { tapDuelEnabled: false, tapDuelFeePct: 0 } }, null, true);
  eq((await cfg(A)).feePct, 10, 'the general settings route cannot change Tap Duel');
  // buying a product first (the default), then off for the rest of the test
  r = await cfg(Fresh); r = await join(Fresh, 0, 10, r.v); eq([r.s, r.j.code], [403, 'NEEDS_PURCHASE'], 'a member who has bought nothing cannot play (the default rule)');
  r = await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000, 20000], seconds: [2, 3], feePct: 10, maxTps: 12, needsPurchase: false }, null, true); eq(r.s, 200, 'the owner saves');
  let c = await cfg(A); eq([c.tiers.map(t => t.stake), c.lengths], [[2500, 5000, 20000], [2, 3]], 'the app gets the new stakes');
  // wrong version / bad choices / no money
  r = await join(A, 0, 2, 'old'); eq([r.s, r.j.code], [409, 'STALE'], 'a stake list that changed under the app is refused'); r = await join(A, 9, 2, c.v); eq(r.s, 400, 'unknown stake'); r = await join(A, 0, 7, c.v); eq(r.s, 400, 'unknown length');
  const pw = await wallet(Poor); r = await join(Poor, 2, 2, c.v); eq([r.s, r.j.code], [400, 'FUNDS'], 'not enough balance (20,000 against the welcome bonus)'); eq(await wallet(Poor), pw, 'and nothing was taken');
  eq((await J('POST', '/duel/sync', { seat: 'nope', taps: 1 }, A.tok)).s, 404, 'an unknown duel is gone');

  // ---- a won round ----
  r = await join(A, 0, 2, c.v); eq([r.s, r.j.phase], [200, 'searching'], 'A waits for an opponent'); const sa = r.j.seat; eq(await wallet(A), a0 - 2500, 'the stake left the wallet at once');
  r = await join(A, 0, 2, c.v); eq([r.s, r.j.code], [409, 'ACTIVE'], 'one duel at a time');
  r = await join(B, 1, 2, c.v); const sbOther = r.j.seat; eq(r.j.phase, 'searching', 'a different stake is not matched with A'); await J('POST', '/duel/cancel', { seat: sbOther }, B.tok); eq(await wallet(B), b0, 'and cancelling gives it back');
  r = await join(B, 0, 3, c.v); const sbLen = r.j.seat; eq(r.j.phase, 'searching', 'a different length is not matched with A either'); await J('POST', '/duel/cancel', { seat: sbLen }, B.tok);
  r = await join(B, 0, 2, c.v); const sb = r.j.seat; eq(r.j.phase, 'countdown', 'B is paired with A'); ok(r.j.startIn > 0 && /^Player /.test(r.j.opp.tag), 'a countdown and an opponent tag', r.j);
  eq(await wallet(B), b0 - 2500, 'B paid the same');
  r = await sync(A, sa, 5); ok(r.j.phase === 'countdown' && r.j.myTaps === 0, 'taps before GO do not count', r.j);
  r = await J('POST', '/duel/cancel', { seat: sa }, A.tok); eq([r.s, r.j.code], [409, 'STARTED'], 'no backing out once it has started');
  const res = await play(A, sa, B, sb, 9, 5, 2);
  eq([res[0].result, res[1].result], ['win', 'lose'], 'more taps wins'); ok(res[0].myTaps > res[0].oppTaps && res[0].myTaps === res[1].oppTaps, 'both see the same count', res.map(x => [x.myTaps, x.oppTaps]));
  eq([res[0].net, res[0].payout, res[1].net], [2250, 4750, -2500], 'the winner nets the loser\'s stake less 10%; the loser lost the stake');
  eq([await wallet(A), await wallet(B)], [a0 + 2250, b0 - 2500], 'wallets: A +2,250, B -2,500');
  const ta = await txs(A), tb = await txs(B); const kinds = x => (x.transactions || []).map(t => t.type + ':' + t.amount).filter(s => /tapduel/.test(s)).sort();
  ok(kinds(ta).includes('tapduel_stake:-2500') && kinds(ta).filter(x => /win/.test(x)).join() === 'tapduel_win:4750', 'A: stake row and exactly one win row', kinds(ta)); ok(kinds(tb).includes('tapduel_stake:-2500') && !kinds(tb).some(x => /win/.test(x)), 'B: stake row, no win row', kinds(tb));
  // asking again after the end pays nothing more
  await Promise.all([1, 2, 3, 4, 5].map(() => sync(A, sa, 999))); eq(await wallet(A), a0 + 2250, 'asking again and again pays nothing more');
  c = await cfg(A); ok(c.history.length === 1 && c.history[0].result === 'win' && c.history[0].net === 2250, 'it is in the member\'s history', c.history); eq(c.active, null, 'nothing active any more');

  // ---- the tap ceiling: the app cannot claim more than a person can tap ----
  r = await join(A, 0, 2, c.v); const sa2 = r.j.seat; r = await join(C, 0, 2, c.v); const sc2 = r.j.seat;
  await untilPhase(A, sa2, 'live'); await sync(A, sa2, 100000); r = await sync(A, sa2, 100000); ok(r.j.myTaps <= 1 * 12 + 3, 'a huge claim in the first second is cut to what is possible', r.j.myTaps);
  const fin = await untilPhase(A, sa2, 'done'); ok(fin.myTaps <= 2 * 12 + 3, 'and never above the whole round\'s ceiling', fin.myTaps); await untilPhase(C, sc2, 'done');

  // ---- a draw gives both stakes back ----
  const w0 = [await wallet(A), await wallet(C)];
  r = await join(A, 0, 2, c.v); const sa3 = r.j.seat; r = await join(C, 0, 2, c.v); const sc3 = r.j.seat;
  const dr = await play(A, sa3, C, sc3, 6, 6, 2); const dd = await Promise.all([untilPhase(A, sa3, 'done'), untilPhase(C, sc3, 'done')]);
  if (dd[0].myTaps === dd[0].oppTaps) eq([dd[0].result, await wallet(A), await wallet(C)], ['draw', w0[0], w0[1]], 'a draw: both stakes back, no fee'); else ok(true, 'pace differed by a tap');
  r = await join(A, 0, 2, c.v); const sa3b = r.j.seat; r = await join(C, 0, 2, c.v); const sc3b = r.j.seat; const dz = await play(A, sa3b, C, sc3b, 0, 0, 2); eq([dz[0].result, dz[1].result, await wallet(A), await wallet(C)], ['draw', 'draw', w0[0], w0[1]], 'nobody tapped: a draw, both stakes back, no fee');

  // ---- nobody to play against: the stake comes back ----
  const wA = await wallet(A); r = await join(A, 2, 3, c.v); const sa4 = r.j.seat; eq(await wallet(A), wA - 20000, 'a 20,000 stake taken'); const gone = await untilPhase(A, sa4, 'cancelled', 12000);
  eq([gone.reason, await wallet(A)], ['nobody', wA], 'nobody came: all of it back');
  r = await join(A, 0, 2, c.v); const sa5 = r.j.seat; r = await J('POST', '/duel/cancel', { seat: sa5 }, A.tok); eq([r.s, r.j.phase, await wallet(A)], [200, 'cancelled', wA], 'leaving while waiting gives it back');
  const rows = kinds(await txs(A)); ok(rows.filter(x => /refund/.test(x)).length >= 2, 'refunds are in the statement', rows);

  // ---- a member of another country: sees and pays in their own money, plays against anyone ----
  await J('POST', '/admin/countries/save', { rates: { ng: 2.5 } }, null, true);
  const su = await J('POST', '/auth/signup', { phone: '+2348012345678', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const NG = { tok: su.j.token, uid: su.j.uid }; await J('POST', '/admin/deposit', { userId: NG.uid, amount: 100000, note: 'test' }, null, true);
  const FXm = require('./fx.js'); c = await cfg(NG);
  eq([c.tiers[0].stake, c.tiers[0].win], [FXm.toLocal(2500, 2.5, 'nice'), FXm.toLocal(4750, 2.5, 'nice')], 'a Nigerian member sees the stake and the prize in naira (UGX 2,500 at 2.5 = 1,000)');
  const nb = await wallet(NG); r = await join(NG, 0, 2, c.v); eq(r.j.phase, 'searching', 'joins by stake number, never by an amount of their own money');
  ok(Math.abs((nb - r.j.walletBalance) * 2.5 - 2500) < 3, 'and 2,500 UGX (1,000 naira) left the wallet', [nb, r.j.walletBalance]); const sn = r.j.seat;
  const wU = await wallet(C); r = await join(C, 0, 2, (await cfg(C)).v); const sc7 = r.j.seat; r = await sync(NG, sn, 0); ok(r.j.phase === 'countdown' || r.j.phase === 'live', 'a Ugandan opponent is paired with them', r.j.phase);
  const fr = await play(NG, sn, C, sc7, 10, 3, 2); eq([fr[0].result, fr[1].result], ['win', 'lose'], 'the faster one wins');
  ok(fr[0].net === FXm.toLocal(2250, 2.5, 'exact'), 'the foreign winner is shown the net in naira (' + fr[0].net + ')'); eq(await wallet(C), wU - 2500, 'the Ugandan loser lost exactly 2,500');

  // ---- a restart in the middle of a round gives both stakes back, once ----
  const wB = await wallet(B), wC = await wallet(C);
  c = await cfg(A); r = await join(B, 0, 3, c.v); const sb6 = r.j.seat; r = await join(C, 0, 3, c.v); const sc6 = r.j.seat; await untilPhase(B, sb6, 'live');
  eq([await wallet(B), await wallet(C)], [wB - 2500, wC - 2500], 'both stakes are in the round');
  child.kill('SIGKILL'); await sleep(500); boot(); await up(); await sleep(1500);
  eq([await wallet(B), await wallet(C)], [wB, wC], 'after the restart both are back');
  r = await sync(B, sb6, 1); eq(r.s, 404, 'the old round is gone for the app'); c = await cfg(B); eq(c.active, null, 'and the member can play again');
  child.kill('SIGKILL'); await sleep(300); boot(); await up(); await sleep(1500); eq([await wallet(B), await wallet(C)], [wB, wC], 'a second restart pays nothing more');
  ok(!/Tap Duel (settle|recovery)[^\n]*(Error|failed)/i.test(out), 'no errors in the server log', out.slice(-400));

  // ---- switched off ----
  await J('POST', '/admin/tapduel/save', { enabled: false, stakes: [2500], seconds: [2], feePct: 10, maxTps: 12, needsPurchase: false }, null, true);
  eq((await cfg(A)).enabled, false, 'off: the app is told'); c = { v: 'x' }; r = await join(A, 0, 2, (await cfg(A)).v); ok(r.s === 400, 'off: nobody can join', r.s);
  child.kill('SIGKILL');
  console.log(`PASS: Tap Duel (${n} checks)`); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
