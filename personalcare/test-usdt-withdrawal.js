process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Senegal
'use strict';
// USDT wallet addresses (TRC20 / BEP20) as the payout account, and withdrawals to them: the member saves an address on the Wallet page, withdraws, the owner sends the USDT by hand
// and marks it paid. Nothing ever sends or auto-approves it. The real server.js as a child process.
//   node test-usdt-withdrawal.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-usdtwd-')), PORT = 3300 + Math.floor(Math.random() * 90), KEY = 'usdtwd-admin-key-12345';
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
let phoneN = 0; const ph = () => '077' + String(1000000 + (++phoneN) * 37).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; }
const bal = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
const T1 = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', B1 = '0x' + 'ab12'.repeat(10);
// give a member money the way the app does: a Manual Pay claim the owner approves
async function fund(m, amount) {
  const o = await J('POST', '/deposit/manual/order', { amount, network: 'MTN', phone: '0772345678' }, m.tok);
  await J('POST', '/deposit/manual/submit', { depositId: o.j.depositId, sms: 'ID :30' + Math.floor(Math.random() * 1e9) + '.' }, m.tok);
  await J('POST', '/admin/deposit/force-credit', { depositId: o.j.depositId }, null, true);
}
(async () => {
  await start();
  try {
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'PersonalCare MTN' }, null, true);
    let r = await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 10000, withdrawMultiple: 0, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, usdtRate: 3700, autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 0, autoApproveMaxSec: 0, autoApproveMaxAmount: 0 } }, null, true);
    eq(r.s, 200, 'settings set: ' + JSON.stringify(r.j).slice(0, 120));
    const A = await member(), B = await member();
    await fund(A, 100000); await fund(B, 50000);
    const b0 = await bal(A.tok); ok(b0 >= 100000, 'the member has money', b0);
    // saving the address
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT TRC20', phone: 'not-an-address' }, A.tok); eq(r.s, 400, 'a wrong Tron address is refused');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT BEP20', phone: T1 }, A.tok); eq(r.s, 400, 'a Tron address under BEP20 is refused');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT TRC20', phone: T1 }, A.tok); eq(r.s, 200, 'a TRC20 address is saved as the payout account');
    r = await J('GET', '/bank/list', null, A.tok); eq([r.j.accounts.length, r.j.accounts[0].network, r.j.accounts[0].phone, r.j.accounts[0].kind], [1, 'USDT TRC20', T1, 'crypto'], 'it shows in the list');
    r = await J('POST', '/bank/save', { holder: 'Bob Member', network: 'USDT TRC20', phone: T1 }, B.tok); eq([r.s, r.j.code], [409, 'WALLET_TAKEN'], 'the same address cannot be used by two members');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT BEP20', phone: B1 }, A.tok); eq(r.s, 200, 'saving again edits the one payout account (now BEP20)');
    r = await J('GET', '/bank/list', null, A.tok); eq([r.j.accounts.length, r.j.accounts[0].network], [1, 'USDT BEP20'], 'still one account');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT TRC20', phone: T1 }, A.tok); eq(r.s, 200, 'and back to TRC20');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'MTN Mobile Money', phone: '0772345678' }, A.tok); eq(r.s, 200, 'a mobile money number can replace it');
    r = await J('GET', '/bank/list', null, A.tok); ok(r.j.accounts[0].kind === undefined || r.j.accounts[0].kind === null, 'and the old crypto flag is gone', r.j.accounts[0]);
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT TRC20', phone: T1 }, A.tok); eq(r.s, 200, 'TRC20 again for the withdrawal');
    // withdrawing to it
    r = await J('POST', '/withdraw/request', { amount: 37000, network: 'USDT TRC20', phone: 'T-not-saved-address' }, A.tok); eq([r.s, r.j.code], [400, 'UNBOUND_ACCOUNT'], 'only the saved address can be paid');
    await J('POST', '/admin/settings/update', { settings: { usdtRate: 0 } }, null, true);
    r = await J('POST', '/withdraw/request', { amount: 37000, network: 'USDT TRC20', phone: T1 }, A.tok); eq(r.s, 400, 'with no USDT rate set, a USDT withdrawal is refused: ' + r.j.message); eq(await bal(A.tok), b0, 'and nothing was taken');
    await J('POST', '/admin/settings/update', { settings: { usdtRate: 3700 } }, null, true);
    r = await J('POST', '/withdraw/request', { amount: 37000, network: 'USDT TRC20', phone: T1 }, A.tok);
    eq([r.s, r.j.status, r.j.net, r.j.usdt, r.j.usdtAmount], [200, 'success', 33300, true, 9], 'UGX 37,000 less the 10% fee = UGX 33,300 = 9 USDT (rounded down)');
    eq(await bal(A.tok), b0 - 37000, 'the wallet is debited');
    const wid = r.j.withdrawalId;
    let w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid);
    eq([w.crypto, w.usdtAmount, w.usdtRate, w.network, w.phone, w.status], [true, 9, 3700, 'USDT TRC20', T1, 'pending'], 'the owner sees the wallet, the network and the USDT to send');
    // nothing sends it by itself
    await sleep(6500);
    w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid);
    eq(w.status, 'pending', 'the automatic approval never touches a USDT payout');
    // a stale-mode check does not block the owner marking it paid, and it is recorded as paid by hand
    r = await J('POST', '/admin/withdraw/process', { withdrawalId: wid, expectManual: true }, null, true);
    eq([r.s, r.j.status, r.j.manual], [200, 'success', true], 'the owner marks it paid: ' + (r.j.message || ''));
    ok(/9 USDT/.test(r.j.message), 'the message names the USDT', r.j);
    w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid);
    eq([w.status, w.payoutMethod], ['processed', 'manual'], 'it is processed, by hand');
    r = await J('POST', '/admin/withdraw/process', { withdrawalId: wid, expectManual: true }, null, true); eq(r.s, 400, 'a second tap pays nothing more');
    // reject refunds in full
    r = await J('POST', '/withdraw/request', { amount: 20000, network: 'USDT TRC20', phone: T1 }, A.tok); eq(r.s, 200, 'a second request');
    const w2 = r.j.withdrawalId;
    r = await J('POST', '/admin/withdraw/reject', { withdrawalId: w2 }, null, true); eq(r.s, 200, 'the owner rejects it');
    eq(await bal(A.tok), b0 - 37000, 'and the member is refunded in full');
    // the lock-screen approve refuses it
    r = await J('POST', '/withdraw/request', { amount: 20000, network: 'USDT TRC20', phone: T1 }, A.tok); const w3 = r.j.withdrawalId;
    r = await J('POST', '/admin/withdraw/quick-approve', { withdrawalId: w3, pushToken: 'x'.repeat(20), secret: 'y' }, null, false); ok([401, 409].includes(r.s), 'quick approve cannot pay a USDT payout', r.s);
    r = await J('POST', '/admin/withdraw/reject', { withdrawalId: w3 }, null, true); eq(r.s, 200, 'cleanup');
    // an ordinary mobile money withdrawal is untouched
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'MTN Mobile Money', phone: '0772345678' }, A.tok);
    r = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Mobile Money', phone: '0772345678' }, A.tok);
    eq([r.s, r.j.usdt], [200, undefined], 'a mobile money withdrawal is unchanged (no USDT fields)');
    console.log('PASS: USDT wallet addresses as payout accounts and withdrawals (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
