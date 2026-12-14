'use strict';
// The Recharge page with BankPay connected, in a real browser: only ONE short channel button (BankPay), Pay shows the loader and then goes to BankPay's payment page in
// the same tab (no card in between), when the member comes back the app checks the order by itself, a signed paid notice credits the wallet and says so, an order BankPay closed says "Payment not completed", the minimum
// shows with a comma, and with BankPay switched off the app is told. Runs the REAL server and a fake BankPay.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const bankpay = require('./bankpay');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-bpui-')), BACK = 5800 + Math.floor(Math.random() * 90), FRONT = 5900 + Math.floor(Math.random() * 90), KEY = 'bpui-admin-key-123456', MID = '10003', SECRET = 'bpui-merchant-secret-123', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const orders = new Map();
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(b)); res.setHeader('content-type', 'application/json');
    if (req.url === '/Pay-payment.aspx') { orders.set(f.pay_orderid, { amount: f.pay_amount, closed: false, mobile: f.mobile, signed: f.pay_md5sign, signOk: f.pay_md5sign === bankpay.sign(Object.fromEntries(Object.entries(f).filter(([k]) => !['pay_md5sign', 'return_type', 'mobile'].includes(k))), SECRET) }); return setTimeout(() => res.end(JSON.stringify({ returncode: 200, payurl: 'http://127.0.0.1:' + fake.address().port + '/pay/' + f.pay_orderid })), 900); }   // BankPay takes a moment: the loader has to be seen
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
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); const pops = []; ctx.on('page', pg => pops.push(pg)); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const wallet = async () => (await J('GET', '/account', null, T)).j.account.walletBalance;
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    await p.fill('#loginPhone', '671122334'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(400);
    await p.evaluate(() => { try { openDepositFormSheet(); } catch (e) { window.__e = String(e); } }); await sleep(900);
    ok(await p.evaluate(() => !!document.getElementById('depSubmitBtn')), 'the Recharge page opens');
    ok(await p.evaluate(() => (STATE.settings || {}).bankpayOn === true), 'the app is told BankPay is connected');
    ok(await p.evaluate(() => { const b = [...document.querySelectorAll('.sn-chs button')]; return b.length === 1 && b[0].textContent.trim() === 'BankPay' && !/ASEBY/i.test(document.body.innerText); }), 'only one channel, BankPay (no ASEBY 1 to 4)');
    ok(await p.evaluate(() => { const b = document.querySelector('.sn-chs.one button'); const r = b.getBoundingClientRect(); return r.width < document.documentElement.clientWidth * 0.6; }), 'the BankPay button is short, not full width');
    // Pay: the loader first, then BankPay's page in this same tab, and no "Complete your payment" card at all
    // the red maintenance popup first (on by default): the loader and BankPay only come after OK, and a second Pay tap does not stack another popup
    ok(await p.evaluate(() => (STATE.settings || {}).depositNotice === true), 'the maintenance notice is on by default');
    await p.evaluate(() => snRechAmt(2500)); await p.click('#depSubmitBtn'); await sleep(450);
    const pop = await p.evaluate(() => { const e = document.getElementById('snMnt'); if (!e) return null; const c = e.querySelector('.m-card'), cs = getComputedStyle(c), b = c.querySelector('button'); const cv = document.getElementById('snCover'); return { text: c.querySelector('p').textContent, bg: cs.backgroundColor, col: getComputedStyle(c.querySelector('p')).color, btn: b.textContent, show: e.classList.contains('show'), cover: !!cv && cv.classList.contains('show'), z: Number(getComputedStyle(e).zIndex) }; });
    ok(pop && pop.show && pop.bg === 'rgb(230, 0, 0)' && pop.col === 'rgb(255, 255, 255)' && pop.btn === 'OK', 'a red popup with white text and an OK button opens when Pay is tapped ' + JSON.stringify(pop));
    ok(pop && /^Deposits via MTN Money are under maintenance\.$/.test(pop.text) && !/Orange/.test(pop.text), 'it says only MTN Money deposits are under maintenance (not Orange Money)');
    ok(pop && !pop.cover && pop.z >= 9990, 'the loader has not started yet, and the popup sits above the page');
    await p.evaluate(() => snPay()); ok(await p.evaluate(() => document.querySelectorAll('#snMnt').length === 1), 'a second Pay does not stack another popup');
    ok(orders.size === 0 && !/\/pay\//.test(p.url()), 'nothing is sent to BankPay before OK');
    await p.click('#snMnt button'); await sleep(320);
    ok(await p.evaluate(() => !document.getElementById('snMnt')), 'OK closes the popup');
    ok(await p.evaluate(() => { const o = document.getElementById('snCover'), l = o && o.querySelector('.sn-lbox b'); return !!o && o.classList.contains('show') && !!l && l.textContent === 'Processing...' && !document.querySelector('#snProc.show'); }), 'our own loader shows first and says Processing... (no separate popup)');
    let went = false; for (let i = 0; i < 30 && !went; i++) { await sleep(300); went = /\/pay\//.test(p.url()); }
    ok(went, 'then the page goes to BankPay\'s payment link: ' + p.url());
    // the member comes back to the app (the order was remembered): BankPay's signed notice arrives and the app says so by itself
    const [ref] = [...orders.keys()]; ok(!!ref, 'the order reached BankPay'); ok(orders.get(ref).mobile === '0671122334', 'the member\'s own number goes to BankPay (0 + 9 digits) as the default, so its page does not fill 0000000000', orders.get(ref)); ok(orders.get(ref).signOk === true, 'the order signature is the one BankPay computes WITHOUT the number (mobile and return_type are not signed)', orders.get(ref)); const w0 = await wallet();
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    ok(await p.evaluate(() => !document.getElementById('snBp') && !/Complete your payment/.test(document.body.innerText)), 'no "Complete your payment" card appears');
    const f = { memId: MID, orderNo: ref, transId: 'TUI1', payAmount: '2500', datetime: '20261208101010', code: '1' }; f.sign = bankpay.sign(f, SECRET);
    const rn = await fetch(base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() }); ok(rn.status === 200, 'the notice is accepted');
    let said = false; for (let i = 0; i < 30; i++) { await sleep(500); said = await p.evaluate(() => /2,500 added to your wallet/.test(document.body.innerText)); if (said) break; }
    ok(said, 'the app says FCFA 2,500 was added to the wallet'); ok((await wallet()) - w0 === 2500, 'FCFA 2,500 was credited once');
    // a closed order: the app says Payment not completed by itself
    await sleep(3200); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} try { openDepositFormSheet(); } catch (_) {} }); await sleep(800); await p.evaluate(() => snRechAmt(3000)); await p.click('#depSubmitBtn'); await sleep(400); await p.click('#snMnt button'); await sleep(2500);
    const ref2 = [...orders.keys()].find(k => k !== ref); ok(!!ref2, 'a second order reached BankPay'); orders.get(ref2).closed = true;
    let bad = false;
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    for (let i = 0; i < 24 && !bad; i++) { await sleep(500); bad = await p.evaluate(() => /Payment not completed/.test(document.body.innerText)); }
    ok(bad, 'a closed order says "Payment not completed" when the member comes back');
    // the minimum amount is written with a comma, and the six quick amounts are different and all at or above it
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    await J('POST', '/admin/settings/update', { settings: { minDeposit: 4000 } }, KEY); await p.evaluate(async () => { STATE.settings = (await (await fetch('/k7x2/public/settings')).json()).settings; }); await sleep(600);
    await p.evaluate(() => { try { openDepositFormSheet(); } catch (_) {} }); await sleep(800);
    ok(await p.evaluate(() => { const v = [...document.querySelectorAll('.sn-pills button')].map(b => Number(b.textContent.replace(/,/g, ''))); return v.length === 6 && new Set(v).size === 6 && v.every(x => x >= 4000) && Number(document.getElementById('depAmount').value) >= 4000; }), 'the six quick amounts and the start amount are all at or above the minimum');
    await p.evaluate(() => snRechAmt(3000)); await p.click('#depSubmitBtn'); await sleep(700);
    ok(await p.evaluate(() => /Minimum deposit amount is FCFA 4,000\./.test(document.body.innerText)), 'the minimum reads FCFA 4,000 (with a comma)');
    // not connected: switch BankPay off in Admin and the Pay button says so
    await J('POST', '/admin/settings/update', { settings: { bankpayEnabled: false } }, KEY); await p.evaluate(async () => { try { await refreshSettings(); } catch (_) {} });
    const off = await p.evaluate(async () => { const r = await fetch('/k7x2/public/settings'); const j = await r.json(); return j.settings.bankpayOn; }); ok(off === false, 'switched off in Admin: the app is told BankPay is off');
    // the popup in French, then switched off in Admin: Pay goes straight to the loader with no popup
    await sleep(2500); await p.evaluate(() => { try { setLang('fr'); } catch (_) {} try { openDepositFormSheet(); } catch (_) {} }); await sleep(800); await p.evaluate(() => snRechAmt(5000)); await p.click('#depSubmitBtn'); await sleep(450);
    ok(await p.evaluate(() => { const e = document.querySelector('#snMnt .m-card p'); return !!e && /Les dépôts via MTN Money sont en maintenance/.test(e.textContent); }), 'the popup reads in French when the app is in French');
    await p.click('#snMnt button'); await sleep(500); await p.evaluate(() => { try { closeNotify(); } catch (_) {} try { setLang('en'); } catch (_) {} });
    await J('POST', '/admin/settings/update', { settings: { depositNotice: false } }, KEY); await p.evaluate(async () => { try { await refreshSettings(); } catch (_) {} }); await sleep(400);
    ok(await p.evaluate(() => (STATE.settings || {}).depositNotice === false), 'switched off in Admin: the app is told the notice is off');
    await p.evaluate(() => { try { openDepositFormSheet(); } catch (_) {} }); await sleep(800); await p.evaluate(() => snRechAmt(5000)); await p.click('#depSubmitBtn'); await sleep(300);
    ok(await p.evaluate(() => !document.getElementById('snMnt')), 'with the notice off, no popup opens');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); fake.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-bankpay-ui OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
