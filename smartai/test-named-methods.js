'use strict';
// A payment method the owner names himself (Admin > Payment addresses > "Add a payment method"): a number members pay to, then the transaction ID, the admin
// approves, Refresh turns to Paid. Real server.js on the in-memory database. USDT keeps working next to it.
//   node test-named-methods.js
const path = require('path'), Module = require('module'), fs = require('fs'), assert = require('node:assert/strict');
process.chdir(__dirname);
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...a) { return req === 'mongodb' ? path.join(__dirname, 'test-helpers', 'fake-mongodb.js') : origResolve.call(this, req, ...a); };
const BACK = 4100 + Math.floor(Math.random() * 800), KEY = 'named-test-admin-key-123456';
process.env.PORT = String(BACK); process.env.MONGODB_URI = 'mongodb://fake/app'; process.env.ADMIN_KEY = KEY; process.env.NODE_ENV = 'development';
process.env.POTATO_SECRETS_DIR = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sa-named-'));
const realLog = console.log; console.log = () => {}; console.warn = () => {}; console.error = () => {};
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
require(path.join(__dirname, 'server.js'));
const base = 'http://127.0.0.1:' + BACK, sleep = ms => new Promise(r => setTimeout(r, ms));
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
let phoneN = 0; const ph = () => '07' + String(70700000 + (++phoneN) * 43).padStart(8, '0').slice(-8);
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); return { tok: su.j.token }; }
(async () => {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  let r = await J('POST', '/admin/settings/update', { settings: { welcomeBonus: 500, minDeposit: 10 } }, null, true); eq(r.s, 200, 'settings saved');
  // the owner names a method
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: '', accountNumber: '0700111222' }, null, true); eq(r.s, 400, 'a method needs a name');
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Personal Care C', accountNumber: '07' }, null, true); eq(r.s, 400, 'and a number');
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'USDT Cash', accountNumber: '0700111222' }, null, true); eq(r.s, 400, 'a name that looks like a USDT method is refused');
  r = await J('POST', '/admin/pay-channels/save', { network: 'MTN', accountNumber: '0771234567' }, null, true); eq(r.s, 400, 'a bare "MTN" is still refused (a named method must be asked for)');
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Personal Care C', accountNumber: '0700 111 222', accountName: 'Care Ltd' }, null, true); eq(r.s, 200, 'the owner adds "Personal Care C"'); const chId = r.j.id;
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'personal care c', accountNumber: '0700 111 222' }, null, true); eq(r.s, 400, 'the same name and number twice is refused');
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Care Cash', accountNumber: '0700 999 888' }, null, true); eq(r.s, 200, 'a second method with another name');
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Care Cash', accountNumber: '0700 999 889' }, 'x'); eq(r.s, 401, 'only the owner can add one');
  r = await J('POST', '/admin/pay-channels/list', {}, null, true); ok(r.j.channels.some(c => c.kind === 'manual' && c.name === 'Personal Care C'), 'the admin list carries the method with its kind');
  r = await J('GET', '/public/pay-channels'); eq(r.j.manual.map(m => m.name), ['Personal Care C', 'Care Cash'], 'members are given the names, in the owner\'s order');
  ok(!JSON.stringify(r.j).includes('0700'), 'the public list carries no number');
  // a member pays
  const A = await member(), B = await member();
  r = await J('POST', '/deposit/manual/order', { amount: 5, network: 'Personal Care C', phone: '0700000001' }, A.tok); eq(r.s, 400, 'below the minimum is refused');
  r = await J('POST', '/deposit/manual/order', { amount: 25, network: 'Nobody Pay', phone: '0700000001' }, A.tok); eq(r.s, 400, 'a method that does not exist is refused');
  r = await J('POST', '/deposit/manual/order', { amount: 25, network: 'personal care c', phone: '0700 000 001' }, A.tok);
  eq([r.s, r.j.network, r.j.accountNumber, r.j.accountName, r.j.crypto, r.j.qr], [200, 'Personal Care C', '0700 111 222', 'Care Ltd', false, undefined], 'an order shows the owner\'s name, the number and who it is to; no QR, not a coin'); const ord = r.j;
  eq(ord.payerPhone, '0700000001', 'it gives back the number the member pays from');
  ok(ord.expiresAt - ord.serverNow > 10 * 60 * 1000, 'the order has a clock');
  r = await J('POST', '/deposit/manual/order', { amount: 25, network: 'Personal Care C', resume: true, depositId: ord.depositId }, A.tok); eq([r.s, r.j.depositId, r.j.accountNumber], [200, ord.depositId, '0700 111 222'], 'coming back picks the same order up');
  r = await J('POST', '/deposit/manual/status', { depositId: ord.depositId }, A.tok); eq(r.j.state, 'pending', 'Refresh before sending anything reads pending');
  r = await J('POST', '/deposit/manual/submit', { depositId: ord.depositId, txnId: '' }, A.tok); eq([r.s, r.j.code, r.j.message], [400, 'EMPTY_SMS', 'Please enter payment SMS'], 'an empty box is refused');
  r = await J('POST', '/deposit/manual/submit', { depositId: ord.depositId, txnId: 'ab' }, A.tok); eq([r.s, r.j.code], [400, 'BAD_TXN'], 'a made-up ID is refused');
  await sleep(3100);
  r = await J('POST', '/deposit/manual/submit', { depositId: ord.depositId, sms: 'You have sent UGX 90,000 to Care Ltd on 21/12. Transaction ID: MP26EE12345.AB. Balance 5,000' }, A.tok); eq([r.s, r.j.state], [200, 'review'], 'a pasted payment message is read for its transaction ID and goes to review');
  let dep = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.id === ord.depositId);
  eq([dep.status, dep.pastedSmsTxId, dep.network], ['review', 'MP26EE12345.AB', 'Personal Care C'], 'the admin sees the claim, the ID and the method');
  r = await J('POST', '/deposit/manual/status', { depositId: ord.depositId }, A.tok); eq(r.j.state, 'review', 'Refresh reads review');
  const bOrd = (await J('POST', '/deposit/manual/order', { amount: 30, network: 'Care Cash', phone: '0700000002' }, B.tok)).j; await sleep(3100);
  r = await J('POST', '/deposit/manual/submit', { depositId: bOrd.depositId, txnId: 'mp26ee12345.ab' }, B.tok); eq([r.s, r.j.code], [409, 'USED'], 'the same transaction ID cannot back a second claim by anybody (any capitals)');
  const w0 = (await J('GET', '/account', null, A.tok)).j.account.walletBalance;
  eq((await J('GET', '/account', null, A.tok)).j.account.walletBalance, w0, 'a claim alone never moves money');
  r = await J('POST', '/admin/deposit/force-credit', { depositId: ord.depositId }, null, true); eq(r.s, 200, 'the admin approves');
  eq((await J('GET', '/account', null, A.tok)).j.account.walletBalance, w0 + 25, 'the wallet got $25');
  r = await J('POST', '/deposit/manual/status', { depositId: ord.depositId }, A.tok); eq([r.j.state, r.j.amountPaid], ['matched', 25], 'Refresh now says matched: the page shows Paid with $25');
  // a refused claim
  const C = await member(); const cOrd = (await J('POST', '/deposit/manual/order', { amount: 12, network: 'Care Cash', phone: '0700000003' }, C.tok)).j; await sleep(3100);
  r = await J('POST', '/deposit/manual/submit', { depositId: cOrd.depositId, txnId: 'ZZ998877' }, C.tok); eq(r.j.state, 'review', 'a plain transaction ID goes to review');
  r = await J('POST', '/admin/deposit/reject', { depositId: cOrd.depositId, reason: 'No such payment' }, null, true); eq(r.s, 200, 'the admin rejects it');
  { const f = (await J('POST', '/deposit/manual/status', { depositId: cOrd.depositId }, C.tok)).j; eq([f.state, f.message], ['failed', 'No such payment'], 'the member reads the reason'); }
  // MTN and Airtel: named methods too, with the member's own Ugandan number, and the money stays inside one network
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'Smart AI MTN' }, null, true); eq(r.s, 200, 'the owner adds MTN');
  r = await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Airtel', accountNumber: '0701 000 222', accountName: 'Smart AI Airtel' }, null, true); eq(r.s, 200, 'and Airtel');
  const M = await member();
  r = await J('POST', '/deposit/manual/order', { amount: 20, network: 'MTN' }, M.tok); eq([r.s, r.j.code], [400, 'BAD_PHONE'], 'MTN needs the number the member pays from');
  r = await J('POST', '/deposit/manual/order', { amount: 20, network: 'MTN', phone: '12345' }, M.tok); eq([r.s, r.j.code], [400, 'BAD_PHONE'], 'a number that is not Ugandan is refused for MTN');
  r = await J('POST', '/deposit/manual/order', { amount: 20, network: 'MTN', phone: '+256 772 345 678' }, M.tok); eq([r.s, r.j.network, r.j.accountNumber, r.j.accountName, r.j.payerPhone], [200, 'MTN', '0771 000 111', 'Smart AI MTN', '0772345678'], 'an MTN number gets the MTN account, with its name');
  r = await J('POST', '/deposit/manual/order', { amount: 20, network: 'MTN', phone: '0751234567' }, M.tok); eq([r.s, r.j.network, r.j.accountNumber], [200, 'Airtel', '0701 000 222'], 'an Airtel number typed under MTN is given the Airtel account');
  const dd = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.id === r.j.depositId);
  ok(dd && /751234567/.test(String(dd.senderPhone || '')), 'the admin sees which number the member pays from');
  // hidden or deleted: not offered, not orderable
  r = await J('POST', '/admin/pay-channels/save', { id: chId, kind: 'manual', name: 'Personal Care C', accountNumber: '0700 111 222', active: false }, null, true); eq(r.s, 200, 'the owner hides the method');
  eq((await J('GET', '/public/pay-channels')).j.manual.map(m => m.name), ['Care Cash', 'MTN', 'Airtel'], 'it is no longer offered');
  r = await J('POST', '/deposit/manual/order', { amount: 25, network: 'Personal Care C', phone: '0700000002' }, B.tok); eq(r.s, 400, 'and no new order can be made on it');
  r = await J('POST', '/admin/pay-channels/delete', { id: chId }, null, true); eq(r.s, 200, 'deleted');
  // USDT is untouched
  const T1 = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
  r = await J('POST', '/admin/pay-channels/save', { network: 'USDT TRC20', accountNumber: T1 }, null, true); eq(r.s, 200, 'USDT addresses are still added the old way');
  r = await J('GET', '/public/pay-channels'); eq([r.j.crypto.map(c => c.network), r.j.manual.map(m => m.name)], [['USDT TRC20'], ['Care Cash', 'MTN', 'Airtel']], 'the coin and the named methods are offered side by side');
  const D = await member(); r = await J('POST', '/deposit/manual/order', { amount: 25, network: 'USDT TRC20' }, D.tok); eq([r.s, r.j.crypto, r.j.accountNumber], [200, true, T1], 'a USDT order still works');
  r = await J('POST', '/deposit/manual/submit', { depositId: r.j.depositId, txnId: 'MP12345678' }, D.tok); eq([r.s, r.j.code], [400, 'BAD_TXN'], 'and a USDT order still needs a real hash, not a plain ID');
  realLog(`PASS: payment methods named by the owner (${checks} checks)`); process.exit(0);
})().catch(e => { realLog('FAIL', e.message); process.exit(1); });
