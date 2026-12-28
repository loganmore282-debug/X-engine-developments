// Checks the architecture work against the REAL backend (mock server, MOCK_METAAPI=1) and the built site:
//   instant paint from the saved cache, error screen with "Try again", offline banner, 429 on /config and /me for a signed-in user,
//   swipe between tabs, per-tab scroll restoration, lazy chunks (the QR library is not in the first download), idle sign-out (shortened with window.__TB_TEST),
//   the cache wiped on sign-out, reconnect refresh, and the service worker (registered by overriding navigator.webdriver, which the app normally respects).
// NOT testable here: the real nginx headers (CSP header, HSTS, ...). The CSP <meta> tag IS active in the built page, so a blocked script/font/connection shows up as a console error below.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011';
fs.mkdirSync('e2e-shots/arch', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body, token) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
(async () => {
  const problems = []; const fail = (m) => { problems.push(m); console.error('  FAIL: ' + m); };
  const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = adm.json.token || adm.json.adminToken;
  const mk = async (name, { plan = true, link = false } = {}) => {
    const phone = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
    const reg = await post('/auth/register', { name, phone, password: 'study2026!', acceptRisk: true });
    const users = await post('/admin/users/list', { q: name.split(' ')[0] }, A); const uid = (users.json.users || []).find((u) => u.phone && phone.endsWith(String(u.phone).slice(-9))).id;
    if (plan) await post('/admin/users/give-days', { id: uid, days: 365 }, A);
    if (link) { const r = await post('/broker/connect', { login: String(10000000 + Math.floor(Math.random() * 89999999)), server: 'Exness-MT5Real8', password: 'RealPw#77', platform: 'mt5' }, reg.json.token); if (r.status !== 200) fail('could not link ' + name + ': ' + r.status); }
    return { token: reg.json.token, uid, phone };
  };
  const browser = await chromium.launch();
  const open = async (token, { vp = { width: 390, height: 844 }, mobile = true, init, webdriver = true, tolerate = [] } = {}) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
    if (token) await ctx.addInitScript((t) => { try { if (!sessionStorage.getItem('tb_seeded')) { localStorage.setItem('tb_token', t); sessionStorage.setItem('tb_seeded', '1'); } } catch (e) {} }, token);
    if (init) await ctx.addInitScript(init);
    if (!webdriver) await ctx.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => fail('page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text()) && !tolerate.some((x) => m.text().includes(x))) fail('console error: ' + m.text()); });
    return { ctx, page };
  };
  const activeTab = async (page) => (await page.locator('.tabs .tab.now .tab-l').innerText()).trim();
  const shot = (page, n) => page.screenshot({ path: `e2e-shots/arch/${n}.png` });

  // ---------- 1. instant paint from the saved cache, and the cache is wiped on sign-out
  console.log('1. instant paint');
  const u1 = await mk('Cache Tester', { link: true });
  let { ctx, page } = await open(u1.token);
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.x-hero', { timeout: 15000 }); await page.waitForTimeout(1200);   // the cache is written 250 ms after each answer
  if (!(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('tb_q:u'))))) fail('answers should be saved per user in localStorage');
  const slowAll = async (delay) => page.route((u) => u.href.startsWith(API) && !u.pathname.startsWith('/live'), async (r) => { await sleep(delay); r.continue().catch(() => {}); });
  await slowAll(4000);
  const t0 = Date.now(); await page.reload(); await page.waitForSelector('.x-hero', { timeout: 2500 }).catch(() => fail('a reload should show the Home hero from the saved cache before the (4 s delayed) network answers'));
  const dt = Date.now() - t0; if (dt > 2500) fail('instant paint took ' + dt + ' ms'); console.log('   hero visible after', dt, 'ms with every API call delayed by 4000 ms');
  await shot(page, 'instant-paint'); await page.unroute((u) => true).catch(() => {}); await page.waitForTimeout(4500);
  if (!(await page.locator('.x-hero').count())) fail('the hero should still be there after the network answered');
  await page.click('.tabs .tab:has-text("Account")'); await page.waitForSelector('.me-card'); await page.click('button:has-text("Log out")'); await page.waitForSelector('.auth');
  const left = await page.evaluate(() => ({ q: Object.keys(localStorage).filter((k) => k.startsWith('tb_q:u')), uid: localStorage.getItem('tb_uid'), tok: localStorage.getItem('tb_token') }));
  if (left.q.length || left.uid || left.tok) fail('sign-out must wipe the per-user cache, the user id and the token: ' + JSON.stringify({ q: left.q.length, uid: !!left.uid, tok: !!left.tok }));
  await ctx.close();

  // ---------- 2. error screen
  console.log('2. error boundary');
  const u2 = await mk('Crash Tester');
  ({ ctx, page } = await open(u2.token, { init: () => { window.__TB_TEST = { crash: 'bot' }; } }));
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.tabs');
  await page.click('.tabs .tab:has-text("Bot")'); await page.waitForSelector('.eb button:has-text("Try again")', { timeout: 6000 }).catch(() => fail('a page that throws should show a Try again card'));
  await shot(page, 'error-card');
  if (!(await page.locator('.tabs').isVisible()) || await page.locator('header.top').isVisible()) fail('the tab bar must survive a page crash');
  await page.evaluate(() => { window.__TB_TEST.crash = null; }); await page.click('.eb button:has-text("Try again")');
  await page.waitForSelector('text=Locked', { timeout: 6000 }).catch(() => fail('Try again should draw the page again'));
  await page.click('.tabs .tab:has-text("Home")'); await page.waitForSelector('.stepper');
  await ctx.close();

  // ---------- 3. offline banner, reconnect refresh, and the live line
  console.log('3. offline banner + reconnect');
  const u3 = await mk('Offline Tester', { link: true });
  ({ ctx, page } = await open(u3.token, { tolerate: ['net::ERR'] }));
  let overviewCalls = 0; page.on('request', (r) => { if (r.url().includes('/broker/overview')) overviewCalls++; });
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.x-hero'); await page.waitForSelector('[data-live=on]', { timeout: 8000 }).catch(() => fail('the live line should be green once connected'));
  await ctx.setOffline(true); await page.waitForSelector('.conn-offline', { timeout: 6000 }).catch(() => fail('going offline should show the offline banner'));
  if (!(await page.locator('.x-hero').count())) fail('the page must keep showing saved data while offline');
  await page.waitForSelector('[data-live=off]', { timeout: 8000 }).catch(() => fail('the live line should go grey when the line drops'));
  await shot(page, 'offline');
  const before = overviewCalls; await ctx.setOffline(false);
  await page.waitForSelector('.conn-offline', { state: 'detached', timeout: 8000 }).catch(() => fail('the offline banner should go away when the connection is back'));
  await page.waitForSelector('[data-live=on]', { timeout: 20000 }).catch(() => fail('the live line should come back'));
  await page.waitForTimeout(1500); if (overviewCalls <= before) fail('cached queries must refresh when the connection or the live line comes back');
  await ctx.close();

  // ---------- 4. 429 on /config and on /me must not show the sign-in page to a signed-in user
  console.log('4. 429 handling');
  const u4 = await mk('Busy Tester');
  ({ ctx, page } = await open(u4.token, { tolerate: ['429'] }));
  await page.route(API + '/config', (r) => r.fulfill({ status: 429, contentType: 'application/json', headers: { 'Retry-After': '1' }, body: JSON.stringify({ status: 'error', message: 'Too many tries' }) }));
  await page.goto(BASE + '/#/home');
  await page.waitForSelector('.tabs', { timeout: 20000 }).catch(() => fail('a 429 on /config must still show the dashboard to a signed-in user'));
  if (await page.locator('.auth').count()) fail('the sign-in page must not show for a signed-in user');
  await shot(page, 'config-429'); await ctx.close();
  ({ ctx, page } = await open(u4.token, { tolerate: ['429'] }));
  let meBlocked = true; await page.route(API + '/me', (r) => (meBlocked ? r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'Too many tries' }) }) : r.continue()));
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.splash button:has-text("Try again")', { timeout: 20000 }).catch(() => fail('a 429 on /me should show a retry screen, not the sign-in page'));
  if (await page.locator('.auth').count()) fail('the sign-in page must not show when /me answers 429');
  if (!(await page.evaluate(() => !!localStorage.getItem('tb_token')))) fail('a 429 must not sign the user out');
  await shot(page, 'me-429'); meBlocked = false; await page.click('.splash button:has-text("Try again")'); await page.waitForSelector('.tabs', { timeout: 10000 }).catch(() => fail('Try again should open the dashboard once the server answers'));
  await ctx.close();

  // ---------- 5. swipe between tabs (touch events), never from an input; 6. scroll restoration
  console.log('5. swipe + scroll restoration');
  const u5 = await mk('Swipe Tester', { link: true });
  ({ ctx, page } = await open(u5.token));
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.x-hero'); await page.waitForTimeout(800);
  const cdp = await ctx.newCDPSession(page);
  const swipe = async (x0, y0, x1, y1, steps = 8) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps }] }); await sleep(12); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(450);
  };
  await swipe(320, 400, 80, 410); if ((await activeTab(page)) !== 'Charts') fail('swiping left on Home should open Charts, it is on ' + (await activeTab(page)));
  if (!page.url().endsWith('#/charts')) fail('the address should follow the swipe');
  await page.waitForSelector('.ck-plot[data-state=ready]'); await swipe(80, 400, 330, 405); if ((await activeTab(page)) !== 'Charts') fail('dragging the candle chart must move the chart, not change the tab');
  await swipe(80, 740, 330, 745); if ((await activeTab(page)) !== 'Home') fail('swiping right on Charts should go back to Home');
  await swipe(200, 300, 210, 600); if ((await activeTab(page)) !== 'Home') fail('a vertical drag must not change the tab');
  await swipe(320, 400, 80, 620); if ((await activeTab(page)) !== 'Home') fail('a mostly diagonal drag must not change the tab');
  // scroll restoration on Home
  const tall = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  if (tall < 300) fail('Home should be tall enough to scroll in this test (' + tall + ')');
  await page.evaluate(() => window.scrollTo({ top: 420, behavior: 'instant' })); await page.waitForTimeout(300);
  await page.click('.tabs .tab:has-text("History")'); await page.waitForTimeout(500);
  if ((await page.evaluate(() => window.scrollY)) > 5) fail('going forward to another tab should start at the top');
  await page.goBack(); await page.waitForSelector('.x-hero'); await page.waitForTimeout(800);
  const back = await page.evaluate(() => window.scrollY); if (Math.abs(back - 420) > 12) fail('Back should return to the scroll position of Home (420), got ' + back);
  // double tap on the active tab scrolls to top
  await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' })); await page.waitForTimeout(200);
  await page.click('.tabs .tab:has-text("Home")'); await page.click('.tabs .tab:has-text("Home")'); await page.waitForTimeout(900);
  if ((await page.evaluate(() => window.scrollY)) > 5) fail('tapping the active tab should scroll to the top');
  // keeps the Bot sub-tab while visiting other tabs
  await page.click('.tabs .tab:has-text("Bot")'); await page.waitForSelector('.x-seg-top'); await page.click('.x-seg-top button:has-text("Open trades")');
  await page.click('.tabs .tab:has-text("History")'); await page.waitForTimeout(300); await page.click('.tabs .tab:has-text("Bot")'); await page.waitForSelector('.x-seg-top');
  if ((await page.locator('.x-seg-top button.on').innerText()).trim().replace(/\s*\d+$/, '') !== 'Open trades') fail('the Bot page should keep its inner tab (Open trades) when you come back');
  // no swipe from inside an input: the MT5 tab of a user without a link has inputs
  await ctx.close();
  const u5b = await mk('Input Tester');
  ({ ctx, page } = await open(u5b.token));
  await page.goto(BASE + '/#/mt5'); await page.waitForSelector('text=Connect your MT5 account'); await page.waitForTimeout(500);
  const cdp2 = await ctx.newCDPSession(page); const ib = await page.locator('input').first().boundingBox();
  await cdp2.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ib.x + ib.width - 20, y: ib.y + 10 }] });
  for (let i = 1; i <= 8; i++) { await cdp2.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ib.x + ib.width - 20 - i * 30, y: ib.y + 10 }] }); await sleep(12); }
  await cdp2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(500);
  if ((await activeTab(page)) !== 'Account') fail('a swipe that starts inside an input must not change the tab');
  await ctx.close();

  // ---------- 7. lazy chunks: the QR library is not in the first download
  console.log('7. lazy chunks');
  const u7 = await mk('Lazy Tester', { plan: false });
  ({ ctx, page } = await open(u7.token));
  const js = []; page.on('request', (r) => { if (/\.js(\?|$)/.test(r.url())) js.push(r.url().split('/').pop()); });
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.stepper'); await page.waitForTimeout(1500);
  if (js.some((f) => /^browser-/.test(f))) fail('the QR library must not be downloaded before a payment screen needs it: ' + js.join(', '));
  const firstLoad = js.slice(); console.log('   first load downloaded:', firstLoad.join(', '));
  await page.click('button.primary:has-text("Pay with")'); await page.waitForSelector('.addr'); await page.waitForTimeout(800);
  if (!js.some((f) => /^browser-/.test(f))) fail('the QR library should be downloaded when the payment screen opens');
  await page.waitForSelector('.qr img', { timeout: 5000 }).catch(() => fail('the QR picture should appear after the library loads'));
  // ---------- 8. idle sign-out: a waiting payment holds it off  (this user now has a payment waiting)
  console.log('8a. idle with a waiting payment');
  await ctx.close();
  ({ ctx, page } = await open(u7.token, { init: () => { window.__TB_TEST = { idleMs: 6000, warnMs: 3000 }; } }));
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.addr', { timeout: 15000 }); await page.waitForTimeout(9000);
  if (!(await page.locator('.tabs').count())) fail('a waiting payment must hold off the idle sign-out'); await ctx.close();

  console.log('8b. idle sign-out');
  const u8 = await mk('Idle Tester');
  ({ ctx, page } = await open(u8.token, { init: () => { window.__TB_TEST = { idleMs: 7000, warnMs: 3500 }; } }));
  await page.goto(BASE + '/#/home'); await page.waitForSelector('.tabs');
  await page.waitForSelector('.toast.warn', { timeout: 8000 }).catch(() => fail('a warning toast should appear before the idle sign-out'));
  await shot(page, 'idle-warning'); await page.evaluate(() => document.querySelector('.toast-act').click()); await page.waitForTimeout(700);   // (a real pointer move would also count as activity and dismiss it)
  if (await page.locator('.toast.warn').count()) fail('Stay signed in should dismiss the warning');
  await page.waitForTimeout(3000); if (!(await page.locator('.tabs').count())) fail('Stay signed in should keep the session going');
  await page.waitForSelector('.auth', { timeout: 15000 }).catch(() => fail('after idling, the sign-in screen should appear'));
  const msg = await page.locator('.auth').innerText(); if (!msg.includes('You were signed out after 60 minutes idle.')) fail('the idle message is missing: ' + msg.slice(0, 120));
  if (await page.evaluate(() => !!localStorage.getItem('tb_token'))) fail('the token should be gone after the idle sign-out');
  await shot(page, 'idle-signed-out'); await ctx.close();

  // ---------- 9. anti-copy deterrents
  console.log('9. deterrents');
  const u9 = await mk('Guard Tester');
  ({ ctx, page } = await open(u9.token, { mobile: false, vp: { width: 1366, height: 820 } }));
  await page.goto(BASE + '/#/me'); await page.waitForSelector('.me-card');
  const sel = await page.evaluate(() => getComputedStyle(document.querySelector('.tabs .tab')).userSelect); if (sel !== 'none') fail('interface text should not be selectable, got ' + sel);
  const prevented = await page.evaluate(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('.me-card').dispatchEvent(e); const k = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }); document.querySelector('.me-card').dispatchEvent(k); const f = new KeyboardEvent('keydown', { key: 'F12', bubbles: true, cancelable: true }); document.body.dispatchEvent(f); return [e.defaultPrevented, k.defaultPrevented, f.defaultPrevented]; });
  if (prevented.join() !== 'true,true,true') fail('context menu, Ctrl+S and F12 should be blocked outside inputs: ' + prevented);
  await page.goto(BASE + '/#/me/support'); await page.waitForSelector('textarea');
  const inInput = await page.evaluate(() => { const t = document.querySelector('textarea'); const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); t.dispatchEvent(e); const k = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true }); t.dispatchEvent(k); return [e.defaultPrevented, k.defaultPrevented, getComputedStyle(t).userSelect]; });
  if (inInput[0] || inInput[1] || inInput[2] === 'none') fail('inputs must keep the context menu, shortcuts and selection: ' + inInput);
  await page.emulateMedia({ media: 'print' }); const shown = await page.evaluate(() => getComputedStyle(document.getElementById('root')).display); if (shown !== 'none') fail('printing should hide the app, #root is ' + shown);
  await ctx.close();

  // ---------- 10. the service worker (needs navigator.webdriver hidden, otherwise the app never registers it)
  console.log('10. service worker');
  ({ ctx, page } = await open(null, { webdriver: false, mobile: false, vp: { width: 1280, height: 800 } }));
  await page.goto(BASE + '/'); await page.waitForSelector('.auth');
  const ready = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; }).catch(() => false);
  if (!ready) fail('the service worker should register in a production build on localhost'); else {
    await page.reload(); await page.waitForSelector('.auth'); await page.waitForTimeout(800);
    const info = await page.evaluate(async () => { const names = await caches.keys(); const urls = []; for (const n of names) { const c = await caches.open(n); for (const r of await c.keys()) urls.push(new URL(r.url).pathname + ' ' + new URL(r.url).origin); } return { names, urls, controlled: !!navigator.serviceWorker.controller }; });
    if (!info.controlled) fail('after a reload the page should be controlled by the service worker');
    if (info.urls.some((u) => u.includes(':4011'))) fail('the service worker must never cache the API: ' + info.urls.filter((u) => u.includes(':4011')).join(','));
    if (!info.urls.some((u) => u.startsWith('/assets/'))) fail('hashed assets should be cached');
    await ctx.setOffline(true); await page.reload(); await page.waitForSelector('.auth', { timeout: 10000 }).catch(() => fail('offline, the cached shell should still open the sign-in page')); await ctx.setOffline(false);
  }
  await ctx.close();

  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('the architecture features work end to end');
})().catch((e) => { console.error(e); process.exit(1); });
