'use strict';
// TAP DUEL against the COMPUTER on the real server: a member can play the computer at any time; the computer "stakes" (a member who beats it is paid exactly as against a person,
// a member who loses leaves the entry fee with the house); it never has an account, a wallet, a rank or a record of its own; the owner sets how good it is (easy / medium / hard / very
// hard) and can switch it off; its rounds are kept out of the Ranks when the owner says so; and nothing is paid twice.
//   node test-tap-duel-computer.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-cpu-')), PORT = 5700 + Math.floor(Math.random() * 90), KEY = 'cpu-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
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
async function untilPhase(m, seat, phase, ms) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 15000)) { r = await sync(m, seat, 0); if (r.j && r.j.phase === phase) return r.j; await sleep(120); } throw new Error('never reached ' + phase + ' ' + JSON.stringify(r && r.j)); }
const bal = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
const save = (o) => J('POST', '/admin/tapduel/save', Object.assign({ enabled: true, stakes: [5000], seconds: [2], feePct: 10, maxTps: 12, needsDeposit: true }, o), null, true);
// one round against the computer; the member taps `rate` a second (0 = does not tap)
async function vsComputer(m, v, rate) {
  const r = await J('POST', '/duel/join', { tier: 0, seconds: 2, v, computer: true }, m.tok); ok(r.s === 200, 'joined the computer', r.j);
  const seat = r.j.seat; await untilPhase(m, seat, 'live'); const t0 = Date.now();
  while (Date.now() - t0 < 2300) { const el = (Date.now() - t0) / 1000; await sync(m, seat, Math.floor(Math.min(el, 2) * rate)); await sleep(150); }
  return { first: r.j, done: await untilPhase(m, seat, 'done'), seat };
}
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  eq((await save({ computerOn: true, computerLevel: 'easy', computerRanks: true })).s, 200, 'saved with the computer on, easy');
  eq((await save({ computerLevel: 'impossible' })).s, 400, 'an unknown level is refused');
  const adm = (await J('GET', '/admin/tapduel', undefined, null, true)).j;
  eq([adm.computerOn, adm.computerLevel, adm.computerRanks], [true, 'easy', true], 'the owner sees the computer settings');
  const A = await member(100000), C = await member(0);
  const v = (await J('GET', '/duel/config', undefined, A.tok)).j; eq(v.computer, true, 'the lobby is told the computer is on');
  // ---- a member beats the easy computer: paid like a win against a person (both entry fees less 10% of the loser's) ----
  let b0 = await bal(A); const w = await vsComputer(A, v.v, 11);
  eq(w.first.vs, 'computer', 'the match is marked as against the computer'); eq(w.first.opp.tag, 'Computer', 'the opponent is called Computer'); ok(w.first.phase !== 'searching', 'no searching: the computer is always there', w.first.phase);
  eq(w.done.result, 'win', 'tapping fast beats the easy computer'); ok(w.done.oppTaps > 0 && w.done.oppTaps < w.done.myTaps, 'the computer made some taps, fewer than the member', [w.done.myTaps, w.done.oppTaps]);
  await sleep(400); eq(await bal(A), b0 - 5000 + 9500, 'the member paid 5,000 and was paid 9,500 once');
  // ---- the member loses to a very hard computer that is not tapped against: the entry fee stays with the house ----
  eq((await save({ computerLevel: 'veryhard' })).s, 200, 'very hard');
  b0 = await bal(A); const l = await vsComputer(A, v.v, 0);
  eq(l.done.result, 'lose', 'not tapping loses to the computer'); ok(l.done.oppTaps >= 12, 'a very hard computer taps fast', l.done.oppTaps); await sleep(400);
  eq(await bal(A), b0 - 5000, 'the member lost the entry fee, nothing else moved');
  // ---- the three top levels: all are accepted, the owner sees the one saved, and a master hard computer (with the tap limit raised) taps faster than any person ----
  for (const lv of ['superhard', 'grandhard', 'masterhard']) { eq((await save({ computerLevel: lv, maxTps: 20 })).s, 200, lv + ' is accepted'); eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.computerLevel, lv, 'the owner sees ' + lv); }
  b0 = await bal(A); const mh = await vsComputer(A, v.v, 0);
  eq(mh.done.result, 'lose', 'a master hard computer beats someone who does not tap'); ok(mh.done.oppTaps >= 16, 'a master hard computer taps faster than very hard', mh.done.oppTaps); await sleep(400);
  eq(await bal(A), b0 - 5000, 'the member lost the entry fee, nothing else moved');
  eq((await save({ computerLevel: 'veryhard', maxTps: 12 })).s, 200, 'back to very hard with the standard limit');
  // ---- the computer never becomes an account, and is not on the Ranks ----
  const rk = (await J('GET', '/ranks?size=100', undefined, A.tok)).j;
  ok(rk.rows.length === 1 && !JSON.stringify(rk).toLowerCase().includes('computer'), 'the Ranks hold only the one human', rk.rows.length);
  eq([rk.me.won, rk.me.taps > 0], [4500, true], 'the member\'s own win (4,500 profit) and taps count');
  eq((await J('GET', '/admin/users', undefined, null, true)).j.users.some(u => /computer/i.test(u.id + '')), false, 'there is no computer account');
  // ---- the house record ----
  const st = (await J('GET', '/admin/tapduel', undefined, null, true)).j.computerStats;
  eq([st.played, st.playerWon, st.computerWon, st.draws, st.houseNet], [3, 1, 2, 0, -4500 + 5000 + 5000], 'the owner\'s record: 1 member win, 2 computer wins, the house is up 5,500');
  // ---- the owner keeps these rounds off the Ranks ----
  eq((await save({ computerRanks: false, computerLevel: 'easy' })).s, 200, 'ranks off for the computer');
  const w2 = await vsComputer(A, v.v, 11); eq(w2.done.result, 'win', 'a win'); await sleep(500);
  const rk2 = (await J('GET', '/ranks?size=100', undefined, A.tok)).j; eq(rk2.me.won, 4500, 'this win did not move the ranks');
  eq((await J('GET', '/account', undefined, A.tok)).j.account.totalEarned, 4500, 'nor the member\'s total earned');
  // ---- the owner switches the computer off: nothing is taken ----
  eq((await save({ computerOn: false })).s, 200, 'computer off'); b0 = await bal(A);
  const off = await J('POST', '/duel/join', { tier: 0, seconds: 2, v: v.v, computer: true }, A.tok); eq([off.s, off.j.code], [400, 'NO_COMPUTER'], 'refused politely'); eq(await bal(A), b0, 'no entry fee was taken');
  eq((await J('GET', '/duel/config', undefined, A.tok)).j.computer, false, 'the lobby hides the button');
  // ---- not enough money: refused like any duel ----
  await save({ computerOn: true }); const poor = await J('POST', '/duel/join', { tier: 0, seconds: 2, v: v.v, computer: true }, C.tok); ok(poor.s !== 200, 'a member with no money cannot play the computer', poor.j);
  // ---- the live board never shows a round against the computer as a duel between players ----
  const live = (await J('GET', '/duel/live', undefined, A.tok)).j; ok(!JSON.stringify(live).toLowerCase().includes('computer'), 'the live duels list has no computer rounds');
  console.log('PASS: Tap Duel computer opponent (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
