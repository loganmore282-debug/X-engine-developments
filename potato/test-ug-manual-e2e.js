'use strict';
// END-TO-END, MANUAL MONEY (Uganda, no payment gateway): runs the REAL server.js against an in-memory stand-in for MongoDB and drives it over HTTP like the app and the admin panel do.
//  * every gateway route is gone (404) and the public settings carry no gateway key; Recharge opens only once the owner has added an MTN / Airtel number
//  * a member orders on a number, sees the name + number, pastes the payment SMS: the claim waits for the admin (status review, the pasted message), NOTHING is credited by itself
//  * the owner's Force-credit credits ONCE (two at the same moment, and a repeat, still one credit); a rejected claim credits nothing; a repeated SMS id cannot back a second claim
//  * withdrawals: only an MTN / Airtel number (+256) with the account holder name; the request debits at once, "Mark as paid" records it once, Reject refunds once, no gateway is called
const path = require('path'), Module = require('module');
const root = __dirname;
const fm = require('./test-helpers/fake-mongodb.js');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...a) { return req === 'mongodb' ? path.join(root, 'test-helpers', 'fake-mongodb.js') : origResolve.call(this, req, ...a); };
const PORT = 4100 + Math.floor(Math.random() * 90);
process.env.PORT = String(PORT); process.env.MONGODB_URI = 'mongodb://fake/potato'; process.env.ADMIN_KEY = 'um-admin-key-123456'; process.env.NODE_ENV = 'development';
const cap = require('./captcha.js'); const realVerify = cap.verify; cap.verify = (id, code) => code === '0000' ? true : realVerify(id, code);
// nothing may reach the network: a gateway call would show up here
const realFetch = global.fetch; const outbound = [];
global.fetch = (u, o) => { const s = String(u && u.url || u); if (!/^http:\/\/127\.0\.0\.1:/.test(s)) { outbound.push(s); return Promise.reject(new Error('no network in this test: ' + s)); } return realFetch(u, o); };
const realLog = console.log; console.log = () => {}; console.warn = () => {};
require('./server.js');
const base = 'http://127.0.0.1:' + PORT;
const J = async (m, p, b, tok, adm) => { const r = await realFetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer um-admin-key-123456' } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let fails = 0, checks = 0; const ok = (c, m, x) => { checks++; if (!c) { fails++; realLog('FAIL', m, x ? JSON.stringify(x).slice(0, 300) : ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ph = () => '07' + String(70000000 + Math.floor(Math.random() * 9999999)).padStart(8, '0').slice(-8);
async function member(pass, pin) { const c = await J('GET', '/auth/captcha'); const su = await J('POST', '/auth/signup', { phone: ph(), password: pass, captchaId: c.j.id, captchaCode: '0000' }); const reg = await J('POST', '/register', { pin, referralCode: '' }, su.j.token); return { tok: su.j.token, reg: reg.j }; }
const acct = async tok => (await J('GET', '/account', null, tok)).j.account;
(async () => {
  for (let i = 0; i < 60; i++) { try { const h = await realFetch(base + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  await J('POST', '/admin/settings/update', { settings: { welcomeBonus: 0, requireTwofaToWithdraw: false, requireInvestToWithdraw: false, minDeposit: 30000, minWithdraw: 20000 } }, null, true);
  // ---- no gateway anywhere
  for (const [m, p] of [['POST', '/deposit/marzpay/order'], ['POST', '/deposit/marzpay/status'], ['POST', '/marzpay/notify'], ['POST', '/marzpay/payout-notify'], ['POST', '/deposit/pesajet/order'], ['POST', '/pesajet/webhook'], ['POST', '/deposit/callback'], ['POST', '/withdraw/callback'], ['POST', '/admin/withdraw/marzpay'], ['POST', '/admin/withdraw/marzpay-check'], ['POST', '/admin/marzpay/balance'], ['POST', '/admin/pesajet/summary'], ['POST', '/admin/payment/log']]) {
    const r = await J(m, p, {}, null, true); ok(r.s === 404, 'no gateway route: ' + p + ' answers 404 (got ' + r.s + ')');
  }
  let st = (await J('GET', '/public/settings')).j.settings;
  ok(st.manualPay === false && st.depositAvailable === false, 'Recharge is closed while there is no payment number', st);
  ok(!Object.keys(st).some(k => /marz|pesajet|gateway|depositMethod|withdrawMethod/i.test(k)), 'the public settings carry no gateway key', Object.keys(st));
  const M = await member('secret12', '123456');
  const closed = await J('POST', '/deposit/manual/order', { amount: 50000, channelId: 'x' }, M.tok); ok(closed.s === 400, 'an order is refused while there is no payment number', closed.j);
  // ---- the owner adds an MTN and an Airtel number
  const staff = await J('POST', '/admin/pay-channels/save', { kind: 'mtn', accountName: 'X', accountNumber: '0772123456' }, null, false); ok(staff.s === 401, 'nobody without the owner key can add a number');
  const c1 = (await J('POST', '/admin/pay-channels/save', { kind: 'mtn', accountName: 'Mary Nakato', accountNumber: '0772123456' }, null, true)).j.id;
  const c2 = (await J('POST', '/admin/pay-channels/save', { kind: 'airtel', accountName: 'John Okello', accountNumber: '+256 752 987 654' }, null, true)).j.id;
  ok(c1 && c2, 'both numbers are saved');
  st = (await J('GET', '/public/settings')).j.settings; ok(st.manualPay === true && st.depositAvailable === true, 'Recharge opens once a number exists', st);
  const pub = (await J('GET', '/public/pay-channels')).j.channels; ok(pub.length === 2 && pub[0].name === 'MTN Mobile Money' && pub[1].name === 'Airtel Money' && pub.every(c => c.logo && !c.accountNumber), 'the member list names the networks, carries a logo and no number', pub.map(c => c.name));
  // ---- a member recharges
  const W0 = (await acct(M.tok)).walletBalance;
  const o1 = await J('POST', '/deposit/manual/order', { amount: 50000, channelId: c1 }, M.tok);
  ok(o1.s === 200 && o1.j.accountName === 'Mary Nakato' && o1.j.accountNumber === '0772123456' && o1.j.channel.name === 'MTN Mobile Money' && o1.j.amount === 50000, 'the order shows the MTN name and number to pay', o1.j);
  const left = o1.j.expiresAt - Date.now(); ok(left > 29 * 60000 && left <= 30 * 60000, 'a 30 minute clock');
  const o1b = await J('POST', '/deposit/manual/order', { amount: 50000, channelId: c2, depositId: o1.j.depositId }, M.tok);
  ok(o1b.j.depositId !== o1.j.depositId && o1b.j.accountNumber === '0752987654' && o1b.j.expiresAt >= o1.j.expiresAt, 'switching to Airtel is a NEW order (new id) on the Airtel number');
  const minus = await J('POST', '/deposit/manual/order', { amount: 1000, channelId: c1 }, M.tok); ok(minus.s === 400 && /UGX 30,000/.test(minus.j.message), 'below the minimum is refused in UGX', minus.j);
  const o2 = await J('POST', '/deposit/manual/order', { amount: 50000, channelId: c1 }, M.tok); const dep = o2.j.depositId;
  const bad = await J('POST', '/deposit/manual/submit', { depositId: dep, sms: 'I have paid' }, M.tok); ok(bad.s === 400 && bad.j.code === 'BAD_SMS', 'a message with no Transaction ID is refused', bad.j);
  const sms = 'You have sent UGX 50,000 to MARY NAKATO (256772123456) on 2026-01-02 13:07:25. Fee UGX 0. Financial Transaction Id: 71234567890. Your new balance is UGX 12,500.';
  const sub = await J('POST', '/deposit/manual/submit', { depositId: dep, sms }, M.tok); ok(sub.s === 200 && sub.j.state === 'review', 'the claim is accepted for review', sub.j);
  ok(Math.round((await acct(M.tok)).walletBalance - W0) === 0, 'submitting credits NOTHING');
  const row = [...fm.__stores.pendingDeposits.values()].find(d => d._id === dep || d.id === dep) || fm.__stores.pendingDeposits.get(dep);
  ok(row && row.status === 'review' && row.pastedSms === sms && row.pastedSmsTxId === '71234567890' && row.pastedSmsAmount === 50000 && row.pastedSmsAmountMatches === true, 'the stored claim keeps the whole message, the id and the amount check', row);
  const oldOne = fm.__stores.pendingDeposits.get(o1.j.depositId); ok(oldOne && oldOne.status === 'failed', 'the member\'s earlier unsent orders were closed');
  const lst = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.id === dep);
  ok(lst && lst.status === 'review' && lst.pastedSms === sms && lst.method === 'manual' && lst.network === 'MTN Mobile Money' && lst.assignedNumber === '0772123456', 'the admin Deposits list shows the claim with the message, the network and the number paid to', lst && { s: lst.status, n: lst.network });
  await sleep(3100);   // the app refuses a second submit within 3 seconds of the last one
  const again = await J('POST', '/deposit/manual/submit', { depositId: dep, sms }, M.tok); ok(again.j.alreadySubmitted === true, 'submitting again changes nothing');
  // a second member cannot reuse the same Transaction ID
  const M2 = await member('secret34', '123456');
  const o3 = await J('POST', '/deposit/manual/order', { amount: 50000, channelId: c1 }, M2.tok);
  const reuse = await J('POST', '/deposit/manual/submit', { depositId: o3.j.depositId, sms: 'Financial Transaction Id: 71234567890' }, M2.tok); ok(reuse.s === 409, 'a Transaction ID that backs one claim cannot back another', reuse.j);
  // ---- the owner approves: ONCE
  const noOwner = await J('POST', '/admin/deposit/force-credit', { depositId: dep }, null, false); ok(noOwner.s === 401, 'only the owner can approve');
  const [f1, f2, f3] = await Promise.all([1, 2, 3].map(() => J('POST', '/admin/deposit/force-credit', { depositId: dep }, null, true)));
  const W1 = (await acct(M.tok)).walletBalance;
  ok(Math.round(W1 - W0) === 50000, 'three approvals at the same moment credit exactly 50,000 once (' + (W1 - W0) + ')', [f1.j, f2.j, f3.j]);
  const f4 = await J('POST', '/admin/deposit/force-credit', { depositId: dep }, null, true); ok(f4.j.status === 'success' && /Already credited/i.test(f4.j.message || ''), 'a later repeat says already credited', f4.j);
  ok(Math.round((await acct(M.tok)).walletBalance - W0) === 50000 && (await acct(M.tok)).totalDeposited === 50000, 'and the wallet and the total topped up still show 50,000');
  const txs = [...fm.__stores.transactions.values()].filter(t => t.depositId === dep); ok(txs.length === 1 && txs[0].status === 'success', 'one ledger row, now Success', txs);
  // ---- reject: nothing credited, the claim is closed
  const o4 = await J('POST', '/deposit/manual/order', { amount: 60000, channelId: c2 }, M2.tok);
  await sleep(3100);
  const s4 = await J('POST', '/deposit/manual/submit', { depositId: o4.j.depositId, sms: 'TID: MP260102.1307.A12345 UGX 60,000' }, M2.tok); ok(s4.j.state === 'review', 'second member claims an Airtel payment');
  const rej0 = await J('POST', '/admin/deposit/reject', { depositId: o4.j.depositId }, null, false); ok(rej0.s === 401, 'only the owner can reject');
  const rej = await J('POST', '/admin/deposit/reject', { depositId: o4.j.depositId, reason: 'Money never arrived' }, null, true); ok(rej.j.status === 'success', 'the owner rejects the claim', rej.j);
  const W2b = (await acct(M2.tok)).walletBalance; ok(W2b === 0, 'a rejected claim credits nothing', W2b);
  ok(fm.__stores.pendingDeposits.get(o4.j.depositId).status === 'failed', 'and the claim is closed (failed)');
  const rejTwice = await J('POST', '/admin/deposit/reject', { depositId: o4.j.depositId }, null, true); ok(rejTwice.s === 400, 'a closed claim cannot be rejected again');
  const rejCredited = await J('POST', '/admin/deposit/reject', { depositId: dep }, null, true); ok(rejCredited.s === 409, 'a credited recharge cannot be rejected', rejCredited.j);
  ok(!(fm.__stores.pendingDeposits.get(dep).status === 'failed'), 'the credited recharge is untouched');
  // ---- withdrawals: MTN / Airtel only, paid by hand
  const bankBad = await J('POST', '/bank/save', { holder: 'Mary Nakato', network: 'Commercial Bank of Ethiopia', phone: '1000809418239' }, M.tok); ok(bankBad.s === 400, 'a bank account is refused', bankBad.j);
  const bankBad2 = await J('POST', '/bank/save', { holder: 'Mary Nakato', network: 'Telebirr', phone: '0772123456' }, M.tok); ok(bankBad2.s === 400, 'Telebirr is refused', bankBad2.j);
  const bankShort = await J('POST', '/bank/save', { holder: 'Mary Nakato', network: 'Airtel Money', phone: '07521' }, M.tok); ok(bankShort.s === 400, 'a short number is refused', bankShort.j);
  const bankOk = await J('POST', '/bank/save', { holder: 'Mary Nakato', network: 'Airtel Money', phone: '+256 752 111 222' }, M.tok); ok(bankOk.j.status === 'success', 'an Airtel number with the holder name is saved', bankOk.j);
  const lstB = (await J('GET', '/bank/list', null, M.tok)).j.accounts; ok(lstB.length === 1 && lstB[0].network === 'Airtel Money' && lstB[0].phone === '+256752111222' && lstB[0].holder === 'Mary Nakato', 'it is stored as +256752111222', lstB);
  await J('POST', '/admin/credit', { userId: M.reg.userId || (await acct(M.tok)).userId, amount: 100000, note: 'test' }, null, true);
  const Wb = (await acct(M.tok)).walletBalance;
  const wr = await J('POST', '/withdraw/request', { amount: 20000, network: 'Airtel Money', phone: '0752111222', pin: '123456' }, M.tok); ok(wr.j.status === 'success', 'a withdrawal of UGX 20,000 is requested', wr.j);
  const Wa = (await acct(M.tok)).walletBalance; ok(Math.round(Wb - Wa) === 20000, 'the wallet is debited at once');
  const wl = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.filter(w => w.status === 'pending'); ok(wl.length === 1 && wl[0].network === 'Airtel Money' && wl[0].phone === '+256752111222' && wl[0].holder === 'Mary Nakato' && wl[0].net === 17000, 'the admin sees it pending with the network, the number, the holder and the net after the 15% fee', wl[0]);
  const wid = wl[0].id;
  const [p1, p2] = await Promise.all([J('POST', '/admin/withdraw/process', { withdrawalId: wid }, null, true), J('POST', '/admin/withdraw/process', { withdrawalId: wid }, null, true)]);
  ok([p1, p2].filter(x => x.j.status === 'success').length === 1, 'two "Mark as paid" at once record one payment', [p1.j, p2.j]);
  ok(fm.__stores.withdrawals.get(wid).status === 'processed', 'the withdrawal is processed');
  const rjProcessed = await J('POST', '/admin/withdraw/reject', { withdrawalId: wid }, null, true); ok(rjProcessed.s === 400, 'a paid withdrawal cannot be rejected afterwards');
  ok(Math.round((await acct(M.tok)).walletBalance - Wa) === 0, 'and nothing is refunded');
  // the second one is rejected and refunded exactly once
  const wr2 = await J('POST', '/withdraw/request', { amount: 20000, network: 'Airtel Money', phone: '0752111222', pin: '123456' }, M.tok); ok(wr2.j.status === 'success', 'a second request');
  const Wc = (await acct(M.tok)).walletBalance;
  const wid2 = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals.find(w => w.status === 'pending').id;
  const [r1, r2] = await Promise.all([J('POST', '/admin/withdraw/reject', { withdrawalId: wid2, reason: 'Wrong name' }, null, true), J('POST', '/admin/withdraw/reject', { withdrawalId: wid2, reason: 'Wrong name' }, null, true)]);
  await sleep(300);
  ok(Math.round((await acct(M.tok)).walletBalance - Wc) === 20000, 'two rejections at once refund the member exactly once (+' + ((await acct(M.tok)).walletBalance - Wc) + ')', [r1.j, r2.j]);
  const gw = await J('POST', '/admin/withdraw/process', { withdrawalId: wid2 }, null, true); ok(gw.s === 400, 'a rejected withdrawal cannot then be marked paid');
  ok(!outbound.length, 'nothing left this machine: no payment gateway was called', outbound);
  realLog(fails ? 'FAIL: manual money (Uganda), ' + fails + ' of ' + checks + ' checks failed' : 'PASS: manual money, Uganda: MTN / Airtel numbers, claim, approve once, reject, manual payouts, no gateway (' + checks + ' checks)');
  process.exit(fails ? 1 : 0);
})().catch(e => { realLog(e); process.exit(1); });
