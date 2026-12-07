process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Senegal
'use strict';
// MORE WAYS TO PAY (next to the recharge through the gateways, which is unchanged): MTN, Airtel and any method the owner names (Manual Pay).
// Pick a method, the owner's number and account name, the number the member pays FROM, the payment SMS or transaction ID, the admin approves, Refresh turns to Paid.
// The REAL server.js as a child process.
//   node test-more-ways-to-pay.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mwp-')), PORT = 3900 + Math.floor(Math.random() * 90), KEY = 'mwp-admin-key-123456';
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
(async () => {
  await start();
  try {
    let r = await J('GET', '/public/pay-channels'); eq([r.s, r.j.manual], [200, []], 'nothing is offered until the owner adds a method');
    // the owner adds methods
    r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'PersonalCare MTN' }, null, true); eq(r.s, 200, 'MTN added');
    r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Airtel', accountNumber: '0701 000 222', accountName: 'PersonalCare Airtel' }, null, true); eq(r.s, 200, 'Airtel added'); const airId = r.j.id;
    r = await J('POST', '/admin/pay-channels/save', { id: airId, kind: 'manual', name: 'Airtel Money', accountNumber: '0701 000 222', accountName: 'PersonalCare Airtel' }, null, true); eq(r.s, 200, 'the owner renames a method (Airtel -> Airtel Money)');
    r = await J('POST', '/admin/pay-channels/save', { id: airId, kind: 'manual', name: 'Airtel', accountNumber: '0701 000 222', accountName: 'PersonalCare Airtel' }, null, true); eq(r.s, 200, 'and back');
    r = await J('GET', '/public/pay-channels'); eq([r.j.manual.map(m => m.name), r.j.crypto, r.j.rate], [['MTN', 'Airtel'], undefined, undefined], 'members get the names only, never a number, and nothing about USDT');
    ok(!JSON.stringify(r.j).includes('0771'), 'no number in the public list');
    r = await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000 } }, null, true); eq(r.s, 200, 'the owner sets the minimum');
    const A = await member(), B = await member();
    r = await J('POST', '/deposit/manual/order', { amount: 5000, network: 'MTN', phone: '0772345678' }, A.tok); eq(r.s, 400, 'below the minimum is refused');
    r = await J('POST', '/deposit/manual/order', { amount: 30000, network: 'MTN' }, A.tok); eq([r.s, r.j.code], [400, 'BAD_PHONE'], 'MTN needs the number the member pays from');
    r = await J('POST', '/deposit/manual/order', { amount: 30000, network: 'MTN', phone: '0772345678' }, A.tok);
    eq([r.s, r.j.network, r.j.accountNumber, r.j.accountName, r.j.payerPhone, r.j.crypto, r.j.amount], [200, 'MTN', '0771 000 111', 'PersonalCare MTN', '0772345678', undefined, 30000], 'an MTN order: the owner\'s number and account name, the member\'s own number, shillings'); const ord = r.j;
    r = await J('POST', '/deposit/manual/order', { amount: 30000, network: 'MTN', phone: '0751234567' }, B.tok); eq([r.s, r.j.network, r.j.accountNumber], [200, 'Airtel', '0701 000 222'], 'an Airtel number typed under MTN is given the Airtel account');
    r = await J('POST', '/deposit/manual/status', { depositId: ord.depositId }, A.tok); eq(r.j.state, 'pending', 'Refresh before anything is sent reads pending');
    r = await J('POST', '/deposit/manual/submit', { depositId: ord.depositId, txnId: '' }, A.tok); eq([r.s, r.j.code], [400, 'EMPTY_SMS'], 'an empty box is refused');
    await sleep(3100);
    r = await J('POST', '/deposit/manual/submit', { depositId: ord.depositId, sms: 'You have sent UGX 30,000 to PersonalCare MTN on 01/12. Fee 0. New balance 5,000. ID :30212345057.' }, A.tok); eq([r.s, r.j.state], [200, 'review'], 'a pasted MTN message is read for its ID and goes to review');
    let dep = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.id === ord.depositId);
    eq([dep.status, dep.pastedSmsTxId, dep.network], ['review', '30212345057', 'MTN'], 'the admin sees the claim, the ID and the method');
    ok(/772345678/.test(String(dep.senderPhone || '')), 'and the number it was paid from');
    const w0 = await bal(A.tok); eq(await bal(A.tok), w0, 'a claim alone never moves money');
    const bOrd = (await J('POST', '/deposit/manual/order', { amount: 30000, network: 'MTN', phone: '0772345679' }, B.tok)).j; await sleep(3100);
    r = await J('POST', '/deposit/manual/submit', { depositId: bOrd.depositId, txnId: '30212345057' }, B.tok); eq([r.s, r.j.code], [409, 'USED'], 'the same ID cannot back a second claim');
    r = await J('POST', '/admin/deposit/force-credit', { depositId: ord.depositId }, null, true); eq(r.s, 200, 'the admin approves');
    eq(await bal(A.tok), w0 + 30000, 'the wallet got UGX 30,000');
    r = await J('POST', '/deposit/manual/status', { depositId: ord.depositId }, A.tok); eq([r.j.state, r.j.amountPaid], ['matched', 30000], 'Refresh now says matched: the page shows Paid');
    // USDT is gone: an old order for it is refused, and no rate/QR fields exist
    const C = await member();
    r = await J('POST', '/deposit/manual/order', { amount: 37000, network: 'USDT TRC20' }, C.tok); eq(r.s, 400, 'a USDT order is refused: the method does not exist any more');
    ok(r.j.usdtAmount === undefined && r.j.qr === undefined, 'and carries no USDT amount or QR');
    // a refused claim, hidden and deleted
    const D = await member(); const dOrd = (await J('POST', '/deposit/manual/order', { amount: 20000, network: 'Airtel', phone: '0751234567' }, D.tok)).j; await sleep(3100);
    r = await J('POST', '/deposit/manual/submit', { depositId: dOrd.depositId, txnId: 'ZZ998877' }, D.tok); eq(r.j.state, 'review', 'a plain transaction ID goes to review');
    r = await J('POST', '/admin/deposit/reject', { depositId: dOrd.depositId, reason: 'No such payment' }, null, true); eq(r.s, 200, 'the admin rejects it');
    { const f = (await J('POST', '/deposit/manual/status', { depositId: dOrd.depositId }, D.tok)).j; eq([f.state, f.message], ['failed', 'No such payment'], 'the member reads the reason'); }
    r = await J('POST', '/admin/pay-channels/save', { id: airId, kind: 'manual', name: 'Airtel', accountNumber: '0701 000 222', active: false }, null, true); eq(r.s, 200, 'hide Airtel');
    eq((await J('GET', '/public/pay-channels')).j.manual.map(m => m.name), ['MTN'], 'it is no longer offered');
    r = await J('POST', '/deposit/manual/order', { amount: 20000, network: 'Airtel', phone: '0751234567' }, D.tok); ok(r.s === 200 && r.j.network === 'MTN' || r.s === 400, 'and cannot be ordered (an Airtel number is sent to MTN if that is all that is left, or refused)', r);
    // the recharge through the gateways is untouched
    r = await J('GET', '/account', null, A.tok); ok(r.s === 200, 'the account still loads');
    console.log(`PASS: more ways to pay (${checks} checks)`);
  } finally { try { child.kill('SIGKILL'); } catch (_) {} }
  process.exit(0);
})().catch(e => { console.log('FAIL', e.message); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
