'use strict';
// BankPay payouts on the REAL server against a fake BankPay: off by default; one press sends one signed form; BankPay accepting leaves the row 'sending'
// until its signed notice (or the order query) says paid -> processed, or failed -> declined and refunded; a refusal puts the row back to pending; a silent
// BankPay leaves it 'sending' (never sent twice); a forged notice does nothing; a double click sends once.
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
  ok(/family: 4/.test(fs.readFileSync(path.join(__dirname, 'bankpay.js'), 'utf8')), 'BankPay calls are made over IPv4 only (BankPay refuses an IPv6 source address)');
  { // the admin pieces sit in the right templates (a balance bar put in the wrong tab once crashed the Withdrawals tab and left its table empty)
    const ad = fs.readFileSync(path.join(__dirname, 'admin-src', 'index.html'), 'utf8');
    const w0 = ad.indexOf('async function renderWithdrawals'), w1 = ad.indexOf('function witStatusPill');
    const inWit = ad.slice(w0, w1), outside = ad.slice(0, w0) + ad.slice(w1);
    ok(/id="witBpBal"/.test(inWit) && !/witBpBal/.test(outside.replace(/\['dashBpBal','witBpBal','bpBal'\]/g, '')), 'the Withdrawals balance bar is in the Withdrawals template only');
    ok(/id="dashBpBal"/.test(ad) && /async function paintBpBal/.test(ad) && /paintBpBal\(\)\.catch/.test(ad.slice(ad.indexOf('function liveTick'), ad.indexOf('function liveTick') + 400)), 'the Dashboard card exists and refreshes with the 30-second live tick');
  }
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', DB_ENGINE: 'local', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', BANKPAY_RECONCILE_MS: '1500', BANKPAY_MEMBER_ID: MID, BANKPAY_KEY: SECRET, BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port, PUBLIC_API_URL: base }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  try {
        await A('/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 1000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, autoApproveWithdrawalsEnabled: false, withdrawWindowEnabled: false } });
    const members = [];
    for (let i = 0; i < 5; i++) {
      const m = await member();
      await fund(m);
      ok((await wallet(m.tok)) >= 50000, 'member funded');
      const sv = await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'MTN Money', phone: m.bankNo }, m.tok); eq(sv.s, 200, 'wallet saved');
      const saved = (await J('GET', '/bank/list', null, m.tok)).j.accounts[0].phone; const w = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: saved, pin: '123456' }, m.tok); eq([w.s, w.j.net], [200, 18000], 'withdrawal asked: ' + JSON.stringify(w.j).slice(0, 100));
      m.wid = w.j.withdrawalId; m.after = await wallet(m.tok); members.push(m);
    }
    // off by default: the button is refused, the list says manual
    let r = await A('/admin/withdraw/bankpay', { withdrawalId: members[0].wid }); eq(r.s, 400, 'off by default'); eq(drawCalls, 0, 'nothing reached BankPay');
    eq((await listW()).bankpayPayout, false, 'the list says BankPay payouts are off');
    r = await A('/admin/settings/update', { settings: { bankpayPayoutEnabled: true, bankpayPayoutBankcode: 'bank', bankpayPayoutEmail: 'bad mail' } }); eq(r.s, 400, 'a bad e-mail is refused');
    r = await A('/admin/settings/update', { settings: { bankpayPayoutEnabled: true, bankpayPayoutBankcode: 'bank', bankpayPayoutEmail: 'payout@snack.app' } }); eq(r.s, 200, 'switched on');
    eq((await listW()).bankpayPayout, true, 'the list now offers BankPay payouts');
    const pub = (await J('GET', '/public/settings')).j.settings; ok(!('bankpayPayoutEnabled' in pub) && !('bankpayPayoutEmail' in pub), 'the payout settings stay private');
    eq((await J('POST', '/admin/withdraw/bankpay', { withdrawalId: members[0].wid }, members[0].tok)).s, 401, 'a member cannot send payouts');
    // 1: accepted, then the signed notice says paid -> processed, once
    const [m1, m2, m3, m4, m5] = members;
    const both = await Promise.all([A('/admin/withdraw/bankpay', { withdrawalId: m1.wid }), A('/admin/withdraw/bankpay', { withdrawalId: m1.wid })]);
    ok(both.filter(x => x.s === 200).length === 1, 'a double click sends once: ' + JSON.stringify(both.map(x => x.s))); eq(drawCalls, 1, 'one payout form reached BankPay');
    let w = (await listW()).withdrawals.find(x => x.id === m1.wid); eq([w.status, w.payoutMethod], ['sending', 'bankpay'], 'row is Sending via BankPay');
    const o1 = [...payouts.entries()][0]; const ord1 = { orderid: o1[0], amount: o1[1].amount }; eq(ord1.amount, '18000', 'the net amount was asked');
    eq((await notify(ord1, { sign: 'DEADBEEF' })).s, 400, 'a forged notice is refused'); eq((await notify(ord1, { memberid: '999' })).s, 400, "another merchant's notice is refused");
    w = (await listW()).withdrawals.find(x => x.id === m1.wid); eq(w.status, 'sending', 'still sending after forged notices');
    eq((await notify({ orderid: ord1.orderid, amount: '17000' })).t, 'OK', 'a wrong amount is acknowledged');
    w = (await listW()).withdrawals.find(x => x.id === m1.wid); eq(w.status, 'sending', 'but a different amount never settles it');
    const rs = await Promise.all([1, 2, 3].map(() => notify(ord1))); ok(rs.every(x => x.t === 'OK'), 'the paid notice is acknowledged');
    w = (await listW()).withdrawals.find(x => x.id === m1.wid); eq([w.status, w.processedBy, w.payoutMethod], ['processed', 'owner', 'bankpay'], 'paid -> processed');
    eq(await wallet(m1.tok), m1.after, 'the wallet is not touched again');
    // 2: refused by BankPay -> back to pending, retry works
    mode = 'refuse'; r = await A('/admin/withdraw/bankpay', { withdrawalId: m2.wid }); eq(r.s, 400, 'refused'); ok(/too small/.test(r.j.message), 'the reason is shown: ' + r.j.message);
    w = (await listW()).withdrawals.find(x => x.id === m2.wid); eq(w.status, 'pending', 'back to pending'); ok(/BankPay refused/.test(w.bankpayNote), 'with the note');
    mode = 'accept'; r = await A('/admin/withdraw/bankpay', { withdrawalId: m2.wid }); eq(r.s, 200, 'sent on the retry');
    // 3: accepted, then the notice says it failed -> declined and refunded once
    r = await A('/admin/withdraw/bankpay', { withdrawalId: m3.wid }); eq(r.s, 200, 'm3 sent');
    const ord3b = { orderid: [...payouts.keys()][2], amount: '18000' };
    await Promise.all([notify(ord3b, { returncode: 'fail', msg: 'account closed' }), notify(ord3b, { returncode: 'fail', msg: 'account closed' })]);
    w = (await listW()).withdrawals.find(x => x.id === m3.wid); eq(w.status, 'declined', 'failed -> declined'); await sleep(200);
    eq(await wallet(m3.tok), m3.after + 20000, 'the member was refunded the full 20,000 exactly once');
    // 4: m2 stays sending; the order query settles it (paid) without a notice
    const ord2 = [...payouts.keys()][1]; payouts.get(ord2).state = 'WAIT PAY';
    { const pre = await A('/admin/withdraw/bankpay-check', { withdrawalId: m2.wid }); ok(/still processing/.test(pre.j.message), 'while BankPay is processing the admin is told so: ' + pre.j.message); const row = (await listW()).withdrawals.find(x => x.id === m2.wid); ok(/WAIT PAY/.test(row.bankpayStateText || '') && row.bankpayCheckedAt, 'and the row shows what BankPay answered and when', row.bankpayStateText); } payouts.get(ord2).state = 'SUCCESS';
    r = await A('/admin/withdraw/bankpay-check', { withdrawalId: m2.wid }); eq(r.s, 200, 'check ok'); w = (await listW()).withdrawals.find(x => x.id === m2.wid); eq(w.status, 'processed', 'the query found it paid');
    // 5: BankPay silent: stays sending, no second send, release is owner-only and works only if BankPay never knew it
    mode = 'silent'; r = await A('/admin/withdraw/bankpay', { withdrawalId: m4.wid }); eq(r.s, 200, 'silent BankPay still answers the admin'); ok(/Check status/.test(r.j.message), r.j.message);
    w = (await listW()).withdrawals.find(x => x.id === m4.wid); eq(w.status, 'sending', 'stays sending'); const calls = drawCalls;
    r = await A('/admin/withdraw/bankpay', { withdrawalId: m4.wid }); eq(r.s, 400, 'it cannot be sent a second time'); eq(drawCalls, calls, 'no second form');
    r = await A('/admin/withdraw/bankpay-release', { withdrawalId: m4.wid }); eq(r.s, 200, 'the owner releases it (BankPay never knew the order)');
    w = (await listW()).withdrawals.find(x => x.id === m4.wid); eq(w.status, 'pending', 'back to pending');
    // 6: manual payout still works beside it, and reject too
    r = await A('/admin/withdraw/process', { withdrawalId: m4.wid }); eq(r.s, 200, 'Mark as paid still works'); r = await A('/admin/withdraw/reject', { withdrawalId: m5.wid, reason: 'test' }); eq(r.s, 200, 'Reject still works');
    // 6a: BankPay's own ids and the callback log
    { const w1 = (await listW()).withdrawals.find(x => x.id === m1.wid); ok(w1.bankpayOrderId && w1.bankpayTransId === 'TX' + w1.bankpayOrderId, 'the withdrawal shows our order id AND BankPay\'s own id', [w1.bankpayOrderId, w1.bankpayTransId]);
      const lg = await A('/admin/bankpay/log'); eq(lg.s, 200, 'the callback log can be read'); const rs2 = lg.j.rows.map(x => x.result);
      ok(rs2.some(x => /refused: bad signature/.test(x)), 'a forged notice is in the log as refused (bad signature)', rs2); ok(rs2.some(x => /refused: wrong merchant/.test(x)), 'and a wrong merchant too'); ok(rs2.some(x => /paid notice -> paid/.test(x)), 'and the real paid notice with what was done');
      ok(lg.j.rows.some(x => x.kind === 'payout-notify' && x.order === w1.bankpayOrderId && x.transId === 'TX' + w1.bankpayOrderId), 'with the order number and BankPay\'s id'); eq((await J('POST', '/admin/bankpay/log', {}, members[0].tok)).s, 401, 'a member cannot read the log');
      const st = await A('/admin/bankpay/selftest'); eq([st.s, st.j.results.map(x => x.ok)], [200, [true, true]], 'the reachability test reaches both notice addresses'); const lg2 = await A('/admin/bankpay/log'); ok(lg2.j.rows.some(x => /bad signature|refused/.test(x.result) && x.keys === 'selftest'), 'and the log saw the test calls'); }
    // 6b: the BankPay balance is shown, and a payout bigger than the balance is stopped before it is sent
    { const b = await A('/admin/bankpay/balance'); eq([b.s, b.j.status, b.j.balance, b.j.currency], [200, 'success', 1000000, 'XAF'], 'the admin sees the BankPay balance'); ok(balCalls >= 1, 'asked BankPay');
      eq((await J('POST', '/admin/bankpay/balance', {}, members[0].tok)).s, 401, 'a member cannot read it');
      const mb = await member(); await fund(mb);
      await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'MTN Money', phone: mb.bankNo }, mb.tok);
      const svb = (await J('GET', '/bank/list', null, mb.tok)).j.accounts[0].phone; const wb = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: svb, pin: '123456' }, mb.tok); eq(wb.s, 200, 'mb asked');
      balance = 5000; const dc = drawCalls; r = await A('/admin/withdraw/bankpay', { withdrawalId: wb.j.withdrawalId }); eq(r.s, 400, 'too little at BankPay'); ok(/Top up/.test(r.j.message), r.j.message); eq(drawCalls, dc, 'nothing was sent');
      const x = (await listW()).withdrawals.find(q => q.id === wb.j.withdrawalId); eq(x.status, 'pending', 'it stays pending');
      balanceMode = 'down'; r = await A('/admin/withdraw/bankpay', { withdrawalId: wb.j.withdrawalId }); eq(r.s, 200, 'if the balance cannot be read, BankPay itself decides'); balanceMode = 'ok'; balance = 1000000; }
    // 7: the notice never comes: the server's own recheck settles the payout (paid), and one BankPay rejected is refunded, each exactly once
    const m6 = await member(); await fund(m6);
    await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'MTN Money', phone: m6.bankNo }, m6.tok);
    const sv6 = (await J('GET', '/bank/list', null, m6.tok)).j.accounts[0].phone; const w6 = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: sv6, pin: '123456' }, m6.tok); eq(w6.s, 200, 'm6 asked');
    const aft6 = await wallet(m6.tok); mode = 'accept'; const keysBefore = new Set(payouts.keys());
    eq((await A('/admin/withdraw/bankpay', { withdrawalId: w6.j.withdrawalId })).s, 200, 'm6 sent'); const ord6 = [...payouts.keys()].find(k => !keysBefore.has(k));
    payouts.get(ord6).state = 'REFUSE';
    for (let i = 0; i < 30; i++) { await sleep(300); const x = (await listW()).withdrawals.find(q => q.id === w6.j.withdrawalId); if (x.status !== 'sending') break; }
    w = (await listW()).withdrawals.find(x => x.id === w6.j.withdrawalId); eq([w.status, w.declinedBy], ['declined', undefined], 'the recheck found BankPay rejected it: declined by the system, no staff name');
    await sleep(300); eq(await wallet(m6.tok), aft6 + 20000, 'and the member got the 20,000 back once');
    // 8: BankPay answers PENDING (taken, still processing): it counts as sent, the row stays Sending, and pressing again never pays twice
    const m8 = await member(); await fund(m8);
    await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'MTN Money', phone: m8.bankNo }, m8.tok);
    const sv8 = (await J('GET', '/bank/list', null, m8.tok)).j.accounts[0].phone; const w8 = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: sv8, pin: '123456' }, m8.tok); eq(w8.s, 200, 'm8 asked');
    { const before8 = drawCalls; mode = 'pending'; const k8 = new Set(payouts.keys());
      r = await A('/admin/withdraw/bankpay', { withdrawalId: w8.j.withdrawalId }); eq(r.s, 200, 'PENDING from BankPay counts as taken'); ok(!/not accepted/.test(r.j.message || ''), 'no "not accepted" message');
      w = (await listW()).withdrawals.find(x => x.id === w8.j.withdrawalId); eq(w.status, 'sending', 'the row stays Sending, not back to Pending');
      r = await A('/admin/withdraw/bankpay', { withdrawalId: w8.j.withdrawalId }); ok(r.s === 400, 'a second press on a Sending row is refused: ' + r.s);
      eq(drawCalls - before8, 1, 'only ONE payout reached BankPay'); eq([...payouts.keys()].filter(k => !k8.has(k)).length, 1, 'only one order exists'); }
    // 9: BankPay says "no" but did create the order: the row is not put back, and a new press never sends a second order
    const m9 = await member(); await fund(m9);
    await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'MTN Money', phone: m9.bankNo }, m9.tok);
    const sv9 = (await J('GET', '/bank/list', null, m9.tok)).j.accounts[0].phone; const w9 = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: sv9, pin: '123456' }, m9.tok); eq(w9.s, 200, 'm9 asked');
    { const k9 = new Set(payouts.keys()); mode = 'refuse-but-created';
      r = await A('/admin/withdraw/bankpay', { withdrawalId: w9.j.withdrawalId }); eq(r.s, 200, 'BankPay said no but has the order: treated as sent');
      w = (await listW()).withdrawals.find(x => x.id === w9.j.withdrawalId); eq(w.status, 'sending', 'the row stays Sending');
      eq([...payouts.keys()].filter(k => !k9.has(k)).length, 1, 'one order exists at BankPay'); }
    // 10: Cameroon wallets: an Orange Money number is sent as ORANGE / CM0002, and the leading-0 rule can be switched off
    const mo = await member(); await fund(mo);
    eq((await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'Orange Money', phone: mo.bankNo }, mo.tok)).s, 200, 'an Orange Money wallet is saved');
    const wo = await J('POST', '/withdraw/request', { amount: 20000, network: 'Orange Money', phone: mo.bankNo, pin: '123456' }, mo.tok); eq(wo.s, 200, 'mo asked');
    eq((await A('/admin/withdraw/bankpay', { withdrawalId: wo.j.withdrawalId })).s, 200, 'mo sent'); eq([lastPayout.bankname, lastPayout.bankno, lastPayout.cardnumber], ['ORANGE', 'CM0002', '0' + mo.bankNo], 'an Orange Money payout is ORANGE / CM0002 / 0 + the nine digits');
    r = await A('/admin/settings/update', { settings: { bankpayPayoutZero: false } }); eq(r.s, 200, 'the leading-0 rule switched off'); zeroMode = false;
    const mz = await member(); await fund(mz); await J('POST', '/bank/save', { holder: 'Abebe Bekele', network: 'MTN Money', phone: mz.bankNo }, mz.tok);
    const wz = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: mz.bankNo, pin: '123456' }, mz.tok); eq(wz.s, 200, 'mz asked');
    eq((await A('/admin/withdraw/bankpay', { withdrawalId: wz.j.withdrawalId })).s, 200, 'mz sent'); eq([lastPayout.bankname, lastPayout.cardnumber], ['MTN', mz.bankNo], 'with the rule off the number is sent as the nine digits');
    zeroMode = true; await A('/admin/settings/update', { settings: { bankpayPayoutZero: true } });
    ok(!/Unhandled|TypeError|ReferenceError/.test(out), 'no server errors: ' + out.slice(-300));
    console.log('bankpay payout: ' + n + ' checks passed');
  } finally { child.kill(); fake.close(); }
})().catch(e => { console.error(e); try { child.kill(); } catch (_) {} process.exit(1); });
