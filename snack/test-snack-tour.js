'use strict';
// The guided tutorial (coach marks), from the owner's screen recording: each tab page opens its own tour ONCE after it has settled (never while the welcome dialog is up),
// NEXT shrinks the lit box and opens the next, SKIP ends it, a tab tap stops it, the admin switch turns it off, and it speaks French. The real server + the built app in a phone-sized browser.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-ui-')), BACK = 4500 + Math.floor(Math.random() * 180), FRONT = 4700 + Math.floor(Math.random() * 190), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const env = Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '1' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 200) : ''); } };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); await ctx.addInitScript(() => { try { localStorage.setItem('snTourForce', '1'); localStorage.setItem('snTour_auth_otp', '1'); } catch (_) {} });   // (the Create Account tour has its own test, test-snack-tour-auth.js)
    // a sampler: when did the tutorial layer, the welcome dialog and its closing first show up? (the tour must come AFTER the dialog was shown and closed)
    await ctx.addInitScript(() => { window.__tl = { tour: 0, annUp: 0, annGone: 0 }; setInterval(() => { const n = Date.now(), a = document.getElementById('annBg'), up = !!(a && a.classList.contains('show')); if (up && !window.__tl.annUp) window.__tl.annUp = n; if (!up && window.__tl.annUp && !window.__tl.annGone) window.__tl.annGone = n; if (document.getElementById('snTour') && !window.__tl.tour) window.__tl.tour = n; }, 25); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const text = () => p.evaluate(() => document.body.innerText);
    const has = async (re, m) => { const t = await text(); ok(re.test(t), m, t.slice(0, 160)); };
    const go = async fn => { await p.evaluate(fn => { (0, eval)(fn); }, fn); await sleep(1100); await p.evaluate(() => { try { if (document.getElementById('annBg').classList.contains('show')) closeAnnouncement(); } catch (e) {} }); };   // the welcome dialog now opens on every return to Home: close it so it never covers what the next check clicks
    // an admin sets up the catalogue: vip-1 open, vip-2 coming soon
    const A = (pth, bd) => fetch(base + pth, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(bd || {}) }).then(r => r.json()).catch(() => ({}));
    await A('/admin/products/save', { products: [{ key: 'vip1', name: 'vip-1', price: 780, cycle: 30, multiplier: 5.384615384615385, buyLimit: 3, order: 0, vip: 1 }, { key: 'vip2', name: 'vip-2', price: 1980, cycle: 40, multiplier: 3, buyLimit: 3, order: 1, vip: 2, comingSoon: true }] });
    await A('/admin/settings/update', { settings: { telegramGroup: 'https://t.me/snackgroup' } });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500);
    await has(/Login/i, 'the login page shows');
    // Create Account: the OTP button fills the box and the right code lets the account be made
    await p.evaluate(() => showAuthTab('register')); await sleep(400);
    await has(/Create Account/, 'Create Account page'); ok(await p.$('#regOtp') && await p.$('#regOtpBtn'), 'an OTP box and an OTP button');
    await p.fill('#regPhone', '611223344'); await p.fill('#regPassword', 'secret12'); await p.fill('#regPassword2', 'secret12'); await p.fill('#regReferral', 'ABCDEF');
    const otpResp = p.waitForResponse(r => /\/auth\/otp/.test(r.url())); await p.click('#regOtpBtn'); const otpJ = await (await otpResp).json(); await sleep(900);
    const otp = otpJ.code; ok(/^\d{5}$/.test(otp), 'the server issued a 5-digit code', otp);
    ok((await p.inputValue('#regOtp')) === '', 'tapping OTP does NOT fill the box (the member types it)');
    ok(await p.$('#regOtpBtn img'), 'the OTP button shows the code as a small picture');
    await p.fill('#regOtp', otp === '00000' ? '11111' : '00000'); await p.click('#regBtn');
    ok(await p.waitForFunction(() => /Incorrect OTP/.test((document.getElementById('snToast') || {}).textContent || ''), null, { timeout: 6000 }).then(() => true, () => false), 'a wrong OTP says Incorrect OTP, please retry');
    // sign up a member directly for the rest (a fresh OTP), then log in through the page
    const ot = await (await fetch(base + '/auth/otp')).json();
    const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '669968158', password: 'secret12', otpId: ot.id, otp: ot.code }) })).json();
    await fetch(base + '/register', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + su.token }, body: JSON.stringify({ referralCode: '', pin: '123456', phone: '669968158' }) });
    await p.evaluate(() => showAuthTab('login')); await p.fill('#loginPhone', '669968158'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500);
    // the welcome popup: white card, red X, the owner's lines, Join group
    ok((await p.evaluate(() => { const e = document.querySelector('#annSheet .sn-pop-t'); return e ? e.textContent.trim() : ''; })) === 'Snack', 'the welcome popup shows its title (the app name only)'); ok(await p.evaluate(() => !!document.querySelector('#annSheet .sn-pop-t .sn-hl img.sn-hat')), 'the welcome title wears the Santa hat on its first letter'); await has(/^(?![\s\S]*Welcome to Snack)/, 'the welcome popup has no "Welcome to" in its title'); await has(/Your daily earnings are added at midnight and credited when your product matures/, 'the welcome popup lists the owner\'s lines');
    ok(await p.$('.sn-popx') && await p.$('.sn-pop-img'), 'the welcome popup has the red X and a picture');

    const tour = () => p.evaluate(() => { const t = document.getElementById('snTour'); if (!t) return null; const h = t.querySelector('.tr-h').getBoundingClientRect(); return { title: t.querySelector('.tr-ti').textContent, text: t.querySelector('.tr-tx').textContent, sk: t.querySelector('.tr-sk').textContent, nx: t.querySelector('.tr-nx').textContent, hl: h.left, ht: h.top, hw: h.width, hh: h.height }; });
    const waitTour = async (ms, want) => { for (let i = 0; i < ms / 250; i++) { const t = await tour(); if (t && (!want || t.title === want)) return t; await sleep(250); } return null; };
    const covers = async (sel, t) => p.evaluate(({ sel, t }) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; return cx > t.hl - 1 && cx < t.hl + t.hw + 1 && cy > t.ht - 1 && cy < t.ht + t.hh + 1; }, { sel, t });
    const snap = async n => { if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '-' + n + '.png' }); };
    const seenFlag = k => p.evaluate(k => localStorage.getItem('snTour_page_' + k), '' + k);
    const gone = async () => { await sleep(1000); return p.evaluate(() => !document.getElementById('snTour')); };
    // the welcome dialog is up: the tour waits for it
    await sleep(2200);
    ok(await p.evaluate(() => document.getElementById('annBg').classList.contains('show')), 'the welcome dialog is up');
    ok(!(await tour()), 'no tour while the welcome dialog is up');
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    // HOME: Messages -> Language -> News and offers -> the four round actions -> products -> chest -> the five tabs (every step is checked in test-snack-tour-all.js)
    let t = await waitTour(6000, 'Messages'); ok(t, 'the home tour opens by itself once the dialog is closed');
    await sleep(800);   // the sampler ticks every 25 ms and the words fade in
    { const L = await p.evaluate(() => window.__tl); ok(L.annUp > 0 && L.tour > 0, 'both the dialog and the tour were seen', L); ok(L.tour >= L.annGone && L.annGone > 0, 'the tour started only AFTER the welcome dialog was closed (' + (L.tour - L.annGone) + ' ms later)', L); ok(L.tour - L.annGone >= 500, 'and not in the same instant: a short breath after the close', L); }
    if (t) {
      await snap('home-1'); ok(/messages to you/.test(t.text) && t.sk === 'Skip' && t.nx === 'Next', 'first step: title, line, SKIP and NEXT: ' + t.text.slice(0, 40));
      ok(await covers('.sn-mail', t), 'the lit box is the messages button');
      ok(await p.evaluate(() => { const e = document.querySelector('#snTour .tr-t'); return getComputedStyle(e).opacity > 0.9; }), 'the words are shown');
      ok(await p.evaluate(() => { const c = document.querySelector('.sn-buy').getBoundingClientRect(), e = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2); return !!e && !!e.closest('#snTour'); }), 'a tap anywhere else lands on the dark, not on the page under it'); }
    await p.click('#snTour .tr-nx'); await sleep(290);
    ok((await tour()).hw < 40, 'NEXT shrinks the lit box to a dot first'); await sleep(900);
    await snap('home-2'); t = await tour(); ok(t && t.title === 'Language' && await covers('.sn-en', t), 'second step lights the language button: ' + (t && t.title));
    for (let i = 0; i < 12; i++) { await p.click("#snTour .tr-nx"); await sleep(1000); }   // News, Recharge, Withdraw, Channel, Service, Products, Buy now, Chest, Income, Share, Team, My
    await snap('home-3'); t = await tour(); ok(t && t.title === 'My' && await covers('.navitem[data-nav="account"]', t), 'the last step lights the My tab: ' + (t && t.title));
    ok(await p.evaluate(() => document.querySelector('#snTour .tr-t').getBoundingClientRect().bottom < document.querySelector('#snTour .tr-bt').getBoundingClientRect().top), 'the words sit above the buttons');
    await p.click('#snTour .tr-nx'); await sleep(250);
    ok(await p.evaluate(() => { const l = document.getElementById('snTour'); return !l || l.classList.contains('out') || getComputedStyle(l).opacity < 0.9; }), 'after the last NEXT the dark starts to lift away'); ok(await gone(), 'and it is gone');
    ok((await seenFlag('home')) === '1', 'the home tour is remembered (shown once)');
    await p.evaluate(() => showPage('assets')); await sleep(300); await p.evaluate(() => showPage('home')); await sleep(3200);
    ok(!(await tour()), 'back on Home: no second tour (once only)');
    // INCOME: SKIP ends the tour
    await p.evaluate(() => showPage('assets')); t = await waitTour(6000, 'Next settlement'); await snap('assets-1'); ok(t && await covers('.sn-st', t), 'Income opens its tour: the next settlement');
    await sleep(600); await p.click('#snTour .tr-sk'); ok(await gone(), 'SKIP ends the tour'); ok((await seenFlag('assets')) === '1', 'and it is remembered');
    // SHARE / TEAM / MY
    for (const [pg, first, sel] of [['promo', 'Your invite link', '.sn-cp'], ['network', 'Invest', '.sn-t3 > div'], ['account', 'Your ID', '.sn-id']]) {
      await p.evaluate(g => showPage(g), pg); t = await waitTour(6000, first); await snap(pg + '-1'); ok(t && await covers(sel, t), pg + ' opens its tour: ' + first); await p.click('#snTour .tr-sk'); await gone(); }
    // a tab tap stops a running tour
    await p.evaluate(() => { ['home', 'assets', 'promo', 'network', 'account'].forEach(k => localStorage.removeItem('snTour_page_' + k)); });
    await p.evaluate(() => showPage('network')); t = await waitTour(6000, 'Invest'); ok(t, 'a tour is running again (flags cleared)');
    await p.evaluate(() => showPage('account')); await sleep(300); ok(await p.evaluate(() => !document.getElementById('snTour')), 'changing tab stops the running tour at once');
    // the admin switch turns it off for everyone
    await A('/admin/settings/update', { settings: { tutorialOn: false } });
    ok((await (await fetch(base + '/public/settings')).json()).settings.tutorialOn === false, 'the app is told the tutorial is off');
    await p.evaluate(() => { ['home', 'assets', 'promo', 'network', 'account'].forEach(k => localStorage.removeItem('snTour_page_' + k)); });
    await p.reload(); await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500); await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    await p.evaluate(() => showPage('network')); await sleep(3500); ok(!(await tour()), 'with the switch off, no tour shows');
    // French (the Cameroon app)
    await A('/admin/settings/update', { settings: { tutorialOn: true } });
    await p.evaluate(() => { try { localStorage.setItem('snack_lang', 'fr'); } catch (_) {} });
    await p.reload(); await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500); await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    await p.evaluate(() => showPage('network')); t = await waitTour(7000);
    await snap('fr-team'); ok(t && t.title === 'Investissement' && t.sk === 'Passer' && t.nx === 'Suivant', 'in French the tour speaks French: ' + JSON.stringify(t && { t: t.title, sk: t.sk, nx: t.nx }));
    ok(t && !/\b(team|invested|recharged)\b/i.test(t.text), 'no English left in the French words: ' + (t && t.text));
    ok(!errs.length, 'no page errors', errs);
    console.log('snack tour: ' + checks + ' checks' + (fails ? ', ' + fails + ' FAILED' : ' passed')); if (fails) process.exitCode = 1;
  } finally { await b.close(); child.kill(); front.close(); }
})().catch(e => { console.error(e); try { child.kill(); } catch (_) {} process.exit(1); });
