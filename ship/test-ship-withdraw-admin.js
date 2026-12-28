'use strict';
// BROWSER TEST of the admin Withdrawals tab when payouts go through BankPay. Owner: "I want it processed through BankPay but when I select it, it still remains on Mark as paid."
// The button must say what it does ("Send via BankPay" while BankPay sends; "Mark as paid" only when the admin pays by hand), the confirm must name BankPay and the amount,
// a payout that cannot be sent must say WHY on the screen (not in a toast that vanishes) and stay Pending, and a screen where BankPay is chosen but not ready must warn first.
// A fake BankPay server stands in for pay.bankpay.cfd.
const assert = require('node:assert/strict'), http = require('http'), h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
let payouts = [];
const fake = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
  const f = Object.fromEntries(new URLSearchParams(b)); res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/Pay-payment-draw.aspx')) { payouts.push(f); return res.end(JSON.stringify({ status: 1, msg: { trade_state: 'WAIT PAY', transaction_id: 'P' + payouts.length } })); }
  if (req.url.startsWith('/Pay-Trade-getBalance.aspx')) return res.end(JSON.stringify({ returncode: '00', balance: 99999999 }));
  res.end(JSON.stringify({ returncode: '99' })); }); });
async function member(h) {
  const J = async (...a) => (await h.J(...a)).j;
  await h.A('/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 20000, withdrawMultiple: 0, welcomeBonus: 0 } });
  const cap = await J('GET', '/auth/captcha'); const su = await J('POST', '/auth/signup', { phone: '256771110009', password: 'secret12', captchaId: cap.id, captchaCode: '0000' }); const tok = su.token; await J('POST', '/register', {}, tok);
  await h.A('/admin/products/save', { products: [{ key: 'p1', name: 'Box', price: 20000, cycle: 8, multiplier: 3, buyLimit: 3, order: 0 }] });
  const ul = await (await fetch(h.base + '/admin/users', { headers: { authorization: 'Bearer ' + h.key } })).json(); const uid = ul.users.find(u => /771110009$/.test(u.phone || '')).id;
  const dep = await h.A('/admin/deposit', { userId: uid, amount: 100000, note: 'test' }); ok(dep.status === 'success', 'the member is credited', dep);
  await J('POST', '/invest/create', { tierKey: 'p1', expectedPrice: 20000 }, tok);
  await J('POST', '/bank/save', { holder: 'JANE DOE', network: 'MTN Mobile Money', phone: '782317663' }, tok);
  const w = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Mobile Money', phone: '782317663' }, tok);
  ok(w.status === 'success', 'a withdrawal is requested: ' + (w.message || ''));
}
async function screen(h, br) {
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  const dialogs = []; pg.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await pg.goto(h.front + '/admin/'); await pg.fill('#keyInput', h.key); await pg.click('#loginBtn'); await pg.waitForSelector('#settingsTab', { state: 'visible', timeout: 15000 });
  await pg.click('[data-tab="withdrawals"]'); await pg.waitForSelector('[data-proc]', { timeout: 10000 });
  return { pg, dialogs, errs };
}
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    // A) BankPay connected and the payout email set: the button sends through BankPay
    let h = await h0.start({ env: { BANKPAY_MEMBER_ID: '10001', BANKPAY_KEY: 'k-test-key-123', BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port } });
    try {
      await h.A('/admin/settings/update', { settings: { bankpayPayoutEmail: 'ops@example.com' } }); await member(h);
      const { pg, dialogs, errs } = await screen(h, br);
      ok((await pg.textContent('[data-proc]')).trim() === 'Send via BankPay', 'with BankPay selected the button says Send via BankPay: ' + await pg.textContent('[data-proc]'));
      ok(/Through BankPay/.test(await pg.textContent('#content')) && !/Mark as paid<\/b> only records/.test(await pg.innerHTML('#content')), 'the page explains that BankPay sends');
      ok(await pg.locator('#witBpWarn .panel-card').count() === 0, 'no warning while BankPay is ready');
      await pg.click('[data-proc]'); await pg.waitForTimeout(2500);
      ok(dialogs.length >= 1 && /through BankPay/.test(dialogs[0]) && /MTN Mobile Money \+256782317663/.test(dialogs[0]) && /UGX/.test(dialogs[0]), 'the confirm names BankPay, the amount and the number: ' + dialogs[0]);
      ok(!/does not send anything/.test(dialogs[0]), 'the confirm no longer says nothing is sent');
      ok(payouts.length === 1 && payouts[0].amount, 'the payout reached BankPay once', payouts);
      const rows = (await h.A('/admin/withdrawals/list', {})).withdrawals; ok(rows.length === 1 && rows[0].status === 'processing', 'the row moves to Processing, no longer Pending', rows.map(r => r.status));
      ok(errs.length === 0, 'no page errors', errs);
    } finally { await h.stop(); }
    // B) BankPay chosen but the payout email is empty: a warning first, and the reason in a dialog that stays until read
    payouts = [];
    h = await h0.start({ env: { BANKPAY_MEMBER_ID: '10001', BANKPAY_KEY: 'k-test-key-123', BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port } });
    try {
      await member(h);
      const { pg, dialogs } = await screen(h, br);
      ok(/payout email is empty/.test(await pg.textContent('#witBpWarn')), 'a warning says the payout email is empty: ' + await pg.textContent('#witBpWarn'));
      await pg.click('[data-proc]'); await pg.waitForTimeout(2000);
      ok(dialogs.length >= 2 && /payout email/i.test(dialogs[1]) && /still waiting/.test(dialogs[1]), 'the refusal is shown in a dialog, with the reason: ' + dialogs[1]);
      ok(payouts.length === 0, 'nothing was sent to BankPay');
      ok((await h.A('/admin/withdrawals/list', {})).withdrawals[0].status === 'pending', 'the row stays Pending');
    } finally { await h.stop(); }
    // C) BankPay chosen but not connected (no keys): warning, and Mark as paid is the plain record-only button
    h = await h0.start({});
    try {
      await member(h);
      const { pg } = await screen(h, br);
      ok(/not connected/.test(await pg.textContent('#witBpWarn')) && /only writes the payment down/.test(await pg.textContent('#witBpWarn')), 'a warning says BankPay is not connected and Mark as paid only records');
      ok((await pg.textContent('[data-proc]')).trim() === 'Mark as paid', 'the button is the record-only Mark as paid');
    } finally { await h.stop(); }
    // D) payouts by hand: Mark as paid, plain explanation, no warning
    h = await h0.start({});
    try {
      await h.A('/admin/settings/update', { settings: { withdrawMethod: 'manual' } }); await member(h);
      const { pg, dialogs } = await screen(h, br);
      ok((await pg.textContent('[data-proc]')).trim() === 'Mark as paid' && /By hand/.test(await pg.textContent('#content')) && await pg.locator('#witBpWarn .panel-card').count() === 0, 'by hand: Mark as paid, explained, no warning');
      await pg.click('[data-proc]'); await pg.waitForTimeout(1500);
      ok(/does not send anything/.test(dialogs[0]), 'the by-hand confirm still says nothing is sent');
      ok((await h.A('/admin/withdrawals/list', {})).withdrawals[0].status === 'processed', 'it is recorded as Processed');
    } finally { await h.stop(); }
  } finally { await br.close(); fake.close(); }
  console.log('test-ship-withdraw-admin: ' + n + ' checks passed'); process.exit(0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
