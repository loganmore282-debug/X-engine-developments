// Drives the built website like a new user: landing, create account (with inline errors), pick a coin, pay (pretend chain), see the confirmation.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174';
fs.mkdirSync('e2e-shots', { recursive: true });
const PHONE = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
(async () => {
  const browser = await chromium.launch();
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console error: ' + m.text()); });
  const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: `e2e-shots/${n}.png` }); };
  await page.goto(BASE + '/');
  await page.waitForSelector('.hero'); await shot('01-landing');
  if ((await page.locator('.sym').count()) < 8) problems.push('the landing page should list the eight symbols');
  // scroll the page so the reveal animations run, then take the full-page picture
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo({ top: 0, behavior: 'instant' }); });
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e-shots/01b-landing-full.png', fullPage: true });
  const price = await page.locator('.price-fig').first().innerText();
  if (!/\$120\s+per year/.test(price.replace(/\n/g, ' '))) problems.push('the price card should read $120 per year from the data, got: ' + price);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push('horizontal scroll on the landing page at 390px');
  // FAQ accordion
  await page.click('#faq-b1'); if ((await page.getAttribute('#faq-b1', 'aria-expanded')) !== 'true') problems.push('the FAQ should open when clicked');
  await page.click('.hero-cta .btn.primary'); await page.waitForSelector('.auth');
  await page.click('form button.primary'); await page.waitForSelector('.field-err'); await shot('02-auth-error');
  if ((await page.locator('.field-err').count()) < 4) problems.push('empty sign-up should show four inline errors (name, phone, password and the risk warning)');
  await page.fill('input[autocomplete=name]', 'Amina Nakato'); await page.fill('input[inputmode=tel]', PHONE); await page.fill('input[autocomplete=new-password]', 'study2026!');
  await page.waitForSelector('.bars.s4, .bars.s3');
  // The Trading Risk Warning must be accepted: without the tick the account is not created.
  await page.click('form button.primary'); await page.waitForSelector('[id$="-risk-err"]');
  if ((await page.locator('.stepper').count()) !== 0) problems.push('sign-up must not go ahead without accepting the risk warning');
  await page.click('.risk-accept summary'); await shot('02b-auth-filled'); await page.check('.risk-accept input');
  await page.click('form button.primary'); await page.waitForSelector('.stepper'); if (await page.locator('.foot-risk').count()) problems.push('the big risk warning block must not show in the signed-in footer');
  await page.click('.tabs .tab:has-text("Profile")'); await page.waitForSelector('.me-card'); if (!/trading risk/i.test(await page.locator("#me-risk-t").innerText()) || (await page.locator('.x-risk p').innerText()).length < 40) problems.push('the risk warning must be an always-visible card in Profile');
  await page.click('.tabs .tab:has-text("Home")'); await page.waitForSelector('.stepper'); await shot('03-activate');
  await page.click('.coin-btn:has-text("USDC")'); await shot('04-usdc-networks');
  await page.click('.coin-btn:has-text("USDT")');
  await page.click('.net-btn:has-text("TRC-20")');
  await page.click('button.primary:has-text("Pay with")'); await page.waitForSelector('.addr'); await shot('05-pay');
  const amount = await page.locator('.amt-n').innerText();
  if (!/^120\.\d\d$/.test(amount)) problems.push('amount should be 120 plus cents, got ' + amount);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push('horizontal scroll on the pay screen at 390px');
  await page.click('button:has-text("Copy address")'); await page.waitForSelector('button:has-text("Address copied")');
  await page.screenshot({ path: 'e2e-shots/05b-pay-full.png', fullPage: true });
  await page.fill('input[aria-label="Transaction ID"]', 'abc'); await page.click('.tx-form button.primary'); await page.waitForSelector('#txid-err'); await shot('05c-txid-error');
  await page.fill('input[aria-label="Transaction ID"]', 'a'.repeat(63) + '1'); await page.click('.tx-form button.primary'); await page.waitForSelector('.status-card.looking'); await shot('06-not-found');
  await page.reload(); await page.waitForSelector('.stepper');
  if (await page.locator('.status-card').count() === 0) problems.push('a payment that is waiting should come back after a reload');
  await ctx.close();
  // happy path in a clean session
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p2 = await ctx2.newPage(); p2.on('pageerror', (e) => problems.push('page error: ' + e.message));
  const shot2 = async (n) => { await p2.waitForTimeout(700); await p2.screenshot({ path: `e2e-shots/${n}.png` }); };
  const PHONE2 = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
  await p2.goto(BASE + '/#/signup'); await p2.waitForSelector('.auth');
  await p2.fill('input[autocomplete=name]', 'Brian Okello'); await p2.fill('input[inputmode=tel]', PHONE2); await p2.fill('input[autocomplete=new-password]', 'study2026'); await p2.check('.risk-accept input');
  await p2.click('form button.primary'); await p2.waitForSelector('.stepper');
  await p2.click('button.primary:has-text("Pay with")'); await p2.waitForSelector('.addr');
  const API = process.env.API_URL || 'http://localhost:4011';
  const tokenOf = () => p2.evaluate(() => localStorage.getItem('tb_token'));
  const poke = async (id) => { await p2.waitForTimeout(10500); /* the server asks the chain at most every 10 s per payment */ const t = await tokenOf(); await fetch(`${API}/payments/${id}/status`, { headers: { Authorization: 'Bearer ' + t } }); }; // makes the server re-read the chain
  const setConf = (n) => fetch(process.env.CTL_URL || 'http://localhost:4012', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n }) });
  await p2.waitForSelector('.live-dot.on', { timeout: 8000 }).catch(() => problems.push('the Live dot should turn green once the stream connects'));
  await setConf(3);
  await p2.fill('input[aria-label="Transaction ID"]', 'c'.repeat(63) + '7'); await p2.click('.tx-form button.primary');
  await p2.waitForSelector('.status-card.confirming'); await shot2('06b-confirming');
  if (!(await p2.locator('.bar-meta').innerText()).includes('3 of 19')) problems.push('confirming should show 3 of 19, got ' + (await p2.locator('.bar-meta').innerText()));
  const payId = await p2.evaluate(async (a) => { const t = localStorage.getItem('tb_token'); const r = await fetch(a + '/payments/mine', { headers: { Authorization: 'Bearer ' + t } }); return (await r.json()).payments[0].id; }, API);
  // LIVE: the server learns of more confirmations; the bar must move without us touching the page
  await setConf(12); await poke(payId);
  await p2.waitForFunction(() => /12 of 19/.test(document.querySelector('.bar-meta')?.textContent || ''), null, { timeout: 6000 }).catch(() => problems.push('LIVE: the confirmations bar did not move to 12 of 19 by itself'));
  await shot2('06c-confirming-12');
  await setConf(30); await poke(payId);
  await p2.waitForSelector('.tick', { timeout: 6000 }).catch(() => problems.push('LIVE: the Confirmed screen did not appear by itself when the payment was paid'));
  await shot2('07-confirmed');
  await p2.click('text=Continue to connect MT5'); await p2.waitForSelector('text=Connect your MT5 account'); await shot2('08-connect');
  await p2.screenshot({ path: 'e2e-shots/08b-dashboard-full.png', fullPage: true });
  // LIVE: signing in on another device signs this one out and says why
  const lr = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: PHONE2, password: 'study2026' }) });
  if (!lr.ok) problems.push('could not sign in from the second device: ' + lr.status);
  await p2.waitForSelector('.auth', { timeout: 6000 }).catch(() => problems.push('LIVE: signing in elsewhere should sign this device out'));
  await shot2('08c-signed-out');
  await p2.fill('input[inputmode=tel]', '+256' + PHONE2.slice(1)); await p2.fill('input[type=password]', 'study2026'); await p2.click('form button.primary');
  await p2.waitForSelector('.stepper li.now:has-text("Connect")'); await shot2('09-signed-back-in');
  await ctx2.close();
  // desktop
  const d = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const dp = await d.newPage(); await dp.goto(BASE + '/'); await dp.waitForSelector('.hero'); await dp.waitForTimeout(1500); await dp.screenshot({ path: 'e2e-shots/10-desktop.png' });
  await dp.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo({ top: 0, behavior: 'instant' }); });
  await dp.waitForTimeout(600); await dp.screenshot({ path: 'e2e-shots/10b-desktop-full.png', fullPage: true });
  // small phone, reduced motion
  const s = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  const sp = await s.newPage(); await sp.goto(BASE + '/'); await sp.waitForSelector('.hero'); await sp.waitForTimeout(400);
  if (await sp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push('horizontal scroll at 320px');
  await sp.screenshot({ path: 'e2e-shots/11-320-reduced.png', fullPage: true });
  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('the website works end to end');
})().catch((e) => { console.error(e); process.exit(1); });
