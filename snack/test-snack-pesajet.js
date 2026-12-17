'use strict';
// The UGANDA copy of Snack with PesaJet chosen as the gateway (Admin > Payment), on the REAL server against a fake PesaJet: the admin can choose MarzPay or PesaJet for recharges and for payouts
// separately; a recharge sends ONE POST /payments (COLLECTION) with the right fields and the X-API-Key, is credited ONCE even when the status poll, the webhook and the sweep all arrive together,
// a forged or unsigned webhook never credits, a refusal fails the row, an EXPIRED prompt fails it, a different amount is held, payouts go out as DISBURSEMENT (Approve, automatic, refusal, silence,
// Check status), and a payment is always asked about at the gateway that made it even after the choice is switched back.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-pj-')), PORT = 4900 + Math.floor(Math.random() * 90), KEY = 'pj-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
const PJKEY = 'pk_test_' + 'a1'.repeat(24), WHSEC = 'whsec_' + 'b2'.repeat(20);
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const txs = new Map();     // transactionId -> { type, status, amount, reference, body, key }
let createMode = 'accept', createCalls = { COLLECTION: 0, DISBURSEMENT: 0 }, readFail = false, idemSeen = new Set(), badKey = 0;
const json = (res, code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
const fake = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    if (req.headers['x-api-key'] !== PJKEY) { badKey++; return json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid API key' } }); }
    const u = new URL(req.url, 'http://x'); let b = {}; try { b = body ? JSON.parse(body) : {}; } catch (_) {}
    if (req.method === 'POST' && u.pathname === '/api/v1/payments') {
      createCalls[b.type] = (createCalls[b.type] || 0) + 1;
      ok(typeof b.amount === 'number' && Number.isInteger(b.amount) && /^\+2567\d{8}$/.test(b.phoneNumber) && b.currency === 'UGX' && /^[0-9a-f-]{36}$/.test(b.reference) && ['COLLECTION', 'DISBURSEMENT'].includes(b.type), 'request fields', b);
      ok(req.headers['idempotency-key'] === b.reference, 'the reference is the idempotency key', req.headers['idempotency-key']);
      if (b.provider !== undefined) ok(['mtn', 'airtel'].includes(b.provider), 'provider is lower-case mtn|airtel', b.provider);
      if (createMode === 'refuse') return json(res, 400, { error: { code: 'VALIDATION_ERROR', message: 'Invalid phone number format', requestId: 'req_1' } });
      if (createMode === 'down') return json(res, 500, { error: { code: 'INTERNAL', message: 'DATABASE_ERROR' } });
      if (createMode === 'silent') return setTimeout(() => res.destroy(), 10);
      const id = 'txn_' + crypto.randomBytes(6).toString('hex'); txs.set(id, { type: b.type, status: 'PENDING', amount: b.amount, reference: b.reference, body: b });
      return json(res, 201, { transactionId: id, type: b.type, amount: b.amount, currency: 'UGX', status: 'PENDING', phoneNumber: b.phoneNumber, reference: b.reference });
    }
    const m = u.pathname.match(/^\/api\/v1\/payments\/([A-Za-z0-9_]+)$/);
    if (req.method === 'GET' && m) {
      if (readFail) return json(res, 500, { error: { message: 'down' } });
      const t = txs.get(m[1]); if (!t) return json(res, 404, { error: { code: 'NOT_FOUND', message: 'not found' } });
      return json(res, 200, { transactionId: m[1], type: t.type, amount: t.shown != null ? t.shown : t.amount, currency: 'UGX', status: t.status, reference: t.reference, failureReason: t.message || null });
    }
    json(res, 404, { error: { message: 'no' } });
  });
});
let child, out = '';
const J = async (m, p, b, tok, adm, hdr) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}, hdr || {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const A = (p, b) => J('POST', p, b || {}, null, true);
const wallet = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
let phoneN = 0;
const num = pre => (pre || '77') + String(100000 + (++phoneN) * 7919 + Math.floor(Math.random() * 1000)).padStart(7, '0');   // 77.. = MTN, 75.. = Airtel (the number decides the network)
async function member() { const phone = num(); const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); eq(su.s, 200, 'a Ugandan number signs up: ' + JSON.stringify(su.j).slice(0, 100)); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid, phone }; }
const listW = async () => (await A('/admin/withdrawals/list')).j;
const depRow = async id => { const l = await A('/admin/deposits/list'); const all = (l.j.deposits || l.j.rows || []); return all.find(x => x.id === id); };
async function order(m, amount, extra) { return J('POST', '/deposit/marzpay/order', Object.assign({ amount }, extra || {}), m.tok); }
async function waitFor(f, ms) { for (let i = 0; i < (ms || 40); i++) { if (await f()) return true; await sleep(250); } return false; }
const sign = (obj, how) => { const raw = JSON.stringify(obj); const toSign = how === 'nosig' ? raw : raw; return { raw, sig: crypto.createHmac('sha256', WHSEC).update(toSign).digest('hex') }; };
async function webhook(obj, opts) {
  const o = opts || {}; const raw = JSON.stringify(obj); const sig = o.badSig ? '0'.repeat(64) : crypto.createHmac('sha256', WHSEC).update(raw).digest('hex');
  const r = await fetch(base + '/pesajet/webhook', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, o.noSig ? {} : { 'x-webhook-signature': sig }, { 'x-webhook-id': crypto.randomUUID() }), body: raw });
  return { s: r.status, t: await r.text() };
}
const poll2 = (m, id) => J('POST', '/deposit/marzpay/status', { depositId: id }, m.tok);
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', DB_ENGINE: 'local', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', SNACK_REGION: 'ug', PESAJET_API_KEY: PJKEY, PESAJET_WEBHOOK_SECRET: WHSEC, PESAJET_BASE_URL: 'http://127.0.0.1:' + fake.address().port + '/api/v1', PUBLIC_API_URL: base }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  try {
    // ---- the network follows the NUMBER first (Tap Duel's rule), then the network the member chose
    const pjl = require('./pesajet.js'); const pf = pjl.providerFor;
    eq([pf('Airtel Money', '+256771234567'), pf('MTN Money', '+256751234567'), pf('MTN Money', '+256861234567'), pf('Airtel Money', '+256201234567'), pf('MTN Money', '+256311234567')], ['mtn', 'airtel', 'mtn', 'airtel', 'mtn'], 'a 77 number goes out as mtn even if Airtel was ticked, 75 as airtel, 86/31 as mtn, 20 as airtel');
    eq([pf('MTN Money', '+256731234567'), pf('Airtel Money', '+256731234567'), pf('Airtel Money', '+256711234567'), pf('', '+256711234567')], ['mtn', 'airtel', 'airtel', ''], 'a number on both networks (073) or an unknown prefix keeps the member\'s choice');
    // ---- only PesaJet has a key here: the admin can see that, and choose
    let info = await J('GET', '/admin/marzpay', null, null, true); eq(info.s, 200, 'admin info');
    eq([info.j.configured, info.j.pesajetConfigured, info.j.pesajetWebhookSecret, info.j.depositGateway, info.j.payoutGateway], [false, true, true, 'marzpay', 'marzpay'], 'MarzPay has no key, PesaJet has; both choices start on MarzPay');
    let ps = await J('GET', '/public/settings'); eq((ps.j.settings || ps.j).marzpayOn, false, 'MarzPay chosen but it has no key: recharges are closed');
    ok(!('ugDepositGateway' in (ps.j.settings || ps.j)), 'the choice is not public');
    await A('/admin/settings/update', { settings: { minDeposit: 5000, minWithdraw: 5000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, withdrawWindowEnabled: false } });
    let sv = await A('/admin/settings/update', { settings: { ugDepositGateway: 'visa' } }); eq(sv.s, 400, 'a gateway that does not exist is refused'); ok(/MarzPay or PesaJet/.test(sv.j.message), 'with a clear message');
    sv = await A('/admin/settings/update', { settings: { ugDepositGateway: 'pesajet', ugPayoutGateway: 'pesajet' } }); eq(sv.s, 200, 'PesaJet chosen for recharges and payouts');
    info = await J('GET', '/admin/marzpay', null, null, true); eq([info.j.depositGateway, info.j.payoutGateway], ['pesajet', 'pesajet'], 'the choice is saved');
    ps = await J('GET', '/public/settings'); eq((ps.j.settings || ps.j).marzpayOn, true, 'the app is told recharges are on (through PesaJet)');

    // ---- RECHARGE through PesaJet: one request, the right fields
    const m1 = await member();
    let r = await order(m1, 2000); eq(r.s, 400, 'below the minimum is refused'); r = await order(m1, 20000, { phone: '123' }); eq(r.s, 400, 'a bad number is refused');
    r = await order(m1, 20000); eq(r.s, 200, 'recharge started: ' + JSON.stringify(r.j).slice(0, 120)); const dep1 = r.j.depositId;
    ok(await waitFor(async () => createCalls.COLLECTION === 1), 'PesaJet got the collection'); eq(createCalls.COLLECTION, 1, 'exactly ONE collection request');
    const [id1, c1] = [...txs.entries()][0]; eq([c1.type, c1.body.phoneNumber, c1.body.amount, c1.body.currency], ['COLLECTION', '+256' + m1.phone, 20000, 'UGX'], 'sent to +256 + the member number for the amount asked');
    const row1 = await depRow(dep1); eq([row1.method, row1.gateway], ['marzpay', 'pesajet'], 'the row remembers it went through PesaJet');
    eq(row1.marzTxUuid, id1, "PesaJet's transaction id is kept");
    r = await order(m1, 20000); eq(r.j.depositId, dep1, 'a second tap on Pay shows the SAME prompt'); await sleep(400); eq(createCalls.COLLECTION, 1, 'PesaJet was not asked twice');
    r = await poll2(m1, dep1); eq(r.j.state, 'pending', 'pending while the member has not approved'); eq(await wallet(m1.tok), 0, 'nothing credited yet');
    // an unsigned / wrongly signed notice is refused and credits nothing
    let wr = await webhook({ event: 'payment.completed', transactionId: id1, reference: c1.reference, status: 'COMPLETED' }, { noSig: true }); eq(wr.s, 401, 'a notice with no signature is refused');
    wr = await webhook({ event: 'payment.completed', transactionId: id1, reference: c1.reference, status: 'COMPLETED' }, { badSig: true }); eq(wr.s, 401, 'a wrongly signed notice is refused'); await sleep(500); eq(await wallet(m1.tok), 0, 'refused notices credit nothing');
    // a SIGNED notice that lies (says COMPLETED but PesaJet's API says PENDING) credits nothing: the API is asked
    wr = await webhook({ event: 'payment.completed', transactionId: id1, reference: c1.reference, status: 'COMPLETED' }); eq(wr.s, 200, 'a good notice is answered 200 at once'); await sleep(900); eq(await wallet(m1.tok), 0, 'a notice that lies credits nothing: PesaJet\'s API says PENDING');
    // the member approves: the poll, two notices, an admin check and the sweep all arrive together -> credited ONCE
    c1.status = 'COMPLETED';
    const note = { event: 'payment.completed', transactionId: id1, reference: c1.reference, status: 'COMPLETED' };
    const par = await Promise.all([poll2(m1, dep1), poll2(m1, dep1), webhook(note), webhook(note), A('/admin/deposit/marzpay-check', { depositId: dep1 })]);
    ok(par[0].j.state === 'matched' || par[1].j.state === 'matched', 'a poll says matched'); ok(/PesaJet/.test(par[4].j.message || ''), 'the admin check names PesaJet: ' + par[4].j.message);
    await sleep(1200); eq(await wallet(m1.tok), 20000, 'credited exactly ONCE (20,000) though five things arrived at once');
    await webhook(note); await sleep(500); eq(await wallet(m1.tok), 20000, 'a late repeat notice adds nothing'); eq((await poll2(m1, dep1)).j.state, 'matched', 'and it stays matched');
    wr = await webhook({ event: 'ping' }); eq(wr.s, 200, 'a ping is answered 200');

    // ---- a webhook alone settles it (the status poll never ran)
    const mw = await member(); r = await order(mw, 10000); const dw = r.j.depositId; await waitFor(async () => [...txs.values()].some(v => v.body.phoneNumber === '+256' + mw.phone));
    const [idw, cw] = [...txs.entries()].find(([, v]) => v.body.phoneNumber === '+256' + mw.phone); cw.status = 'COMPLETED';
    await webhook({ event: 'payment.completed', transactionId: idw, reference: cw.reference, status: 'COMPLETED' }); ok(await waitFor(async () => (await wallet(mw.tok)) === 10000), 'a signed notice credited it with no poll'); await sleep(500); eq(await wallet(mw.tok), 10000, 'once');

    // ---- failures
    createMode = 'refuse'; const m2 = await member(); r = await order(m2, 10000); eq(r.s, 200, 'order accepted, PesaJet refuses it right after');
    ok(await waitFor(async () => (await poll2(m2, r.j.depositId)).j.state === 'failed'), 'the row fails'); const fr = await poll2(m2, r.j.depositId); ok(!/\[object|req_1|DATABASE/.test(fr.j.message || ''), 'with a friendly message: ' + fr.j.message); createMode = 'accept';
    createMode = 'down'; const m3 = await member(); r = await order(m3, 10000); await sleep(800); eq((await poll2(m3, r.j.depositId)).j.state, 'pending', 'PesaJet down: still pending, not failed'); createMode = 'accept';
    const m4 = await member(); r = await order(m4, 10000); const d4 = r.j.depositId; await waitFor(async () => [...txs.values()].some(v => v.body.phoneNumber === '+256' + m4.phone));
    const c4 = [...txs.values()].find(v => v.body.phoneNumber === '+256' + m4.phone); c4.status = 'EXPIRED'; c4.message = 'raw provider text that must never reach the member';
    const x4 = await poll2(m4, d4); eq(x4.j.state, 'failed', 'an EXPIRED prompt fails the row'); ok(!/raw provider text/.test(x4.j.message || ''), 'PesaJet\'s own failure words are not shown'); eq(await wallet(m4.tok), 0, 'nothing credited');
    const m5 = await member(); r = await order(m5, 10000); const d5 = r.j.depositId; await waitFor(async () => [...txs.values()].some(v => v.body.phoneNumber === '+256' + m5.phone));
    const c5 = [...txs.values()].find(v => v.body.phoneNumber === '+256' + m5.phone); c5.status = 'COMPLETED'; c5.shown = 3000;
    eq((await poll2(m5, d5)).j.state, 'pending', 'a different amount is not credited'); eq(await wallet(m5.tok), 0, 'wallet untouched'); ok(/different amount/i.test((await depRow(d5) || {}).marzNote || ''), 'a note for the admin that names PesaJet: ' + (await depRow(d5) || {}).marzNote);

    // ---- WITHDRAWALS through PesaJet
    const wmember = async () => { const m = await member(); const o = await order(m, 100000); await waitFor(async () => [...txs.values()].some(v => v.body.phoneNumber === '+256' + m.phone)); const c = [...txs.values()].find(v => v.body.phoneNumber === '+256' + m.phone); c.status = 'COMPLETED'; await poll2(m, o.j.depositId); ok((await wallet(m.tok)) >= 1, 'funded'); return m; };
    const ask = async (amount, network) => {
      const m = await wmember(); const acct = num(network === 'Airtel Money' ? '75' : '77');
      eq((await J('POST', '/bank/save', { holder: 'Aisha Nakato', network: network || 'MTN Money', phone: acct }, m.tok)).s, 200, 'wallet saved');
      const w = await J('POST', '/withdraw/request', { amount, network: network || 'MTN Money', phone: acct, pin: '123456' }, m.tok); eq(w.s, 200, 'withdrawal asked: ' + JSON.stringify(w.j).slice(0, 120));
      m.wid = w.j.withdrawalId; m.acct = acct; return m;
    };
    const row = async m => (await listW()).withdrawals.find(x => x.id === m.wid);
    const w1 = await ask(20000);
    let rr = await A('/admin/withdraw/marzpay', { withdrawalId: w1.wid }); eq(rr.s, 400, 'switched off: refused'); ok(/switched off/i.test(rr.j.message) && /PesaJet/.test(rr.j.message), 'with the reason, naming PesaJet: ' + rr.j.message);
    await A('/admin/settings/update', { settings: { marzpayPayoutEnabled: true } });
    rr = await A('/admin/withdraw/marzpay', { withdrawalId: w1.wid }); eq(rr.s, 200, 'Approve sends it: ' + rr.j.message); ok(/PesaJet/.test(rr.j.message), 'and says PesaJet'); eq(createCalls.DISBURSEMENT, 1, 'ONE disbursement');
    const [sid1, s1] = [...txs.entries()].find(([, v]) => v.type === 'DISBURSEMENT'); eq([s1.body.phoneNumber, s1.body.amount, s1.body.provider], ['+256' + w1.acct, 18000, 'mtn'], 'to the withdrawal number, the NET amount, provider mtn from the member\'s network');
    let wrow = await row(w1); eq([wrow.status, wrow.payoutMethod, wrow.payGateway], ['sending', 'marzpay', 'pesajet'], 'now Processing, remembered as PesaJet');
    rr = await A('/admin/withdraw/marzpay', { withdrawalId: w1.wid }); eq(rr.s, 400, 'a second Approve is refused'); eq(createCalls.DISBURSEMENT, 1, 'never sent twice');
    s1.status = 'COMPLETED';
    wr = await webhook({ event: 'payment.completed', transactionId: sid1, reference: s1.reference, status: 'COMPLETED' }); eq(wr.s, 200, 'payout notice answered');
    ok(await waitFor(async () => (await row(w1)).status === 'processed'), 'Processed after PesaJet confirms'); const bal1 = await wallet(w1.tok);
    await webhook({ event: 'payment.completed', transactionId: sid1, reference: s1.reference, status: 'COMPLETED' }); await sleep(500); eq(await wallet(w1.tok), bal1, 'a repeat notice changes nothing');
    // failed payout -> declined + refunded, found by Check status
    const w2 = await ask(20000, 'Airtel Money'); const before2 = await wallet(w2.tok); rr = await A('/admin/withdraw/marzpay', { withdrawalId: w2.wid }); eq(rr.s, 200, 'sent');
    const [sid2, s2] = [...txs.entries()].filter(([, v]) => v.type === 'DISBURSEMENT')[1]; eq(s2.body.provider, 'airtel', 'an Airtel Money withdrawal goes out as provider airtel');
    s2.status = 'FAILED'; s2.message = 'Wallet not registered';
    rr = await A('/admin/withdraw/marzpay-check', { withdrawalId: w2.wid }); eq(rr.j.outcome, 'refused', 'Check status: PesaJet failed it'); ok(/PesaJet/.test(rr.j.message), 'naming PesaJet'); wrow = await row(w2); eq(wrow.status, 'declined', 'declined'); eq(await wallet(w2.tok), before2 + 20000, 'the member got the money back');
    // PesaJet refuses to send: back to pending with a note, nothing lost
    const w3 = await ask(20000); createMode = 'refuse'; rr = await A('/admin/withdraw/marzpay', { withdrawalId: w3.wid }); eq(rr.s, 400, 'refused'); wrow = await row(w3); eq(wrow.status, 'pending', 'back to pending'); ok(/PesaJet refused/i.test(wrow.marzNote || ''), 'with a note: ' + wrow.marzNote); createMode = 'accept';
    // silence: stays Processing, never re-sent by itself, the owner can release it
    const w4 = await ask(20000); createMode = 'silent'; rr = await A('/admin/withdraw/marzpay', { withdrawalId: w4.wid }); eq(rr.s, 200, 'silence answered: ' + rr.j.message); createMode = 'accept';
    wrow = await row(w4); eq(wrow.status, 'sending', 'stays Processing'); rr = await A('/admin/withdraw/marzpay', { withdrawalId: w4.wid }); eq(rr.s, 400, 'cannot be sent again by Approve');
    rr = await A('/admin/withdraw/marzpay-release', { withdrawalId: w4.wid }); eq(rr.s, 200, 'the owner releases it'); eq((await row(w4)).status, 'pending', 'back to pending');
    // PesaJet has no balance call: the admin shows Snack's OWN record of the money moved (Tap Duel's approach), and a payout is never blocked by it
    const b = await A('/admin/marzpay/balance', {}); eq([b.j.status, b.j.own, b.j.currency], ['success', true, 'UGX'], 'the balance card shows our own record in UGX'); ok(/no balance endpoint/.test(b.j.note || ''), 'and says what it is: ' + b.j.note);
    const sm = await A('/admin/pesajet/summary', {}); eq(sm.j.status, 'success', 'summary answers'); const q = sm.j.summary;
    eq([q.collectedCount, q.paidOutCount, q.pendingOutCount, q.pendingInCount], [6, 1, 0, 2], 'collected (2 member recharges + 4 funding ones) / paid out (the one Approved and confirmed) / waiting out / waiting in (PesaJet down, held different amount) match what happened: ' + JSON.stringify(q));
    eq(q.net, q.collected - q.paidOut, 'net = collected - paid out'); ok(q.collected === 430000 && q.paidOut === 18000, 'amounts add up (collected ' + q.collected + ', paid out ' + q.paidOut + ')');
    const un = await fetch(base + '/admin/pesajet/summary', { method: 'POST' }); eq(un.status, 401, 'the summary needs the admin key');

    // ---- AUTOMATIC WITHDRAWALS through PesaJet
    const w6 = await ask(20000), w7 = await ask(20000);
    await A('/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: true, autoApproveMinSec: 1, autoApproveMaxSec: 2, autoApproveMaxAmount: 0 } });
    const c0 = createCalls.DISBURSEMENT; ok(await waitFor(async () => createCalls.DISBURSEMENT >= c0 + 4, 80), 'every waiting one went out through PesaJet by itself'); await sleep(3500); eq(createCalls.DISBURSEMENT, c0 + 4, 'each once, never twice');
    for (const m of [w3, w4, w6, w7]) { const w = await row(m); eq([w.status, w.payGateway], ['sending', 'pesajet'], 'sent by PesaJet'); }
    await A('/admin/settings/update', { settings: { autoApproveWithdrawalsEnabled: false } });

    // ---- switching the choice back never strands a payment: a PesaJet payout is still asked about at PesaJet
    await A('/admin/settings/update', { settings: { ugDepositGateway: 'marzpay', ugPayoutGateway: 'marzpay' } });
    ps = await J('GET', '/public/settings'); eq((ps.j.settings || ps.j).marzpayOn, false, 'back on MarzPay (no key): recharges are closed again');
    const [sid6, s6] = [...txs.entries()].find(([, v]) => v.type === 'DISBURSEMENT' && v.body.phoneNumber === '+256' + w6.acct); s6.status = 'COMPLETED';
    rr = await A('/admin/withdraw/marzpay-check', { withdrawalId: w6.wid }); eq(rr.j.outcome, 'paid', 'a PesaJet payout is still checked at PesaJet after the choice went back to MarzPay'); eq((await row(w6)).status, 'processed', 'and settles');
    // the sweep settles a payment even if no webhook ever comes
    await A('/admin/settings/update', { settings: { ugDepositGateway: 'pesajet', ugPayoutGateway: 'pesajet' } });
    const [sid7, s7] = [...txs.entries()].find(([, v]) => v.type === 'DISBURSEMENT' && v.body.phoneNumber === '+256' + w7.acct); s7.status = 'COMPLETED';
    ok(await waitFor(async () => (await row(w7)).status === 'processed', 160), 'the sweep marked a finished PesaJet payout Processed with no webhook at all');

    ok(badKey === 0, 'every PesaJet call carried the right X-API-Key', badKey);
    const noise = out.split('\n').filter(l => !/paid 3000 but 10000 was asked|DATABASE_ERROR|collect refused|collect network|PesaJet status read|PesaJet collect|PesaJet send/.test(l)).join('\n');   // the held-amount warning and the fake outage are on purpose
    ok(!/Unhandled|TypeError|ReferenceError|MONEY-SAFETY/.test(noise), 'no server errors: ' + noise.slice(-500));
    console.log('snack pesajet: ' + n + ' checks passed');
  } finally { child.kill(); fake.close(); }
})().catch(e => { console.error(e); console.error(out.slice(-800)); try { child.kill(); } catch (_) {} process.exit(1); });
