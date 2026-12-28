'use strict';
// The admin panel's UGANDA PAY tab (Uganda only), end to end: the BUILT panel (admin/index.html, real Chromium) talks to a REAL server.
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const { harness } = require('./test-choco-lib'), h = harness('ugpadm');
const { png } = require('./test-image-fixtures'), art = require('./art');
const SHOTS = process.env.SHOTS || '/tmp/choco-img-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const ASERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const serve = (root, port) => new Promise(res => { const s = http.createServer((q, r) => { let f = path.join(root, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream'); r.end(d); }); }); s.listen(port, '127.0.0.1', () => res(s)); });


(async () => { let b, web; try {
  await h.start({ PUBLIC_URL: ASERVER });
  web = await serve(path.join(__dirname, 'admin'), 8879); b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: 'block', deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS' };
  await p.route(ASERVER + '/**', async r => {
    const req = r.request(); if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const u = new URL(req.url());
    try { const res = await r.fetch({ url: h.base + u.pathname + u.search }); await r.fulfill({ response: res, headers: Object.assign({}, res.headers(), CORS) }); } catch (_) {}
  });
  await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await p.goto('http://127.0.0.1:8879/index.html', { waitUntil: 'commit' }); await p.waitForTimeout(1500);
  await p.fill('#keyInput', h.KEY); await p.click('#loginBtn'); await p.waitForTimeout(2500);
  // ── the tab exists in Uganda only ──
  const tabHidden = () => p.evaluate(() => document.querySelector('.tab[data-tab="ugpay"]').classList.contains('hidden'));
  await p.selectOption('#regionSwitch', 'ug'); await p.waitForTimeout(600);
  ok(!(await tabHidden()), 'the Uganda Pay tab shows for the Uganda panel');
  ok(/Uganda Pay/.test(await p.$eval('.tab[data-tab="ugpay"]', e => e.innerText)), 'and is called Uganda Pay');
  await p.selectOption('#regionSwitch', 'ci'); await p.waitForTimeout(600); ok(await tabHidden(), "it is hidden for Cote d'Ivoire");
  await p.selectOption('#regionSwitch', 'all'); await p.waitForTimeout(600); ok(await tabHidden(), 'and for All countries');
  await p.selectOption('#regionSwitch', 'ug'); await p.waitForTimeout(600);
  // ── the page ──
  await p.click('.tab[data-tab="ugpay"]'); await p.waitForSelector('.ugp-row', { timeout: 8000 });
  ok(await p.locator('.ugp-row').count() === 2, 'two rows: MTN and Airtel'); const t0 = await p.$eval('#content', e => e.innerText);
  ok(/MTN Mobile Money/.test(t0) && /Airtel Money/.test(t0) && (t0.match(/not set up/g) || []).length === 2, 'neither is set up yet');
  ok(/nothing is added to a wallet until you check your merchant phone and tap Approve/i.test(t0), 'the page says nothing is credited until the owner approves');
  ok(/\*165\*3\*\{merchant\}\*\{amount\}\*1#/.test(await p.$eval('.ugp-row[data-kind="mtn"] .ugpDial', e => e.placeholder)) && /\*185\*9#/.test(await p.$eval('.ugp-row[data-kind="airtel"] .ugpDial', e => e.placeholder)), 'the default dial codes show as the placeholders');
  const save = async (kind, code, name, dial) => { const row = p.locator('.ugp-row[data-kind="' + kind + '"]'); await row.locator('.ugpCode').fill(code); await row.locator('.ugpName').fill(name); await row.locator('.ugpDial').fill(dial || ''); await row.locator('.ugpSave').click(); await p.waitForTimeout(700); };
  const toastText = () => p.$eval('#adToast', e => e.innerText).catch(() => '');
  await save('mtn', '52AB', 'JULIET NABIFO'); ok(/3 to 12 digits/.test(await toastText()), 'a Merchant ID with letters is refused', await toastText());
  await save('mtn', '52654001', ''); ok(/account name/i.test(await toastText()), 'a missing account name is refused', await toastText());
  await save('mtn', '52654001', 'JULIET NABIFO', '*165*abc#'); ok(/digits, \* and #/.test(await toastText()), 'a dial code with letters is refused', await toastText());
  let pub = (await h.call('GET', '/public/settings?region=ug')).j; pub = pub.settings || pub; ok(pub.ugandaPay === false, 'nothing was saved by those refusals');
  await save('mtn', '52654001', 'JULIET NABIFO'); ok(/saved/i.test(await toastText()), 'a good one is saved', await toastText());
  pub = (await h.call('GET', '/public/settings?region=ug')).j; pub = pub.settings || pub; ok(pub.ugandaPay === true && JSON.stringify(pub.ugandaPayKinds) === '["mtn"]', 'members are offered MTN only', [pub.ugandaPay, pub.ugandaPayKinds]);
  ok(!/52654001/.test(JSON.stringify(pub)), 'the public settings never carry the Merchant ID');
  await save('airtel', '6012345', 'JULIET NABIFO', '*185*9*{merchant}*{amount}#');
  pub = (await h.call('GET', '/public/settings?region=ug')).j; pub = pub.settings || pub; ok(JSON.stringify(pub.ugandaPayKinds) === '["mtn","airtel"]', 'then both');
  ok(await p.locator('.ugp-row .ugpDel').count() === 2, 'each saved row can be removed');
  await p.locator('.ugp-row[data-kind="airtel"] .ugpOn').selectOption('false'); await p.locator('.ugp-row[data-kind="airtel"] .ugpSave').click(); await p.waitForTimeout(700);
  pub = (await h.call('GET', '/public/settings?region=ug')).j; pub = pub.settings || pub; ok(JSON.stringify(pub.ugandaPayKinds) === '["mtn"]', 'Off hides Airtel from members');
  // ── an order shows up under Recharges, waiting for the owner ──
  const m = await h.signup(h.UG(1)); let r = await h.post(m, '/deposit/ugpay/order', { amount: 20000, kind: 'mtn', payer: '0769968158' }); ok(r.j.status === 'success', 'a member orders', r.j);
  const dep = r.j.order.depositId; r = await h.post(m, '/deposit/ugpay/check', { depositId: dep, claim: true }); ok(r.j.state === 'waiting', 'and says they paid', r.j);
  await p.click('.tab[data-tab="deposits"]'); await p.waitForSelector('.dep-card', { timeout: 8000 }); await p.waitForTimeout(600);
  const card = await p.$eval('#depRows', e => e.innerText);
  ok(/Members recharge with Uganda Pay/.test(await p.$eval('#content', e => e.innerText)) && !/through the gateway chosen in Settings/.test(await p.$eval('#content', e => e.innerText)), 'the Recharges page says members recharge with Uganda Pay and the owner approves');
  ok(/Uganda Pay/.test(card) && /Merchant ID 52654001/.test(card) && /0769968158/.test(card), 'the Recharges card says Uganda Pay with the Merchant ID and the payer number', card.slice(0, 300));
  ok(/UGX 20,000/.test(card), 'and the amount');
  ok(await p.locator('[data-force]').count() >= 1, 'with an Approve button for the owner');
  ok(/Payment message from the member/.test(card) === false, 'it is not shown as a Wave or SMS message');
  // ── Settings: recharges are by Uganda Pay only; the gateway left there pays withdrawals ──
  await p.click('.tab[data-tab="settings"]'); await p.waitForSelector('#saveGateway', { timeout: 8000 });
  const gw = await p.$eval('#saveGateway', e => e.closest('.panel-card').innerText);
  ok(/Recharges are by Uganda Pay only/.test(gw) && /pay[s]? withdrawals/i.test(gw), 'Settings says recharges are by Uganda Pay only and the gateway pays withdrawals', gw.slice(0, 300));
  ok(!/Recharges are collected through/.test(gw) && /Default payout gateway/.test(gw) && /The default payout gateway above/.test(await p.$eval('#sWitMethod', e => e.innerText)), 'and no longer calls the gateway a recharge choice');
  // ── removing ──
  await p.click('.tab[data-tab="ugpay"]'); await p.waitForSelector('.ugp-row'); p.once('dialog', d => d.accept());
  await p.locator('.ugp-row[data-kind="mtn"] .ugpDel').click(); await p.waitForTimeout(800);
  pub = (await h.call('GET', '/public/settings?region=ug')).j; pub = pub.settings || pub; ok(pub.ugandaPay === false, 'removing the last active Merchant ID turns Uganda Pay off for members');
  ok(!errs.length, 'no script errors', errs);
  console.log('PASS admin Uganda Pay tab: ' + n + ' checks');
} finally { try { b && await b.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} } })().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
