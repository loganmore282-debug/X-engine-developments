'use strict';
// The WITHDRAWAL NUMBER CHECK in a real browser (Uganda copy, phone-sized) with a FAKE MarzPay: on Bind Bank Address the number box has a Verify button and the holder name is locked until the
// number is verified; tapping Verify fills the registered name and the button turns green "Verified"; changing the number takes the check back; a number with no name says so; Confirm without
// Verify is refused; with the check unavailable the member types the name and saving still works; a saved verified account shows a green tick.   node test-snack-verify-ui.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-verui-')), BACK = 6201 + Math.floor(Math.random() * 89), FRONT = 6300 + Math.floor(Math.random() * 90), MZP = 6400 + Math.floor(Math.random() * 90), KEY = 'verui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const MZKEY = Buffer.from('apikey:apisecret').toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const NAMES = { '256771000001': 'MARY NAKAMYA', '256771000002': 'JOHN OKELLO' }; let mode = 'ok';
const mp = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => {
  const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); }; let j = {}; try { j = JSON.parse(b); } catch (_) {}
  if (req.url === '/api/v1/phone-verification/verify') { if (mode === 'notsub') return send(403, { success: false, message: 'Not subscribed' }); const nm = NAMES[String(j.phone_number)]; return nm ? send(200, { success: true, data: { full_name: nm, verification_status: 'verified' } }) : send(400, { success: false, message: 'Phone number is not registered' }); }
  send(404, { success: false }); }); }).listen(MZP);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f); if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', SNACK_REGION: 'ug', MARZPAY_KEY: MZKEY, MARZPAY_BASE: 'http://127.0.0.1:' + MZP + '/api/v1', PUBLIC_API_URL: base }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { tutorialOn: false } }) });   // the guided tutorial is not under test here
  const PHONE = '772123456', su = await J('POST', '/auth/signup', { phone: PHONE, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errs = [];
  const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); await ctx.addInitScript(() => { try { localStorage.setItem('snTourForce', '1'); ['home', 'assets', 'promo', 'network', 'account'].forEach(k => localStorage.setItem('snTour_page_' + k, '1')); } catch (_) {} });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const notice = async () => { await sleep(300); const m = await p.evaluate(() => { const el = document.getElementById('snToast'); return el && el.classList.contains('show') ? el.textContent : ''; }); await p.evaluate(() => { try { dismissNotify(); } catch (_) {} }); await sleep(250); return m; };
  const shot = async n2 => { if (process.env.SHOTS) { await sleep(300); await p.screenshot({ path: path.join(process.env.SHOTS, n2 + '.png') }); } };   // (pictures for the owner; off in the audit)
  const val = id => p.evaluate(i => (document.getElementById(i) || {}).value, id);
  const state = () => p.evaluate(() => { const b = document.getElementById('walVerify'), nm = document.getElementById('walName'); return { btn: b ? b.textContent.trim() : null, ok: !!b && b.classList.contains('ok'), dis: !!b && b.disabled, ro: !!nm && nm.readOnly, name: nm ? nm.value : null }; });
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(2500);
    await p.fill('#loginPhone', PHONE); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await sleep(3500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(400);
    ok(await p.evaluate(() => STATE.settings.verifyFeature === true && STATE.settings.walletVerify !== false), 'the app is told the number check is on');
    await p.evaluate(() => openWalletSheet()); await sleep(1200); await p.evaluate(() => snPaintWallet(true)); await sleep(500);
    // 1) the form
    ok(await p.evaluate(() => !!document.getElementById('walVerify') && document.querySelector('.sn-vrow #walAcc') !== null), 'the number box has a Verify button beside it');
    let st = await state(); ok(st.btn === 'Verify' && !st.ok && st.ro && st.name === '', 'the holder name is locked and empty until the number is verified');
    ok(await p.evaluate(() => document.getElementById('walName').placeholder === 'Tap Verify to get the registered name'), 'and tells the member what to do');
    const geo = await p.evaluate(() => { const a = document.getElementById('walAcc').getBoundingClientRect(), b = document.getElementById('walVerify').getBoundingClientRect(); return { ah: Math.round(a.height), bh: Math.round(b.height), right: Math.round(b.right), left: Math.round(a.left), w: innerWidth, mid: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) }; });
    ok(geo.ah === geo.bh && geo.mid < 1.5 && geo.right <= geo.w - 8 && geo.left >= 8, 'the Verify button is level with the box and inside the screen ' + JSON.stringify(geo));
    await p.evaluate(() => snSetProv('MTN Money'));
    await p.fill('#walAcc', '0771000001'); await shot('1-before-verify');
    // 2) Confirm without Verify is refused
    await p.fill('#walAcc', '0771000001'); await p.click('#walOk'); ok(/Tap Verify to check this number first/.test(await notice()), 'Confirm before Verify asks the member to tap Verify');
    // 3) a short number
    await p.fill('#walAcc', '07710'); await p.click('#walVerify'); ok(/valid wallet phone number/i.test(await notice()), 'a short number is refused by Verify');
    // 4) a number with no registered name
    await p.fill('#walAcc', '0771999999'); await p.click('#walVerify'); await sleep(500); await shot('3-no-name'); ok(/no registered mobile-money name/i.test(await notice()), 'a number with no name says so'); st = await state(); ok(st.name === '' && st.ro && !st.ok, 'and nothing is filled in');
    // 5) a registered number: the name fills in, locked, button green
    await p.fill('#walAcc', '0771000001'); await p.click('#walVerify'); await sleep(1200); st = await state();
    ok(st.btn === 'Verified' && st.ok && st.dis && st.ro && st.name === 'MARY NAKAMYA', 'Verify fills the registered name, locks it, and the button turns to Verified ' + JSON.stringify(st));
    await shot('2-verified');
    ok(await p.evaluate(() => { const b = getComputedStyle(document.getElementById('walVerify')).backgroundColor; return /23, 163, 74/.test(b); }), 'the Verified button is green');
    // 6) changing the number takes the check back
    await p.evaluate(() => { const e = document.getElementById('walAcc'); e.value = '077100000'; e.dispatchEvent(new Event('input', { bubbles: true })); }); st = await state();
    ok(st.btn === 'Verify' && !st.ok && !st.dis && st.name === '' && st.ro, 'changing the number clears the name and brings Verify back');
    await p.click('#walOk'); ok(/Tap Verify to check this number first/.test(await notice()), 'and Confirm is refused again');
    // 7) verify again and save
    await p.fill('#walAcc', '0771000001'); await p.click('#walVerify'); await sleep(1200); await p.click('#walOk'); await sleep(1800);
    const lst = await J('GET', '/bank/list', null, su.j.token); ok(lst.j.accounts.length === 1 && lst.j.accounts[0].holder === 'MARY NAKAMYA' && lst.j.accounts[0].verified === true && lst.j.accounts[0].network === 'MTN Money', 'the verified account is saved with the registered name');
    await shot('4-saved-card');
    ok(await p.evaluate(() => /MARY NAKAMYA/.test(document.querySelector('.sn-bc strong').textContent) && !!document.querySelector('.sn-bc strong .sn-vt')), 'the card shows the name with a green tick');
    // 7b) the saved number is final: no Add/Edit button, a note instead, the rows cannot be tapped, and the server refuses a second number or a switch
    ok(await p.evaluate(() => STATE.settings.walletLock === true && !document.querySelector('.sn-add') && /cannot be changed here/.test((document.querySelector('.sn-wlock') || {}).textContent || '') && [...document.querySelectorAll('.sn-wr')].every(e => !e.getAttribute('onclick'))), 'a saved number cannot be changed by the member: no Edit button, a contact-customer-service note, rows not tappable');
    { const a1 = lst.j.accounts[0];
      let r2 = await J('POST', '/bank/save', { holder: 'Other Person', network: 'Airtel Money', phone: '0751000009' }, su.j.token); ok(r2.s === 403 && r2.j.code === 'CARD_LOCKED' && /contact customer service/i.test(r2.j.message), 'the server refuses a second number: ' + JSON.stringify(r2.j));
      r2 = await J('POST', '/bank/select', { id: a1.id }, su.j.token); ok(r2.s === 403 && r2.j.code === 'CARD_LOCKED', 'and refuses to switch the active number');
      const l9 = await J('GET', '/bank/list', null, su.j.token); ok(l9.j.accounts.length === 1 && l9.j.accounts[0].phone === a1.phone, 'the saved number is untouched');
      const rm = await fetch(base + '/admin/user/remove-bank-account', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ userId: a1.userId, accountId: a1.id }) }); ok(rm.ok, 'the admin can remove it');
      await p.evaluate(() => openWalletSheet()); await sleep(1500);
      ok(await p.evaluate(() => !!document.querySelector('.sn-add') && !document.querySelector('.sn-wlock')), 'after the admin removed it, the member can add a number again'); }
    // 8) the check is unavailable: the member types the name
    mode = 'notsub'; await p.evaluate(() => snPaintWallet(true)); await sleep(500); await p.evaluate(() => snSetProv('Airtel Money')); await p.fill('#walAcc', '0751000003'); await p.click('#walVerify');
    ok(/not available right now/i.test(await notice()), 'when the check is not available the member is told'); st = await state(); ok(!st.ro && st.btn === 'Verify', 'and the name box opens for typing');
    await p.fill('#walName', 'Grace Auma'); await p.click('#walOk'); await sleep(1800);
    const l2 = await J('GET', '/bank/list', null, su.j.token); const g = l2.j.accounts.find(a => a.phone === '+256751000003'); ok(!!g && g.holder === 'Grace Auma' && g.verified === false, 'the account is saved with the typed name, not marked verified');
    // 9) French text exists
    const fr = JSON.parse(fs.readFileSync(path.join(ROOT, 'user-src', 'lang-fr.json'), 'utf8')).dict;
    ok(['Verify', 'Verifying…', 'Verified', 'Tap Verify to get the registered name', 'Tap Verify to check this number first.', 'The number check is not available right now. Enter the account holder name yourself.', 'This number has no registered mobile-money name. Check the number and try again.'].every(k => fr[k]), 'every new sentence has French');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  await br.close(); child.kill(); mp.close(); front.close();
  console.log(fails ? 'FAILED (' + fails + ')' : 'snack-verify-ui OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
})();
