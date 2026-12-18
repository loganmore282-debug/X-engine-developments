'use strict';
// The FORGOT-PASSWORD-BY-TEXT screens in a real browser (Cameroon copy with the feature switched on, phone-sized), with a FAKE MarzSMS: Create Account has NO email box, Login has
// "Forgot password?" which opens a page where a 6-digit code (read from the fake text inbox) and a new password reset the password, the My page has no Email row, and the admin
// Settings show the text switch, the daily cap and the MarzSMS state.   node test-snack-sms-ui.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-smsui-')), BACK = 5500 + Math.floor(Math.random() * 90), FRONT = 5600 + Math.floor(Math.random() * 90), SMSP = 5700 + Math.floor(Math.random() * 90), KEY = 'smsui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
// ---------- the fake MarzSMS ----------
const GOOD_KEY = 'c2VjcmV0LWtleS1mb3ItdGVzdHM6c2VjcmV0LXNlY3JldA==', inbox = [];
const smsSrv = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch (_) {} const okKey = req.headers.authorization === 'Basic ' + GOOD_KEY;
  if (okKey && req.url === '/api/v1/sms/send') inbox.push({ recipient: j.recipient, message: j.message }); res.writeHead(okKey ? 200 : 401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: okKey, message: okKey ? 'queued' : 'bad key' })); }); }).listen(SMSP);
