'use strict';
// Automatic approval: a refused payout is not sent again every 10 seconds, its reason is written on the row, a good one still goes out, and a PIN is always the 4 digits the app can type.
const http = require('http'); const { harness } = require('./test-choco-lib.js'); const h = harness('autowit'); let draws = 0;
const srv = http.createServer((q, r) => { let b = ''; q.on('data', c => { b += c; }); q.on('end', () => { r.writeHead(200, { 'content-type': 'application/json' }); const f = Object.fromEntries(new URLSearchParams(b));
  if (/payment-draw/.test(q.url)) { draws++; return r.end(JSON.stringify(f.bankno === '30' ? { status: 1, msg: { trade_state: 'WAIT PAY', transaction_id: 'D1', orderid: f.orderid } } : { status: 0, msg: 'Error 99, account not valid' })); }
  if (/getBalance/.test(q.url)) return r.end(JSON.stringify({ memberid: '1', balance: '5000000', returncode: '00' }));
  r.end(JSON.stringify({ returncode: '01', msg: 'order not found' })); }); });
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  await h.start({ TZ: 'UTC', BANKPAY_MEMBER_ID: '1', BANKPAY_KEY: 'k', BANKPAY_BASE: 'http://127.0.0.1:' + srv.address().port });
  const a = await h.signup(h.UG(1), { fund: 100000 }), b = await h.signup(h.UG(2), { fund: 100000 });
  let r = await h.admin('POST', '/admin/settings/update', { settings: { depositMethod: 'bankpay', withdrawMethod: 'follow', requireInvestToWithdraw: false, minWithdraw: 5000, withdrawMultiple: 0, withdrawWindowEnabled: false, bankpayPayoutEmail: 'p@choco.test', autoApproveWithdrawalsEnabled: true, autoApproveIntervalSec: 1, autoApproveMaxAmount: 0 } }, 'ug'); h.eq(r.s, 200, 'settings saved', r.j);
  for (const pin of ['12345', '123456']) { r = await h.post(a, '/account/withdrawal-pin', { pin }); h.eq(r.s, 400, 'a ' + pin.length + '-digit PIN is refused (the keypad takes 4)'); }
  r = await h.post(a, '/account/withdrawal-pin', { pin: '2468' }); h.eq(r.s, 200, 'a 4-digit PIN is saved', r.j);
  await h.post(a, '/bank/save', { holder: 'A A', network: 'Centenary Bank', phone: '3100012345' }); await h.post(b, '/bank/save', { holder: 'B B', network: 'MTN Mobile Money', phone: b.phone });
  r = await h.post(a, '/withdraw/request', { amount: 20000, network: 'Centenary Bank', phone: '3100012345', pin: '2468' }); h.eq(r.s, 200, 'bank withdrawal asked', r.j); const wa = r.j.withdrawalId;
  await h.sleep(33000);   // three ticks
  const rows = async () => (await h.admin('POST', '/admin/withdrawals/list', {}, 'ug')).j.withdrawals; let w = (await rows()).find(x => x.id === wa);
  h.eq([w.status, draws], ['pending', 1], 'the refused payout was asked for once, not at every tick'); h.ok(/account not valid/.test(w.autoNote || ''), 'its reason is on the row', w.autoNote);
  r = await h.admin('POST', '/admin/withdraw/process', { withdrawalId: wa }, 'ug'); h.ok(r.s === 400 && draws === 2, 'the admin can still press Send at once', [r.s, draws]);
  r = await h.post(b, '/withdraw/request', { amount: 20000, network: 'MTN Mobile Money', phone: b.phone }); h.eq(r.s, 200, 'an MTN withdrawal is asked', r.j); await h.sleep(13000);
  w = (await rows()).find(x => x.id === r.j.withdrawalId); h.eq([w.status, draws], ['processing', 3], 'it is sent by itself while the refused one waits');
  await h.finish('automatic withdrawals'); srv.close();
})().catch(async e => { try { srv.close(); } catch (_) {} await h.fail(e); });
