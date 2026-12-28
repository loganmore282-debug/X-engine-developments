// Visual + layout review of the admin panel at 320 / 360 / 375 / 390 / 412 / 430 / 768 / 1024 / 1100 / 1250 / 1440 px, with larger system text
// (1.3x and 1.6x, like Android's "font size" setting), a phone turned sideways (844x390, 667x375, 915x412) and the on-screen keyboard (390x380).
// Real backend in memory, seeded with sample data AND the worst case on purpose (90-letter name with no spaces, 70-digit phone, 80-letter transaction id, 220-letter note).
// Saves screenshots to shots/r/<width>[@text size]-<name>.png and reports, per screen: sideways scrolling, elements poking out of the screen, text clipped,
// text under 12px, touch targets under 44px (phones/tablets), contrast under AA, controls without a name, and fixed bars that cover the end of the page.
// Run: cd admin/e2e && NODE_PATH=$(npm root -g) node responsive-shots.cjs
const fs = require('fs'); const path = require('path');
const H = require('./harness.cjs');
const { chromium } = require('playwright');
const problems = [];

// ---- the audit, run inside the page ----
function auditPage({ W, touch, bottomNav }) {
  const out = [];
  const de = document.documentElement;
  if (de.scrollWidth - innerWidth > 1) out.push('sideways scroll ' + (de.scrollWidth - innerWidth) + 'px');
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const hidden = (e) => e.closest('.sr') || (getComputedStyle(e).position === 'absolute' && getComputedStyle(e).clip !== 'auto');   // visually hidden labels for screen readers
  const scroller = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) return p; } return null; };
  const name = (e) => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : '') + (e.dataset && (e.dataset.act || e.dataset.a || e.dataset.f || e.dataset.tab) ? '[' + (e.dataset.act || e.dataset.a || e.dataset.f || e.dataset.tab) + ']' : '')).slice(0, 60);
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] == null ? 1 : p[3] }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = (e) => { const layers = []; for (let p = e; p; p = p.parentElement) { const c = parse(getComputedStyle(p).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let base = { r: 11, g: 13, b: 16 }; for (const c of layers.reverse()) base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) }; return base; };
  const seen = new Set();
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('svg') && e.tagName !== 'svg') continue;
    if (!vis(e) || hidden(e)) continue; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    if (!scroller(e) && cs.position !== 'fixed' && (r.right > innerWidth + 1 || r.left < -1)) out.push('pokes out of the screen: ' + name(e) + ' left ' + Math.round(r.left) + ' right ' + Math.round(r.right));
    const hasText = [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (hasText) {
      const fs = parseFloat(cs.fontSize); if (fs < 12) out.push('text under 12px: ' + name(e) + ' ' + fs + 'px "' + e.textContent.trim().slice(0, 20) + '"');
      if (!e.classList.contains('peek') && (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && e.scrollWidth > e.clientWidth + 1 && e.tagName !== 'INPUT') out.push('text cut off: ' + name(e) + ' ' + e.scrollWidth + '>' + e.clientWidth + ' "' + e.textContent.trim().slice(0, 30) + '"');
      if (e.tagName !== 'OPTION' && !e.closest(':disabled')) {
        const fg = parse(cs.color), bg = bgOf(e);
        if (fg) { const f2 = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) }; const L1 = lum(f2), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const large = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700); const k = cs.color + '|' + bg.r + bg.g + bg.b; if (ratio < (large ? 3 : 4.5) && !seen.has(k)) { seen.add(k); out.push('contrast ' + ratio.toFixed(2) + ' (AA needs ' + (large ? 3 : 4.5) + '): ' + name(e) + ' "' + e.textContent.trim().slice(0, 20) + '"'); } }
      }
    }
    if (e.matches('button, a.btn, input:not([type=hidden]), select, textarea, .tab')) {
      let hit = r; if (e.type === 'checkbox' && e.closest('label')) hit = e.closest('label').getBoundingClientRect();
      if (touch && (hit.height < 43.5 || (!e.matches('input, select, textarea') && hit.width < 43.5))) out.push('touch target under 44px: ' + name(e) + ' ' + Math.round(hit.width) + 'x' + Math.round(hit.height));
      if (e.matches('input:not([type=checkbox]):not([type=hidden]), select, textarea') && !((e.labels && e.labels.length) || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby'))) out.push('input without a label: ' + name(e));
      if (e.matches('button, a') && !(e.textContent.trim() || e.getAttribute('aria-label') || e.title)) out.push('button without a name: ' + name(e));
    }
  }
  // the end of the page must be reachable above the fixed bottom bar and the unsaved-changes bar
  const v = document.getElementById('view');
  if (v && !document.getElementById('app').classList.contains('hide')) {
    const y = scrollY; window.scrollTo(0, document.body.scrollHeight);
    const last = [...v.children].filter((c) => c.id !== 'savebar' && c.getBoundingClientRect().height > 0).pop();
    if (last) { const lb = last.getBoundingClientRect().bottom; const nav = document.querySelector('.nav'); const nb = bottomNav && nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().top : innerHeight; const sb = document.getElementById('savebar'); const top = Math.min(nb, sb && sb.getBoundingClientRect().height ? sb.getBoundingClientRect().top : innerHeight); if (lb > top + 1) out.push('the end of the page is covered by a bar: content ends ' + Math.round(lb) + ', bar starts ' + Math.round(top)); }
    window.scrollTo(0, y);
  }
  return [...new Set(out)];
}

