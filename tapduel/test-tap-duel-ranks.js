'use strict';
// TAP DUEL RANKS on the real server: players are ranked by what they won in duels (then taps); the list is cut into batches of 100 / 200 / 500 / 1,000 chosen by the
// member; every member sees their own rank (and the batch it is in); phone numbers are masked; a banned player is not listed; a player's picture is served from an address
// that cannot be guessed; and what a duel adds to a player (taps, winnings, one more duel) is added exactly once.
//   node test-tap-duel-ranks.js
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-ranks-')), PORT = 5600 + Math.floor(Math.random() * 90), KEY = 'ranks-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
// 260 players who already played, written into the database before the server starts (the member below are real sign-ups who play real duels)
const seed = `const { connectMongo, db, closeDb } = require('./db.js'); (async () => { await connectMongo(); for (let i = 1; i <= 260; i++) await db.collection('users').doc('seed' + i).set({ phone: '+2567' + String(10000000 + i), status: 'active', duelPlayed: 3, duelTaps: i * 10, duelWon: (261 - i) * 100 + 50, photo: i === 7 ? ${JSON.stringify(PHOTO)} : '' });
  await db.collection('users').doc('seedBan').set({ phone: '+256799999999', status: 'banned', duelPlayed: 9, duelTaps: 9999, duelWon: 99999999 }); await closeDb(); })().catch(e => { console.error(e); process.exit(1); });`;
