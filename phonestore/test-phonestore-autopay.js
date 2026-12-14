'use strict';
// PHONE STORE recharge with a payment request sent to the member's phone (PesaJet), in a real browser against the real server and a fake PesaJet:
// Confirm sends the request (amount, number, network), the second page says "Approve payment on your phone" (no account to copy, no payment-SMS box),
// Refresh and the page itself poll, and the wallet is credited once PesaJet says completed. Without the gateway key the Copy & Pay page stays.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('SKIP test-phonestore-autopay: playwright is not installed'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-auto-')), API = 5800 + Math.floor(Math.random() * 60), WEB = API + 100, PJ = API + 200, KEY = 'ps-admin-key-123456789012', ROOT = path.join(__dirname, 'user') + path.sep;
const base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
// the fake PesaJet: POST /payments makes a pending payment, GET /payments/:id answers with its status (flip it from the test)
const pays = new Map(); let created = [];
const pj = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/payments') { const b = JSON.parse(body || '{}'); const id = 'pj-' + (pays.size + 1); pays.set(id, { status: 'PENDING', reference: b.reference }); created.push(b); return send(200, { success: true, data: { transactionId: id, status: 'PENDING', reference: b.reference } }); }
    const m = /^\/payments\/([^/?]+)/.exec(req.url); if (req.method === 'GET' && m && pays.has(m[1])) { const p = pays.get(m[1]); return send(200, { success: true, data: { transactionId: m[1], status: p.status, reference: p.reference } }); }
    send(404, { success: false, error: { message: 'not found' } });
  });
}).listen(PJ);
const mkServer = extra => { const c = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }, extra) }); c.stdout.on('data', () => {}); c.stderr.on('data', () => {}); return c; };
let child = null;
const web = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(WEB);
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const up = async () => { for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start'); };
(async () => {
  child = mkServer({ PESAJET_API_KEY: 'pk_test_fake_key', PESAJET_BASE_URL: 'http://127.0.0.1:' + PJ, PESAJET_WEBHOOK_SECRET: 'whsec_test' }); await up();
  const su = await J('POST', '/auth/signup', { phone: '0771000001', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const code = (await J('GET', '/account', undefined, su.j.token)).j.account.referralCode;
  const pub = (await J('GET', '/public/settings')).j.settings; ok(pub.autoPay === true, 'the server tells the app a payment request can be sent (the gateway key is there)', pub.autoPay);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const sealedSeen = []; p.on('request', r => { if (/\/deposit\/marzpay$/.test(r.url())) sealedSeen.push(r.postData() || ''); });
  await p.goto('http://127.0.0.1:' + WEB + '/?code=' + code, { waitUntil: 'load' });
  await p.fill('#r_ph', '772000002'); await p.fill('#r_pw', 'secret12'); await p.fill('#r_pw2', 'secret12'); await p.fill('#r_ic', code); await p.click('.au.reg .go'); await p.waitForSelector('.home', { timeout: 15000 });
  if (await p.locator('#wel').count()) { await p.waitForSelector('#wel.show'); await p.click('[data-a=welOk]'); await p.waitForSelector('#wel', { state: 'detached', timeout: 3000 }); }
  await p.evaluate(() => { S.stack = []; go('recharge'); }); await p.waitForSelector('.mrow'); await p.click('.chip'); await p.click('#rc_go');
  await p.waitForSelector('#pcGpPick.show', { timeout: 8000 });
  ok(await p.locator('.gp-m').count() === 2 && await p.locator('#gpNumBox').isVisible(), 'page 1 still offers MTN and Airtel and the number box');
  await p.click('.gp-m[data-name=MTN]'); await p.fill('#gpPhone', '0769968158'); await p.click('[data-a=gpConfirm]');
  await p.waitForSelector('#pcGpPay.show', { timeout: 10000 }); await p.waitForTimeout(900);
  if (process.env.SHOT) { await p.screenshot({ path: process.env.SHOT }); await p.evaluate(() => { var o = document.querySelector('#pcGpPay'); o.scrollTop = o.scrollHeight; }); await sleep(300); await p.screenshot({ path: process.env.SHOT.replace('.png', '-2.png') }); }
  // the request reached PesaJet with the right amount, number and network
  ok(created.length === 1, 'exactly one payment request was sent to the gateway', created.length);
  ok(created[0] && created[0].type === 'COLLECTION' && created[0].phoneNumber === '+256769968158' && created[0].amount >= 1000, 'with the member\'s number in +256 form and the amount', created[0]);
  ok(created[0] && /mtn/i.test(String(created[0].provider || '')), 'on the MTN network', created[0] && created[0].provider);
  ok(sealedSeen.length === 1 && !/0769968158|769968158/.test(sealedSeen[0]), 'the number travelled encrypted (it is not in the request body)', sealedSeen.map(x => x.slice(0, 60)));
  // page 2 says Approve payment on your phone, with no account to copy and no SMS box
  const txt = await p.evaluate(() => document.querySelector('#pcGpPay').innerText);
  ok(/Approve payment on your phone/i.test(txt) && !/COPY\s*&\s*PAY/i.test(txt), 'the first step reads "Approve payment on your phone" (not Copy & Pay)', txt.slice(0, 200));
  ok(/\+256 769 968 158/.test(await p.locator('#gpAcct').textContent()), 'it shows the number the request was sent to', await p.locator('#gpAcct').textContent());
  ok(!(await p.locator('#pcGpPay .gp-cp').first().isVisible()), 'there is no copy button (nothing to copy)');
  ok(!(await p.locator('#gpFaster').isVisible()) && !(await p.locator('#gpSms').isVisible()) && !(await p.locator('#gpResults').isVisible()), 'no payment-SMS / transaction-ID box and no Get results button');
  ok(/Refresh/.test(await p.locator('#gpRefresh').textContent()), 'the Refresh button is there');
  const how = await p.locator('#gpSteps').innerText(); ok(/PIN/i.test(how) && /\*165#/.test(how) && !/Send Money|Mobile User|Enter number/i.test(how), 'the reminder explains how to approve (not how to send money)', how);
  { const hw = await p.locator('#gpHow').innerText(); ok(/If the request does not appear/i.test(hw), 'with its own heading', hw); }
  // Refresh before approving: nothing yet, a hint, no SMS box slides in
  await p.click('#gpRefresh'); await p.waitForTimeout(900);
  ok(/Not received yet/i.test(await p.locator('#gpToast').textContent()), 'Refresh before approving says it is not received yet');
  ok(!(await p.locator('#gpFaster').isVisible()), 'and still no SMS box');
  // the member approves: the gateway says completed; the page itself notices within a few seconds
  const w0 = (await J('GET', '/account', null, (await p.evaluate(() => window.fbAuth.currentUser.getIdToken()))) ).j.account.walletBalance;
  for (const v of pays.values()) v.status = 'COMPLETED';
  await p.click('#gpRefresh'); await p.waitForFunction(() => /Paid/i.test((document.getElementById('gpRefresh') || {}).textContent || ''), null, { timeout: 8000 });
  ok(true, 'the page turns into Paid once the gateway confirms');
  const w1 = (await J('GET', '/account', null, (await p.evaluate(() => window.fbAuth.currentUser.getIdToken())))).j.account.walletBalance;
  ok(w1 > w0, 'the wallet was credited', [w0, w1]);
  // credited once only (a second look does not double it)
  await p.click('#gpRefresh').catch(() => {}); await sleep(800);
  const w2 = (await J('GET', '/account', null, (await p.evaluate(() => window.fbAuth.currentUser.getIdToken())))).j.account.walletBalance; ok(w2 === w1, 'and only once', [w1, w2]);
  ok(errs.length === 0, 'no page errors', errs);
  await b.close(); child.kill('SIGKILL'); await sleep(400);
  // without the gateway key the Copy & Pay page is used, as before
  child = mkServer({}); await up();
  const pub2 = (await J('GET', '/public/settings')).j.settings; ok(pub2.autoPay === false, 'with no gateway key the app is told to use the Copy & Pay page', pub2.autoPay);
  child.kill('SIGKILL'); pj.close(); web.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log('phonestore-autopay OK (' + n + ' checks)'); process.exit(0);
})().catch(e => { console.log('FAILED', e.message, String(e.stack).split('\n').slice(1, 4).join(' | ')); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
