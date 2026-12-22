'use strict';
// The ADMIN panel of Potato (Uganda) in a real browser against a fake MarzPay and a fake PesaJet: amounts in UGX, Kampala time, English only (no language switch), the Payment tab (both gateways, balance,
// the gateway choice, switches, notice addresses, callbacks list), the saved switches reach the server, Approve sends a withdrawal through the chosen gateway and the row says Processing, a recharge in
// Deposits names its gateway and has a Check status button, and PesaJet shows our own record of the money moved (it has no balance call). With SHOTS=<folder> it saves the Payment tab as a phone-size picture.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'potato-ad-')), BACK = 6200 + Math.floor(Math.random() * 90), FRONT = 6300 + Math.floor(Math.random() * 90), KEY = 'ad-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const MZKEY = Buffer.from('apikey:apisecret').toString('base64'), PJKEY = 'pk_test_' + 'a1'.repeat(24), SHOTS = process.env.SHOTS || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const okf = () => {};
const collects = new Map(), sends = new Map();
const jsn = (res, code, o) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'); let j = {}; try { j = b ? JSON.parse(b) : {}; } catch (_) {}
    if (req.method === 'POST' && (u.pathname === '/collect-money' || u.pathname === '/send-money')) { const uuid = crypto.randomUUID(); (u.pathname === '/collect-money' ? collects : sends).set(uuid, { status: 'processing', amount: j.amount, reference: j.reference, phone: j.phone_number }); return jsn(res, 200, { status: 'success', data: { transaction: { uuid, reference: j.reference, status: 'processing', amount: { raw: j.amount } } } }); }
    const m = u.pathname.match(/^\/(collect|send)-money\/([0-9a-f-]+)$/);
    if (req.method === 'GET' && m) { const t = (m[1] === 'collect' ? collects : sends).get(m[2]); if (!t) return jsn(res, 404, { status: 'error' }); return jsn(res, 200, { status: 'success', data: { transaction: { uuid: m[2], reference: t.reference, status: t.status, amount: { raw: t.amount } } } }); }
    if (req.method === 'GET' && u.pathname === '/balance') return jsn(res, 200, { status: 'success', data: { account: { balance: { raw: 3250000, currency: 'UGX' } } } });
    jsn(res, 404, { status: 'error' });
  });
});
const txs = new Map();     // transactionId -> { type, status, amount, reference, body, key }
let createMode = 'accept', createCalls = { COLLECTION: 0, DISBURSEMENT: 0 }, readFail = false, badKey = 0;
const json = (res, code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
const pjfake = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    if (req.headers['x-api-key'] !== PJKEY) { badKey++; return json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid API key' } }); }
    const u = new URL(req.url, 'http://x'); let b = {}; try { b = body ? JSON.parse(body) : {}; } catch (_) {}
    if (req.method === 'POST' && u.pathname === '/api/v1/payments') {
      createCalls[b.type] = (createCalls[b.type] || 0) + 1;
      okf(typeof b.amount === 'number' && Number.isInteger(b.amount) && /^\+2567\d{8}$/.test(b.phoneNumber) && b.currency === 'UGX' && /^[0-9a-f-]{36}$/.test(b.reference) && ['COLLECTION', 'DISBURSEMENT'].includes(b.type), 'request fields', b);
      okf(req.headers['idempotency-key'] === b.reference, 'the reference is the idempotency key', req.headers['idempotency-key']);
      if (b.provider !== undefined) okf(['mtn', 'airtel'].includes(b.provider), 'provider is lower-case mtn|airtel', b.provider);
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
let child; const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'admin', f);
  if (!fp.startsWith(path.join(ROOT, 'admin')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp));
});
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const A = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(b || {}) }).then(r => r.json());
const member = async (phone) => { const cp = await J('GET', '/auth/captcha'); const su = await J('POST', '/auth/signup', { phone, password: 'secret12', captchaId: cp.j.id, captchaCode: '0000' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return su.j.token; };
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); await new Promise(r => pjfake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['-r', './test-helpers/captcha-0000.js', 'server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', POTATO_DATA_DIR: dir, POTATO_DB_FRESH: '1', POTATO_BACKUP_DIR: dir + '/bk', MONGODB_URI: '', MARZPAY_KEY: MZKEY, MARZPAY_BASE: 'http://127.0.0.1:' + fake.address().port, PESAJET_API_KEY: PJKEY, PESAJET_BASE_URL: 'http://127.0.0.1:' + pjfake.address().port + '/api/v1', PUBLIC_API_URL: base }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  await A('/admin/settings/update', { settings: { welcomeBonus: 0, minDeposit: 5000, minWithdraw: 5000, withdrawFeePct: 10, requireInvestToWithdraw: false, requireTwofaToWithdraw: false, withdrawMultiple: 0, withdrawWindowEnabled: false } });
  // ---- a member who recharged through MarzPay and asked for a withdrawal
  const T = await member('772000111');
  const o = await J('POST', '/deposit/marzpay/order', { amount: 50000 }, T); await sleep(900); for (const t of collects.values()) t.status = 'completed'; await J('POST', '/deposit/marzpay/status', { depositId: o.j.depositId }, T);
  await J('POST', '/bank/save', { holder: 'Aisha Nakato', network: 'MTN Mobile Money', phone: '773555666' }, T);
  const w = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Mobile Money', phone: '773555666', pin: '123456' }, T); ok(w.s === 200, 'a withdrawal is asked: ' + JSON.stringify(w.j).slice(0, 100));
  await sleep(3300); const o2 = await J('POST', '/deposit/marzpay/order', { amount: 10000 }, T); ok(o2.s === 200, 'a second recharge is started'); await sleep(1500);
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('dialog', d => d.accept());
  const text = () => p.evaluate(() => document.getElementById('content').innerText);
  const tab = async t => { await p.click('[data-tab="' + t + '"]'); await sleep(1500); };
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/index.html'); await sleep(1200);
    ok(await p.evaluate(() => document.documentElement.lang === 'en' && !document.querySelector('.adm-lang') && !document.getElementById('langLogin')), 'the admin panel is English only: no language switch');
    await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await p.waitForSelector('#shell:not(.hidden)'); await sleep(2500);
    ok(/UGX/.test(await text()) && !/FCFA|\bBr \d/.test(await text()), 'the dashboard money is in UGX');
    // ---- Payment tab with MarzPay chosen
    await tab('paynumbers'); let t = await text();
    ok(/Which gateway\?/.test(t) && /Recharges go through/.test(t) && /Withdrawals go through/.test(t), 'Payment: the gateway choice is there');
    ok(await p.evaluate(() => document.getElementById('mzGwDep').value === 'marzpay' && document.getElementById('mzGwPay').value === 'marzpay'), 'it starts on MarzPay');
    ok(/Connected/.test(t) && /MarzPay balance/.test(t), 'Payment: connected, the MarzPay balance'); ok(/UGX 3,250,000/.test(t), 'the balance reads UGX 3,250,000: ' + t.slice(0, 300).replace(/\n/g, ' | '));
    ok(!/BankPay|FCFA|Orange|Wave|Telebirr/i.test(t), 'no old-country wording on the Payment tab');
    ok(await p.evaluate(() => /\/marzpay\/notify$/.test([...document.querySelectorAll('#content input[readonly]')][0].value)), 'the recharge notice address is ours');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.setViewportSize({ width: 390, height: 780 }); await sleep(500); await p.screenshot({ path: path.join(SHOTS, '13-admin-payment.png') }); await p.screenshot({ path: path.join(SHOTS, '13b-admin-payment-full.png'), fullPage: true }); await p.setViewportSize({ width: 420, height: 900 }); }
    await p.check('#mzPoOn'); await p.click('#bpSave'); await sleep(900);
    let info = await fetch(base + '/admin/marzpay', { headers: { authorization: 'Bearer ' + KEY } }).then(r => r.json());
    ok(info.payoutEnabled === true, 'the payout switch reached the server');
    await tab('dashboard'); ok(/MarzPay balance/.test(await text()), 'the dashboard card says MarzPay balance');
    await tab('withdrawals'); t = await text();
    ok(/MarzPay balance/.test(t), 'Withdrawals shows the MarzPay balance'); ok(/UGX/.test(t) && !/FCFA/.test(t), 'amounts are in UGX');
    ok(await p.evaluate(() => !!document.querySelector('[data-bp]')), 'a pending withdrawal has an Approve button');
    await p.click('[data-bp]'); await sleep(2200);
    ok(sends.size === 1 && [...sends.values()][0].phone === '+256773555666' && [...sends.values()][0].amount === 18000, 'Approve sent ONE payout through MarzPay (UGX 18,000 to +256773555666)');
    await p.click('[data-wf="processing"]'); await sleep(500); t = await p.evaluate(() => document.getElementById('witRows').innerText);
    ok(/Processing/.test(t) && /MarzPay/.test(t), 'the row shows Processing with a MarzPay line: ' + t.replace(/\n/g, ' | ').slice(0, 200));
    ok(await p.evaluate(() => !!document.querySelector('[data-bpchk]')), 'it has a Check status button');
    for (const s of sends.values()) s.status = 'completed'; await p.click('[data-bpchk]'); await sleep(1800); await p.click('[data-wf="processed"]'); await sleep(500);
    ok(/Aisha|773555666/.test(await p.evaluate(() => document.getElementById('witRows').innerText)), 'after Check status the withdrawal is Processed');
    await tab('deposits'); t = await p.evaluate(() => document.getElementById('content').innerText);
    ok(/MarzPay/.test(t), 'Deposits: a recharge names MarzPay'); ok(/UGX/.test(t) && !/FCFA/.test(t), 'deposit amounts are in UGX');
    ok(await p.evaluate(() => !!document.querySelector('[data-bpdchk]')), 'the unpaid MarzPay recharge has Check status');
    for (const c of collects.values()) if (c.status === 'processing') c.status = 'completed';
    await p.click('[data-bpdchk]'); await sleep(2200);
    ok((await J('GET', '/account', null, T)).j.account.walletBalance === 50000 - 20000 + 10000, 'Check status credited the second recharge once (UGX 10,000)');
    // ---- switch to PesaJet: the page speaks of PesaJet, a member recharges and withdraws through it
    await tab('paynumbers'); t = await text();
    ok(/The PesaJet key is set\. No webhook is used/.test(t), 'PesaJet shows Connected and says no webhook is used: ' + t.slice(0, 300).replace(/\n/g, ' | '));
    await p.selectOption('#mzGwDep', 'pesajet'); await p.selectOption('#mzGwPay', 'pesajet'); await p.check('#mzPoOn'); await p.click('#bpSave'); await sleep(1200);
    info = await fetch(base + '/admin/marzpay', { headers: { authorization: 'Bearer ' + KEY } }).then(r => r.json());
    ok(info.depositGateway === 'pesajet' && info.payoutGateway === 'pesajet' && info.payoutEnabled === true, 'the choice reached the server: ' + JSON.stringify([info.depositGateway, info.payoutGateway, info.payoutEnabled]));
    t = await text(); ok(/Net through PesaJet/.test(t) && /PesaJet money moved/.test(t) && /Members can recharge with PesaJet/.test(t) && /Approve sends withdrawals through PesaJet/.test(t), 'the page now speaks of PesaJet: ' + t.slice(0, 260).replace(/\n/g, ' | '));
    ok(!/webhook secret is missing|A webhook is set up/.test(t), 'no webhook is asked for');
    const T2 = await member('772000222');
    const o3 = await J('POST', '/deposit/marzpay/order', { amount: 50000 }, T2); ok(o3.s === 200, 'a recharge starts through PesaJet'); await sleep(900); for (const x of txs.values()) x.status = 'COMPLETED'; await J('POST', '/deposit/marzpay/status', { depositId: o3.j.depositId }, T2);
    await J('POST', '/bank/save', { holder: 'Brian Okello', network: 'Airtel Money', phone: '753555777' }, T2);
    const w2 = await J('POST', '/withdraw/request', { amount: 20000, network: 'Airtel Money', phone: '753555777', pin: '123456' }, T2); ok(w2.s === 200, 'a withdrawal is asked');
    await tab('withdrawals'); t = await text(); ok(/Net through PesaJet/.test(t), 'Withdrawals shows the net through PesaJet (our own record)');
    await p.click('[data-wf="pending"]').catch(() => {}); await sleep(500);
    await p.click('[data-bp]'); await sleep(2200);
    const disb = [...txs.values()].filter(x => x.type === 'DISBURSEMENT'); ok(disb.length === 1 && disb[0].body.phoneNumber === '+256753555777' && disb[0].amount === 18000, 'Approve sent ONE disbursement through PesaJet (UGX 18,000 to +256753555777)');
    await p.click('[data-wf="processing"]'); await sleep(500); t = await p.evaluate(() => document.getElementById('witRows').innerText);
    ok(/Processing/.test(t) && /PesaJet/.test(t), 'the row shows Processing with a PesaJet line: ' + t.replace(/\n/g, ' | ').slice(0, 220));
    for (const x of txs.values()) if (x.type === 'DISBURSEMENT') x.status = 'COMPLETED'; await p.click('[data-bpchk]'); await sleep(1800); await p.click('[data-wf="processed"]'); await sleep(500);
    ok(/Brian|753555777/.test(await p.evaluate(() => document.getElementById('witRows').innerText)), 'after Check status the withdrawal is Processed');
    await tab('dashboard'); t = await text(); ok(/Net through PesaJet/.test(t), 'the dashboard card says Net through PesaJet');
    await tab('paynumbers'); await sleep(800); t = await text(); ok(/Collected \(1\)/.test(t) && /Paid out \(1\)/.test(t) && /UGX 50,000/.test(t) && /UGX 18,000/.test(t) && /UGX 32,000/.test(t), 'PesaJet money moved: collected 50,000, paid out 18,000, net 32,000: ' + t.replace(/\n/g, ' | ').slice(300, 900));
    await p.reload(); await sleep(2500); await p.fill('#keyInput', KEY).catch(() => {}); await p.click('#loginBtn').catch(() => {}); await sleep(2500);
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('potato_admin_gwsel') || '{}').pay === 'pesajet'), 'the choice is remembered in the panel');
    // Settings has no language, no country switch
    await tab('settings'); ok(await p.evaluate(() => !document.querySelector('.adm-lang') && !document.getElementById('regionSwitch')), 'Settings has no language or country switch');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); fake.close(); pjfake.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'ug-admin OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
