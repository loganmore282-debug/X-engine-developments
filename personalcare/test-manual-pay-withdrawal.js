'use strict';
// MANUAL PAY payout account (the Ethiopia shape) and withdrawals to it: the member saves an account number on the Wallet page, withdraws, the owner sends the money by hand
// and marks it paid. Nothing ever sends or auto-approves it. The real server.js as a child process.
//   node test-manual-pay-withdrawal.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mpwd-')), PORT = 3300 + Math.floor(Math.random() * 90), KEY = 'mpwd-admin-key-12345';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let phoneN = 0; const ph = () => '77' + String(1000000 + (++phoneN) * 37).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; }
const bal = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
// give a member money the way the app does: a Manual Pay claim the owner approves
async function fund(m, amount) {
  const o = await J('POST', '/deposit/manual/order', { amount, network: 'Wave', phone: '772345678' }, m.tok);
  await J('POST', '/deposit/manual/submit', { depositId: o.j.depositId, sms: 'ID :30' + Math.floor(Math.random() * 1e9) + '.' }, m.tok);
  await J('POST', '/admin/deposit/force-credit', { depositId: o.j.depositId }, null, true);
}
(async () => {
  await start();
  try {
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Wave', accountNumber: '77 100 01 11', accountName: 'PersonalCare Wave' }, null, true);
    let r = await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 10000, withdrawMultiple: 0, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 0, autoApproveMaxSec: 0, autoApproveMaxAmount: 0 } }, null, true);
    eq(r.s, 200, 'settings set: ' + JSON.stringify(r.j).slice(0, 120));
    const A = await member(), B = await member();
    await fund(A, 100000); await fund(B, 50000);
    const b0 = await bal(A.tok); ok(b0 >= 100000, 'the member has money', b0);
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT TRC20', phone: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }, A.tok); eq(r.s, 400, 'a USDT wallet is refused: only Manual Pay exists');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Manual Pay', phone: '!!' }, A.tok); eq(r.s, 400, 'a wrong account number is refused');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Manual Pay', phone: '77 200 02 22' }, A.tok); eq(r.s, 200, 'a Manual Pay account is saved');
    r = await J('GET', '/bank/list', null, A.tok); eq([r.j.accounts.length, r.j.accounts[0].network], [1, 'Manual Pay'], 'it shows in the list'); const acct = r.j.accounts[0].phone;
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Manual Pay', phone: '770003333' }, A.tok); eq(r.s, 200, 'saving again edits the one payout account');
    r = await J('GET', '/bank/list', null, A.tok); eq([r.j.accounts.length, r.j.accounts[0].phone], [1, '770003333'], 'still one account');
    r = await J('POST', '/withdraw/request', { amount: 20000, network: 'Manual Pay', phone: '779999999' }, A.tok); eq([r.s, r.j.code], [400, 'UNBOUND_ACCOUNT'], 'only the saved account can be paid');
    r = await J('POST', '/withdraw/request', { amount: 37000, network: 'Manual Pay', phone: '770003333' }, A.tok);
    eq([r.s, r.j.status, r.j.net, r.j.usdt, r.j.usdtAmount], [200, 'success', 33300, undefined, undefined], 'ETB 37,000 less the 10% fee = 33,300, with no USDT fields');
    eq(await bal(A.tok), b0 - 37000, 'the wallet is debited');
    const wid = r.j.withdrawalId;
    let w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid);
    eq([w.network, w.phone, w.status, w.byHand, w.crypto, w.usdtAmount], ['Manual Pay', '770003333', 'pending', true, undefined, undefined], 'the owner sees the account to pay, by hand');
    await sleep(6500);
    w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid);
    eq(w.status, 'pending', 'the automatic approval never touches a Manual Pay payout');
    r = await J('POST', '/admin/withdraw/process', { withdrawalId: wid, expectManual: true }, null, true);
    eq([r.s, r.j.status, r.j.manual], [200, 'success', true], 'the owner marks it paid: ' + (r.j.message || ''));
    w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid);
    eq([w.status, w.payoutMethod], ['processed', 'manual'], 'it is processed, by hand');
    r = await J('POST', '/admin/withdraw/process', { withdrawalId: wid, expectManual: true }, null, true); eq(r.s, 400, 'a second tap pays nothing more');
    r = await J('POST', '/withdraw/request', { amount: 20000, network: 'Manual Pay', phone: '770003333' }, A.tok); eq(r.s, 200, 'a second request');
    const w2 = r.j.withdrawalId;
    r = await J('POST', '/admin/withdraw/reject', { withdrawalId: w2 }, null, true); eq(r.s, 200, 'the owner rejects it');
    eq(await bal(A.tok), b0 - 37000, 'and the member is refunded in full');
    r = await J('POST', '/withdraw/request', { amount: 20000, network: 'Manual Pay', phone: '770003333' }, A.tok); const w3 = r.j.withdrawalId;
    r = await J('POST', '/admin/withdraw/quick-approve', { withdrawalId: w3, pushToken: 'x'.repeat(20), secret: 'y' }, null, false); eq(r.s, 404, 'there is no quick approve any more: nothing can pay a payout by itself');
    r = await J('POST', '/admin/withdraw/reject', { withdrawalId: w3 }, null, true); eq(r.s, 200, 'cleanup');
    console.log('PASS: Manual Pay payout accounts and withdrawals (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
