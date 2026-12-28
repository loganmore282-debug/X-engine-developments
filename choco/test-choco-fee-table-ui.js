'use strict';
// The Withdraw page and the fee table: Uganda shows the row's fee and a Fee rates sheet, Côte d'Ivoire keeps its percentage.
// The page tests with a made-up API passed while the real app blinked, because the real answers carry more (mySpinsToday, a message without a date, a session time by the server's clock).
//   node test-choco-live-run.js          both countries      node test-choco-live-run.js ug | ci
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js');
const ROOT = path.join(__dirname, 'user'), API = 'https://api.choco.example.com', PW = 'Test-pass-77!';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
async function run(rk) {
  const h = harness('feeui' + rk); let br, web, fails = 0, n = 0; const ug = rk === 'ug', phone = ug ? '771234567' : '0748319256';
  const ok = (c, m, x) => { n++; if (!c) { fails++; console.log('FAIL ' + rk + ' ' + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); } };
  try {
    await h.start({ TZ: 'UTC' });
    // Uganda recharges are by Uganda Pay only and the Deposit page is paused until a Merchant ID is saved.
    await h.admin('POST', '/admin/ugpay/save', { kind: 'mtn', accountName: 'TEST ACCOUNT', merchantCode: '52654001' }, 'ug');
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
    await p.evaluate(() => showAuthTab('register')); await p.fill('#regUsername', 'user' + Math.random().toString(36).slice(2, 8)); await p.fill('#regPhone', phone); await p.fill('#regPassword', PW); await p.fill('#regPassword2', PW); if (await p.locator('#regTermsBox').getAttribute('aria-checked') !== 'true') await p.locator('#regTermsBox').click();
    await p.click('#regBtn'); await p.waitForFunction(() => STATE.user && STATE.page === 'home' && getComputedStyle(document.getElementById('app')).display !== 'none', null, { timeout: 15000 }); await p.waitForTimeout(1200);
    const uid = await p.evaluate(() => STATE.user.uid), tok = () => p.evaluate(() => JSON.parse(localStorage.getItem('choco_auth_session')).token), acc = async () => (await h.call('GET', '/account', null, await tok())).j.account;
    await h.admin('POST', '/admin/deposit', { userId: uid, amount: 500000 }, rk); await h.admin('POST', '/admin/wheel/grant-tokens', { userId: uid, count: 3 }, rk);
    // buy, set a PIN, save the payout number
    await go('product', { key: await p.evaluate(() => STATE.products[0].key) }, 500); await p.locator('.sticky-cta button,.sticky-cta a').first().click(); await p.waitForTimeout(500); await p.click('#buyConfirmBtn'); await p.waitForTimeout(1500);
    ok(await p.evaluate(() => STATE.page === 'orders' && document.querySelectorAll('[data-oid]').length === 1), 'the purchase shows on My Orders');
    await p.evaluate(async ug => { await post('/account/withdrawal-pin', { pin: '2468' }); await post('/bank/save', { holder: 'Test Person', network: ug ? 'MTN Mobile Money' : 'Wave', phone: ug ? '0771234567' : '0748319256' }); }, ug);
    await h.admin('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 5000, withdrawMultiple: 0, maxWithdraw: 0, withdrawWindowEnabled: false } }, rk);
    await p.evaluate(() => loadSettings(0)); await go('withdraw', null, 700);
    const fee = async v => { await p.fill('#witAmount', v); await p.waitForTimeout(150); return p.evaluate(() => document.getElementById('wdFee').innerText.replace(/\s+/g, ' ')); };
    if (ug) {
      let t = await fee('50000'); ok(/Service fee/.test(t) && !/%/.test(t) && /9,000/.test(t) && /41,000/.test(t), 'UG: 50,000 shows the 9,000 row fee and 41,000 received', t);
      t = await fee('100000'); ok(/13,000/.test(t) && /87,000/.test(t), 'UG: 100,000 shows 13,000 and 87,000', t);
      t = await fee('4000'); ok(/—/.test(t), 'UG: an amount outside the table shows a dash', t);
      ok(await p.evaluate(() => !!document.querySelector('.fee-link')), 'UG: there is a Fee rates link');
      { const ht = await p.evaluate(() => [...document.querySelectorAll('.help-txt')].map(e => e.innerText).join(' | ')); ok(/Minimum\s+UGX\s*5,000/.test(ht) && /maximum\s+UGX\s*5,000,000/.test(ht), 'UG: the hint states the table minimum and maximum', ht); }
      { const q = await p.$$eval('.quick-amts [data-amt]', b => b.map(x => Number(x.dataset.amt))); ok(JSON.stringify(q) === JSON.stringify([5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000]), 'UG: quick amounts go from 5,000 to 2,000,000', q); }
      await p.click('.quick-amts [data-amt="50000"]'); ok(await p.inputValue('#witAmount') === '50,000' && await p.$$eval('.quick-amts .on', b => b.map(x => x.dataset.amt).join()) === '50000', 'UG: a quick amount fills the box and lights up');
      await p.fill('#witAmount', '60000'); ok(await p.locator('.quick-amts .on').count() === 0, 'UG: typing another amount turns it off');
      await p.fill('#witAmount', '6000000'); await p.click('#witSubmitBtn'); await p.waitForTimeout(400); ok(await p.locator('#pinSheet').count() === 0, 'UG: more than the balance never reaches the PIN');
      await p.fill('#witAmount', '50000'); await p.click('.fee-link'); await p.waitForTimeout(500);
      ok(/45,001/.test(await p.locator('#feeRates .fr-r.on').innerText()) && /41,000/.test(await p.locator('#feeRates .fr-sum').innerText()), 'UG: the row of the typed amount is marked, with what the member receives');
      { const b = await p.evaluate(() => { const e = document.querySelector('#feeRates .btn').getBoundingClientRect(); return [e.bottom, innerHeight]; }); ok(b[0] <= b[1], 'UG: the sheet fits on the screen', b); }
      ok(await p.locator('#feeRates .fr-r').count() === 12, 'UG: the Fee rates sheet lists the 12 rows', await p.locator('#feeRates .fr-r').count());
      ok(/2,000/.test(await p.locator('#feeRates .fr-r').first().innerText()) && /5,000/.test(await p.locator('#feeRates .fr-r').first().innerText()), 'UG: the first row is 5,000 to 7,500 with fee 2,000');
      await p.evaluate(() => uiCloseSheets(true)); await p.waitForTimeout(400);
      await p.fill('#witAmount', '4000'); await p.click('#witSubmitBtn'); await p.waitForTimeout(400); ok(await p.locator('#pinSheet').count() === 0, 'UG: an amount outside the table never reaches the PIN');
      await go('deposit', null, 700); { const q = await p.$$eval('[data-panel="mm"] [data-amt]', b => b.map(x => Number(x.dataset.amt))); ok(q.length === 9 && q[0] === 15000 && q[8] === 1000000, 'UG: recharge quick amounts go from 15,000 to 1,000,000', q); }
    } else {
      const t = await fee('10000'); ok(/%/.test(t), 'CI: the percentage is shown', t); ok(!(await p.evaluate(() => !!document.querySelector('.fee-link'))), 'CI: no Fee rates link');
    }
    await p.waitForTimeout(200); ok(!errs.length, 'no script errors', errs);
  } catch (e) { fails++; console.log('FAIL ' + rk + ' ' + String(e.stack || e).slice(0, 600)); }
  finally { try { br && await br.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} }
  return { n, fails };
}
(async () => { const l = process.argv[2] ? [process.argv[2]] : ['ug', 'ci']; const r = await Promise.all(l.map(run)); const f = r.reduce((a, x) => a + x.fails, 0); console.log(f ? 'FAILED ' + f : 'PASS withdrawal fee table on the Withdraw page (' + l.join(' + ') + '): ' + r.reduce((a, x) => a + x.n, 0) + ' checks'); process.exit(f ? 1 : 0); })();
