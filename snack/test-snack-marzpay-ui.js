'use strict';
// The Recharge page of the UGANDA copy (SNACK_REGION=ug) in a real browser against a fake MarzPay: UGX amounts, the channel reads Mobile Money (no BankPay), Pay -> the red popup ->
// the loader -> a waiting screen "Approve payment on your phone" (amount, number, hint with the right shortcode, countdown), the member approves on the "phone" and the app says the
// wallet was credited by itself; Refresh before approving says "Not received yet"; a refused prompt says so; a prompt left open is picked up again after a reload.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mzui-')), BACK = 6000 + Math.floor(Math.random() * 90), FRONT = 6100 + Math.floor(Math.random() * 90), KEY = 'mzui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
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
  await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { minDeposit: 5000, depositNotice: false } }) });
  const PHONE = '772123456', su = await J('POST', '/auth/signup', { phone: PHONE, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const T = su.j.token;
  const { chromium } = require('playwright'); const br = await chromium.launch(); const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = [];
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
    ok(await p.evaluate(() => { const b = [...document.querySelectorAll('.sn-chs button')]; return b.length === 1 && b[0].textContent.trim() === 'Mobile Money' && !/BankPay|FCFA/i.test(document.body.innerText); }), 'one channel, Mobile Money (no BankPay, no FCFA on the page)');
    ok(await p.evaluate(() => !!document.getElementById('depPhone') && /\+256/.test(document.querySelector('#depPhone').parentElement.textContent)), 'a +256 box for another number to pay from');
    ok(await p.evaluate(() => /UGX/.test(document.querySelector('.sn-ab b').textContent) && /UGX 5,000/.test(document.querySelector('.sn-notes').textContent)), 'amounts are in UGX, the minimum UGX 5,000');
    // Pay -> loader -> the waiting screen
    await p.evaluate(() => snRechAmt(20000)); await p.click('#depSubmitBtn');
    let shown = false; for (let i = 0; i < 30 && !shown; i++) { await sleep(300); shown = await p.evaluate(() => !!document.getElementById('snMz') && document.getElementById('snMz').classList.contains('show')); }
    ok(shown, 'the waiting screen opens');
    const w = await p.evaluate(() => { const e = document.getElementById('snMz'); return { t: e.querySelector('h2').textContent, a: e.querySelector('.z-amt').textContent, ph: e.querySelector('.z-ph').textContent, h: e.querySelector('.z-hint').textContent, c: e.querySelector('.z-time').textContent, b: e.querySelector('.z-btn').textContent, w: e.getBoundingClientRect().width, hh: e.getBoundingClientRect().height }; });
    ok(w.t === 'Approve payment on your phone', 'it says Approve payment on your phone: ' + w.t);
    ok(w.a === 'UGX 20,000', 'the amount: ' + w.a); ok(w.ph === 'Request sent to 0' + PHONE, 'the number: ' + w.ph);
    ok(/\*165#/.test(w.h) && /MTN/.test(w.h) && /My Approvals/.test(w.h), 'MTN hint with *165#: ' + w.h);
    ok(/^Time left 1[45]:\d\d$/.test(w.c), 'a countdown from about 15 minutes: ' + w.c); ok(w.b === 'Refresh', 'a Refresh button'); ok(w.w >= 359 && w.hh >= 759, 'it fills the screen');
    ok(collects.size === 1 && [...collects.values()][0].phone === '+256' + PHONE && [...collects.values()][0].amount === 20000, 'ONE collect request reached MarzPay with the right number and amount');
    // Refresh before approving
    await p.click('#snMzR'); await sleep(900);
    ok(await p.evaluate(() => /Not received yet/.test(document.getElementById('snMzM').textContent)), 'Refresh before approving says it was not received yet');
    // the member approves on the phone: the app says so by itself
    const w0 = await wallet(); approve(PHONE);
    let said = false; for (let i = 0; i < 30 && !said; i++) { await sleep(500); said = await p.evaluate(() => /UGX 20,000 added to your wallet/.test(document.body.innerText)); }
    ok(said, 'the app says UGX 20,000 was added to the wallet'); ok((await wallet()) - w0 === 20000, 'credited once: UGX 20,000');
    ok(await p.evaluate(() => !document.getElementById('snMz') || !document.getElementById('snMz').classList.contains('show')), 'the waiting screen is closed'); await sleep(700);
    ok(await p.evaluate(() => !document.getElementById('sheetBg').classList.contains('show')), 'and so is the Recharge page');
    // an Airtel number gets the Airtel hint; a typed number is the one asked
    await sleep(3200); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} try { openDepositFormSheet(); } catch (_) {} }); await sleep(800);
    await p.evaluate(() => snRechAmt(10000)); await p.fill('#depPhone', '751234567'); await p.click('#depSubmitBtn'); await sleep(2500);
    const aw = await p.evaluate(() => { const e = document.getElementById('snMz'); return e ? { ph: e.querySelector('.z-ph').textContent, h: e.querySelector('.z-hint').textContent } : null; });
    ok(aw && aw.ph === 'Request sent to 0751234567' && /\*185#/.test(aw.h) && /Airtel/.test(aw.h), 'a typed Airtel number is used and the hint says *185#: ' + JSON.stringify(aw));
    ok([...collects.values()].some(t => t.phone === '+256751234567'), 'MarzPay was asked to prompt the typed number');
    // closing the screen keeps the order: reload and approve -> the wallet updates by itself
    await p.click('#snMz .z-x'); await sleep(500); ok(await p.evaluate(() => !document.getElementById('snMz')), 'the X closes the waiting screen');
    const w1 = await wallet(); approve('751234567'); await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    let later = false; for (let i = 0; i < 40 && !later; i++) { await sleep(500); later = await p.evaluate(() => /UGX 10,000 added to your wallet/.test(document.body.innerText)); }
    ok(later, 'after a reload the app finds the approved order and says UGX 10,000 was added'); ok((await wallet()) - w1 === 10000, 'credited once: UGX 10,000');
    // MarzPay refuses the prompt: the member is told
    collectMode = 'refuse'; await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} try { openDepositFormSheet(); } catch (_) {} }); await sleep(800);
    await p.evaluate(() => snRechAmt(10000)); await p.click('#depSubmitBtn'); let bad = false;
    for (let i = 0; i < 30 && !bad; i++) { await sleep(500); bad = await p.evaluate(() => /Insufficient funds|not completed|temporarily busy|busy right now/.test(document.body.innerText)); }
    ok(bad, 'a refused prompt tells the member'); collectMode = 'accept';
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
