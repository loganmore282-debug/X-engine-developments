'use strict';
// Automatic withdrawals on the REAL server against a fake BankPay: off by default (nothing is sent); switched on, each pending withdrawal is sent to BankPay by itself
// after its own wait (once, never twice), one over the limit stays for a person, a BankPay refusal is retried later (not at once), nothing is sent while BankPay payouts
// are off, a bad range is refused, and the cap lifted lets the big one go.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const bankpay = require('./bankpay');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-bppo-')), PORT = 4700 + Math.floor(Math.random() * 90), KEY = 'bppo-admin-key-1234567890', MID = '10002', SECRET = 'merchant-secret-abcdef123456';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const orders = new Map();
const payouts = new Map(); let mode = 'accept', drawCalls = 0, balCalls = 0, balance = 1000000, balanceMode = 'ok';
const fake = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(body)); res.setHeader('content-type', 'application/json');
    if (req.url === '/Pay-payment.aspx') { orders.set(f.pay_orderid, f); return res.end(JSON.stringify({ returncode: 200, payurl: 'http://127.0.0.1/pay/' + f.pay_orderid })); }
    if (req.url === '/Pay-payment-draw.aspx') {
      drawCalls++;
      ok(/application\/x-www-form-urlencoded/.test(req.headers['content-type']), 'a form POST');
      if (f.sign !== bankpay.sign(f, SECRET)) return res.end(JSON.stringify({ status: 0, msg: 'sign error' }));
      if (mode === 'silent') { return setTimeout(() => res.destroy(), 10); }
      if (mode === 'refuse') return res.end(JSON.stringify({ status: 0, msg: 'Error 99, The withdrawal amount is too small' }));
      ok(/^[A-Za-z0-9]{16,32}$/.test(f.orderid) && f.memberid === MID && f.pay_currency === 'XAF' && f.bankcode === 'bank' && /^\d+$/.test(f.amount), 'payout fields (a WHOLE amount: Cameroon takes integers only)', f);
      ok(/\/bankpay\/payout-notify$/.test(f.notifyurl) && f.mobile && f.email && f.accountname === 'Abebe Bekele', 'recipient fields', f);
      ok(({ MTN: 'CM0001', ORANGE: 'CM0002' })[f.bankname] === f.bankno, 'bankname MTN/ORANGE with its bank code CM0001/CM0002', f);
      ok(f.cardnumber === (zeroMode ? '0' : '') + f.mobile && /^6\d{8}$/.test(f.mobile), 'the wallet number is sent as 0 + the nine digits (the BankPay document)', f);
      lastPayout = f;
      payouts.set(f.orderid, { amount: f.amount, notifyUrl: f.notifyurl, state: 'WAIT PAY' });
      if (mode === 'refuse-but-created') { payouts.set(f.orderid, { amount: f.amount, notifyUrl: f.notifyurl, state: 'WAIT PAY' }); }
      if (mode === 'refuse-but-created') { return res.end(JSON.stringify({ status: 0, msg: 'Error 5, please retry' })); }
      return res.end(JSON.stringify({ status: 1, msg: { memberid: MID, transaction_id: 'TX' + f.orderid, orderid: f.orderid, amount: f.amount, trade_state: mode === 'pending' ? 'PENDING' : 'SUCCESS' } }));
    }
    if (req.url === '/Pay-Trade-dfquery.aspx') {
      if (f.sign !== bankpay.sign({ memberid: f.memberid, orderid: f.orderid }, SECRET)) return res.end(JSON.stringify({ returncode: '-1' }));
      const o = payouts.get(f.orderid); if (!o) return res.end(JSON.stringify({ returncode: '-1' }));
      return res.end(JSON.stringify({ memberid: MID, orderid: f.orderid, amount: o.amount, fee: '0', returncode: '00', trade_state: o.state, trade_msg: o.state === 'REFUSE' ? 'bank rejected' : '' }));
    }
    if (req.url === '/Pay-Trade-getBalance.aspx') {
      balCalls++;
      if (f.sign !== bankpay.sign({ memberid: f.memberid }, SECRET) || f.memberid !== MID) return res.end(JSON.stringify({ status: 0, msg: 'sign error' }));
      if (balanceMode === 'down') return res.end(JSON.stringify({ status: 0, msg: 'busy' }));
      return res.end(JSON.stringify({ memberid: MID, balance: String(balance), returncode: '00', sign: 'X' }));
    }
    res.statusCode = 404; res.end('{}');
  });
});
let child, out = ''; let zeroMode = true, lastPayout = null;
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const A = (p, b) => J('POST', p, b || {}, null, true);
const wallet = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
const notify = async (o, over) => {
  const f = Object.assign({ memberid: MID, orderid: o.orderid, transaction_id: 'TX' + o.orderid, amount: o.amount, datetime: '20261208101010', returncode: '00', msg: '' }, over || {});
  if (!(over && over.sign)) f.sign = bankpay.sign({ memberid: f.memberid, orderid: f.orderid, transaction_id: f.transaction_id, amount: f.amount, datetime: f.datetime, returncode: f.returncode }, SECRET);
  const r = await fetch(base + '/bankpay/payout-notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() });
  return { s: r.status, t: await r.text() };
};
let phoneN = 0;
async function member() { const su = await J('POST', '/auth/signup', { phone: '6' + String(10000000 + (++phoneN) * 7919 + Math.floor(Math.random() * 1000)).padStart(8, '0'), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid, bankNo: '67' + String(1000000 + phoneN * 37 + Math.floor(Math.random() * 30)).padStart(7, '0') }; }
// funds a member through a real BankPay recharge: the order, then the signed paid notice
let fundN = 0;
async function fund(m) {
  const o = await J('POST', '/deposit/bankpay/order', { amount: 100000 }, m.tok); eq(o.s, 200, 'funding order');
  const f = { memId: MID, orderNo: o.j.reference, transId: 'TF' + (++fundN), payAmount: '100000', datetime: '20261208101010', code: '1' }; f.sign = bankpay.sign(f, SECRET);
  const r = await fetch(base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() }); eq(r.status, 200, 'funding notice');
}
const listW = async () => (await A('/admin/withdrawals/list')).j;
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', DB_ENGINE: 'local', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', BANKPAY_RECONCILE_MS: '60000', BANKPAY_MEMBER_ID: MID, BANKPAY_KEY: SECRET, BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port, PUBLIC_API_URL: base }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  try {
    await A('/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 1000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, withdrawWindowEnabled: false } });
    const ask = async (amount) => {
      const m = await member(); await fund(m);
      eq((await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'MTN Money', phone: m.bankNo }, m.tok)).s, 200, 'wallet saved');
      const w = await J('POST', '/withdraw/request', { amount, network: 'MTN Money', phone: m.bankNo, pin: '123456' }, m.tok); eq(w.s, 200, 'withdrawal asked: ' + JSON.stringify(w.j).slice(0, 100));
      m.wid = w.j.withdrawalId; return m;
    };
    const row = async m => (await listW()).withdrawals.find(x => x.id === m.wid);
    const a1 = await ask(20000), a2 = await ask(20000), big = await ask(40000);
    let r = await A('/admin/settings/update', { settings: { bankpayPayoutEnabled: true, bankpayPayoutBankcode: 'bank', bankpayPayoutEmail: 'payout@snack.app' } }); eq(r.s, 200, 'BankPay payouts on');
    // off by default: nothing is sent by itself
    eq((await listW()).autoWithdrawals, false, 'the list says automatic mode is off');
    await sleep(3500); eq(drawCalls, 0, 'automatic mode off: nothing reached BankPay'); eq((await row(a1)).status, 'pending', 'a1 waits for a person');
    // validation
    r = await A('/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 10, autoApproveMaxSec: 5 } }); eq(r.s, 400, 'a longest wait shorter than the shortest is refused'); ok(/longest wait/i.test(r.j.message || ''), 'with the reason: ' + r.j.message);
    r = await A('/admin/settings/update', { settings: { autoApproveMinSec: 999999 } }); eq(r.s, 400, 'a wait over a day is refused');
    r = await A('/admin/settings/update', { settings: { autoApproveMaxAmount: -5 } }); eq(r.s, 400, 'a negative limit is refused');
    eq(drawCalls, 0, 'refused settings sent nothing');
    // on: waits 1-2 s, limit 25,000
    r = await A('/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 1, autoApproveMaxSec: 2, autoApproveMaxAmount: 25000 } }); eq(r.s, 200, 'automatic mode on');
    eq((await listW()).autoWithdrawals, true, 'the list says automatic mode is on');
    const a3 = await ask(20000);                 // asked after switching on: also sent by itself
    for (let i = 0; i < 40 && drawCalls < 3; i++) await sleep(250);
    await sleep(2500);
    eq(drawCalls, 3, 'exactly three payouts reached BankPay (a1, a2, a3), once each');
    for (const m of [a1, a2, a3]) { const w = await row(m); ok(['sending', 'processed'].includes(w.status) && w.payoutMethod === 'bankpay', 'sent through BankPay by itself: ' + w.status + '/' + w.payoutMethod); }
    eq((await row(big)).status, 'pending', 'the 40,000 one is over the 25,000 limit: it stays for a person');
    await sleep(3500); eq(drawCalls, 3, 'nothing is sent twice');
    // a refusal is retried later, not in a loop
    mode = 'refuse'; const bad = await ask(20000);
    for (let i = 0; i < 40 && drawCalls < 4; i++) await sleep(250);
    await sleep(3500); eq(drawCalls, 4, 'a refused one is tried once now (the retry waits a minute)');
    let wb = await row(bad); eq(wb.status, 'pending', 'back to pending after the refusal'); ok(/BankPay refused|too small/i.test(wb.bankpayNote || ''), 'with the note: ' + wb.bankpayNote);
    mode = 'accept';
    // payouts off: nothing is sent even with the automatic switch on
    r = await A('/admin/settings/update', { settings: { bankpayPayoutEnabled: false } }); eq(r.s, 200, 'BankPay payouts off');
    eq((await listW()).autoWithdrawals, false, 'the list says automatic mode is idle without BankPay payouts');
    const off = await ask(20000); await sleep(4500); eq(drawCalls, 4, 'payouts off: nothing sent'); eq((await row(off)).status, 'pending', 'it waits for a person');
    r = await A('/admin/settings/update', { settings: { bankpayPayoutEnabled: true } }); eq(r.s, 200, 'BankPay payouts back on');
    for (let i = 0; i < 40 && drawCalls < 5; i++) await sleep(250);
    await sleep(1500); eq(drawCalls, 5, 'back on: the waiting one goes out');
    // no limit: the big one goes too
    r = await A('/admin/settings/update', { settings: { autoApproveMaxAmount: 0 } }); eq(r.s, 200, 'limit lifted');
    for (let i = 0; i < 40 && drawCalls < 6; i++) await sleep(250);
    await sleep(1500); eq(drawCalls, 6, 'the 40,000 one goes out once the limit is lifted');
    ok(['sending', 'processed'].includes((await row(big)).status), 'its status moved on');
    // switched off again: a new one waits
    r = await A('/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: false } }); eq(r.s, 200, 'automatic mode off again');
    const last = await ask(20000); await sleep(4500); eq(drawCalls, 6, 'off again: nothing sent'); eq((await row(last)).status, 'pending', 'waits for a person');
    ok(!/Unhandled|TypeError|ReferenceError/.test(out), 'no server errors: ' + out.slice(-300));
    console.log('snack auto withdrawals: ' + n + ' checks passed');
  } finally { child.kill(); fake.close(); }
})().catch(e => { console.error(e); try { child.kill(); } catch (_) {} process.exit(1); });
