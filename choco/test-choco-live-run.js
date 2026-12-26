'use strict';
// LIVE RUN: the real server.js and the real built app (user/) in a phone-size browser. NOTHING is stubbed, every request reaches the real server.
// The page tests with a made-up API passed while the real app blinked, because the real answers carry more (mySpinsToday, a message without a date, a session time by the server's clock).
//   node test-choco-live-run.js          both countries      node test-choco-live-run.js ug | ci
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js');
const ROOT = path.join(__dirname, 'user'), API = 'https://api.choco.example.com', PW = 'Test-pass-77!';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
async function run(rk) {
  const h = harness('liverun' + rk); let br, web, fails = 0, n = 0; const ug = rk === 'ug', phone = ug ? '771234567' : '0748319256';
  const ok = (c, m, x) => { n++; if (!c) { fails++; console.log('FAIL ' + rk + ' ' + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); } };
  try {
    await h.start({ TZ: 'UTC' });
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
    // MONEY ARRIVES on every page: nothing may fade, no picture may be thrown away
    const pages = ['home', 'shop', 'orders', 'rewards', 'spin', 'team', 'profile', 'vip', 'points', 'checkin', 'giftcode', 'redeem', 'deposit', 'withdraw', 'transactions', 'notifications', 'settings', 'salary'];
    await p.evaluate(() => { window.meter = () => { const host = document.getElementById('pageHost'), old = new Set(host.querySelectorAll('img')); let mn = 1, on = true; const f = () => { if (!on) return; host.querySelectorAll('.screen>*,.topbar,.head-light,.head-dark,.p-head').forEach(e => { const b = e.getBoundingClientRect(); if (b.height && b.top < innerHeight) mn = Math.min(mn, +getComputedStyle(e).opacity); }); requestAnimationFrame(f); }; f(); return () => { on = false; return { min: mn, lost: [...host.querySelectorAll('img')].filter(i => !old.has(i)).length }; }; }; });
    for (const nm of pages) {
      await go(nm, null, 450); await p.evaluate(() => { window.stopM = meter(); }); bump += 1000; await p.waitForFunction(b => true, bump); const want = (await acc()).walletBalance + bump;
      await p.waitForFunction(w => STATE.account && STATE.account.walletBalance === w, want, { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(250);
      const r = await p.evaluate(() => stopM()); ok(await p.evaluate(w => STATE.account.walletBalance === w, want), nm + ': the new balance arrived by itself'); ok(r.min > .95, nm + ': the page does not blink when money arrives', r); ok(r.lost <= 1, nm + ': its pictures stay', r);
      const t = await p.evaluate(() => document.getElementById('pageHost').innerText); ok(!/undefined|NaN|\[object|\d{5}(d|j)\b/.test(t), nm + ': no broken text'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), nm + ': fits the screen');
      if (!ug) { const en = t.match(/\b(Joined|Default|Bought|Welcome gift|Withdrawal|Yesterday|Tomorrow|No finished|Nothing here|exchanged for)\b/); ok(!en, nm + ': French', en && en[0]); }
    }
    if (!ug) { await go('checkin'); ok((await p.locator('.cal .h').allInnerTexts()).join('') === 'LMMJVSD', 'French weekdays', await p.locator('.cal .h').allInnerTexts()); }
    await go('order', { id: await p.evaluate(() => STATE.orders.all.orders[0].id) }, 600); ok(await p.evaluate(() => { const o = STATE.orders.all.orders[0], t = document.getElementById('pageHost').innerText; return uiToMs(o.nextPayoutAt) > uiNow() && t.includes(uiDateTime(o.nextPayoutAt)) && uiDateShort(o.nextPayoutAt) !== uiDateShort(uiNow()) && !/Tomorrow|Demain/.test(t); }), 'the next payout shows its date and time, and it is not today');
    // opening a page never leaves a blank gap
    bump = 0; await p.evaluate(() => { window.G = { blank: 0 }; const f = () => { const h = document.getElementById('pageHost'); if (!document.body.classList.contains('skel') && [...h.querySelectorAll('.screen>*')].some(e => +getComputedStyle(e).opacity < .9)) G.blank++; if (!G.end) requestAnimationFrame(f); }; f(); });
    for (const nm of ['shop', 'profile', 'transactions']) { await p.evaluate(x => uiGo(x), nm); await p.waitForTimeout(700); } ok(await p.evaluate(() => { G.end = 1; return G.blank === 0; }), 'no blank frames between pages');
    // a PIN the member has set is asked for, though the admin switch is off
    await go('withdraw', null, 500); await p.fill('#witAmount', ug ? '50000' : '10000'); await p.click('#witSubmitBtn'); await p.waitForTimeout(500); ok(await p.locator('#pinSheet').count() === 1, 'the withdrawal asks for the PIN'); const b0 = (await acc()).walletBalance; for (const k of '2468') await p.locator('.sheet .keypad button', { hasText: k }).first().click(); await p.waitForTimeout(1500); ok((await acc()).walletBalance < b0, 'and goes through with it');
    // THE DRAW, by the server's own clock (the phone's clock stays behind: it must still be able to sign in)
    quiet = true; const off = ug ? 3 : 0, d = new Date(Date.now() + off * 36e5); let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 19, 5) - off * 36e5; if (t - Date.now() < 864e5 + 6e5) t += 864e5; t += 7 * 864e5;   /* a login unused for a week ends */ const dayNo = Math.floor((t - Date.now()) / 864e5); await h.setNow(t);   // a product bought after 19:05 local is not yet a full day old at tomorrow's 19:05, so the test then looks one day further
    await p.evaluate(() => { uiDialog({ title: 'Open', text: 'x' }); }); await p.waitForFunction(() => getComputedStyle(document.getElementById('authScreen')).display !== 'none', null, { timeout: 15000 }); await p.waitForTimeout(700);
    ok(await p.evaluate(() => !UI.dialog && !document.querySelector('.dialog.show,.dlg.show')), 'an open popup does not stay on top of the sign-in page');
    await p.fill('#loginPhone', phone); await p.fill('#loginPassword', PW); await p.click('#loginBtn'); await p.waitForTimeout(4000); ok(await p.evaluate(() => !!STATE.user && getComputedStyle(document.getElementById('app')).display !== 'none'), 'a phone whose clock is hours wrong can sign in and STAYS signed in'); quiet = false;
    await go('orders', null, 700); ok(new RegExp('(Day|Jour) ' + dayNo + '\\/365').test(await p.innerText('#pageHost')), 'a week later the order counts as day ' + dayNo);
    await h.admin('POST', '/admin/wheel/grant-tokens', { userId: uid, count: 2 }, rk); await go('spin', null, 900); await p.evaluate(() => { document.getElementById('wheelRot').dataset.m = '1'; wheelSpin(); }); const ang = new Set(); for (let i = 0; i < 12; i++) { await p.waitForTimeout(420); ang.add(await p.evaluate(() => getComputedStyle(document.getElementById('wheelRot')).transform)); }
    await p.waitForSelector('#winSheet', { timeout: 6000 }).catch(() => {}); ok(ang.size > 7, 'the wheel turns all the way', ang.size); ok(await p.locator('#winSheet').count() === 1, 'the result opens'); ok(await p.evaluate(() => !!document.querySelector('#wheelRot[data-m="1"]')), 'the page is not rebuilt during the spin');
    await p.locator('#winSheet [data-close]').first().click().catch(() => {}); await p.waitForTimeout(2600); ok(await p.evaluate(() => !!document.querySelector('#wheelRot[data-m="1"]')), 'nor after it');
    ok(!errs.length, 'no script errors', errs); ok(!bad.length, 'no refused requests', bad);
  } catch (e) { fails++; console.log('FAIL ' + rk + ' ' + String(e.stack || e).slice(0, 600)); }
  finally { try { br && await br.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} }
  return { n, fails };
}
(async () => { const l = process.argv[2] ? [process.argv[2]] : ['ug', 'ci']; const r = await Promise.all(l.map(run)); const f = r.reduce((a, x) => a + x.fails, 0); console.log(f ? 'FAILED ' + f : 'PASS live run on the real server (' + l.join(' + ') + '): ' + r.reduce((a, x) => a + x.n, 0) + ' checks'); process.exit(f ? 1 : 0); })();
