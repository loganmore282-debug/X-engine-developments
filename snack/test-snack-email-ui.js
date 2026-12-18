'use strict';
// The EMAIL screens in a real browser (Cameroon copy, phone-sized), with a FAKE mail server: Create Account has an Email box and refuses an empty one, Login has "Forgot password?" which
// opens a page where a 6-digit code (read from the fake mailbox) and a new password reset the password, My has an Email row to add an address with a code, and the admin Settings show the
// Email switches and the mail state.   node test-snack-email-ui.js
const { spawn } = require('child_process'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-emui-')), BACK = 5500 + Math.floor(Math.random() * 90), FRONT = 5600 + Math.floor(Math.random() * 90), SMTP = 5700 + Math.floor(Math.random() * 90), KEY = 'emui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
// ---------- the fake mail server (AUTH PLAIN / LOGIN, plain connection) ----------
const inbox = []; let wrongLogin = 0; const GOOD_USER = 'mailer-user', GOOD_PASS = 'mailer-pass-xyz';
const smtp = net.createServer(sock => {
  sock.setEncoding('utf8'); let buf = '', data = null, from = '', to = []; const w = l => sock.write(l + '\r\n'); w('220 fake.example ESMTP');
  sock.on('data', d => { buf += d; for (;;) {
    if (data !== null) { const i = buf.indexOf('\r\n.\r\n'); if (i < 0) return; data += buf.slice(0, i); buf = buf.slice(i + 5); inbox.push({ from, to: to.slice(), raw: data.replace(/\r\n\.\./g, '\r\n.') }); data = null; w('250 queued'); continue; }
    const i = buf.indexOf('\r\n'); if (i < 0) return; const line = buf.slice(0, i); buf = buf.slice(i + 2);
    if (/^EHLO/i.test(line)) { sock.write('250-fake.example\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n'); }
    else if (/^AUTH PLAIN /i.test(line)) { const [, u, p] = Buffer.from(line.slice(11), 'base64').toString().split('\u0000'); if (u === GOOD_USER && p === GOOD_PASS) w('235 ok'); else { wrongLogin++; w('535 bad login'); } }
    else if (/^MAIL FROM:/i.test(line)) { from = line.slice(10); to = []; w('250 ok'); }
    else if (/^RCPT TO:/i.test(line)) { to.push(line.slice(8)); w('250 ok'); }
    else if (/^DATA/i.test(line)) { data = ''; w('354 go'); }
    else if (/^QUIT/i.test(line)) { w('221 bye'); sock.end(); return; }
    else w('250 ok');
  } });
  sock.on('error', () => {});
}).listen(SMTP);
const parse = m => { const parts = {}; for (const mm of m.raw.matchAll(/Content-Type: (text\/(?:plain|html)); charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/g)) parts[mm[1]] = Buffer.from(mm[2].replace(/\r\n/g, ''), 'base64').toString('utf8'); return { subject: ((/Subject: (.*)\r\n/.exec(m.raw) || [])[1] || ''), text: parts['text/plain'] || '', html: parts['text/html'] || '', head: m.raw.split('\r\n\r\n')[0] }; };
const codeOf = m => { const x = /\b(\d{6})\b/.exec(parse(m).text); return x && x[1]; };
const waitMail = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = inbox.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 8000)) throw new Error('no mail: ' + what); await sleep(50); } };


