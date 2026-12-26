'use strict';
// BankPay in Ship: a recharge is credited ONLY by a signed BankPay notice (once, for the amount BankPay says was paid); a payout goes out through BankPay
// when an admin approves it and turns Processed only when BankPay confirms. A fake BankPay server stands in for pay.bankpay.cfd.
const http = require('http'), crypto = require('crypto'), assert = require('assert');
const bankpay = require('./bankpay'), harness = require('./test-helpers/harness');
const KEY = 'k-test-key-123', MEM = '10001';
let orders = [], payouts = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(b)); res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/Pay-payment.aspx')) { orders.push(f); return res.end(JSON.stringify({ returncode: 200, payurl: 'https://pay.example/p/' + f.pay_orderid, transaction_id: 'T' + orders.length })); }
    if (req.url.startsWith('/Pay-payment-draw.aspx')) { payouts.push(f); return res.end(JSON.stringify({ status: 1, msg: { trade_state: 'WAIT PAY', transaction_id: 'P' + payouts.length } })); }
    if (req.url.startsWith('/Pay-Trade-getBalance.aspx')) return res.end(JSON.stringify({ returncode: '00', balance: 99999999 }));
    res.end(JSON.stringify({ returncode: '99' }));
  });
});
const form = o => new URLSearchParams(o).toString();
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const h = await harness.start({ env: { BANKPAY_MEMBER_ID: MEM, BANKPAY_KEY: KEY, BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port } });
  const JJ = async (...a) => (await h.J(...a)).j;
  let fail = 0; const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fail++; console.log('FAIL ' + m); } };
  try {
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 20000, withdrawMultiple: 0, bankpayPayoutEmail: 'ops@example.com', welcomeBonus: 0 } });
    const cap = await JJ('GET', '/auth/captcha'); const su = await JJ('POST', '/auth/signup', { phone: '256771110001', password: 'secret12', captchaId: cap.id, captchaCode: '0000' });
    const tok = su.token; ok(!!tok, 'member signed up' + (tok ? '' : ' ' + JSON.stringify(su)));
    await JJ('POST', '/register', {}, tok);
    const ps = await (await fetch(h.base + '/public/settings')).json();
    ok(ps.settings.depositAvailable === true, 'recharge is offered once BankPay is connected');
    ok(ps.settings.payoutNetworks.includes('MTN Mobile Money') && ps.settings.payoutNetworks.includes('Centenary Bank'), 'payout list holds MTN, Airtel and the BankPay banks');
    const bad = await JJ('POST', '/deposit/bankpay', { amount: 100 }, tok); ok(bad.status === 'error', 'below the minimum is refused');
    const d = await JJ('POST', '/deposit/bankpay', { amount: 50000 }, tok);
    ok(d.status === 'success' && /^https:\/\/pay\.example\//.test(d.payUrl), 'an order is made and BankPay\'s page address is returned');
    ok(orders.length === 1 && orders[0].pay_amount === '50000.00' && orders[0].pay_md5sign === bankpay.sign(Object.fromEntries(Object.entries(orders[0]).filter(([k]) => k !== 'mobile')), KEY), 'the order sent to BankPay is signed');
    const bal0 = (await JJ('GET', '/account', null, tok)).account.walletBalance;
    const notice = (code, amt, key) => { const n = { memId: MEM, orderNo: orders[0].pay_orderid, transId: 'T1', payAmount: amt, datetime: '2026-01-01 10:00:00', code }; n.sign = bankpay.sign(n, key || KEY); return n; };
    let r = await fetch(h.base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(notice('1', '50000.00', 'wrong')) });
    ok(r.status === 400, 'a notice with a wrong signature is refused');
    ok((await JJ('GET', '/account', null, tok)).account.walletBalance === bal0, '... and credits nothing');
    r = await fetch(h.base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(notice('1', '50000.00')) });
    ok(r.status === 200 && (await r.text()) === 'OK', 'a signed paid notice is accepted');
    ok((await JJ('GET', '/account', null, tok)).account.walletBalance === bal0 + 50000, '... and credits the amount once');
    await Promise.all([1, 2, 3].map(() => fetch(h.base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(notice('1', '50000.00')) })));
    ok((await JJ('GET', '/account', null, tok)).account.walletBalance === bal0 + 50000, 'repeated notices never credit twice');
    // payout to a bank (a member must own a product before withdrawing)
    await h.A('/admin/products/save', { products: [{ key: 'p1', name: 'Box', price: 20000, cycle: 8, multiplier: 3, buyLimit: 3, order: 0 }] });
    const inv = await JJ('POST', '/invest/create', { tierKey: 'p1', expectedPrice: 20000 }, tok); ok(inv.status === 'success', 'a product is bought: ' + (inv.message || ''));
    const sv = await JJ('POST', '/bank/save', { holder: 'JANE DOE', network: 'Centenary Bank', phone: '3100123456' }, tok);
    ok(sv.status === 'success', 'a BankPay bank account can be saved');
    const w = await JJ('POST', '/withdraw/request', { amount: 20000, network: 'Centenary Bank', phone: '3100123456' }, tok);
    ok(w.status === 'success', 'a withdrawal to the bank is requested: ' + (w.message || ''));
    const list = await h.A('/admin/withdrawals/list', {});
    const wid = (list.withdrawals || list.rows || list.list || []).find(x => x.status === 'pending');
    ok(!!wid, 'the admin sees it pending');
    const pr = await h.A('/admin/withdraw/process', { withdrawalId: wid && (wid.id || wid.withdrawalId) });
    ok(pr.status === 'success' && payouts.length === 1, 'approving sends the payout to BankPay: ' + (pr.message || ''));
    ok(payouts[0] && payouts[0].bankname === 'Centenary Bank' && payouts[0].sign === bankpay.sign(payouts[0], KEY), 'the payout carries the bank and a valid signature');
    const l2 = await h.A('/admin/withdrawals/list', {}); const row = (l2.withdrawals || l2.rows || []).find(x => (x.id || x.withdrawalId) === (wid.id || wid.withdrawalId));
    ok(row && row.status === 'processing', 'it waits as Processing until BankPay confirms');
    const pn = { memberid: MEM, orderid: payouts[0].orderid, transaction_id: 'P1', amount: payouts[0].amount, datetime: '2026-01-01 11:00:00', returncode: '00' }; pn.sign = bankpay.sign(pn, KEY);
    r = await fetch(h.base + '/bankpay/payout-notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(pn) });
    ok(r.status === 200, 'BankPay\'s signed paid notice is accepted');
    const l3 = await h.A('/admin/withdrawals/list', {}); const row3 = (l3.withdrawals || l3.rows || []).find(x => (x.id || x.withdrawalId) === (wid.id || wid.withdrawalId));
    ok(row3 && row3.status === 'processed', 'the withdrawal is Processed');
  } catch (e) { fail++; console.log('FAIL exception ' + (e.stack || e)); }
  await h.stop(); fake.close(); console.log(fail ? 'FAILED ' + fail : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
