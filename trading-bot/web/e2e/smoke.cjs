// Drives the built website like a new user: sign-in, create account (with inline errors), pick a coin, pay (pretend chain), see the confirmation.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174';
fs.mkdirSync('e2e-shots', { recursive: true });
const PHONE = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
const MAIL = `amina${Date.now()}@example.com`;
(async () => {
  const browser = await chromium.launch();
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console error: ' + m.text()); });
  const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: `e2e-shots/${n}.png` }); };
  await page.goto(BASE + '/');
  // there is no landing page: a visitor starts at the sign-in form, and creates an account from there
  await page.waitForSelector('.auth'); await shot('01-signin');
  if (!/^Welcome back/.test(await page.locator('.auth-title').innerText())) problems.push('a visitor should start on the sign-in form');
  if (await page.locator('.hero, .price-fig, footer').count()) problems.push('the landing page and its footer must be gone');
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push('horizontal scroll on the sign-in page at 390px');
  await page.click('.switch-line button'); await page.waitForSelector('input[autocomplete=name]');
  if (!/\$120 per year/.test(await page.locator('.auth .sub').innerText())) problems.push('the sign-up form should say what activation costs, from the data');
  await page.click('form button.primary'); await page.waitForSelector('.field-err'); await shot('02-auth-error');
  if ((await page.locator('.field-err').count()) !== 2) problems.push('the first step of an empty sign-up should show two inline errors (name and email)');
  await page.fill('input[autocomplete=name]', 'Amina Nakato'); await page.fill('input[type=email]', MAIL); await page.click('form button.primary'); await page.waitForSelector('input[inputmode=tel]');
  await page.click('form button.primary'); await page.waitForSelector('.field-err'); if ((await page.locator('.field-err').count()) !== 3) problems.push('the second step should show three (phone, password and the risk warning)');
  await page.click('button:text-is("Back")'); if ((await page.inputValue('input[autocomplete=name]')) !== 'Amina Nakato') problems.push('Back must keep what was typed'); await page.click('form button.primary');
  await page.fill('input[inputmode=tel]', PHONE); await page.fill('input[autocomplete=new-password]', 'study2026!');
  await page.waitForSelector('.bars.s4, .bars.s3');
  // The Trading Risk Warning must be accepted: without the tick the account is not created.
  await page.click('form button.primary'); await page.waitForSelector('[id$="-risk-err"]');
  if ((await page.locator('.stepper').count()) !== 0) problems.push('sign-up must not go ahead without accepting the risk warning');
  for (const d of ['risk', 'terms', 'privacy']) { await page.click(`.risk-accept a[data-doc=${d}]`); await page.waitForSelector('.h-sheet[open]'); if ((await page.locator('.h-sheet').innerText()).length < 200) problems.push('the ' + d + ' text should open in a sheet'); await page.keyboard.press('Escape'); await page.waitForSelector('.h-sheet', { state: 'detached' }); }
  if (await page.locator('.risk-accept input').isChecked()) problems.push('reading a document must not tick the box');
  // every country can be picked: search by name, by code, and by typing a full international number
  await page.click('.phone-cc'); await page.waitForSelector('.cc-list button'); if ((await page.locator('.cc-list button').count()) < 240) problems.push('the country list should hold every country');
  await page.fill('.cc-search input', 'kenya'); await page.click('.cc-list button:has-text("+254")'); if (!/\+254/.test(await page.locator('.phone-cc').innerText())) problems.push('choosing Kenya should show +254');
  await page.fill('input[inputmode=tel]', '123'); await page.locator('input[inputmode=tel]').blur(); await page.waitForSelector('.field-err');
  await page.fill('input[inputmode=tel]', '+447400123456'); await page.waitForFunction(() => /\+44/.test(document.querySelector('.phone-cc').textContent), null, { timeout: 2000 }).catch(() => problems.push('typing +44 should pick the United Kingdom'));
  await page.click('.phone-cc'); await page.fill('.cc-search input', '256'); await page.click('.cc-list button:has-text("+256")'); await page.fill('input[inputmode=tel]', PHONE);
  await shot('02b-auth-filled'); await page.check('.risk-accept input');
  await page.click('form button.primary'); await page.waitForSelector('.stepper');
  await page.click('.tabs .tab:has-text("Account")'); await page.waitForSelector('.me-card'); if (await page.locator('footer, .x-risk').count()) problems.push('the risk card and the footer line must be gone from the signed-in screens');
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
  // the details can be changed, the email signs in, and the legal pages open signed in and signed out
  await page.click('.tabs .tab:has-text("Account")'); await page.waitForSelector('.me-card'); if (!(await page.locator('.me-facts').innerText()).includes(MAIL) || !/\+256/.test(await page.locator('.me-facts').innerText())) problems.push('the account card should show the email and the number with its country code');
  await page.click('.me-edit'); await page.waitForSelector('.edit-form'); await page.fill('.edit-form input[autocomplete=name]', 'Amina K Nakato'); await page.click('.edit-form button.primary'); await page.waitForSelector('.me-card h2:has-text("Amina K Nakato")', { timeout: 5000 }).catch(() => problems.push('the new name should show on the account card')); await page.keyboard.press('Escape');
  for (const [h, n] of [['about', 'About us'], ['terms', 'Terms and Conditions'], ['privacy', 'Privacy Policy'], ['cookies', 'Cookies Policy']]) { await page.goto(BASE + '/#/' + h); await page.waitForSelector(`h1:has-text("${n}")`, { timeout: 5000 }).catch(() => problems.push('signed in, the page should open: ' + n)); }
  await page.goto(BASE + '/#/me'); await page.click('button:has-text("Log out")'); await page.waitForSelector('.auth'); await page.click('.auth-legal a:has-text("About us")'); await page.waitForSelector('.ab-hero'); await page.click('.x-back'); await page.waitForSelector('.auth'); await page.click('.auth-legal a:has-text("Privacy")'); await page.waitForSelector('h1:has-text("Privacy Policy")'); await page.goto(BASE + '/#/signin'); await page.waitForSelector('.auth');
  await page.click('.x-seg button:has-text("Email")'); await page.fill('input[type=email]', MAIL.toUpperCase()); await page.fill('input[autocomplete=current-password]', 'study2026!'); await page.click('form button.primary'); await page.waitForSelector('.tabs', { timeout: 6000 }).catch(() => problems.push('the email should sign in too'));
  await ctx.close();
  // happy path in a clean session
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p2 = await ctx2.newPage(); p2.on('pageerror', (e) => problems.push('page error: ' + e.message));
  const shot2 = async (n) => { await p2.waitForTimeout(700); await p2.screenshot({ path: `e2e-shots/${n}.png` }); };
  const PHONE2 = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
  await p2.goto(BASE + '/#/signup'); await p2.waitForSelector('.auth');
  await p2.fill('input[autocomplete=name]', 'Brian Okello'); await p2.fill('input[type=email]', 'b' + MAIL); await p2.click('form button.primary'); await p2.fill('input[inputmode=tel]', PHONE2); await p2.fill('input[autocomplete=new-password]', 'study2026'); await p2.check('.risk-accept input');
  await p2.click('form button.primary'); await p2.waitForSelector('.stepper');
  await p2.click('button.primary:has-text("Pay with")'); await p2.waitForSelector('.addr');
  const API = process.env.API_URL || 'http://localhost:4011';
  const tokenOf = () => p2.evaluate(() => localStorage.getItem('tb_token'));
  const poke = async (id) => { await p2.waitForTimeout(10500); /* the server asks the chain at most every 10 s per payment */ const t = await tokenOf(); await fetch(`${API}/payments/${id}/status`, { headers: { Authorization: 'Bearer ' + t } }); }; // makes the server re-read the chain
  const setConf = (n) => fetch(process.env.CTL_URL || 'http://localhost:4012', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n }) });
  await p2.waitForSelector('[data-live=on]', { timeout: 8000 }).catch(() => problems.push('the live line should turn green once the stream connects'));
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
  const dp = await d.newPage(); await dp.goto(BASE + '/'); await dp.waitForSelector('.auth'); await dp.waitForTimeout(1500); await dp.screenshot({ path: 'e2e-shots/10-desktop.png' });
  await dp.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo({ top: 0, behavior: 'instant' }); });
  await dp.waitForTimeout(600); await dp.screenshot({ path: 'e2e-shots/10b-desktop-full.png', fullPage: true });
  // small phone, reduced motion
  const s = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  const sp = await s.newPage(); await sp.goto(BASE + '/'); await sp.waitForSelector('.auth'); await sp.waitForTimeout(400);
  if (await sp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push('horizontal scroll at 320px');
  await sp.screenshot({ path: 'e2e-shots/11-320-reduced.png', fullPage: true });
  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('the website works end to end');
})().catch((e) => { console.error(e); process.exit(1); });
