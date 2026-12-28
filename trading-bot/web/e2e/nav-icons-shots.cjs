// Pictures of the bar's icon movements, one row per tab, frozen at fixed times (OUT=<folder>). Start the mock server with MOCK_METAAPI=1. Not a pass/fail test.
const { chromium } = require('playwright'); const BASE = 'http://localhost:4174'; const API = 'http://localhost:4011'; const OUT = process.env.OUT || 'e2e-shots';
const post = async (path, body, token) => (await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
(async () => {
  const A = (await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' })).token; const T = (await post('/auth/register', { name: 'Ike Icon', phone: '0701' + String(Date.now()).slice(-6), password: 'study2026!', acceptRisk: true })).token;
  const uid = (await post('/admin/users/list', { q: 'Ike' }, A)).users[0].id; await post('/admin/users/give-days', { id: uid, days: 365 }, A); await post('/broker/connect', { login: '12345678', password: 'RealPw#77', server: 'Pretend-Server' }, T); await post('/broker/bot/start', {}, T);
  const b = await chromium.launch();
  for (const theme of (process.env.THEMES || 'dark').split(',')) {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }); await c.addInitScript(([t, th]) => { localStorage.setItem('tb_token', t); localStorage.setItem('tb_theme', th); }, [T, theme]);
    const p = await c.newPage(); await p.goto(BASE + '/#/bot'); await p.waitForSelector('.tabs .tab'); await p.waitForTimeout(1500);
    for (const n of ['Home', 'Charts', 'Bot', 'History', 'Account']) {
      const tab = p.locator(`.tabs .tab:has(.tab-l:text-is("${n}"))`); await p.click(`.tabs .tab:has(.tab-l:text-is("${n === 'Bot' ? 'Home' : 'Bot'}"))`); await p.waitForTimeout(500);
      const box = await tab.boundingBox(); await tab.click(); await p.waitForTimeout(700);
      for (const t of [0, 100, 200, 300, 400, 500, 650, 900]) { await p.evaluate((ms) => document.querySelectorAll('.tab.now .nav-i *').forEach((e) => e.getAnimations().forEach((a) => { a.pause(); a.currentTime = ms; })), t); await p.screenshot({ path: `${OUT}/${theme}-${n}-${String(t).padStart(3, '0')}.png`, clip: box }); }
      await p.locator('.tabs').screenshot({ path: `${OUT}/${theme}-bar-${n}.png` });
    }
    await c.close();
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
