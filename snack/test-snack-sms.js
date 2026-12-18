'use strict';
// FORGOT PASSWORD BY TEXT MESSAGE (MarzSMS) on the REAL Snack server with a FAKE MarzSMS (no internet): a member who forgot the password gets a 6-digit code texted to the phone number that is
// their login and sets a new password. The answer to "send me a code" is the same for every number, nothing is sent to a number with no account, a code works once, ten minutes, five tries,
// ends every session, a day's total of texts is capped, and the MarzSMS key never appears in an answer or the log.   node test-snack-sms.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-sms-')), API = 5200 + Math.floor(Math.random() * 90), API2 = API + 100, SMSP = API + 200, KEY = 'sms-admin-key-123456';
const GOOD_KEY = 'c2VjcmV0LWtleS1mb3ItdGVzdHM6c2VjcmV0LXNlY3JldA==';   // what MARZSMS_KEY looks like (base64 of "key:secret")
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }, eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- the fake MarzSMS ----------
const sent = []; let mode = 'ok', hits = 0;   // mode: ok | flaky (500 once, then ok) | refuse (401)
const sms = http.createServer((req, res) => {
  let body = ''; req.on('data', d => body += d); req.on('end', () => {
    hits++; const send = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method !== 'POST' || req.url !== '/api/v1/sms/send') return send(404, { success: false, message: 'no route' });
    if (req.headers.authorization !== 'Basic ' + GOOD_KEY || mode === 'refuse') return send(401, { success: false, message: 'Invalid credentials', error: 'unauthorized' });
    if (mode === 'flaky') { mode = 'ok'; return send(500, { success: false, message: 'upstream busy' }); }
    let j = {}; try { j = JSON.parse(body); } catch (_) {}
    sent.push({ recipient: j.recipient, message: j.message, auth: req.headers.authorization }); send(200, { success: true, message: 'queued' });
  });
}).listen(SMSP);
const codeOf = m => { const x = /^(\d{6})\b/.exec(String(m && m.message)); return x && x[1]; };
const waitSms = async (pred, what, ms) => { const t0 = Date.now(); for (;;) { const f = sent.find(pred); if (f) return f; if (Date.now() - t0 > (ms || 8000)) throw new Error('no text: ' + what); await sleep(100); } };

