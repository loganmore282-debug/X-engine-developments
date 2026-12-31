// Checks the signed-in main navigation (bottom bar on phones, bar under the header on computers) against the REAL backend + a pretend MetaApi (mock server with MOCK_METAAPI=1).
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011';
fs.mkdirSync('e2e-shots/nav', { recursive: true });
const post = async (path, body, token) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
(async () => {
  const problems = [];
  const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = adm.json.token || adm.json.adminToken;
  const mk = async (name, withPlan) => {
    const phone = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
    const reg = await post('/auth/register', { name, phone, password: 'study2026!', acceptRisk: true });
    const users = await post('/admin/users/list', { q: name.split(' ')[0] }, A); const uid = (users.json.users || []).find((u) => u.phone && phone.endsWith(String(u.phone).slice(-9))).id;
    if (withPlan) await post('/admin/users/give-days', { id: uid, days: 365 }, A);
    return { token: reg.json.token, uid };
  };
  const browser = await chromium.launch();
  const open = async (token, vp, mobile = true) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
    await ctx.addInitScript((t) => { try { localStorage.setItem('tb_token', t); } catch (e) {} }, token);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push('page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console error: ' + m.text()); });
    return { ctx, page };
  };
  const tabNames = ['Home', 'Charts', 'Bot', 'History', 'Account'];
  const noSideways = async (page, label) => { const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); if (w[0] > w[1]) problems.push(`${label}: page scrolls sideways (${w[0]} > ${w[1]})`); };
  const tapTab = async (page, name) => { await page.click(`.tabs .tab:has-text("${name}")`); await page.waitForTimeout(350); };

  // ---------- the plane loader shows the first time a tab opens, and never blocks a tap
  { const u0 = await mk('Loader Tester', true); const o = await open(u0.token, { width: 390, height: 844 }); await o.page.goto(BASE + '/'); await o.page.waitForSelector('.tabs'); await o.page.waitForTimeout(1200);
    await o.page.click('.tabs .tab:has-text("History")'); if (!(await o.page.waitForSelector('.veil .flight, .pg-load .flight', { timeout: 500 }).catch(() => null))) problems.push('opening a tab for the first time should show the plane loader');
    if (await o.page.locator('.veil').count() && (await o.page.locator('.veil').evaluate((e) => getComputedStyle(e).pointerEvents)) !== 'none') problems.push('the loader must not catch taps'); await o.page.click('.tabs .tab:has-text("Account")'); await o.page.waitForTimeout(1100);
    if (await o.page.locator('.veil, .pg-load').count()) problems.push('the loader must go away'); await o.page.click('.tabs .tab:has-text("History")'); await o.page.waitForTimeout(100); if (await o.page.locator('.veil').count()) problems.push('a tab that was already open must not show the loader again'); await o.ctx.close(); }

  // ---------- a paying user with no MT5 account yet, on a phone
  const u1 = await mk('Nav Tester', true);
  let { ctx, page } = await open(u1.token, { width: 390, height: 844 });
  await page.goto(BASE + '/'); await page.waitForSelector('.tabs');
  const names = await page.locator('.tabs .tab .tab-l').allInnerTexts();
  if (names.join(',') !== tabNames.join(',')) problems.push('the bar should have ' + tabNames.join(', ') + ', got ' + names.join(', '));
  if ((await page.locator('.tabs .tab.now .tab-l').innerText()).trim() !== 'Home') problems.push('Home should be selected after sign-in');
  const box = await page.locator('.tabs').boundingBox(); if (Math.abs(box.y + box.height - 844) > 1) problems.push('the bar must sit at the bottom of the phone, it ends at ' + (box.y + box.height));
  for (const t of await page.locator('.tabs .tab').all()) { const b = await t.boundingBox(); if (b.height < 44 || b.width < 44) problems.push('a tab is smaller than a fingertip: ' + Math.round(b.width) + 'x' + Math.round(b.height)); }
  await page.waitForSelector('text=Continue to connect MT5').catch(() => {});
  await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/390-home-setup.png' });
  await tapTab(page, 'Bot'); await page.waitForSelector('text=Connect your MT5 account first'); if ((await page.locator('.pr').count()) !== 10 || await page.locator('.pr-sw').count()) problems.push('before an account is linked the Bot tab lists the 10 pairs, without switches');
  { const c = await page.locator('.tabs .tab').evaluateAll((l) => l.map((b) => [b.classList.contains('now'), getComputedStyle(b.querySelector('.tab-ic > svg')).color, b.querySelectorAll('svg rect[fill]').length])); const rest = c.filter((x) => !x[0]); if (c.length !== 5 || new Set(rest.map((x) => x[1])).size !== 1 || c.find((x) => x[0])[1] === rest[0][1] || c.some((x) => x[2])) problems.push('all tab icons share one colour, only the open one is blue: ' + JSON.stringify(c)); await page.locator('.tabs').screenshot({ path: 'e2e-shots/tabs-bot.png' }); }
  if (!page.url().endsWith('#/bot')) problems.push('the address should end with #/bot, got ' + page.url());
  await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/390-bot-locked.png' });
  await page.reload(); await page.waitForSelector('.tabs'); if ((await page.locator('.tabs .tab.now .tab-l').innerText()).trim() !== 'Bot') problems.push('a reload should keep the Bot tab');
  await page.goBack(); await page.waitForTimeout(400); if ((await page.locator('.tabs .tab.now .tab-l').innerText()).trim() !== 'Home') problems.push('the phone Back button should go back to Home, it is on ' + (await page.locator('.tabs .tab.now .tab-l').innerText()));
  await tapTab(page, 'Charts'); await page.waitForSelector('text=Connect MT5 to see live charts'); if ((await page.locator('.ck-t').count()) !== 10 || /\d\.\d{2}/.test(await page.locator('.ck-all').innerText())) problems.push('without a linked account Charts lists the 10 pairs and shows no prices');
  await page.click('.ck button:has-text("Connect MT5")'); await page.waitForSelector('text=Connect your MT5 account'); await page.click('.x-back'); await page.waitForSelector('text=Connect MT5 to see live charts'); await tapTab(page, 'Account'); await page.waitForSelector('.me-card'); await page.click('.x-lr:has-text("MT5 account")'); await page.waitForSelector('text=Connect your MT5 account'); await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/390-mt5.png' });
  if (await page.locator('header.top').isVisible()) problems.push('the top bar belongs to Home only, it shows on MT5');
  await tapTab(page, 'History'); await page.waitForSelector('text=No trades yet'); if (await page.locator('.h-filters').count()) problems.push('a brand new account should not see the history filters');
  if (await page.locator('header.top').isVisible()) problems.push('the top bar must not show on History');
  await tapTab(page, 'Home'); if (!(await page.locator('header.top').isVisible())) problems.push('Home must show the top bar');
  await page.evaluate(() => { location.hash = '#/plan'; }); await page.waitForSelector('.plan-c'); if ((await page.locator('.tabs .tab.now .tab-l').innerText()).trim() !== 'Account') problems.push('the old #/plan address should open Plan and payments inside the account');
  if (!(await page.locator('h2:text-is("Payment history")').count()) || /Given by admin/.test(await page.locator('.x-planpage').innerText())) problems.push('Plan and payments should list the payments, in words for the user');
  await tapTab(page, 'Account'); await page.waitForSelector('.me-card'); if (await page.locator('.plan-c, .hist, .pr, .x-chips').count()) problems.push('the account page is a menu: no plan, payments or pairs on it');
  await page.click('.x-lr:has-text("Plan and payments")'); await page.waitForSelector('.plan-c'); await page.click('.x-back'); await page.waitForSelector('.me-card');
  for (const x of ['My account', 'Preferences', 'Help and about']) if (!(await page.locator(`h2:text-is("${x}")`).count())) problems.push('the account page misses: ' + x);
  if (await page.locator('footer, #me-risk-t, .x-risk').count()) problems.push('the risk card and the footer line must be gone from the signed-in screens');
  await page.waitForSelector('.me-card'); await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/390-profile.png' });
  for (const n of tabNames) { await tapTab(page, n); await noSideways(page, '390 ' + n); }
  // link an account through the API, then the Home page becomes the overview
  const linked = await post('/broker/connect', { login: '12345678', server: 'Exness-MT5Real8', password: 'RealPw#77', platform: 'mt5' }, u1.token);
  if (linked.status !== 200) problems.push('could not link the pretend account: ' + linked.status + ' ' + JSON.stringify(linked.json).slice(0, 120));
  await page.goto(BASE + '/#/home'); await page.reload(); await page.waitForSelector('.hero-card', { timeout: 15000 }).catch(() => problems.push('Home should show the overview once an account is linked'));
  await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/390-home-overview.png' });
  await page.click('.hero-card >> text=Open the bot'); await page.waitForSelector('button:has-text("Start the bot")'); if ((await page.locator('.tabs .tab.now .tab-l').innerText()).trim() !== 'Bot') problems.push('Open the bot should select the Bot tab');
  await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/390-bot.png' });
  // the trade history: day groups, totals, filters, a trade's details, paging, the PDF, the results
  await fetch('http://localhost:4012', { method: 'POST', body: JSON.stringify({ seedTrades: 45 }) });
  await tapTab(page, 'History'); await page.waitForSelector('.h-row'); await page.waitForTimeout(500); await page.screenshot({ path: 'e2e-shots/nav/390-history.png' });
  const tot = async () => (await page.locator('.h-sum dd').first().innerText()).trim();
  if ((await tot()) !== '45' || (await page.locator('.h-row').count()) !== 30) problems.push('30 days: 45 trades in the totals, 30 rows on the first page');
  await page.click('button:has-text("Load more")'); await page.waitForFunction(() => document.querySelectorAll('.h-row').length === 45, null, { timeout: 5000 }).catch(() => problems.push('Load more should bring the rest'));
  await page.click('.h-row >> nth=0'); await page.waitForSelector('.h-sheet[open]'); if (!/Stop-loss/.test(await page.locator('.h-sheet').innerText())) problems.push('the trade sheet should show the stop-loss'); await page.keyboard.press('Escape'); await page.waitForSelector('.h-sheet', { state: 'detached' });
  await page.click('.h-chip:text-is("XAUUSD")'); await page.waitForFunction(() => document.querySelector('.h-sum dd')?.textContent === '12' && [...document.querySelectorAll('.h-t b')].every((e) => e.textContent === 'XAUUSD'), null, { timeout: 5000 }).catch(() => problems.push('the pair filter should show only the 12 gold trades'));
  await page.click('.h-chip:text-is("NZDUSD")'); await page.waitForSelector('text=No trades match'); await page.click('text=Show all trades'); await page.waitForSelector('.h-row');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Download as PDF')]); const file = fs.readFileSync(await dl.path(), 'latin1'); fs.writeFileSync('e2e-shots/nav/trade-history.pdf', file, 'latin1');
  { const words = [...file.matchAll(/<([0-9a-f]+)> Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1')); const rows = words.filter((x) => x === 'Buy' || x === 'Sell').length; const at = Number(/startxref\n(\d+)/.exec(file)[1]);
    if (!/\.pdf$/.test(dl.suggestedFilename()) || !file.startsWith('%PDF-') || file.slice(at, at + 4) !== 'xref' || rows !== 45 || !words.includes('+182.55')) problems.push(`the PDF should hold all 45 trades and the net profit (${rows} rows)`); }
  await noSideways(page, '390 history'); await page.click('.h-tabs button:has-text("Results")'); await page.waitForSelector('text=Profit over time'); await noSideways(page, '390 results');
  await tapTab(page, 'Home'); await page.waitForSelector('.gr-top'); if (!/\+182\.55/.test(await page.locator('.gr').innerText()) || !/Trade size/.test(await page.locator('.gr').innerText())) problems.push('Home should show the growth since the bot started'); await noSideways(page, '390 home growth'); await page.locator('.gr').screenshot({ path: 'e2e-shots/nav/390-growth.png' });
  // charts: all pairs, a real candle chart, timeframes, and tapping a pair
  await tapTab(page, 'Charts'); await page.waitForSelector('.ck-plot[data-state=ready]', { timeout: 10000 }).catch(() => problems.push('the candle chart never loaded'));
  if ((await page.locator('.ck-t').count()) !== 10) problems.push('Charts should list all 10 pairs');
  if ((await page.locator('.ck-canvas canvas').count()) < 1 || (await page.locator('.ck-t .mini-l').count()) < 3) problems.push('the big chart and the small charts should be drawn');
  await page.waitForFunction(() => /\d/.test(document.querySelector('.ck-q dd').textContent), null, { timeout: 8000 }).catch(() => problems.push('the live sell and buy prices should show'));
  const asked = page.waitForRequest((r) => /charts\/candles\?symbol=EURUSD&tf=M15/.test(r.url()), { timeout: 6000 }).catch(() => problems.push('choosing EUR/USD and M15 should ask for those candles'));
  await page.click('.ck-t:has-text("EUR/USD")'); await page.click('.ck-tf button:text-is("M15")'); await asked; await page.waitForSelector('.ck-plot[data-state=ready]'); if ((await page.locator('.ck-id h2').innerText()) !== 'EUR/USD') problems.push('the big chart should show the tapped pair');
  await page.waitForTimeout(700); await page.screenshot({ path: 'e2e-shots/nav/390-charts.png' });
  await tapTab(page, 'Account'); await page.click('button:has-text("Log out")'); await page.waitForSelector('.auth'); if (await page.locator('.tabs').count()) problems.push('the bar must disappear after logging out');
  await ctx.close();

  // ---------- a user who has not paid: Bot and MT5 are locked, the account has the payment screen and a warning dot
  const u2 = await mk('Free Tester', false);
  ({ ctx, page } = await open(u2.token, { width: 390, height: 844 }));
  await page.goto(BASE + '/'); await page.waitForSelector('.tabs');
  if (!(await page.locator('.tabs .tab:has-text("Account") .tab-flag.warn').count())) problems.push('Account should carry a warning dot while the account is not active');
  await tapTab(page, 'Bot'); await page.waitForSelector('text=Locked'); await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/390-locked.png' });
  await page.click('button:has-text("Activate your account")'); await page.waitForSelector('text=Pay with'); if ((await page.locator('.tabs .tab.now .tab-l').innerText()).trim() !== 'Account') problems.push('the Activate button should open the account');
  await ctx.close();

  // ---------- narrow phone, big text, and a computer
  const u3 = await mk('Wide Tester', true); await post('/broker/connect', { login: '87654321', server: 'Exness-MT5Real8', password: 'RealPw#77', platform: 'mt5' }, u3.token);
  ({ ctx, page } = await open(u3.token, { width: 320, height: 640 }));
  await page.goto(BASE + '/'); await page.waitForSelector('.tabs');
  for (const n of tabNames) { await tapTab(page, n); await noSideways(page, '320 ' + n); }
  const labelsOk = await page.evaluate(() => [...document.querySelectorAll('.tab-l')].every((e) => e.scrollWidth <= e.clientWidth + 1)); if (!labelsOk) problems.push('a tab label is cut off at 320px');
  await ctx.close();
  ({ ctx, page } = await open(u3.token, { width: 1366, height: 800 }, false));
  await page.goto(BASE + '/'); await page.waitForSelector('.tabs');
  const db = await page.locator('.tabs').boundingBox(); if (db.x !== 0 || db.y !== 0 || db.width < 200 || db.width > 300 || db.height < 700) problems.push('on a computer the menu should be a full-height sidebar on the left, it is ' + JSON.stringify(db));
  if (!(await page.locator('.tabs .tab:has-text("Home")').isVisible()) || !(await page.locator('.tabs-brand').isVisible()) || !(await page.locator('.tabs-foot').isVisible())) problems.push('the sidebar should show the menu, the brand and the account');
  await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/1366-home.png' });
  await tapTab(page, 'History'); await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/1366-history.png' });
  await tapTab(page, 'Account'); await page.waitForTimeout(900); await page.screenshot({ path: 'e2e-shots/nav/1366-profile.png' });
  await ctx.close();
  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('the main navigation works end to end');
})().catch((e) => { console.error(e); process.exit(1); });
