'use strict';
process.env.TAPDUEL_REFERRAL_OPTIONAL = '1';
// TWO PESAJET ACCOUNTS on the real server against a fake PesaJet: every new payment (deposits and withdrawals together) goes to the account that was not used for the one
// before it (A, B, A, B ...); each payment is asked about later with the SAME account's key (the fake answers "not found" to any other key); a webhook signed with either
// account's secret is accepted and one signed with another secret is not; a refused key sends the payment to the other account instead.
const { spawn } = require('child_process'), http = require('http'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-pj2-')), PORT = 21000 + Math.floor(Math.random() * 900), FAKE = 20000 + Math.floor(Math.random() * 900);
const ADMIN = 'pj2-admin-key-1234567890', KA = 'pj_key_account_a_1234', KB = 'pj_key_account_b_5678', SA = 'secret-of-account-a', SB = 'secret-of-account-b';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const txs = new Map(), created = []; let refuseA = false;   // transactionId -> { key, reference, type, amount, status }
const who = k => (k === KA ? 'A' : k === KB ? 'B' : '?');
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), key = req.headers['x-api-key'], send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    let body = {}; try { body = b ? JSON.parse(b) : {}; } catch (_) {}
    if ((key !== KA && key !== KB) || (refuseA && key === KA)) return send(401, { error: { code: 'UNAUTHORIZED', message: 'bad key' } });
    if (req.method === 'POST' && u.pathname === '/api/v1/payments') {
      for (const [id, t] of txs) if (t.idem && t.idem === body.idempotencyKey && t.key === key) return send(200, { data: { transactionId: id, status: t.status, reference: t.reference } });
      const id = 'TX' + (txs.size + 1) + crypto.randomBytes(2).toString('hex'); txs.set(id, { key, reference: body.reference, type: body.type, amount: body.amount, status: 'PENDING', idem: body.idempotencyKey }); created.push({ id, acct: who(key), type: body.type, provider: body.provider });
      return send(200, { data: { transactionId: id, status: 'PENDING', reference: body.reference } });
    }
    if (req.method === 'GET' && u.pathname === '/api/v1/payments') return send(200, { data: [...txs].filter(([, t]) => t.key === key).map(([id, t]) => ({ transactionId: id, reference: t.reference, status: t.status })) });
    const m = /^\/api\/v1\/payments\/([^/]+)$/.exec(u.pathname);
    if (req.method === 'GET' && m) { const t = txs.get(decodeURIComponent(m[1])); if (!t || t.key !== key) return send(404, { error: { code: 'NOT_FOUND', message: 'not found' } }); return send(200, { data: { transactionId: m[1], status: t.status, reference: t.reference } }); }
    send(404, { error: { message: 'no' } });
  });
}).listen(FAKE);
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: ADMIN, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', PESAJET_BASE_URL: 'http://127.0.0.1:' + FAKE + '/api/v1', PESAJET_API_KEY: KA, PESAJET_WEBHOOK_SECRET: SA, PESAJET_API_KEY_2: KB, PESAJET_WEBHOOK_SECRET_2: SB }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm, headers) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + ADMIN } : {}, headers || {}), body: b === undefined || m === 'GET' ? undefined : (typeof b === 'string' ? b : JSON.stringify(b)) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const account = async tok => (await J('GET', '/account', undefined, tok)).j.account;
const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
const mk = async () => { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; };
const hook = (body, secret) => { const raw = JSON.stringify(body); return J('POST', '/pesajet/webhook', raw, null, false, { 'x-webhook-signature': crypto.createHmac('sha256', secret).update(raw).digest('hex') }); };
const settle = async (id, status) => { txs.get(id).status = status; };
const poll = async (tok, depId, want) => { let st = ''; for (let i = 0; i < 40 && st !== want; i++) { const r = await J('POST', '/deposit/marzpay/status', { depositId: depId }, tok); st = r.j && r.j.state; if (st !== want) await sleep(300); } return st; };
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  let r = await J('POST', '/admin/settings/update', { settings: { depositMethod: 'pesajet', withdrawMethod: 'pesajet', autoApproveWithdrawalsEnabled: false, requireReferralCode: false } }, null, true); eq(r.s, 200, 'PesaJet is picked for recharges and payouts');
  const U = [await mk(), await mk(), await mk()];
  // 1) three recharges from three members: A, B, A
  const deps = [];
  for (const u of U) { r = await J('POST', '/deposit/marzpay', { amount: 30000, phone: '0771234567', network: 'MTN Mobile Money' }, u.tok); ok(r.s === 200 && r.j.depositId, 'recharge started', r); deps.push(r.j.depositId); await sleep(500); }
  eq(created.map(c => c.acct), ['A', 'B', 'A'], 'three recharges go to account A, B, A');
  // 2) each is read with the account that took it: settle them (the fake answers 404 to the wrong key, so a wrong key would leave them pending)
  created.forEach(c => settle(c.id, 'COMPLETED'));
  for (let i = 0; i < 3; i++) eq(await poll(U[i].tok, deps[i], 'matched'), 'matched', 'recharge ' + (i + 1) + ' is credited (read with its own account)');
  for (const u of U) eq((await account(u.tok)).walletBalance >= 30000, true, 'and the wallet has the money');
  // 3) two payouts continue the same sequence: B, A (recharges and payouts are one sequence)
  await J('POST', '/admin/settings/update', { settings: { minWithdraw: 1000 } }, null, true);
  const wid = [];
  for (const [k, u] of [U[0], U[1]].entries()) {
    const wp = '07712345' + (60 + k);
    r = await J('POST', '/bank/save', { holder: 'Test Person', network: 'MTN Mobile Money', phone: wp }, u.tok); ok(r.s === 200, 'a wallet is bound', r);
    r = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Mobile Money', phone: wp }, u.tok); ok(r.s === 200, 'withdrawal requested', r);
    const wl = await J('POST', '/admin/withdrawals/list', {}, null, true); wid.push(wl.j.withdrawals.find(x => x.userId === u.uid).id);
  }
  // both payouts sent at the same moment (the two accounts can be busy together)
  const sent = await Promise.all(wid.map(id => J('POST', '/admin/withdraw/process', { withdrawalId: id }, null, true))); ok(sent.every(x => x.s === 200), 'both payouts were sent', sent.map(x => [x.s, x.j && x.j.message]));
  const payouts = created.filter(c => c.type === 'DISBURSEMENT'); eq(payouts.length, 2, 'two payouts reached PesaJet'); eq(new Set(payouts.map(p => p.acct)).size, 2, 'one on each account, never both on the same one');
  eq(created.map(c => c.acct).slice(0, 3), ['A', 'B', 'A'], 'the recharges kept their order');
  // 4) the payouts are finished by a webhook signed with THAT account's secret, and a wrong secret is only a hint
  for (const p of payouts) {
    const t = txs.get(p.id); const forged = await hook({ transactionId: p.id, reference: t.reference, status: 'COMPLETED', type: 'DISBURSEMENT' }, 'not-a-secret'); await sleep(300);
    let wl = await J('POST', '/admin/withdrawals/list', {}, null, true); ok(wl.j.withdrawals.filter(x => wid.includes(x.id)).every(x => x.status === 'processing'), 'a call signed with a wrong secret finishes nothing (the payment is re-read: still pending)', [forged.s]);
  }
  for (const p of payouts) { txs.get(p.id).status = 'COMPLETED'; const h = await hook({ transactionId: p.id, reference: txs.get(p.id).reference, status: 'COMPLETED', type: 'DISBURSEMENT' }, p.acct === 'A' ? SA : SB); ok(h.s < 300, 'the webhook of account ' + p.acct + ' is accepted', h.s); }
  await sleep(1500);
  const wl3 = await J('POST', '/admin/withdrawals/list', {}, null, true); ok(wl3.j.withdrawals.filter(x => wid.includes(x.id)).every(x => x.status === 'processed'), 'both payouts are Processed after the signed webhooks', wl3.j.withdrawals.map(x => x.status));
  // 4b) the operator comes from the NUMBER, whatever network the member ticked (PesaJet refuses a number on the wrong network)
  const W1 = await mk(); created.length = 0;
  r = await J('POST', '/deposit/marzpay', { amount: 30000, phone: '0751234567', network: 'MTN Mobile Money' }, W1.tok); ok(r.s === 200, 'recharge started', r); await sleep(600);
  const W2 = await mk(); r = await J('POST', '/deposit/marzpay', { amount: 30000, phone: '0761234567', network: 'Airtel Money' }, W2.tok); ok(r.s === 200, 'recharge started', r); await sleep(600);
  eq(created.map(c => c.provider), ['airtel', 'mtn'], 'a 075 number goes to Airtel and a 076 number to MTN, even when the other network was ticked');
  // 5) account A's key is refused: the payment goes to B instead (and is read with B)
  refuseA = true; created.length = 0;
  const V = await mk(); r = await J('POST', '/deposit/marzpay', { amount: 31000, phone: '0771234567', network: 'MTN Mobile Money' }, V.tok); ok(r.s === 200, 'recharge started', r); await sleep(700);
  const r2 = await J('POST', '/deposit/marzpay', { amount: 32000, phone: '0771234567', network: 'MTN Mobile Money' }, (await mk()).tok); await sleep(700);
  ok(created.length >= 2 && created.every(c => c.acct === 'B'), 'with account A refusing its key, every payment goes to account B', created);
  console.log(`PASS: two PesaJet accounts (${n} checks)`); child.kill('SIGKILL'); fake.close(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-2500)); child.kill('SIGKILL'); fake.close(); process.exit(1); });
