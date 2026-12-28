'use strict';
// BankPay as a Uganda gateway: the member pays on BankPay's own page, and money is booked only when BankPay says it was paid (its signed notice, or our own query),
// once, for the amount BankPay says. Payouts: claimed before BankPay is called, never sent twice, refunded when BankPay refuses. A fake BankPay runs inside this test.
const http = require('http'), bankpay = require('./bankpay.js');
const { harness } = require('./test-choco-lib.js'); const h = harness('bankpay');
const MID = '10086', KEY = 'test-bankpay-key-123';
const form = body => Object.fromEntries(new URLSearchParams(body));
const fake = { orders: {}, draws: {}, mode: 'accept', drawState: {}, seen: { create: [], draw: [] }, hits: 0 };
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', c => { b += c; });
  req.on('end', () => {
    const f = form(b), json = o => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const sg = (obj, k) => bankpay.sign(obj, KEY) === String(k || '').toUpperCase();
    fake.hits++;
    if (req.url === '/Pay-payment.aspx') {
      const { pay_md5sign, return_type, mobile, ...signed } = f;
      if (!sg(signed, pay_md5sign)) return json({ returncode: 400, msg: 'bad sign' });
      fake.seen.create.push(f); fake.orders[f.pay_orderid] = { amount: f.pay_amount, state: 'NOTPAY', act: '' };
      return json({ returncode: 200, payurl: 'http://127.0.0.1:' + srv.address().port + '/pay/' + f.pay_orderid, transaction_id: 'T' + f.pay_orderid });
    }
    if (req.url === '/Pay-Trade-query.aspx') {
      const o = fake.orders[f.orderid]; if (!o) return json({ returncode: '01', msg: 'no such order' });
      return json({ returncode: '00', orderid: f.orderid, trade_state: o.state, amount: o.amount, act_amount: o.act, transaction_id: 'T' + f.orderid });
    }
    if (req.url === '/Pay-payment-draw.aspx') {
      const { sign: sgn, ...signed } = f; if (!sg(signed, sgn)) return json({ status: 0, msg: 'Error 1, bad sign' });
      fake.seen.draw.push(f);
      if (fake.mode === 'drop') return req.socket.destroy();
      if (fake.mode === 'refuse') return json({ status: 0, msg: 'Error 99, the account is not valid' });
      fake.draws[f.orderid] = f; return json({ status: 1, msg: { trade_state: 'WAIT PAY', transaction_id: 'D' + f.orderid, orderid: f.orderid } });
    }
    if (req.url === '/Pay-Trade-dfquery.aspx') {
      if (!fake.draws[f.orderid]) return json({ returncode: '01', msg: 'order not found' });
      return json({ returncode: '00', orderid: f.orderid, trade_state: fake.drawState[f.orderid] || 'WAIT PAY', amount: fake.draws[f.orderid].amount, fee: '0', trade_msg: '' });
    }
    if (req.url === '/Pay-Trade-getBalance.aspx') return json({ memberid: MID, balance: '5000000', returncode: '00' });
    res.writeHead(404); res.end('no');
  });
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const ENV = { TZ: 'UTC', BANKPAY_MEMBER_ID: MID, BANKPAY_KEY: KEY, BANKPAY_BASE: 'http://127.0.0.1:' + srv.address().port };
  await h.start(ENV);
  // like h.withDb, but the server comes back with the same BankPay environment
  const withDbEnv = async fn => { await h.stop(); const { openStore } = require('./localstore'), st = openStore({ dir: h.dir, log: { log() {}, warn() {}, error() {} } }); await fn(st); if (st.close) await st.close(); await h.start(ENV, true); };
  const ug = await h.signup(h.UG(1), { fund: 1000000 }), ci = await h.signup(h.CI(1));
  const set = (rk, s) => h.admin('POST', '/admin/settings/update', { settings: s }, rk);
  let r = await set('ug', { gatewayRecharge: true, depositMethod: 'bankpay', withdrawMethod: 'follow', minDeposit: 1000, requireInvestToWithdraw: false, minWithdraw: 5000, withdrawMultiple: 0, maxWithdraw: 0, maxWithdrawalsPerDay: 0, withdrawWindowEnabled: false, bankpayPayoutEmail: 'pay@choco.test' });
  h.eq(r.s, 200, 'admin picks BankPay for Uganda', r.j);
  r = await set('ug', { depositMethod: 'paypal' }); h.eq(r.s, 400, 'an unknown gateway is refused');
  r = await set('ug', { bankpayPayoutEmail: 'not-an-email' }); h.eq(r.s, 400, 'a bad payout email is refused');
  r = await set('ug', { bankpayBankcode: 'bad code!' }); h.eq(r.s, 400, 'a bad payment type is refused');
  r = await h.get(ug, '/public/settings'); h.ok(!('bankpayPayoutEmail' in (r.j.settings || r.j)), 'the payout email is never served to members'); h.eq((r.j.settings || r.j).depositMethod, 'bankpay', 'the app is told BankPay is the gateway');
  await h.post(ug, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: ug.phone });
  const bal = async () => (await h.account(ug));

  // ---- recharge: the order is made at BankPay first and the member is sent to ITS page
  const w0 = (await bal()).walletBalance;
  r = await h.post(ug, '/deposit/marzpay', { amount: 20000, phone: ug.phone });
  h.ok(r.s === 200 && /^http:\/\/127\.0\.0\.1:\d+\/pay\/S/.test(r.j.redirectUrl || ''), "the answer carries BankPay's payment page", r.j);
  const dep1 = r.j.depositId, ref1 = r.j.reference;
  const c = fake.seen.create[0];
  h.eq([c.pay_currency, c.pay_amount, c.pay_memberid, c.pay_bankcode], ['UGX', '20000.00', MID, 'bank'], 'BankPay got UGX, the amount with two decimals, the merchant id and the payment type');
  h.ok(/\/bankpay\/notify$/.test(c.pay_notifyurl) && c.pay_notifyurl === c.pay_callbackurl, 'notify and callback addresses are the same', c);
  h.eq(c.mobile, '0770' + ug.phone.slice(-6).replace(/^/, ''), "the member's own number is offered as the default", c.mobile);
  h.eq((await bal()).walletBalance, w0, 'nothing is credited before BankPay says paid');
  r = await h.post(ug, '/deposit/marzpay/status', { depositId: dep1 }); h.eq([r.s, r.j.state], [200, 'pending'], 'the status is pending while BankPay says not paid', r.j);
  h.eq((await h.admin('POST', '/admin/withdrawals/list', {}, 'ug')).s, 200, 'admin lists still work');

  // ---- the notice: forged / wrong merchant / not ours are all refused or ignored; the real one credits ONCE even when it arrives many times at once
  const notice = (o, extra) => { const f = Object.assign({ memId: MID, orderNo: ref1, transId: 'T1', payAmount: '20000', datetime: '2026-12-25 10:00:00', code: '1' }, o || {}); f.sign = bankpay.sign({ memId: f.memId, orderNo: f.orderNo, transId: f.transId, payAmount: f.payAmount, datetime: f.datetime, code: f.code }, KEY); return Object.assign(f, extra || {}); };
  const sendForm = (p, f) => fetch(h.base + p, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() }).then(async x => ({ s: x.status, t: await x.text() }));
  let n = await sendForm('/bankpay/notify', notice({}, { sign: 'ABCDEF' })); h.eq([n.s, n.t], [400, 'FAIL'], 'a forged notice is refused');
  n = await sendForm('/bankpay/notify', notice({ memId: '999' })); h.eq([n.s, n.t], [400, 'FAIL'], 'a notice for another merchant is refused');
  h.eq((await bal()).walletBalance, w0, 'refused notices credit nothing');
  const all = await Promise.all([1, 2, 3, 4, 5, 6].map(() => sendForm('/bankpay/notify', notice())));
  h.ok(all.every(x => x.s === 200 && x.t === 'OK'), 'the real notice is answered OK every time', all);
  await h.sleep(500);
  let a = await bal(); h.eq([a.walletBalance, a.totalDeposited], [w0 + 20000, 20000], 'six identical notices credit exactly once');
  r = await h.post(ug, '/deposit/marzpay/status', { depositId: dep1 }); h.eq(r.j.state, 'matched', 'the member sees it matched');
  n = await sendForm('/bankpay/notify', notice({ code: '0' })); h.eq(n.s, 200, 'a "failed" notice for an already-paid order changes nothing');
  h.eq((await bal()).walletBalance, w0 + 20000, 'a late failed notice never takes money back');
  await withDbEnv(async st => { await h.addDeposit(st, 'mzrow', ug.uid, 'ug', 5000); });   // a MarzPay row: a signed BankPay notice with its number must not credit it
  n = await sendForm('/bankpay/notify', notice({ orderNo: 'Smzrow' })); h.eq(n.s, 200, 'a notice for a row that is not a BankPay order is ignored');
  h.eq((await bal()).walletBalance, w0 + 20000, 'and credits nothing');
  r = await h.get(ug, '/bankpay/notify'); h.eq(r.s, 200, 'a browser opening the notice address gets a plain page');

  // ---- no notice at all: the member's own check asks BankPay, and books what BankPay says was PAID (not what was asked)
  r = await h.post(ug, '/deposit/marzpay', { amount: 30000, phone: ug.phone }); h.eq(r.s, 200, 'a second recharge', r.j);
  const dep2 = r.j.depositId, ref2 = r.j.reference;
  r = await h.post(ug, '/deposit/marzpay', { amount: 30000, phone: ug.phone }); h.eq(r.s, 429, 'another one right away is held back (7 s guard)', r.j);
  Object.assign(fake.orders[ref2], { state: 'SUCCESS', act: '25000' });
  await h.sleep(4200);
  r = await h.post(ug, '/deposit/marzpay/status', { depositId: dep2 }); h.eq([r.s, r.j.state], [200, 'matched'], "BankPay's answer to our own query credits it", r.j);
  await Promise.all([1, 2, 3].map(() => h.post(ug, '/deposit/marzpay/status', { depositId: dep2 })));
  a = await bal(); h.eq([a.walletBalance, a.totalDeposited], [w0 + 45000, 45000], 'the amount BankPay says was paid (25,000) is booked, once');

  // ---- an order BankPay closes becomes failed; a late "paid" still credits once
  await h.sleep(7200);
  r = await h.post(ug, '/deposit/marzpay', { amount: 10000, phone: ug.phone }); const dep3 = r.j.depositId, ref3 = r.j.reference;
  fake.orders[ref3].state = 'CLOSED'; await h.sleep(4200);
  r = await h.post(ug, '/deposit/marzpay/status', { depositId: dep3 }); h.eq([r.j.state], ['failed'], 'an order BankPay closed shows as failed', r.j);
  n = await sendForm('/bankpay/notify', notice({ orderNo: ref3, transId: 'T3', payAmount: '10000' })); h.eq(n.t, 'OK', 'a late paid notice is accepted');
  await h.sleep(400); h.eq((await bal()).walletBalance, w0 + 55000, 'and credits the failed order once');
  n = await sendForm('/bankpay/notify', notice({ orderNo: ref3, transId: 'T3', payAmount: '10000' })); await h.sleep(300);
  h.eq((await bal()).walletBalance, w0 + 55000, 'a repeat of it credits nothing more');
  r = await h.admin('GET', '/admin/integrity'); h.eq(r.j.mismatches.length, 0, 'the ledger agrees with the wallet', r.j.mismatches);

  // ---- BankPay is not offered to Côte d'Ivoire
  await set('ci', { depositMethod: 'bankpay', minDeposit: 1000 });
  r = await h.post(ci, '/deposit/marzpay', { amount: 5000, phone: ci.phone }); h.ok(r.s === 400 && r.j.code === 'GATEWAY_REGION', 'Côte d\'Ivoire cannot recharge through BankPay', r.j);

  // ---- payouts
  const wit = async amount => h.post(ug, '/withdraw/request', { amount, network: 'MTN Mobile Money', phone: ug.phone });
  const proc = id => h.admin('POST', '/admin/withdraw/process', { withdrawalId: id }, 'ug');
  const row = async id => (await h.admin('POST', '/admin/withdrawals/list', {}, 'ug')).j.withdrawals.find(x => x.id === id);
  r = await wit(50000); h.eq(r.s, 200, 'withdraw 50,000', r.j); const wid = r.j.withdrawalId || r.j.id; const net = r.j.net;
  h.eq(net, 41000, 'the fee table applies (9,000 off 50,000)');
  const before = await bal();
  r = await proc(wid); h.eq(r.s, 200, 'Approve sends it to BankPay', r.j);
  let w = await row(wid); h.eq([w.status, w.payoutMethod], ['processing', 'bankpay'], 'the row moves to Processing, paid by BankPay');
  const d = fake.seen.draw[0];
  h.eq([d.amount, d.bankno, d.bankname, d.cardnumber, d.mobile, d.email, d.pay_currency], ['41000.00', '30', 'MTN', '0' + ug.phone.replace(/\D/g, '').slice(-9), ug.phone.replace(/\D/g, '').slice(-9), 'pay@choco.test', 'UGX'], 'BankPay got the net amount, MTN code 30, the number and the email', d);
  r = await proc(wid); h.ok(r.s !== 200, 'Approving it again is refused (never sent twice)', r.j); h.eq(fake.seen.draw.length, 1, 'BankPay was asked only once');
  const pn = (o, wId) => { const f = Object.assign({ memberid: MID, orderid: (wId || w.bankpayOrderId), transaction_id: 'D1', amount: '41000', datetime: '2026-12-25 11:00:00', returncode: '00', msg: 'ok' }, o || {}); f.sign = bankpay.sign({ memberid: f.memberid, orderid: f.orderid, transaction_id: f.transaction_id, amount: f.amount, datetime: f.datetime, returncode: f.returncode }, KEY); return f; };
  n = await sendForm('/bankpay/payout-notify', pn({}, null)); h.eq(n.t, 'OK', 'a signed paid notice is accepted');
  n = await sendForm('/bankpay/payout-notify', Object.assign(pn({}), { sign: 'X' })); h.eq(n.s, 400, 'a forged payout notice is refused');
  await Promise.all([1, 2, 3].map(() => sendForm('/bankpay/payout-notify', pn({}))));
  await h.sleep(500); w = await row(wid); h.eq(w.status, 'processed', 'a paid notice makes it Processed');
  const after = await bal(); h.eq(after.totalWithdrawn, (before.totalWithdrawn || 0) + net, 'totalWithdrawn counts it once, even after repeated notices');
  h.eq(after.walletBalance, before.walletBalance, 'and the wallet does not change again');

  // BankPay refuses the payout: nothing sent, the row goes back to Pending and the member keeps the money held
  fake.mode = 'refuse'; r = await wit(20000); const wid2 = r.j.withdrawalId || r.j.id;
  r = await proc(wid2); h.ok(r.s === 400 && /BankPay did not accept/.test(r.j.message), 'a refusal is reported', r.j); w = await row(wid2);
  h.eq([w.status, !!w.bankpayOrderId], ['pending', false], 'the row is back to Pending');

  // BankPay never answers: the row stays on Sending (not Pending) so nobody retries it blindly; Verify asks BankPay and settles it
  fake.mode = 'drop'; r = await proc(wid2); h.ok(r.s === 500 && /Lost contact with BankPay/.test(r.j.message), 'no answer is reported honestly', r.j);
  w = await row(wid2); h.eq(w.status, 'sending', 'the row stays on Sending'); const ord2 = w.bankpayOrderId;
  fake.mode = 'accept'; fake.draws[ord2] = fake.seen.draw[fake.seen.draw.length - 1]; fake.drawState[ord2] = 'SUCCESS';
  r = await h.admin('POST', '/admin/withdraw/verify', { withdrawalId: wid2 }, 'ug'); h.ok(r.s === 200 && /SENT/.test(r.j.message), 'Verify asks BankPay and says it was sent', r.j);
  w = await row(wid2); h.eq(w.status, 'processed', 'and the row is Processed');

  // BankPay accepts and then fails the payout: declined and refunded once
  r = await wit(20000); const wid3 = r.j.withdrawalId || r.j.id; const preFail = await bal();
  r = await proc(wid3); h.eq(r.s, 200, 'sent', r.j); w = await row(wid3);
  const bad = pn({ returncode: '01', msg: 'insufficient funds' }, w.bankpayOrderId);
  await Promise.all([1, 2].map(() => sendForm('/bankpay/payout-notify', bad)));
  await h.sleep(600); w = await row(wid3); h.eq(w.status, 'declined', 'a failed notice declines it');
  const postFail = await bal(); h.eq(postFail.walletBalance, preFail.walletBalance + 20000, 'the member is refunded once');
  h.eq(postFail.totalWithdrawn, preFail.totalWithdrawn, 'totalWithdrawn is unwound back to what it was before the payout');
  r = await h.admin('GET', '/admin/integrity'); h.eq(r.j.mismatches.length, 0, 'the ledger still agrees', r.j.mismatches);

  // ---- bank accounts: BankPay's Uganda banks, only while BankPay sends the payouts
  h.eq([bankpay.UG_BANKS.length, bankpay.UG_BANKS.map(b => b.code).join(), new Set(bankpay.UG_BANKS.map(b => b.name)).size], [29, Array.from({ length: 29 }, (_, i) => i + 1).join(), 29], 'the 29 banks carry codes 1 to 29');
  h.ok(bankpay.UG_BANKS.every(b => /^[A-Za-z ]+$/.test(b.sent)), 'the names sent are plain letters');
  r = await h.get(ug, '/bank/supported-banks'); h.eq(r.j.banks.length, 29, 'members are offered the 29 banks');
  r = await h.get(ci, '/bank/supported-banks'); h.eq(r.j.banks.length, 0, "none for Côte d'Ivoire");
  r = await h.post(ug, '/bank/save', { holder: 'T H', network: 'Made Up Bank', phone: '9030001234567' }); h.eq(r.s, 400, 'a bank that is not on the list is refused');
  r = await h.post(ug, '/bank/save', { holder: 'T H', network: 'Stanbic Bank Uganda', phone: '12' }); h.eq(r.s, 400, 'a too short account number is refused');
  r = await h.post(ug, '/bank/save', { holder: 'T H', network: 'Stanbic Bank Uganda', phone: '9030 0012-34567' }); h.ok(r.s === 200 && r.j.id, 'a Stanbic account is saved', r.j);
  r = await h.post(ug, '/bank/save', { holder: 'T H', network: 'Stanbic Bank Uganda', phone: '9030001234567' }); h.eq(r.s, 400, 'the same account twice is refused');
  r = await h.post(ug, '/bank/save', { holder: 'T H', network: 'Centenary Bank', phone: '9030001234567' }); h.eq(r.s, 200, 'the same number at another bank is fine', r.j);
  const bwit = () => h.post(ug, '/withdraw/request', { amount: 20000, network: 'Stanbic Bank Uganda', phone: '9030001234567' });
  r = await bwit(); h.eq(r.s, 200, 'withdraw to the bank', r.j); const wb = r.j.withdrawalId || r.j.id, bnet = r.j.net, seen0 = fake.seen.draw.length;
  await set('ug', { withdrawMethod: 'marzpay' });
  r = await proc(wb); h.ok(r.s === 400 && /only BankPay can send it/.test(r.j.message), 'MarzPay is never handed a BankPay bank', r.j);
  await set('ug', { withdrawMethod: 'pesajet' }); r = await proc(wb); h.ok(r.s === 400 && /only BankPay can send it/.test(r.j.message), 'nor PesaJet', r.j);
  w = await row(wb); h.eq([w.status, fake.seen.draw.length], ['pending', seen0], 'it stays Pending, nothing sent');
  r = await h.get(ug, '/bank/supported-banks'); h.eq(r.j.banks.length, 0, 'and the banks are no longer offered');
  r = await h.post(ug, '/bank/save', { holder: 'T H', network: 'KCB Bank Uganda', phone: '2200334455' }); h.ok(r.s === 400 && /not available/.test(r.j.message), 'nor saved', r.j);
  await set('ug', { withdrawMethod: 'follow' });
  r = await proc(wb); h.eq(r.s, 200, 'BankPay sends it', r.j);
  { const x = fake.seen.draw[fake.seen.draw.length - 1]; h.eq([fake.seen.draw.length, x.amount, x.bankno, x.bankname, x.cardnumber, x.accountname, x.mobile], [seen0 + 1, bnet + '.00', '23', 'Stanbic Bank Uganda Limited', '9030001234567', 'T H', ug.phone.replace(/\D/g, '').slice(-9)], 'BankPay got bank code 23, the account number, the holder and the member phone', x); }
  w = await row(wb); h.eq([w.status, w.network, w.phone, w.holder], ['processing', 'Stanbic Bank Uganda', '9030001234567', 'T H'], 'admin sees the bank, account and name');
  await sendForm('/bankpay/payout-notify', pn({ amount: String(bnet) }, w.bankpayOrderId)); await h.sleep(400); w = await row(wb); h.eq(w.status, 'processed', 'a paid notice finishes it');
  await set('ug', { bankpayBanksOn: false }); r = await bwit(); h.ok(r.s === 400 && r.j.code === 'BANK_OFF', 'switched off in admin: no new bank withdrawal', r.j); await set('ug', { bankpayBanksOn: true });
  r = await h.admin('GET', '/admin/integrity'); h.eq(r.j.mismatches.length, 0, 'the ledger agrees after a bank payout', r.j.mismatches);

  // admin card
  r = await h.admin('POST', '/admin/bankpay', {}, 'ug'); h.ok(r.s === 200 && r.j.configured === true && r.j.selected === true && /\/bankpay\/notify$/.test(r.j.notifyUrl), 'the admin card shows it connected and in use', r.j);
  h.ok(!JSON.stringify(r.j).includes(KEY), 'and never carries the key');
  r = await h.admin('POST', '/admin/bankpay/balance', { force: true }, 'ug'); h.eq([r.j.ok, r.j.balance, r.j.currency], [true, 5000000, 'UGX'], 'the balance is read from BankPay');
  r = await h.admin('POST', '/admin/bankpay/log', {}, 'ug'); h.ok(r.s === 200 && r.j.rows.length >= 8 && r.j.rows.some(x => /refused: bad signature/.test(x.result)), 'the callback log shows what BankPay called and what was done', r.j.rows.length);
  r = await h.admin('POST', '/admin/deposit/bankpay-check', { depositId: dep1 }, 'ug'); h.eq(r.j.outcome, 'credited-before', 'checking a paid recharge says so');
  await h.finish('BankPay gateway');
  srv.close();
})().catch(async e => { try { srv.close(); } catch (_) {} await h.fail(e); });
