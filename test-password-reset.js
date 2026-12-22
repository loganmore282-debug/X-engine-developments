'use strict';
// THE OWNER'S PASSWORD RESET on the real server: the new password opens the login straight away, for two members with the SAME password, it survives a graceful restart AND a hard kill right after the reset,
// the old password stops working, the answer says which number to log in with, and "Check login" tells exactly what the server holds (and whether a typed password opens it).
//   node test-password-reset.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-pr-')), API = 7100 + Math.floor(Math.random() * 50), KEY = 'pr-admin-key-1234567890', base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child, out = ''; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); }, ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
const boot = async () => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'production', TAPDUEL_PHONE_SIGNUP: '1' /* the test makes its members with phone numbers; the live default refuses that */, TAPDUEL_REFERRAL_OPTIONAL: '1', TAPDUEL_HUMAN_CHECK: '0' }) }); child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; }); for (let i = 0; i < 200; i++) { try { if ((await fetch(base + '/health')).ok) return; } catch (_) {} await sleep(150); } throw new Error('server did not start'); };
const J = async (m, p, b, adm, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const login = async (ph, pw) => (await J('POST', '/auth/login', { phone: ph, password: pw, account: true })).s;
(async () => {
  await boot();
  const mk = async ph => { const r = await J('POST', '/auth/signup', { phone: ph, password: 'oldpass12' }); await J('POST', '/register', { pin: '123456', referralCode: '' }, false, r.j.token); return r.j.uid; };
  const A = await mk('+256742730382'), B = await mk('+256751000111');
  let r = await J('POST', '/admin/user/reset-password', { userId: A, newPassword: 'FAHAD8800' }, true);
  eq([r.s, r.j.verified, r.j.loginPhone, r.j.passwordLength], [200, true, '+256742730382', 9], 'the reset answer says it was checked, which number to log in with and the password length');
  eq((await J('POST', '/admin/user/reset-password', { userId: B, newPassword: 'FAHAD8800' }, true)).s, 200, 'the same password can be given to a second member');
  eq([await login('742730382', 'FAHAD8800'), await login('0751000111', 'FAHAD8800'), await login('+256742730382', 'oldpass12')], [200, 200, 401], 'both open with it (any way of typing the number), the old one does not');
  { const x = await J('POST', '/auth/login', { phone: '742730382', password: 'oldpass12', account: true }); eq([x.s, x.j.code], [401, 'OLD_PASSWORD'], 'the password from BEFORE the reset is recognised and the member is told it is the previous one (a browser that autofills the saved password)');
    const y = await J('POST', '/auth/login', { phone: '742730382', password: 'neverusedthis', account: true }); eq([y.s, y.j.code], [401, 'INVALID_CREDENTIAL'], 'a password that was never theirs is just incorrect'); eq(await login('742730382', 'FAHAD8800'), 200, 'and the new one still logs in (the wrong tries are cleared by it)'); }
  eq((await J('POST', '/admin/user/reset-password', { userId: A, newPassword: 'abc' }, true)).s, 400, 'a password under 6 characters is refused with a message');
  // Check login
  r = await J('POST', '/admin/user/check-login', { userId: A, password: 'FAHAD8800' }, true); eq([r.s, r.j.loginCount, r.j.logins[0].loginPhone, r.j.logins[0].passwordMatches, r.j.profilePhone], [200, 1, '+256742730382', true, '+256742730382'], 'Check login: one login, the right number, the password opens it');
  r = await J('POST', '/admin/user/check-login', { userId: A, password: 'fahad8800' }, true); eq(r.j.logins[0].passwordMatches, false, 'capitals count: the same letters in small letters do not open it');
  r = await J('POST', '/admin/user/check-login', { userId: A }, true); eq(r.j.logins[0].passwordMatches, null, 'without a password it only looks'); eq((await J('POST', '/admin/user/check-login', { userId: A })).s, 401, 'and needs the owner key');
  // restart, graceful then hard
  child.kill('SIGTERM'); await sleep(1500); await boot();
  eq([await login('742730382', 'FAHAD8800'), await login('0751000111', 'FAHAD8800')], [200, 200], 'after a normal restart both still open');
  eq((await J('POST', '/admin/user/reset-password', { userId: A, newPassword: 'Newpass77' }, true)).s, 200, 'reset again');
  child.kill('SIGKILL'); await sleep(800); await boot();
  eq([await login('742730382', 'Newpass77'), await login('742730382', 'FAHAD8800')], [200, 401], 'after the server is killed right after a reset, the new password is still there');
  child.kill('SIGKILL'); console.log('PASS: password reset (' + n + ' checks)'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-1200)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
