'use strict';
// The ADMIN panel of the UGANDA copy with PesaJet chosen (Admin > Payment), in a real browser against a fake PesaJet: the Payment tab shows both gateways and the two choices, a saved choice reaches
// the server and is remembered, then recharges and withdrawals really go through PesaJet: Approve sends ONE disbursement, the Processing row names PesaJet (not MarzPay) with Check status, a recharge in
// Deposits names PesaJet, the balance cards show Snack's own record of the money moved (PesaJet has no balance call), and no page error.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-pjad-')), BACK = 6500 + Math.floor(Math.random() * 90), FRONT = 6700 + Math.floor(Math.random() * 90), KEY = 'pjad-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const PJKEY = 'pk_test_' + 'c3'.repeat(24), WHSEC = 'whsec_' + 'd4'.repeat(20);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const txs = new Map();
const jsn = (res, code, o) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    if (req.headers['x-api-key'] !== PJKEY) return jsn(res, 401, { error: { message: 'bad key' } });
    const u = new URL(req.url, 'http://x'); let j = {}; try { j = b ? JSON.parse(b) : {}; } catch (_) {}
    if (req.method === 'POST' && u.pathname === '/api/v1/payments') { const id = 'txn_' + crypto.randomBytes(5).toString('hex'); txs.set(id, { type: j.type, status: 'PENDING', amount: j.amount, reference: j.reference, phone: j.phoneNumber }); return jsn(res, 201, { transactionId: id, type: j.type, amount: j.amount, currency: 'UGX', status: 'PENDING', reference: j.reference }); }
    const m = u.pathname.match(/^\/api\/v1\/payments\/([A-Za-z0-9_]+)$/);
    if (req.method === 'GET' && m) { const t = txs.get(m[1]); if (!t) return jsn(res, 404, { error: { message: 'no' } }); return jsn(res, 200, { transactionId: m[1], type: t.type, amount: t.amount, currency: 'UGX', status: t.status, reference: t.reference }); }
    jsn(res, 404, { error: { message: 'no' } });
  });
});
let child; const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'admin', f); if (!fp.startsWith(path.join(ROOT, 'admin')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', SNACK_REGION: 'ug', PESAJET_API_KEY: PJKEY, PESAJET_WEBHOOK_SECRET: WHSEC, PESAJET_BASE_URL: 'http://127.0.0.1:' + fake.address().port + '/api/v1', PUBLIC_API_URL: base }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(b || {}) }).then(r => r.json());
  await A('/admin/settings/update', { settings: { minDeposit: 5000, minWithdraw: 5000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, withdrawWindowEnabled: false } });
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = [];
  await p.addInitScript("try{localStorage.setItem('snack_admin_lang','en')}catch(e){}");
  p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('dialog', d => d.accept());
  const text = () => p.evaluate(() => document.getElementById('content').innerText);
  const tab = async t => { await p.click('[data-tab="' + t + '"]'); await sleep(1500); };
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/index.html'); await sleep(1200);
    await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await p.waitForSelector('#shell:not(.hidden)'); await sleep(2500);
    // Payment tab: PesaJet is connected, MarzPay is not, the two choices exist and start on MarzPay
    await tab('paynumbers'); let t = await text();
    ok(/Which gateway\?/.test(t) && /Recharges go through/.test(t) && /Withdrawals go through/.test(t), 'Payment: the gateway choice is there');
    ok(await p.evaluate(() => document.getElementById('mzGwDep').value === 'marzpay' && document.getElementById('mzGwPay').value === 'marzpay'), 'it starts on MarzPay');
    ok(/The PesaJet key and webhook secret are set/.test(t), 'PesaJet shows Connected with its webhook secret: ' + t.slice(0, 300).replace(/\n/g, ' | '));
    ok(/MarzPay: add MARZPAY_KEY/.test(t), 'MarzPay shows it has no key');
    await p.selectOption('#mzGwDep', 'pesajet'); await p.selectOption('#mzGwPay', 'pesajet'); await p.check('#mzPoOn'); await p.click('#bpSave'); await sleep(1200);
    const info = await fetch(base + '/admin/marzpay', { headers: { authorization: 'Bearer ' + KEY } }).then(r => r.json());
    ok(info.depositGateway === 'pesajet' && info.payoutGateway === 'pesajet' && info.payoutEnabled === true, 'the choice and the payout switch reached the server: ' + JSON.stringify([info.depositGateway, info.payoutGateway, info.payoutEnabled]));
    t = await text(); ok(/Net through PesaJet/.test(t) && /PesaJet money moved/.test(t) && /Members can recharge with PesaJet/.test(t) && /Approve sends withdrawals through PesaJet/.test(t), 'the page now speaks of PesaJet: ' + t.slice(0, 260).replace(/\n/g, ' | '));
    ok(/A webhook is set up/.test(t), 'with a webhook secret saved the panel says a webhook is set up');
    // the server answers as if no webhook secret were saved (what a Tap Duel style setup without a webhook looks like)
    await p.route('**/admin/marzpay', async route => { const resp = await route.fetch(); const j = await resp.json(); j.pesajetWebhookSecret = false; await route.fulfill({ response: resp, json: j }); });
    await tab('dashboard'); await tab('paynumbers'); await sleep(600); t = await text();
    ok(/The PesaJet key is set\. No webhook is used/.test(t) && /No webhook is needed: leave it empty in the PesaJet dashboard/.test(t) && !/webhook secret is missing/.test(t), 'with no webhook secret it says no webhook is needed (like Tap Duel), not that something is missing: ' + t.slice(0, 400).replace(/\n/g, ' | '));
    await p.unroute('**/admin/marzpay');
    // a member recharges through PesaJet and asks for a withdrawal
    const J = async (m, pth, b, tk) => { const r = await fetch(base + pth, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tk ? { authorization: 'Bearer ' + tk } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
    const PH = '772000222', su = await J('POST', '/auth/signup', { phone: PH, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); const T = su.j.token;
    const o = await J('POST', '/deposit/marzpay/order', { amount: 50000 }, T); ok(o.s === 200, 'a recharge starts through PesaJet'); await sleep(900); for (const x of txs.values()) x.status = 'COMPLETED'; await J('POST', '/deposit/marzpay/status', { depositId: o.j.depositId }, T);
    await J('POST', '/bank/save', { holder: 'Aisha Nakato', network: 'MTN Money', phone: '773555777' }, T);
    const w = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: '773555777', pin: '123456' }, T); ok(w.s === 200, 'a withdrawal is asked');
    await sleep(3300); const o2 = await J('POST', '/deposit/marzpay/order', { amount: 10000 }, T); ok(o2.s === 200, 'a second recharge is started'); await sleep(1500);
    // Withdrawals: Approve sends it through PesaJet and the row names PesaJet
    await tab('withdrawals'); t = await text(); ok(/Net through PesaJet/.test(t), 'Withdrawals shows the net through PesaJet (our own record)'); ok(!/MarzPay/.test(t), 'and not MarzPay: ' + t.slice(0, 200).replace(/\n/g, ' | '));
    await p.click('[data-bp]'); await sleep(2200);
    const disb = [...txs.values()].filter(x => x.type === 'DISBURSEMENT'); ok(disb.length === 1 && disb[0].phone === '+256773555777' && disb[0].amount === 18000, 'Approve sent ONE disbursement through PesaJet (UGX 18,000 to +256773555777)');
    await p.click('[data-wf="processing"]'); await sleep(500); t = await p.evaluate(() => document.getElementById('witRows').innerText);
    ok(/Processing/.test(t) && /PesaJet/.test(t) && !/MarzPay/.test(t), 'the row shows Processing with a PesaJet line: ' + t.replace(/\n/g, ' | ').slice(0, 220));
    ok(await p.evaluate(() => !!document.querySelector('[data-bpchk]')), 'it has a Check status button');
    for (const x of txs.values()) if (x.type === 'DISBURSEMENT') x.status = 'COMPLETED'; await p.click('[data-bpchk]'); await sleep(1800); await p.click('[data-wf="processed"]'); await sleep(500);
    ok(/Aisha|773555777/.test(await p.evaluate(() => document.getElementById('witRows').innerText)), 'after Check status the withdrawal is Processed');
    // Deposits name PesaJet, and Check status credits the second recharge once
    await tab('deposits'); t = await p.evaluate(() => document.getElementById('content').innerText);
    ok(/PesaJet/.test(t) && !/MarzPay/.test(t), 'Deposits: the recharges name PesaJet'); ok(/UGX/.test(t) && !/FCFA/.test(t), 'deposit amounts are in UGX');
    ok(await p.evaluate(() => !!document.querySelector('[data-bpdchk]')), 'the unpaid PesaJet recharge has Check status');
    for (const x of txs.values()) if (x.type === 'COLLECTION' && x.status === 'PENDING') x.status = 'COMPLETED';
    await p.click('[data-bpdchk]'); await sleep(2200);
    ok((await J('GET', '/account', null, T)).j.account.walletBalance === 50000 - 20000 + 10000, 'Check status credited the second recharge once (UGX 10,000)');
    // the dashboard balance card shows our own record
    await tab('dashboard'); t = await text(); ok(/Net through PesaJet/.test(t) && !/BankPay/.test(t), 'the dashboard card says Net through PesaJet');
    // the Payment tab's "PesaJet money moved" card has real numbers: 2 recharges (one credited UGX 50,000 + the second UGX 10,000), one payout UGX 18,000
    await tab('paynumbers'); await sleep(800); t = await text(); ok(/Collected \(2\)/.test(t) && /Paid out \(1\)/.test(t) && /UGX 60,000/.test(t) && /UGX 18,000/.test(t) && /UGX 42,000/.test(t), 'PesaJet money moved: collected 60,000, paid out 18,000, net 42,000: ' + t.replace(/\n/g, ' | ').slice(300, 800));
    // the choice is remembered after a reload
    await p.reload(); await sleep(2500); await p.fill('#keyInput', KEY).catch(() => {}); await p.click('#loginBtn').catch(() => {}); await sleep(2500);
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('snack_admin_gwsel') || '{}').pay === 'pesajet'), 'the choice is remembered in the panel');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); fake.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-pesajet-admin OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
