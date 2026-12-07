'use strict';
// TAP DUEL BOOSTS and LIVE DUELS on the real server. A boost "+N" is bought with the wallet at the owner's price, lasts the owner's hours from the second of purchase (here shortened with
// TAPDUEL_BOOST_MS so the end can be tested), and makes every tap counted while it is valid worth N (a tap after the exact end is worth 1). Levels can be switched off or re-priced by the
// owner. The Live Duels feed shows rounds being played now and the latest finished ones with player tags only.
//   node test-tap-duel-boost.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-boost-')), PORT = 6000 + Math.floor(Math.random() * 90), KEY = 'boost-admin-key-12345678';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1', TAPDUEL_BOTCHECK: '0', TAPDUEL_BOOST_MS: '2300' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const rg = await J('POST', '/register', { referralCode: '' }, su.j.token); ok(rg.s === 200, 'registered', rg.j);
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid };
}
const acct = async m => (await J('GET', '/account', undefined, m.tok)).j.account;
const sync = (m, body) => J('POST', '/duel/sync', body, m.tok);
async function untilPhase(m, seat, phase, ms) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 20000)) { r = await sync(m, { seat, taps: 0 }); if (r.j && r.j.phase === phase) return r.j; await sleep(100); } throw new Error('never reached ' + phase); }
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [5000], seconds: [3], feePct: 10, maxTps: 12, needsDeposit: true }, null, true)).s, 200, 'one entry fee, 3-second rounds');
  const A = await member(1000000), B = await member(100000), C = await member(0);
  // the shop: +2 to +20, the owner's prices
  let cfg = (await J('GET', '/duel/config', undefined, A.tok)).j;
  eq([cfg.boosts.length, cfg.boosts[0], cfg.boosts[18], cfg.boostHours], [19, { level: 2, price: 50000 }, { level: 20, price: 950000 }, 24], 'nineteen boosts from +2 (50,000) to +20 (950,000), 24 hours');
  eq(cfg.myBoost, null, 'no boost yet');
  // buying
  const w0 = (await acct(A)).walletBalance; let r = await J('POST', '/boost/buy', { level: 3 }, A.tok); eq(r.s, 200, 'buying +3'); eq((await acct(A)).walletBalance, w0 - 100000, 'costs 100,000');
  const until = r.j.until; ok(until - Date.now() > 1500 && until - Date.now() <= 2300, 'valid from this second (the test shortens 24 hours to 2.3 s)', until - Date.now());
  eq((await acct(A)).boost.level, 3, 'the account shows the running boost'); eq((await J('GET', '/duel/config', undefined, A.tok)).j.myBoost.level, 3, 'and so does the duel screen');
  eq((await J('POST', '/boost/buy', { level: 3 }, A.tok)).s, 409, 'the same level again while it runs is refused'); eq((await J('POST', '/boost/buy', { level: 2 }, A.tok)).s, 409, 'a lower one too');
  eq((await J('POST', '/boost/buy', { level: 21 }, A.tok)).s, 400, 'a level that is not on sale is refused'); eq((await J('POST', '/boost/buy', { level: 3 }, C.tok)).s, 400, 'no money, no boost');
  // a duel: A (+3) against B; stamps every 100 ms; the ones before the boost's exact end are worth 3
  let ra = await J('POST', '/duel/join', { tier: 0, seconds: 3, v: cfg.v }, A.tok), rb = await J('POST', '/duel/join', { tier: 0, seconds: 3, v: cfg.v }, B.tok); const sa = ra.j.seat, sb = rb.j.seat;
  const va = await untilPhase(A, sa, 'live'); eq(va.boost.level, 3, 'the round knows A has +3'); ok(va.oppBoost === 0, 'and that B has none');
  const live = (await J('GET', '/duel/live', undefined, C.tok)).j; ok(live.live.length === 1 && live.live[0].stake === 5000 && /^Player /.test(live.live[0].a.tag) && live.live[0].a.boost + live.live[0].b.boost === 3, 'the Live Duels feed shows the round being played, with tags and boosts', live.live[0]);
  ok(!JSON.stringify(live).includes('+256'), 'and never a phone number');
  while (Date.now() < va.endAt + 40) await sleep(50);
  const stamps = []; for (let t = va.startAt + 100; t < va.endAt - 50; t += 100) stamps.push(t);
  const worth = stamps.reduce((a, t) => a + (t < until ? 3 : 1), 0); ok(stamps.some(t => t < until) && stamps.some(t => t >= until), 'the boost ends in the middle of the round', [until - va.startAt, va.endAt - va.startAt]);
  await sync(A, { seat: sa, stamps, from: 0, total: stamps.length, fin: true }); await sync(B, { seat: sb, stamps, from: 0, total: stamps.length, fin: true });
  const da = await untilPhase(A, sa, 'done'), db_ = await untilPhase(B, sb, 'done');
  eq([da.myTaps, db_.myTaps], [worth, stamps.length], 'A scored ' + worth + ' (3 for each tap before the exact end, 1 after), B scored one per tap'); eq([da.result, db_.result], ['win', 'lose'], 'the boosted player wins with the same number of real taps');
  eq((await acct(A)).boost, null, 'after the end the account shows no boost'); eq((await J('GET', '/duel/config', undefined, A.tok)).j.myBoost, null, 'nor does the duel screen');
  const live2 = (await J('GET', '/duel/live', undefined, C.tok)).j; await sleep(1100); const live3 = (await J('GET', '/duel/live', undefined, C.tok)).j;
  ok(live3.recent.length === 1 && live3.recent[0].taps[0] === worth && live3.recent[0].earned === 4500 && !live3.recent[0].draw && /^Player /.test(live3.recent[0].winner), 'the finished round is in the feed: the winner, the taps, what was earned', live3.recent[0]); void live2;
  // an upgrade while one runs: allowed, full price, new period
  r = await J('POST', '/boost/buy', { level: 4 }, A.tok); eq(r.s, 200, '+4 is bought'); r = await J('POST', '/boost/buy', { level: 5 }, A.tok); eq(r.s, 200, 'a higher one can replace a running one'); eq((await acct(A)).boost.level, 5, 'now +5');
  // the owner takes a boost away from one member
  ok((await acct(A)).boost && (await acct(A)).boost.level === 5, 'A has the +5 boost running');
  eq((await J('POST', '/admin/tapduel/remove-boost', { userId: A.uid })).s, 401, 'removing a boost needs the owner key');
  r = await J('POST', '/admin/tapduel/remove-boost', { userId: A.uid }, null, true); eq([r.s, r.j.removed, r.j.level], [200, true, 5], 'the owner removes the +5 boost');
  eq((await acct(A)).boost, null, 'the member no longer has a boost'); eq((await J('GET', '/duel/config', undefined, A.tok)).j.myBoost, null, 'and the duel screen shows none');
  r = await J('POST', '/admin/tapduel/remove-boost', { userId: A.uid }, null, true); eq([r.s, r.j.removed], [200, false], 'removing again changes nothing');
  eq((await J('POST', '/admin/tapduel/remove-boost', { userId: 'nobody-here' }, null, true)).s, 404, 'an unknown member is refused');
  // the owner: switch a level off, re-price another, change the hours
  const sv = async (boosts, hours) => J('POST', '/admin/tapduel/save', { enabled: true, stakes: [5000], seconds: [3], feePct: 10, maxTps: 12, needsDeposit: true, boosts, boostHours: hours }, null, true);
  const all = (await J('GET', '/admin/tapduel', undefined, null, true)).j.boosts; eq(all.length, 19, 'the owner sees all 19');
  eq((await sv(all.map(b => (b.level === 6 ? { ...b, on: false } : b.level === 7 ? { ...b, price: 12345 } : b)), 12)).s, 200, 'the owner switches +6 off, makes +7 cost 12,345 and the boosts last 12 hours');
  cfg = (await J('GET', '/duel/config', undefined, B.tok)).j; ok(!cfg.boosts.some(b => b.level === 6), '+6 is no longer shown to members'); eq(cfg.boosts.find(b => b.level === 7).price, 12345, '+7 shows its new price'); eq(cfg.boostHours, 12, 'and the hours');
  eq((await J('POST', '/boost/buy', { level: 6 }, B.tok)).s, 400, 'a switched-off boost cannot be bought even by a direct request');
  eq((await sv([{ level: 2, price: 100 }, { level: 2, price: 200 }], 12)).s, 400, 'a level listed twice is refused'); eq((await sv([{ level: 1, price: 100 }], 12)).s, 400, 'a level below +2 is refused'); eq((await sv(all, 0)).s, 400, 'zero hours are refused');
  console.log('PASS: Tap Duel boosts and live duels (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
