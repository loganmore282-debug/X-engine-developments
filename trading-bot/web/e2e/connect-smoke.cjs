// Drives the Connect and Run screens in a browser against the REAL backend + a pretend MetaApi (start the mock server with MOCK_METAAPI=1).
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011';
fs.mkdirSync('e2e-shots', { recursive: true });
const post = async (path, body, token) => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
(async () => {
  const problems = [];
  const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = adm.json.token || adm.json.adminToken;
  const phone = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
  const reg = await post('/auth/register', { name: 'Neo Tester', phone, password: 'study2026!', acceptRisk: true });
  const users = await post('/admin/users/list', { q: 'Neo' }, A); const uid = (users.json.users || []).find((u) => u.phone && phone.endsWith(String(u.phone).slice(-9))).id;
  if ((await post('/admin/users/give-days', { id: uid, days: 365 }, A)).status !== 200) throw new Error('could not give days');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((t) => { try { localStorage.setItem('tb_token', t); } catch (e) {} }, reg.json.token);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console error: ' + m.text()); });
  const shot = async (n) => { await page.waitForTimeout(600); await page.screenshot({ path: `e2e-shots/${n}.png` }); };
  await page.goto(BASE + '/');
  await page.waitForSelector('.dash'); await page.waitForSelector('text=Continue to connect MT5').catch(() => {});
  if (await page.locator('text=Continue to connect MT5').count()) await page.click('text=Continue to connect MT5');
  else if (await page.locator('.stepper').count()) { /* already on step 4 */ }
  await page.waitForSelector('text=Connect your MT5 account'); await shot('10-connect-form');
  if (await page.locator('text=Opens after demo testing').count()) problems.push('linking should be open when a token is saved');
  await page.click('text=Connect account'); await page.waitForSelector('.field-err');
  if ((await page.locator('.field-err').count()) < 3) problems.push('an empty connect form should show three inline errors'); await shot('11-connect-errors');
  // wrong password
  await page.fill('#mt-login', '12345678'); await page.fill('#mt-server', 'Pretend-Server'); await page.fill('#mt-pw', 'BADPW');
  await page.click('text=Connect account'); await page.waitForSelector('.note.bad');
  const bad = await page.locator('.note.bad').first().innerText(); if (!/Invalid MT5 password/.test(bad) || bad.includes('BADPW')) problems.push('a wrong password should say "Invalid MT5 password" without echoing it, got: ' + bad); await shot('12-connect-bad-password');
  // right password
  await page.fill('#mt-pw', 'RealPw#77'); await page.click('text=Connect account');
  await page.waitForSelector('text=Run the bot', { timeout: 15000 }).catch(() => problems.push('after linking, the Run screen should open'));
  await page.waitForSelector('.acct', { timeout: 8000 }).catch(() => problems.push('the account card should show'));
  const acct = await page.locator('.acct').first().innerText(); if (!/1,000\.00/.test(acct) || !/Demo account/.test(acct) || !/Connected/.test(acct)) problems.push('the account card should show balance 1,000.00, Demo account and Connected, got: ' + acct.replace(/\n/g, ' '));
  if (await page.locator('text=RealPw').count()) problems.push('the password must never appear on the page');
  if ((await page.evaluate(() => JSON.stringify(localStorage))).includes('RealPw')) problems.push('the password must never be stored in the browser');
  await shot('13-run-connected');
  if (!(await page.locator('.map-list').innerText()).includes('XAUUSDm')) problems.push('XAUUSD should map to XAUUSDm');
  // EURUSD ambiguous -> choose
  const sel = page.locator('.map-list select'); if (!(await sel.count())) problems.push('EURUSD should ask the user to choose between EURUSD and EURUSDm'); else { await sel.first().selectOption('EURUSD'); await page.waitForTimeout(500); }
  // the bot's own settings: risk, how picky, which pairs
  await page.waitForSelector('#bs-risk'); await page.fill('#bs-risk', '5');
  await page.waitForSelector('text=Enter a number from 0.1 to'); await shot('13b-risk-too-high');
  if (!(await page.locator('button:has-text("Save settings")').isDisabled())) problems.push('Save should be disabled while the risk is out of range');
  await page.fill('#bs-risk', '0.3'); await page.click('label.mode:has-text("Careful")'); await page.click('.chip.pick:has-text("GBPJPY")'); await page.click('text=Save settings');
  await page.waitForSelector('text=Saved. The bot uses this'); await shot('13c-settings-saved');
  await page.reload(); await page.waitForSelector('#bs-risk'); if ((await page.inputValue('#bs-risk')) !== '0.3') problems.push('the saved risk should still be 0.3 after a reload');
  if (!(await page.locator('label.mode.on:has-text("Careful")').count())) problems.push('the saved mode (Careful) should still be selected after a reload');
  if (await page.locator('.chip.pick.on:has-text("GBPJPY")').count()) problems.push('GBPJPY was switched off and should stay off');
  if (!(await page.locator('text=trading engine is not switched on yet').count())) problems.push('users should be told when the engine is not switched on');
  if (!(await page.locator('.feed').count())) problems.push('the activity feed should show');
  await page.waitForSelector('text=Start the bot'); await page.click('text=Start the bot');
  await page.waitForSelector('text=Stop the bot').catch(() => problems.push('the bot should start')); await page.waitForSelector('.state.ok >> text=Running').catch(() => problems.push('the pill should say Running')); await shot('14-bot-running');
  // LIVE: an admin removes the plan; the open page moves to "Activate" by itself and the server has stopped the bot (not closed anything)
  await post('/admin/users/remove-sub', { id: uid }, A);
  await page.waitForSelector('text=Activate your account', { timeout: 10000 }).catch(() => problems.push('LIVE: when the plan is removed the open page should move to the Activate screen'));
  const stat = await (await fetch(API + '/broker/status', { headers: { Authorization: 'Bearer ' + reg.json.token } })).json();
  if (stat.account.botRunning !== false || stat.account.botStoppedReason !== 'subscription_expired') problems.push('the server should have stopped the bot with reason subscription_expired, got ' + JSON.stringify([stat.account.botRunning, stat.account.botStoppedReason]));
  await shot('15-expired-live');
  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('connect and run screens work end to end');
})().catch((e) => { console.error(e); process.exit(1); });