(async () => {
  const h = await H.start(); const seeded = await H.seed(h, { many: true, worst: true });
  // conversations (one with a very long unbroken message), a few trades, an announcement: so the new screens are audited with real content
  { const reg = seeded.regs; const uid = async (phone) => (await h.post('/admin/users/list', { q: phone }, h.admin)).users[0].id;
    await h.post('/support/message', { text: 'Hello, my bot is not trading since this morning. ' + 'x'.repeat(120) + '\nCan you check the account please?' }, reg[0].token);
    await h.post('/support/message', { text: 'W'.repeat(200) }, reg[2].token); await h.post('/support/message', { text: 'Thank you!' }, reg[3].token);
    const t = await h.post('/admin/support/threads', {}, h.admin); await h.post('/admin/support/reply', { id: t.threads.find((x) => x.name === 'Grace Atim').id, text: 'You are welcome.' }, h.admin);
    const u1 = await uid('0701000001'), u3 = await uid('0701000003'); const T0 = Date.now();
    await h.db.collection('botTrades').insertMany([['EURUSD', 'buy', 12.4, 'take_profit', u1], ['XAUUSD', 'sell', -7.25, 'stop_loss', u1], ['GBPJPY', 'sell', null, null, u3], ['US30', 'buy', 3.1, 'engine', u3]].map(([sym, side, profit, why, user], i) => ({ userId: user, signalId: 'r' + i, symbol: sym, side, lots: 0.1, entry: 1.0851, sl: 1.08, tp: 1.095, status: profit == null ? 'open' : 'closed', createdAt: new Date(T0 - i * 3600e3), openedAt: new Date(T0 - i * 3600e3), closedAt: profit == null ? undefined : new Date(T0 - i * 1800e3), profit, closeReason: why || undefined })));
    await h.post('/admin/announcements', { title: 'Scheduled maintenance on Sunday at two in the morning', body: 'Trading is not affected. ' + 'y'.repeat(60) }, h.admin); }
  if (!process.env.ONLY) fs.rmSync('shots/r', { recursive: true, force: true }); fs.mkdirSync('shots/r', { recursive: true });
  const browser = await chromium.launch();
  const written = [];

  // the audit must really catch things: prove it on a page with a deliberate low-contrast line, a tiny button and an unlabeled input
  { const pg = await browser.newPage(); await pg.setContent('<body style="background:#111;margin:0"><p id=a style="color:#444;font-size:14px">low contrast</p><button style="width:20px;height:20px">x</button><input></body>'); await pg.setViewportSize({ width: 390, height: 800 });
    const r = await pg.evaluate(auditPage, { W: 390, touch: true, bottomNav: false }); const need = [/contrast/, /touch target/, /without a label/];
    for (const re of need) if (!r.some((x) => re.test(x))) problems.push('audit self-test: the audit did not notice a ' + re); await pg.close(); }

  const isWideW = (w) => w >= 1000;
  const FULL = ['login', 'wrong-key', 'dash', 'pay-review', 'pay-open', 'pay-all', 'pay-paid', 'pay-empty', 'support', 'support-conv', 'users', 'user-dlg', 'give-dlg', 'confirm-dlg', 'trades', 'ann', 'lang', 'more', 'settings', 'set-wallets', 'set-keys', 'set-engine', 'set-plans', 'set-symbols', 'set-news', 'set-risk', 'set-dirty', 'activity', 'lost-connection', 'error', 'loading'];
  const LITE = ['login', 'dash', 'support', 'support-conv', 'pay-review', 'pay-open', 'users', 'user-dlg', 'trades', 'ann', 'lang', 'settings', 'set-wallets', 'set-plans', 'activity'];
  const configs = [];
  for (const W of [320, 375, 412, 430, 1024, 1100, 1250]) configs.push({ W, Ht: W < 768 ? 800 : W < 1100 ? 1024 : 900, ts: 1, states: LITE });
  for (const W of [360, 390, 768, 1440]) configs.push({ W, Ht: W < 768 ? 800 : W < 1100 ? 1024 : 900, ts: 1, states: FULL });
  for (const W of [320, 360, 390, 768]) for (const ts of [1.3, 1.6]) configs.push({ W, Ht: W < 768 ? 800 : 1024, ts, states: LITE });
  configs.push({ W: 844, Ht: 390, ts: 1, land: true, states: LITE.concat(['set-dirty', 'confirm-dlg']) }, { W: 667, Ht: 375, ts: 1, land: true, states: LITE }, { W: 915, Ht: 412, ts: 1.3, land: true, states: LITE });
  configs.push({ W: 390, Ht: 380, ts: 1, keyboard: true, states: ['kb-settings', 'kb-risk', 'kb-give'] });
  const report = [];

  for (const c of configs) {
    const key0 = c.W + (c.land || c.keyboard ? 'x' + c.Ht : '') + (c.ts !== 1 ? '@' + c.ts : ''); if (process.env.ONLY && !process.env.ONLY.split(',').includes(key0)) continue;   // ONLY=390,768@1.6 re-runs just those screens
    const touch = c.W < 1100 || !!c.land; const phone = c.W < 768 && !c.land; const key = c.W + (c.land || c.keyboard ? 'x' + c.Ht : '') + (c.ts !== 1 ? '@' + c.ts : '');
    const ctx = await browser.newContext({ viewport: { width: c.W, height: c.Ht }, deviceScaleFactor: c.W < 768 ? 2 : 1, isMobile: c.W < 768 || !!c.land, hasTouch: touch, colorScheme: 'dark' });
    await ctx.addCookies([{ name: 'tbip', value: String(H.newAddress()), url: h.url }]);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(key + ' page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|Failed to fetch/.test(m.text())) problems.push(key + ' console: ' + m.text()); });
    const want = (n) => c.states.includes(n);
    const shot = async (n, full) => { await page.waitForTimeout(450); const f = `shots/r/${key}-${n}.png`; await page.screenshot({ path: f, fullPage: !!full }); written.push(path.resolve(f)); };
    const audit = async (n) => { const res = await page.evaluate(auditPage, { W: c.W, touch, bottomNav: phone }); for (const r of res) problems.push(`${key} ${n}: ${r}`); };
    const state = async (n, fn) => { if (!want(n)) return; await fn(); await shot(n); await audit(n); };
    const dismiss = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(150); if (await page.locator('.veil').count()) await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.veil')); };
    const view = (t, sel) => async () => { await H.goTab(page, t); await page.waitForSelector(sel); await page.waitForTimeout(250); };

    await page.goto(h.url + '/?ts=' + c.ts); await page.waitForSelector('#login:not(.hide)');
    await state('login', async () => {});
    await state('wrong-key', async () => { await page.fill('#key', 'wrong-key'); await page.click('#loginBtn'); await page.waitForFunction(() => document.querySelector('#loginErr').textContent.length > 0); });
    await page.fill('#key', H.KEY); await page.click('#loginBtn'); await page.waitForSelector('.cards'); await page.waitForSelector('#liveBox.on'); await page.waitForTimeout(500);
    if (c.keyboard) {
      await view('settings', '#save')(); await page.focus('#brandName'); await state('kb-settings', async () => { await page.waitForTimeout(200); if (!(await page.evaluate(() => document.documentElement.classList.contains('typing')))) problems.push(key + ': the bottom bar must step aside while typing'); });
      await page.locator('#riskText').scrollIntoViewIfNeeded(); await page.focus('#riskText'); await state('kb-risk', async () => {
        const f = await page.evaluate(() => ({ ta: document.querySelector('#riskText').getBoundingClientRect(), sb: document.querySelector('#savebar').getBoundingClientRect(), vh: innerHeight }));
        if (f.ta.top < 0 || f.ta.top > f.vh - 60 || f.sb.bottom > f.vh + 1) problems.push(key + ': the text box or the save bar is not in the visible area while typing ' + JSON.stringify({ ta: Math.round(f.ta.top), sb: Math.round(f.sb.bottom), vh: f.vh })); });
      await page.evaluate(() => document.activeElement.blur()); await view('users', '[data-u]')(); await page.click('[data-u] >> nth=2'); await page.waitForSelector('.dlg'); await page.click('[data-a=give]'); await page.waitForSelector('#gd'); await page.focus('#gd');
      await state('kb-give', async () => { await page.waitForTimeout(500); const go = await page.locator('#go').boundingBox(); if (go.y < 0 || go.y + go.height > c.Ht) problems.push(key + ': the Give days button is not reachable above the keyboard'); });
      await ctx.close(); report.push(key); continue;
    }
    await state('dash', async () => {});
    await H.goTab(page, 'pay'); await page.waitForSelector('.row'); await page.waitForTimeout(300);
    await state('pay-review', async () => {});
    if (want('pay-open') && await page.locator('.more:visible').count()) await state('pay-open', async () => { await page.locator('.more:visible').nth(1).click(); await page.locator('.more:visible').nth(2).click(); });
    await state('pay-all', async () => { await page.click('[data-f=all]'); await page.waitForSelector('.row'); });
    await state('pay-paid', async () => { await page.click('[data-f=paid]'); await page.waitForSelector('.row'); });
    await state('pay-empty', async () => { await page.fill('.toolbar input', 'zzzzqq'); await page.press('.toolbar input', 'Enter'); await page.waitForSelector('.empty'); });
    await state('support', view('support', '.trow'));
    await state('support-conv', async () => { await page.click('.trow >> nth=0'); await page.waitForSelector('#comp'); await page.waitForTimeout(300); });
    if (want('support-conv')) { if (phone || !isWideW(c.W)) await page.click('#cBack'); }
    await state('trades', view('trades', '.t.trd'));
    await state('ann', view('ann', '#aSend'));
    await state('lang', view('lang', '#usageBox .tile'));
    await state('more', async () => { if (await page.locator('#moreBtn').isVisible()) { await page.click('#moreBtn'); await page.waitForSelector('.mitem'); } });
    if (want('more') && await page.locator('.dlg .mitem').count()) await dismiss();
    await state('users', view('users', '[data-u]'));
    await state('user-dlg', async () => { await page.click('[data-u] >> nth=0'); await page.waitForSelector('.dlg'); });
    await state('give-dlg', async () => { await page.click('[data-a=give]'); await page.waitForSelector('#gd'); });
    if (want('give-dlg') || want('user-dlg')) await dismiss();
    if (want('confirm-dlg')) { await page.click('[data-u] >> nth=1'); await page.waitForSelector('.dlg'); await state('confirm-dlg', async () => { await page.click('[data-a=reset]'); await page.waitForSelector('[data-y]'); }); await dismiss(); }
    await state('settings', view('settings', '#newsBox'));
    const scrollTo = async (sel) => { await page.locator(sel).scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 170)); };
    await state('set-wallets', () => scrollTo('#w_tron'));
    await state('set-keys', () => scrollTo('#tronApiKey'));
    await state('set-engine', () => scrollTo('#runnerEnabled'));
    await state('set-plans', () => scrollTo('#plans'));
    await state('set-symbols', () => scrollTo('#syms'));
    await state('set-news', () => scrollTo('#n_on'));
    await state('set-risk', async () => { await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); });
    await state('set-dirty', async () => { await page.evaluate(() => window.scrollTo(0, 0)); await page.fill('#brandName', 'Pip Pilot Trading'); await page.evaluate(() => document.activeElement.blur()); });
    if (want('set-dirty')) { await page.click('#discard'); await page.waitForSelector('#save:disabled'); }
    await state('activity', view('activity', '.t.act'));
    // states that need a trick: the connection lost bar, an error page, the loading skeleton
    await state('lost-connection', async () => { await H.goTab(page, 'dash'); await page.waitForSelector('.cards'); h.state.cut = true; h.dropLive(); await page.waitForSelector('#connBar:not(.hide)', { timeout: 8000 }); });
    if (want('lost-connection')) { h.state.cut = false; await page.click('#connNow'); await page.waitForSelector('#liveBox.on', { timeout: 10000 }); }
    await state('error', async () => { h.state.fail = (p) => (p === '/admin/stats' ? 'status:500' : null); await H.goTab(page, 'users'); await H.goTab(page, 'dash'); await page.waitForSelector('#retry'); h.state.fail = null; });
    if (want('error')) { await page.click('#retry'); await page.waitForSelector('.cards'); }
    if (want('loading')) { h.state.delay = 1800; await H.goTab(page, 'users'); await page.waitForSelector('.pg-load .compass'); await page.waitForTimeout(250); await page.screenshot({ path: `shots/r/${key}-loading.png` }); written.push(path.resolve(`shots/r/${key}-loading.png`)); await audit('loading'); await page.waitForSelector('[data-u]'); h.state.delay = 0; }
    await ctx.close(); report.push(key);
  }
  await browser.close(); h.close();
  fs.writeFileSync('shots/r/_files.txt', written.join('\n') + '\n');
  console.log('screens reviewed: ' + report.join(', '));
  if (problems.length) { console.error('PROBLEMS:\n' + [...new Set(problems)].join('\n')); process.exit(1); }
  console.log('responsive review clean'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
