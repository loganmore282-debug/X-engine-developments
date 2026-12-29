// The pairs on the owner's list: only those are shown, switching off and on, and the charts and badges that follow. Start the mock server with MOCK_METAAPI=1.
const { chromium } = require('playwright'); const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011'; fs.mkdirSync('e2e-shots', { recursive: true });
const post = async (path, body, token) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
(async () => {
  const problems = []; const no = (x) => problems.push(x);
  await fetch('http://localhost:4012', { method: 'POST', body: JSON.stringify({ allPairs: true }) });
  const A = (await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' })).json.token; const phone = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
  const T = (await post('/auth/register', { name: 'Pia Pairs', phone, password: 'study2026!', acceptRisk: true })).json.token; const uid = (await post('/admin/users/list', { q: 'Pia' }, A)).json.users[0].id; await post('/admin/users/give-days', { id: uid, days: 365 }, A);
  const c = await post('/broker/connect', { login: '12345678', password: 'RealPw#77', server: 'Pretend-Server' }, T); if (c.status !== 200) throw new Error('connect: ' + JSON.stringify(c.json));
  const browser = await chromium.launch();
  const open = async (o, theme) => { const ctx = await browser.newContext({ deviceScaleFactor: 1, ...o }); await ctx.addInitScript(([t, th]) => { try { localStorage.setItem('tb_token', t); localStorage.setItem('tb_theme', th); } catch (e) { /* none */ } }, [T, theme]); const page = await ctx.newPage(); page.on('pageerror', (e) => no('page error: ' + e.message)); page.on('response', (r) => { if (/\/(coins|flags)\//.test(r.url()) && r.status() !== 200) no('missing picture ' + r.url()); }); return page; };
  const page = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 'dark'); const shot = async (n, p = page) => { await p.waitForTimeout(700); await p.screenshot({ path: `e2e-shots/pairs-${n}.png` }); };
  await page.goto(BASE + '/#/bot'); await page.click('.x-seg-top button:has-text("Pairs")'); await page.waitForSelector('.pr[data-pair="NZDUSD"]');
  const row = (n) => page.locator(`.pr[data-pair="${n}"]`); const count = () => page.locator('.x-count').innerText(); const n0 = await page.locator('.pr').count();
  if (n0 !== 10 || !(await count()).startsWith('10 of 10')) no(`ten pairs should be listed, all on, got ${n0} and ${await count()}`); await shot('all');
  for (const n of ['ADAUSD', 'BTCUSD', 'EURJPY', 'GBPJPY', 'USDZAR', 'XAGUSD']) if (await row(n).count()) no(n + ' should not be offered');
  for (const n of ['XAUUSD', 'EURUSD', 'USDCHF']) if ((await row(n).locator('.pi.two > *').count()) !== 2) no(n + ' should have two badges');
  const first = await page.locator('.pr').first().getAttribute('data-pair'); if (first !== 'EURUSD') no('the best known pair should come first, got ' + first); if (await page.locator('.pr-find').count()) no('ten pairs need no search box');
  await row('USDCHF').locator('.pr-sw').click(); await page.waitForFunction(() => document.querySelector('.x-count').textContent.startsWith('9 of ')).catch(() => no('switching a pair off should count it'));
  await page.click('.tabs .tab:has-text("Charts")'); await page.waitForSelector('.ck-t:has-text("NZD/USD")', { timeout: 12000 }).catch(() => no('Charts should show the pairs that are on'));
  if ((await page.locator('.ck-t').count()) !== 9) no('Charts should list the 9 pairs that are on, got ' + await page.locator('.ck-t').count());
  await page.locator('.ck-all').scrollIntoViewIfNeeded(); await page.evaluate(() => document.querySelector('.ck-all').scrollIntoView()); await shot('charts');
  await page.click('.tabs .tab:has-text("Bot")'); await page.click('.x-seg-top button:has-text("Pairs")'); await row('USDCHF').locator('.pr-sw').click(); await page.waitForFunction(() => document.querySelector('.x-count').textContent.startsWith('10 of ')); const st = (await (await fetch(API + '/broker/status', { headers: { Authorization: 'Bearer ' + T } })).json()).account; if (st.botSettings.symbols !== null) no('back at the starting set nothing special should be saved');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (wide > 0) no('the page is wider than the screen');
  const desk = await open({ viewport: { width: 1280, height: 900 } }, 'light'); await desk.goto(BASE + '/#/bot'); await desk.click('.x-seg-top button:has-text("Pairs")'); await desk.waitForSelector('.pr[data-pair="NZDUSD"]'); await shot('desktop', desk);
  await browser.close(); if (problems.length) { console.error('PROBLEMS:\n- ' + problems.join('\n- ')); process.exit(1); } console.log('pairs work end to end');
})().catch((e) => { console.error(e); process.exit(1); });
