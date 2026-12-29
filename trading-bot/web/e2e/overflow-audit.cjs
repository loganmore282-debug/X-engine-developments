// Checks the important screens for what a real phone shows and a quick desktop test misses:
//  - anything wider than the screen (the Connect-form bug), text cut off inside its box, touch targets under 44px, text under 12px, contrast under AA
//  - at several phone widths, with larger system text (TEXT=1.3 or 1.6) and in landscape
//  - behaviour rules: a double tap sends one request, support details are hidden when not set, a missing server message is explained, a dropped MT5 link never hides Stop
// Needs the mock server with MOCK_METAAPI=1 on 4011 (restart it between runs: sign-ups are rate limited) and the built site on 4174.
// Run: NODE_PATH=$(npm root -g) node e2e/overflow-audit.cjs        Options: WIDTHS=360,390  TEXT=1.3  SHOTS=0
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011';
fs.mkdirSync('e2e-shots/audit', { recursive: true });
const post = async (path, body, token) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); let json = null; try { json = await r.json(); } catch (e) {} return { status: r.status, json }; };
const WIDTHS = (process.env.WIDTHS || '320,360,375,390,412,430,768,1024,1440').split(',').map(Number);
const TEXT = Number(process.env.TEXT || 1);   // 1.3 or 1.6 imitates a phone set to larger text
const SHOTS = process.env.SHOTS !== '0';
const rnd = () => '07' + String(Math.floor(10000000 + Math.random() * 89999999));
const txid = (end) => require('crypto').randomBytes(32).toString('hex').slice(0, 63) + end;
const LONG = 'The connection service could not reach your broker server Exness-MT5Real30-Very-Long-Server-Name right now: E_SRV_TIMEOUT_0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF.';

// Runs inside the page. Returns a list of problems (strings).
const measure = (opts) => {
  const vw = document.documentElement.clientWidth; const out = [];
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const bgOf = (el) => { let stack = []; for (let p = el; p; p = p.parentElement) { const c = parse(getComputedStyle(p).backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } } let base = [255, 255, 255]; for (let i = stack.length - 1; i >= 0; i--) { const c = stack[i]; base = [0, 1, 2].map((k) => c[k] * c[3] + base[k] * (1 - c[3])); } return base; };
  const name = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  if (document.documentElement.scrollWidth > vw + 1) out.push('SIDEWAYS ' + document.documentElement.scrollWidth + '>' + vw);
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !(r.width <= 1.5 && s.overflow === 'hidden'); };
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el)) continue; const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    if (s.position !== 'fixed') {
      let p = el, clipped = false; while ((p = p.parentElement) && p !== document.body) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX) && p.getBoundingClientRect().right <= vw + 1) { clipped = true; break; } }
      if (!clipped && (r.right > vw + 1 || r.left < -1)) out.push('OVERFLOW ' + name(el) + ' L' + Math.round(r.left) + ' R' + Math.round(r.right) + '/' + vw);
    }
    // text clipped inside its own box
    if (s.overflow === 'hidden' && el.scrollWidth > el.clientWidth + 2 && s.textOverflow !== 'ellipsis' && !el.closest('.bar, .qr') && el.children.length === 0 && el.textContent.trim()) out.push('CLIPPED ' + name(el) + ' "' + el.textContent.trim().slice(0, 30) + '" ' + el.scrollWidth + '>' + el.clientWidth);
    if (opts.touch && /^(button|input|select|summary|textarea)$/i.test(el.tagName) && !(el.type === 'checkbox' || el.type === 'radio')) { if (r.height < 43.5 || r.width < 43.5) out.push('TARGET ' + name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (el.textContent || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 24) + '"'); }
    if (opts.touch && el.tagName === 'A' && !el.classList.contains('skip') && r.height < 43.5 && !el.closest('p, .risk-accept label, li.muted, .faq-panel, .hint, .note, small') && !el.closest('.top-links') && el.id !== 'tv-attr-logo' /* the chart library's credit, not one of our controls */) out.push('TARGET-A ' + name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + el.textContent.trim().slice(0, 24) + '"');
    // text nodes
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own) {
      const fs = parseFloat(s.fontSize); const base = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      if (fs < 12 * Math.min(1, base) - 0.01 && !el.closest('.sr-only')) out.push('TINY ' + name(el) + ' ' + fs + 'px "' + el.textContent.trim().slice(0, 24) + '"');
      const fg = parse(s.color); if (fg) { const bg = bgOf(el); const a = fg[3]; const fgc = [0, 1, 2].map((k) => fg[k] * a + bg[k] * (1 - a)); const L1 = lum(fgc) + 0.05, L2 = lum(bg) + 0.05; const ratio = Math.max(L1, L2) / Math.min(L1, L2); const large = fs >= 24 || (fs >= 18.66 && +s.fontWeight >= 700); const dis = el.closest(':disabled, [disabled]') || s.opacity < 1; if (!dis && ratio < (large ? 3 : 4.5)) out.push('CONTRAST ' + ratio.toFixed(2) + ' ' + name(el) + ' "' + el.textContent.trim().slice(0, 24) + '"'); }
    }
  }
  return [...new Set(out)];
};

