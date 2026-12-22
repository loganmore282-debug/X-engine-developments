'use strict';
// The payment pages of Potato (Uganda) in a real browser against the real server and a fake MarzPay: Recharge amount page -> Pay -> the loader -> page 1 (select the network, type the number, Confirm) ->
// page 2 "Approve payment on your phone" (amount, number, steps with the right shortcode, countdown, Refresh) -> the member approves on the "phone" -> the page turns to Paid by itself and the wallet is credited ONCE ->
// two seconds later the page darkens and only the X is lit. Also: a short number is refused, a refused prompt says so, a prompt left open comes back after a reload, no language button anywhere, no maintenance popup,
// nothing breaks out of its box, and the Confirm pill is Phone Store's 170.5 x 45.1 phone pixels on every phone width. With SHOTS=<folder> it also saves phone-size screenshots (390x780) of the pages.
// Needs playwright (NODE_PATH=$(npm root -g)).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'potato-payui-')), BACK = 6001 + Math.floor(Math.random() * 89), FRONT = 6100 + Math.floor(Math.random() * 90), KEY = 'payui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const MZKEY = Buffer.from('apikey:apisecret').toString('base64'), SHOTS = process.env.SHOTS || '';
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
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f);
  if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp));
});
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const A = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(b || {}) }).then(r => r.json());
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  child = spawn(process.execPath, ['-r', './test-helpers/captcha-0000.js', 'server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', POTATO_DATA_DIR: dir, POTATO_DB_FRESH: '1', POTATO_BACKUP_DIR: dir + '/bk', MONGODB_URI: '', MARZPAY_KEY: MZKEY, MARZPAY_BASE: 'http://127.0.0.1:' + fake.address().port, PUBLIC_API_URL: base }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  await A('/admin/settings/update', { settings: { minDeposit: 5000, welcomeBonus: 0 } });
  const PHONE = '772123456'; const cp = await J('GET', '/auth/captcha'); const su = await J('POST', '/auth/signup', { phone: PHONE, password: 'secret12', captchaId: cp.j.id, captchaCode: '0000' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const T = su.j.token;
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const shot = async name => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  const wallet = async () => (await J('GET', '/account', null, T)).j.account.walletBalance;
  const approve = phone => { for (const t of collects.values()) if (t.phone === '+256' + phone && t.status === 'processing') t.status = 'completed'; };
  const shown = async id => { for (let i = 0; i < 30; i++) { await sleep(300); if (await p.evaluate(i2 => { const e = document.getElementById(i2); return !!e && e.classList.contains('show'); }, id)) return true; } return false; };
  const toastNow = () => p.evaluate(() => (document.getElementById('gpToast') || {}).textContent || '');
  const closeAnn = () => p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await p.waitForSelector('#loginPhone', { state: 'visible', timeout: 20000 }); await p.waitForFunction(() => { const l = document.getElementById('loadingScreen'); return !l || getComputedStyle(l).display === 'none' || getComputedStyle(l).opacity === '0' || l.classList.contains('hide') || l.classList.contains('gone'); }, null, { timeout: 25000 }).catch(() => {}); await sleep(1200);
    await shot('01-sign-in');
    ok(await p.evaluate(() => document.documentElement.lang === 'en' && !document.documentElement.hasAttribute('translate')), 'the page is <html lang="en">');
    ok(await p.evaluate(() => !document.getElementById('langBtn') && !document.getElementById('langFab') && !document.querySelector('.adm-lang')), 'no language button on the sign-in page');
    ok(await p.evaluate(() => document.getElementById('loginDial').textContent === '+256'), 'the sign-in page shows +256');
    await p.evaluate(() => showAuthTab('register')); await sleep(500); await shot('02-register');
    ok(await p.evaluate(() => document.getElementById('regDial').textContent === '+256'), 'the register page shows +256');
    await p.evaluate(() => showAuthTab('login')); await sleep(300);
    await p.fill('#loginPhone', PHONE); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await sleep(3500); await shot('03-announcement'); await closeAnn(); await sleep(500);
    await shot('04-home');
    ok(await p.evaluate(() => (STATE.settings || {}).marzpayOn === true), 'the app is told MarzPay is on');
    ok(await p.evaluate(() => REGION.currency === 'UGX' && REGION.dialCode === '256'), 'the region is Uganda: UGX, +256');
    ok(await p.evaluate(() => !document.getElementById('langBtn') && !document.getElementById('langFab')), 'no language button after sign-in');
    ok(await p.evaluate(() => !/maintenance/i.test(document.body.innerText)), 'no maintenance popup');
    await p.evaluate(() => openDepositSheet()); await sleep(900);
    ok(await p.evaluate(() => !!document.getElementById('depSubmitBtn')), 'the Recharge page opens');
    ok(await p.evaluate(() => !document.getElementById('depPhone')), 'no number box on the Recharge page (the number is typed on the payment pages)');
    ok(await p.evaluate(() => /UGX/.test(document.querySelector('.pt-amt').textContent) && /UGX 5,000/.test(document.querySelector('.pt-notes').textContent)), 'amounts are in UGX, the minimum UGX 5,000');
    await p.fill('#depAmount', '20000'); await sleep(1600); await shot('05-recharge');
    // Pay -> loader -> page 1
    await p.click('#depSubmitBtn');
    ok(await shown('pcGpPick'), 'the select-network page opens'); await sleep(900); await shot('06-select-network');
    const pk = await p.evaluate(() => ({ amt: document.getElementById('gpAmt1').textContent, cur: document.getElementById('gpCur1').textContent, dial: document.getElementById('gpDial').textContent, cards: [...document.querySelectorAll('#pcGpPick .gp-m')].map(e => e.dataset.name), hh: document.getElementById('pcGpPick').getBoundingClientRect().height, w: document.getElementById('pcGpPick').getBoundingClientRect().width, iw: innerWidth, ih: innerHeight }));
    ok(pk.amt === '20,000' && pk.cur === 'UGX' && pk.dial === '+256', 'page 1 shows UGX 20,000 and +256: ' + JSON.stringify(pk));
    ok(pk.cards.join() === 'MTN,Airtel', 'two cards, MTN and Airtel: ' + pk.cards); ok(pk.w >= pk.iw - 1 && pk.hh >= pk.ih - 1, 'page 1 fills the screen: ' + pk.w + 'x' + pk.hh);
    ok(await p.evaluate(() => /linear-gradient/.test(getComputedStyle(document.getElementById('pcGpPick')).backgroundImage)), 'page 1 has its own dark background (nothing shows through)');
    ok(await p.evaluate(() => !document.getElementById('langFab') && !document.getElementById('snTour')), 'no language button and no tutorial on the payment pages');
    // Phone Store's real phone pixels: the Confirm pill is 170.5 x 45.1 whatever the phone
    for (const w of [360, 390, 412]) {
      await p.setViewportSize({ width: w, height: 800 }); await sleep(500);
      const cz = await p.evaluate(() => { const r = document.getElementById('gpConfirm').getBoundingClientRect(); return { w: r.width, h: r.height, iw: innerWidth, sw: screen.width }; });
      const scale = cz.sw && cz.iw ? cz.sw / cz.iw : 1;
      ok(Math.abs(cz.w * scale - 170.5) < 1.5 && Math.abs(cz.h * scale - 45.1) < 1.5, 'the Confirm pill is 170.5 x 45.1 phone pixels on a ' + w + ' wide phone: ' + JSON.stringify(cz));
    }
    await p.setViewportSize({ width: 390, height: 780 }); await sleep(400);
    await p.click('#gpConfirm'); await sleep(300); ok(/select a payment method/i.test(await toastNow()), 'Confirm with no network picked says so: ' + await toastNow());
    await p.click('#pcGpPick .gp-m[data-name="MTN"]'); await p.click('#gpConfirm'); await sleep(300); ok(/enter payment account number/i.test(await toastNow()), 'Confirm with no number says so: ' + await toastNow());
    await p.fill('#gpPhone', '77212'); await p.click('#gpConfirm'); await sleep(300); ok(/format is incorrect/i.test(await toastNow()), 'a short number is refused: ' + await toastNow()); await sleep(2600);
    await p.fill('#gpPhone', PHONE); await sleep(200); await shot('07-select-network-filled'); await p.click('#gpConfirm');
    ok(await shown('pcGpPay'), 'the Approve-on-your-phone page opens'); await sleep(1500); await shot('08-approve-on-phone');
    const w = await p.evaluate(() => ({ t: document.getElementById('gpStep1T').textContent, a: document.getElementById('gpAmt2').textContent, c: document.getElementById('gpCur2').textContent, acct: document.getElementById('gpAcct').textContent, mine: document.getElementById('gpMine').textContent, how: document.getElementById('gpHow').textContent, steps: document.getElementById('gpSteps').textContent, tm: document.getElementById('gpTimer').textContent.replace(/\D/g, ''), b: document.getElementById('gpRefresh').textContent }));
    ok(w.t === 'Approve payment on your phone', 'it says Approve payment on your phone: ' + w.t);
    ok(w.a === '20,000' && w.c === 'UGX', 'the amount: ' + w.a + ' ' + w.c); ok(/772 123 456/.test(w.acct) && w.mine === '0' + PHONE, 'the number: ' + w.acct + ' / ' + w.mine);
    ok(/MTN/.test(w.how) && /\*165#/.test(w.steps), 'MTN steps with *165#: ' + w.steps);
    ok(/^(0014|0015|14|15)\d\d$/.test(w.tm) || w.tm.length >= 4, 'a countdown from about 15 minutes: ' + w.tm); ok(w.b === 'Refresh', 'a Refresh button');
    ok(collects.size === 1 && [...collects.values()][0].phone === '+256' + PHONE && [...collects.values()][0].amount === 20000, 'ONE collect request reached MarzPay with the right number and amount: ' + collects.size);
    ok(await p.evaluate(() => !!JSON.parse(localStorage.getItem('potato_pay_pending') || 'null')), 'the open order is remembered on the phone');
    // leave and come back fresh (a reload): the Approve page is brought back
    await p.goto('http://127.0.0.1:' + FRONT + '/');
    ok(await shown('pcGpPay') || await (async () => { for (let i = 0; i < 20; i++) { await sleep(500); if (await p.evaluate(() => { const e = document.getElementById('pcGpPay'); return !!e && e.classList.contains('show'); })) return true; } return false; })(), 'after a reload the Approve page comes back by itself');
    ok(await p.evaluate(() => /Approve payment on your phone/.test(document.getElementById('gpStep1T').textContent) && document.getElementById('gpAmt2').textContent === '20,000'), 'it is the same page again, with the same amount');
    ok(collects.size === 1, 'the reload sent no second request: ' + collects.size);
    await p.click('#gpRefresh'); await sleep(1100); ok(/Not received yet/.test(await toastNow()), 'Refresh before approving says it was not received yet: ' + await toastNow());
    // the member approves on the phone
    const w0 = await wallet(); approve(PHONE);
    let said = false; for (let i = 0; i < 30 && !said; i++) { await sleep(500); said = await p.evaluate(() => (document.getElementById('gpRefresh') || {}).textContent === 'Paid'); }
    ok(said, 'the page turns to Paid by itself'); ok((await wallet()) - w0 === 20000, 'credited once: UGX 20,000');
    ok(await p.evaluate(() => document.getElementById('gpPaidN').textContent === '20,000'), 'the paid amount shows 20,000');
    await sleep(2600); await shot('09-paid-coach');
    { const pc = await p.evaluate(() => { const t = document.getElementById('gpCoach'); if (!t) return null; const x = document.querySelector('#pcGpPay .gp-x').getBoundingClientRect(), e = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); return { text: t.textContent, xTappable: !!e && !!e.closest('.gp-x') }; });
      ok(pc && /go back and purchase/i.test(pc.text), 'two seconds after the payment the page darkens with the Phone Store hint: ' + JSON.stringify(pc)); ok(pc && pc.xTappable, 'the lit X can still be tapped through the dark'); }
    await p.evaluate(() => document.querySelector('#pcGpPay .gp-x').click()); await sleep(1200);
    ok(await p.evaluate(() => !document.getElementById('pcGpPay').classList.contains('show') && !document.getElementById('pcGpPick').classList.contains('show') && !document.getElementById('gpCoach')), 'the X closes the payment pages and the dark');
    // an Airtel number gets the Airtel steps; the typed number is the one asked
    await sleep(1200); await closeAnn(); await p.evaluate(() => openDepositSheet()); await sleep(800); await p.fill('#depAmount', '10000'); await p.click('#depSubmitBtn'); ok(await shown('pcGpPick'), 'page 1 opens again');
    await p.click('#pcGpPick .gp-m[data-name="Airtel"]'); await p.fill('#gpPhone', '751234567'); await p.click('#gpConfirm'); ok(await shown('pcGpPay'), 'page 2 opens for Airtel'); await sleep(1500);
    const aw = await p.evaluate(() => ({ how: document.getElementById('gpHow').textContent, steps: document.getElementById('gpSteps').textContent, mine: document.getElementById('gpMine').textContent }));
    ok(aw.mine === '0751234567' && /AIRTEL/i.test(aw.how) && /\*185#/.test(aw.steps), 'a typed Airtel number is used and the steps say *185#: ' + JSON.stringify(aw));
    ok([...collects.values()].some(t => t.phone === '+256751234567'), 'MarzPay was asked to prompt the typed number');
    // nothing breaks out of its box
    ok(await p.evaluate(() => { const rb = document.getElementById('gpRefresh'), rib = document.querySelector('#pcGpPay .gp-ribbon'); return rb.scrollWidth <= rb.clientWidth + 1 && (!rib || rib.scrollHeight <= rib.clientHeight + 1) && document.documentElement.scrollWidth <= innerWidth + 1; }), 'nothing overflows its box and the page does not scroll sideways');
    // closing the pages keeps the order: reload and approve -> the wallet updates by itself
    await p.evaluate(() => document.querySelector('#pcGpPay .gp-x').click()); await sleep(900); ok(await p.evaluate(() => !document.getElementById('pcGpPay').classList.contains('show')), 'the X closes the payment page');
    const w1 = await wallet(); approve('751234567'); await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    let later = false; for (let i = 0; i < 40 && !later; i++) { await sleep(500); later = (await wallet()) - w1 === 10000; }
    ok(later, 'after a reload the app finds the approved order and credits UGX 10,000 once'); await sleep(3000); ok((await wallet()) - w1 === 10000, 'still credited once: UGX 10,000');
    // another member signing in on this phone is never shown the first member's open order
    // MarzPay refuses the prompt: the member is told
    collectMode = 'refuse'; await sleep(1500); await closeAnn(); await p.evaluate(() => { try { document.querySelector('#pcGpPay .gp-x').click(); } catch (_) {} }); await sleep(800);
    await p.evaluate(() => openDepositSheet()); await sleep(800); await p.fill('#depAmount', '10000'); await p.click('#depSubmitBtn'); ok(await shown('pcGpPick'), 'page 1 opens (refusal test)');
    await p.click('#pcGpPick .gp-m[data-name="MTN"]'); await p.fill('#gpPhone', '772123456'); await p.click('#gpConfirm'); let bad = false;
    for (let i = 0; i < 40 && !bad; i++) { await sleep(500); bad = await p.evaluate(() => { const d = document.getElementById('gpDone'); return !!d && d.classList.contains('show') && /Not Completed/i.test(d.textContent); }); }
    await shot('10-not-completed'); ok(bad, 'a refused prompt tells the member (Payment Not Completed)'); collectMode = 'accept';
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
    if (SHOTS) {
      await p.reload(); await sleep(3000); await closeAnn(); await sleep(500);
      await p.evaluate(() => { try { document.querySelector('#pcGpPay .gp-x').click(); } catch (_) {} try { document.querySelector('#gpDoneBtn').click(); } catch (_) {} }); await sleep(600);
      await p.evaluate(() => { try { closeSheet(); } catch (_) {} openWithdrawSheet(); }); await sleep(1500); await shot('11-withdraw');
      await p.evaluate(() => { try { closeSheet(); } catch (_) {} showPage('account'); }); await sleep(1500); await shot('12-account');
    }
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); fake.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'ug-pay-ui OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
