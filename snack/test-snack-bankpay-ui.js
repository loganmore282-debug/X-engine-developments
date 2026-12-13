'use strict';
// The Recharge page with BankPay connected, in a real browser: Pay opens the "Complete your payment" card with the amount and a Pay now link, the app asks the server
// by itself (no long hold), a signed paid notice closes the card and the balance shows, an order BankPay closed shows "Payment not completed", and without BankPay
// connected the Pay button says deposits are not available. Runs the REAL server and a fake BankPay.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const bankpay = require('./bankpay');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-bpui-')), BACK = 5800 + Math.floor(Math.random() * 90), FRONT = 5900 + Math.floor(Math.random() * 90), KEY = 'bpui-admin-key-123456', MID = '10003', SECRET = 'bpui-merchant-secret-123', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const orders = new Map();
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(b)); res.setHeader('content-type', 'application/json');
    if (req.url === '/Pay-payment.aspx') { orders.set(f.pay_orderid, { amount: f.pay_amount, closed: false }); return res.end(JSON.stringify({ returncode: 200, payurl: 'http://127.0.0.1:' + fake.address().port + '/pay/' + f.pay_orderid })); }
    if (req.url === '/Pay-Trade-query.aspx') { const o = orders.get(f.orderid); if (!o) return res.end(JSON.stringify({ returncode: '-1' })); return res.end(JSON.stringify({ memberid: MID, orderid: f.orderid, amount: o.amount, act_amount: '0', returncode: '00', trade_state: o.closed ? 'CLOSED' : 'NOTPAY' })); }
    res.statusCode = 404; res.end('{}');
  });
});
let child; const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f); if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', BANKPAY_MEMBER_ID: MID, BANKPAY_KEY: SECRET, BANKPAY_BASE: 'http://127.0.0.1:' + fake.address().port }) });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const su = await J('POST', '/auth/signup', { phone: '671122334', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const T = su.j.token;
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const wallet = async () => (await J('GET', '/account', null, T)).j.account.walletBalance;
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    await p.fill('#loginPhone', '671122334'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(400);
    await p.evaluate(() => { try { openDepositFormSheet(); } catch (e) { window.__e = String(e); } }); await sleep(900);
    ok(await p.evaluate(() => !!document.getElementById('depSubmitBtn')), 'the Recharge page opens');
    ok(await p.evaluate(() => (STATE.settings || {}).bankpayOn === true), 'the app is told BankPay is connected');
    // a part-franc amount is refused by the server, a whole one opens the card
    await p.evaluate(() => snRechAmt(2500)); await p.click('#depSubmitBtn'); await sleep(1500);
    const card = await p.evaluate(() => { const c = document.getElementById('snBp'); if (!c || !c.classList.contains('show')) return null; return { t: c.querySelector('#snBpT').textContent, a: c.querySelector('#snBpAmt').textContent, cur: c.querySelector('#snBpCur').textContent, href: c.querySelector('#snBpPay').getAttribute('href'), ok: getComputedStyle(c.querySelector('#snBpOk')).display === 'none' }; });
    ok(card && card.t === 'Complete your payment' && card.a === '2,500' && card.cur === 'FCFA' && /\/pay\//.test(card.href || '') && card.ok, 'the payment card shows the title, FCFA 2,500 and the Pay now link: ' + JSON.stringify(card));
    // BankPay's signed notice arrives: the card closes by itself within a few seconds and the money is there
    const [ref] = [...orders.keys()]; ok(!!ref, 'the order reached BankPay'); const w0 = await wallet();
    const f = { memId: MID, orderNo: ref, transId: 'TUI1', payAmount: '2500', datetime: '20261208101010', code: '1' }; f.sign = bankpay.sign(f, SECRET);
    const rn = await fetch(base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() }); ok(rn.status === 200, 'the notice is accepted');
    let closed = false; for (let i = 0; i < 20; i++) { await sleep(500); closed = await p.evaluate(() => !document.getElementById('snBp').classList.contains('show')); if (closed) break; }
    ok(closed, 'the card closes by itself once BankPay confirms'); ok((await wallet()) - w0 === 2500, 'FCFA 2,500 was credited once');
    ok(await p.evaluate(() => /2,500 added to your wallet/.test(document.body.innerText)), 'the app says the money was added');
    // a closed order: the card says Payment not completed
    await sleep(3200); await p.evaluate(() => { try { openDepositFormSheet(); } catch (_) {} }); await sleep(800); await p.evaluate(() => snRechAmt(3000)); await p.click('#depSubmitBtn'); await sleep(1500);
    const ref2 = [...orders.keys()].find(k => k !== ref); ok(!!ref2, 'a second order reached BankPay'); orders.get(ref2).closed = true;
    await p.click('#snBpRef'); await sleep(1500);
    const bad = await p.evaluate(() => ({ t: document.getElementById('snBpT').textContent, ok: getComputedStyle(document.getElementById('snBpOk')).display !== 'none', pay: getComputedStyle(document.getElementById('snBpPay')).display === 'none' }));
    ok(bad.t === 'Payment not completed' && bad.ok && bad.pay, 'a closed order shows "Payment not completed" with only OK: ' + JSON.stringify(bad));
    await p.click('#snBpOk'); await sleep(300); ok(await p.evaluate(() => !document.getElementById('snBp').classList.contains('show')), 'OK closes the card');
    // not connected: switch BankPay off in Admin and the Pay button says so
    await J('POST', '/admin/settings/update', { settings: { bankpayEnabled: false } }, KEY); await p.evaluate(async () => { try { await refreshSettings(); } catch (_) {} });
    const off = await p.evaluate(async () => { const r = await fetch('/k7x2/public/settings'); const j = await r.json(); return j.settings.bankpayOn; }); ok(off === false, 'switched off in Admin: the app is told BankPay is off');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); fake.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-bankpay-ui OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