// The site sets every size in px, so a bigger root font does nothing. This multiplies each font-size in the stylesheet, which is what Android's "font size" setting does to a page.
const textScale = (z) => { const sc = (css) => { const px = (t) => t.replace(/([\d.]+)px/g, (m, n) => (parseFloat(n) * z) + 'px'); return css.replace(/font-size:\s*([^;}]+)/g, (m, v) => 'font-size:' + (/^clamp\(/.test(v.trim()) ? px(v) : px(v))).replace(/font:\s*([^;}]+)/g, (m, v) => 'font:' + v.replace(/(^|\s)(clamp\([^)]*\)|[\d.]+px)(?=(\/[\d.]+(px)?)?(\s|$))/, (mm, sp, sz) => sp + px(sz))); }; const go = () => { document.querySelectorAll('link[rel=stylesheet]').forEach(async (l) => { const t = await (await fetch(l.href)).text(); const st = document.createElement('style'); st.textContent = sc(t); l.replaceWith(st); document.documentElement.setAttribute('data-text-scale', String(z)); }); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go(); };

(async () => {
  await fetch('http://localhost:4012', { method: 'POST', body: JSON.stringify({ allPairs: true }) });   // a broker with many pairs
  const problems = []; const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = adm.json.token || adm.json.adminToken;
  const browser = await chromium.launch();
  const open = async (w, h, token) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 800, hasTouch: w < 800 });
    if (token) await ctx.addInitScript((t) => { try { localStorage.setItem('tb_token', t); } catch (e) {} }, token);
    if (process.env.THEME) await ctx.addInitScript((t) => { try { localStorage.setItem('tb_theme', t); } catch (e) {} }, process.env.THEME);
    if (TEXT !== 1) await ctx.addInitScript(textScale, TEXT);
    const page = await ctx.newPage(); page.on('pageerror', (e) => problems.push(`${w}: page error ${e.message}`));
    return { ctx, page };
  };
  const checker = (page, w, tagPrefix = '') => async (name) => {
    await page.waitForTimeout(600); const m = await page.evaluate(measure, { touch: w < 768 }); const bad = m.filter((x) => !/a\.skip/.test(x));
    if (bad.length) problems.push(`${tagPrefix}${w}px x${TEXT} ${name}: ${bad.slice(0, 6).join(' | ')}`);
    if (SHOTS) await page.screenshot({ path: `e2e-shots/audit/${tagPrefix}${w}-x${TEXT}-${name}.png`, fullPage: true });
  };
  const patch = (page, pat, fn) => page.route(pat, async (route) => { const resp = await route.fetch(); const j = await resp.json(); try { fn(j); } catch (e) {} await route.fulfill({ response: resp, json: j }).catch(() => {}); });
  const reload = async (page) => { await page.reload(); await page.waitForSelector('.dash'); await page.waitForTimeout(700); };
  const scrollThrough = (page) => page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 50)); } window.scrollTo({ top: 0, behavior: 'instant' }); });

  for (const w of WIDTHS) {
    const phone = rnd();
    const reg = await post('/auth/register', { name: 'N'.repeat(36) + ' Tester With A Rather Long Name', phone, password: 'study2026!', acceptRisk: true });
    if (!reg.json || !reg.json.token) { problems.push(`${w}: could not register (${reg.status}). Restart the mock server: sign-ups are rate limited.`); continue; }
    const { ctx, page } = await open(w, w >= 1000 ? 900 : 800);
    const check = checker(page, w);
    await page.goto(BASE + '/'); await page.waitForSelector('.auth'); await check('first-screen');
    await page.goto(BASE + '/#/signup'); await page.waitForSelector('.auth'); await page.click('form button.primary'); await page.waitForSelector('.field-err'); await check('signup-errors'); await page.fill('input[autocomplete=name]', 'N'.repeat(36)); await page.fill('input[type=email]', 'n'.repeat(50) + '@example.com'); await page.click('form button.primary'); await page.waitForSelector('input[inputmode=tel]'); await page.click('form button.primary'); await page.waitForSelector('.field-err'); await check('signup-errors-2'); await page.click('.risk-accept a[data-doc=terms]'); await page.waitForSelector('.h-sheet[open]'); await check('terms-sheet'); await page.keyboard.press('Escape'); await page.waitForSelector('.h-sheet', { state: 'detached' }); await page.click('.phone-cc'); await page.fill('.cc-search input', 'island'); await check('countries'); await page.click('.sheet-x'); await page.waitForSelector('.h-sheet', { state: 'detached' });
    await page.click('.switch-line button'); await page.waitForSelector('input[autocomplete=current-password]'); await check('signin'); for (const d of ['about', 'terms', 'privacy', 'cookies']) { await page.goto(BASE + '/#/' + d); await page.waitForSelector('.x-legal'); await check('legal-' + d); }
    // signed in, no plan yet: choose, then the pay screen with a very long transaction ID typed and a long server note
    await ctx.addInitScript((t) => { try { localStorage.setItem('tb_token', t); } catch (e) {} }, reg.json.token);
    await page.goto(BASE + '/'); await page.reload(); await page.waitForSelector('.dash'); await check('activate');
    await patch(page, '**/crypto/*/txid', (j) => { j.note = LONG; j.payment.message = LONG; });
    await page.click('.choose button.primary'); await page.waitForSelector('.addr'); await check('pay');
    await page.fill('input[aria-label="Transaction ID"]', 'f'.repeat(300)); await page.click('.tx-form button.primary'); await page.waitForSelector('#txid-err'); await check('pay-long-txid');
    await page.fill('input[aria-label="Transaction ID"]', txid('1')); await page.click('.tx-form button.primary'); await page.waitForSelector('.status-card.looking'); await check('pay-not-found-long-note');
    await page.unroute('**/crypto/*/txid');
    // plan given: confirmed / connect form
    const users = await post('/admin/users/list', { q: 'NNNN' }, A); const uid = (users.json.users || []).find((u) => u.phone && phone.endsWith(String(u.phone).slice(-9))).id;
    await post('/admin/users/give-days', { id: uid, days: 365 }, A);
    await page.goto(BASE + '/'); await page.reload(); await page.waitForSelector('.dash'); await page.waitForTimeout(600);
    if (await page.locator('text=Continue to connect MT5').count()) { await check('confirmed'); await page.click('text=Continue to connect MT5'); }
    await page.waitForSelector('text=Connect your MT5 account'); await check('connect-form');
    await page.click('text=Connect account'); await page.waitForSelector('.field-err'); await check('connect-errors');
    await page.fill('#mt-login', '200000143'); await page.fill('#mt-server', 'Exness-MT5Real30-Very-Long-Server-Name'); await page.fill('#mt-pw', 'SomePw#12345');
    await page.route('**/broker/connect', async (r) => { await new Promise((x) => setTimeout(x, 2500)); r.continue(); });
    await page.click('text=Connect account'); await page.waitForTimeout(500); await check('connecting');
    await page.waitForSelector('.bot-acct', { timeout: 15000 }).catch(() => problems.push(`${w}: the account card never showed after connecting`)); await page.unroute('**/broker/connect'); await check('run');
    // the trade history (with trades, filtered to nothing, a trade's sheet, the results) and the account page
    await fetch('http://localhost:4012', { method: 'POST', body: JSON.stringify({ seedTrades: 45 }) });
    await page.click('.tabs .tab:has-text("Charts")'); await page.waitForSelector('.ck-plot[data-state=ready]', { timeout: 10000 }); await page.waitForTimeout(900); await check('charts');
    await page.click('.tabs .tab:has-text("History")'); await page.waitForSelector('.h-row'); await check('history');
    await page.click('.h-row >> nth=1'); await page.waitForSelector('.h-sheet[open]'); await page.waitForTimeout(350); await check('trade-sheet'); await page.keyboard.press('Escape'); await page.waitForSelector('.h-sheet', { state: 'detached' });
    await page.click('.h-chip:text-is("BTCUSD")'); await page.waitForSelector('text=No trades match'); await check('history-empty');
    await page.click('.h-tabs button:has-text("Results")'); await page.waitForSelector('text=Profit over time'); await check('results');
    await page.click('.tabs .tab:has-text("Account")'); await page.waitForSelector('.me-card'); await check('account'); await page.click('.x-lr:has-text("Plan and payments")'); await page.waitForSelector('.plan-c, .coin-btn'); await check('plan'); await page.click('.tabs .tab:has-text("Bot")'); await page.waitForSelector('.x-seg-top'); await page.click('.x-seg-top button:has-text("Pairs")'); await page.waitForSelector('.pr'); await check('pairs'); await page.click('.x-seg-top button:has-text("Control")');
    // states the real server only produces rarely, shown by editing the answers
    const state = async (name, fnStatus, fnFeed) => {
      await page.unroute('**/broker/status').catch(() => {}); await page.unroute('**/broker/activity').catch(() => {});
      if (fnStatus) await patch(page, '**/broker/status', fnStatus); if (fnFeed) await patch(page, '**/broker/activity', fnFeed);
      await reload(page); await check(name);
    };
    await state('run-long-data', (j) => { j.account.server = 'Exness-MT5Real30-Very-Long-Server-Name-For-Testing-Purposes'; j.account.account.balance = 123456789012.34; j.account.botNote = LONG; j.account.lastTradeError = { code: 'x', title: 'Insufficient margin for this trade size on this account', message: LONG, symbol: 'XAUUSD', at: new Date().toISOString() }; j.account.mapping.XAUUSD.broker = 'XAUUSD.premium.pro.raw.' + 'x'.repeat(60); j.account.mapping.EURUSD.candidates = ['EURUSD.' + 'y'.repeat(60), 'EURUSDm']; },
      (j) => { j.lock = { day: 'x', locked: true }; j.trades = [{ id: '1', symbol: 'BTCUSD', side: 'buy', lots: 0.01, sl: 100000.12345, tp: 123456.12345, status: 'open', closeNote: '', confluence: '4 of 4' }, { id: '2', symbol: 'XAUUSD', side: 'sell', lots: 12.34, sl: 2651.4, tp: 2618.9, status: 'closed', closeNote: LONG, confluence: '3 of 4' }]; j.activity = [{ at: new Date().toISOString(), level: 'warn', code: 'x', symbol: null, message: 'x'.repeat(140) }, { at: new Date().toISOString(), level: 'trade', code: 'x', symbol: null, message: LONG }]; });
    await page.click('.x-seg-top button:has-text("Pairs")'); await page.waitForSelector('.pr'); await check('pairs-long-data'); await page.click('.x-seg-top button:has-text("Control")');
    const looks = (big) => (j) => { const at = Date.now() - 300000; j.decisions = { XAUUSD: { at, decision: 'wait', why: '', blockedBy: ['against_higher_timeframe'], passed: 3, needed: 3, percent: 62, lean: 'sell' }, EURUSD: { at, decision: 'enter', why: '', blockedBy: [], passed: 4, needed: 3, percent: 100, lean: 'buy' }, BTCUSD: { at, decision: 'wait', why: '', blockedBy: ['news_pause'] }, US30: { at, decision: 'wait', why: '', blockedBy: ['no_setup', 'confluence'], passed: big ? 0 : 2, needed: 4 } }; };
    await page.route('**/broker/signals', (r) => r.abort()); await state('run-looks', (j) => { j.account.botRunning = true; j.limits = { ...j.limits, engineOn: true }; for (const k of ['XAUUSD', 'EURUSD', 'BTCUSD', 'US30']) j.account.mapping[k] = { status: 'mapped', broker: k }; }, looks(true));
    if ((await page.locator('.lk li').count()) < 4 || !/Paused for big news/.test(await page.locator('.lk').innerText()) || (await page.locator('.lk li:has-text("XAU/USD") .sg.mid').innerText()) !== '62%') problems.push(`${w}: the last look must list every pair with its reason and its signals`);
    const record = { state: 'on', mode: 'scalp', at: Date.now(), days: 60, trades: 12845, own: 1046, picked: { trades: 5120, average: 0.042, won: 0.5 }, skipped: { trades: 2580, average: -0.187, won: 0.3 }, strategies: { good: ['zone', 'divergence'], weak: ['trend', 'session'] }, pairs: { good: ['XAUUSD', 'NAS100'], weak: ['EURCAD', 'GBPNZD'] } };
    await state('run-learned', (j) => { j.account.botRunning = true; j.limits = { ...j.limits, engineOn: true }; }, (j) => { j.learning = record; });
    if (!/\+4\.2/.test(await page.locator('.ln').innerText()) || !/−18\.7/.test(await page.locator('.ln').innerText()) || !/Supply and demand/.test(await page.locator('.ln').innerText())) problems.push(`${w}: the Learning card must show both results and what stands out`);
    await patch(page, '**/broker/positions', (j) => { const at = new Date(Date.now() - 3600000).toISOString(); const x = (o) => ({ brokerSymbol: 'x', swap: 0, openedAt: at, source: 'bot', ...o }); j.linked = true; j.positions = [
      x({ id: '1', symbol: 'XAUUSD', side: 'buy', lots: 0.5, entry: 2650, current: 2662.4, sl: 2652.1, tp: 2670, profit: 620.5, care: { firstSl: 2640, r: 1.24, riskOff: true, banked: 0.5, extended: 1, steps: 1, tps: [2655, 2665] } }), x({ id: '2', symbol: 'EURUSD', side: 'sell', lots: 12.34, entry: 1.085, current: 1.0858, sl: 1.087, tp: 1.082, profit: -987.2, care: { firstSl: 1.087, r: -0.4, riskOff: false, banked: null, extended: 0 } }), x({ id: '3', symbol: 'US30', side: 'buy', lots: 1, entry: 42100, current: 42110, sl: null, tp: null, profit: 10, source: 'other', care: null })]; });
    await reload(page); await page.click('.x-seg-top button:has-text("Open trades")'); await page.waitForSelector('.tc'); await check('open-trades');
    { const text = await page.locator('.x-rows').first().innerText(); if ((await page.locator('.tc').count()) !== 2 || !/Risk off/.test(text) || !/0\.5 lots banked/.test(text) || !/Target moved on/.test(text) || (await page.locator('.tc-t').first().locator('li').count()) !== 4 || (await page.locator('.tc-t li.hit').count()) !== 2) problems.push(`${w}: open trades must show where they stand and what was done for them`); } await page.unroute('**/broker/positions'); await page.click('.x-seg-top button:has-text("Control")');
    await state('run-reconnecting', (j) => { j.account.status = 'reconnecting'; j.account.botRunning = true; j.account.error = { code: 'conn', title: 'Connection to your broker was lost', message: LONG }; j.account.nextRetryAt = new Date(Date.now() + 60000).toISOString(); });
    if (w === WIDTHS[0] || w === 390) {
      // the bar on every screen: Home stays on step 5, and MT5 carries a warning dot while the link is down
      await page.click('.tabs .tab:has-text("Home")'); await page.waitForSelector('.hero-card');
      if (await page.locator('.stepper').count()) problems.push(`${w}: while the MT5 link is reconnecting the home page must keep showing the account, not the setup steps`);
      if (!(await page.locator('.tabs .tab:has-text("Account") :is(.tab-flag.warn, .tab-num)').count())) problems.push(`${w}: the Account tab should show a warning dot, or the number of new messages, while the link is reconnecting`);
      await check('home-reconnecting');
      await page.click('.tabs .tab:has-text("Bot")'); await page.waitForSelector('button:has-text("Stop the bot")');
      if (!(await page.locator('button:has-text("Stop the bot")').isEnabled())) problems.push(`${w}: Stop the bot must stay usable while the MT5 link is reconnecting`);
      if (!(await page.locator('button:has-text("Start the bot")').count() === 0)) problems.push(`${w}: Start the bot must not be offered while the bot is running`);
    }
    await state('run-login-paused', (j) => { j.account.status = 'error'; j.account.botRunning = false; j.account.error = { code: 'credentials_blocked', title: 'Login paused for about an hour', message: 'Your broker login was rejected too many times, so the connection service has paused it. Check your MT5 login number, your main trading password and the server name, then try again after an hour. Please do not keep trying: that can lock your broker account.' }; });
    await state('run-plan-ended', (j) => { j.account.botRunning = false; j.account.botStoppedReason = 'subscription_expired'; j.limits.engineOn = true; });
    await ctx.close();
  }

  // landscape phone, signed in and out
  { const reg = await post('/auth/register', { name: 'Neo Landscape', phone: rnd(), password: 'study2026!', acceptRisk: true });
    if (reg.json && reg.json.token) {
      const { ctx, page } = await open(844, 390, reg.json.token); const check = checker(page, 844, 'landscape-');
      await page.goto(BASE + '/'); await page.waitForSelector('.dash'); await check('activate');
      await page.click('.choose button.primary'); await page.waitForSelector('.addr'); await check('pay');
      await ctx.close();
      const v = await open(844, 390); const checkV = checker(v.page, 844, 'landscape-');
      await v.page.goto(BASE + '/'); await v.page.waitForSelector('.auth'); await checkV('first-screen');
      await v.page.goto(BASE + '/#/signup'); await v.page.waitForSelector('.auth'); await checkV('signup');
      await v.ctx.close();
    } else problems.push('landscape: could not register'); }

  // behaviour rules, once, at phone width
  { const { ctx, page } = await open(390, 800); const counts = {};
    page.on('request', (r) => { if (r.method() === 'POST') { const k = new URL(r.url()).pathname.replace(/[0-9a-f]{12,}/g, ':id'); counts[k] = (counts[k] || 0) + 1; } });
    const slow = () => page.route(/localhost:4011\/(auth|crypto|broker\/(connect|bot|disconnect))/, async (r) => { await new Promise((x) => setTimeout(x, 900)); r.continue(); });
    const triple = async (sel) => { const h = await page.locator(sel).first().elementHandle(); await page.evaluate((b) => { b.click(); b.click(); b.click(); }, h); await page.waitForTimeout(300); };
    // support details are not configured in the mock: the sign-in screen must not offer help that does not exist
    await page.goto(BASE + '/'); await page.waitForSelector('.auth');
    if (await page.locator('.auth-help').count()) problems.push('the sign-in screen offers help although no support details are set');
    await slow();
    await page.goto(BASE + '/#/signup'); await page.waitForSelector('.auth');
    await page.fill('input[autocomplete=name]', 'Dbl Tester'); await page.fill('input[type=email]', `dbl${Date.now()}@example.com`); await page.click('form button.primary'); await page.fill('input[inputmode=tel]', rnd()); await page.fill('input[autocomplete=new-password]', 'study2026!'); await page.check('.risk-accept input');
    await triple('form button.primary'); await page.waitForSelector('.stepper');
    await triple('.choose button.primary'); await page.waitForSelector('.addr');
    await page.fill('input[aria-label="Transaction ID"]', txid('1')); await triple('.tx-form button.primary'); await page.waitForSelector('.status-card.looking'); await page.waitForTimeout(500);
    for (const [k, n] of Object.entries({ '/auth/register': 1, '/crypto/start': 1, '/crypto/:id/txid': 1 })) if ((counts[k] || 0) !== n) problems.push(`double tap: ${k} was sent ${counts[k] || 0} times, expected ${n}`);
    await page.unroute(/localhost:4011\/(auth|crypto|broker\/(connect|bot|disconnect))/);
    await ctx.close(); }
  { // a signed-in subscriber: connect, save and start with triple taps; then the broker answers badly
    const reg = await post('/auth/register', { name: 'Neo Behave', phone: rnd(), password: 'study2026!', acceptRisk: true });
    const users = await post('/admin/users/list', { q: 'Behave' }, A); const uid = users.json.users.find((u) => u.name === 'Neo Behave').id; await post('/admin/users/give-days', { id: uid, days: 365 }, A);
    const { ctx, page } = await open(390, 800, reg.json.token); const counts = {};
    page.on('request', (r) => { if (r.method() === 'POST') { const k = new URL(r.url()).pathname; counts[k] = (counts[k] || 0) + 1; } });
    const triple = async (sel) => { const h = await page.locator(sel).first().elementHandle(); await page.evaluate((b) => { b.click(); b.click(); b.click(); }, h); await page.waitForTimeout(300); };
    await page.route(/localhost:4011\/broker\/(connect|bot\/start|bot\/settings)/, async (r) => { await new Promise((x) => setTimeout(x, 900)); r.continue(); });
    await page.goto(BASE + '/'); await page.waitForSelector('.dash'); await page.waitForTimeout(500);
    if (await page.locator('text=Continue to connect MT5').count()) await page.click('text=Continue to connect MT5');
    await page.fill('#mt-login', '12345678'); await page.fill('#mt-server', 'Pretend-Server'); await page.fill('#mt-pw', 'RealPw#77'); await triple('form button.primary'); await page.waitForSelector('.bot-acct', { timeout: 15000 });
    await page.waitForSelector('#bs-risk'); await triple('button:has-text("Save settings")'); await page.waitForTimeout(1500); await triple('button:has-text("Start the bot")'); await page.waitForSelector('button:has-text("Stop the bot")'); await page.waitForTimeout(400);
    for (const k of ['/broker/connect', '/broker/bot/settings', '/broker/bot/start']) if ((counts[k] || 0) !== 1) problems.push(`double tap: ${k} was sent ${counts[k] || 0} times, expected 1`);
    // the broker status cannot be loaded: a message and a Try again button, never a grey block that never ends
    await page.unroute(/localhost:4011\/broker\/(connect|bot\/start|bot\/settings)/);
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tb_q:')).forEach((k) => localStorage.removeItem(k)));   // the site now keeps the last answers on the device and shows them while the server is down; with nothing saved, the error card is what you see
    await page.route('**/broker/status', (r) => r.abort()); await page.reload(); await page.waitForSelector('.dash');
    await page.waitForSelector('button:has-text("Try again")', { timeout: 8000 }).catch(() => problems.push('when /broker/status cannot be loaded, the screen needs a Try again button'));
    await page.unroute('**/broker/status');
    await ctx.close(); }
  { // the server's plain-text rate limit answer must be explained, not "Something went wrong"
    const { ctx, page } = await open(390, 800);
    await page.route('**/auth/login', (r) => r.fulfill({ status: 429, contentType: 'text/plain', body: 'Too many requests, please try again later.' }));
    await page.goto(BASE + '/#/signin'); await page.waitForSelector('.auth'); await page.fill('input[inputmode=tel]', '0772123456'); await page.fill('input[type=password]', 'whatever1'); await page.click('form button.primary'); await page.waitForSelector('.note.bad');
    if (!/Too many tries/.test(await page.locator('.note.bad').innerText())) problems.push('a 429 without a message should say "Too many tries ..."');
    await ctx.close(); }

  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log(`audit passed: widths ${WIDTHS.join(', ')} px, text x${TEXT}: no overflow, clipped text, small targets (phones), tiny text or low contrast; double taps send one request`);
})().catch((e) => { console.error(e); process.exit(1); });
