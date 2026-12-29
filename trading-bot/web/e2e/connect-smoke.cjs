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
  // Chrome offers to save (and fills in) every real password box: this one is another company's password, so it is a hidden text box
  const pwKind = () => page.locator('#mt-pw').evaluate((e) => [e.type, getComputedStyle(e).webkitTextSecurity].join());
  if ((await pwKind()) !== 'text,disc') problems.push('the MT5 password box should be a text box drawn as dots, got ' + await pwKind());
  await page.click('button[aria-label="Show password"]'); if ((await pwKind()) !== 'text,none') problems.push('the eye should show the password'); await page.click('button[aria-label="Hide password"]');
  // presses a button whose request is slow and checks that it does not change size while it works
  const sameSize = async (name, path) => {
    await page.route('**' + path, async (r) => { await new Promise((x) => setTimeout(x, 700)); r.continue(); }); const b = page.locator(`button.btn:has-text("${name}")`).first(); await b.scrollIntoViewIfNeeded(); const h = await b.elementHandle(); const a = await h.boundingBox();
    await h.click(); await page.waitForSelector('button.is-busy .spin'); const z = await h.boundingBox(); if (!z || Math.abs(a.width - z.width) > 0.5 || Math.abs(a.height - z.height) > 0.5) problems.push(`"${name}" changed size while working: ${JSON.stringify([a, z])}`); await page.unroute('**' + path);
  };
  if (await page.locator('text=Opens after demo testing').count()) problems.push('linking should be open when a token is saved');
  await page.click('text=Connect account'); await page.waitForSelector('.field-err');
  if ((await page.locator('.field-err').count()) < 3) problems.push('an empty connect form should show three inline errors'); await shot('11-connect-errors');
  // wrong password
  await page.fill('#mt-login', '12345678'); await page.fill('#mt-server', 'Pretend-Server'); await page.fill('#mt-pw', 'BADPW');
  await page.click('text=Connect account'); await page.waitForSelector('.note.bad');
  const bad = await page.locator('.note.bad').first().innerText(); if (!/Invalid MT5 password/.test(bad) || bad.includes('BADPW')) problems.push('a wrong password should say "Invalid MT5 password" without echoing it, got: ' + bad); await shot('12-connect-bad-password');
  // right password
  if ((await page.inputValue('#mt-login')) !== '12345678' || (await page.inputValue('#mt-server')) !== 'Pretend-Server') problems.push('after a failed try the login and server should still be filled in');
  // the button must keep exactly its size while it works
  await page.route('**/broker/connect', async (r) => { await new Promise((x) => setTimeout(x, 1200)); r.continue(); }); await page.waitForTimeout(400);
  const btn = page.locator('form button.primary'); const b0 = await btn.boundingBox();
  await page.fill('#mt-pw', 'RealPw#77'); await page.click('text=Connect account'); await page.waitForSelector('form button.is-busy .spin'); const b1 = await btn.boundingBox(); if (Math.abs(b0.width - b1.width) > 0.5 || Math.abs(b0.height - b1.height) > 0.5) problems.push(`the busy button changed size: ${b0.width}x${b0.height} to ${b1.width}x${b1.height}`); await shot('12b-connect-busy');
  await page.waitForSelector('text=Run the bot', { timeout: 15000 }).catch(() => problems.push('after linking, the Run screen should open'));
  if (!/Demo[\s\S]*12345678[\s\S]*Connected/.test(await page.locator('.bot-acct').innerText().catch(() => ''))) problems.push('the Bot tab should name the linked account and say Connected');
  await page.click('.bot-acct'); await page.waitForSelector('.acct', { timeout: 8000 }).catch(() => problems.push('the account card should show on MT5'));
  const acct = await page.locator('.acct').first().innerText(); if (!/1,000\.00/.test(acct) || !/Demo account/.test(acct) || !/Connected/.test(acct)) problems.push('the account card should show balance 1,000.00, Demo account and Connected, got: ' + acct.replace(/\n/g, ' '));
  await page.click('.tabs .tab:has-text("Bot")'); await page.waitForSelector('text=Run the bot');
  if (await page.locator('text=RealPw').count()) problems.push('the password must never appear on the page');
  if ((await page.evaluate(() => JSON.stringify(localStorage))).includes('RealPw')) problems.push('the password must never be stored in the browser');
  await shot('13-run-connected');
  // Pairs: the broker's own names, a choice when there are two, and a switch for each pair
  const view = (n) => page.click(`.x-seg-top button:has-text("${n}")`); const row = (n) => page.locator(`.pr[data-pair="${n}"]`);
  if (!/2 pairs need|One pair needs|pairs need/.test(await page.locator('.panel').first().innerText())) problems.push('Control should say that a pair needs a choice');
  await view('Pairs'); await page.waitForSelector('.pr'); if (!(await row('XAUUSD').innerText()).includes('XAUUSDm')) problems.push('XAUUSD should show the broker name XAUUSDm');
  const ask = row('EURUSD').locator('.pr-ask button:text-is("EURUSD")'); if (!(await ask.count())) problems.push('EURUSD should ask the user to choose between EURUSD and EURUSDm'); else { await ask.click(); await row('EURUSD').locator('.pr-ask').waitFor({ state: 'detached', timeout: 4000 }).catch(() => problems.push('after choosing, the question should go away')); }
  const sws = () => page.locator('.pr-sw[aria-checked=true]').count(); const before = await sws();
  await row('GBPJPY').locator('.pr-sw').click(); await page.waitForFunction((n) => document.querySelectorAll('.pr-sw[aria-checked=true]').length === n - 1, before, { timeout: 4000 }).catch(() => problems.push('a switch should turn one pair off')); await shot('13a-pairs');
  // the bot's own settings: risk, how picky, which pairs
  await view('Control'); await page.waitForSelector('#bs-risk'); await page.fill('#bs-risk', '5');
  await page.waitForSelector('text=Enter a number from 0.1 to'); await shot('13b-risk-too-high');
  if (!(await page.locator('button:has-text("Save settings")').isDisabled())) problems.push('Save should be disabled while the risk is out of range');
  await page.fill('#bs-risk', '1'); if ((await page.locator('label.mode').count()) !== 5 || (await page.locator('label.mode b').allInnerTexts()).map((x) => x.trim()).join() !== 'Scalping,Day Trading,Swing Trading,Mean Reversion,Trend Following') problems.push('there should be five styles: Scalping, Day Trading, Swing Trading, Mean Reversion, Trend Following');
  await page.click('label.mode:has-text("Day Trading")'); if (!(await page.locator('text=Day Trading uses 0.5 percent at most').count())) problems.push('Day Trading should say that it risks 0.5 percent at most'); await sameSize('Save settings', '/broker/bot/settings');
  { const heads = (await page.locator('.x-botpage h2').allInnerTexts()).map((x) => x.trim()); const at = ['Run the bot', 'Bot settings', 'Strategies', 'Activity'].map((x) => heads.indexOf(x)); if (at.includes(-1) || at.some((x, i) => i && x < at[i - 1]) || at[1] !== at[0] + 1) problems.push('the settings should come straight after Run the bot: ' + heads.join(', ')); }
  await page.waitForSelector('.pl-g li:has-text("Quick moves")', { timeout: 4000 }).catch(() => problems.push('Day Trading should list its own strategy')); await page.locator('.modes').scrollIntoViewIfNeeded(); await shot('13b2-day');
  await page.click('label.mode:has-text("Mean Reversion")'); if (!(await page.locator('text=It never adds to a losing trade').count())) problems.push('Mean Reversion should say that it never adds to a losing trade');
  await page.fill('#bs-risk', '0.3'); await page.click('label.mode:has-text("Scalping")'); if (!(await page.locator('text=Every trade pays the costs').count())) problems.push('Scalping should warn about the costs'); await sameSize('Save settings', '/broker/bot/settings'); await page.waitForSelector('.pl-g li:has-text("Momentum bursts")', { timeout: 4000 }).catch(() => problems.push('Scalping should list momentum bursts'));
  await page.waitForSelector('text=Saved. The bot uses this'); await shot('13c-settings-saved');
  // the person's own lots, how many buys and sells, and the stop-loss
  const out = (n) => page.locator(`.bs-count[aria-label="${n}"] output`).innerText(); const tap = (n) => page.click(`button[aria-label="${n}"]`);
  await tap('More buys'); await tap('More buys'); await tap('Fewer sells'); if ((await out('Buys')) !== '3' || (await out('Sells')) !== '0' || !(await page.locator('text=The bot will only buy.').count())) problems.push('buys and sells should be 3 and 0');
  await page.click('.bs-seg button:has-text("My own lots")'); await page.fill('#bs-lots', '0'); await page.fill('#bs-loss', '45'); if (!(await page.locator('button:has-text("Save settings")').isDisabled()) || (await page.locator('.bset .field-err').count()) !== 2) problems.push('0 lots and 45 percent should not be accepted');
  await page.fill('#bs-lots', '0.05'); await page.fill('#bs-loss', '30'); await page.locator('.bs-group').first().scrollIntoViewIfNeeded(); await shot('16-own-lots'); await sameSize('Save settings', '/broker/bot/settings'); await page.waitForSelector('text=Saved. The bot uses this'); 
  await page.reload(); await page.waitForSelector('#bs-lots'); if ((await page.inputValue('#bs-lots')) !== '0.05' || (await page.inputValue('#bs-loss')) !== '30' || (await out('Buys')) !== '3' || (await out('Sells')) !== '0') problems.push('the own lots, stop-loss, buys and sells should still be there after a reload');
  await page.click('label.mode:has-text("Day Trading")'); if ((await out('Buys')) !== '1' || (await out('Sells')) !== '1') problems.push('Day Trading should have its own number of buys and sells'); await page.fill('#bs-time', '90'); await page.click('.bs-time button:has-text("Minutes")'); await tap('More sells'); await sameSize('Save settings', '/broker/bot/settings'); await page.click('label.mode:has-text("Scalping")');
  await tap('Fewer buys'); await tap('Fewer buys'); await tap('More sells'); await page.click('.bs-seg button:has-text("Automatic")'); await page.waitForSelector('#bs-risk'); await page.fill('#bs-gain', '0.2'); if (!(await page.locator('text=Enter a profit from 1 to 1000').count())) problems.push('a profit limit of 0.2 should not be accepted'); await page.fill('#bs-gain', '20'); await page.fill('#bs-time', '3'); if (!(await page.locator('text=Enter a time from 5 seconds').count())) problems.push('3 seconds should not be accepted'); await page.fill('#bs-time', '30'); await page.click('.bs-small button:has-text("Losing trades wait")'); await page.fill('#bs-from', '55'); if ((await page.locator('.bs-from.mid').innerText()) !== '55%') problems.push('55 percent should be yellow'); await sameSize('Save settings', '/broker/bot/settings'); await page.waitForSelector('text=Saved. The bot uses this');
  await page.reload(); await page.waitForSelector('#bs-risk'); if ((await page.inputValue('#bs-risk')) !== '0.3') problems.push('the saved risk should still be 0.3 after a reload');
  if ((await page.inputValue('#bs-gain')) !== '20' || (await page.inputValue('#bs-loss')) !== '30' || (await page.inputValue('#bs-time')) !== '30' || (await page.inputValue('#bs-from')) !== '55' || (await page.locator('.bs-small button:has-text("Losing trades wait")').getAttribute('aria-checked')) !== 'false') problems.push('limits, time, waiting and percentage should still be there after a reload');
  await page.click('label.mode:has-text("Day Trading")'); if ((await page.inputValue('#bs-time')) !== '90' || !(await page.locator('.bs-time button.on:has-text("Minutes")').count()) || (await out('Sells')) !== '2') problems.push('Day Trading should remember its own 90 minutes and 2 sells'); await page.click('label.mode:has-text("Scalping")');
  if (!(await page.locator('label.mode.on:has-text("Scalping")').count())) problems.push('the saved style (Scalping) should still be selected after a reload');
  await view('Pairs'); if ((await row('GBPJPY').locator('.pr-sw').getAttribute('aria-checked')) !== 'false') problems.push('GBPJPY was switched off and should stay off, also after saving the risk');
  for (let i = 0; i < 12 && (await sws()) > 1; i++) { const n = await sws(); await page.locator('.pr-sw[aria-checked=true]').first().click(); await page.waitForFunction((k) => document.querySelectorAll('.pr-sw[aria-checked=true]').length === k - 1, n, { timeout: 4000 }).catch(() => problems.push('switching pairs off one by one should work')); }
  await page.locator('.pr-sw[aria-checked=true]').click(); await page.waitForSelector('text=Keep at least one pair on').catch(() => problems.push('the last pair must not switch off (an empty list would mean all pairs)')); if ((await sws()) !== 1) problems.push('the last pair should still be on');
  await row('XAUUSD').locator('.pr-sw').click(); await page.waitForTimeout(300); await view('Control'); await page.waitForSelector('#bs-risk');
  if (!(await page.locator('button:has-text("Emergency stop")').count())) problems.push('the emergency stop belongs on the Bot tab');
  if (!(await page.locator('text=trading engine is not switched on yet').count())) problems.push('users should be told when the engine is not switched on');
  await page.waitForSelector('.feed', { timeout: 5000 }).catch(() => problems.push('the activity feed should show'));
  await page.waitForSelector('button:has-text("Start the bot")'); await sameSize('Start the bot', '/broker/bot/start');
  await page.waitForSelector('button:has-text("Stop the bot")').catch(() => problems.push('the bot should start')); await page.waitForSelector('.state.ok >> text=Running').catch(() => problems.push('the pill should say Running')); await shot('14-bot-running');
  // the engine is switched on: every style shows its signal, and one tap trades a pair
  await post('/admin/settings/save', { runnerEnabled: true }, A); await page.reload(); await page.waitForSelector('.mode .sg', { timeout: 15000 }).catch(() => problems.push('each style should show its signal in percent')); if ((await page.locator('.mode .sg').count()) !== 5) problems.push('all five styles should show a percentage');
  await page.waitForSelector('.lk li .sg', { timeout: 8000 }).catch(() => problems.push('each pair should show its signal in percent')); await shot('14b-signals'); const go = page.locator('.lk-go:not([disabled])').first(); if (await go.count()) { await go.click(); await page.waitForSelector('.lk .note', { timeout: 15000 }).catch(() => problems.push('Trade should say what happened')); await shot('14c-traded'); }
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