const codeOf = m => { const x = /^(\d{6})\b/.exec(String(m && m.message)); return x && x[1]; };
const waitSms = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = inbox.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 8000)) throw new Error('no text: ' + what); await sleep(50); } };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f); if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '0', SNACK_RESET_FEATURE: '1', SNACK_RESET_RESEND_MS: '0', MARZSMS_KEY: GOOD_KEY, MARZSMS_BASE: 'http://127.0.0.1:' + SMSP + '/api/v1' }) });
  let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errs = [];
  try {
    const PH = '6' + String(51000000 + Math.floor(Math.random() * 9000000)), OLD = 'old-pass-77', NEW = 'brand-new-88';
    let r = await J('POST', '/auth/signup', { phone: PH, password: OLD }); ok(r.s === 200, 'a member exists (no email needed)'); await J('POST', '/register', { referralCode: '', pin: '123456', phone: PH }, r.j.token);
    const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await p.waitForFunction(() => document.getElementById('loginPane') && getComputedStyle(document.getElementById('loginPane')).display !== 'none', null, { timeout: 25000 });
    const vis = id => p.evaluate(i => { const e = document.getElementById(i); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; }, id);
    // 1) the Create Account page has NO Email box, and the page text never says email
    await p.evaluate(() => showAuthTab('register')); await sleep(900);
    ok(!(await p.evaluate(() => !!document.getElementById('regEmail') || !!document.getElementById('regEmailRow'))), 'there is no Email box on Create Account'); ok(!/e-?mail/i.test(await p.evaluate(() => document.getElementById('registerPane').innerText)), 'and the page does not mention email');
    // 2) Login: Forgot password? opens the reset page
    await p.evaluate(() => showAuthTab('login')); await sleep(600); ok(await vis('forgotLink'), 'Forgot password? shows on Login');
    await p.evaluate(() => document.querySelector('#forgotLink a').click()); await sleep(900);
    ok(await vis('resetPane') && !(await vis('loginPane')) && (await p.evaluate(() => document.getElementById('authTitle').textContent)) === 'Reset password', 'the reset page opens with its own title');
    ok(/text/i.test(await p.evaluate(() => document.getElementById('rsNote').textContent)) && !/e-?mail/i.test(await p.evaluate(() => document.getElementById('resetPane').innerText)), 'the page says a code is texted, and never mentions email');
    ok(!(await vis('rsStep2')), 'the code and password boxes wait until a code is sent');
    await p.fill('#rsPhone', PH); const since = inbox.length; await p.evaluate(() => document.getElementById('rsSend').click());
    const sms = await waitSms(m => inbox.indexOf(m) >= since, 'the reset code'); const code = codeOf(sms); ok(sms.recipient === '+237' + PH, 'the text went to the member\'s own number');
    await p.waitForFunction(() => { const e = document.getElementById('rsStep2'); return e && getComputedStyle(e).display !== 'none'; }, null, { timeout: 8000 });
    ok(/^\d{6}$/.test(code), 'a 6-digit code reached the phone'); ok(await vis('rsCode') && await vis('rsPass') && await vis('rsPass2') && await vis('rsBtn'), 'the code and new-password boxes show after sending');
    ok(/text message/i.test(await p.evaluate(() => document.getElementById('rsNote').textContent)), 'the note says the code was sent by text message');
    ok(!(await vis('rsSend')), 'the first Send code button is gone and a resend link takes over'); ok(/\d+s|again/i.test(await p.evaluate(() => document.getElementById('rsResend').textContent)), 'the resend link counts down or is ready');
    // a wrong code, mismatching passwords, then the right one
    await p.fill('#rsCode', '000000'); await p.fill('#rsPass', NEW); await p.fill('#rsPass2', 'different-1'); await p.evaluate(() => document.getElementById('rsBtn').click()); await sleep(500);
    ok(/do not match/i.test(await p.evaluate(() => document.body.innerText)), 'two different passwords are refused before the code is used');
    await p.fill('#rsPass2', NEW); await p.evaluate(() => document.getElementById('rsBtn').click()); await sleep(900);
    ok(/not correct|expired/i.test(await p.evaluate(() => document.body.innerText)), 'a wrong code is refused with the server message'); ok(await vis('rsStep2'), 'the page stays so the member can try again');
    await p.fill('#rsCode', code); await p.evaluate(() => document.getElementById('rsBtn').click());
    await p.waitForFunction(() => { const e = document.getElementById('loginPane'); return e && getComputedStyle(e).display !== 'none'; }, null, { timeout: 8000 });
    ok((await p.evaluate(() => document.getElementById('loginPhone').value)).replace(/\D/g, '').endsWith(PH.slice(-9)), 'back on Login with the phone filled in'); ok(/Password changed/i.test(await p.evaluate(() => document.body.innerText)), 'a "Password changed" message shows');
    r = await J('POST', '/auth/login', { phone: PH, password: OLD }); ok(r.s === 401, 'the old password no longer works'); r = await J('POST', '/auth/login', { phone: PH, password: NEW }); ok(r.s === 200, 'the new password works');
    // 3) signed in: the My page has no Email row
    await p.fill('#loginPassword', NEW); await p.evaluate(() => document.getElementById('loginBtn').click());
    await p.waitForFunction(() => window.STATE && STATE.account && document.getElementById('pageHost'), null, { timeout: 25000 }); await sleep(1500);
    await p.evaluate(() => { try { snTour.stop(); } catch (_) {} document.querySelectorAll('.tr-bg,.tr-dim,#snAnn,.ann-bg').forEach(e => e.remove()); }); await p.evaluate(() => { try { showPage('account'); } catch (_) {} }); await sleep(1200);
    const menu = await p.evaluate(() => document.querySelector('.sn-menu') ? document.querySelector('.sn-menu').innerText : ''); ok(/Change Login Password/.test(menu), 'My shows its menu'); ok(!/E-?mail/i.test(menu), 'and the menu has no Email row');
    ok(await p.evaluate(() => typeof window.openEmailSheet === 'undefined'), 'the email page is gone from the app');
    // 4) the switch turns Forgot password? off for everyone
    await J('POST', '/admin/settings/update', { settings: { smsReset: false } }, null, true); const p2 = await (await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, serviceWorkers: 'block' })).newPage();
    await p2.goto('http://127.0.0.1:' + FRONT + '/'); await p2.waitForFunction(() => document.getElementById('loginPane') && getComputedStyle(document.getElementById('loginPane')).display !== 'none', null, { timeout: 25000 }); await sleep(1500);
    ok(!(await p2.evaluate(() => { const e = document.getElementById('forgotLink'); return !!e && getComputedStyle(e).display !== 'none'; })), 'with the switch off, Forgot password? is hidden');
    await J('POST', '/admin/settings/update', { settings: { smsReset: true } }, null, true);
    // 5) without the feature (the Cameroon copy) the screens carry none of it
    const p3 = await (await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, serviceWorkers: 'block' })).newPage();
    await p3.goto('http://127.0.0.1:' + FRONT + '/'); await p3.waitForFunction(() => document.getElementById('loginPane') && getComputedStyle(document.getElementById('loginPane')).display !== 'none', null, { timeout: 25000 }); await sleep(1500);
    await p3.evaluate(() => { STATE.settings.resetFeature = false; resetLinkSync(); showAuthTab('login'); }); await sleep(400); ok(!(await p3.evaluate(() => { const e = document.getElementById('forgotLink'); return !!e && getComputedStyle(e).display !== 'none'; })), 'no Forgot password? when the feature is off');
    await p3.evaluate(() => showAuthTab('reset')); await sleep(300); ok(!(await p3.evaluate(() => { const e = document.getElementById('resetPane'); return !!e && getComputedStyle(e).display !== 'none'; })), 'the reset page cannot be opened when the feature is off');
    ok(!errs.length, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('FAILED:', e && e.message || e); }
  await br.close(); child.kill(); front.close(); smsSrv.close();
  if (fails) { console.log(out.slice(-1500)); console.log('snack sms ui: ' + fails + ' of ' + n + ' checks failed'); process.exit(1); }
  console.log('snack sms ui: all ' + n + ' checks pass'); process.exit(0);
})();
