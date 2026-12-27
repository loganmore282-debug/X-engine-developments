// Checks every important screen at several phone widths for anything wider than the screen (the bug a real phone showed on the Connect form).
// Needs the mock server with MOCK_METAAPI=1 and the built site on 4174. Run: NODE_PATH=$(npm root -g) node e2e/overflow-audit.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011';
fs.mkdirSync('e2e-shots/audit', { recursive: true });
const post = async (path, body, token) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); let json = null; try { json = await r.json(); } catch (e) {} return { status: r.status, json }; };
const WIDTHS = (process.env.WIDTHS || '320,360,375,390,412,430,768').split(',').map(Number);
const TEXT = Number(process.env.TEXT || 1);   // 1.3 imitates a phone set to larger text
(async () => {
  const problems = []; const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = adm.json.token || adm.json.adminToken;
  const browser = await chromium.launch();
  const measure = () => {
    const vw = document.documentElement.clientWidth; const out = [];
    if (document.documentElement.scrollWidth > vw + 1) out.push('page scrolls sideways: ' + document.documentElement.scrollWidth + ' > ' + vw);
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      let p = el, clipped = false; while ((p = p.parentElement) && p !== document.body) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX) && p.getBoundingClientRect().right <= vw + 1) { clipped = true; break; } }
      if (!clipped && r.right > vw + 1 && getComputedStyle(el).position !== 'fixed') out.push((el.tagName.toLowerCase() + '.' + String(el.className).split(' ').join('.') + (el.id ? '#' + el.id : '')) + ' right=' + Math.round(r.right) + ' (screen ' + vw + ')');
    }
    return [...new Set(out)].slice(0, 6);
  };
  for (const w of WIDTHS) {
    const phone = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
    const reg = await post('/auth/register', { name: 'Neo Tester With A Rather Long Name', phone, password: 'study2026!', acceptRisk: true });
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage(); page.on('pageerror', (e) => problems.push(`${w}: page error ${e.message}`));
    if (TEXT !== 1) await page.addInitScript((z) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = (16 * z) + 'px'; }); }, TEXT);
    const check = async (name) => { await page.waitForTimeout(500); const m = await page.evaluate(measure); if (m.length) problems.push(`${w}px ${name}: ${m.join(' | ')}`); await page.screenshot({ path: `e2e-shots/audit/${w}-${name}.png`, fullPage: true }); };
    await page.goto(BASE + '/'); await page.waitForSelector('.hero, h1'); await check('landing');
    await page.goto(BASE + '/#/signup').catch(() => {}); await page.click('text=Create account').catch(() => {}); await check('signup');
    // signed in, no plan yet: activation
    await ctx.addInitScript((t) => { try { localStorage.setItem('tb_token', t); } catch (e) {} }, reg.json.token);
    await page.goto(BASE + '/'); await page.waitForSelector('.dash'); await check('activate');
    const users = await post('/admin/users/list', { q: 'Neo' }, A); const uid = (users.json.users || []).find((u) => u.phone && phone.endsWith(String(u.phone).slice(-9))).id;
    await post('/admin/users/give-days', { id: uid, days: 365 }, A);
    await page.goto(BASE + '/'); await page.waitForSelector('.dash'); await page.waitForTimeout(600);
    if (await page.locator('text=Continue to connect MT5').count()) await page.click('text=Continue to connect MT5');
    await page.waitForSelector('text=Connect your MT5 account'); await check('connect-form');
    await page.click('text=Connect account'); await page.waitForSelector('.field-err'); await check('connect-errors');
    await page.fill('#mt-login', '223758143'); await page.fill('#mt-server', 'Exness-MT5Real30-Very-Long-Server-Name'); await page.fill('#mt-pw', 'SomePw#12345');
    await page.route('**/broker/connect', async (r) => { await new Promise((x) => setTimeout(x, 2500)); r.continue(); });
    await page.click('text=Connect account'); await page.waitForTimeout(500); await check('connecting');
    await page.waitForSelector('.acct', { timeout: 15000 }).catch(() => {}); await check('run');
    await ctx.close();
  }
  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('no screen is wider than the phone at ' + WIDTHS.join(', ') + ' px');
})().catch((e) => { console.error(e); process.exit(1); });
