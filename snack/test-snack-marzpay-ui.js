'use strict';
// The Recharge page of the UGANDA copy (SNACK_REGION=ug) in a real browser against a fake MarzPay: UGX amounts, the channel reads Mobile Money (no BankPay), Pay ->
// the loader -> a waiting screen "Approve payment on your phone" (amount, number, hint with the right shortcode, countdown), the member approves on the "phone" and the app says the
// wallet was credited by itself; Refresh before approving says "Not received yet"; a refused prompt says so; a prompt left open is picked up again after a reload.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mzui-')), BACK = 6001 + Math.floor(Math.random() * 89), FRONT = 6100 + Math.floor(Math.random() * 90), KEY = 'mzui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const MZKEY = Buffer.from('apikey:apisecret').toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const collects = new Map(); let collectMode = 'accept';
const jsn = (res, code, o) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const u = new URL(req.url, 'http://x'); let j = {}; try { j = b ? JSON.parse(b) : {}; } catch (_) {}
    if (req.method === 'POST' && u.pathname === '/collect-money') {
      if (collectMode === 'refuse') return jsn(res, 400, { status: 'error', message: 'Insufficient funds in the wallet' });
      const uuid = crypto.randomUUID(); collects.set(uuid, { status: 'processing', amount: j.amount, reference: j.reference, phone: j.phone_number });
      return jsn(res, 200, { status: 'success', data: { transaction: { uuid, reference: j.reference, status: 'processing', amount: { raw: j.amount } } } });
    }
    const m = u.pathname.match(/^\/collect-money\/([0-9a-f-]+)$/);
    if (req.method === 'GET' && m) { const t = collects.get(m[1]); if (!t) return jsn(res, 404, { status: 'error' }); return jsn(res, 200, { status: 'success', data: { transaction: { uuid: m[1], reference: t.reference, status: t.status, amount: { raw: t.amount } } } }); }
    jsn(res, 404, { status: 'error' });
  });
});
let child; const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f); if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', SNACK_REGION: 'ug', MARZPAY_KEY: MZKEY, MARZPAY_BASE: 'http://127.0.0.1:' + fake.address().port, PUBLIC_API_URL: base }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { minDeposit: 5000 } }) });
  const PHONE = '772123456', su = await J('POST', '/auth/signup', { phone: PHONE, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const T = su.j.token;
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); await ctx.addInitScript(() => { try { localStorage.setItem('snTourForce', '1'); ['home', 'assets', 'promo', 'network', 'account'].forEach(k => localStorage.setItem('snTour_page_' + k, '1')); } catch (_) {} }); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const wallet = async () => (await J('GET', '/account', null, T)).j.account.walletBalance;
  const approve = phone => { for (const t of collects.values()) if (t.phone === '+256' + phone && t.status === 'processing') t.status = 'completed'; };
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    await p.fill('#loginPhone', PHONE); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(400);
    ok(await p.evaluate(() => (STATE.settings || {}).marzpayOn === true && !(STATE.settings || {}).bankpayOn), 'the app is told MarzPay is on and BankPay is not');
    ok(await p.evaluate(() => REGION.currency === 'UGX' && REGION.dialCode === '256'), 'the region is Uganda: UGX, +256');
    await p.evaluate(() => { try { openDepositFormSheet(); } catch (e) { window.__e = String(e); } }); await sleep(900);
    ok(await p.evaluate(() => !!document.getElementById('depSubmitBtn')), 'the Recharge page opens');
    ok(await p.evaluate(() => { const b = [...document.querySelectorAll('.sn-chs button')]; return b.length === 1 && b[0].textContent.trim() === 'Uganda Pay' && !/BankPay|FCFA/i.test(document.body.innerText); }), 'one channel, Uganda Pay (no BankPay, no FCFA on the page)');
    // the admin can rename the payment method; the app shows the new name after its settings reload
    const rn = await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { payMethodName: '  <b>Pay Uganda</b> "x"  ' } }) }).then(r => r.json());
    ok(rn.status === 'success', 'the admin can save a payment method name');
    const pub = await fetch(base + '/public/settings').then(r => r.json());
    ok(pub.settings && pub.settings.payMethodName === 'Pay Uganda x', 'the name is cleaned (no tags or quotes) and public: ' + JSON.stringify(pub.settings && pub.settings.payMethodName));
    await p.evaluate(async () => { try { closeSheet(); } catch (_) {} const r = await api('/public/settings'); if (r.status === 'success') Object.assign(STATE.settings, r.settings); openDepositFormSheet(); }); await sleep(900);
    ok(await p.evaluate(() => { const b = document.querySelector('.sn-chs button'); return !!b && b.textContent.trim() === 'Pay Uganda x'; }), 'the Recharge page shows the name the admin typed');
    await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { payMethodName: '' } }) });
    await p.evaluate(async () => { try { closeSheet(); } catch (_) {} const r = await api('/public/settings'); if (r.status === 'success') Object.assign(STATE.settings, r.settings); openDepositFormSheet(); }); await sleep(900);
    ok(await p.evaluate(() => document.querySelector('.sn-chs button').textContent.trim() === 'Uganda Pay'), 'a blank name goes back to Uganda Pay');
    ok(await p.evaluate(() => !document.getElementById('depPhone')), 'no number box on the Recharge page (the number is typed on the payment pages)');
    ok(await p.evaluate(() => /UGX/.test(document.querySelector('.sn-ab b').textContent) && /UGX 5,000/.test(document.querySelector('.sn-notes').textContent)), 'amounts are in UGX, the minimum UGX 5,000');
    const gpShown = async id => { for (let i = 0; i < 30; i++) { await sleep(300); if (await p.evaluate(i2 => { const e = document.getElementById(i2); return !!e && e.classList.contains('show'); }, id)) return true; } return false; };
    const toastNow = () => p.evaluate(() => (document.getElementById('gpToast') || {}).textContent || '');
    // Pay -> loader -> page 1 (the Phone Store payment pages)
    await p.evaluate(() => snRechAmt(20000)); await p.click('#depSubmitBtn');
    ok(await gpShown('pcGpPick'), 'the select-network page opens');
    // the guided tutorial (first time on this phone): the X to cancel, the network, the number, Confirm. NEXT shrinks the lit box and opens the next; the dark lifts after the last
    ok(await p.waitForFunction(() => !!document.querySelector('#gpRoot #snTour .tr-ti'), null, { timeout: 6000 }).then(() => true, () => false), 'page 1 opens its guided tutorial (first time on the phone)');
    { const seen1 = [];
      for (let k = 0; k < 4; k++) {
        await sleep(650);
        seen1.push(await p.evaluate(() => { const t = document.querySelector('#snTour .tr-ti'), h = document.querySelector('#snTour .tr-h').getBoundingClientRect(), x = document.querySelector('#pcGpPick .gp-x').getBoundingClientRect(); return { t: t.textContent, w: Math.round(h.width), cx: Math.round(h.left + h.width / 2), cy: Math.round(h.top + h.height / 2), xx: Math.round(x.left + x.width / 2), xy: Math.round(x.top + x.height / 2) }; }));
        if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '-p1-' + k + '.png' });
        if (k === 0) { ok(Math.abs(seen1[0].cx - seen1[0].xx) <= 3 && Math.abs(seen1[0].cy - seen1[0].xy) <= 3, 'the first lit box is the X to cancel: ' + JSON.stringify(seen1[0]));
          ok(await p.evaluate(() => { const c = document.getElementById('gpConfirm').getBoundingClientRect(), e = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2); return !!e && !!e.closest('#snTour'); }), 'while it shows, a tap anywhere else lands on the dark, not on the page under it'); }
        if (k < 3) { await p.click('#snTour .tr-nx'); await sleep(120); if (k === 0) ok(await p.evaluate(() => { const h = document.querySelector('#snTour .tr-h').getBoundingClientRect(); return h.width < 40; }), 'NEXT shrinks the lit box to a dot first'); }
      }
      ok(seen1.map(x => x.t).join(' | ') === 'Cancel anytime | Choose your network | Your phone number | Confirm', 'page 1 tutorial: X to cancel, network, number, Confirm: ' + seen1.map(x => x.t).join(' | '));
      ok(await p.evaluate(() => document.querySelector('#snTour .tr-sk').style.display !== 'none' && document.querySelector('#snTour .tr-nx').textContent === 'Next'), 'SKIP and NEXT buttons');
      await p.click('#snTour .tr-nx'); await sleep(1100);
      ok(await p.evaluate(() => !document.getElementById('snTour') && localStorage.getItem('snTour_gp_pick') === '1'), 'after the last step the dark lifts away, and it is remembered (shown once)'); }
    const pk = await p.evaluate(() => ({ amt: document.getElementById('gpAmt1').textContent, cur: document.getElementById('gpCur1').textContent, dial: document.getElementById('gpDial').textContent, cards: [...document.querySelectorAll('#pcGpPick .gp-m')].map(e => e.dataset.name), w: document.getElementById('pcGpPick').getBoundingClientRect().width, hh: document.getElementById('pcGpPick').getBoundingClientRect().height }));
    ok(pk.amt === '20,000' && pk.cur === 'UGX' && pk.dial === '+256', 'page 1 shows UGX 20,000 and +256: ' + JSON.stringify(pk));
    ok(pk.cards.join() === 'MTN,Airtel', 'two cards, MTN and Airtel: ' + pk.cards); ok(pk.w >= 359 && pk.hh >= 759, 'page 1 fills the screen');
    // a fresh page, not the Recharge page showing through: page 1 is the opaque black-to-grey page, page 2 the opaque light page, and the Recharge sheet is hidden under them
    ok(await p.evaluate(() => /linear-gradient/.test(getComputedStyle(document.getElementById('pcGpPick')).backgroundImage)), 'page 1 has its own dark background (nothing shows through)');
    // the sizes are Phone Store's real phone pixels: the Confirm pill is 170.5 x 45.1 phone pixels whatever the phone (Snack's layout is 360 wide and scaled, --gpk undoes that)
    for (const w of [360, 390, 412]) {
      await p.setViewportSize({ width: w, height: 800 }); await sleep(500);
      const cz = await p.evaluate(() => { const r = document.getElementById('gpConfirm').getBoundingClientRect(); return { w: r.width, h: r.height, k: getComputedStyle(document.documentElement).getPropertyValue('--gpk'), iw: innerWidth, sw: screen.width }; });
      const scale = cz.sw && cz.iw ? cz.sw / cz.iw : 1;
      ok(Math.abs(cz.w * scale - 170.5) < 1.5 && Math.abs(cz.h * scale - 45.1) < 1.5, 'the Confirm pill is 170.5 x 45.1 phone pixels on a ' + w + ' wide phone: ' + JSON.stringify(cz));
    }
    await p.setViewportSize({ width: 360, height: 760 }); await sleep(400);
    await p.click('#gpConfirm'); await sleep(300); ok(/select a payment method/i.test(await toastNow()), 'Confirm with no network picked says so: ' + await toastNow());
    await p.click('#pcGpPick .gp-m[data-name="MTN"]'); await p.click('#gpConfirm'); await sleep(300); ok(/enter payment account number/i.test(await toastNow()), 'Confirm with no number says so: ' + await toastNow());
    await p.fill('#gpPhone', '77212'); await p.click('#gpConfirm'); await sleep(300); ok(/format is incorrect/i.test(await toastNow()), 'a short number is refused: ' + await toastNow()); await sleep(2600);
    await p.fill('#gpPhone', PHONE); await p.click('#gpConfirm');
    ok(await gpShown('pcGpPay'), 'the Approve-on-your-phone page opens');
    await sleep(900);
    const w = await p.evaluate(() => ({ t: document.getElementById('gpStep1T').textContent, a: document.getElementById('gpAmt2').textContent, c: document.getElementById('gpCur2').textContent, acct: document.getElementById('gpAcct').textContent, mine: document.getElementById('gpMine').textContent, how: document.getElementById('gpHow').textContent, steps: document.getElementById('gpSteps').textContent, tm: [...document.querySelectorAll('#gpTimer i')].map(i => i.textContent).join(''), b: document.getElementById('gpRefresh').textContent, w: document.getElementById('pcGpPay').getBoundingClientRect().width }));
    ok(w.t === 'Approve payment on your phone', 'it says Approve payment on your phone: ' + w.t);
    ok(w.a === '20,000' && w.c === 'UGX', 'the amount: ' + w.a + ' ' + w.c); ok(/772 123 456/.test(w.acct) && w.mine === '0' + PHONE, 'the number: ' + w.acct + ' / ' + w.mine);
    ok(/MTN/.test(w.how) && /\*165#/.test(w.steps) && /My Approvals/.test(w.steps), 'MTN steps with *165#: ' + w.steps);
    ok(/^0(014|015)\d\d$/.test(w.tm) || /^00(14|15)\d\d$/.test(w.tm), 'a countdown from about 15 minutes: ' + w.tm); ok(w.b === 'Refresh', 'a Refresh button');
    // the guide on page 2 has not been seen: the page is open but NOTHING was sent to the phone yet
    await sleep(1500);
    ok(collects.size === 0, 'page 2 is open with its guide up, and no request has reached MarzPay yet: ' + collects.size);
    ok(await p.evaluate(() => !localStorage.getItem('snack_mz_pending')), 'nothing is saved as pending while the request is held');
    ok(await p.evaluate(() => /will be sent to your/.test(document.getElementById('gpCopySub').textContent)), 'the page says the request will be sent when the guide ends: ' + await p.evaluate(() => document.getElementById('gpCopySub').textContent));
    // page 2 has its own tutorial (first time): the X first. SKIP ends it
    ok(await p.waitForFunction(() => { const t = document.querySelector('#gpRoot #snTour .tr-ti'); return !!t && t.textContent === 'Cancel anytime'; }, null, { timeout: 6000 }).then(() => true, () => false), 'page 2 opens its guided tutorial with the X to cancel first');
    await sleep(500); if (process.env.SHOTS) { await p.screenshot({ path: process.env.SHOTS + '-p2-0.png' }); await p.click('#snTour .tr-nx'); await sleep(1000); await p.screenshot({ path: process.env.SHOTS + '-p2-1.png' }); await p.click('#snTour .tr-nx'); await sleep(1000); await p.screenshot({ path: process.env.SHOTS + '-p2-2.png' }); }
    ok(await p.evaluate(() => /Nothing is sent to your phone until this guide ends/.test(document.querySelector('#snTour .tr-tx').textContent)), 'the guide says nothing is sent until it ends');
    ok(collects.size === 0, 'still nothing sent while the guide is read');
    await p.click('#snTour .tr-sk'); await sleep(1800);
    ok(await p.evaluate(() => !document.getElementById('snTour') && localStorage.getItem('snTour_gp_pay') === '1'), 'SKIP ends the tutorial (and it is remembered)');
    ok(collects.size === 1 && [...collects.values()][0].phone === '+256' + PHONE && [...collects.values()][0].amount === 20000, 'when SKIP ends the guide, ONE collect request reaches MarzPay with the right number and amount: ' + collects.size);
    ok(await p.evaluate(() => /was sent to your/.test(document.getElementById('gpCopySub').textContent) && !!JSON.parse(localStorage.getItem('snack_mz_pending') || 'null').open), 'then the page says it was sent, and the order is saved as open');
    // the member leaves to approve and the app comes back fresh (a reload): the Approve page is brought back, not the home screen
    await p.goto('http://127.0.0.1:' + FRONT + '/');
    ok(await gpShown('pcGpPay') || await (async () => { for (let i = 0; i < 20; i++) { await sleep(500); if (await p.evaluate(() => { const e = document.getElementById('pcGpPay'); return !!e && e.classList.contains('show'); })) return true; } return false; })(), 'after a reload the Approve page comes back by itself');
    ok(await p.evaluate(() => /Approve payment on your phone/.test(document.getElementById('gpStep1T').textContent) && document.getElementById('gpAmt2').textContent === '20,000'), 'it is the same page again, with the same amount');
    ok(collects.size === 1, 'the reload sent no second request: ' + collects.size);
    // Refresh before approving
    await p.click('#gpRefresh'); await sleep(1100);
    ok(/Not received yet/.test(await toastNow()), 'Refresh before approving says it was not received yet: ' + await toastNow());
    // the member approves on the phone: Refresh turns to Paid by itself
    const w0 = await wallet(); approve(PHONE);
    let said = false; for (let i = 0; i < 30 && !said; i++) { await sleep(500); said = await p.evaluate(() => (document.getElementById('gpRefresh') || {}).textContent === 'Paid'); }
    ok(said, 'the page turns to Paid by itself'); ok((await wallet()) - w0 === 20000, 'credited once: UGX 20,000');
    ok(await p.evaluate(() => document.getElementById('gpPaidN').textContent === '20,000'), 'the paid amount shows 20,000');
    await sleep(2300);
    // the owner's phone: the EN / LU button had been dragged to the top right, right over the X. During the tutorial it steps aside, so the X (not the button) is what is lit and tapped.
    { const fab = await p.evaluate(() => { const f = document.getElementById('langFab'), x = document.querySelector('#pcGpPay .gp-x').getBoundingClientRect(); f.style.left = Math.round(x.left + x.width / 2 - f.offsetWidth / 2) + 'px'; f.style.top = Math.round(x.top + x.height / 2 - f.offsetHeight / 2) + 'px'; return new Promise(r => setTimeout(() => { const e = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); r({ fabHidden: getComputedStyle(f).visibility === 'hidden' || getComputedStyle(f).opacity === '0', hitIsX: !!e && !!e.closest('.gp-x'), hit: e ? (e.id || e.className || e.tagName) : null }); }, 400)); });
      ok(fab.fabHidden && fab.hitIsX, 'with the language button parked over the X, it steps aside and the X is what is there: ' + JSON.stringify(fab)); }
    { const pc = await p.evaluate(() => { const t = document.querySelector('#gpRoot #snTour'); if (!t) return null; const x = document.querySelector('#pcGpPay .gp-x').getBoundingClientRect(), e = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
        return { title: t.querySelector('.tr-ti').textContent, text: t.querySelector('.tr-tx').textContent, skip: getComputedStyle(t.querySelector('.tr-sk')).display, next: t.querySelector('.tr-nx').textContent, xTappable: !!e && !!e.closest('.gp-x'), hit: e ? e.tagName + '.' + (e.className || e.id || '') : null }; });
      ok(pc && pc.title === 'Payment received' && /go back and purchase/.test(pc.text) && pc.skip === 'none' && pc.next === 'OK', 'two seconds after the payment the page darkens, only the X is lit, with an OK: ' + JSON.stringify(pc));
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '-paid.png' });
      ok(pc && pc.xTappable, 'the lit X can still be tapped through the dark: ' + JSON.stringify(pc)); }
    // the tutorial takes the member back: tap the lit X -> pages close, the Recharge sheet is gone too
    await p.evaluate(() => document.querySelector('#pcGpPay .gp-x').click()); await sleep(1200);
    ok(await p.evaluate(() => !document.getElementById('pcGpPay').classList.contains('show') && !document.getElementById('pcGpPick').classList.contains('show')), 'the X closes the payment pages');
    ok(await p.evaluate(() => !document.getElementById('sheetBg').classList.contains('show')), 'and the Recharge page is closed too (back in the app)');
    // an Airtel number gets the Airtel steps; the typed number is the one asked
    await sleep(1500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} try { openDepositFormSheet(); } catch (_) {} }); await sleep(800);
    await p.evaluate(() => snRechAmt(10000)); await p.click('#depSubmitBtn'); ok(await gpShown('pcGpPick'), 'page 1 opens again');
    await p.evaluate(() => localStorage.removeItem('snTour_gp_pay'));   // so page 2 shows its tutorial once more, to see it in Luganda
    await p.click('#pcGpPick .gp-m[data-name="Airtel"]'); await p.fill('#gpPhone', '751234567'); await p.click('#gpConfirm'); ok(await gpShown('pcGpPay'), 'page 2 opens for Airtel'); await sleep(900);
    const aw = await p.evaluate(() => ({ how: document.getElementById('gpHow').textContent, steps: document.getElementById('gpSteps').textContent, mine: document.getElementById('gpMine').textContent }));
    ok(aw.mine === '0751234567' && /AIRTEL/.test(aw.how) && /\*185#/.test(aw.steps), 'a typed Airtel number is used and the steps say *185#: ' + JSON.stringify(aw));
    ok(![...collects.values()].some(t => t.phone === '+256751234567'), 'the Airtel request is held too while its guide is up');
    // the language button: Luganda only on the payment pages, the app stays English
    ok(await p.evaluate(() => { const b = document.getElementById('langFab'); return !!b && /EN|LU/i.test(b.textContent); }), 'the EN / LU button is on the payment pages');
    ok(await p.waitForFunction(() => !!document.querySelector('#gpRoot #snTour .tr-ti'), null, { timeout: 6000 }).then(() => true, () => false), 'the tutorial is up on page 2 again (its flag was cleared)');
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('langFab')).visibility === 'hidden'), 'while the tutorial is up the EN / LU button is out of the way (it can never sit over what is lit)');
    // the language is changed by the button's own handler here (a person does it before or after the tutorial: the tutorial re-reads the language)
    await p.evaluate(() => document.getElementById('langFab').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))); await sleep(900);
    { const lt = await p.evaluate(() => ({ t: document.querySelector('#snTour .tr-ti').textContent, x: document.querySelector('#snTour .tr-tx').textContent, sk: document.querySelector('#snTour .tr-sk').textContent, nx: document.querySelector('#snTour .tr-nx').textContent }));
      ok(lt.t === 'Sazaamu essaawa yonna' && /Nyiga X/.test(lt.x) && lt.sk === 'Buuka' && lt.nx === 'Eddako', 'the tutorial speaks Luganda with the page: ' + JSON.stringify(lt)); }
    await p.click('#snTour .tr-sk'); await sleep(1800);
    ok([...collects.values()].some(t => t.phone === '+256751234567'), 'when the guide ends MarzPay is asked to prompt the typed number');
    ok(await p.evaluate(() => !!document.getElementById('langFab')) && await p.evaluate(() => !/Approve payment on your phone/.test(document.getElementById('gpStep1T').textContent)), 'one tap on EN / LU turns the payment page into Luganda: ' + await p.evaluate(() => document.getElementById('gpStep1T').textContent));
    ok(await p.evaluate(() => LANG === 'en' && !document.getElementById('langFab').classList.contains('drag')), 'the rest of the app stays English (Luganda is only on the payment pages)');
    // ...fully: no English word left on the page (MTN/Airtel's own menu names My Account / My Approvals stay as the phone shows them), and nothing breaks out of its box
    const lgChk = await p.evaluate(() => { const t = document.getElementById('gpRoot').innerText, rb = document.getElementById('gpRefresh'), rib = document.querySelector('#pcGpPay .gp-ribbon'); return { left: (t.match(/\b(Refresh|Payment|Approve|Total|Amount|Loading|Confirm|expires|reminder|account)\b/g) || []), pill: rb.scrollWidth <= rb.clientWidth + 1, ribbon: rib.scrollHeight <= rib.clientHeight + 1, lang: document.documentElement.getAttribute('data-gplang') }; });
    ok(lgChk.left.length === 0, 'Luganda leaves no English word on the page: ' + lgChk.left.join(',')); ok(lgChk.pill, 'the Luganda word fits inside the Refresh pill'); ok(lgChk.ribbon, 'the ribbon text stays on one line'); ok(lgChk.lang === 'lg', 'the page knows it is in Luganda');
    await p.click('#langFab'); await sleep(700); ok(await p.evaluate(() => /Approve payment on your phone/.test(document.getElementById('gpStep1T').textContent)), 'a second tap goes back to English');
    // closing the pages keeps the order: reload and approve -> the wallet updates by itself
    await p.evaluate(() => document.querySelector('#pcGpPay .gp-x').click()); await sleep(900); ok(await p.evaluate(() => !document.getElementById('pcGpPay').classList.contains('show')), 'the X closes the payment page');
    const w1 = await wallet(); approve('751234567'); await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    let later = false; for (let i = 0; i < 40 && !later; i++) { await sleep(500); later = (await wallet()) - w1 === 10000; }
    ok(later, 'after a reload the app finds the approved order and credits UGX 10,000 once'); ok((await wallet()) - w1 === 10000, 'credited once: UGX 10,000');
    // leaving page 2 while its guide is up sends NOTHING; reading the guide to its last step sends the request
    const openPick = async () => { await sleep(1500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} try { openDepositFormSheet(); } catch (_) {} }); await sleep(800); await p.evaluate(() => snRechAmt(10000)); await p.click('#depSubmitBtn'); return gpShown('pcGpPick'); };
    { const c0 = collects.size;
      ok(await openPick(), 'page 1 opens (leave test)'); await p.evaluate(() => localStorage.removeItem('snTour_gp_pay'));
      await p.click('#pcGpPick .gp-m[data-name="MTN"]'); await p.fill('#gpPhone', '780000111'); await p.click('#gpConfirm'); ok(await gpShown('pcGpPay'), 'page 2 opens (leave test)');
      ok(await p.waitForFunction(() => !!document.querySelector('#gpRoot #snTour .tr-ti'), null, { timeout: 6000 }).then(() => true, () => false), 'its guide is up');
      await p.evaluate(() => document.querySelector('#pcGpPay .gp-x').click()); await sleep(3500);
      ok(collects.size === c0, 'the member left with the X before the guide ended: nothing was sent to a phone (' + c0 + ' -> ' + collects.size + ')');
      ok(await p.evaluate(() => !document.getElementById('pcGpPay').classList.contains('show')), 'and the page is closed');
      ok(await openPick(), 'page 1 opens (finish test)'); await p.evaluate(() => localStorage.removeItem('snTour_gp_pay'));
      await p.click('#pcGpPick .gp-m[data-name="MTN"]'); await p.fill('#gpPhone', '780000222'); await p.click('#gpConfirm'); ok(await gpShown('pcGpPay'), 'page 2 opens (finish test)');
      ok(await p.waitForFunction(() => !!document.querySelector('#gpRoot #snTour .tr-ti'), null, { timeout: 6000 }).then(() => true, () => false), 'its guide is up again');
      for (let k = 0; k < 3; k++) { await p.click('#snTour .tr-nx'); await sleep(1100); }
      await sleep(1500);
      ok(collects.size === c0 + 1 && [...collects.values()].some(t => t.phone === '+256780000222'), 'the last step ends the guide and only then the request is sent (' + c0 + ' -> ' + collects.size + ')');
      await p.evaluate(() => document.querySelector('#pcGpPay .gp-x').click()); await sleep(900); }
    // MarzPay refuses the prompt: the member is told
    collectMode = 'refuse'; await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} try { openDepositFormSheet(); } catch (_) {} }); await sleep(800);
    await p.evaluate(() => snRechAmt(10000)); await p.click('#depSubmitBtn'); ok(await gpShown('pcGpPick'), 'page 1 opens (refusal test)');
    await p.click('#pcGpPick .gp-m[data-name="MTN"]'); await p.fill('#gpPhone', '772123456'); await p.click('#gpConfirm'); let bad = false;
    for (let i = 0; i < 40 && !bad; i++) { await sleep(500); bad = await p.evaluate(() => { const d = document.getElementById('gpDone'); return !!d && d.classList.contains('show') && /Not Completed/i.test(d.textContent); }); }
    ok(bad, 'a refused prompt tells the member (Payment Not Completed)'); collectMode = 'accept';
    // the French menu is not offered on the Uganda copy
    ok(await p.evaluate(() => ((STATE.settings || {}).region || {}).languages.join() === 'en'), 'English only on the Uganda copy');
    ok(await p.evaluate(() => { const b = document.getElementById('langBtn'); return !b || getComputedStyle(b).display === 'none'; }), 'no language button on the sign-in screen');
    await p.evaluate(() => { try { localStorage.setItem('snack_lang', 'fr'); } catch (_) {} }); await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    ok(await p.evaluate(() => LANG === 'en' && localStorage.getItem('snack_lang') === 'en'), 'a phone that remembered French is put back to English');
    await p.evaluate(() => { try { setLang('fr'); } catch (_) {} }); await sleep(600); ok(await p.evaluate(() => LANG === 'en'), 'French cannot be turned on');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); fake.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-marzpay-ui OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
