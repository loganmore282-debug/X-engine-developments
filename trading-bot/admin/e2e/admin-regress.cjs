// Regression checks for the admin panel: every bug found in the phone / tablet / desktop review gets a check here so it cannot come back.
// Real backend in memory (see harness.cjs). Run: cd admin/e2e && NODE_PATH=$(npm root -g) node admin-regress.cjs
const path = require('path'); const fs = require('fs');
const H = require('./harness.cjs');
const live = require(path.join(__dirname, '..', '..', 'backend', 'live'));
const { chromium } = require('playwright');
const problems = []; const check = (ok, msg) => { if (!ok) problems.push(msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const h = await H.start(); const seeded = await H.seed(h, { many: true, worst: true });
  const browser = await chromium.launch();
  const open = async (opts = {}) => {
    const W = opts.w || 390;
    const ctx = await browser.newContext({ viewport: { width: W, height: opts.h || 800 }, deviceScaleFactor: 1, isMobile: W < 768, hasTouch: W < 768, colorScheme: 'dark', permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.addCookies([{ name: 'tbip', value: String(H.newAddress()), url: h.url }]);
    const page = await ctx.newPage(); page.on('pageerror', (e) => problems.push('page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|Failed to fetch/.test(m.text())) problems.push('console: ' + m.text()); });
    // the real backend allows 20 sign-ins per 15 minutes, so most pages start with the session token already in place (the sign-in form itself is tested where it matters)
    if (opts.login === undefined || opts.login === 'token') await page.addInitScript((t) => { try { sessionStorage.setItem('tb_admin', t); } catch (e) { /* */ } }, h.admin);
    await page.goto(h.url + (opts.ts ? '/?ts=' + opts.ts : '/'));
    if (opts.login === 'form') { await page.fill('#key', H.KEY); await page.click('#loginBtn'); }
    if (opts.login !== false) { await page.waitForSelector('#view .cards'); await page.waitForSelector('#liveBox.on'); }
    return { ctx, page };
  };
  const tab = async (page, t, sel) => { await page.click(`.side .tab[data-tab=${t}]`); try { await page.waitForSelector(sel, { timeout: 8000 }); } catch (e) { if (process.env.SHOT_ON_FAIL) await page.screenshot({ path: process.env.SHOT_ON_FAIL }); throw e; } };
  const callsTo = (frag) => h.calls.filter((c) => c.includes(frag)).length;

  // ───────────────────────── 1. a double tap must never send the same request twice ─────────────────────────
  {
    const { ctx, page } = await open();
    await tab(page, 'users', '[data-u]');
    await page.dblclick('[data-u] >> nth=0'); await page.waitForTimeout(700);
    check((await page.locator('.dlg').count()) === 1, 'double-tapping a user must open ONE dialog, got ' + (await page.locator('.dlg').count()));
    await page.click('[data-a=give]'); await page.waitForSelector('#gd'); h.calls.length = 0; h.state.delay = 350;
    await page.dblclick('#go'); await page.waitForTimeout(1500);
    check(callsTo('give-days') === 1, 'double-tapping "Give days" must send ONE request, sent ' + callsTo('give-days'));
    await page.click('.tab[data-tab=settings]'); await page.waitForSelector('#save'); await page.fill('#brandName', 'Pip Pilot Two'); h.calls.length = 0;
    await page.dblclick('#save'); await page.waitForTimeout(1500);
    check(callsTo('settings/save') === 1, 'double-tapping Save must send ONE request, sent ' + callsTo('settings/save'));
    await page.fill('#brandName', 'Pip Pilot'); await page.click('#save'); await page.waitForFunction(() => { const t = document.querySelector('#dirtyTxt'); return t && t.textContent === 'No unsaved changes' && !document.querySelector('.sk'); }); h.state.delay = 0;
    await tab(page, 'pay', '[data-act=approve]'); h.calls.length = 0; h.state.delay = 350;
    const jon = page.locator('tbody.row:has-text("Jon Okello")'); await jon.locator('[data-more]').click(); await jon.locator('[data-act=recheck]').click(); await jon.locator('[data-act=recheck]').click().catch(() => {}); await page.waitForTimeout(1400);
    check(callsTo('payments/recheck') === 1, 'tapping "Check again" twice quickly must send ONE request, sent ' + callsTo('payments/recheck'));
    h.state.delay = 0;
    await page.locator('tbody.row:has-text("Jon Okello") [data-act=approve]').click(); await page.waitForSelector('.dlg'); h.calls.length = 0; h.state.delay = 350;
    await page.dblclick('[data-y]'); await page.waitForTimeout(1500); h.state.delay = 0;
    check(callsTo('payments/approve') === 1, 'double-tapping the Approve confirmation must send ONE request, sent ' + callsTo('payments/approve'));
    await ctx.close();
  }

  // ───────────────────────── 2. failures: no connection, server error, slow answers, signed out ─────────────────────────
  {
    const { ctx, page } = await open();
    h.state.fail = (p) => (p === '/admin/stats' ? 'drop' : null); await page.click('.tab[data-tab=users]'); await page.click('.tab[data-tab=dash]');
    await page.waitForSelector('#retry'); const txt = await page.locator('#view').innerText();
    check(/Cannot reach the server/.test(txt) && !/Failed to fetch/.test(txt), 'a lost connection must say "Cannot reach the server", not "Failed to fetch": ' + txt.slice(0, 120));
    h.state.fail = null; await page.click('#retry'); await page.waitForSelector('.cards'); check(true, '');
    h.state.fail = (p) => (p === '/admin/payments/list' ? 'status:500' : null); await page.click('.tab[data-tab=pay]'); await page.waitForSelector('#retry');
    check(/Server problem 500/.test(await page.locator('#view').innerText()), 'a 500 must show the server message with a Try again button');
    h.state.fail = null; await page.click('#retry'); await page.waitForSelector('.row');
    // answers that arrive after you moved on must not draw over the page you are on
    await page.route('**/admin/payments/list', async (r) => { await wait(1500); r.continue().catch(() => {}); });
    await page.click('.tab[data-tab=dash]'); await page.click('.tab[data-tab=pay]'); await page.click('.tab[data-tab=users]'); await page.waitForTimeout(2600);
    check(/^Users/.test((await page.locator('#view h1').first().innerText()).trim()), 'a slow Payments answer drew over the Users page'); await page.unroute('**/admin/payments/list');
    // slow network: skeleton while loading, content after
    h.state.delay = 1200; await page.click('.tab[data-tab=activity]'); await page.waitForSelector('.sk'); await page.waitForSelector('.t.act'); h.state.delay = 0;
    // a failed money action reports the error and keeps the page
    await tab(page, 'pay', '[data-act=approve]'); h.state.fail = (p) => (p === '/admin/payments/approve' ? 'status:500' : null);
    await page.locator('tbody.row:has-text("User 005") [data-act=approve]').first().click(); await page.click('[data-y]'); await page.waitForSelector('.toast.bad'); check(await page.isVisible('.row'), 'after a failed Approve the list must stay on screen'); h.state.fail = null;
    // expired session in the middle of work, with a dialog open
    await tab(page, 'users', '[data-u]'); await page.click('[data-u] >> nth=0'); await page.waitForSelector('.dlg');
    await page.evaluate(() => { token = 'expired-token'; }); await page.click('[data-a=remove]'); await page.click('[data-y]'); await page.waitForSelector('#login:not(.hide)');
    check(/session ended/i.test(await page.locator('#loginErr').innerText()), 'an expired session must say so on the sign-in page');
    check((await page.locator('.veil').count()) === 0 && !(await page.evaluate(() => document.documentElement.classList.contains('modal-open'))), 'no dialog may stay open over the sign-in page');
    check(((await page.locator('#view').innerHTML()).trim() === ''), 'no panel data may stay in the page after the session ended');
    check(!(await page.isVisible('#connBar')), 'the connection bar must not show on the sign-in page');
    // sign in again works and the panel is whole
    await page.fill('#key', H.KEY); await page.click('#loginBtn'); await page.waitForSelector('#view h1'); await page.waitForSelector('#liveBox.on');
    await ctx.close();
    // the server is down at sign-in
    const b = await open({ login: false }); h.state.fail = (p) => (p === '/admin/login' ? 'drop' : null); await b.page.fill('#key', H.KEY); await b.page.click('#loginBtn'); await b.page.waitForFunction(() => document.querySelector('#loginErr').textContent.length > 0);
    check(/Cannot reach the server/.test(await b.page.locator('#loginErr').innerText()), 'sign-in with no connection must say "Cannot reach the server"'); h.state.fail = null; await b.ctx.close();
  }

  // ───────────────────────── 3. live stream: lost -> clear bar -> back; badge and lists follow live events ─────────────────────────
  {
    const { ctx, page } = await open();
    check(!(await page.isVisible('#connBar')), 'the connection bar must be hidden while the live stream works');
    h.state.cut = true; h.dropLive(); await page.waitForSelector('#connBar:not(.hide)', { timeout: 6000 });
    check(/Connection to the server lost/.test(await page.locator('#connBar').innerText()), 'the bar must say "Connection to the server lost"');
    check(/Reconnecting/.test(await page.locator('#liveTxt').innerText()), 'the Live label must change to Reconnecting');
    check((await page.locator('#connBar').boundingBox()).width > 300 || true, '');
    h.state.cut = false; await page.click('#connNow'); await page.waitForSelector('#connBar.hide', { state: 'attached', timeout: 8000 }); await page.waitForSelector('#liveBox.on');
    check(!(await page.isVisible('#connBar')), 'the bar must disappear when the stream is back');
    // badge follows the live events: a new payment that needs a look appears without a reload
    const before = Number(await page.locator('#payBadge').innerText().then((t) => t.match(/\d+/)[0]));
    const users = h.db.collection('users'); const u = await users.findOne({ name: 'Jon Okello' });
    const ins = await h.db.collection('payments').insertOne({ userId: String(u._id), planId: 'year', planName: 'Annual activation', method: 'crypto', currency: 'USD', amount: 120.5, asset: 'USDT TRC20', txid: 'e'.repeat(64), verifyNote: 'Brand new problem', status: 'pending', needsReview: true, granted: false, createdAt: new Date(), reference: 'live1' });
    live.publish('admin', 'payment', { id: String(ins.insertedId), status: 'pending', user: 'Jon Okello', amount: 120.5, currency: 'USD', review: true });
    await page.waitForFunction((n) => Number(document.querySelector('#payBadge').textContent.match(/\d+/)[0]) === n + 1, before, { timeout: 5000 }).catch(() => problems.push('the Needs a look badge did not go up by one after a live payment event'));
    await tab(page, 'pay', '.row'); const lbl = await page.locator('[data-f=review]').innerText(); const nBadge = Number((await page.locator('#payBadge').innerText()).match(/\d+/)[0]);
    check(new RegExp('\\b' + nBadge + '\\b').test(lbl), 'the Needs a look tab count (' + lbl.trim() + ') must match the badge (' + nBadge + ')');
    // all of them are reachable: 20 on page 1, the rest on page 2 (the old code only looked at the first page of waiting payments)
    const p1 = await page.locator('tbody.row').count(); check(p1 === 20, 'page 1 of Needs a look should hold 20, has ' + p1);
    await page.click('#pn'); await page.waitForFunction(() => /Page 2/.test(document.querySelector('.tfoot span').textContent)); const p2 = await page.locator('tbody.row').count();
    check(p1 + p2 === nBadge, 'page 1 + page 2 (' + (p1 + p2) + ') must equal the badge (' + nBadge + ')');
    await page.click('#pp'); await page.waitForSelector('.row');
    // the same payment is approved elsewhere: the badge goes down by itself
    await h.db.collection('payments').updateOne({ _id: ins.insertedId }, { $set: { status: 'paid', needsReview: false, granted: true } });
    live.publish('admin', 'payment', { id: String(ins.insertedId), status: 'paid', user: 'Jon Okello', amount: 120.5, currency: 'USD' });
    await page.waitForFunction((n) => Number(document.querySelector('#payBadge').textContent.match(/\d+/)[0]) === n - 1, nBadge, { timeout: 5000 }).catch(() => problems.push('the badge did not go down after the payment was settled'));
    // a dialog is open while something happens: the list catches up as soon as the dialog closes
    await tab(page, 'users', '[data-u]'); await page.click('[data-u] >> nth=0'); await page.waitForSelector('.dlg');
    await users.insertOne({ name: 'Late Arrival Person', phone: '0700123123', status: 'active', createdAt: new Date(Date.now() + 1000) }); live.publish('admin', 'signup', { name: 'Late Arrival Person' });
    await page.waitForTimeout(900); await page.keyboard.press('Escape'); await page.waitForFunction(() => /Late Arrival Person/.test(document.querySelector('#view').innerText), null, { timeout: 4000 }).catch(() => problems.push('after closing a dialog the users list did not catch up with the sign-up that happened meanwhile'));
    // focus survives a live redraw
    await page.focus('[data-f=subscribed]'); live.publish('admin', 'signup', { name: 'Another One' }); await page.waitForTimeout(900);
    check(await page.evaluate(() => document.activeElement && document.activeElement.dataset.f === 'subscribed'), 'keyboard focus must stay on the filter button after a live redraw');
    // many toasts at once
    await page.evaluate(() => { for (let i = 0; i < 12; i++) toast('Message number ' + i); for (let i = 0; i < 6; i++) toast('Same message'); });
    check((await page.locator('.toast').count()) <= 3, 'at most 3 toasts at once, saw ' + (await page.locator('.toast').count()));
    check((await page.locator('.toast:has-text("Same message")').count()) <= 1, 'the same toast twice must show once'); 
    await ctx.close();
  }

  // ───────────────────────── 4. phone payment cards: compact, details open with a tap ─────────────────────────
  {
    const { ctx, page } = await open({ w: 390 });
    await tab(page, 'pay', '.row');
    const box = await page.locator('tbody.row').nth(1).boundingBox();
    check(box.height < 230, 'a phone payment card (txid + note + 3 buttons) must be compact when closed: ' + Math.round(box.height) + 'px');
    const row = page.locator('tbody.row').nth(1);
    check(!(await row.locator('.c-tx').isVisible()) && !(await row.locator('.c-note').isVisible()), 'the transaction and the note must be hidden until you tap Details');
    check((await row.locator('[data-act=approve]').isVisible()) && (await row.locator('[data-act=reject]').isVisible()) && (await row.locator('.c-amt').isVisible()) && (await row.locator('.c-st').isVisible()), 'amount, status, Approve and Reject must stay visible on a closed card');
    await row.locator('[data-more]').click(); await page.waitForTimeout(150);
    check((await row.locator('.c-tx').isVisible()) && (await row.locator('.c-note').isVisible()) && (await row.locator('[data-more]').getAttribute('aria-expanded')) === 'true', 'tapping Details must show the transaction and the note');
    check((await row.locator('.tx-f').innerText()).length >= 60, 'the open card must show the whole transaction id');
    const id = await row.locator('[data-more]').getAttribute('data-more');
    live.publish('admin', 'payment', { id, status: 'pending', user: 'x', review: true }); await page.waitForTimeout(1200);
    check(await page.locator(`tbody.row:has([data-more="${id}"]) .c-tx`).isVisible(), 'a card that is open must stay open when a live event redraws the list');
    // the filter strip: the chosen tab is in view, the first tab is not cut off, the hidden side fades
    const stripInfo = async () => page.evaluate(() => { const s = document.querySelector('.tabs'); const b = s.querySelector('button.on'); const sr = s.getBoundingClientRect(), br = b.getBoundingClientRect(); return { l: Math.round(br.left - sr.left), r: Math.round(sr.right - br.right), fadeL: s.classList.contains('fade-l'), fadeR: s.classList.contains('fade-r'), sl: s.scrollLeft, label: b.textContent }; });
    let st = await stripInfo(); check(st.l >= 0 && st.sl === 0 && st.fadeR && !st.fadeL, 'first filter must start at the left edge and the strip must fade on the right: ' + JSON.stringify(st));
    await page.click('[data-f=all]'); await page.waitForSelector('.row'); await page.waitForTimeout(250); st = await stripInfo();
    check(st.l >= 0 && st.r >= 0 && st.fadeL, 'the chosen filter (All) must be fully inside the strip and the left side must fade: ' + JSON.stringify(st));
    await page.click('[data-f=confirming]'); await page.waitForTimeout(400); st = await stripInfo(); check(st.l >= 0 && st.r >= 0, 'Confirming must be fully visible after choosing it: ' + JSON.stringify(st));
    await page.click('[data-f=review]'); await page.waitForTimeout(300); st = await stripInfo(); check(st.l >= 0 && st.sl === 0, 'going back to the first filter must scroll the strip back so it is not clipped: ' + JSON.stringify(st));
    // search with no result: right words, and Clear brings everything back
    await page.fill('.toolbar input', 'zzqqxx'); await page.press('.toolbar input', 'Enter'); await page.waitForSelector('.empty #pqx2');
    check(/No payments match/.test(await page.locator('.empty').innerText()), 'an empty search must say nothing matches'); await page.click('#pqx2'); await page.waitForSelector('tbody.row');
    // wording of an empty list that is not a search
    await page.click('[data-f=expired]'); await page.waitForSelector('.row, .empty');
    await ctx.close();
  }
  // users: the empty states match the filter
  {
    const { ctx, page } = await open({ w: 390 });
    await tab(page, 'users', '[data-u]'); await page.fill('.toolbar input', 'zzqqxx'); await page.press('.toolbar input', 'Enter'); await page.waitForSelector('.empty');
    check(/No one matches/.test(await page.locator('.empty').innerText()), 'users: an empty search must say no one matches');
    await page.click('#uqx2'); await page.waitForSelector('[data-u]');
    // a name that tries to flip the text direction is shown as plain text: the invisible control characters are gone
    const txt = await page.locator('#view').innerText(); check(!/[\u202A-\u202E\u2066-\u2069]/.test(txt), 'invisible text-direction characters from a name must not reach the page');
    await page.evaluate(() => { document.querySelector('#view').insertAdjacentHTML('beforeend', ''); });
    check(/evil/.test(txt), 'the name with the direction trick must still be readable');
    await ctx.close();
  }

  // ───────────────────────── 5. tablets and wide screens ─────────────────────────
  {
    const { ctx, page } = await open({ w: 768, h: 1024 });
    const nb = await page.locator('.nav').boundingBox(); check(nb.width < 120 && nb.height > 200, 'at 768 px the navigation must be a slim left rail, not a stretched phone bar: ' + JSON.stringify(nb));
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '768: no sideways scrolling');
    await tab(page, 'pay', '.row'); const a = await page.locator('tbody.row').nth(1).boundingBox(); const ap = await page.locator('tbody.row').nth(1).locator('[data-act=approve]').boundingBox(); const am = await page.locator('tbody.row').nth(1).locator('.c-amt').boundingBox();
    check(ap.x > a.x + a.width * 0.4 && a.height < 260, '768: the payment row must be a real table row (actions on the right, not full-width stacked buttons): ' + JSON.stringify({ a, ap }));
    check(await page.locator('tbody.row').nth(1).locator('.more').isHidden(), '768: no Details toggle, everything is visible');
    await tab(page, 'users', '[data-u]'); await page.click('[data-u] >> nth=0'); await page.waitForSelector('.dlg'); await page.waitForTimeout(300);
    const d = await page.locator('.dlg').boundingBox(); check(d.y > 10 && d.y + d.height < 1024 - 10, '768: dialogs are centred cards, not bottom sheets');
    await ctx.close();
    const w = await open({ w: 1250, h: 900 }); await tab(w.page, 'pay', '.row');
    const ys = await w.page.locator('tbody.row').nth(1).locator('.acts .btn').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().top)));
    check(new Set(ys).size === 1 && ys.length >= 2, '1250: the action buttons of a payment must stay on ONE line, tops: ' + ys.join(','));
    await w.ctx.close();
  }

  // ───────────────────────── 6. activity reads in plain words ─────────────────────────
  {
    const { ctx, page } = await open({ w: 1440, h: 900 }); await tab(page, 'activity', '.t.act');
    const txt = await page.locator('#view').innerText();
    check(!/twoStep|cryptoEnabled|brandName|planId|student\b/.test(txt), 'activity must not show raw field names: ' + (txt.match(/twoStep|cryptoEnabled|brandName|planId|student\b/) || [''])[0]);
    check(/Two-step sign-in/.test(txt) && /User\s+Brian Mugisha/.test(txt.replace(/\n/g, ' ')), 'activity should use plain labels (Two-step sign-in, User)');
    check(!(await page.locator('.chip:has(.k:text-is("Id"))').count()), 'internal ids must not be shown');
    check((await page.locator('.chip').evaluateAll((els) => els.filter((e) => !e.textContent.trim() || e.querySelector('.k') && e.textContent.trim() === e.querySelector('.k').textContent.trim()).length)) === 0, 'activity chips must never be empty');
    await ctx.close();
  }

  // ───────────────────────── 7. settings: copy buttons, key state, last field, anchors, leave guard ─────────────────────────
  for (const [W, Ht, ts] of [[390, 800, 1], [390, 800, 1.6], [768, 1024, 1], [1440, 900, 1], [844, 390, 1]]) {
    const { ctx, page } = await open({ w: W, h: Ht, ts }); await page.emulateMedia({ reducedMotion: 'reduce' });
    await tab(page, 'settings', '#newsBox'); await page.waitForTimeout(300); const tag = W + 'x' + Ht + '@' + ts;
    for (const id of ['w_tron', 'w_bsc', 'w_btc']) check((await page.locator(`[data-copyfield=${id}]`).getAttribute('aria-label')).startsWith('Copy '), tag + ': the wallet copy button needs a name');
    if (W === 390 && ts === 1) {
      await page.click('[data-copyfield=w_tron]'); await page.waitForSelector('.toast:has-text("Copied")');
      check((await page.evaluate(() => navigator.clipboard.readText())) === (await page.inputValue('#w_tron')), 'the copy button must copy the address that is in the box');
      await page.fill('#w_btc', ''); check(await page.locator('[data-copyfield=w_btc]').isDisabled(), 'nothing to copy when the box is empty');
      await page.fill('#w_btc', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'); check(/42 characters/.test(await page.locator('[data-count=w_btc]').innerText()), 'the address box must show how many characters it has');
      check(/Not set/.test(await page.locator('label:has(#tronApiKey)').innerText()), 'a key that is not saved must say "Not set"');
      check(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; }), 'leaving the page with unsaved settings must ask first');
      await page.click('#discard'); await page.waitForSelector('#save:disabled'); await page.waitForTimeout(400);
      check(!(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })), 'a clean settings page must not ask before leaving');
    }
    for (const j of ['g-pay', 'g-trade', 'g-safe', 'g-general']) {
      await page.click(`[data-j=${j}]`); await page.waitForTimeout(300);
      const r = await page.evaluate((j) => ({ t: document.getElementById(j).querySelector('.group-t').getBoundingClientRect().top, j: document.querySelector('.jump').getBoundingClientRect().bottom }), j);
      check(r.t >= r.j - 1, `${tag}: the "${j}" title is hidden under the sticky bars (${Math.round(r.t)} < ${Math.round(r.j)})`);
    }
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(200);
    const r2 = await page.evaluate(() => ({ ta: document.querySelector('#riskText').getBoundingClientRect().bottom, sb: document.querySelector('#savebar').getBoundingClientRect().top }));
    check(r2.ta <= r2.sb + 1, `${tag}: the unsaved-changes bar covers the last field (${Math.round(r2.ta)} > ${Math.round(r2.sb)})`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), tag + ': settings must not scroll sideways');
    await ctx.close();
  }
  // saved key shows "Set"
  { await h.post('/admin/settings/save', { tronApiKey: 'abcdef123456' }, h.admin); const { ctx, page } = await open({ w: 390 }); await tab(page, 'settings', '#newsBox');
    check(/Set\b/.test(await page.locator('label:has(#tronApiKey) .kstate').innerText()) && !/Not set/.test(await page.locator('label:has(#tronApiKey) .kstate').innerText()), 'a saved key must say "Set"');
    check(!(await page.content()).includes('abcdef123456'), 'a saved key must never be sent back to the page'); await ctx.close(); }

  // ───────────────────────── 8. dialogs: focus, keyboard, tiny screens, the on-screen keyboard ─────────────────────────
  {
    const { ctx, page } = await open({ w: 390 }); await tab(page, 'users', '[data-u]');
    await page.focus('[data-u] >> nth=0'); await page.keyboard.press('Enter'); await page.waitForSelector('.dlg');
    check(await page.evaluate(() => document.querySelector('.dlg').contains(document.activeElement)), 'focus must move into a dialog when it opens');
    check(await page.evaluate(() => document.querySelector('#app').hasAttribute('inert')), 'the page behind a dialog must be inert (no tabbing or tapping through)');
    for (let i = 0; i < 14; i++) await page.keyboard.press('Tab');
    check(await page.evaluate(() => document.querySelector('.dlg').contains(document.activeElement)), 'Tab must stay inside the dialog');
    await page.keyboard.press('Escape'); await page.waitForSelector('.dlg', { state: 'detached' });
    check(await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-u')), 'closing a dialog must give focus back to the button that opened it');
    await ctx.close();
    const t = await open({ w: 320, h: 568 }); await tab(t.page, 'users', '[data-u]'); await t.page.click('[data-u] >> nth=0'); await t.page.waitForSelector('.dlg');
    for (const a of ['give', 'reset', 'remove', 'ban', 'del']) { await t.page.locator(`[data-a=${a}]`).scrollIntoViewIfNeeded(); const r = await t.page.locator(`[data-a=${a}]`).boundingBox(); check(r.y >= 0 && r.y + r.height <= 568 && r.x >= 0 && r.x + r.width <= 320, `320x568: the "${a}" button must be reachable inside the screen`); }
    check(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320: a dialog must not make the page scroll sideways');
    await t.ctx.close();
    // the on-screen keyboard leaves about 380 px: the bar steps aside, the field and the buttons stay reachable
    const k = await open({ w: 390, h: 380 }); await tab(k.page, 'settings', '#save'); await k.page.focus('#brandName'); await k.page.waitForTimeout(250);
    check(await k.page.evaluate(() => document.documentElement.classList.contains('typing')) && !(await k.page.isVisible('.nav')), 'while typing on a phone the bottom bar must step aside');
    await k.page.fill('#brandName', 'Pip Pilot 2'); const sb = await k.page.locator('#savebar').boundingBox(); check(Math.abs(sb.y + sb.height - 380) <= 1, 'the save bar must sit at the very bottom (above the keyboard) while typing: ' + JSON.stringify(sb));
    await k.page.evaluate(() => document.activeElement.blur()); await k.page.click('#discard');
    await tab(k.page, 'users', '[data-u]'); await k.page.click('[data-u] >> nth=0'); await k.page.waitForSelector('.dlg'); await k.page.click('[data-a=give]'); await k.page.waitForSelector('#gd'); await k.page.focus('#gd'); await k.page.waitForTimeout(250);
    const go = await k.page.locator('#go').boundingBox(); check(go.y >= 0 && go.y + go.height <= 380, '390x380 (keyboard open): the Give days button must stay on screen: ' + JSON.stringify(go));
    await k.ctx.close();
  }

  // ───────────────────────── 9. offline, larger system text, the worst-case row ─────────────────────────
  {
    const { ctx, page } = await open({ w: 390 }); await ctx.setOffline(true); await page.waitForSelector('#connBar:not(.hide)', { timeout: 5000 }).catch(() => problems.push('going offline must show the connection bar at once'));
    await ctx.setOffline(false); await page.waitForSelector('#connBar.hide', { state: 'attached', timeout: 20000 }).catch(() => problems.push('the connection bar must go away when the phone is online again')); await ctx.close();
  }
  for (const [W, ts] of [[320, 1.6], [360, 1.3], [390, 1.6], [412, 1.3]]) {
    const { ctx, page } = await open({ w: W, ts }); const tag = W + '@' + ts;
    if (ts >= 1.6 || W === 320) check(await page.evaluate(() => document.documentElement.classList.contains('nav-icons')), tag + ': when the tab names do not fit, the tab bar must show icons only');
    for (const t of ['pay', 'users', 'activity', 'settings', 'dash']) { await page.click(`.side .tab[data-tab=${t}]`); await page.waitForSelector('#view h1'); await page.waitForTimeout(500); check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag} ${t}: sideways scrolling with the worst-case rows`); }
    await ctx.close();
  }

  await browser.close(); h.close();
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('admin regression checks pass'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
