// The bot's trades on the candle chart (zones, lines, the trade below, marks in the list, the link from a push notification) and switching push notifications on and off.
// Needs the build and the mock server with MOCK_METAAPI=1. The phone's push service itself is played by a stand-in: no message leaves this computer.
const { chromium } = require('playwright'); const fs = require('fs'); const { randomUUID } = require('crypto');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011'; const OUT = 'e2e-shots/charts'; fs.mkdirSync(OUT, { recursive: true }); const problems = []; const no = (m) => problems.push(m);
const post = async (p, b, h = {}) => (await fetch(API + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b) })).json();
(async () => {
  const reg = await post('/auth/register', { name: 'Chart Person', phone: '0777000321', email: 'chart@example.com', password: 'long-enough-1', acceptRisk: true }); if (!reg.token) throw new Error('no account: ' + JSON.stringify(reg));
  const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = { Authorization: 'Bearer ' + (adm.token || adm.adminToken || '') };
  const users = await post('/admin/users/list', { q: 'Chart Person' }, A); const me = (users.users || [])[0]; if (me) await post('/admin/users/give-days', { id: me.id, days: 365 }, A); else no('the admin list should hold the new person: ' + JSON.stringify(adm).slice(0, 120));
  await post('/broker/connect', { login: '200000143', server: 'Exness-MT5Trial9', password: 'SomePw#12345' }, { Authorization: 'Bearer ' + reg.token });
  const b = await chromium.launch();
  const setup = async (w, h, theme) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 900 ? 2 : 1, reducedMotion: 'reduce', permissions: ['notifications'] });
    await ctx.addInitScript(([t, th]) => { try { localStorage.setItem('tb_token', t); localStorage.setItem('tb_theme', th); } catch (e) { /* private */ }
      // a stand-in for the phone's push service
      const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', options: {}, toJSON: () => ({ endpoint: sub.endpoint, keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) } }), unsubscribe: async () => { localStorage.removeItem('e2e_sub'); return true; } };
      const reg = { update: async () => {}, pushManager: { getSubscription: async () => (localStorage.getItem('e2e_sub') ? sub : null), subscribe: async (o) => { window.__asked = o; localStorage.setItem('e2e_sub', '1'); return sub; } } };
      navigator.serviceWorker.getRegistration = async () => reg; Object.defineProperty(Notification, 'permission', { get: () => window.__perm || localStorage.getItem('e2e_perm') || 'default' }); Notification.requestPermission = async () => { localStorage.setItem('e2e_perm', window.__say || 'granted'); return window.__say || 'granted'; };
    }, [reg.token, theme]);
    const page = await ctx.newPage(); page.on('pageerror', (e) => no(`${w} ${theme}: ${e.message}`)); let candles = [];
    await page.route('**/charts/candles**', async (r) => { const res = await r.fetch(); const j = await res.json(); if (/symbol=EURUSD/.test(r.request().url()) && !/before=/.test(r.request().url()) && j.candles) candles = j.candles; await r.fulfill({ response: res, json: j }); });
    const shape = () => { const last = candles[candles.length - 1]; const step = candles[1][0] - candles[0][0]; const ms = last[0] > 1e11 ? 1 : 1000; const px = (n) => candles[candles.length - n][4]; const range = Math.max(...candles.slice(-40).map((c) => c[2])) - Math.min(...candles.slice(-40).map((c) => c[3])); const T = (n) => new Date((last[0] - n * step) * ms).toISOString(); return { last, px, range, T }; };
    await page.route('**/broker/positions', async (r) => { const res = await r.fetch(); const j = await res.json(); if (!candles.length) return r.fulfill({ response: res, json: j }); const { last, px, range, T } = shape(); const e = px(14);
      j.linked = true; j.positions = [{ id: 'p1', symbol: 'EURUSD', brokerSymbol: 'EURUSDm', side: 'buy', lots: 0.5, entry: e, current: last[4], sl: e - range * 0.55, tp: e + range * 1.1, profit: 128.4, swap: 0, openedAt: T(13), source: 'bot', care: { firstSl: e - range * 0.55, r: 0.4, riskOff: false, banked: null, extended: 0, steps: 0, tps: [e + range * 0.27, e + range * 0.8] } }]; return r.fulfill({ response: res, json: j }); });
    await page.route('**/broker/trades?status=closed&symbol=EURUSD**', async (r) => { const res = await r.fetch(); const j = await res.json(); if (candles.length) { const { px, T } = shape(); const x = (id, side, a, z, profit) => ({ id, symbol: 'EURUSD', side, lots: 0.5, entry: px(a + 1), closePrice: px(z + 1), openedAt: T(a), closedAt: T(z), profit, status: 'closed' }); j.trades = [x('c1', 'buy', 36, 28, 90), x('c2', 'sell', 25, 18, -60)]; } return r.fulfill({ response: res, json: j }); });
    return { ctx, page };
  };
  const colours = (page) => page.evaluate(() => { let n = 0; const seen = {}; for (const c of document.querySelectorAll('.ck-canvas canvas')) { const x = c.getContext('2d'); if (!c.width || !c.height) continue; const d = x.getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { n += 1; const k = d[i + 2] > d[i] + 60 ? 'blue' : d[i] > d[i + 2] + 60 ? 'red' : 'other'; seen[k] = (seen[k] || 0) + 1; } } return { n, ...seen }; });
  for (const [w, h, theme] of [[390, 844, 'dark'], [390, 844, 'light'], [320, 640, 'light'], [1440, 900, 'dark']]) {
    const { ctx, page } = await setup(w, h, theme); const at = `${w} ${theme}`;
    await page.goto(BASE + '/#/charts?pair=EURUSD'); await page.waitForSelector('.ck-plot[data-state=ready]', { timeout: 15000 }).catch(() => no(at + ': the chart never loaded'));
    if ((await page.locator('.ck-id h2').innerText()) !== 'EUR/USD' || !page.url().endsWith('#/charts')) no(at + ': a tapped notification should open the chart of its pair');
    // the candles are known now, so the trade can be placed on them
    await page.reload(); await page.waitForSelector('.ck-plot[data-state=ready]'); await page.addStyleTag({ content: '.conn { display: none }' }); /* this test computer has no internet */ await page.waitForSelector('.ck-open', { timeout: 15000 }).catch(() => no(at + ': the open trade should be listed below its chart')); await page.waitForTimeout(700);
    if (!/EUR\/USD|EURUSD/.test(await page.locator('.ck-open').innerText().catch(() => ''))) no(at + ': the trade below the chart should name its pair');
    if ((await page.locator('.ck-t').first().innerText()).indexOf('EUR/USD') < 0 || !(await page.locator('.ck-t >> nth=0').locator('.ck-t-o.buy').count())) no(at + ': pairs with an open trade come first and carry a mark');
    const c = await colours(page); if (!(c.blue > 500) || !(c.red > 300)) no(`${at}: the lines should be drawn (${JSON.stringify(c)})`);
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) no(at + ': sideways scrolling');
    await page.screenshot({ path: `${OUT}/${w}-${theme}.png` });
    if (w === 390) { // push
      await page.goto(BASE + '/#/notifications'); await page.waitForSelector('.pu'); await page.addStyleTag({ content: '.conn { display: none }' }); await page.screenshot({ path: `${OUT}/${w}-${theme}-offer.png` });
      const told = page.waitForRequest((r) => /\/push\/subscribe$/.test(r.url())); await page.click('.pu button:has-text("Turn on")'); const body = (await told).postDataJSON(); if (!body.hello || body.subscription.endpoint !== 'https://fcm.googleapis.com/fcm/send/e2e') no(at + ': turning on should register this phone');
      const key = await page.evaluate(() => window.__asked && window.__asked.userVisibleOnly && window.__asked.applicationServerKey.length); if (key !== 65) no(at + ': the browser needs the key of the server');
      await page.waitForSelector('.pu', { state: 'detached' }); await page.click('button:has-text("Settings")'); const sw = page.locator('button[role=switch]:has-text("Push notifications")'); await sw.waitFor(); if ((await sw.getAttribute('aria-checked')) !== 'true') no(at + ': the switch should be on'); await page.screenshot({ path: `${OUT}/${w}-${theme}-settings.png` });
      const gone = page.waitForRequest((r) => /\/push\/unsubscribe$/.test(r.url())); await sw.click(); await gone; await page.waitForFunction(() => [...document.querySelectorAll('button[role=switch]')].some((x) => /Push notifications/.test(x.textContent) && x.getAttribute('aria-checked') === 'false' && !x.disabled));
      await page.evaluate(() => { window.__say = 'denied'; }); await sw.click(); await page.waitForSelector('text=Your browser is blocking notifications'); if (!(await sw.isDisabled())) no(at + ': a blocked switch cannot be tapped');
    }
    await ctx.close();
  }
  await b.close(); if (problems.length) { console.log('PROBLEMS:\n' + problems.join('\n')); process.exit(1); } console.log('charts and push: all good'); process.exit(0);
})().catch((e) => { console.log('FAILED ' + (e && e.stack), problems); process.exit(1); });
