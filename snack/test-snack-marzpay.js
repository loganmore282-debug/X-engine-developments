'use strict';
// The UGANDA copy of Snack (SNACK_REGION=ug) on the REAL server against a fake MarzPay: the region payload (UGX, +256, MTN/Airtel, MarzPay), a recharge sends ONE collect request with
// the right fields, is credited ONCE even when the member's status poll, the notice and the sweep all arrive together, a forged notice never credits, a refusal fails the row, a different
// amount is held, withdrawals go out through send-money (Approve, automatic, refusal, silence, Check status, Release), and the balance is read.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-mz-')), PORT = 4800 + Math.floor(Math.random() * 90), KEY = 'mz-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
const MZKEY = Buffer.from('apikey:apisecret').toString('base64');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const collects = new Map(), sends = new Map();       // uuid -> { status, amount, reference, body }
let collectMode = 'accept', sendMode = 'accept', balance = 5000000, balanceMode = 'ok', collectCalls = 0, sendCalls = 0, readFail = false;
const json = (res, code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
const fake = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    ok(req.headers.authorization === 'Basic ' + MZKEY, 'every MarzPay call carries the Basic key', req.headers.authorization);
    const u = new URL(req.url, 'http://x'); let b = {}; try { b = body ? JSON.parse(body) : {}; } catch (_) {}
    if (req.method === 'POST' && (u.pathname === '/collect-money' || u.pathname === '/send-money')) {
      const isCollect = u.pathname === '/collect-money', mode = isCollect ? collectMode : sendMode; isCollect ? collectCalls++ : sendCalls++;
      ok(typeof b.amount === 'number' && Number.isInteger(b.amount) && /^\+2567\d{8}$/.test(b.phone_number) && b.country === 'UG' && /^[0-9a-f-]{36}$/.test(b.reference), 'request fields', b);
      if (mode === 'refuse') return json(res, 400, { status: 'error', message: 'Insufficient funds in the wallet' });
      if (mode === 'down') return json(res, 500, { status: 'error', message: 'DATABASE_ERROR' });
      if (mode === 'silent') return setTimeout(() => res.destroy(), 10);
      const uuid = crypto.randomUUID(); (isCollect ? collects : sends).set(uuid, { status: 'processing', amount: b.amount, reference: b.reference, body: b });
      return json(res, 200, { status: 'success', data: { transaction: { uuid, reference: b.reference, status: 'processing', amount: { raw: b.amount } } } });
    }
    let m = u.pathname.match(/^\/(collect|send)-money\/([0-9a-f-]+)$/);
    if (req.method === 'GET' && m) {
      if (readFail) return json(res, 500, { status: 'error' });
      const t = (m[1] === 'collect' ? collects : sends).get(m[2]); if (!t) return json(res, 404, { status: 'error', message: 'not found' });
      return json(res, 200, { status: 'success', data: { transaction: { uuid: m[2], reference: t.shownRef != null ? t.shownRef : t.reference, status: t.status, amount: { raw: t.shown != null ? t.shown : t.amount }, message: t.message || '' } } });
    }
    if (req.method === 'GET' && u.pathname === '/balance') {
      ok(u.searchParams.get('country') === 'UG', 'balance asks for UG');
      if (balanceMode === 'down') return json(res, 403, { status: 'error', message: 'IP not whitelisted' });
      return json(res, 200, { status: 'success', data: { account: { balance: { raw: balance, currency: 'UGX' } } } });
    }
    json(res, 404, { status: 'error' });
  });
});
let child, out = '';
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const A = (p, b) => J('POST', p, b || {}, null, true);
const wallet = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
let phoneN = 0;
const num = () => '7' + String(1000000 + (++phoneN) * 7919 + Math.floor(Math.random() * 1000)).padStart(8, '0');
async function member() { const phone = num(); const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); eq(su.s, 200, 'a Ugandan number signs up: ' + JSON.stringify(su.j).slice(0, 100)); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid, phone }; }
const notice = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ s: r.status, t: await r.text() }));
const depRow = async id => { const l = await A('/admin/deposits/list'); const all = (l.j.deposits || l.j.rows || []); return all.find(x => x.id === id); };
const listW = async () => (await A('/admin/withdrawals/list')).j;
async function order(m, amount, extra) { const r = await J('POST', '/deposit/marzpay/order', Object.assign({ amount }, extra || {}), m.tok); return r; }
async function waitFor(f, ms) { for (let i = 0; i < (ms || 40); i++) { if (await f()) return true; await sleep(250); } return false; }
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', DB_ENGINE: 'local', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', SNACK_REGION: 'ug', MARZPAY_KEY: MZKEY, MARZPAY_BASE: 'http://127.0.0.1:' + fake.address().port, PUBLIC_API_URL: base }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  try {
    // ---- the region the app is told about
    const ps = await J('GET', '/public/settings'); eq(ps.s, 200, 'public settings');
    const rg = ps.j.settings ? ps.j.settings.region : ps.j.region; ok(rg, 'a region is sent', ps.j);
    eq([rg.key, rg.currency, rg.dialCode, rg.gateway], ['ug', 'UGX', '256', 'marzpay'], 'Uganda: UGX, +256, MarzPay');
    ok(rg.wallets.join() === 'MTN Money,Airtel Money', 'wallets MTN Money + Airtel Money', rg.wallets);
    const st = ps.j.settings || ps.j; eq(st.marzpayOn, true, 'the app is told MarzPay recharges are on'); ok(st.depositAvailable !== false, 'deposits are available');
    ok(Number(st.minDeposit) >= 1000, 'the minimum recharge is a Ugandan-sized number: ' + st.minDeposit);
    await A('/admin/settings/update', { settings: { minDeposit: 5000, minWithdraw: 5000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, withdrawWindowEnabled: false } });
    // a Cameroon number is not accepted here
    const cm = await J('POST', '/auth/signup', { phone: '671234567', password: 'secret12' }); ok(cm.s >= 400, 'a Cameroon number is refused on the Uganda copy', cm.j);

    // ---- RECHARGE: one request to MarzPay with the right fields
    const m1 = await member();
    let r = await order(m1, 2000); eq(r.s, 400, 'below the minimum is refused'); r = await order(m1, 20000, { phone: '123' }); eq(r.s, 400, 'a bad number is refused');
    r = await order(m1, 20000); eq(r.s, 200, 'recharge started: ' + JSON.stringify(r.j).slice(0, 120)); const dep1 = r.j.depositId;
    ok(/^(MTN|Airtel)$/.test(r.j.network), 'the order names its network: ' + r.j.network);
    eq(r.j.phone, '0' + m1.phone, 'the number the prompt goes to is the member\'s own, shown as 0 + nine digits');
    ok(await waitFor(async () => collectCalls === 1), 'MarzPay got the collect request'); eq(collectCalls, 1, 'exactly ONE collect request');
    const c1 = [...collects.values()][0]; eq(c1.body.phone_number, '+256' + m1.phone, 'sent to +256 + the member number'); eq(c1.body.amount, 20000, 'the amount asked');
    ok(/\/marzpay\/notify$/.test(c1.body.callback_url || ''), 'the notice address is ours: ' + c1.body.callback_url);
    // a second tap on Pay while the prompt is live shows the SAME prompt
    r = await order(m1, 20000); eq(r.s, 200, 'second tap'); eq(r.j.depositId, dep1, 'the same prompt, not a second one'); await sleep(400); eq(collectCalls, 1, 'MarzPay was not asked twice');
    // still waiting
    const poll = id => J('POST', '/deposit/marzpay/status', { depositId: id }, m1.tok);
    r = await poll(dep1); eq(r.j.state, 'pending', 'pending while the member has not approved'); eq(await wallet(m1.tok), 0, 'nothing credited yet');
    // a forged notice (says completed, but MarzPay's API says processing) credits nothing
    const uuid1 = [...collects.keys()][0];
    let nr = await notice('/marzpay/notify', { reference: c1.reference, status: 'completed', data: { transaction: { uuid: uuid1, reference: c1.reference, status: 'completed', amount: 20000 } } }); eq(nr.s, 200, 'a notice is always answered quickly');
    await sleep(800); eq(await wallet(m1.tok), 0, 'a forged "completed" notice credits nothing: MarzPay\'s API is asked and says processing');
    // the member approves: the poll, two notices and the sweep all arrive together -> credited ONCE
    collects.get(uuid1).status = 'completed';
    const par = await Promise.all([poll(dep1), poll(dep1), notice('/marzpay/notify', { reference: c1.reference, status: 'completed' }), notice('/marzpay/notify', { reference: c1.reference, status: 'completed' }), A('/admin/deposit/marzpay-check', { depositId: dep1 })]);
    ok(par[0].j.state === 'matched' || par[1].j.state === 'matched', 'a poll says matched');
    await sleep(1200); eq(await wallet(m1.tok), 20000, 'credited exactly ONCE (20,000) though five things arrived at once');
    r = await poll(dep1); eq(r.j.state, 'matched', 'and it stays matched'); await sleep(300); eq(await wallet(m1.tok), 20000, 'a later poll adds nothing');
    await notice('/marzpay/notify', { reference: c1.reference, status: 'completed' }); await sleep(500); eq(await wallet(m1.tok), 20000, 'a late repeat notice adds nothing');

    // ---- a recharge MarzPay refuses outright fails with a friendly message
    collectMode = 'refuse'; const m2 = await member(); r = await order(m2, 10000); eq(r.s, 200, 'order accepted, MarzPay refuses it right after');
    ok(await waitFor(async () => (await poll2(m2, r.j.depositId)).j.state === 'failed'), 'the row fails'); collectMode = 'accept';
    // MarzPay down: the row is NOT failed (the prompt may be live on the phone)
    collectMode = 'down'; const m3 = await member(); r = await order(m3, 10000); await sleep(800); const dd = r.j.depositId;
    eq((await J('POST', '/deposit/marzpay/status', { depositId: dd }, m3.tok)).j.state, 'pending', 'MarzPay down: still pending, not failed'); collectMode = 'accept';
    // declined on the phone
    const m4 = await member(); r = await order(m4, 10000); const d4 = r.j.depositId; await waitFor(async () => collects.size >= 2);
    const c4 = [...collects.entries()].find(([, v]) => v.body.phone_number === '+256' + m4.phone); c4[1].status = 'failed'; c4[1].message = 'Cancelled by the user';
    eq((await J('POST', '/deposit/marzpay/status', { depositId: d4 }, m4.tok)).j.state, 'failed', 'declined on the phone: failed'); eq(await wallet(m4.tok), 0, 'nothing credited');
    // a different amount than asked is held for a person
    const m5 = await member(); r = await order(m5, 10000); const d5 = r.j.depositId; await waitFor(async () => [...collects.values()].some(v => v.body.phone_number === '+256' + m5.phone));
    const c5 = [...collects.values()].find(v => v.body.phone_number === '+256' + m5.phone); c5.status = 'completed'; c5.shown = 3000;
    eq((await J('POST', '/deposit/marzpay/status', { depositId: d5 }, m5.tok)).j.state, 'pending', 'a different amount is not credited'); eq(await wallet(m5.tok), 0, 'wallet untouched');
    ok(/different amount/i.test((await depRow(d5) || {}).marzNote || ''), 'a note for the admin');
    // the gateway says "paid" but names no amount: nothing is credited, a person checks it
    const m5b = await member(); r = await order(m5b, 10000); const d5b = r.j.depositId; await waitFor(async () => [...collects.values()].some(v => v.body.phone_number === '+256' + m5b.phone));
    const c5b = [...collects.values()].find(v => v.body.phone_number === '+256' + m5b.phone); c5b.status = 'completed'; c5b.shown = 0;
    eq((await J('POST', '/deposit/marzpay/status', { depositId: d5b }, m5b.tok)).j.state, 'pending', 'paid with no amount stated: not credited'); eq(await wallet(m5b.tok), 0, 'wallet untouched (no amount)');
    ok(/did not state the amount/i.test((await depRow(d5b) || {}).marzNote || ''), 'a note for the admin (no amount)');
    // the gateway answers with ANOTHER order's reference: nothing is credited
    const m5c = await member(); r = await order(m5c, 10000); const d5c = r.j.depositId; await waitFor(async () => [...collects.values()].some(v => v.body.phone_number === '+256' + m5c.phone));
    const c5c = [...collects.values()].find(v => v.body.phone_number === '+256' + m5c.phone); c5c.status = 'completed'; c5c.shownRef = 'someone-elses-order';
    eq((await J('POST', '/deposit/marzpay/status', { depositId: d5c }, m5c.tok)).j.state, 'pending', 'another order\'s reference: not credited'); eq(await wallet(m5c.tok), 0, 'wallet untouched (wrong reference)');
    ok(/different order reference/i.test((await depRow(d5c) || {}).marzNote || ''), 'a note for the admin (wrong reference)');
    // order spam: a member gets 6 new prompts in 15 minutes, then a friendly 429 (and the phone is NOT asked again)
    { const ms = await member(); let last = null; const before = collectCalls;
      for (let i = 0; i < 8; i++) { last = await order(ms, 10000 + i * 1000); if (last.s === 429 && /Too many recharge attempts/.test(last.j.message || '')) break; await sleep(3100); }
      eq(last.s, 429, 'a member who keeps asking for new prompts is stopped'); ok(/Too many recharge attempts/.test(last.j.message), 'with a friendly message: ' + last.j.message); ok(collectCalls - before <= 6, 'at most 6 prompts were sent: ' + (collectCalls - before)); }
    // one phone number cannot be prompted over and over by many members
    { const victim = num(); let blocked = 0; for (let i = 0; i < 6; i++) { const mv = await member(); const rv = await order(mv, 10000, { phone: '0' + victim }); if (rv.s === 429) blocked++; }
      ok(blocked >= 2, 'a phone number gets at most 4 prompts in 15 minutes (blocked ' + blocked + ' of 6)'); }
    // a session that was ended is refused at once on the money routes
    { const me = await member(); const a1 = await order(me, 10000); eq(a1.s, 200, 'a signed-in member can order');
      await A('/admin/ban', { userId: me.uid, action: 'ban', reason: 'test' }); await A('/admin/ban', { userId: me.uid, action: 'unban' });
      const a2 = await order(me, 11000); eq(a2.s, 401, 'the ended session is refused at once (401), even after the member was allowed back');
      const a3 = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: num(), pin: '123456' }, me.tok); eq(a3.s, 401, 'and a withdrawal with it is refused too'); }
    // the number can be typed (pay from another phone)
    const m6 = await member(), other = num(); r = await order(m6, 10000, { phone: '0' + other }); eq(r.s, 200, 'another number accepted'); eq(r.j.phone, '0' + other, 'prompt goes to the typed number');
    // someone else's deposit id is not readable
    eq((await J('POST', '/deposit/marzpay/status', { depositId: d5 }, m6.tok)).s, 404, 'another member cannot read it');

    // ---- WITHDRAWALS
    const wmember = async amountIn => { const m = await member(); const o = await order(m, amountIn || 100000); await waitFor(async () => [...collects.values()].some(v => v.body.phone_number === '+256' + m.phone)); const c = [...collects.values()].find(v => v.body.phone_number === '+256' + m.phone); c.status = 'completed'; await J('POST', '/deposit/marzpay/status', { depositId: o.j.depositId }, m.tok); ok((await wallet(m.tok)) >= 1, 'funded'); return m; };
    const ask = async (amount) => {
      const m = await wmember(); const acct = num();
      eq((await J('POST', '/bank/save', { holder: 'Aisha Nakato', network: 'MTN Money', phone: acct }, m.tok)).s, 200, 'wallet saved');
      const w = await J('POST', '/withdraw/request', { amount, network: 'MTN Money', phone: acct, pin: '123456' }, m.tok); eq(w.s, 200, 'withdrawal asked: ' + JSON.stringify(w.j).slice(0, 120));
      m.wid = w.j.withdrawalId; m.acct = acct; return m;
    };
    const row = async m => (await listW()).withdrawals.find(x => x.id === m.wid);
    const w1 = await ask(20000);
    let rr = await A('/admin/withdraw/marzpay', { withdrawalId: w1.wid }); eq(rr.s, 400, 'switched off: refused'); ok(/switched off/i.test(rr.j.message), 'with the reason');
    await A('/admin/settings/update', { settings: { marzpayPayoutEnabled: true } });
    eq((await listW()).marzpayPayout, true, 'the list says MarzPay payouts are on');
    rr = await A('/admin/withdraw/marzpay', { withdrawalId: w1.wid }); eq(rr.s, 200, 'Approve sends it: ' + rr.j.message); eq(sendCalls, 1, 'ONE send-money request');
    const s1 = [...sends.values()][0]; eq(s1.body.phone_number, '+256' + w1.acct, 'to the withdrawal number'); eq(s1.body.amount, 18000, 'the NET amount (20,000 less the 10% fee)');
    let wr = await row(w1); eq([wr.status, wr.payoutMethod], ['sending', 'marzpay'], 'now Processing');
    rr = await A('/admin/withdraw/marzpay', { withdrawalId: w1.wid }); eq(rr.s, 400, 'a second Approve is refused'); eq(sendCalls, 1, 'never sent twice');
    // it turns Processed by itself when MarzPay completes it
    const uuidW = [...sends.keys()][0]; sends.get(uuidW).status = 'completed';
    const wn = await notice('/marzpay/payout-notify', { reference: s1.reference, status: 'completed', data: { transaction: { uuid: uuidW, reference: s1.reference, status: 'completed' } } }); eq(wn.s, 200, 'payout notice answered');
    ok(await waitFor(async () => (await row(w1)).status === 'processed'), 'Processed after MarzPay confirms'); const bal1 = await wallet(w1.tok);
    await notice('/marzpay/payout-notify', { reference: s1.reference, status: 'completed' }); await sleep(500); eq(await wallet(w1.tok), bal1, 'a repeat notice changes nothing');
    // failed payout -> declined + refunded
    const w2 = await ask(20000); const before2 = await wallet(w2.tok); rr = await A('/admin/withdraw/marzpay', { withdrawalId: w2.wid }); eq(rr.s, 200, 'sent');
    const uuid2 = [...sends.keys()][1]; sends.get(uuid2).status = 'failed'; sends.get(uuid2).message = 'Wallet not registered';
    rr = await A('/admin/withdraw/marzpay-check', { withdrawalId: w2.wid }); eq(rr.j.outcome, 'refused', 'Check status: MarzPay failed it'); wr = await row(w2); eq(wr.status, 'declined', 'declined'); eq(await wallet(w2.tok), before2 + 20000, 'the member got 20,000 back');
    // MarzPay refuses to send: back to pending with a note, nothing lost
    sendMode = 'refuse'; const w3 = await ask(20000); rr = await A('/admin/withdraw/marzpay', { withdrawalId: w3.wid }); eq(rr.s, 400, 'refused'); wr = await row(w3); eq(wr.status, 'pending', 'back to pending'); ok(/refused/i.test(wr.marzNote || ''), 'with a note: ' + wr.marzNote); sendMode = 'accept';
    // silence: stays Processing, never re-sent by itself, can be checked and released by the owner
    sendMode = 'silent'; const w4 = await ask(20000); const calls0 = sendCalls; rr = await A('/admin/withdraw/marzpay', { withdrawalId: w4.wid }); eq(rr.s, 200, 'silence answered: ' + rr.j.message); sendMode = 'accept';
    wr = await row(w4); eq(wr.status, 'sending', 'stays Processing'); rr = await A('/admin/withdraw/marzpay', { withdrawalId: w4.wid }); eq(rr.s, 400, 'cannot be sent again by Approve');
    rr = await A('/admin/withdraw/marzpay-release', { withdrawalId: w4.wid }); eq(rr.s, 200, 'the owner releases it'); eq((await row(w4)).status, 'pending', 'back to pending');
    // too low a MarzPay balance
    balance = 1000; const w5 = await ask(20000); rr = await A('/admin/withdraw/marzpay', { withdrawalId: w5.wid }); eq(rr.s, 400, 'low MarzPay balance: not sent'); ok(/balance/i.test(rr.j.message), 'says so: ' + rr.j.message); balance = 5000000;
    // a number MarzPay cannot pay (a withdrawal row with a non-Ugandan number) is refused with a reason
    // the balance read
    let b = await A('/admin/marzpay/balance', {}); eq(b.j.status, 'success', 'balance read'); eq([b.j.balance, b.j.currency], [5000000, 'UGX'], 'the MarzPay balance in UGX');
    balanceMode = 'down'; b = await A('/admin/marzpay/balance', { force: true }); eq(b.j.status, 'error', 'a balance that cannot be read says so'); balanceMode = 'ok';
    const info = await J('GET', '/admin/marzpay', null, null, true); eq(info.s, 200, 'admin info'); eq(info.j.configured, true, 'configured'); ok(/\/marzpay\/notify$/.test(info.j.notifyUrl), 'notice addresses shown');

    // ---- AUTOMATIC WITHDRAWALS through MarzPay
    const w6 = await ask(20000), w7 = await ask(20000);
    await A('/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 1, autoApproveMaxSec: 2, autoApproveMaxAmount: 0 } });
    // five are waiting (w3 refused earlier, w4 released, w5 low balance, w6, w7): each goes out once
    const c0 = sendCalls; ok(await waitFor(async () => sendCalls >= c0 + 5, 80), 'every waiting one went out through MarzPay by itself'); await sleep(3500); eq(sendCalls, c0 + 5, 'each once, never twice');
    for (const m of [w3, w4, w5, w6, w7]) { const w = await row(m); eq([w.status, w.payoutMethod], ['sending', 'marzpay'], 'sent by MarzPay'); }
    await A('/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: false } });

    // ---- the sweep closes an unpaid recharge only after its time (not tested for 15 minutes here) and the app shows no BankPay
    const hb = await J('GET', '/public/settings'); ok(!(hb.j.settings || hb.j).bankpayOn, 'no BankPay on the Uganda copy', hb.j);
    r = await J('POST', '/deposit/bankpay/order', { amount: 20000 }, m1.tok); ok(r.s >= 400, 'a BankPay order is refused on the Uganda copy', r.j);
    { const ra = await order(await member(), 10000, { phone: '0751234567', network: 'MTN' }); eq(ra.s, 200, 'an Airtel number is accepted'); eq(ra.j.network, 'Airtel', 'the NUMBER decides: a 75.. number is Airtel even when MTN was chosen: ' + ra.j.network); }
    const noise = out.split('\n').filter(l => !/paid 3000 but 10000 was asked|gave no amount|with another order's reference|DATABASE_ERROR|collect refused|collect network|MarzPay status read/.test(l)).join('\n');   // the held-amount warning and the fake outage are on purpose
    ok(!/Unhandled|TypeError|ReferenceError|MONEY-SAFETY/.test(noise), 'no server errors: ' + noise.slice(-500));
    console.log('snack marzpay: ' + n + ' checks passed');
  } finally { child.kill(); fake.close(); }
})().catch(e => { console.error(e); console.error(out.slice(-800)); try { child.kill(); } catch (_) {} process.exit(1); });
async function poll2(m, id) { return J('POST', '/deposit/marzpay/status', { depositId: id }, m.tok); }
