'use strict';
// EARLIER DUELS ARE COUNTED: duels played before the ranks / "Total earned" existed are on file as finished rounds. At start-up (once) every player's duel counters and Total earned are
// set from them: duel PROFIT (what the winner was paid less their own stake) + team rewards; draws and losses add nothing to Total earned; the old winning rows get their profit figure;
// a second start changes nothing.
//   node test-tap-duel-backfill.js
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-bf-')), PORT = 5700 + Math.floor(Math.random() * 90), KEY = 'bf-admin-key-123456789012345';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const seed = `const { connectMongo, db, closeDb } = require('./db.js'); (async () => { await connectMongo(); const U = (id, p, extra) => db.collection('users').doc(id).set(Object.assign({ phone: p, status: 'active', walletBalance: 0, totalEarned: 0 }, extra || {}));
  await U('w', '+256771111111'); await U('l', '+256772222222'); await U('c', '+256773333333', { totalEarned: 300 }); await U('x', '+256774444444', { totalEarned: 70 });
  const S = (id, uid, o) => db.collection('tapSeats').doc(id).set(Object.assign({ userId: uid, stake: 5000, seconds: 20, status: 'done' }, o));
  await S('s1', 'w', { result: 'win', myTaps: 30, oppTaps: 10, net: 4500, payout: 9500, duelId: 'd1' }); await S('s2', 'l', { result: 'lose', myTaps: 10, oppTaps: 30, net: -5000, payout: 0, duelId: 'd1' });
  await S('s3', 'w', { result: 'win', myTaps: 25, oppTaps: 20, net: 4500, payout: 9500, duelId: 'd2' }); await S('s4', 'w', { result: 'draw', myTaps: 12, oppTaps: 12, net: 0, payout: 5000, duelId: 'd3' });
  await S('s5', 'w', { status: 'cancelled', result: 'nobody' });
  await S('s6', 'c', { result: 'win', myTaps: 40, oppTaps: 5, net: 4500, payout: 9500, duelId: 'd4' });
  await db.collection('transactions').doc('td:dw:d1').set({ userId: 'w', type: 'tapduel_win', amount: 9500, status: 'success' }); await db.collection('transactions').doc('td:dw:d2').set({ userId: 'w', type: 'tapduel_win', amount: 9500, status: 'success' });
  await db.collection('transactions').doc('commission:a').set({ userId: 'c', type: 'commission', amount: 120, status: 'success' }); await db.collection('transactions').doc('commission:b').set({ userId: 'c', type: 'commission', amount: 30, status: 'success' });
  await closeDb(); })().catch(e => { console.error(e); process.exit(1); });`;
execFileSync(process.execPath, ['-e', seed], { cwd: __dirname, env: Object.assign({}, process.env, { TAPDUEL_DATA_DIR: dir }) });
const J = async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const boot = () => spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
const stop = c => new Promise(r => { c.once('exit', r); c.kill('SIGTERM'); setTimeout(() => { try { c.kill('SIGKILL'); } catch (_) {} }, 4000); });
const up = async () => { for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start'); };
const user = async id => (await J('POST', '/admin/user/detail', { userId: id })).j.user;
(async () => {
  let child = boot(), out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  try {
    await up(); await sleep(800);
    const w = await user('w'), l = await user('l'), c = await user('c'), x = await user('x');
    eq([w.duelPlayed, w.duelTaps, w.duelWon, w.totalEarned], [3, 67, 9000, 9000], 'the winner: 3 finished duels, 67 taps, 9,000 profit counted in Total earned (two wins; the draw adds nothing; the cancelled seat is ignored)');
    eq([l.duelPlayed, l.duelTaps, l.duelWon, l.totalEarned], [1, 10, 0, 0], 'the loser played 1, earned nothing');
    eq([c.duelWon, c.totalEarned], [4500, 4650], 'a player with team rewards: 120 + 30 rewards + 4,500 profit, set from the records (the old figure of 300 was wrong)');
    eq([x.duelPlayed === undefined, x.totalEarned], [true, 70], 'a player with no duels is left alone');
    eq((await J('POST', '/admin/user/detail', { userId: 'w' })).j.earnedBreakdown.tapduel_win, 9000, 'the old winning rows now carry their profit, so the integrity audit agrees with Total earned');
    await stop(child); child = boot(); out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    await up(); await sleep(500);
    eq([(await user('w')).totalEarned, (await user('c')).totalEarned], [9000, 4650], 'a second start changes nothing');
    console.log('PASS: Tap Duel earlier duels counted (' + n + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} }
})().then(() => process.exit(0)).catch(e => { console.log('FAIL', e.stack || e); process.exit(1); });
