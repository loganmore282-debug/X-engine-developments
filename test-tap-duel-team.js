'use strict';
// TAP DUEL TEAM REWARDS on the real server: when a decisive duel ends, the house fee is shared with the players' teams. Each player "earns" half of the fee; that half
// pays the player's inviter (level 1), the inviter's inviter (level 2) and the next (level 3) the owner's percentages (20 / 5 / 1 by default). A draw has no fee and
// no reward. Every reward is paid once, shows in the payee's records as "Level N reward", and counts in their team statistics.
//   node test-tap-duel-team.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-team-')), PORT = 5400 + Math.floor(Math.random() * 90), KEY = 'team-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(code, money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const rg = await J('POST', '/register', { referralCode: code || '' }, su.j.token); ok(rg.s === 200, 'registered', rg.j);
  const a = (await J('GET', '/account', undefined, su.j.token)).j.account;
  if (money) { const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j); }
  return { tok: su.j.token, uid: su.j.uid, code: a.referralCode };
}
const wallet = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
const sync = (m, seat, taps) => J('POST', '/duel/sync', { seat, taps }, m.tok);
async function untilPhase(m, seat, phase, ms) { const t0 = Date.now(); let r; while (Date.now() - t0 < (ms || 15000)) { r = await sync(m, seat, 0); if (r.j && r.j.phase === phase) return r.j; await sleep(120); } throw new Error('never reached ' + phase); }
async function duel(A, B, rateA, rateB, v) {
  let r = await J('POST', '/duel/join', { tier: 0, seconds: 2, v }, A.tok); const sa = r.j.seat; r = await J('POST', '/duel/join', { tier: 0, seconds: 2, v }, B.tok); const sb = r.j.seat;
  await untilPhase(A, sa, 'live'); const t0 = Date.now();
  while (Date.now() - t0 < 2300) { const el = (Date.now() - t0) / 1000; await sync(A, sa, Math.floor(Math.min(el, 2) * rateA)); await sync(B, sb, Math.floor(Math.min(el, 2) * rateB)); await sleep(150); }
  return [await untilPhase(A, sa, 'done'), await untilPhase(B, sb, 'done')];
}
const rewards = async m => ((await J('GET', '/transactions', undefined, m.tok)).j.transactions || []).filter(t => t.type === 'commission');
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [5000], seconds: [2], feePct: 10, maxTps: 12, needsDeposit: true }, null, true)).s, 200, 'the owner sets one stake of 5,000 and a 10% house fee');
  // a chain of four members and an outsider
  const R1 = await member('', 0), R2 = await member(R1.code, 0), R3 = await member(R2.code, 0), P = await member(R3.code, 50000), X = await member('', 50000);
  const v = (await J('GET', '/duel/config', undefined, P.tok)).j.v;
  const w0 = [await wallet(R1), await wallet(R2), await wallet(R3)];
  // P (invited by R3, whose inviter is R2, whose inviter is R1) beats X: fee 500, P's half is 250 -> R3 20% = 50, R2 5% = 12, R1 1% = 2
  const [rp, rx] = await duel(P, X, 9, 3, v); eq([rp.result, rx.result], ['win', 'lose'], 'P wins');
  await sleep(800);
  eq([await wallet(R3), await wallet(R2), await wallet(R1)], [w0[2] + 50, w0[1] + 12, w0[0] + 2], 'the three levels were paid 50, 12 and 2 (20%, 5% and 1% of the 250 that is P\'s half of the 500 fee)');
  let rw = await rewards(R3); eq([rw.length, rw[0].amount, rw[0].description, rw[0].commissionLevel], [1, 50, 'Level 1 reward', 0], 'R3 has a "Level 1 reward" row');
  rw = await rewards(R2); eq([rw.length, rw[0].amount, rw[0].description], [1, 12, 'Level 2 reward'], 'R2 has a "Level 2 reward" row');
  rw = await rewards(R1); eq([rw.length, rw[0].amount, rw[0].description], [1, 2, 'Level 3 reward'], 'R1 has a "Level 3 reward" row');
  const ts = (await J('GET', '/team/stats', undefined, R3.tok)).j; eq([ts.teamCommission, ts.levelCommission.l1], [50, 50], 'it shows in R3\'s team statistics');
  eq((await rewards(X)).length, 0, 'X has nobody above them, so nothing was paid for X\'s half');
  // the same duel is never paid twice (a retry of the settlement, a restart)
  await sleep(500); eq([await wallet(R3), await wallet(R2), await wallet(R1)], [w0[2] + 50, w0[1] + 12, w0[0] + 2], 'still paid once');
  // a draw has no fee, so no reward
  const [d1, d2] = await duel(P, X, 5, 5, v); eq([d1.result, d2.result], ['draw', 'draw'], 'a draw'); await sleep(600);
  eq([await wallet(R3), await wallet(R2), await wallet(R1)], [w0[2] + 50, w0[1] + 12, w0[0] + 2], 'a draw pays nobody');
  // X wins the next one: X has no team, P's team gets nothing for P's losing half? (each player earns half of the fee for their own team: P's half goes to R3, R2, R1 again)
  const [x1] = await duel(X, P, 9, 3, v); eq(x1.result, 'win', 'X wins this time'); await sleep(800);
  eq([await wallet(R3), await wallet(R2), await wallet(R1)], [w0[2] + 100, w0[1] + 24, w0[0] + 4], 'P\'s team earns its share of every decisive duel P plays, win or lose');
  // EVERY decisive duel pays, not only the first: P plays four more decisive duels (wins and losses); the team's totals count each one
  const rwBefore = (await rewards(R3)).length; let owed = 0;
  for (let i = 0; i < 4; i++) { const [q1] = await duel(i % 2 ? X : P, i % 2 ? P : X, 9, 3, v); eq(q1.result, 'win', 'decisive duel ' + (i + 1)); owed++; await sleep(600); }
  eq((await rewards(R3)).length - rwBefore, owed, 'R3 got a reward for each of the ' + owed + ' decisive duels');
  const t3 = (await J('GET', '/team/stats', undefined, R3.tok)).j, t2 = (await J('GET', '/team/stats', undefined, R2.tok)).j, t1 = (await J('GET', '/team/stats', undefined, R1.tok)).j;
  eq([t3.totalTeam, t2.totalTeam, t1.totalTeam], [1, 2, 3], 'Total players counts the whole team: R3 has 1 (P), R2 has 2, R1 has 3');
  const sum = async m => (await rewards(m)).reduce((a, r) => a + r.amount, 0);
  eq([t3.teamCommission, t2.teamCommission, t1.teamCommission], [await sum(R3), await sum(R2), await sum(R1)], 'Total rewards equals the rewards actually paid, at every level');
  eq([t3.levelCommission.l1, t2.levelCommission.l2, t1.levelCommission.l3], [await sum(R3), await sum(R2), await sum(R1)], 'each level card shows what that level paid');
  console.log('PASS: Tap Duel team rewards (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
