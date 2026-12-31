// Checks the newer signed-in features against the REAL backend (mock server, MOCK_METAAPI=1 is enough): the bell and notifications, the support chat, changing the
// password without being signed out, two-factor set-up and the two-step sign-in, and the language picker (hidden when translation is off, working when it is on).
const { chromium } = require('playwright');
const crypto = require('crypto');
const fs = require('fs');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const API = 'http://localhost:4011';
fs.mkdirSync('e2e-shots/features', { recursive: true });
const call = async (method, path, body, token) => { const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
const post = (p, b, t) => call('POST', p, b, t); const get = (p, t) => call('GET', p, undefined, t);
const b32 = (s) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of s.replace(/=+$/, '').toUpperCase()) bits += A.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
const totp = (secret, stepOffset = 0) => { const step = Math.floor(Date.now() / 30000) + stepOffset; const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac('sha1', b32(secret)).update(buf).digest(); const o = h[h.length - 1] & 15; return String(((h.readUInt32BE(o) & 0x7fffffff) % 1000000)).padStart(6, '0'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const problems = []; const ok = (c, m) => { if (!c) problems.push(m); };
  const adm = await post('/admin/login', { key: 'a-long-test-admin-key-with-lots-of-characters-123' }); const A = adm.json.token || adm.json.adminToken;
  const mk = async (name) => {
    const phone = '07' + String(Math.floor(10000000 + Math.random() * 89999999));
    const reg = await post('/auth/register', { name, phone, password: 'study2026!', acceptRisk: true });
    const users = await post('/admin/users/list', { q: name.split(' ')[0] }, A); const uid = (users.json.users || []).find((u) => u.phone && phone.endsWith(String(u.phone).slice(-9))).id;
    await post('/admin/users/give-days', { id: uid, days: 365 }, A);
    return { token: reg.json.token, uid, phone };
  };
  const announce = (uid, title, body, type = 'announcement') => post('/admin/announcements', { title, body, type, userId: uid }, A);
  const browser = await chromium.launch();
  const open = async (token, vp, mobile = true, extra = {}) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, ...extra });
    if (token) await ctx.addInitScript((t) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('tb_token', t); } } catch (e) {} }, token);   // seeded once per tab, so a changed token survives a reload
    const page = await ctx.newPage();
    page.on('response', async (r) => { if ((r.status() >= 500 || (r.status() === 429 && !/support\/message/.test(r.url()))) && r.url().startsWith(API)) problems.push(r.status() + ' from ' + r.url().replace(API, '') + ': ' + (await r.text().catch(() => '')).slice(0, 120)); });
    page.on('pageerror', (e) => problems.push('page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console error: ' + m.text()); });
    return { ctx, page };
  };
  const tab = async (page, name) => { await page.click(`.tabs .tab:has-text("${name}")`); await page.waitForTimeout(250); };
  const noSideways = async (page, label) => { const w = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); ok(w[0] <= w[1], `${label}: page scrolls sideways (${w[0]} > ${w[1]})`); };

  // PART=1 runs the behaviour checks (1-5), PART=2 the picture tour (6), so the two can run side by side on servers of their own. Without PART: everything.
  const PART = process.env.PART || '';
  if (PART !== '2') {
  // ================= 1. The bell and the notifications page =================
  const u = await mk('Bell Tester');
  let { ctx, page } = await open(u.token, { width: 390, height: 844 });
  await page.goto(BASE + '/'); await page.waitForSelector('.tabs'); await page.waitForSelector('[data-live=on]');
  ok((await page.locator('.x-bell .x-badge').count()) === 0, 'a new user has no unread notifications, so no badge');
  await announce(u.uid, 'Welcome to Pip Pilot', 'Link a demo account first.');             // arrives through the live line, no reload
  await page.waitForSelector('.x-bell .x-badge', { timeout: 8000 }).catch(() => problems.push('the badge should appear by itself when a notification arrives (live event)'));
  ok(/^1$/.test((await page.locator('.x-bell .x-badge').innerText().catch(() => '')).trim()), 'the badge should say 1');
  ok((await page.locator('.tabs .tab-num').innerText().catch(() => '')).trim() === '1', 'the Account tab carries the same number, on every page');
  ok((await page.locator('.x-bell').getAttribute('aria-label')).includes('1'), 'the bell label should say how many are unread');
  ok(await page.locator('.x-banner:has-text("Welcome to Pip Pilot")').count() === 1, 'an unread announcement should show as a banner on Home');
  // a slow "mark read" answer must not wipe the count of a notice that arrived while it was on its way
  await page.route('**/notifications/read', async (r) => { const res = await r.fetch(); await page.waitForTimeout(1500); await r.fulfill({ response: res }); }, { times: 1 });
  await page.click('.x-banner .x-x'); await page.waitForTimeout(300); await announce(u.uid, 'Came in between', 'While the answer was on its way.'); await page.waitForTimeout(2200);
  ok((await page.locator('.x-bell .x-badge').innerText().catch(() => '')).trim() === '1', 'a notice that arrives while "mark read" is still being answered must stay counted'); await page.click('.x-banner .x-x');
  await page.waitForFunction(() => !document.querySelector('.x-banner') && !document.querySelector('.x-bell .x-badge'), null, { timeout: 5000 }).catch(() => {});
  ok((await page.locator('.x-banner').count()) === 0, 'the banner should go away when dismissed');
  ok((await page.locator('.x-bell .x-badge').count()) === 0, 'dismissing the banner marks it read, so the badge goes');
  await announce(u.uid, 'Second notice', 'Plain words only.'); await announce(u.uid, 'Third notice', '<b>not bold</b> <img src=x onerror=alert(1)>', 'maintenance');
  await page.waitForFunction(() => document.querySelector('.x-bell .x-badge')?.textContent === '2', null, { timeout: 8000 }).catch(() => problems.push('the badge should say 2 after two more notifications'));
  await page.click('.x-bell'); await page.waitForSelector('.x-nrow'); ok(page.url().endsWith('#/notifications'), 'the bell should open #/notifications');
  ok((await page.locator('.x-nrow.unread').count()) === 2, 'the page should list the two unread notifications');
  ok((await page.locator('.x-nlist b, .x-nbody').evaluateAll((els) => els.every((e) => !e.querySelector('b, img')))), 'notification text must be drawn as text, never as HTML');
  ok((await page.locator('.x-nbody:has-text("<b>not bold</b>")').count()) === 1, 'the HTML in a notification should be visible as plain text');
  await page.waitForTimeout(500); await page.screenshot({ path: 'e2e-shots/features/390-notifications.png' });
  await page.click('.x-nrow.unread >> nth=0'); await page.waitForTimeout(400);
  ok((await page.locator('.x-nrow.unread').count()) === 1, 'tapping a notification marks it read');
  ok((await get('/notifications/unread-count', u.token)).json.unread === 1, 'the server should know it is read');
  await page.click('button:has-text("Mark all read")'); await page.waitForTimeout(500);
  ok((await page.locator('.x-nrow.unread').count()) === 0 && (await page.locator('.x-bell .x-badge').count()) === 0, 'Mark all read clears the list marks and the badge');
  ok((await get('/notifications/unread-count', u.token)).json.unread === 0, 'the server should show 0 unread');
  await page.click('.x-seg button:has-text("Unread")'); await page.waitForSelector('text=Nothing unread');
  await page.click('.x-seg button:has-text("Settings")'); await page.waitForSelector('.x-sw'); ok((await page.locator('details, summary').count()) === 0, 'nothing on the signed-in screens may be a dropdown');
  await page.click('.x-sw:has-text("News and offers")'); await page.waitForTimeout(500);
  ok((await get('/notifications/prefs', u.token)).json.muted.includes('marketing'), 'switching "News and offers" off should be saved');
  await noSideways(page, '390 notifications'); await ctx.close();

  // ================= 2. Support chat =================
  const s = await mk('Chat Tester');
  ({ ctx, page } = await open(s.token, { width: 390, height: 844 }));
  await page.goto(BASE + '/#/me'); await page.waitForSelector('.me-card');
  ok((await page.locator('.x-lr:has-text("Help and support") .x-cnt').count()) === 0, 'no number on the Help row at the start');
  await page.click('.x-lr:has-text("Help and support")'); await page.waitForSelector('.x-chat'); ok(page.url().endsWith('#/me/support'), 'the Help row opens #/me/support');
  await page.waitForSelector('text=Say hello');
  await page.click('.x-sup-seg button:has-text("Answers")'); await page.waitForSelector('.x-qa'); ok(await page.locator('.x-qa p').first().isVisible(), 'FAQ answers are always open'); ok((await page.locator('details, summary').count()) === 0, 'no dropdowns in the support screen'); await page.click('.x-sup-seg button:has-text("Chat")');
  await page.fill('#x-msg', 'Hello <b>support</b>\nsecond line'); await page.keyboard.press('Enter');
  await page.waitForSelector('.x-bub-row.mine:has-text("second line")'); await page.waitForTimeout(300);
  ok((await page.locator('.x-bub-row.mine p').first().innerText()).includes('<b>support</b>'), 'message text with HTML must be shown as plain text');
  ok((await page.locator('.x-bub b').count()) === 0, 'no HTML element may be created from a message');
  ok((await page.locator('#x-msg').inputValue()) === '', 'the box empties after sending');
  ok((await page.locator('.x-bub-row.mine').count()) === 1, 'one message, not two (the live copy is de-duplicated)');
  await page.fill('#x-msg', 'a'.repeat(2001)); ok(await page.locator('.x-send').isDisabled(), 'more than 2000 characters cannot be sent'); ok(/Too long/.test(await page.locator('.x-count-l').innerText()), 'the counter should say Too long'); await page.fill('#x-msg', '');
  const th = await post('/admin/support/threads', {}, A); const tid = th.json.threads.find((t) => t.name === 'Chat Tester').id;
  await post('/admin/support/typing', { id: tid }, A); await page.waitForSelector('.x-typing', { timeout: 6000 }).catch(() => problems.push('the typing indicator should show when support types'));
  await post('/admin/support/reply', { id: tid, text: 'Hi, this is support.' }, A);
  await page.waitForSelector('.x-bub-row.theirs:has-text("this is support")', { timeout: 8000 }).catch(() => problems.push('the admin reply should appear live'));
  await page.waitForTimeout(600); ok((await page.locator('.x-typing').count()) === 0, 'the typing dots go when the message arrives');
  await post('/admin/support/read', { id: tid }, A); await page.waitForSelector('.x-bub-row.mine svg.seen', { timeout: 6000 }).catch(() => problems.push('"seen" ticks should show once support read the message'));
  await page.waitForTimeout(300); await page.screenshot({ path: 'e2e-shots/features/390-support.png' });
  // unread dot while on another page
  await tab(page, 'Home'); await post('/admin/support/reply', { id: tid, text: 'Another answer for you.' }, A);
  await page.waitForSelector('.tabs .tab:has-text("Account") .tab-num', { timeout: 8000 }).catch(() => problems.push('the Account tab should get a number when support writes'));
  await tab(page, 'Account'); ok((await page.locator('.x-lr:has-text("Help and support") .x-cnt').innerText().catch(() => '')).trim() === '1', 'the Help row should say 1');
  await page.click('.x-lr:has-text("Help and support")'); await page.waitForSelector('.x-bub-row.theirs:has-text("Another answer")');
  await page.waitForFunction(() => !document.querySelector('.tab-num'), null, { timeout: 6000 }).catch(() => problems.push('opening the chat should clear the number'));
  await noSideways(page, '390 support');
  // the limit: 20 a minute, shown in plain words, the box is held for a moment
  for (let i = 0; i < 20; i++) await post('/support/message', { text: 'bulk message ' + i }, s.token);
  await page.fill('#x-msg', 'one too many'); await page.keyboard.press('Enter');
  await page.waitForSelector('.x-chat-note.warn', { timeout: 6000 }).catch(() => problems.push('the 20-a-minute limit should show a plain note'));
  ok(await page.locator('.x-bub-row.mine.failed').count() === 1, 'the refused message should show as not sent'); ok(await page.locator('.x-send').isDisabled(), 'sending should be held for a moment after a limit');
  await ctx.close();
  // load older messages (the server shows 50 at a time and a user can only send 20 a minute, so the pages are played back from a stub)
  ({ ctx, page } = await open(s.token, { width: 1366, height: 820 }, false));
  const id = (n) => n.toString(16).padStart(24, '0'); const mkm = (n) => ({ id: id(n), from: n % 2 ? 'user' : 'admin', text: 'stub message ' + n, at: new Date(Date.now() - (100 - n) * 60000).toISOString(), readAt: null });
  const cors2 = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; let olderAsked = '';
  await page.route('**/support/thread*', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors2 });
    const u2 = new URL(route.request().url()); const before = u2.searchParams.get('before'); olderAsked = before || olderAsked;
    const thread = { id: id(9999), status: 'open', subject: '', createdAt: new Date().toISOString(), lastMessageAt: new Date().toISOString(), lastFrom: 'admin', userUnread: 0 };
    const body = before ? { status: 'success', thread, messages: [mkm(1), mkm(2), mkm(3)], hasMore: false } : { status: 'success', thread, messages: [mkm(4), mkm(5), mkm(6)], hasMore: true, help: { faq: [], troubleshooting: [], contact: { whatsapp: '', email: '', phone: '', hours: '' } } };
    await route.fulfill({ status: 200, headers: cors2, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(BASE + '/#/me/support'); await page.waitForSelector('.x-bub-row'); ok((await page.locator('.x-bub-row').count()) === 3, 'three messages are shown first');
  await page.click('button:has-text("Load older messages")'); await page.waitForFunction(() => document.querySelectorAll('.x-bub-row').length === 6, null, { timeout: 6000 }).catch(() => problems.push('Load older messages should add the earlier ones'));
  ok(olderAsked === id(4), 'older messages are asked for with ?before=<oldest id>'); ok((await page.locator('button:has-text("Load older messages")').count()) === 0, 'the button goes when nothing older is left');
  ok((await page.locator('.x-bub-row p').first().innerText()) === 'stub message 1', 'older messages are placed above the newer ones');
  await page.screenshot({ path: 'e2e-shots/features/1366-support.png' }); await ctx.close();

  // ================= 3. Change password, stay signed in =================
  const p = await mk('Pass Tester');
  ({ ctx, page } = await open(p.token, { width: 390, height: 844 }));
  // the details come late on purpose: the "Sign out of all devices" row also has the word password in it, so the row is matched by its exact title
  await page.route('**/me/security', async (r) => { await page.waitForTimeout(800); await r.continue(); }, { times: 1 });
  await page.goto(BASE + '/#/me/security'); await page.click('.x-lr:has(b:text-is("Password"))'); await page.waitForSelector('.x-pwform');
  await page.click('.x-pwform button.primary'); await page.waitForSelector('.x-pwform .field-err'); ok((await page.locator('.x-pwform .field-err').count()) >= 2, 'an empty password form shows inline errors');
  const pw = page.locator('.x-pwform input'); await pw.nth(0).fill('wrong-password'); await pw.nth(1).fill('newpass2027!'); await pw.nth(2).fill('newpass2027!'); await page.click('.x-pwform button.primary');
  await page.waitForSelector('.x-pwform .note.bad'); ok(!!(await page.locator('.tabs').count()), 'a wrong current password must not sign you out');
  await pw.nth(0).fill('study2026!'); await page.click('.x-pwform button.primary'); await page.waitForSelector('.x-pwform .note.info');
  await page.waitForTimeout(500); await page.reload(); await page.waitForSelector('.tabs'); ok((await page.locator('.x-sec, .safe').count()) >= 1, 'after changing the password this device stays signed in (new token kept)');
  ok((await get('/me', p.token)).status === 401, 'the old token should stop working');
  // (the new password is proven by the two-step sign-in below; a second login here would end this device's session, one device at a time)
  await page.waitForTimeout(400); await page.screenshot({ path: 'e2e-shots/features/390-security.png' });

  // ================= 4. Two-factor: set-up screen, then the two-step sign-in =================
  await page.click('button:has-text("Set up two-factor")'); await page.waitForSelector('.x-qr img[src^="data:image"]', { timeout: 8000 }).catch(() => problems.push('the QR code picture should show'));
  const secret = (await page.locator('.x-secret code').innerText()).replace(/\s+/g, ''); ok(/^[A-Z2-7]{16,}$/.test(secret), 'the setup key should show (base32), got ' + secret);
  await page.waitForTimeout(300); await page.screenshot({ path: 'e2e-shots/features/390-2fa-setup.png', fullPage: true }); await noSideways(page, '390 2fa setup');
  await page.fill('input[autocomplete="one-time-code"]', '000000'); await page.click('.x-setup button.primary'); await page.waitForSelector('.x-setup .note.bad');
  await page.fill('input[autocomplete="one-time-code"]', totp(secret)); await page.click('.x-setup button.primary'); await page.waitForSelector('.x-twof-top .state.ok');
  ok(/On/.test(await page.locator('.x-twof-top .state').innerText()), 'two-factor should show On');
  await page.reload(); await page.waitForSelector('.x-twof-top .state.ok');
  await tab(page, 'Account'); await page.click('button:has-text("Log out")'); await page.waitForSelector('.auth');
  await page.goto(BASE + '/#/signin'); await page.waitForSelector('.auth');
  await page.fill('input[inputmode=tel]', p.phone); await page.fill('input[autocomplete=current-password]', 'newpass2027!'); await page.click('form button.primary');
  await page.waitForSelector('input[autocomplete="one-time-code"]', { timeout: 8000 }).catch(() => problems.push('a two-factor account should be asked for a code after the password'));
  ok(!(await page.locator('.tabs').count()), 'the password alone must not sign a two-factor account in');
  await page.fill('input[autocomplete="one-time-code"]', '111111'); await page.click('form button.primary'); await page.waitForSelector('.note.bad:has-text("tries left")', { timeout: 6000 }).catch(() => problems.push('a wrong code should say how many tries are left'));
  await page.fill('input[autocomplete="one-time-code"]', totp(secret, 1)); await page.click('form button.primary'); await page.waitForSelector('.tabs', { timeout: 8000 }).catch(() => problems.push('the right code should sign in'));
  await ctx.close();

  // ================= 5. Language picker =================
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const cfgWith = (i18n) => async (route) => { const r = await route.fetch(); const j = await r.json(); j.config.i18n = i18n; await route.fulfill({ response: r, json: j }); };
  const l = await mk('Lang Tester');
  ({ ctx, page } = await open(l.token, { width: 390, height: 844 }));
  await page.route('**/config', cfgWith({ enabled: false, defaultLang: 'en', languages: [] }));
  await page.goto(BASE + '/'); await page.waitForSelector('.tabs'); await tab(page, 'Account'); await page.waitForSelector('.me-card');
  ok((await page.locator('.x-pop-wrap').count()) === 0, 'the header language picker must be hidden when translation is off');
  ok((await page.locator('.x-lr:has-text("Language")').count()) === 0 && (await page.locator('.x-langrow').count()) === 0, 'the Profile language row must be hidden when translation is off');
  await ctx.close();

  ({ ctx, page } = await open(l.token, { width: 390, height: 844 }));
  const LANGS = { enabled: true, defaultLang: 'en', languages: [{ code: 'en', name: 'English', native: 'English', rtl: false }, { code: 'sw', name: 'Swahili', native: 'Kiswahili', rtl: false }, { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true }] };
  await page.route('**/config', cfgWith(LANGS));
  const asked = []; let failTranslate = false;
  await page.route('**/i18n/translate', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const b = route.request().postDataJSON(); asked.push(b);
    if (failTranslate) return route.abort();
    const translations = {}; for (const str of b.strings) if (!/\{/.test(str) || true) translations[str] = `[${b.lang}] ${str}`; await route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ status: 'success', lang: b.lang, translations }) });
  });
  await page.goto(BASE + '/'); await page.waitForSelector('.tabs'); await page.waitForSelector('.x-pop-wrap');
  ok((await page.locator('.tabs .tab-l').allInnerTexts()).join(',') === 'Home,Charts,Bot,History,Account', 'English is shown first');
  await page.click('.x-pop-wrap .x-hbtn'); await page.click('[role="menuitemradio"]:has-text("Kiswahili")'); await page.waitForTimeout(1200);
  ok((await page.locator('.tabs .tab-l').first().innerText()).includes('[sw] Home'), 'after choosing Swahili the nav shows the translated word, got ' + (await page.locator('.tabs .tab-l').first().innerText()));
  ok(asked.length >= 1 && asked.every((b) => b.lang === 'sw' && b.strings.length <= 80), 'strings are asked in batches of at most 80');
  ok((await page.evaluate(() => localStorage.getItem('tb_lang'))) === 'sw', 'the choice is saved');
  ok(!!(await page.evaluate(() => localStorage.getItem('tb_i18n:sw'))), 'translations are saved on the device');
  const before = asked.length; await page.reload(); await page.waitForSelector('.tabs'); await page.waitForTimeout(800);
  ok((await page.locator('.tabs .tab-l').first().innerText()).includes('[sw] Home'), 'the saved language and translations come back after a reload');
  ok(asked.length === before, 'cached strings are not asked for again');
  ok((await page.evaluate(() => document.documentElement.dir)) === 'ltr', 'Swahili is left to right');
  await page.click('.x-pop-wrap .x-hbtn'); await page.click('[role="menuitemradio"]:has-text("العربية")'); await page.waitForTimeout(1000);
  ok((await page.evaluate(() => document.documentElement.dir)) === 'rtl', 'Arabic switches the page to right to left');
  await noSideways(page, '390 arabic home'); await tab(page, 'Account'); await page.waitForTimeout(900); await noSideways(page, '390 arabic profile'); await page.screenshot({ path: 'e2e-shots/features/390-arabic-profile.png' });
  await page.click('.x-lr:has-text("Language")'); await page.click('.x-langlist.inline button:has-text("English")'); await page.waitForTimeout(300);   // away from Home the picker is the list on the account page
  ok((await page.evaluate(() => document.documentElement.dir)) === 'ltr' && (await page.locator('.tabs .tab-l').first().innerText()) === 'Home', 'English comes back at once');
  // translation down: English stays, nothing breaks
  failTranslate = true; await tab(page, 'Home'); await page.click('.x-pop-wrap .x-hbtn'); await page.click('[role="menuitemradio"]:has-text("Kiswahili")'); await page.evaluate(() => localStorage.removeItem('tb_i18n:sw'));
  await page.waitForTimeout(600); ok(!!(await page.locator('.tabs').count()), 'the app keeps working when the translation service fails'); await ctx.close();

  }
  if (PART !== '1') {
  // ================= 6. Pictures for a look, and no sideways scrolling anywhere =================
  if (!PART) await sleep(62000);   // the server allows 300 requests a minute per address: let the minute run out before the long picture tour
  const v = await mk('Shot Tester'); await post('/broker/connect', { login: '12345678', server: 'Exness-MT5Real8', password: 'RealPw#77', platform: 'mt5' }, v.token);
  await announce(v.uid, 'Scheduled maintenance', 'The platform will be briefly unavailable on Sunday.', 'maintenance'); await post('/support/message', { text: 'Hello, my MT5 will not connect.' }, v.token);
  const th2 = await post('/admin/support/threads', {}, A); await post('/admin/support/reply', { id: th2.json.threads.find((t) => t.name === 'Shot Tester').id, text: 'Hi, please send the exact server name from your MT5.' }, A);
  for (const [vp, label, mobile] of [[{ width: 320, height: 640 }, '320', true], [{ width: 390, height: 844 }, '390', true], [{ width: 1366, height: 820 }, '1366', false], [{ width: 1440, height: 900 }, '1440', false]]) {
    for (const theme of ['light', 'dark']) {
      const c = await open(v.token, vp, mobile, { colorScheme: theme }); await c.ctx.addInitScript((t) => { try { localStorage.setItem('tb_theme', t); } catch (e) {} }, theme);
      await c.page.goto(BASE + '/'); await c.page.waitForSelector('.tabs', { timeout: 10000 }).catch(() => problems.push(`no tab bar at ${label} ${theme}`));   // one load per picture set (the server limits one address to 300 requests a minute)
      for (const [name, hash] of [['home', '#/home'], ['profile', '#/me'], ['notifications', '#/notifications'], ['support', '#/me/support'], ['security', '#/me/security']]) {
        await c.page.evaluate((h) => { location.hash = h; }, hash); await c.page.waitForTimeout(1100);
        await noSideways(c.page, `${label} ${theme} ${name}`);
        if (label === '390' || label === '1366') await c.page.screenshot({ path: `e2e-shots/features/${label}-${theme}-${name}.png` });
      }
      await c.ctx.close();
    }
  }
  // 1.6x text on a narrow phone
  { const c = await open(v.token, { width: 320, height: 640 }, true); await c.page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '160%'; }); });
    await c.page.goto(BASE + '/'); await c.page.waitForSelector('.tabs');
    for (const hash of ['#/me', '#/notifications', '#/me/support', '#/me/security']) { await c.page.evaluate((h) => { location.hash = h; }, hash); await c.page.waitForTimeout(900); await noSideways(c.page, '320 at 160% text ' + hash); }
    await c.ctx.close(); }
  }
  await browser.close();
  if (problems.length) { console.error('PROBLEMS:\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('the new features work end to end');
})().catch((e) => { console.error(e); process.exit(1); });
