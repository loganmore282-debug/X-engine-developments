'use strict';
// The admin panel's BANKPAY card (Settings tab, Uganda), end to end: the BUILT panel (admin/index.html, real Chromium) talks to a REAL server and a fake BankPay.
// The owner sees it connected and in use, its balance, the two addresses to give BankPay, picks BankPay for recharges and withdrawals, saves the three BankPay settings, and the key is never shown.
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const { harness } = require('./test-choco-lib'), h = harness('bpadmin');
const { png } = require('./test-image-fixtures'), art = require('./art');
const SHOTS = process.env.SHOTS || '/tmp/choco-img-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const ASERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const serve = (root, port) => new Promise(res => { const s = http.createServer((q, r) => { let f = path.join(root, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream'); r.end(d); }); }); s.listen(port, '127.0.0.1', () => res(s)); });

(async () => { let b, web; try {
  const bp = http.createServer((q, r) => { q.resume(); q.on('end', () => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ returncode: '00', balance: '123456', memberid: '10086' })); }); }); await new Promise(r => bp.listen(0, '127.0.0.1', r));
  await h.start({ PUBLIC_URL: ASERVER, BANKPAY_MEMBER_ID: '10086', BANKPAY_KEY: 'SECRET-KEY-VALUE-xyz', BANKPAY_BASE: 'http://127.0.0.1:' + bp.address().port });   // picture addresses are https://<api host>/..., which the test routes to the real server (the panel only loads https pictures)
  web = await serve(path.join(__dirname, 'admin'), 8878); b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS' };
  // The panel's address is a placeholder; every call goes to the real server, and the answer is handed back with CORS headers (the panel is on another origin).
  const sent = [];
  await p.route(ASERVER + '/**', async r => {
    const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const u = new URL(req.url()); sent.push(req.method() + ' ' + u.pathname + u.search);
    try { const res = await r.fetch({ url: h.base + u.pathname + u.search }); await r.fulfill({ response: res, headers: Object.assign({}, res.headers(), CORS) }); } catch (_) {}
  });
  await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await p.goto('http://127.0.0.1:8878/index.html', { waitUntil: 'commit' }); await p.waitForTimeout(1500);
  await p.fill('#keyInput', h.KEY); await p.click('#loginBtn'); await p.waitForTimeout(2500);
  await p.click('.tab[data-tab="settings"]'); await p.waitForSelector('#bpSave', { timeout: 8000 }); await p.waitForFunction(() => /123,456/.test((document.getElementById('bpBal') || {}).textContent || ''), null, { timeout: 8000 });
  const card = await p.$eval('#bankpayCard', e => e.innerText);
  ok(/Connected/.test(card), 'the card says BankPay is connected'); ok(/UGX 123,456/.test(card), "it shows BankPay's balance"); ok(/\/bankpay\/notify/.test(card) && /\/bankpay\/payout-notify/.test(card), 'it shows the two addresses to give BankPay');
  ok(!/SECRET-KEY-VALUE|10086/.test(await p.content()), 'the key (and the merchant id) never reach the panel');
  ok(/In use/.test(card) === false, 'not "in use" while MarzPay is still selected');
  ok((await p.$$eval('#sDepMethod option', o => o.map(x => x.value))).join() === 'marzpay,pesajet,bankpay', 'the default gateway can be set to BankPay');
  ok((await p.$$eval('#sWitMethod option', o => o.map(x => x.value))).includes('bankpay'), 'withdrawals can be set to BankPay');
  await p.selectOption('#sDepMethod', 'bankpay'); await p.selectOption('#sWitMethod', 'bankpay'); await p.click('#saveGateway'); await p.waitForTimeout(700);
  let pub = (await h.call('GET', '/public/settings?region=ug')).j; ok((pub.settings || pub).depositMethod === 'bankpay' && (pub.settings || pub).withdrawMethod === 'bankpay', 'both are saved as BankPay');
  await p.waitForFunction(() => /In use/.test((document.getElementById('bankpayCard') || {}).innerText || ''), null, { timeout: 6000 }).catch(() => {});
  ok(/In use/.test(await p.$eval('#bankpayCard', e => e.innerText)), 'now the card says it is in use');
  await p.fill('#bpMail', 'payouts@choco.test'); await p.fill('#bpCode', 'bank'); await p.uncheck('#bpZero'); ok(await p.isChecked('#bpBanks') && /29 Uganda banks/.test(await p.$eval('#bankpayCard', e => e.innerText)), 'bank withdrawals are on, 29 banks');
  { const pb = async () => { const j = (await h.call('GET', '/public/settings?region=ug')).j; return (j.settings || j).payoutBanks.length; }; ok(await pb() === 29, 'members get 29 banks'); await p.uncheck('#bpBanks'); await p.click('#bpSave'); await p.waitForTimeout(700); ok(await pb() === 0, 'switched off, members get none'); }
  await p.check('#bpBanks'); await p.click('#bpSave'); await p.waitForTimeout(700);
  const info = (await h.admin('POST', '/admin/bankpay', {}, 'ug')).j; ok(info.payoutEmail === 'payouts@choco.test' && info.bankcode === 'bank' && info.payoutZero === false, 'the three settings are saved', info);
  pub = (await h.call('GET', '/public/settings?region=ug')).j; ok(!('bankpayPayoutEmail' in (pub.settings || pub)), 'the payout email is not served to members');
  await p.fill('#bpMail', 'nope'); await p.click('#bpSave'); await p.waitForTimeout(600);
  ok(/does not look right/i.test(await p.$eval('#toast, .toast', e => e.innerText).catch(() => '')) || (await h.admin('POST', '/admin/bankpay', {}, 'ug')).j.payoutEmail === 'payouts@choco.test', 'a bad email is refused and the old one stays');
  ok(!errs.length, 'no script errors', errs);
  console.log('PASS admin BankPay card: ' + n + ' checks');
} finally { try { b && await b.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} } })().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
