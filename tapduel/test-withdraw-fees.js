'use strict';
// WITHDRAWAL FEES come from a table of amount bands (Admin > Settings > Withdrawal fees), not a percentage: the row an amount falls in sets the fee in UGX, the server charges
// exactly that, the member app shows the same table, the owner can edit it (bad tables are refused), amounts outside the table are refused.
//   node test-withdraw-fees.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-fee-')), PORT = 5900 + Math.floor(Math.random() * 40), KEY = 'fee-admin-key-123456789012';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(money) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); const rg = await J('POST', '/register', { referralCode: '' }, su.j.token); ok(rg.s === 200, 'registered', rg.j);
  const r = await J('POST', '/admin/deposit', { userId: su.j.uid, amount: money, note: 'test' }, null, true); ok(r.s === 200, 'funded', r.j);
  const num = '07' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); const b = await J('POST', '/bank/save', { holder: 'Test Person', network: 'MTN Mobile Money', phone: num }, su.j.token); ok(b.s === 200, 'number saved', b.j);
  return { tok: su.j.token, uid: su.j.uid, num };
}
const ask = (m, amount) => J('POST', '/withdraw/request', { amount, network: 'MTN Mobile Money', phone: m.num }, m.tok);
const mine = async m => ((await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals || []).find(w => w.userId === m.uid);
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
  // the standard table is what members see
  const pub = (await J('GET', '/public/settings')).j.settings; eq(pub.withdrawFeeBands.length, 13, 'the standard table has 13 rows'); eq(pub.withdrawFeeBands[0], { min: 1000, max: 2500, fee: 400 }, 'first row'); eq(pub.withdrawFeeBands[12], { min: 4000001, max: 7000000, fee: 28000 }, 'last row');
  ok(pub.withdrawFeePct === undefined, 'no percentage fee is published any more');
  // every band charges its own fee (checked at both ends of three of them)
  const cases = [[1000, 400], [2500, 400], [2501, 550], [20000, 1050], [30000, 1050], [30001, 1400], [1000000, 15000], [4000001, 28000]];
  for (const [amt, fee] of cases) {
    const m = await member(amt + 1000); const r = await ask(m, amt); eq(r.s, 200, 'withdrawing ' + amt + ' is accepted'); const w = await mine(m);
    eq([w.amount, w.fee, w.net], [amt, fee, amt - fee], amt + ' costs ' + fee + ' and pays ' + (amt - fee));
  }
  // outside the table
  const lo = await member(5000); let r = await ask(lo, 500); eq(r.s >= 400, true, 'below the first row is refused'); ok(/Minimum withdraw/.test(r.j.message || ''), 'with the minimum named', r.j);
  const hi = await member(9000000); r = await ask(hi, 7000001); ok(r.s >= 400 && /Maximum withdraw/.test(r.j.message || ''), 'above the last row is refused with the maximum named', r.j);
  eq((await ask(hi, 7000000)).s, 200, 'the biggest amount in the table is accepted'); eq((await mine(hi)).fee, 28000, 'and costs the last row\'s fee');
  // the owner edits the table: bad tables are refused, a good one is used at once
  { const OLD = [[1000, 2500, 350], [2501, 5000, 500], [5001, 15000, 750], [15001, 30000, 950], [30001, 45000, 1250], [45001, 60000, 1600], [60001, 125000, 2200], [125001, 250000, 4000], [250001, 500000, 7500], [500001, 1000000, 13500], [1000001, 2000000, 17000], [2000001, 4000000, 21000], [4000001, 7000000, 25000]].map(([min, max, fee]) => ({ min, max, fee }));
    eq((await J('POST', '/admin/settings/update', { settings: { withdrawFeeBands: OLD } }, null, true)).s, 200, 'the previous standard table can still be saved');
    let up = null; for (let i = 0; i < 40; i++) { up = (await J('GET', '/public/settings')).j.settings.withdrawFeeBands; if (up && up[0] && up[0].fee === 400) break; await sleep(300); }
    eq([up[0].fee, up[12].fee], [400, 28000], 'an untouched copy of the previous standard table is replaced by the current standard table'); }
  const bad = async rows => (await J('POST', '/admin/settings/update', { settings: { withdrawFeeBands: rows } }, null, true)).s;
  eq(await bad([]), 400, 'an empty table is refused'); eq(await bad([{ min: 1000, max: 500, fee: 10 }]), 400, 'a row whose biggest is below its smallest is refused');
  eq(await bad([{ min: 1000, max: 5000, fee: 10 }, { min: 4000, max: 9000, fee: 20 }]), 400, 'overlapping rows are refused'); eq(await bad([{ min: 1000, max: 5000, fee: 1000 }]), 400, 'a fee that eats the whole amount is refused');
  eq(await bad([{ min: 1000, max: 5000, fee: 1.5 }]), 400, 'a fee with a decimal point is refused');
  eq(await bad([{ min: 1000, max: 10000, fee: 100 }, { min: 10001, max: 50000, fee: 600 }]), 200, 'a clean two-row table is accepted');
  const pub2 = (await J('GET', '/public/settings')).j.settings; eq(pub2.withdrawFeeBands.length, 2, 'members now see the owner\'s table');
  const m2 = await member(60000); eq((await ask(m2, 20000)).s, 200, 'withdrawing 20,000 under the new table'); eq((await mine(m2)).fee, 600, 'costs the new row\'s fee');
  const m3 = await member(60000); r = await ask(m3, 60000); ok(r.s >= 400 && /Maximum withdraw is UGX 50,000/.test(r.j.message || ''), 'the new table\'s top is the new maximum', r.j);
  // automatic withdrawals are on by default and members are told "1 to 5 minutes"
  const pub3 = (await J('GET', '/public/settings')).j.settings; eq(pub3.withdrawEta, '1 to 5 minutes', 'members are told withdrawals take 1 to 5 minutes');
  ok(!('autoApproveMinSec' in pub3), 'the owner\'s wait limits are never sent to phones');
  const m4 = await member(60000); r = await ask(m4, 20000); ok(/processed in 1 to 5 minutes/.test(r.j.message || ''), 'the request answer says it is processed in 1 to 5 minutes', r.j);
  const st = (await J('GET', '/admin/settings', undefined, null, true)).j.settings; ok(st.autoApproveWithdrawalsEnabled === true && st.autoApproveMinSec === 60 && st.autoApproveMaxSec === 300, 'automatic withdrawals: on, 60 to 300 seconds', [st.autoApproveWithdrawalsEnabled, st.autoApproveMinSec, st.autoApproveMaxSec]);
  await J('POST', '/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: false } }, null, true);
  eq((await J('GET', '/public/settings')).j.settings.withdrawEta, '', 'with automatic withdrawals off no promise of minutes is made');
  const m5 = await member(60000); r = await ask(m5, 20000); ok(!/minutes/.test(r.j.message || '') && r.s === 200, 'and the answer says we will process it shortly', r.j);
  console.log('PASS: withdrawal fee table (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
