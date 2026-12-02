'use strict';
process.env.PHONESTORE_REFERRAL_OPTIONAL = '1';   // these tests sign members up without an invitation code
// Members of another country: no MTN / Airtel; the owner's per-country numbers (any name the owner gives), USDT, a Manual Pay or USDT payout account, payouts always by hand with the local amount to send.
//   node test-fx-payments.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-fxpay-')), PORT = 3010 + Math.floor(Math.random() * 90), KEY = 'fxpay-admin-key-123456';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let phoneN = 0; const ph = () => '077' + String(1000000 + (++phoneN) * 37).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; }
const bal = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
const FX = require('./fx.js');
async function foreign(phone) { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token }; }
(async () => {
  await start();
  try {
    await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 10000, withdrawMultiple: 0, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, usdtRate: 3700, autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 0, autoApproveMaxSec: 0, autoApproveMaxAmount: 0 } }, null, true);
    await J('POST', '/admin/countries/save', { rates: { ng: 2.6, ke: 28 } }, null, true);
    let r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'UG MTN' }, null, true); eq(r.s, 200, 'MTN added');
    r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Airtel', accountNumber: '0701 000 222', accountName: 'UG Airtel' }, null, true); eq(r.s, 200, 'Airtel added');
    r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'OPay', accountNumber: '8012345678', accountName: 'Care NG', countries: ['ng'] }, null, true); eq(r.s, 200, 'OPay for Nigeria added'); const goId = r.j.id;
    r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'OPay', accountNumber: '0712 345 678', accountName: 'Care KE', countries: ['ke', 'tz'] }, null, true); eq(r.s, 200, 'OPay for Kenya and Tanzania added');
    r = await J('POST', '/admin/pay-channels/save', { network: 'USDT TRC20', accountNumber: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }, null, true); eq(r.s, 200, 'a USDT TRC20 wallet for everyone');
    r = await J('POST', '/admin/pay-channels/save', { network: 'USDT BEP20', accountNumber: '0x' + 'ab12'.repeat(10) }, null, true); eq(r.s, 200, 'and a USDT BEP20 wallet for everyone');
    const list = (await J('POST', '/admin/pay-channels/list', {}, null, true)).j.channels;
    eq(list.find(c => c.name === 'MTN').shownTo, ['ug'], 'MTN follows the old rule: Uganda only'); eq(list.find(c => c.name === 'OPay').shownTo, ['ng'], 'OPay shows to Nigeria'); eq(list.find(c => c.network === 'USDT TRC20').shownTo.length, 14, 'the wallet shows everywhere');
    const U = await member(), N = await foreign('+2348012345678'), K = await foreign('+254712345678'), Z = await foreign('+27821234567');
    const names = async t => { const x = (await J('GET', '/public/pay-channels', undefined, t)).j; return [x.manual.map(m => m.name), x.crypto.map(c => c.network), x.foreign]; };
    eq(await names(U.tok), [['MTN', 'Airtel'], ['USDT TRC20', 'USDT BEP20'], false], 'Uganda: MTN, Airtel and both USDT networks');
    eq(await names(N.tok), [['OPay'], ['USDT TRC20', 'USDT BEP20'], true], 'Nigeria: no MTN, no Airtel: the owner\'s own method, USDT TRC20 and USDT BEP20');
    eq(await names(K.tok), [['OPay'], ['USDT TRC20', 'USDT BEP20'], true], 'Kenya: its own method');
    eq(await names(Z.tok), [[], ['USDT TRC20', 'USDT BEP20'], true], 'South Africa (nothing added for it): USDT TRC20 and BEP20 only');
    // an order must follow the same rule
    r = await J('POST', '/deposit/manual/order', { amount: 4000, network: 'MTN', phone: '0772345678' }, N.tok); eq(r.s, 400, 'a Nigerian cannot order MTN even by asking for it');
    r = await J('POST', '/deposit/manual/order', { amount: 4000, network: 'OPay', phone: '8012345678' }, N.tok); eq([r.s, r.j.network, r.j.accountNumber, r.j.amount], [200, 'OPay', '8012345678', 4000], 'a Nigerian orders OPay for 4,000 naira');
    const dep = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.accountPhone === '+2348012345678');
    eq([dep.amount, dep.payCurrency, dep.payLocalAmount, dep.paySymbol], [10400, 'NGN', 4000, '₦'], 'the owner sees UGX 10,400 stored and NGN 4,000 to expect');
    await J('POST', '/deposit/manual/submit', { depositId: r.j.depositId, sms: 'ID :30556677889.' }, N.tok); await J('POST', '/admin/deposit/force-credit', { depositId: r.j.depositId }, null, true);
    r = await J('POST', '/deposit/manual/order', { amount: 40000, network: 'OPay', phone: '8012345678' }, N.tok); await J('POST', '/deposit/manual/submit', { depositId: r.j.depositId, sms: 'ID :30556677890.' }, N.tok); await J('POST', '/admin/deposit/force-credit', { depositId: r.j.depositId }, null, true);
    ok((await J('GET', '/account', null, N.tok)).j.account.walletBalance >= 44000, 'the Nigerian has naira');
    // the payout account of a foreign member
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'MTN Mobile Money', phone: '0772345678' }, N.tok); eq(r.s, 400, 'a Nigerian cannot save an MTN account: ' + r.j.message);
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Stanbic', phone: '1234567890' }, N.tok); eq(r.s, 400, 'nor a bank');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Manual Pay', phone: '??' }, N.tok); eq(r.s, 400, 'a Manual Pay account must look like one');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'Manual Pay', phone: '8012 345 678' }, N.tok); eq(r.s, 200, 'a Manual Pay account is saved');
    r = await J('GET', '/bank/list', null, N.tok); eq([r.j.accounts[0].network, r.j.accounts[0].phone], ['Manual Pay', '8012345678'], 'it shows in the list');
    r = await J('POST', '/bank/save', { holder: 'Uga Member', network: 'Manual Pay', phone: '0772345678' }, U.tok); eq(r.s, 400, 'a Ugandan cannot use a Manual Pay account');
    r = await J('POST', '/bank/save', { holder: 'Ann Member', network: 'USDT TRC20', phone: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }, K.tok); eq(r.s, 200, 'a foreign member can still use a USDT wallet');
    // withdraw to a Manual Pay account: by hand, never automatic
    r = await J('POST', '/withdraw/request', { amount: 10000, network: 'Manual Pay', phone: '8012345678' }, N.tok);
    eq([r.s, r.j.status, r.j.net], [200, 'success', 9000], 'the Nigerian withdraws 10,000 naira: 9,000 after the fee');
    const wid = r.j.withdrawalId;
    let w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid);
    eq([w.byHand, w.amount, w.net, w.payCurrency, w.payLocalNet, w.network, w.phone], [true, 26000, 23400, 'NGN', 9000, 'Manual Pay', '8012345678'], 'the owner sees UGX 26,000 / 23,400 and the 9,000 naira to send to Manual Pay account 8012345678');
    await sleep(6500); w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(x => x.id === wid); eq(w.status, 'pending', 'automatic approval never touches it');
    r = await J('POST', '/admin/withdraw/process', { withdrawalId: wid, expectManual: false }, null, true); eq([r.s, r.j.manual], [200, true], 'the owner marks it paid: ' + (r.j.message || ''));
    ok(/NGN 9000/.test(r.j.message), 'the message names the naira to send', r.j.message);
    r = await J('POST', '/withdraw/request', { amount: 10000, network: 'MTN Mobile Money', phone: '0772345678' }, N.tok); eq(r.s, 400, 'a Nigerian cannot withdraw to MTN');
    console.log('PASS: no MTN / Airtel outside Uganda; Manual Pay and USDT, per-country numbers, payouts by hand (' + checks + ' checks)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
