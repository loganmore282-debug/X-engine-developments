'use strict';
// BankPay deposits on the REAL server against a fake BankPay (own database, child process): the order is a signed form POST that returns a payment link, the paid
// notice is verified by its MD5 signature over memId, orderNo, transId, payAmount, datetime, code and credits the ACTUAL amount exactly once, a forged or failed
// notice credits nothing, and a member's Refresh asks BankPay's order query when the notice never arrived.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const bankpay = require('./bankpay');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-bankpay-')), PORT = 4500 + Math.floor(Math.random() * 90), KEY = 'bankpay-admin-key-1234567890', MID = '10002', SECRET = 'merchant-secret-abcdef123456';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
// ---- the fake BankPay
const orders = new Map(); let created = 0, queries = 0, refuse = false;
const fake = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(body)); res.setHeader('content-type', 'application/json');
    if (req.url === '/Pay-payment.aspx') {
      ok(/application\/x-www-form-urlencoded/.test(req.headers['content-type']), 'the order is a form POST, not JSON');
      if (refuse) return res.end(JSON.stringify({ status: 0, msg: 'Merchant ID error' }));
      const want = bankpay.sign(f, SECRET);
      if (f.pay_md5sign !== want) return res.end(JSON.stringify({ status: 0, msg: 'sign error' }));
      eq([f.pay_memberid, f.pay_currency, f.pay_bankcode, f.return_type], [MID, 'ETB', 'bank', 'json'], 'order fields');
      ok(/^[A-Za-z0-9]{16,32}$/.test(f.pay_orderid), 'order id is 16-32 characters: ' + f.pay_orderid);
      ok(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(f.pay_applydate) && /^\d+\.\d\d$/.test(f.pay_amount), 'date and amount formats');
      ok(/\/bankpay\/notify$/.test(f.pay_notifyurl) && f.pay_callbackurl === f.pay_notifyurl, 'notify and callback urls are the same address, as the BankPay FAQ asks');
      created++; orders.set(f.pay_orderid, { amount: f.pay_amount, notifyUrl: f.pay_notifyurl, paid: false, act: 0 });
      return res.end(JSON.stringify({ returncode: 200, payurl: 'http://127.0.0.1:' + fake.address().port + '/pay/' + f.pay_orderid, sign: 'X' }));
    }
    if (req.url === '/Pay-Trade-query.aspx') {
      queries++;
      if (f.sign !== bankpay.sign({ memberid: f.memberid, orderid: f.orderid }, SECRET)) return res.end(JSON.stringify({ returncode: '-1' }));
      const o = orders.get(f.orderid); if (!o) return res.end(JSON.stringify({ returncode: '-1' }));
      return res.end(JSON.stringify({ memberid: MID, orderid: f.orderid, amount: o.amount, act_amount: String(o.act), returncode: '00', trade_state: o.paid ? 'SUCCESS' : (o.closed ? 'CLOSED' : 'NOTPAY'), transaction_id: 'T' + f.orderid }));
    }
    res.statusCode = 404; res.end('{}');
  });
});
let out = ''; let child;
const J = async (m, p, b, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const notify = async (o, over) => {
  const f = Object.assign({ memId: MID, orderNo: o.orderNo, transId: 'TR' + o.orderNo, payAmount: o.payAmount, datetime: '20261208101010', code: '1', msg: '', attach: '' }, over || {});
  if (!(over && over.sign)) f.sign = bankpay.sign({ memId: f.memId, orderNo: f.orderNo, transId: f.transId, payAmount: f.payAmount, datetime: f.datetime, code: f.code }, SECRET);
  const r = await fetch(base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() });
  return { s: r.status, t: await r.text() };
};
const wallet = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
(async () => {
  // the signature rule itself, from the BankPay document's own example
  eq(bankpay.sign({ pay_amount: '0.08', pay_applydate: '2018-06-06 20:10:00', pay_bankcode: 'bank', pay_callbackurl: 'https://google.com/page.php', pay_memberid: '10002', pay_notifyurl: 'https://google.com/server.php', pay_orderid: 'E20181208122100208716', pay_md5sign: 'x', return_type: 'json' }, '2c461fdecf75921f68482675206204c3'), 'C2075878B7AD4EFC3992C481C62EFBC1', "BankPay's documented example signs to C2075878...");
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', BANKPAY_RECONCILE_MS: '1500', BANKPAY_HOLD_MS: '3000', BANKPAY_MEMBER_ID: MID, BANKPAY_KEY: SECRET, BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const su = await J('POST', '/auth/signup', { phone: '9' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'), password: 'secret12' }); ok(su.s === 200 && su.j.token, 'sign-up with an Ethiopian number', su);
  const T = su.j.token; ok((await J('POST', '/register', { referralCode: '', pin: '123456' }, T)).s === 200, 'registration');
  const pub = (await J('GET', '/public/settings')).j.settings;
  eq([pub.bankpayOn, 'bankpayBankcode' in pub, 'bankpayEnabled' in pub], [true, false, false], 'public settings say BankPay is on and hide its code');
  // orders
  eq((await J('POST', '/deposit/bankpay/order', { amount: 40000 })).s, 401, 'an order needs a sign-in');
  let r = await J('POST', '/deposit/bankpay/order', { amount: 5 }, T); eq(r.s, 400, 'below the minimum is refused');
  r = await J('POST', '/deposit/bankpay/order', { amount: 40000 }, T); eq(r.s, 200, 'order made'); ok(/^http:\/\/127\.0\.0\.1:\d+\/pay\//.test(r.j.payUrl), 'the member gets the BankPay payment link');
  const dep1 = r.j.depositId, ref1 = r.j.reference; eq(created, 1, 'one order reached BankPay');
  let st = await J('POST', '/deposit/bankpay/status', { depositId: dep1 }, T); eq([st.s, st.j.state], [200, 'pending'], 'pending while unpaid'); ok(queries >= 1, 'Refresh asked BankPay');
  // forged and failed notices
  eq((await notify({ orderNo: ref1, payAmount: '40000.00' }, { sign: 'DEADBEEF' })).s, 400, 'a forged signature is refused');
  eq((await notify({ orderNo: ref1, payAmount: '40000.00' }, { memId: '99999' })).s, 400, "another merchant's id is refused");
  const w0 = await wallet(T); ok(w0 >= 0, 'welcome bonus aside');
  r = await notify({ orderNo: ref1, payAmount: '40000.00' }, { code: '0', msg: 'cancelled' }); eq([r.s, r.t], [200, 'OK'], 'a failed notice is acknowledged');
  st = await J('POST', '/deposit/bankpay/status', { depositId: dep1 }, T); eq(st.j.state, 'failed', 'and the order shows failed'); eq(await wallet(T), w0, 'with nothing credited');
  // paid: the actual amount is booked, once, however many times it is sent
  const before = await wallet(T);
  const many = await Promise.all([1, 2, 3, 4, 5].map(() => notify({ orderNo: ref1, payAmount: '39500.00' })));
  ok(many.every(x => x.t === 'OK'), 'the paid notice is acknowledged each time');
  eq((await wallet(T)) - before, 39500, 'the ACTUAL amount (39,500, not the 40,000 asked) is credited exactly once');
  st = await J('POST', '/deposit/bankpay/status', { depositId: dep1 }, T); eq([st.j.state, st.j.amountPaid], ['matched', 39500], 'the order shows paid with the amount');
  const tx = (await J('GET', '/transactions', null, T)).j; ok(JSON.stringify(tx).includes('Deposit: Success'), 'the deposit is in the records');
  // a notice for an order that is not ours is acknowledged and ignored
  eq((await notify({ orderNo: 'NOSUCHORDER1234567', payAmount: '100.00' })).t, 'OK', 'an unknown order is acknowledged');
  // Refresh finds a payment whose notice never arrived (BankPay order query)
  r = await J('POST', '/deposit/bankpay/order', { amount: 50000 }, T); await sleep(3100);
  r = await J('POST', '/deposit/bankpay/order', { amount: 50000 }, T); eq(r.s, 200, 'second order'); const ref2 = r.j.reference, dep2 = r.j.depositId;
  const o2 = orders.get(ref2); o2.paid = true; o2.act = 50000;
  const b2 = await wallet(T);
  st = await J('POST', '/deposit/bankpay/status', { depositId: dep2 }, T); eq([st.j.state, st.j.amountPaid], ['matched', 50000], 'Refresh settles it from the order query');
  eq((await wallet(T)) - b2, 50000, 'credited once');
  await J('POST', '/deposit/bankpay/status', { depositId: dep2 }, T); await notify({ orderNo: ref2, payAmount: '50000.00' }); eq((await wallet(T)) - b2, 50000, 'a later notice does not credit again');
  // BankPay's own id and the callback log in Admin
  { const L = (await J('POST', '/admin/deposits/list', {}, KEY)).j.deposits, row1 = L.find(x => x.ref === ref1), row2 = L.find(x => x.ref === ref2);
    ok(row1 && row1.transId === 'TR' + ref1, 'the recharge keeps BankPay\'s own id from the paid notice', row1 && row1.transId); ok(row2 && /^T/.test(row2.transId || '') && row2.bankpayStateText, 'and from the order query, with what BankPay said', row2);
    const lg = (await J('POST', '/admin/bankpay/log', {}, KEY)).j.rows.map(x => x.result);
    ok(lg.some(x => /refused: bad signature/.test(x)) && lg.some(x => /refused: wrong merchant/.test(x)) && lg.some(x => /^paid: credited 39500/.test(x)) && lg.some(x => /ignored: no BankPay order/.test(x)), 'the callback log lists forged, wrong-merchant, paid and unknown-order notices', lg);
    eq((await J('POST', '/admin/bankpay/log', {}, T)).s, 401, 'a member cannot read the log'); }
  // the member leaves the app right after paying and the notice never comes: the server asks BankPay by itself
  await sleep(3100); r = await J('POST', '/deposit/bankpay/order', { amount: 45000 }, T); eq(r.s, 200, 'third order'); const ref3 = r.j.reference, dep3 = r.j.depositId;
  const o3 = orders.get(ref3); o3.paid = true; o3.act = 45000; const b3 = await wallet(T);
  for (let i = 0; i < 20 && (await wallet(T)) === b3; i++) await sleep(500);
  eq((await wallet(T)) - b3, 45000, 'a paid order the member never came back to check is credited by the server itself');
  eq((await J('POST', '/deposit/bankpay/status', { depositId: dep3 }, T)).j.state, 'matched', 'and shows paid');
  // real time: a held status request is answered the moment the notice arrives
  await sleep(3100); r = await J('POST', '/deposit/bankpay/order', { amount: 41000 }, T); eq(r.s, 200, 'fourth order'); const ref4 = r.j.reference, dep4 = r.j.depositId, b4 = await wallet(T);
  const held = J('POST', '/deposit/bankpay/status', { depositId: dep4, wait: true }, T); const t0 = Date.now();
  await sleep(900); await notify({ orderNo: ref4, payAmount: '41000.00' });
  const heldAns = await held; ok(Date.now() - t0 < 6000, 'the held request was answered at once (' + (Date.now() - t0) + ' ms), not after its 20 s'); eq([heldAns.j.state, heldAns.j.amountPaid], ['matched', 41000], 'with the paid result'); eq((await wallet(T)) - b4, 41000, 'credited once');
  // a held request really WAITS (it used to return at once, which made the app ask every 250 ms)
  await sleep(3100); r = await J('POST', '/deposit/bankpay/order', { amount: 44000 }, T); const dep6 = r.j.depositId; const tH = Date.now();
  const idle = await J('POST', '/deposit/bankpay/status', { depositId: dep6, wait: true }, T); const took = Date.now() - tH;
  ok(took >= 2500 && took < 8000 && idle.j.state === 'pending', 'an unpaid order is held for the whole wait (' + took + ' ms) and still pending');
  // an order BankPay itself closed (its page said Order Expired / No payment channel) shows as failed in the app
  await sleep(3100); r = await J('POST', '/deposit/bankpay/order', { amount: 42000 }, T); const dep5 = r.j.depositId, ref5 = r.j.reference; orders.get(ref5).closed = true;
  st = await J('POST', '/deposit/bankpay/status', { depositId: dep5 }, T);
  if (st.j.state !== 'failed') { await sleep(4200); st = await J('POST', '/deposit/bankpay/status', { depositId: dep5 }, T); console.log('note: the closed order needed a second ask, first answer was ' + st.j.state); }
  eq(st.j.state, 'failed', 'a closed order shows failed'); ok(/expired|channel/i.test(st.j.message), 'with an honest message: ' + st.j.message);
  { const txs = (await J('GET', '/transactions', null, T)).j.transactions || [], byDep = id => txs.filter(t => t.depositId === id);
    eq(byDep(dep6).map(t => [t.type, t.status]), [['deposit', 'pending']], 'an order that was opened but not paid is in Deposit Records as pending (it used to leave no record)');
    eq(byDep(dep5).map(t => [t.type, t.status, t.amount]), [['deposit', 'failed', 0]], 'an order BankPay closed shows as failed in the records');
    eq(byDep(dep4).map(t => [t.status, t.amount]), [['success', 41000]], 'a paid order shows once, as success with its amount (not a second row)'); }
  // a browser sent back from BankPay's page gets a page that returns to the app; BankPay's server gets the text OK
  await sleep(3100);
  const rO = await fetch(base + '/deposit/bankpay/order', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + T, origin: 'http://app.example.test:8104' }, body: JSON.stringify({ amount: 43000 }) }); const jO = await rO.json(); eq(rO.status, 200, 'order with an origin');
  const f6 = { memId: MID, orderNo: jO.reference, transId: 'TRB1', payAmount: '43000.00', datetime: '20261208101010', code: '1' }; f6.sign = bankpay.sign({ memId: f6.memId, orderNo: f6.orderNo, transId: f6.transId, payAmount: f6.payAmount, datetime: f6.datetime, code: f6.code }, SECRET);
  const rB = await fetch(base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html,application/xhtml+xml' }, body: new URLSearchParams(f6).toString() }); const pageB = await rB.text();
  ok(rB.status === 200 && /Payment received/.test(pageB) && pageB.includes('http://app.example.test:8104'), 'a browser gets a thank-you page that sends it back to the app');
  eq(await wallet(T) - (b4 + 41000) >= 43000, true, 'and the money was credited by the same call');
  // another member cannot read it; BankPay refusing the order is a friendly error
  const su2 = await J('POST', '/auth/signup', { phone: '9' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su2.j.token);
  eq((await J('POST', '/deposit/bankpay/status', { depositId: dep2 }, su2.j.token)).s, 404, "another member cannot read someone's order");
  refuse = true; await sleep(3100); r = await J('POST', '/deposit/bankpay/order', { amount: 40000 }, su2.j.token); eq(r.s, 502, 'a refused order is a 502'); ok(/busy/i.test(r.j.message) && !/Merchant/.test(r.j.message), 'with a friendly message, never the gateway text');
  // admin: check a recharge's status with BankPay (one, and all)
  refuse = false; await sleep(3100);
  { const T2 = su2.j.token; const o1 = await J('POST', '/deposit/bankpay/order', { amount: 31000 }, T2); await sleep(3100); const o2 = await J('POST', '/deposit/bankpay/order', { amount: 32000 }, T2); await sleep(3100); const o3 = await J('POST', '/deposit/bankpay/order', { amount: 33000 }, T2);
    eq([o1.s, o2.s, o3.s], [200, 200, 200], 'three orders for the check tests');
    eq((await J('POST', '/admin/deposit/bankpay-check', { depositId: o1.j.depositId })).s, 401, 'checking a recharge needs the admin key'); eq((await J('POST', '/admin/deposits/bankpay-check-all', {})).s, 401, 'and so does checking them all');
    let c = await J('POST', '/admin/deposit/bankpay-check', { depositId: o1.j.depositId }, KEY); eq([c.s, c.j.outcome], [200, 'wait'], 'an unpaid order says BankPay has not been paid yet'); ok(/NOTPAY/.test(c.j.message), 'with BankPay\'s own state: ' + c.j.message);
    const w0 = await wallet(T2); orders.get(o1.j.reference).paid = true; orders.get(o1.j.reference).act = 31000;
    c = await J('POST', '/admin/deposit/bankpay-check', { depositId: o1.j.depositId }, KEY); ok(['credited', 'credited-before'].includes(c.j.outcome), 'a paid order is credited: ' + c.j.outcome); eq(await wallet(T2), w0 + 31000, 'the member got the money');
    c = await J('POST', '/admin/deposit/bankpay-check', { depositId: o1.j.depositId }, KEY); eq(c.j.outcome, 'credited-before', 'checking it again credits nothing more'); eq(await wallet(T2), w0 + 31000, 'the wallet is unchanged');
    orders.get(o2.j.reference).closed = true; orders.get(o3.j.reference).paid = true; orders.get(o3.j.reference).act = 33000;
    const all = await J('POST', '/admin/deposits/bankpay-check-all', {}, KEY); eq(all.s, 200, 'check all answers'); ok(all.j.checked >= 1 && /Checked \d+ BankPay recharge/.test(all.j.message), 'and says what it did: ' + all.j.message);
    eq(await wallet(T2), w0 + 31000 + 33000, 'the paid one was credited, once'); const rows = (await J('POST', '/admin/deposits/list', {}, KEY)).j.deposits; ok(rows.find(x => x.id === o2.j.depositId).status === 'failed', 'the one BankPay closed is marked failed');
    eq((await J('POST', '/admin/deposit/bankpay-check', { depositId: 'nope' }, KEY)).j.outcome, 'missing', 'an unknown recharge is reported, not crashed'); }
  // settings
  r = await J('POST', '/admin/settings/update', { settings: { bankpayBankcode: 'bad code!' } }); eq(r.s, 401, 'settings need the owner');
  console.log(`PASS: BankPay deposits (${n} checks)`); child.kill('SIGKILL'); fake.close(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-1800)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
