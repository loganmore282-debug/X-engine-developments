process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Senegal
'use strict';
// TavuPay END TO END on the real server (own database, child process) against a fake TavuPay over HTTPS (self-made certificate):
// a recharge is accepted and shown pending, the member's own poll settles it, a SIGNED webhook credits it exactly once even when it arrives three times at once,
// an unsigned or wrongly signed call credits nothing by itself (the payment is re-read), a failed payment is marked failed, and a payout sent through TavuPay
// goes to 'processing' and is finished by the signed transfer.success webhook (money counted once). The fake records every request it receives.
const { spawn, execFileSync } = require('child_process'), https = require('https'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-tv-e2e-')), PORT = 4700 + Math.floor(Math.random() * 90), FAKE = 4800 + Math.floor(Math.random() * 90);
const KEY = 'tv-admin-key-1234567890', TKEY = 'tv_key_abcdefghijkl', TSECRET = 'tv_secret_abcdefghijklmnop';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', dir + '/k.pem', '-out', dir + '/c.pem', '-days', '2', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' });
const pays = new Map(), seen = [];   // reference -> { type, amount, phone, status, key }
const fake = https.createServer({ key: fs.readFileSync(dir + '/k.pem'), cert: fs.readFileSync(dir + '/c.pem') }, (req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'https://x'); let body = {}; try { body = b ? JSON.parse(b) : {}; } catch (_) {}
    seen.push({ m: req.method, p: u.pathname, h: req.headers, body });
    const send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers['x-api-key'] !== TKEY || req.headers['x-api-secret'] !== TSECRET) return send(401, { success: false, message: 'bad keys' });
    if (req.method === 'POST' && u.pathname === '/payments') {
      for (const [r, p] of pays) if (p.key && p.key === body.idempotencyKey) return send(200, { success: true, data: { reference: r } });
      const ref = 'TVREF' + (pays.size + 1) + crypto.randomBytes(3).toString('hex'); pays.set(ref, { type: body.type, amount: body.amount, phone: body.phone, status: 'pending', key: body.idempotencyKey });
      return send(200, { success: true, data: { reference: ref, status: 'pending' } });
    }
    if (req.method === 'GET' && u.pathname === '/payments') { const p = pays.get(u.searchParams.get('reference')); return p ? send(200, { success: true, data: { reference: u.searchParams.get('reference'), type: p.type, amount: p.amount, fee: 0, status: p.status } }) : send(404, { success: false }); }
    send(404, { success: false });
  });
}).listen(FAKE);
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAVUPAY_API_KEY: TKEY, TAVUPAY_API_SECRET: TSECRET, TAVUPAY_BASE_URL: 'https://127.0.0.1:' + FAKE, NODE_TLS_REJECT_UNAUTHORIZED: '0' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm, headers) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}, headers || {}), body: b === undefined || m === 'GET' ? undefined : (typeof b === 'string' ? b : JSON.stringify(b)) });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
const sign = raw => crypto.createHmac('sha256', TSECRET).update(raw).digest('hex');
const hook = (body, signed) => { const raw = JSON.stringify(body); return J('POST', '/tavupay/webhook', raw, null, false, signed === false ? {} : { 'x-tavupay-signature': signed === 'bad' ? 'deadbeef' : sign(raw) }); };
const account = async tok => (await J('GET', '/account', undefined, tok)).j.account;
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
  const mk = async () => { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; };
  const A = await mk();
  let r = await J('POST', '/admin/settings/update', { settings: { depositMethod: 'tavupay' } }, null, true); eq(r.s, 200, 'the admin can pick TavuPay for recharges');
  const bal0 = (await account(A.tok)).walletBalance;
  // 1) a recharge: accepted, pending, our idempotency key and phone reach TavuPay
  r = await J('POST', '/deposit/marzpay', { amount: 30000, phone: '0771234567', network: 'MTN Mobile Money' }, A.tok); ok(r.s === 200 && r.j.depositId, 'recharge started', r);
  const dep1 = r.j.depositId; await sleep(800);
  const create = seen.find(x => x.m === 'POST'); ok(create && create.body.type === 'collection' && create.body.amount === 30000 && /^\+256771234567$/.test(create.body.phone), 'TavuPay was asked for a collection of 30000 to +256771234567', create && create.body);
  ok(create.body.idempotencyKey && create.body.idempotencyKey.length >= 8, 'with an idempotency key'); ok(create.h['x-api-key'] === TKEY && create.h['x-api-secret'] === TSECRET, 'with the key and the secret');
  r = await J('POST', '/deposit/marzpay/status', { depositId: dep1 }, A.tok); eq([r.s, r.j.state], [200, 'pending'], 'still pending while the member has not approved');
  const ref1 = [...pays.keys()][0];
  // 2) an UNSIGNED / wrongly signed call is only a hint: TavuPay still says pending, so nothing is credited
  await hook({ event: 'payment.success', data: { reference: ref1, amount: 30000, status: 'success' } }, false); await hook({ event: 'payment.success', data: { reference: ref1, amount: 30000, status: 'success' } }, 'bad'); await sleep(500);
  eq((await account(A.tok)).walletBalance, bal0, 'a forged success call credits nothing (the payment is re-read: still pending)');
  // 3) TavuPay says success; the signed webhook arrives three times at once: credited exactly once
  pays.get(ref1).status = 'successful';
  const hooks = await Promise.all([1, 2, 3].map(() => hook({ event: 'payment.success', data: { reference: ref1, amount: 30000, status: 'success' } }))); ok(hooks.every(h => h.s === 202), 'the webhook is answered 202', hooks.map(h => h.s)); await sleep(1500);
  eq((await account(A.tok)).walletBalance - bal0, 30000, 'credited once, not three times');
  r = await J('POST', '/deposit/marzpay/status', { depositId: dep1 }, A.tok); eq(r.j.state, 'matched', 'the member sees it done'); eq((await account(A.tok)).walletBalance - bal0, 30000, 'asking again does not credit again');
  // 4) a second recharge settled by the member's own poll alone (no webhook)
  await sleep(7500);   // the server ignores a second recharge from the same member within 7 seconds
  r = await J('POST', '/deposit/marzpay', { amount: 31000, phone: '0771234567', network: 'MTN Mobile Money' }, A.tok); const dep2 = r.j.depositId; await sleep(1200);
  const ref2 = [...pays.keys()][1]; ok(!!ref2, 'a second payment exists'); pays.get(ref2).status = 'successful';
  let st = ''; for (let i = 0; i < 20 && st !== 'matched'; i++) { r = await J('POST', '/deposit/marzpay/status', { depositId: dep2 }, A.tok); st = r.j.state; if (st !== 'matched') await sleep(500); }
  eq(st, 'matched', 'the poll settles it'); eq((await account(A.tok)).walletBalance - bal0, 61000, 'two recharges, 61000 in total');
  // 5) a failed payment
  await sleep(7500);
  r = await J('POST', '/deposit/marzpay', { amount: 32000, phone: '0771234567', network: 'Airtel Money' }, A.tok); const dep3 = r.j.depositId; await sleep(1200);
  const ref3 = [...pays.keys()][2]; pays.get(ref3).status = 'failed';
  await hook({ event: 'payment.failed', data: { reference: ref3, status: 'failed' } }); st = ''; for (let i = 0; i < 20 && st !== 'failed'; i++) { await sleep(400); r = await J('POST', '/deposit/marzpay/status', { depositId: dep3 }, A.tok); st = r.j.state; }
  eq(st, 'failed', 'a failed payment is shown as failed'); eq((await account(A.tok)).walletBalance - bal0, 61000, 'and credits nothing');
  // 6) a payout through TavuPay, pinned by the owner
  r = await J('POST', '/admin/settings/update', { settings: { withdrawMethod: 'tavupay', minWithdraw: 8000 } }, null, true); eq(r.s, 200, 'payouts through TavuPay can be pinned');
  const prod = (await J('GET', '/public/products')).j.products.filter(x => x.price > 0).sort((a, b) => a.price - b.price)[0];
  r = await J('POST', '/invest/create', { tierKey: prod.key }, A.tok); ok(r.s === 200, 'a product is bought (withdrawing needs one)', r);
  r = await J('POST', '/bank/save', { holder: 'Test Person', network: 'MTN Mobile Money', phone: '0771234567' }, A.tok); ok(r.s === 200, 'a wallet is bound', r);
  const before = (await account(A.tok)).walletBalance;
  r = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Mobile Money', phone: '0771234567' }, A.tok); ok(r.s === 200, 'withdrawal requested', r);
  const wl = await J('POST', '/admin/withdrawals/list', {}, null, true); const w = (wl.j.withdrawals || []).find(x => x.userId === A.uid); ok(w, 'the request is listed', wl.j);
  r = await J('POST', '/admin/withdraw/process', { withdrawalId: w.id }, null, true); ok(r.s === 200, 'the admin sends it', r);
  const disb = seen.filter(x => x.m === 'POST' && x.body.type === 'disbursement'); eq(disb.length, 1, 'exactly one disbursement reached TavuPay');
  ok(disb[0].body.amount === w.net && /^\+256771234567$/.test(disb[0].body.phone) && disb[0].body.idempotencyKey === w.id, 'for the net amount, to the right number, keyed by the withdrawal', disb[0].body);
  r = await J('POST', '/admin/withdraw/process', { withdrawalId: w.id }, null, true); ok(r.s !== 200, 'sending it a second time is refused', r.s); eq(seen.filter(x => x.m === 'POST' && x.body.type === 'disbursement').length, 1, 'and nothing more reaches TavuPay');
  let wl2 = await J('POST', '/admin/withdrawals/list', {}, null, true); eq(wl2.j.withdrawals.find(x => x.id === w.id).status, 'processing', 'it is Processing until TavuPay confirms');
  const pref = [...pays.entries()].find(([, p]) => p.type === 'disbursement')[0]; pays.get(pref).status = 'successful';
  const wh = []; for (let i = 0; i < 2; i++) wh.push(hook({ event: 'transfer.success', data: { reference: pref, amount: w.net, status: 'success' } })); await Promise.all(wh); await sleep(1500);
  wl2 = await J('POST', '/admin/withdrawals/list', {}, null, true); eq(wl2.j.withdrawals.find(x => x.id === w.id).status, 'processed', 'the signed transfer.success finishes it');
  ok((await account(A.tok)).walletBalance <= before, 'and nothing is refunded on top of it');
  console.log(`PASS: TavuPay end to end (${n} checks)`); child.kill('SIGKILL'); fake.close(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-2500)); child.kill('SIGKILL'); fake.close(); process.exit(1); });
