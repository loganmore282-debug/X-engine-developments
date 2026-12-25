'use strict';
// The Deposit page with BankPay selected (Uganda): the wording says the member will pay on BankPay's page, Continue sends them there, and the order is remembered so the app picks it up on return.
// A fake BankPay runs inside this test (it makes the order and answers with a payment page address).
// node test-choco-bankpay-ui.js
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js');
const ROOT = path.join(__dirname, 'user'), API = 'https://api.choco.example.com', PW = 'Test-pass-77!';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
async function run(rk) {
  const h = harness('bpui' + rk); let br, web, fails = 0, n = 0; const ug = true, phone = '771234567';
  const ok = (c, m, x) => { n++; if (!c) { fails++; console.log('FAIL ' + rk + ' ' + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); } };
  try {
    const bankpay = require('./bankpay.js'); let paid = null;
    const fakeBp = http.createServer((q, r) => { let b = ''; q.on('data', c => { b += c; }); q.on('end', () => { const f = Object.fromEntries(new URLSearchParams(b)); r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ returncode: 200, payurl: 'http://127.0.0.1:' + fakeBp.address().port + '/pay/' + f.pay_orderid, transaction_id: 'T1' })); }); });
    await new Promise(r => fakeBp.listen(0, '127.0.0.1', r));
    await h.start({ TZ: 'UTC', BANKPAY_MEMBER_ID: '10086', BANKPAY_KEY: 'k-ui-test', BANKPAY_BASE: 'http://127.0.0.1:' + fakeBp.address().port });
    web = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0] === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
    await new Promise(r => web.listen(0, '127.0.0.1', r)); br = await chromium.launch();
    const ctx = await br.newContext({ viewport: { width: 384, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'no-preference', locale: ug ? 'en-GB' : 'fr-FR', timezoneId: ug ? 'Africa/Kampala' : 'Africa/Abidjan' });
    await ctx.addInitScript("try{localStorage.setItem('choco_region','" + rk + "')}catch(e){}"); const p = await ctx.newPage(), errs = [], bad = []; let bump = 0, quiet = false;
    p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    p.on('response', r => { if (!quiet && r.status() >= 400 && r.url().startsWith(API)) bad.push(r.status() + ' ' + r.url().slice(API.length)); });
    await p.route(API + '/**', async r => { const q = r.request(), u = q.url().slice(API.length); try { const hd = { ...q.headers() }; delete hd.host; delete hd['content-length']; const x = await fetch(h.base + u, { method: q.method(), headers: hd, body: q.postData() || undefined }); let b = Buffer.from(await x.arrayBuffer());
      if (bump && u.startsWith('/account') && x.status === 200) { try { const j = JSON.parse(b); if (j.account && j.account.walletBalance != null) { j.account.walletBalance += bump; b = Buffer.from(JSON.stringify(j)); } } catch (_) {} }   // "money arrived": only the figure of the real answer moves
      const o = {}; x.headers.forEach((v, k) => { if (!/encoding|length|transfer/.test(k)) o[k] = v; }); o['access-control-allow-origin'] = '*'; await r.fulfill({ status: x.status, headers: o, body: b }); } catch (_) { await r.abort().catch(() => {}); } });
    await p.route(/fonts\.g/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const go = async (nm, prm, ms) => { await p.evaluate(([a, b]) => { try { closeAnnouncement(); } catch (_) {} return uiGo(a, b, { fast: true }); }, [nm, prm || null]); await p.waitForTimeout(ms || 250); };
    await p.goto('http://127.0.0.1:' + web.address().port + '/index.html'); await p.waitForFunction(() => getComputedStyle(document.getElementById('authScreen')).display !== 'none' && typeof showAuthTab === 'function', null, { timeout: 20000 }); await p.waitForTimeout(600);
    // sign up through the form
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('.status-scrim')).display === 'none'), 'no light band over the dark sign-in page');
    await p.evaluate(() => showAuthTab('register')); await p.fill('#regPhone', phone); await p.fill('#regPassword', PW); await p.fill('#regPassword2', PW); if (await p.locator('#regTermsBox').getAttribute('aria-checked') !== 'true') await p.locator('#regTermsBox').click();
    await p.click('#regBtn'); await p.waitForFunction(() => STATE.user && STATE.page === 'home' && getComputedStyle(document.getElementById('app')).display !== 'none', null, { timeout: 15000 }); await p.waitForTimeout(1200);
    const uid = await p.evaluate(() => STATE.user.uid), tok = () => p.evaluate(() => JSON.parse(sessionStorage.getItem('choco_auth_session')).token), acc = async () => (await h.call('GET', '/account', null, await tok())).j.account;
    await h.admin('POST', '/admin/settings/update', { settings: { depositMethod: 'bankpay', minDeposit: 1000 } }, 'ug'); await p.waitForTimeout(300);
    await p.evaluate(() => { try { localStorage.removeItem('choco_pending_card_deposit'); } catch (_) {} return loadSettings(0); });
    await go('deposit', null, 700);
    const note = await p.locator('[data-panel="mm"] .banner-note').first().innerText();
    ok(/BankPay/.test(note) && !/prompt on your phone/.test(note), 'the Deposit page says the member will pay on the BankPay page', note);
    ok(/BankPay/.test(await p.locator('[data-panel="mm"]').innerText()), 'the Pay with row says so too');
    await p.fill('#depAmount', '20000');
    const gone = p.waitForRequest(q => /^http:\/\/127\.0\.0\.1:\d+\/pay\/S/.test(q.url()), { timeout: 8000 }).catch(() => null);
    await p.route(/^http:\/\/127\.0\.0\.1:\d+\/pay\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>BankPay</title>pay here' }));
    await p.click('#depSubmitBtn');
    const req = await gone; ok(!!req, 'Continue sends the member to the BankPay payment page', req && req.url());
    await p.waitForTimeout(400);
    ok(/^http:\/\/127\.0\.0\.1:\d+\/pay\/S/.test(p.url()), 'the browser is on the BankPay page', p.url());
    const st = await ctx.storageState(), o = (st.origins || []).find(x => x.origin === 'http://127.0.0.1:' + web.address().port), key = o && (o.localStorage.find(x => x.name === 'choco_pending_card_deposit') || {}).value; ok(!!key, 'the order is remembered for when the member comes back', key);
    ok(!errs.length, 'no script errors', errs);
  } catch (e) { fails++; console.log('FAIL ' + rk + ' ' + String(e.stack || e).slice(0, 600)); }
  finally { try { br && await br.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} }
  return { n, fails };
}
(async () => { const r = await run('ug'); console.log(r.fails ? 'FAILED ' + r.fails : 'PASS Deposit page with BankPay (' + r.n + ' checks)'); process.exit(r.fails ? 1 : 0); })();
