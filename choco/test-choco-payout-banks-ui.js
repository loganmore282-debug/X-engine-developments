'use strict';
// Payout account page: Uganda members can pick a bank from BankPay's list (search, save, use, withdraw); Côte d'Ivoire has none.
// The page tests with a made-up API passed while the real app blinked, because the real answers carry more (mySpinsToday, a message without a date, a session time by the server's clock).
//   node test-choco-live-run.js          both countries      node test-choco-live-run.js ug | ci
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js');
const ROOT = path.join(__dirname, 'user'), API = 'https://api.choco.example.com', PW = 'Test-pass-77!';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
async function run(rk) {
  const h = harness('banksui' + rk); let br, web, fails = 0, n = 0; const ug = rk === 'ug', phone = ug ? '771234567' : '0748319256';
  const ok = (c, m, x) => { n++; if (!c) { fails++; console.log('FAIL ' + rk + ' ' + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); } };
  try {
    await h.start({ TZ: 'UTC', BANKPAY_MEMBER_ID: '10086', BANKPAY_KEY: 'k', BANKPAY_BASE: 'http://127.0.0.1:9' });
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
    await h.admin('POST', '/admin/settings/update', { settings: Object.assign({ requireInvestToWithdraw: false, minWithdraw: 5000, withdrawMultiple: 0, maxWithdraw: 0, withdrawWindowEnabled: false }, ug ? { depositMethod: 'bankpay', withdrawMethod: 'follow' } : {}) }, rk);
    await p.evaluate(async () => { await post('/account/withdrawal-pin', { pin: '2468' }); await loadSettings(0); }); await go('bank', null, 700);
    const shot = async nm => { if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/' + rk + '-' + nm + '.png' }); };
    const cards = () => p.$$eval('[data-acct]', l => l.map(e => e.querySelector('.t').innerText.trim() + (e.classList.contains('on') ? '*' : '')));
    if (ug) {
      ok((await p.$$eval('[data-radio] .t', e => e.map(x => x.innerText))).join() === 'MTN Mobile Money,Airtel Money,Bank account', 'MTN, Airtel and Bank account are offered'); await shot('1-start');
      await p.fill('#walPhone', '0771234567'); await p.fill('#walHolder', 'Test Person'); await p.click('#walSaveBtn'); await p.waitForTimeout(1200); await go('bank', null, 600);
      await p.fill('#walHolder', 'Jane Bank'); await p.click('[data-radio] .radio-card:nth-child(3)'); await p.waitForTimeout(300);
      ok(await p.locator('#walPhone').count() === 0 && await p.locator('#walAcct').count() === 1 && await p.inputValue('#walHolder') === 'Jane Bank', 'Bank account shows the bank fields and keeps the typed name');
      await p.fill('#walAcct', '9030 0012-34567'); ok(await p.inputValue('#walAcct') === '9030001234567', 'spaces and dashes are removed'); await shot('2-bank');
      await p.click('#walSaveBtn'); await p.waitForTimeout(600); ok(await p.locator('#bankSheet').count() === 1, 'saving without a bank opens the list');
      ok(await p.locator('#bankList .bk-r').count() === 29, 'the list has 29 banks'); await shot('3-list');
      { const z = await p.evaluate(() => { const s = document.querySelector('#bankSheet').getBoundingClientRect(), l = document.getElementById('bankList'); return [s.top >= 0, s.bottom <= innerHeight + 1, l.scrollHeight > l.clientHeight, document.documentElement.scrollWidth <= innerWidth]; }); ok(z.every(Boolean), 'the sheet fits and the list scrolls', z); }
      await p.fill('#bankQ', 'zzz'); ok(/No bank matches/.test(await p.innerText('#bankList')), 'an unknown name says so'); await p.fill('#bankQ', 'stan'); await p.waitForTimeout(150); ok(await p.locator('#bankList .bk-r').count() === 2, 'searching stan leaves two'); await shot('4-search');
      await p.click('[data-bank="Stanbic Bank Uganda"]'); await p.waitForTimeout(600);
      ok(/Stanbic Bank Uganda/.test(await p.innerText('#bankPick')) && await p.inputValue('#walAcct') === '9030001234567' && await p.inputValue('#walHolder') === 'Jane Bank' && await p.locator('.sheet.show').count() === 0, 'the picked bank shows, what was typed stays'); await shot('5-picked');
      await p.click('#walSaveBtn'); await p.waitForTimeout(1200); await go('bank', null, 600);
      ok((await cards()).sort().join('|') === ['MTN Mobile Money', 'Stanbic Bank Uganda DEFAULT*'].sort().join('|') || (await cards()).filter(x => /\*$/.test(x)).every(x => /Stanbic/.test(x)) && (await cards()).length === 2, 'the new bank account is the one in use', await cards()); await shot('6-saved');
      await go('withdraw', null, 700); ok(/Stanbic Bank Uganda/.test(await p.innerText('.scr, #uiHost, body')), 'Withdraw shows the bank'); await shot('7-withdraw');
      await go('bank', null, 500); await p.locator('[data-acct]', { hasText: 'MTN' }).click(); await p.waitForTimeout(300); ok((await cards()).filter(x => /\*$/.test(x)).join().startsWith('MTN'), 'tapping a saved account uses it', await cards());
      await p.locator('[data-acct]', { hasText: 'Stanbic' }).click(); await p.waitForTimeout(200); await go('withdraw', null, 700); await p.fill('#witAmount', '50000'); await p.click('#witSubmitBtn'); await p.waitForSelector('#pinSheet'); await p.waitForTimeout(400);
      for (const k of '2468') await p.click('#pinSheet [data-key="' + k + '"]'); await p.waitForTimeout(1500);
      const l = (await h.admin('POST', '/admin/withdrawals/list', {}, 'ug')).j.withdrawals[0] || {}; ok(l.network === 'Stanbic Bank Uganda' && l.phone === '9030001234567' && l.holder === 'Jane Bank' && l.status === 'pending', 'the withdrawal reaches admin with bank, account and name', l);
      await p.evaluate(() => { if (typeof setLang === 'function') setLang('fr'); }); await go('bank', null, 700); await p.click('[data-radio] .radio-card:nth-child(3)').catch(() => {}); await p.waitForTimeout(400); await shot('8-fr');
    } else {
      ok(await p.locator('[data-radio]').count() === 0 && !/Bank account|Compte bancaire/.test(await p.innerText('body')), 'CI: no bank choice');
    }
    await p.waitForTimeout(200); ok(!errs.length, 'no script errors', errs);
  } catch (e) { fails++; console.log('FAIL ' + rk + ' ' + String(e.stack || e).slice(0, 600)); }
  finally { try { br && await br.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} }
  return { n, fails };
}
(async () => { const l = process.argv[2] ? [process.argv[2]] : ['ug', 'ci']; const r = await Promise.all(l.map(run)); const f = r.reduce((a, x) => a + x.fails, 0); console.log(f ? 'FAILED ' + f : 'PASS payout banks (' + l.join(' + ') + '): ' + r.reduce((a, x) => a + x.n, 0) + ' checks'); process.exit(f ? 1 : 0); })();
