'use strict';
// The UGANDA copy with PesaJet chosen and NO webhook at all (no PESAJET_WEBHOOK_SECRET, nothing pasted in PesaJet's dashboard, exactly like Tap Duel): the server refuses every webhook (401) and credits nothing from one,
// a recharge is still credited ONCE by the member's status check, another by the 30-second sweep alone, a payout is still marked Processed by the sweep alone, and the admin says the webhook secret is not set.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-pjnh-')), PORT = 5000 + Math.floor(Math.random() * 90), KEY = 'pj-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
const PJKEY = 'pk_test_' + 'a1'.repeat(24), WHSEC = 'whsec_' + 'b2'.repeat(20);
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const txs = new Map();     // transactionId -> { type, status, amount, reference, body, key }
let createMode = 'accept', createCalls = { COLLECTION: 0, DISBURSEMENT: 0 }, readFail = false, idemSeen = new Set(), badKey = 0;
const json = (res, code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
const getCalls = new Map();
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
      getCalls.set(m[1], (getCalls.get(m[1]) || 0) + 1);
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
  const env = Object.assign({}, process.env, { PORT: String(PORT), SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', DB_ENGINE: 'local', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', ADMIN_KEY: KEY, NODE_ENV: 'development', SNACK_REGION: 'ug', PESAJET_API_KEY: PJKEY, PESAJET_BASE_URL: 'http://127.0.0.1:' + fake.address().port + '/api/v1', PUBLIC_API_URL: base });
  delete env.PESAJET_WEBHOOK_SECRET;
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  try {
    const info = await J('GET', '/admin/marzpay', null, null, true); eq([info.j.pesajetConfigured, info.j.pesajetWebhookSecret], [true, false], 'the key is set, there is no webhook secret');
    await A('/admin/settings/update', { settings: { minDeposit: 5000, minWithdraw: 5000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, withdrawWindowEnabled: false, ugDepositGateway: 'pesajet', ugPayoutGateway: 'pesajet', marzpayPayoutEnabled: true } });
    const ps = await J('GET', '/public/settings'); eq((ps.j.settings || ps.j).marzpayOn, true, 'recharges are open through PesaJet without any webhook');
    // recharge 1: settled by the member's own status check, ONCE
    const m1 = await member(); let r = await order(m1, 20000); eq(r.s, 200, 'recharge started'); const dep1 = r.j.depositId;
    ok(await waitFor(async () => createCalls.COLLECTION === 1), 'PesaJet got the collection'); const [id1, c1] = [...txs.entries()][0];
    const wr = await webhook({ event: 'payment.completed', transactionId: id1, reference: c1.reference, status: 'COMPLETED' }); eq(wr.s, 401, 'with no secret every webhook is refused (401)');
    c1.status = 'COMPLETED'; await webhook({ event: 'payment.completed', transactionId: id1, reference: c1.reference, status: 'COMPLETED' }); await sleep(500); eq(await wallet(m1.tok), 0, 'a refused webhook credits nothing');
    const par = await Promise.all([poll2(m1, dep1), poll2(m1, dep1), poll2(m1, dep1)]); ok(par.some(x => x.j.state === 'matched'), 'the status check says matched'); await sleep(800); eq(await wallet(m1.tok), 20000, 'credited exactly ONCE by the status check');
    // recharge 2: nobody checks, nobody calls: the 30-second sweep alone credits it
    const m2 = await member(); r = await order(m2, 10000); await waitFor(async () => [...txs.values()].some(v => v.body.phoneNumber === '+256' + m2.phone));
    const [id2, c2] = [...txs.entries()].find(([, v]) => v.body.phoneNumber === '+256' + m2.phone);
    // while it is still PENDING the fast loop must keep asking PesaJet about it every ~2 seconds (the old 30-second sweep asks once in 7 seconds at most)
    await sleep(7000); ok((getCalls.get(id2) || 0) >= 3, 'PesaJet is asked about a waiting recharge every ~2 seconds by the fast loop, not just every 30', getCalls.get(id2));
    const tDone = Date.now(); c2.status = 'COMPLETED';
    ok(await waitFor(async () => (await wallet(m2.tok)) === 10000, 200), 'the sweep alone credited a recharge nobody checked');
    ok(Date.now() - tDone < 8000, 'and it did so within a few seconds of PesaJet saying COMPLETED, not after a 30-second wait', Date.now() - tDone); await sleep(1500); eq(await wallet(m2.tok), 10000, 'and only once');
    // a payout: Approve sends it, the sweep alone marks it Processed
    const m3 = await member(); r = await order(m3, 100000); await waitFor(async () => [...txs.values()].some(v => v.body.phoneNumber === '+256' + m3.phone));
    [...txs.values()].find(v => v.body.phoneNumber === '+256' + m3.phone).status = 'COMPLETED'; await poll2(m3, r.j.depositId);
    const acct = num(); eq((await J('POST', '/bank/save', { holder: 'Aisha Nakato', network: 'MTN Money', phone: acct }, m3.tok)).s, 200, 'wallet saved');
    const w = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: acct, pin: '123456' }, m3.tok); eq(w.s, 200, 'withdrawal asked');
    let rr = await A('/admin/withdraw/marzpay', { withdrawalId: w.j.withdrawalId }); eq(rr.s, 200, 'Approve sends it through PesaJet: ' + rr.j.message); eq(createCalls.DISBURSEMENT, 1, 'ONE disbursement');
    const [sid, s1] = [...txs.entries()].find(([, v]) => v.type === 'DISBURSEMENT');   // still PENDING at PesaJet while the webhook is refused
    const row = async () => (await listW()).withdrawals.find(x => x.id === w.j.withdrawalId);
    await webhook({ event: 'payment.completed', transactionId: sid, reference: s1.reference, status: 'COMPLETED' }); await sleep(600); eq((await row()).status, 'sending', 'a refused webhook does not settle the payout');
    const tPay = Date.now(); s1.status = 'COMPLETED';
    ok(await waitFor(async () => (await row()).status === 'processed', 200), 'the sweep alone marked the payout Processed with no webhook at all');
    ok(Date.now() - tPay < 8000, 'the payout was marked Processed within a few seconds of PesaJet saying COMPLETED', Date.now() - tPay);
    const bal = await wallet(m3.tok); await sleep(1500); eq(await wallet(m3.tok), bal, 'nothing changes afterwards'); eq(createCalls.DISBURSEMENT, 1, 'never sent twice');
    ok(badKey === 0, 'every PesaJet call carried the right X-API-Key', badKey);
    ok(!/Unhandled|TypeError|ReferenceError|MONEY-SAFETY/.test(out), 'no server errors: ' + out.slice(-400));
    console.log('snack pesajet no webhook: ' + n + ' checks passed');
  } finally { child.kill(); fake.close(); }
})().catch(e => { console.error(e); console.error(out.slice(-800)); try { child.kill(); } catch (_) {} process.exit(1); });