const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/') f = '/index.html'; const fp = path.join(ROOT, 'user', f); if (!fp.startsWith(path.join(ROOT, 'user')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); });
const J = async (m, p, b, t, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_REQUIRE_EMAIL: '1', SNACK_EMAIL_FEATURE: '1', SNACK_SIGNUP_OTP: '0', SNACK_EMAIL_RESEND_MS: '0', MAIL_HOST: '127.0.0.1', MAIL_PORT: String(SMTP), MAIL_SECURE: 'none', MAIL_USER: GOOD_USER, MAIL_PASS: GOOD_PASS, MAIL_FROM: 'Snack <no-reply@snack.example>' }) });
  let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errs = [];
  try {
    const PH = '6' + String(51000000 + Math.floor(Math.random() * 9000000)), OLD = 'old-pass-77', NEW = 'brand-new-88';
    let r = await J('POST', '/auth/signup', { phone: PH, password: OLD, email: 'reset.me@example.com' }); ok(r.s === 200, 'a member with an email exists'); await J('POST', '/register', { referralCode: '', pin: '123456', phone: PH }, r.j.token);
    const ctx = await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await p.waitForFunction(() => document.getElementById('loginPane') && getComputedStyle(document.getElementById('loginPane')).display !== 'none', null, { timeout: 25000 });
    const toastText = async () => p.evaluate(() => { const t = document.querySelector('.toast, #toast, .sn-toast, .notify'); return t ? t.textContent : ''; });
    const vis = id => p.evaluate(i => { const e = document.getElementById(i); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; }, id);
    // 1) the Create Account page has an Email box
    await p.evaluate(() => showAuthTab('register')); await sleep(900);
    ok(await vis('regEmail'), 'the Email box shows on Create Account'); ok(/^Enter email$/.test(await p.evaluate(() => document.getElementById('regEmail').placeholder)), 'it is not marked optional while the email is required');
    const box = await p.evaluate(() => { const e = document.getElementById('regEmailRow').getBoundingClientRect(), rf = document.getElementById('regReferral').closest('.pa-f').getBoundingClientRect(), pw = document.getElementById('regPassword').getBoundingClientRect(), ph = document.getElementById('regPhone').getBoundingClientRect(); return { top: e.top, h: e.height, aboveP: ph.bottom <= e.top + 2, belowP: e.bottom <= pw.top + 2, w: e.width, sameAsRef: Math.abs(e.width - rf.width) < 2 && Math.abs(e.height - rf.height) < 2 }; });
    ok(box.aboveP && box.belowP && box.sameAsRef && box.h > 30, 'the Email box sits between the phone and the password: ' + JSON.stringify(box));
    // 2) Register with no email is refused with a clear message
    await p.fill('#regPhone', PH); await p.fill('#regPassword', 'abc12345'); await p.fill('#regPassword2', 'abc12345'); await p.evaluate(() => document.getElementById('regBtn').click()); await sleep(500);
    ok(/Enter your email address/i.test(await p.evaluate(() => document.body.innerText)), 'Register with no email says to enter the email'); await p.fill('#regEmail', 'not-an-email'); await p.evaluate(() => document.getElementById('regBtn').click()); await sleep(500);
    ok(/valid email/i.test(await p.evaluate(() => document.body.innerText)), 'a made-up email says it is not valid');
    // 3) Login: Forgot password? opens the reset page
    await p.evaluate(() => showAuthTab('login')); await sleep(600); ok(await vis('forgotLink'), 'Forgot password? shows on Login');
    await p.evaluate(() => document.querySelector('#forgotLink a').click()); await sleep(900);
    ok(await vis('resetPane') && !(await vis('loginPane')) && (await p.evaluate(() => document.getElementById('authTitle').textContent)) === 'Reset password', 'the reset page opens with its own title');
    ok(!(await vis('rsStep2')), 'the code and password boxes wait until a code is sent');
    await p.fill('#rsPhone', PH); const since = inbox.length; await p.evaluate(() => document.getElementById('rsSend').click());
    const mail = await waitMail(m => inbox.indexOf(m) >= since && /reset\.me@example\.com/.test(m.to.join(' ')), 'the reset code'); const code = codeOf(mail);
    await p.waitForFunction(() => { const e = document.getElementById('rsStep2'); return e && getComputedStyle(e).display !== 'none'; }, null, { timeout: 8000 });
    ok(/^\d{6}$/.test(code), 'a 6-digit code reached the mailbox'); ok(await vis('rsCode') && await vis('rsPass') && await vis('rsPass2') && await vis('rsBtn'), 'the code and new-password boxes show after sending');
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
    // 4) My > Email: add an address with a code sent to it
    await p.fill('#loginPassword', NEW); await p.evaluate(() => document.getElementById('loginBtn').click());
    await p.waitForFunction(() => window.STATE && STATE.account && document.getElementById('pageHost'), null, { timeout: 25000 }); await sleep(1500);
    await p.evaluate(() => { try { snTour.stop(); } catch (_) {} document.querySelectorAll('.tr-bg,.tr-dim,#snAnn,.ann-bg').forEach(e => e.remove()); }); await p.evaluate(() => { try { showPage('account'); } catch (_) {} }); await sleep(1200);
    ok(/Email/.test(await p.evaluate(() => document.querySelector('.sn-menu') ? document.querySelector('.sn-menu').innerText : '')), 'My has an Email row');
    await p.evaluate(() => openEmailSheet()); await sleep(1200); ok(await vis('emNew') && await vis('emPass'), 'the Email sheet asks for the new address and the password');
    await p.fill('#emNew', 'second.mail@example.com'); await p.fill('#emPass', 'wrong-password'); await p.evaluate(() => document.getElementById('emSend').click()); await sleep(1000);
    ok(!!(await p.evaluate(() => document.getElementById('emErr').textContent)), 'a wrong password shows an error under the box'); ok(await vis('emNew'), 'the sheet stays on step one');
    const since2 = inbox.length; await p.fill('#emPass', NEW); await p.evaluate(() => document.getElementById('emSend').click());
    const m2 = await waitMail(m => inbox.indexOf(m) >= since2 && /second\.mail@example\.com/.test(m.to.join(' ')), 'the code to the NEW address'); const code2 = codeOf(m2);
    await p.waitForFunction(() => { const e = document.getElementById('emStep2'); return e && getComputedStyle(e).display !== 'none'; }, null, { timeout: 8000 });
    await p.fill('#emCode', code2); await p.evaluate(() => document.getElementById('emOk').click()); await sleep(1500);
    r = await J('POST', '/admin/user/detail', { userId: (await J('POST', '/auth/login', { phone: PH, password: NEW })).j.uid }, null, true); ok(r.j.user && r.j.user.loginEmail === 'second.mail@example.com' && r.j.user.emailVerified === true, 'the new email is saved and confirmed: ' + JSON.stringify(r.j.user && [r.j.user.loginEmail, r.j.user.emailVerified]));
    // 5) the switch turns Forgot password? off for everyone
    await J('POST', '/admin/settings/update', { settings: { emailReset: false } }, null, true); const p2 = await (await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, serviceWorkers: 'block' })).newPage();
    await p2.goto('http://127.0.0.1:' + FRONT + '/'); await p2.waitForFunction(() => document.getElementById('loginPane') && getComputedStyle(document.getElementById('loginPane')).display !== 'none', null, { timeout: 25000 }); await sleep(1500);
    ok(!(await p2.evaluate(() => { const e = document.getElementById('forgotLink'); return !!e && getComputedStyle(e).display !== 'none'; })), 'with the switch off, Forgot password? is hidden');
    await J('POST', '/admin/settings/update', { settings: { emailReset: true, emailRequired: false } }, null, true); const p3 = await (await br.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, serviceWorkers: 'block' })).newPage();
    await p3.goto('http://127.0.0.1:' + FRONT + '/'); await p3.waitForFunction(() => document.getElementById('loginPane') && getComputedStyle(document.getElementById('loginPane')).display !== 'none', null, { timeout: 25000 }); await sleep(1500); await p3.evaluate(() => showAuthTab('register')); await sleep(600);
    ok(/optional/i.test(await p3.evaluate(() => document.getElementById('regEmail').placeholder)), 'with the switch off the box says optional');
    // 6) without the feature (the Cameroon copy) the screens carry none of it
    await p3.evaluate(() => { STATE.settings.emailFeature = false; emailBoxSync(); showAuthTab('register'); }); await sleep(500);
    ok(!(await p3.evaluate(() => { const e = document.getElementById('regEmailRow'); return !!e && getComputedStyle(e).display !== 'none'; })), 'no Email box on Create Account when the feature is off');
    await p3.evaluate(() => showAuthTab('login')); await sleep(400); ok(!(await p3.evaluate(() => { const e = document.getElementById('forgotLink'); return !!e && getComputedStyle(e).display !== 'none'; })), 'no Forgot password? when the feature is off');
    await p3.evaluate(() => showAuthTab('reset')); await sleep(300); ok(!(await p3.evaluate(() => { const e = document.getElementById('resetPane'); return !!e && getComputedStyle(e).display !== 'none'; })), 'the reset page cannot be opened when the feature is off');
    ok(!errs.length, 'no page errors: ' + errs.join(' | '));
  } catch (e) { fails++; console.log('FAILED:', e && e.message || e); }
  await br.close(); child.kill(); front.close(); smtp.close();
  if (fails) { console.log(out.slice(-1500)); console.log('snack email ui: ' + fails + ' of ' + n + ' checks failed'); process.exit(1); }
  console.log('snack email ui: all ' + n + ' checks pass'); process.exit(0);
})();