execFileSync(process.execPath, ['-e', seed], { cwd: __dirname, env: Object.assign({}, process.env, { TAPDUEL_DATA_DIR: dir }) });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_RANKS_FRESH_MS: '200' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const rg = await J('POST', '/register', { referralCode: '' }, su.j.token); ok(rg.s === 200, 'registered', rg.j);
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid };
}
const sync = (m, seat, taps) => J('POST', '/duel/sync', { seat, taps }, m.tok);
async function untilPhase(m, seat, phase, ms) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 15000)) { r = await sync(m, seat, 0); if (r.j && r.j.phase === phase) return r.j; await sleep(120); } throw new Error('never reached ' + phase); }
async function duel(A, B, rateA, rateB, v) {
  let r = await J('POST', '/duel/join', { tier: 0, seconds: 2, v }, A.tok); const sa = r.j.seat; r = await J('POST', '/duel/join', { tier: 0, seconds: 2, v }, B.tok); const sb = r.j.seat;
  await untilPhase(A, sa, 'live'); const t0 = Date.now();
  while (Date.now() - t0 < 2300) { const el = (Date.now() - t0) / 1000; await sync(A, sa, Math.floor(Math.min(el, 2) * rateA)); await sync(B, sb, Math.floor(Math.min(el, 2) * rateB)); await sleep(150); }
  return [await untilPhase(A, sa, 'done'), await untilPhase(B, sb, 'done')];
}
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [5000], seconds: [2], feePct: 10, maxTps: 12, needsDeposit: true }, null, true)).s, 200, 'one stake of 5,000, 10% fee');
  const A = await member(50000), B = await member(50000), C = await member(0);
  eq((await J('GET', '/ranks')).s, 401, 'the ranks need a signed-in member');
  eq((await J('GET', '/ranks', undefined, C.tok)).j.me, null, 'a member who has not played is not ranked');
  const v = (await J('GET', '/duel/config', undefined, A.tok)).j.v;
  const [ra, rb] = await duel(A, B, 9, 3, v); eq([ra.result, rb.result], ['win', 'lose'], 'A beats B'); await sleep(500);
  // size 100: three batches of the 262 players (260 + A + B; the banned player is not listed)
  let r = (await J('GET', '/ranks?size=100', undefined, A.tok)).j;
  eq([r.total, r.size, r.pages, r.rows.length, r.batch], [262, 100, 3, 100, 0], 'batches of 100 over 262 players');
  eq(r.rows[0].rank, 1, 'rank 1 first'); ok(r.rows.every((x, i) => x.rank === i + 1), 'ranks run 1, 2, 3 ...');
  ok(r.rows.every((x, i) => i === 0 || x.won <= r.rows[i - 1].won), 'sorted by winnings');
  ok(r.rows.every(x => /^\+256\*{6}\d{3}$/.test(x.phone)), 'phone numbers are masked as +256******789', r.rows[0].phone);
  ok(!r.rows.some(x => x.phone === '+256799999999') && !JSON.stringify(r).includes('seedBan'), 'a banned player is not listed');
  // A: won 4,500 (9,500 paid - 5,000 stake): below the 216 seeded players who won more -> rank 217, in batch 2 (rank 201-300)
  eq([r.me.rank, r.me.won, r.me.taps, r.me.batch], [217, 4500, ra.myTaps, 2], 'A sees their own rank, winnings, taps and batch');
  const ra2 = (await J('GET', '/ranks?size=100&batch=me', undefined, A.tok)).j; eq(ra2.batch, 2, 'batch=me jumps to the batch of the member'); const row = ra2.rows.find(x => x.me); ok(row && row.rank === 217, 'the member\'s own row is marked', row);
  eq((await J('GET', '/ranks?size=100&batch=me', undefined, C.tok)).j.batch, 0, 'a member with no rank starts at the first batch');
  // B: won nothing but played: last
  const rbk = (await J('GET', '/ranks?size=1000', undefined, B.tok)).j; eq([rbk.rows.length, rbk.pages, rbk.me.rank, rbk.me.won, rbk.me.taps], [262, 1, 262, 0, rb.myTaps], 'B is last with 0 won and their taps');
  const r200 = (await J('GET', '/ranks?size=200&batch=1', undefined, A.tok)).j; eq([r200.pages, r200.batch, r200.rows.length, r200.rows[0].rank], [2, 1, 62, 201], 'batches of 200: the second holds 201 to 262');
  eq((await J('GET', '/ranks?size=77', undefined, A.tok)).j.size, 100, 'an unknown size becomes 100'); eq((await J('GET', '/ranks?size=500&batch=99', undefined, A.tok)).j.batch, 0, 'a batch past the end is clamped');
  // a duel adds to a player exactly once (play again: one more duel, taps added)
  const [rc] = await duel(A, B, 9, 3, v); await sleep(500);
  const acA = (await J('GET', '/account', undefined, A.tok)).j.account; eq(acA.totalEarned, 9000, 'Total earned counts the profit of both wins (4,500 + 4,500), not the stake that came back');
  const acB = (await J('GET', '/account', undefined, B.tok)).j.account; eq(acB.totalEarned, 0, 'a loser has earned nothing');
  const r2 = (await J('GET', '/ranks?size=1000', undefined, A.tok)).j; await sleep(100);
  eq([r2.me.won, r2.me.taps], [9000, ra.myTaps + rc.myTaps], 'the second duel was added once (4,500 + 4,500; taps added)');
  // pictures
  const p = (await J('GET', '/ranks?size=100', undefined, A.tok)).j.rows.find(x => x.phone.endsWith('007')); ok(p && p.av && p.pv, 'a player with a picture has a picture code', p);
  const img = await fetch(base + '/public/avatar/' + p.av); eq([img.status, img.headers.get('content-type')], [200, 'image/jpeg'], 'the picture is served as a JPEG'); ok(/max-age/.test(img.headers.get('cache-control') || ''), 'phones keep it');
  const b = Buffer.from(await img.arrayBuffer()); ok(b[0] === 0xff && b[1] === 0xd8, 'real JPEG bytes');
  eq((await fetch(base + '/public/avatar/0123456789abcdef0123')).status, 404, 'a made-up picture code is refused');
  ok(!(await J('GET', '/ranks?size=100', undefined, A.tok)).j.rows.some(x => x.phone.endsWith('012') && x.av), 'players without a picture have no picture code');
  // stakes: up to nine of them, each up to nine figures
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000, 15000, 50000, 200000, 500000, 1000000, 100000000, 999999999], seconds: [10], feePct: 10, maxTps: 12, needsDeposit: true }, null, true)).s, 200, 'nine stakes, the largest with nine figures, are accepted');
  eq((await J('GET', '/duel/config', undefined, A.tok)).j.tiers.length, 9, 'players see all nine');
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000], seconds: [10], feePct: 10, maxTps: 12, needsDeposit: true }, null, true)).s, 400, 'ten stakes are refused');
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [1000000000], seconds: [10], feePct: 10, maxTps: 12, needsDeposit: true }, null, true)).s, 400, 'a stake of ten figures is refused');
  console.log('PASS: Tap Duel ranks (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
