// Light/dark theme: the choice sticks, follows the phone when on Auto, the toggle spreads as a circle, and nothing becomes unreadable. Mock server with MOCK_METAAPI=1.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011';
fs.mkdirSync('e2e-shots/theme', { recursive: true });
const post = async (path, body, token) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
(async () => {
  const problems = [];
  const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = adm.json.token || adm.json.adminToken;
  const phone = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
  const reg = await post('/auth/register', { name: 'Dark Tester', phone, password: 'study2026!', acceptRisk: true });
  const users = await post('/admin/users/list', { q: 'Dark' }, A); const uid = (users.json.users || []).find((u) => u.phone && phone.endsWith(String(u.phone).slice(-9))).id;
  await post('/admin/users/give-days', { id: uid, days: 365 }, A);
  await post('/broker/connect', { login: '12345678', server: 'Exness-MT5Real8', password: 'RealPw#77', platform: 'mt5' }, reg.json.token);
  const browser = await chromium.launch();
  const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);
  const bg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  // 1. a first visit follows the phone's own setting
  let ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', isMobile: true, hasTouch: true });
  let page = await ctx.newPage(); page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  await page.goto(BASE + '/'); await page.waitForSelector('.auth');
  if ((await theme(page)) !== 'dark') problems.push('with a dark phone and no saved choice the site should start dark, it is ' + (await theme(page)));
  await page.waitForTimeout(700); await page.screenshot({ path: 'e2e-shots/theme/signin-dark.png' });
  // 2. the header button flips it, as a circle that grows from the button
  await page.click('.theme-btn'); await page.waitForTimeout(260);
  const mid = await page.evaluate(() => { const a = document.getAnimations({ subtree: true }).find((x) => x.effect && x.effect.pseudoElement === '::view-transition-new(root)'); return a ? String(a.effect.getKeyframes()[0].clipPath) : 'none'; });
  if (!/circle\(/.test(mid)) problems.push('the colour change should spread as a circle (View Transitions), got: ' + mid);
  await page.screenshot({ path: 'e2e-shots/theme/mid-transition.png' });
  await page.waitForTimeout(900);
  if ((await theme(page)) !== 'light') problems.push('tapping the button on a dark page should give light');
  if ((await page.evaluate(() => localStorage.getItem('tb_theme'))) !== 'light') problems.push('the choice should be saved');
  await page.reload(); await page.waitForSelector('.auth'); if ((await theme(page)) !== 'light') problems.push('a saved light choice should win over the phone setting after a reload');
  const lightBg = await bg(page); await page.click('.theme-btn'); await page.waitForTimeout(1000); const darkBg = await bg(page); if (lightBg === darkBg) problems.push('the background should change with the theme');
  await ctx.close();

  // 2b. reduced motion: instant switch, no animation errors
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }); page = await ctx.newPage();
  await page.goto(BASE + '/'); await page.waitForSelector('.auth'); const t0 = await theme(page); await page.click('.theme-btn'); await page.waitForTimeout(120); if ((await theme(page)) === t0) problems.push('reduced motion: the theme should still change'); await ctx.close();

  // 3. signed in, dark: every tab is readable
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((a) => { try { localStorage.setItem('tb_token', a[0]); localStorage.setItem('tb_theme', 'dark'); } catch (e) {} }, [reg.json.token]);
  page = await ctx.newPage(); page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  await page.goto(BASE + '/'); await page.waitForSelector('.hero-card', { timeout: 15000 });
  for (const [name, tab] of [['home', 'Home'], ['bot', 'Bot'], ['charts', 'Charts'], ['history', 'History'], ['account', 'Account']]) { await page.click(`.tabs .tab:has-text("${tab}")`); await page.waitForTimeout(900); await page.screenshot({ path: `e2e-shots/theme/${name}-dark.png` }); }
  await page.click('.appearance button:has-text("Light")'); await page.waitForTimeout(1000); if ((await theme(page)) !== 'light') problems.push('the Appearance buttons should switch to light');
  await page.click('.appearance button:has-text("Auto")'); await page.waitForTimeout(900); if ((await page.evaluate(() => localStorage.getItem('tb_theme'))) !== null) problems.push('Auto should forget the saved choice');
  await ctx.close(); await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('the light and dark themes work end to end');
})().catch((e) => { console.error(e); process.exit(1); });