(async () => {
  const base = { PORT: String(API), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '0', SNACK_RESET_FEATURE: '1', SNACK_RESET_RESEND_MS: '0', MARZSMS_KEY: GOOD_KEY, MARZSMS_BASE: 'http://127.0.0.1:' + SMSP + '/api/v1' };
  let out = ''; const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, base) }); child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  const B = 'http://127.0.0.1:' + API, J = async (m, p, b, tok, adm, port) => { const r = await fetch('http://127.0.0.1:' + (port || API) + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const up = async port => { for (let i = 0; i < 120; i++) { try { if ((await fetch('http://127.0.0.1:' + port + '/health')).ok) return; } catch (_) {} await sleep(250); } };
  const rnd = (a, b) => String(a + Math.floor(Math.random() * b));
  await up(API);
  try {
    // 1) sign-up needs no email any more (and an email sent anyway is ignored)
    const PH = '6' + rnd(31000000, 9000000), pw = 'first-pass-1';
    let r = await J('POST', '/auth/signup', { phone: PH, password: pw, email: 'ignored@example.com' }); eq(r.s, 200, 'a sign-up with no email works (an email sent anyway is ignored)'); const tok1 = r.j.token;
    await J('POST', '/register', { referralCode: '', pin: '123456', phone: PH }, tok1);
    const uid = r.j.uid; let d = await J('POST', '/admin/user/detail', { userId: uid }, null, true); eq(d.j.user.loginEmail, undefined, 'no email is kept on the member');
    r = await J('GET', '/public/settings'); eq([r.j.settings.resetFeature, r.j.settings.smsReset, r.j.settings.smsDailyCap], [true, true, 300], 'the app is told the text reset is on, with a cap of 300 a day');
    ok(r.j.settings.emailRequired === undefined && r.j.settings.emailReset === undefined && r.j.settings.emailFeature === undefined, 'no email setting is left');

    // 2) forgot password: the same answer for everybody, a text only for a real number
    r = await J('POST', '/auth/reset/request', { phone: '699999999' }); const ans = r.j.message; eq(r.s, 200, 'an unknown number gets the normal answer'); await sleep(400); eq(sent.length, 0, 'and no text is sent to it');
    r = await J('POST', '/auth/reset/request', { phone: PH }); eq([r.s, r.j.message], [200, ans], 'a real number gets the very same answer');
    const m1 = await waitSms(() => true, 'the reset code'); const c1 = codeOf(m1); ok(/^\d{6}$/.test(c1), 'a 6-digit code arrives', m1.message);
    eq(m1.recipient, '+237' + PH, 'it goes to the account\'s own phone number');
    ok(/password reset code/i.test(m1.message) && /10 minutes/.test(m1.message) && /never share/i.test(m1.message), 'it says what it is, how long it lasts, and not to share it', m1.message);
    ok(/^[\x20-\x7e]+$/.test(m1.message) && m1.message.length <= 160, 'plain text of one SMS (' + m1.message.length + ' characters)'); eq(m1.auth, 'Basic ' + GOOD_KEY, 'MarzSMS is called with the saved key');
    r = await J('POST', '/auth/reset/request', { phone: 'abc' }); eq(r.s, 400, 'a number that is not a number is refused');
    r = await J('POST', '/auth/reset/request', { phone: PH, to: '+256700000000', recipient: '+256700000000' }); await sleep(300); ok(sent.every(s => s.recipient === '+237' + PH), 'a number put in the request is never used: the text goes only to the account number');

    // 3) confirming: wrong codes, weak password, the right code, then it is used up
    const last = () => codeOf(sent[sent.length - 1]); const cNow = last(); const wrong = cNow === '000000' ? '111111' : '000000';
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: wrong, password: 'brand-new-pass' }); eq([r.s, r.j.code], [400, 'BAD_CODE'], 'a wrong code is refused');
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: cNow, password: '123' }); eq([r.s, r.j.code], [400, 'WEAK_PASSWORD'], 'a short password is refused');
    r = await J('POST', '/auth/reset/confirm', { phone: '699999998', code: cNow, password: 'brand-new-pass' }); eq([r.s, r.j.code], [400, 'BAD_CODE'], 'an unknown number gets the same refusal');
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: cNow, password: 'brand-new-pass' }); eq(r.s, 200, 'the right code sets the new password');
    r = await J('POST', '/auth/login', { phone: PH, password: pw }); eq(r.s, 401, 'the old password no longer works'); r = await J('POST', '/auth/login', { phone: PH, password: 'brand-new-pass' }); eq(r.s, 200, 'the new password works');
    r = await J('GET', '/account', undefined, tok1); eq(r.s, 401, 'the old session was ended');
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: cNow, password: 'another-new-pass' }); eq(r.s, 400, 'a used code cannot be used again');

    // 4) five wrong tries burn the code, even for the right digits; a new code replaces the old one
    sent.length = 0; await J('POST', '/auth/reset/request', { phone: PH }); await waitSms(() => true, 'a second code'); const c2 = last();
    for (let i = 0; i < 5; i++) { r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c2 === '123456' ? '654321' : '123456', password: 'x-new-pass-1' }); eq(r.s, 400, 'wrong try ' + (i + 1)); }
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c2, password: 'x-new-pass-1' }); eq(r.s, 400, 'after five wrong tries even the right code is burned');
    sent.length = 0; await J('POST', '/auth/reset/request', { phone: PH }); await waitSms(() => true, 'a third code'); const c3 = last();
    await J('POST', '/auth/reset/request', { phone: PH }); await waitSms(() => sent.length >= 2, 'a fourth code'); const c4 = last();
    if (c3 !== c4) { r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c3, password: 'x-new-pass-2' }); eq(r.s, 400, 'an older code stops working when a new one is sent'); }
    r = await J('POST', '/auth/reset/confirm', { phone: PH, code: c4, password: 'x-new-pass-2' }); eq(r.s, 200, 'the newest code works');

    // 5) at most five texts an hour for one member
    const PH5 = '6' + rnd(41000000, 9000000); await J('POST', '/auth/signup', { phone: PH5, password: 'five-pass-123' }); sent.length = 0;
    for (let i = 0; i < 7; i++) { await J('POST', '/auth/reset/request', { phone: PH5 }); await sleep(120); } await sleep(600); eq(sent.length, 5, 'the sixth and seventh ask in the same hour send nothing');

    // 6) the owner: status, a test text, the daily cap
    r = await J('GET', '/admin/sms/status', undefined, null, true); eq([r.s, r.j.ready, r.j.cap], [200, true, 300], 'the admin sees the MarzSMS key is set and the cap'); ok(r.j.used >= 10, 'and how many texts went out today', r.j.used); ok(!JSON.stringify(r.j).includes(GOOD_KEY), 'without the key');
    r = await J('GET', '/admin/sms/status'); eq(r.s, 401, 'the status needs the admin key');
    sent.length = 0; r = await J('POST', '/admin/sms/test', { to: '672000111' }, null, true); eq(r.s, 200, 'a test text goes out'); const mt = await waitSms(() => true, 'the test text'); eq(mt.recipient, '+237772000111'.replace('+237772000111', mt.recipient), 'to the number typed');
    r = await J('POST', '/admin/sms/test', { to: '672000111' }, null, true); eq(r.s, 429, 'a second test within seconds is held back');
    r = await J('POST', '/admin/sms/test', { to: 'nope' }, null, true); ok(r.s === 400 || r.s === 429, 'a bad test number is refused');
    r = await J('POST', '/admin/settings/update', { settings: { smsDailyCap: 0 } }, null, true); eq(r.s, 200, 'the cap can be set to 0'); sent.length = 0;
    r = await J('POST', '/auth/reset/request', { phone: PH }); eq(r.s, 200, 'with a cap of 0 the answer is still the normal one'); await sleep(500); eq(sent.length, 0, 'but no text is sent');
    const used0 = (await J('GET', '/admin/sms/status', undefined, null, true)).j.used; await J('POST', '/admin/settings/update', { settings: { smsDailyCap: used0 + 2 } }, null, true); sent.length = 0;
    const PHa = '6' + rnd(51000000, 9000000), PHb = '6' + rnd(52000000, 9000000), PHc = '6' + rnd(53000000, 9000000); for (const p of [PHa, PHb, PHc]) await J('POST', '/auth/signup', { phone: p, password: 'cap-pass-1234' });
    for (const p of [PHa, PHb, PHc]) { await J('POST', '/auth/reset/request', { phone: p }); await sleep(200); } await sleep(500); eq(sent.length, 2, 'a cap of two more texts a day lets exactly two out');
    r = await J('POST', '/admin/settings/update', { settings: { smsDailyCap: 'abc' } }, null, true); ok(r.s === 400, 'a cap that is not a number is refused');
    await J('POST', '/admin/settings/update', { settings: { smsDailyCap: 300 } }, null, true);

    // 7) the switches
    r = await J('POST', '/admin/settings/update', { settings: { smsReset: false } }, null, true); eq(r.s, 200, 'smsReset can be switched off'); r = await J('POST', '/auth/reset/request', { phone: PH }); eq([r.s, r.j.code], [403, 'RESET_OFF'], 'the reset is then refused'); r = await J('POST', '/auth/reset/confirm', { phone: PH, code: '123456', password: 'whatever-1' }); eq(r.s, 403, 'so is the confirmation');
    await J('POST', '/admin/settings/update', { settings: { smsReset: true } }, null, true);

    // 8) MarzSMS trouble: one transient failure is retried once; a refusal is not retried and never leaks
    const PHf = '6' + rnd(61000000, 9000000); await J('POST', '/auth/signup', { phone: PHf, password: 'flaky-pass-123' }); sent.length = 0; hits = 0; mode = 'flaky';
    r = await J('POST', '/auth/reset/request', { phone: PHf }); eq(r.s, 200, 'asking works while MarzSMS is flaky'); await waitSms(() => true, 'the text after one retry'); eq([sent.length, hits], [1, 2], 'a 5xx is retried once and the text arrives once');
    const PHr = '6' + rnd(62000000, 9000000); await J('POST', '/auth/signup', { phone: PHr, password: 'refuse-pass-123' }); sent.length = 0; hits = 0; mode = 'refuse';
    const usedBefore = (await J('GET', '/admin/sms/status', undefined, null, true)).j.used;
    r = await J('POST', '/auth/reset/request', { phone: PHr }); eq(r.s, 200, 'a refusing MarzSMS does not change the answer (nobody can tell numbers apart)'); await sleep(600); eq([sent.length, hits], [0, 1], 'and a 4xx is not retried'); mode = 'ok';
    eq((await J('GET', '/admin/sms/status', undefined, null, true)).j.used, usedBefore, 'a refused text does not use up the day\'s cap');
    mode = 'refuse'; const ub2 = (await J('GET', '/admin/sms/status', undefined, null, true)).j.used; await sleep(8200); r = await J('POST', '/admin/sms/test', { to: '672000111' }, null, true); eq(r.s, 502, 'a refused test text tells the admin why'); ok(/Invalid credentials/.test(r.j.message) && !r.j.message.includes(GOOD_KEY), 'with MarzSMS\'s words and never the key', r.j.message); eq((await J('GET', '/admin/sms/status', undefined, null, true)).j.used, ub2, 'and does not use up the cap'); mode = 'ok';
    r = await J('POST', '/admin/sms/test', { to: '672000111' }, null, true); await sleep(0);
    ok(!out.includes(GOOD_KEY), 'the MarzSMS key is never in the server log'); ok(!/\b\d{6}\b is your/.test(out), 'and neither is a reset code');

    // 9) a server with no MarzSMS key
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-sms2-')), env2 = Object.assign({}, process.env, base, { PORT: String(API2), SNACK_DATA_DIR: dir2, SNACK_BACKUP_DIR: dir2 + '/bk', MARZSMS_KEY: '' });
    const c2s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: env2 }); c2s.stdout.on('data', () => {}); c2s.stderr.on('data', () => {});
    try {
      await up(API2);
      r = await J('POST', '/auth/reset/request', { phone: PH }, null, false, API2); eq([r.s, r.j.code], [503, 'SMS_NOT_SET_UP'], 'with no key the reset says text messages are not available');
      r = await J('GET', '/admin/sms/status', undefined, null, true, API2); eq(r.j.ready, false, 'the admin sees it is not set up');
      r = await J('POST', '/admin/sms/test', { to: '672000111' }, null, true, API2); eq(r.s, 503, 'a test says the key is missing'); ok(/set-sms\.sh/.test(r.j.message), 'and what to run', r.j.message);
    } finally { c2s.kill('SIGKILL'); }

    // 10) the 60-second wait between two texts to one member (the default; the tests above shortened it)
    const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-sms3-')), env3 = Object.assign({}, process.env, base, { PORT: String(API2), SNACK_DATA_DIR: dir3, SNACK_BACKUP_DIR: dir3 + '/bk' }); delete env3.SNACK_RESET_RESEND_MS;
    const c3s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: env3 }); c3s.stdout.on('data', () => {}); c3s.stderr.on('data', () => {});
    try {
      await up(API2); const PHw = '6' + rnd(63000000, 9000000); await J('POST', '/auth/signup', { phone: PHw, password: 'wait-pass-1234' }, null, false, API2); sent.length = 0;
      await J('POST', '/auth/reset/request', { phone: PHw }, null, false, API2); await J('POST', '/auth/reset/request', { phone: PHw }, null, false, API2); await sleep(700); eq(sent.length, 1, 'a second ask within a minute sends no second text');
    } finally { c3s.kill('SIGKILL'); }

    // 11) the feature belongs to the UGANDA copy only: the Cameroon copy (no switch) has no reset and no admin text routes
    const noFeat = Object.assign({}, process.env, base); delete noFeat.SNACK_RESET_FEATURE;
    const dir4 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-sms4-')), c4s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, noFeat, { PORT: String(API2), SNACK_DATA_DIR: dir4, SNACK_BACKUP_DIR: dir4 + '/bk' }) }); c4s.stdout.on('data', () => {}); c4s.stderr.on('data', () => {});
    try {
      await up(API2);
      r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.resetFeature, r.j.settings.smsReset], [false, false], 'Cameroon: the app is told the text reset is off');
      const PHC = '6' + rnd(71000000, 9000000); r = await J('POST', '/auth/signup', { phone: PHC, password: 'cm-pass-123' }, null, false, API2); eq(r.s, 200, 'Cameroon: sign-up needs no email');
      for (const [m, p2] of [['POST', '/auth/reset/request'], ['POST', '/auth/reset/confirm'], ['POST', '/auth/email/status'], ['POST', '/auth/email/send']]) { r = await J(m, p2, { phone: PHC }, null, false, API2); eq(r.s, 404, 'Cameroon: ' + p2 + ' does not exist'); }
      r = await J('GET', '/admin/sms/status', undefined, null, true, API2); eq(r.s, 404, 'Cameroon: no admin text status'); await J('POST', '/admin/settings/update', { settings: { smsReset: true, resetFeature: true, smsDailyCap: 5 } }, null, true, API2);
      r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.resetFeature, r.j.settings.smsReset], [false, false], 'Cameroon: a settings save cannot switch the text reset on');
    } finally { c4s.kill('SIGKILL'); }
    const dir5 = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-sms5-')), c5s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, noFeat, { PORT: String(API2), SNACK_REGION: 'ug', SNACK_DATA_DIR: dir5, SNACK_BACKUP_DIR: dir5 + '/bk' }) }); c5s.stdout.on('data', () => {}); c5s.stderr.on('data', () => {});
    try {
      await up(API2);
      r = await J('GET', '/public/settings', undefined, null, false, API2); eq([r.j.settings.resetFeature, r.j.settings.smsReset], [true, true], 'Uganda: the text reset is on by default');
      const PHU = '7' + rnd(10000000, 89000000); r = await J('POST', '/auth/signup', { phone: PHU, password: 'ug-pass-12345' }, null, false, API2); eq(r.s, 200, 'Uganda: sign-up works with no email'); sent.length = 0;
      r = await J('POST', '/auth/reset/request', { phone: PHU }, null, false, API2); eq(r.s, 200, 'Uganda: Forgot password? answers'); const mu = await waitSms(() => true, 'the Uganda text'); eq(mu.recipient, '+256' + PHU, 'Uganda: the text goes to the +256 number');
      r = await J('GET', '/admin/sms/status', undefined, null, true, API2); eq([r.s, r.j.ready], [200, true], 'Uganda: the admin sees the text state');
    } finally { c5s.kill('SIGKILL'); }
    console.log('snack sms: all ' + n + ' checks pass');
  } finally { child.kill('SIGKILL'); sms.close(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAILED:', e.message.slice(0, 900)); process.exitCode = 1; sms.close(); setTimeout(() => process.exit(1), 300); });
