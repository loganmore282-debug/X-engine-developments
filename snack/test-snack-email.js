'use strict';
// EMAIL on the REAL Snack server with a FAKE mail server (no internet): Create Account asks for an email, a member who forgot the password gets a 6-digit code by email and sets a new
// password, and a signed-in member can add or change the email (password + a code sent to the NEW address). The answer to "send me a code" is the same for every number, a code works
// once, ten minutes, five tries, ends every session, and the mail login never appears in an answer.   node test-snack-email.js
const { spawn } = require('child_process'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const mailer = require('./mailer.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mail-')), API = 5200 + Math.floor(Math.random() * 90), API2 = API + 100, SMTP = API + 200, KEY = 'mail-admin-key-123456';
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }, eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, sleep = ms => new Promise(r => setTimeout(r, ms));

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

// ---------- the mailer on its own ----------
(async () => {
  const cfg = { host: '127.0.0.1', port: SMTP, secure: 'none', user: GOOD_USER, pass: GOOD_PASS, from: 'Snack <no-reply@snack.example>', ready: true };
  eq(mailer.configFrom({ MAIL_HOST: 'smtp.x.com', MAIL_PORT: '465', MAIL_FROM: 'A <a@x.com>' }).secure, 'tls', 'port 465 is secure from the first byte');
  eq(mailer.configFrom({ MAIL_HOST: 'smtp.x.com', MAIL_PORT: '587', MAIL_FROM: 'A <a@x.com>' }).secure, 'starttls', 'port 587 uses STARTTLS');
  eq(mailer.configFrom({ MAIL_HOST: 'smtp.x.com' }).ready, false, 'no sender, not ready'); ok(!mailer.validAddr('a b@x.com') && !mailer.validAddr('a@b') && !mailer.validAddr('a@b..com') && mailer.validAddr('a.b+c@d-e.co.uk'), 'address checks');
  await mailer.send({ to: 'x@y.com', subject: 'Héllo\r\nBcc: evil@x.com', text: 'a\n.\nb ünï' }, cfg);
  const m0 = inbox[inbox.length - 1], p0 = parse(m0); ok(!/\r\nBcc:/i.test(m0.raw.split('\r\n\r\n')[0]), 'a subject cannot add a header'); ok(/^=\?UTF-8\?B\?/.test(p0.subject), 'a non-ASCII subject is encoded'); ok(p0.text === 'a\n.\nb ünï', 'the text survives (dot lines and accents)', p0.text);
  await assert.rejects(() => mailer.send({ to: 'x@y.com', subject: 's', text: 't' }, Object.assign({}, cfg, { pass: 'wrong' })), /refused \(login\)/); n++; ok(wrongLogin === 1, 'a wrong login is refused by the server');
  await assert.rejects(() => mailer.send({ to: 'not an address', subject: 's', text: 't' }, cfg), /not valid/); n++;
  const noMsg = []; await assert.rejects(() => mailer.send({ to: 'x@y.com', subject: 's', text: 't' }, Object.assign({}, cfg, { port: SMTP + 50, timeoutMs: 2000 }))); n++;

  // ---------- the server ----------
  const base = { PORT: String(API), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_REQUIRE_EMAIL: '1', SNACK_EMAIL_FEATURE: '1', SNACK_SIGNUP_OTP: '0', SNACK_EMAIL_RESEND_MS: '0', MAIL_HOST: '127.0.0.1', MAIL_PORT: String(SMTP), MAIL_SECURE: 'none', MAIL_USER: GOOD_USER, MAIL_PASS: GOOD_PASS, MAIL_FROM: 'Snack <no-reply@snack.example>' };
  let out = ''; const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, base) }); child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  const B = 'http://127.0.0.1:' + API, J = async (m, p, b, tok, adm, port) => { const r = await fetch('http://127.0.0.1:' + (port || API) + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  for (let i = 0; i < 120; i++) { try { if ((await fetch(B + '/health')).ok) break; } catch (_) {} await sleep(250); }
  try {
    // 1) Create Account asks for the email
    const PH = '6' + String(31000000 + Math.floor(Math.random() * 9000000)), pw = 'first-pass-1';
    let r = await J('POST', '/auth/signup', { phone: PH, password: pw }); eq([r.s, r.j.code], [400, 'EMAIL_REQUIRED'], 'a sign-up with no email is refused');
    r = await J('POST', '/auth/signup', { phone: PH, password: pw, email: 'not-an-email' }); eq([r.s, r.j.code], [400, 'BAD_EMAIL'], 'a made-up address is refused');
    r = await J('POST', '/auth/signup', { phone: PH, password: pw, email: '  Member.One@Example.COM ' }); eq(r.s, 200, 'a sign-up with an email works'); const tok1 = r.j.token;
    await J('POST', '/register', { referralCode: '', pin: '123456', phone: PH }, tok1);
    const uid = r.j.uid; let d = await J('POST', '/admin/user/detail', { userId: uid }, null, true); eq([d.j.user.loginEmail, d.j.user.emailVerified], ['member.one@example.com', false], 'the email is saved in lower case, not yet verified');
    r = await J('GET', '/public/settings'); eq([r.j.settings.emailRequired, r.j.settings.emailReset], [true, true], 'the app is told both switches are on');

    // 2) forgot password: the same answer for everybody, a code only for a real number with an email
    const since = inbox.length; r = await J('POST', '/auth/reset/request', { phone: '699999999' }); const ans = r.j.message; eq(r.s, 200, 'an unknown number gets the normal answer'); await sleep(400); eq(inbox.length, since, 'and no mail is sent');
    r = await J('POST', '/auth/reset/request', { phone: PH }); eq([r.s, r.j.message], [200, ans], 'a real number gets the very same answer');
    const m1 = await waitMail(m => m.to.some(x => /member\.one@example\.com/.test(x)), 'the reset code'); const c1 = codeOf(m1); ok(/^\d{6}$/.test(c1), 'a 6-digit code arrives', parse(m1).text);
    ok(/Mot de passe|mot de passe/i.test(parse(m1).text) && /password/i.test(parse(m1).text), 'the mail is in French and English (Cameroon)'); ok(!/GOOD_PASS|mailer-pass/.test(m1.raw), 'the mail login is not in the mail'); ok(/never tell|Never tell/i.test(parse(m1).text), 'it warns not to share the code');
    r = await J('POST', '/auth/reset/request', { phone: 'abc' }); eq(r.s, 400, 'a number that is not a number is refused');

    // 3) confirming: wrong codes, weak password, the right code, then it is used up
    const wrong = c1 === '000000' ? '111111' : '000000';
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: wrong, password: 'brand-new-pass' }); eq([r.s, r.j.code], [400, 'BAD_CODE'], 'a wrong code is refused');
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c1, password: '123' }); eq([r.s, r.j.code], [400, 'WEAK_PASSWORD'], 'a short password is refused'); 
    r = await J('POST', '/auth/reset/confirm', { phone: '699999998', code: c1, password: 'brand-new-pass' }); eq([r.s, r.j.code], [400, 'BAD_CODE'], 'an unknown number gets the same refusal');
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c1, password: 'brand-new-pass' }); eq(r.s, 200, 'the right code sets the new password (the earlier weak try did not use it up)');
    r = await J('POST', '/auth/login', { phone: PH, password: pw }); eq(r.s, 401, 'the old password no longer works'); r = await J('POST', '/auth/login', { phone: PH, password: 'brand-new-pass' }); eq(r.s, 200, 'the new password works');
    r = await J('GET', '/account', undefined, tok1); eq(r.s, 401, 'the old session was ended');
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c1, password: 'another-new-pass' }); eq(r.s, 400, 'a used code cannot be used again');
    d = await J('POST', '/admin/user/detail', { userId: uid }, null, true); eq(d.j.user.emailVerified, true, 'a reset proves the email: it is now verified');

    // 4) five wrong tries burn the code, even for the right digits
    inbox.length = 0; await J('POST', '/auth/reset/request', { phone: PH }); const m2 = await waitMail(() => true, 'a second code'); const c2 = codeOf(m2);
    for (let i = 0; i < 5; i++) { r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c2 === '123456' ? '654321' : '123456', password: 'x-new-pass-1' }); eq(r.s, 400, 'wrong try ' + (i + 1)); }
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c2, password: 'x-new-pass-1' }); eq(r.s, 400, 'after five wrong tries even the right code is burned');
    // a new code replaces the old one
    inbox.length = 0; await J('POST', '/auth/reset/request', { phone: PH }); const m3 = await waitMail(() => true, 'a third code'); const c3 = codeOf(m3); await J('POST', '/auth/reset/request', { phone: PH }); await waitMail(m => m !== m3, 'a fourth code'); const c4 = codeOf(inbox[inbox.length - 1]);
    if (c3 !== c4) { r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c3, password: 'x-new-pass-2' }); eq(r.s, 400, 'an older code stops working when a new one is sent'); }
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c4, password: 'x-new-pass-2' }); eq(r.s, 200, 'the newest code works');

    // 5) signed in: add or change the email (password + a code to the NEW address)
    r = await J('POST', '/auth/login', { phone: PH, password: 'x-new-pass-2' }); const tok2 = r.j.token; eq(r.s, 200, 'signed in again');
    r = await J('POST', '/auth/email/status', {}, tok2); eq([r.s, r.j.email, r.j.verified, r.j.canSend], [200, 'm***@e***.com', true, true], 'the status shows the email masked, never whole');
    r = await J('POST', '/auth/email/status', {}); eq(r.s, 401, 'the status needs a session');
    inbox.length = 0; r = await J('POST', '/auth/email/send', { email: 'new.mail@example.org', password: 'wrong-password' }, tok2); eq([r.s, r.j.code], [401, 'INVALID_CREDENTIAL'], 'a wrong password is refused'); await sleep(300); eq(inbox.length, 0, 'and nothing is sent');
    r = await J('POST', '/auth/email/send', { email: 'nope', password: 'x-new-pass-2' }, tok2); eq([r.s, r.j.code], [400, 'BAD_EMAIL'], 'a bad address is refused');
    r = await J('POST', '/auth/email/send', { email: 'new.mail@example.org', password: 'x-new-pass-2' }, tok2); eq(r.s, 200, 'the code is sent'); ok(/n\*\*\*@e\*\*\*\.org/.test(r.j.message), 'the answer shows only the masked address', r.j.message);
    const mv = await waitMail(m => m.to.some(x => /new\.mail@example\.org/.test(x)), 'the verification code'); const cv = codeOf(mv);
    r = await J('POST', '/auth/email/confirm', { code: cv === '123456' ? '654321' : '123456' }, tok2); eq(r.s, 400, 'a wrong confirmation code is refused');
    r = await J('POST', '/auth/email/confirm', { code: cv }, tok2); eq(r.s, 200, 'the right one saves the email'); d = await J('POST', '/admin/user/detail', { userId: uid }, null, true); eq(d.j.user.loginEmail, 'new.mail@example.org', 'the new email is the one on file');
    r = await J('POST', '/auth/email/confirm', { code: cv }, tok2); eq(r.s, 400, 'a confirmation code works once');
    inbox.length = 0; await J('POST', '/auth/reset/request', { phone: PH }); await waitMail(m => m.to.some(x => /new\.mail@example\.org/.test(x)), 'the reset goes to the new address'); ok(!inbox.some(m => m.to.some(x => /member\.one/.test(x))), 'and not to the old one');

    // 6) the owner: status, a test mail, set / clear a member's email
    r = await J('GET', '/admin/email/status', undefined, null, true); eq([r.s, r.j.ready, r.j.host, r.j.loginSet], [200, true, '127.0.0.1', true], 'the admin sees the mail setup'); ok(!JSON.stringify(r.j).includes(GOOD_PASS), 'without the password');
    inbox.length = 0; r = await J('POST', '/admin/email/test', { to: 'owner@example.com' }, null, true); eq(r.s, 200, 'a test mail goes out'); await waitMail(m => m.to.some(x => /owner@example\.com/.test(x)), 'the test mail');
    r = await J('POST', '/admin/email/test', { to: 'nope' }, null, true); ok(r.s === 400 || r.s === 429, 'a bad test address is refused');
    r = await J('POST', '/admin/user/set-email', { userId: uid, email: 'Fixed@Example.com' }, null, true); eq(r.s, 200, 'the owner sets a member email'); d = await J('POST', '/admin/user/detail', { userId: uid }, null, true); eq([d.j.user.loginEmail, d.j.user.emailVerified], ['fixed@example.com', false], 'lower case, unverified');
    r = await J('POST', '/admin/user/set-email', { userId: uid, email: 'bad' }, null, true); eq(r.s, 400, 'a bad address is refused'); r = await J('POST', '/admin/user/set-email', { userId: uid, email: '' }, null, true); eq(r.s, 200, 'and it can be cleared'); d = await J('POST', '/admin/user/detail', { userId: uid }, null, true); eq(d.j.user.loginEmail, '', 'cleared');
    inbox.length = 0; r = await J('POST', '/auth/reset/request', { phone: PH }); eq(r.s, 200, 'a member with no email still gets the normal answer'); await sleep(400); eq(inbox.length, 0, 'and no mail');

    // 7) the switches
    r = await J('POST', '/admin/settings/update', { settings: { emailRequired: false } }, null, true); eq(r.s, 200, 'emailRequired can be switched off'); const PH2 = '6' + String(41000000 + Math.floor(Math.random() * 9000000));
    r = await J('POST', '/auth/signup', { phone: PH2, password: 'no-mail-pass' }); eq(r.s, 200, 'then a sign-up without an email works');
    r = await J('POST', '/admin/settings/update', { settings: { emailReset: false } }, null, true); eq(r.s, 200, 'emailReset can be switched off'); r = await J('POST', '/auth/reset/request', { phone: PH }); eq([r.s, r.j.code], [403, 'RESET_OFF'], 'reset by email is then refused'); r = await J('POST', '/auth/reset/confirm', { phone: PH, code: '123456', password: 'whatever-1' }); eq(r.s, 403, 'so is the confirmation');

    // 8) a server with no mail login, and one whose mail login is wrong
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mail2-')), env2 = Object.assign({}, process.env, base, { PORT: String(API2), SNACK_DATA_DIR: dir2, SNACK_BACKUP_DIR: dir2 + '/bk', MAIL_HOST: '', MAIL_FROM: '' });
    const c2s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: env2 }); c2s.stdout.on('data', () => {}); c2s.stderr.on('data', () => {});
    try {
      for (let i = 0; i < 120; i++) { try { if ((await fetch('http://127.0.0.1:' + API2 + '/health')).ok) break; } catch (_) {} await sleep(250); }
      r = await J('POST', '/auth/reset/request', { phone: PH }, null, false, API2); eq([r.s, r.j.code], [503, 'EMAIL_NOT_SET_UP'], 'with no mail login the reset says email is not available');
      r = await J('GET', '/admin/email/status', undefined, null, true, API2); eq(r.j.ready, false, 'the admin sees it is not set up');
    } finally { c2s.kill('SIGKILL'); }
    const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mail3-')), c3s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, base, { PORT: String(API2), SNACK_DATA_DIR: dir3, SNACK_BACKUP_DIR: dir3 + '/bk', MAIL_PASS: 'wrong-pass-zzz' }) }); c3s.stdout.on('data', () => {}); c3s.stderr.on('data', () => {});
    try {
      for (let i = 0; i < 120; i++) { try { if ((await fetch('http://127.0.0.1:' + API2 + '/health')).ok) break; } catch (_) {} await sleep(250); }
      r = await J('POST', '/admin/email/test', { to: 'owner@example.com' }, null, true, API2); eq(r.s, 502, 'a wrong mail login shows the admin the reason'); ok(/refused \(login\)/.test(r.j.message) && !/wrong-pass-zzz/.test(JSON.stringify(r.j)), 'without ever showing the password', r.j.message);
    } finally { c3s.kill('SIGKILL'); }
    // 9) the feature belongs to the UGANDA copy only: the Cameroon copy (no switch) has no email box, no reset, no admin email routes
    const noFeat = Object.assign({}, process.env, base, { SNACK_EMAIL_FEATURE: '0' }); delete noFeat.SNACK_EMAIL_FEATURE;
    const dir4 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mail4-')), c4s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign(noFeat, { PORT: String(API2), SNACK_DATA_DIR: dir4, SNACK_BACKUP_DIR: dir4 + '/bk' }) }); c4s.stdout.on('data', () => {}); c4s.stderr.on('data', () => {});
    try {
      for (let i = 0; i < 120; i++) { try { if ((await fetch('http://127.0.0.1:' + API2 + '/health')).ok) break; } catch (_) {} await sleep(250); }
      r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.emailFeature, r.j.settings.emailRequired, r.j.settings.emailReset], [false, false, false], 'Cameroon: the app is told the email features are off');
      const PHC = '6' + String(61000000 + Math.floor(Math.random() * 9000000)); r = await J('POST', '/auth/signup', { phone: PHC, password: 'cm-pass-123' }, null, false, API2); eq(r.s, 200, 'Cameroon: sign-up needs no email');
      r = await J('POST', '/auth/signup', { phone: '6' + String(71000000 + Math.floor(Math.random() * 9000000)), password: 'cm-pass-123', email: 'x@y.com' }, null, false, API2); eq(r.s, 200, 'Cameroon: an email sent anyway is ignored, not an error');
      for (const [m, p2] of [['POST', '/auth/reset/request'], ['POST', '/auth/reset/confirm'], ['POST', '/auth/email/status'], ['POST', '/auth/email/send'], ['POST', '/auth/email/confirm']]) { r = await J(m, p2, { phone: PHC }, null, false, API2); eq(r.s, 404, 'Cameroon: ' + p2 + ' does not exist'); }
      r = await J('GET', '/admin/email/status', undefined, null, true, API2); eq(r.s, 404, 'Cameroon: no admin email status'); r = await J('POST', '/admin/settings/update', { settings: { emailRequired: true, emailReset: true, emailFeature: true } }, null, true, API2);
      r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.emailFeature, r.j.settings.emailRequired, r.j.settings.emailReset], [false, false, false], 'Cameroon: a settings save cannot switch the email features on');
    } finally { c4s.kill('SIGKILL'); }
    const dir5 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mail5-')), c5s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, noFeat, { PORT: String(API2), SNACK_REGION: 'ug', SNACK_DATA_DIR: dir5, SNACK_BACKUP_DIR: dir5 + '/bk' }) }); c5s.stdout.on('data', () => {}); c5s.stderr.on('data', () => {});
    try {
      for (let i = 0; i < 120; i++) { try { if ((await fetch('http://127.0.0.1:' + API2 + '/health')).ok) break; } catch (_) {} await sleep(250); }
      r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.emailFeature, r.j.settings.emailRequired, r.j.settings.emailReset], [true, true, true], 'Uganda: the email features are on by default');
      r = await J('POST', '/auth/reset/request', { phone: '772000111' }, null, false, API2); eq(r.s, 200, 'Uganda: Forgot password? answers'); r = await J('GET', '/admin/email/status', undefined, null, true, API2); eq([r.s, r.j.ready], [200, true], 'Uganda: the admin sees the mail state');
    } finally { c5s.kill('SIGKILL'); }
    ok(!out.includes(GOOD_PASS), 'the mail password is never in the server log');
    console.log('snack email: all ' + n + ' checks pass');
  } finally { child.kill('SIGKILL'); smtp.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAILED:', e.message.slice(0, 900)); process.exitCode = 1; smtp.close(); setTimeout(() => process.exit(1), 300); });
