'use strict';
// The ADMIN panel of the UGANDA copy (SNACK_REGION=ug) in a real browser against a fake MarzPay: amounts in UGX (not FCFA), Kampala time, the Payment tab is the MarzPay one (connected, balance,
// switches, notice addresses, callbacks list), the saved switches reach the server, Approve on a pending withdrawal sends it through MarzPay and the row shows Processing, a MarzPay recharge in
// Deposits shows its MarzPay line and a Check status button, and there is no BankPay wording on those screens.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mzad-')), BACK = 6200 + Math.floor(Math.random() * 90), FRONT = 6300 + Math.floor(Math.random() * 90), KEY = 'mzad-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const MZKEY = Buffer.from('apikey:apisecret').toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
let child; const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'admin', f); if (!fp.startsWith(path.join(ROOT, 'admin')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', SNACK_REGION: 'ug', MARZPAY_KEY: MZKEY, MARZPAY_BASE: 'http://127.0.0.1:' + fake.address().port, PUBLIC_API_URL: base }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(b || {}) }).then(r => r.json());
  await A('/admin/settings/update', { settings: { minDeposit: 5000, minWithdraw: 5000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, withdrawWindowEnabled: false } });
  // a member who recharged through MarzPay and asked for a withdrawal
  const PH = '772000111', su = await J('POST', '/auth/signup', { phone: PH, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); const T = su.j.token;
  const o = await J('POST', '/deposit/marzpay/order', { amount: 50000 }, T); await sleep(900); for (const t of collects.values()) t.status = 'completed'; await J('POST', '/deposit/marzpay/status', { depositId: o.j.depositId }, T);
  await J('POST', '/bank/save', { holder: 'Aisha Nakato', network: 'MTN Money', phone: '773555666' }, T);
  const w = await J('POST', '/withdraw/request', { amount: 20000, network: 'MTN Money', phone: '773555666', pin: '123456' }, T); ok(w.s === 200, 'a withdrawal is asked: ' + JSON.stringify(w.j).slice(0, 100));
  await sleep(3300); const o2 = await J('POST', '/deposit/marzpay/order', { amount: 10000 }, T); ok(o2.s === 200, 'a second recharge is started'); await sleep(1500);
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = [];
  await p.addInitScript("try{localStorage.setItem('snack_admin_lang','en')}catch(e){}");
  p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('dialog', d => d.accept());
  const text = () => p.evaluate(() => document.getElementById('content').innerText);
  const tab = async t => { await p.click('[data-tab="' + t + '"]'); await sleep(1500); };
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/index.html'); await sleep(1200);
    await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await p.waitForSelector('#shell:not(.hidden)'); await sleep(2500);
    ok(await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('snack_admin_region') || 'null'); return !!r && r.ug === true && r.cur === 'UGX'; }), 'the panel knows this is the Uganda copy (UGX)');
    // Payment tab
    await tab('paynumbers'); let t = await text();
    ok(/Connected/.test(t) && /MarzPay balance/.test(t), 'Payment: connected, the MarzPay balance'); ok(/UGX 3,250,000/.test(t), 'the balance reads UGX 3,250,000: ' + t.slice(0, 200).replace(/\n/g, ' | '));
    ok(!/BankPay|FCFA|Orange/i.test(t), 'no BankPay / FCFA / Orange wording on the Payment tab');
    ok(await p.evaluate(() => /\/marzpay\/notify$/.test([...document.querySelectorAll('#content input[readonly]')][0].value)), 'the recharge notice address is ours');
    await p.check('#mzPoOn'); await p.click('#bpSave'); await sleep(900);
    const info = await fetch(base + '/admin/marzpay', { headers: { authorization: 'Bearer ' + KEY } }).then(r => r.json());
    ok(info.payoutEnabled === true, 'the payout switch reached the server');
    // Dashboard card
    await tab('dashboard'); ok(/MarzPay balance/.test(await text()) && !/BankPay/.test(await text()), 'the dashboard card says MarzPay balance');
    // Withdrawals: Approve sends through MarzPay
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
    // Deposits
    await tab('deposits'); t = await p.evaluate(() => document.getElementById('content').innerText);
    ok(/MarzPay/.test(t) && !/Check all BankPay/.test(t), 'Deposits: a MarzPay recharge, and no "Check all BankPay recharges" button'); ok(/UGX/.test(t) && !/FCFA/.test(t), 'deposit amounts are in UGX');
    ok(await p.evaluate(() => !!document.querySelector('[data-bpdchk]')), 'the unpaid MarzPay recharge has Check status');
    for (const c of collects.values()) if (c.status === 'processing') c.status = 'completed';
    await p.click('[data-bpdchk]'); await sleep(2200);
    ok((await J('GET', '/account', null, T)).j.account.walletBalance === 50000 - 20000 + 10000, 'Check status credited the second recharge once (UGX 10,000)');
    // Settings: the Uganda copy has the text-message switch, the daily cap and the MarzSMS state (this test server has no MarzSMS key), and nothing about email
    await tab('settings'); await sleep(800);
    ok(await p.evaluate(() => !!document.getElementById('sSmsReset') && !!document.getElementById('sSmsCap') && !!document.getElementById('smsTestBtn')), 'Settings (Uganda) has the text-reset switch, the daily cap and the test box');
    ok(/MarzSMS key is not set/i.test(await p.evaluate(() => document.getElementById('smsState').innerText)), 'and says the MarzSMS key is not set yet');
    ok(await p.evaluate(() => !!document.getElementById('sVerify') && !!document.getElementById('sVerifyCap') && !!document.getElementById('verifyTestBtn') && !!document.getElementById('verifyState')), 'Settings (Uganda) has the number-check switch, the daily cap, the status line and the check box');
    await sleep(600); ok(!/Checking the number check/i.test(await p.evaluate(() => document.getElementById('verifyState').innerText)), 'the number-check status line is filled in');
    ok(!(await p.evaluate(() => !!document.getElementById('sEmailReq') || !!document.getElementById('emTestBtn'))), 'and no email switch is left');
    await p.uncheck('#sSmsReset'); await p.fill('#sSmsCap', '120'); await p.click('#saveRates'); await sleep(1200);
    const ss = (await (await fetch('http://127.0.0.1:' + BACK + '/public/settings')).json()).settings; ok(ss.smsReset === false && ss.smsDailyCap === 120, 'switching the text reset off and setting the daily cap is saved');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); fake.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-marzpay-admin OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
