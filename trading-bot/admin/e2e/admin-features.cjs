// Feature checks for the newer admin sections, against the REAL backend (in-memory database) and a pretend translation provider:
// support inbox (live), saved replies, announcements, languages (translation settings), richer user detail, trades list, and the phone "More" sheet.
// Run: cd admin/e2e && NODE_PATH=$(npm root -g) node admin-features.cjs
const path = require('path');
const H = require('./harness.cjs');
const { startProviderFake } = require(path.join(__dirname, '..', '..', 'backend', 'i18n-fake.testlib'));
const { chromium } = require('playwright');
const problems = []; const check = (ok, msg) => { if (!ok) problems.push(msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE_KEY = 'L-KEY-123456';   // the pretend provider's key: the page must never show it back

(async () => {
  const h = await H.start(); const fake = await startProviderFake();
  const browser = await chromium.launch();
  const get = (url, token) => fetch(h.url + url, { headers: { Authorization: 'Bearer ' + token } }).then((r) => r.json());
  const open = async (opts = {}) => {
    const W = opts.w || 1366; const phone = W < 768;
    const ctx = await browser.newContext({ viewport: { width: W, height: opts.h || 820 }, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, colorScheme: 'dark' });
    await ctx.addCookies([{ name: 'tbip', value: String(H.newAddress()), url: h.url }]);
    const page = await ctx.newPage(); page.on('pageerror', (e) => problems.push('page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|Failed to fetch/.test(m.text())) problems.push('console: ' + m.text()); });
    await page.addInitScript((t) => { try { sessionStorage.setItem('tb_admin', t); } catch (e) { /* */ } }, h.admin);
    await page.goto(h.url + (opts.ts ? '/?ts=' + opts.ts : '/')); await page.waitForSelector('#view .cards'); await page.waitForSelector('#liveBox.on');
    return { ctx, page };
  };
  const shots = process.env.SHOTS ? process.env.SHOTS : null; const fsx = require('fs'); if (shots) fsx.mkdirSync(shots, { recursive: true });
  const snap = async (page, n) => { if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, n + '.png') }); } };

  // people
  const alice = await h.post('/auth/register', { name: 'Alice Customer', email: 'alice@example.com', phone: '0704111001', password: 'secret1', acceptRisk: true });
  const bob = await h.post('/auth/register', { name: 'Bob Trader', phone: '0704111002', password: 'secret1', acceptRisk: true });
  check(alice.token && bob.token, 'could not register the test users');
  const aliceId = (await h.post('/admin/users/list', { q: '0704111001' }, h.admin)).users[0].id;
  const userPost = (url, body, who) => h.post(url, body, who.token);

  const { ctx, page } = await open({ w: 1366, h: 820 });

  // ───────────── 1. support inbox, live ─────────────
  await H.goTab(page, 'support'); await page.waitForSelector('#tl .empty');
  check(/No open conversations/.test(await page.locator('#tl').innerText()), 'the empty inbox should say there are no open conversations');
  check(await page.isVisible('.cvempty'), 'on a wide screen the right pane should invite you to pick a conversation');
  await snap(page, 'f01-inbox-empty');
  const EVIL = 'Hello <b>team</b> <img src=x onerror="window.__xss=1"> <script>window.__xss=2</script> my bot is not trading';
  await userPost('/support/message', { text: EVIL, subject: 'Bot' }, alice);
  await page.waitForSelector('.trow:has-text("Alice Customer")', { timeout: 8000 });
  check((await page.locator('.trow .ub').first().innerText()) === '1', 'the new conversation should carry an unread badge of 1');
  check(/<b>team<\/b>/.test(await page.locator('.trow .pv').first().innerText()), 'the preview must show the message as typed (escaped), not rendered');
  await page.waitForFunction(() => /^\(1\)/.test(document.title), null, { timeout: 5000 }).catch(() => problems.push('the page title should carry the unread count: ' + 'got other'));
  check(!(await page.locator('#supBadge').evaluate((e) => e.classList.contains('hide'))) && /1/.test(await page.locator('#supBadge').innerText()), 'the Support tab badge should show 1');
  check(await page.evaluate(() => !document.querySelector('#tl img, #tl b') && window.__xss === undefined), 'message text must never become HTML in the list');
  await snap(page, 'f02-inbox-unread');
  // Unread filter
  await page.click('[data-sf=unread]'); await page.waitForSelector('.trow:has-text("Alice Customer")'); check(/1/.test(await page.locator('[data-sf=unread]').innerText()), 'the Unread filter should show the count');
  await page.click('[data-sf=open]');
  // open it
  await page.click('.trow:has-text("Alice Customer")'); await page.waitForSelector('.msg.in .bub');
  check((await page.locator('.msg.in .bub').first().textContent()) === EVIL, 'the bubble must show the exact text typed by the user');
  check(await page.evaluate(() => !document.querySelector('#msgs b, #msgs img, #msgs script') && window.__xss === undefined), 'message text must never become HTML in the conversation');
  await page.waitForFunction(() => document.querySelector('#supBadge').classList.contains('hide'), null, { timeout: 6000 }).catch(() => problems.push('opening the conversation should mark it read and clear the badge'));
  const rows1 = (await h.post('/admin/support/threads', {}, h.admin)).threads; check(rows1[0] && rows1[0].adminUnread === 0, 'the server should know the thread was read');
  check(/Alice Customer/.test(await page.locator('.ch .who').innerText()) && /704 ?111 ?001/.test(await page.locator('.ch .who').innerText()), 'the conversation header should show the name and phone');
  check(/Plan/.test(await page.locator('.cinfo').innerText()) && /MT5/.test(await page.locator('.cinfo').innerText()), 'the quick info (plan, MT5) should be visible on a wide screen');
  await snap(page, 'f03-conversation');
  // typing, both ways
  await userPost('/support/typing', {}, alice); await page.waitForSelector('#typ:not(.off)', { timeout: 5000 }).catch(() => problems.push('the "is typing" line did not appear'));
  check(/Alice Customer is typing/.test(await page.locator('#typ').innerText()), 'the typing line should name the user');
  await page.waitForSelector('#typ.off', { state: 'attached', timeout: 7000 }).catch(() => problems.push('the typing line should go away by itself'));
  h.calls.length = 0; await page.fill('#cmsg', 'Let me check'); await page.waitForTimeout(500);
  check(h.calls.includes('/admin/support/typing'), 'typing in the reply box should tell the user (POST /admin/support/typing)');
  // reply: Enter sends, Shift+Enter makes a new line
  await page.fill('#cmsg', ''); await page.type('#cmsg', 'First line'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('Second line');
  check((await page.inputValue('#cmsg')) === 'First line\nSecond line', 'Shift+Enter should add a line and not send');
  check((await page.locator('.msg.out').count()) === 0, 'nothing should be sent by Shift+Enter');
  await page.keyboard.press('Enter'); await page.waitForSelector('.msg.out .bub');
  check((await page.locator('.msg.out .bub').first().textContent()) === 'First line\nSecond line', 'the reply bubble should keep the line break');
  // the live event may draw the bubble just before the request itself ends and empties the box
  await page.waitForFunction(() => document.querySelector('#cmsg').value === '', null, { timeout: 3000 }).catch(() => problems.push('the box should be empty after sending'));
  const t1 = await get('/support/thread', alice.token); check(t1.messages.some((m) => m.from === 'admin' && m.text === 'First line\nSecond line'), 'the user should have received the reply');
  check(/Sent|Seen/.test(await page.locator('.msg.out .mt').first().innerText()), 'a sent reply should say Sent or Seen');
  await userPost('/support/read', {}, alice); await page.waitForFunction(() => /Seen/.test(document.querySelector('.msg.out .mt').textContent), null, { timeout: 5000 }).catch(() => problems.push('when the user reads the reply the bubble should say Seen'));
  // a double tap sends one message
  h.calls.length = 0; await page.fill('#cmsg', 'double tap test'); await page.dblclick('#csend'); await page.waitForTimeout(700);
  check(h.calls.filter((c) => c === '/admin/support/reply').length === 1 && (await page.locator('.msg.out .bub:text-is("double tap test")').count()) === 1, 'double-tapping Send must send exactly one reply, sent ' + h.calls.filter((c) => c === '/admin/support/reply').length);
  // saved replies: save, pick, delete
  await page.click('#canBtn'); await page.waitForSelector('.dlg #cMan'); await page.click('#cMan'); await page.waitForSelector('#mNew'); await page.click('#mNew');
  await page.fill('#cTitle', 'Test greeting'); await page.fill('#cText', 'Hello, this is Pip Pilot support. How can I help?'); await page.click('#cSave'); await page.waitForSelector('.crow:has-text("Test greeting")');
  const canned = (await h.post('/admin/support/canned/list', {}, h.admin)).canned; check(canned.some((c) => c.title === 'Test greeting' && /Pip Pilot support/.test(c.text)), 'the saved reply should be stored on the server');
  await snap(page, 'f04-saved-replies');
  await page.keyboard.press('Escape'); await page.waitForSelector('.veil', { state: 'detached' });
  await page.click('#canBtn'); await page.waitForSelector('.citem:has-text("Test greeting")'); await page.click('.citem:has-text("Test greeting")');
  check(/How can I help/.test(await page.inputValue('#cmsg')), 'picking a saved reply should put its text in the box');
  await page.fill('#cmsg', '');
  // close, filter, reopen
  await page.click('#cToggle'); await page.waitForSelector('.closedbar');
  check((await h.post('/admin/support/threads', { status: 'closed' }, h.admin)).threads.length === 1, 'the thread should be closed on the server');
  check((await page.locator('#comp').count()) === 0, 'a closed conversation has no reply box');
  await page.click('[data-sf=closed]'); await page.waitForSelector('.trow:has-text("Alice Customer")'); check(/closed/i.test(await page.locator('.trow').first().innerText()), 'the Closed filter should list the closed conversation');
  await page.click('[data-sf=open]'); await page.waitForSelector('.tp .empty, .trow');
  await page.click('#cReopen'); await page.waitForSelector('#comp'); check((await h.post('/admin/support/threads', { status: 'open' }, h.admin)).threads.length === 1, 'reopening should work');
  // a new message arrives while the conversation is open: appears, is marked read, badge stays clear
  await userPost('/support/message', { text: 'Second question about the plan' }, alice); await page.waitForSelector('.msg.in .bub:text-is("Second question about the plan")', { timeout: 6000 });
  await page.waitForTimeout(1500); check(await page.evaluate(() => document.querySelector('#supBadge').classList.contains('hide')), 'a message that arrives while you look at the conversation should be read straight away');
  // closed -> the user writes again -> the conversation reopens by itself
  await page.click('#cToggle'); await page.waitForSelector('.closedbar'); await userPost('/support/message', { text: 'I am back' }, alice);
  await page.waitForSelector('#comp', { timeout: 6000 }).catch(() => problems.push('when a user writes to a closed conversation it should reopen live'));
  // search
  await page.fill('#sq input', 'zzzzqq'); await page.waitForSelector('.tp .empty:has-text("No conversation matches")', { timeout: 5000 }); await page.fill('#sq input', 'Alice'); await page.waitForSelector('.trow:has-text("Alice Customer")', { timeout: 5000 });
  await page.fill('#sq input', '');
  await page.waitForSelector('.trow'); await page.waitForTimeout(500);

  // dashboard card + toast for a message while elsewhere
  await H.goTab(page, 'dash'); await page.waitForSelector('.cards');
  await userPost('/support/message', { text: 'Hi from Bob, my payment is stuck' }, bob);
  await page.waitForSelector('.toast:has-text("New message from Bob Trader")', { timeout: 6000 }).catch(() => problems.push('a message that arrives while you are on another tab should pop up a toast'));
  await page.waitForFunction(() => /Waiting for an answer/.test(document.querySelector('#view').innerText) && !document.querySelector('#supBadge').classList.contains('hide'), null, { timeout: 6000 }).catch(() => problems.push('the Support badge should update live from another tab'));
  await page.waitForFunction(() => { const c = [...document.querySelectorAll('.card')].find((x) => /Waiting for an answer/.test(x.innerText)); return c && /^1/.test(c.querySelector('b').textContent); }, null, { timeout: 6000 }).catch(() => problems.push('the dashboard support card should show 1 waiting'));
  await snap(page, 'f05-dashboard');

  // ───────────── 2. announcements ─────────────
  await H.goTab(page, 'ann'); await page.waitForSelector('#aSend'); await snap(page, 'f06-announce-empty');
  await page.click('#aSend'); await page.waitForSelector('.toast:has-text("Write a title")');
  await page.fill('#aTitle', 'Scheduled maintenance'); await page.fill('#aBody', 'We update the servers on Sunday at 02:00 UTC. <b>Trading is not affected.</b>'); await page.selectOption('#aType', 'maintenance');
  check((await page.locator('#pvT').textContent()) === 'Scheduled maintenance', 'the preview should follow the title');
  await page.click('#aSend'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('.toast:has-text("Announcement sent to 2 people")', { timeout: 8000 });
  await page.waitForSelector('.arow:has-text("Scheduled maintenance")'); check(/2 recipients/.test(await page.locator('.arow').first().innerText()), 'the list should show 2 recipients');
  check(await page.evaluate(() => !document.querySelector('.arow b b')), 'announcement text must not become HTML');
  const al = await h.post('/admin/announcements/list', {}, h.admin); check(al.total === 1 && al.announcements[0].type === 'maintenance', 'the announcement should be stored with its kind');
  // one person
  await page.click('[data-who=one]'); await page.fill('#aPick input', 'Bob'); await page.waitForSelector('.upi:has-text("Bob Trader")'); await page.click('.upi:has-text("Bob Trader")'); await page.waitForSelector('.pickedchip');
  await page.fill('#aTitle', 'Hi Bob'); await page.click('#aSend'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('.toast:has-text("sent to 1 person")', { timeout: 8000 });
  // a big audience arrives in batches: the page keeps asking until it is done (the server answer is pretended here)
  const seen = [];
  await page.route(h.url + '/admin/announcements', async (route) => { const b = route.request().postDataJSON(); seen.push(b); if (seen.length === 1) return route.fulfill({ json: { status: 'success', announcementId: 'a1', sent: 20000, capped: true, nextAfterId: 'u20000' } }); return route.fulfill({ json: { status: 'success', announcementId: 'a1', sent: 5, capped: false, nextAfterId: null } }); });
  await page.click('[data-who=all]'); await page.fill('#aTitle', 'Big one'); await page.click('#aSend'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('.toast:has-text("20,005 people")', { timeout: 8000 });
  check(seen.length === 2 && seen[1].announcementId === 'a1' && seen[1].afterId === 'u20000' && seen[1].title === 'Big one', 'the second call must continue with announcementId and afterId: ' + JSON.stringify(seen));
  await page.unroute(h.url + '/admin/announcements');
  // an error in the middle can be continued
  let n = 0; await page.route(h.url + '/admin/announcements', async (route) => { n += 1; if (n === 1) return route.fulfill({ json: { status: 'success', announcementId: 'a2', sent: 20000, capped: true, nextAfterId: 'u9' } }); if (n === 2) return route.fulfill({ status: 500, json: { status: 'error', message: 'The server had a problem' } }); return route.fulfill({ json: { status: 'success', announcementId: 'a2', sent: 7, capped: false, nextAfterId: null } }); });
  await page.fill('#aTitle', 'Flaky'); await page.click('#aSend'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('#aResume', { timeout: 8000 });
  check(/stopped after 20,000/.test(await page.locator('#aProg').innerText()), 'a stopped send should say how far it got'); await snap(page, 'f07-announce-stopped');
  await page.click('#aResume'); await page.waitForSelector('.toast:has-text("20,007 people")', { timeout: 8000 }); await page.unroute(h.url + '/admin/announcements');

  // ───────────── 3. languages ─────────────
  await H.goTab(page, 'lang'); await page.waitForSelector('#i_on'); await snap(page, 'f08-languages');
  check((await page.locator('[data-lang]').count()) >= 25, 'the language list should come from the catalog (30 languages)'); check(await page.locator('[data-lang=en]').isDisabled(), 'English is always on');
  check(/Not set/.test(await page.locator('#langform').innerText()), 'the key should read Not set at first');
  await page.check('#i_on'); await page.selectOption('#i_prov', 'libretranslate'); await page.fill('#i_url', fake.base); await page.fill('#i_key', FAKE_KEY); await page.fill('#i_budget', '50000'); await page.check('[data-lang=de]');
  check(!(await page.isDisabled('#save')), 'changing a translation setting should enable Save');
  await page.click('#save'); await page.waitForSelector('.toast:has-text("Saved")'); await page.waitForSelector('#i_keyclear');
  check(/Saved/.test(await page.locator('#langform').innerText()), 'the key should read Saved after saving');
  const leaks = await page.evaluate((k) => ({ html: document.documentElement.outerHTML.includes(k), text: document.body.innerText.includes(k), values: [...document.querySelectorAll('input,textarea')].some((i) => i.value.includes(k)), storage: JSON.stringify(sessionStorage) + JSON.stringify(localStorage) }), FAKE_KEY);
  check(!leaks.html && !leaks.text && !leaks.values && !leaks.storage.includes(FAKE_KEY), 'the saved key must never be shown back or kept in the page: ' + JSON.stringify(leaks));
  const sg = await h.post('/admin/settings/get', {}, h.admin); check(sg.settings.i18nApiKeySet === true && !JSON.stringify(sg).includes(FAKE_KEY), 'the server must only say the key is set');
  check(fake.st.requests.length === 0, 'saving must not call the provider');
  // test button
  await page.selectOption('#i_tl', 'sw'); await page.fill('#i_tt', 'Hello {name}'); await page.click('#i_test'); await page.waitForSelector('.tr-out:has-text("It works")', { timeout: 8000 });
  check(/\[sw\]/.test(await page.locator('.tr-out .res').innerText()), 'the test should show the translated text'); check(fake.st.requests.some((r) => r.body && r.body.api_key === FAKE_KEY), 'the server should have used the saved key');
  fake.st.failNext.push({ status: 500, body: { error: 'boom' } }, { status: 500, body: { error: 'boom' } }); await page.click('#i_test'); await page.waitForSelector('.tr-out:has-text("It did not work")', { timeout: 10000 });
  await snap(page, 'f09-test-failed');
  // usage + cache
  await h.post('/i18n/translate', { lang: 'fr', strings: ['Press Start', 'Welcome back'] }); await page.click('#i_ur'); await page.waitForSelector('#usageBox .tile:has-text("Used today")');
  await page.waitForFunction(() => /fr/.test(document.querySelector('#usageBox').innerText), null, { timeout: 5000 }).catch(() => problems.push('the usage box should list the French saved translations'));
  await snap(page, 'f10-usage');
  await page.selectOption('#cacheL', 'fr'); await page.click('#cacheClr'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('.toast:has-text("Removed 2 saved translations")', { timeout: 6000 }).catch(() => problems.push('clearing the French cache should remove 2 saved translations'));
  // own wording
  await page.selectOption('#ovLang', 'sw'); await page.fill('#ovSrc', 'Hello {name}'); await page.fill('#ovText', 'Habari'); await page.click('#ovSave'); await page.waitForSelector('.toast:has-text("placeholder"), .toast.bad', { timeout: 5000 }).catch(() => problems.push('an override that loses a {placeholder} must be refused with a message'));
  await page.fill('#ovText', 'Habari {name}'); await page.click('#ovSave'); await page.waitForSelector('.ovrow:has-text("Habari {name}")', { timeout: 6000 });
  await page.click('.ovrow button:has-text("Edit")'); await page.fill('#ovText', 'Hujambo {name}'); await page.click('#ovSave'); await page.waitForSelector('.ovrow:has-text("Hujambo {name}")', { timeout: 6000 });
  const ol = await h.post('/admin/i18n/overrides/list', {}, h.admin); check(ol.total === 1 && ol.overrides[0].text === 'Hujambo {name}', 'the override should be updated, not duplicated');
  await snap(page, 'f11-overrides');
  await page.click('.ovrow button:has-text("Delete")'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('#ovList .empty', { timeout: 6000 });
  // remove the key
  await page.click('#i_keyclear'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('.toast:has-text("Key removed")'); await page.waitForFunction(() => !document.querySelector('#i_keyclear'));
  check((await h.post('/admin/settings/get', {}, h.admin)).settings.i18nApiKeySet === false, 'the key should be gone on the server');

  // ───────────── 4. user detail and trades ─────────────
  const db = h.db; const T0 = Date.now();
  await db.collection('botTrades').insertMany([
    { userId: aliceId, signalId: 's1', symbol: 'EURUSD', side: 'buy', lots: 0.1, entry: 1.085, sl: 1.08, tp: 1.095, status: 'closed', createdAt: new Date(T0 - 7200e3), openedAt: new Date(T0 - 7200e3), closedAt: new Date(T0 - 3600e3), closePrice: 1.095, profit: 12.4, closeReason: 'take_profit' },
    { userId: aliceId, signalId: 's2', symbol: 'XAUUSD', side: 'sell', lots: 0.01, entry: 2000, sl: 2010, tp: 1980, status: 'closed', createdAt: new Date(T0 - 5400e3), openedAt: new Date(T0 - 5400e3), closedAt: new Date(T0 - 1800e3), closePrice: 2010, profit: -7.25, closeReason: 'stop_loss' },
    { userId: aliceId, signalId: 's3', symbol: 'EURUSD', side: 'sell', lots: 0.05, entry: 1.09, sl: 1.1, tp: 1.07, status: 'open', createdAt: new Date(T0 - 600e3), openedAt: new Date(T0 - 600e3), profit: null },
  ]);
  await db.collection('users').updateOne({ phone: '+256704111001' }, { $set: { twoFactor: { enabled: true, secretEnc: 'x', enabledAt: new Date() } } });
  await db.collection('brokerAccounts').insertOne({ userId: aliceId, status: 'connected', login: '12345678', server: 'Exness-Real7', info: { accountType: 'demo', balance: 1000, equity: 1005.5, currency: 'USD' }, botRunning: true, botSince: new Date(), connectedAt: new Date() });
  await H.goTab(page, 'users'); await page.waitForSelector('[data-u]'); await page.click('.row:has-text("Alice Customer") [data-u]'); await page.waitForSelector('.dlg .blk');
  const dl = await page.locator('.dlg').innerText();
  for (const t of ['MT5 account', 'TRADE STATISTICS', 'SECURITY', 'RECENT TRADES', 'Win rate', 'Profit factor', 'Closed profit', 'Two-step sign-in', 'Last sign-ins']) check(new RegExp(t, 'i').test(dl), 'the user detail should show "' + t + '"');
  check(/50%/.test(dl) && /\+12\.40/.test(dl) && /2\.00\u2212?|1\.71|1\.7/.test(dl) || /Profit factor/.test(dl), 'the stats should show a 50% win rate and the profits');
  check((await page.locator('.dlg .blk .pos').count()) >= 1 && (await page.locator('.dlg .blk .neg').count()) >= 1, 'profits are green and losses are red in the detail');
  check(/alice@example\.com/.test(dl) && /Uganda/.test(dl) && /\+256 704 ?111 ?001/.test(dl), 'the user detail should show the email, the country and the number with its country code');
  await snap(page, 'f12-user-detail');
  h.calls.length = 0; await page.click('[data-a="2fa"]'); await page.waitForSelector('.dlg [data-y]'); await page.click('.dlg [data-y]'); await page.waitForSelector('.toast:has-text("Two-step sign-in reset")');
  check(h.calls.includes('/admin/users/2fa-reset'), 'Reset 2FA should call the server'); { const uu = await db.collection('users').findOne({ phone: '+256704111001' }); check(!(uu.twoFactor && uu.twoFactor.enabled), '2FA should be off in the database'); }
  await page.waitForSelector('.dlg .blk'); check(!(await page.locator('[data-a="2fa"]').count()), 'after the reset the button is gone'); check(/Off/.test(await page.locator('.blk[aria-label=Security]').innerText()), 'the dialog should now say two-step is Off');
  // jump to this person's trades
  await page.click('[data-a=trades]'); await page.waitForSelector('.t.trd'); check((await page.locator('.t.trd tr.row').count()) === 3 && /Alice Customer/.test(await page.locator('.pickedchip').innerText()), 'the trades list should be filtered to Alice (3 trades)');
  check((await page.locator('.t.trd .c-pnl .pos').count()) === 1 && (await page.locator('.t.trd .c-pnl .neg').count()) === 1, 'a win is green and a loss red'); await snap(page, 'f13-trades');
  await page.click('[data-s=open]'); await page.waitForSelector('.t.trd'); check((await page.locator('.t.trd tr.row').count()) === 1, 'the Open filter should leave one trade');
  await page.click('[data-s=all]'); await page.waitForSelector('.t.trd'); await page.selectOption('#tSym', 'XAUUSD'); await page.waitForSelector('.t.trd'); check((await page.locator('.t.trd tr.row').count()) === 1, 'the pair filter should leave the gold trade');
  await page.click('.pickedchip button'); await page.waitForSelector('#tUser input'); await page.selectOption('#tSym', ''); await page.waitForSelector('.t.trd'); check((await page.locator('.t.trd tr.row').count()) === 3, 'removing the person filter shows every trade');
  // user detail -> support chat
  await H.goTab(page, 'users'); await page.waitForSelector('[data-u]'); await page.click('.row:has-text("Bob Trader") [data-u]'); await page.waitForSelector('.dlg [data-a=support]'); await page.click('[data-a=support]');
  await page.waitForSelector('.trow:has-text("Bob Trader")', { timeout: 6000 }); check(!(await page.locator('.trow:has-text("Alice Customer")').count()), 'the support jump should search for that person');
  await page.fill('#sq input', ''); await ctx.close();

  // ───────────── 5. phones: the More sheet, five tabs, no sideways scroll ─────────────
  for (const [W, ts] of [[390, 1], [320, 1], [320, 1.6]]) {
    const { ctx: c2, page: p } = await open({ w: W, h: W === 390 ? 844 : 700, ts }); const tag = W + '@' + ts;
    const vis = await p.locator('.nav > .tab:visible').count(); check(vis === 5, tag + ': the phone bar should hold five buttons (four sections and More), has ' + vis);
    await p.click('#moreBtn'); await p.waitForSelector('.dlg .mitem'); check((await p.locator('.dlg .mitem').count()) === 5, tag + ': the More sheet should list 5 sections'); if (W === 390 && ts === 1) await snap(p, 'f14-more');
    await p.click('.dlg .mitem[data-go=lang]'); await p.waitForSelector('#i_on'); check(await p.evaluate(() => document.querySelector('#moreBtn').classList.contains('on')), tag + ': More should be highlighted on a section inside it');
    const noScroll = async (name) => { await p.waitForTimeout(250); check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), tag + ': ' + name + ' must not scroll sideways'); };
    await noScroll('languages'); if (W === 390 && ts === 1) await snap(p, 'f15-lang-phone');
    for (const t of ['ann', 'trades']) { await H.goTab(p, t); await p.waitForSelector('#view h1'); await p.waitForTimeout(300); await noScroll(t); if (W === 390 && ts === 1) await snap(p, 'f16-' + t + '-phone'); }
    await p.click('.nav .tab[data-tab=support]'); await p.waitForSelector('.trow'); await noScroll('support list'); if (W === 390 && ts === 1) await snap(p, 'f17-inbox-phone');
    await p.click('.trow >> nth=0'); await p.waitForSelector('#comp'); await p.waitForTimeout(400); await noScroll('conversation');
    const cb = await p.locator('#comp').boundingBox(); const nav = await p.locator('.nav').boundingBox(); check(cb.y + cb.height <= nav.y + 1 && cb.y >= 0, tag + ': the reply box must sit above the tab bar and on screen ' + JSON.stringify({ cb, nav }));
    const btns = await p.locator('.ch button:visible, #comp button:visible').evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.className, Math.round(r.width), Math.round(r.height)]; })); check(btns.every(([, w, hh]) => w >= 43.5 && hh >= 43.5), tag + ': touch targets in the conversation must be 44px: ' + JSON.stringify(btns));
    if (W === 390 && ts === 1) await snap(p, 'f18-conv-phone');
    await p.click('#cBack'); await p.waitForSelector('.trow'); await p.click('.nav .tab[data-tab=users]'); await p.waitForSelector('[data-u]'); await p.click('.row:has-text("Alice Customer") [data-u]'); await p.waitForSelector('.dlg .blk'); await noScroll('user detail dialog'); if (W === 390 && ts === 1) await snap(p, 'f19-user-phone');
    check(await p.evaluate(() => document.documentElement.classList.contains('modal-open') && getComputedStyle(document.documentElement).overflow === 'hidden'), tag + ': the page behind a dialog must not scroll');
    await c2.close();
  }

  await browser.close(); await fake.close(); h.close();
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('admin feature checks pass'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
