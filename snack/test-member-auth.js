'use strict';
// Member login without Firebase: signup, login, lockout, sessions, password
// change/reset. The REAL route source is extracted from server.js and run
// against an in-memory database.
const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto');
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };
const sessionPolicy = require('./session-policy');
const hashSrc = cut('function scryptHash(password) {', 'const _loginFails = new Map();');
const lockSrc = cut('function withLock(key, fn) {', 'const _userBeingDeleted');
const authSrc = cut('async function _decodeAuth(req) {', 'function paymentAmount(value) {');
const loginSrc = cut('const LOGIN_MAX_FAILS = 6;', "app.post('/auth/session/activity'");
const helpSrc = cut('const _pwEdge', 'function cleanPhone(raw, region)');

const DEL = { __del: 1 };
const warnings = [];
function makeEnv() {
  const store = { authAccounts: new Map(), memberSessions: new Map(), users: new Map() };
  const clone = v => structuredClone(v);
  const put = (col, id, d) => { const o = { ...d }; for (const k of Object.keys(o)) if (o[k] && o[k].__del) delete o[k]; store[col].set(id, o); };
  const docRef = (col, id) => ({ id, ref: null,
    get: async () => ({ id, exists: store[col].has(id), data: () => clone(store[col].get(id)), ref: docRef(col, id) }),
    set: async d => put(col, id, clone(d)),
    createIfAbsent: async d => { if (store[col].has(id)) return false; put(col, id, clone(d)); return true; },
    update: async d => { if (!store[col].has(id)) throw new Error('NOT_FOUND'); const o = { ...store[col].get(id), ...clone(d) }; for (const k of Object.keys(o)) if (o[k] && o[k].__del) delete o[k]; store[col].set(id, o); },
    delete: async () => { store[col].delete(id); },
    updateIf: async (f, d) => { const r = store[col].get(id); if (!r || r.revoked || +r.expiresAt <= +f.expiresAt.$gt || +r.lastActiveAt <= +f.lastActiveAt.$gt) return false; Object.assign(r, d); return true; },
  });
  const db = { collection: col => ({ doc: id => docRef(col, id),
    where: (f, o, v) => ({ limit() { return this; }, get: async () => { const rows = [...store[col]].filter(([, r]) => r[f] === v);
      return { empty: !rows.length, docs: rows.map(([id, r]) => ({ id, data: () => clone(r), ref: docRef(col, id) })) }; } }) }) };
  const handlers = {}; const app = { use() {}, post: (p, ...a) => { handlers[p] = a[a.length - 1]; }, get: (p, ...a) => { handlers[p] = a[a.length - 1]; } };
  const captcha = { verify: (id, code) => id === 'cid' && code === '1234', issue: () => ({ id: 'cid', image: 'data:image/svg+xml;base64,AA==', code: '1234' }) };
  const lim = () => (q, s, n) => n();
  let failStore = false;
  const dbProxy = new Proxy(db, { get: (t, k) => k === 'collection' ? col => { if (failStore && col === 'memberSessions') throw new Error('mongo down'); return t.collection(col); } : t[k] });
  const fn = new Function('textOf', 'passwordOf', 'memberLoginIpGuard', 'app', 'db', 'crypto', 'sessionPolicy', 'FieldValue', 'cleanPhone', 'badPhoneMessage', 'tsMillis', 'rateLimit', 'console', 'captcha', 'passwordVault',
    'const _lockTails = new Map();\nconst getSettings = async () => ({ signupOtp: globalThis.__capOn === true, emailRequired: false });\nconst noteMemberIp = () => {};   /* the multi-account guard has its own test */\nconst EMAIL_FEATURE = false, mailer = { validAddr: () => true };   /* the email feature has its own tests */\n' + helpSrc + '\n' + hashSrc.replace("const _loginFails", "") + '\n' + lockSrc + '\n' + authSrc + '\n' + loginSrc + '\nreturn { _decodeAuth, verifyAuth, verifyAuthWithEmail, setMemberPassword, deleteMemberLogin, findAccountByUid };')
    (v => typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''), v => typeof v === 'string' ? v : '', { locked: () => false, fail() {}, clear() {} }, app, dbProxy, crypto, sessionPolicy, { serverTimestamp: () => new Date(), delete: () => DEL }, p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 9 ? d : ''; }, () => 'bad phone',
      v => v instanceof Date ? v.getTime() : Number(v) || 0, lim, { error() {}, warn: (...m) => warnings.push(m.join(' ')) }, captcha, require('./password-vault'));
  const call = async (path, body, headers = {}) => { if (path === '/auth/signup' && body && !('otpId' in body)) body = Object.assign({ otpId: 'cid', otp: '1234' }, body);
    const res = { code: 200, body: null, set() { return this; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handlers[path]({ body, headers, path, ip: '1.1.1.1' }, res); return res; };
  return { store, call, fn, setFail: v => { failStore = v; } };
}
const bearer = t => ({ authorization: 'Bearer ' + t });

(async () => {
  let E = makeEnv();
  // ── signup ──
  let r = await E.call('/auth/signup', { phone: '670000001', password: 'abcdef7391xy' });
  ok(r.code === 200 && r.body.token && r.body.uid && r.body.expiresAt > Date.now(), 'signup returns a session');
  const acct = [...E.store.authAccounts.values()][0];
  ok(acct.passwordHash.includes(':') && !JSON.stringify(acct).includes('abcdef7391xy'), 'the password is stored hashed, never in clear');
  ok(!JSON.stringify([...E.store.memberSessions]).includes(r.body.token), 'the token is not stored, only its hash');
  r = await E.call('/auth/signup', { phone: '670000001', password: 'other1other1' }); ok(r.code === 409 && r.body.code === 'PHONE_IN_USE', 'second signup for the same phone is refused');
  r = await E.call('/auth/signup', { phone: '670000009', password: '123' }); eq([r.code, r.body.code], [400, 'WEAK_PASSWORD']);
  r = await E.call('/auth/signup', { phone: '670000009', password: 'five5' }); eq([r.code, r.body.code], [400, 'WEAK_PASSWORD'], 'five characters are refused (minimum is 6)'); eq(r.body.message, 'The password must be at least 6 characters.');
  r = await E.call('/auth/signup', { phone: '670000019', password: 'six6xy' }); eq(r.code, 200, 'six characters are accepted');
  for (const [i, easy] of ['123456', 'password', 'qwerty', '111111', '670000001'].entries()) { const rr = await E.call('/auth/signup', { phone: '6700001' + String(20 + i), password: easy }); ok(rr.code === 200, 'any password of 6 or more is accepted, even a common one: ' + easy); }
  // the captcha (only when the setting `signupOtp` is on; Snack's Create Account has none): asked first, wrong or missing answers are refused and never create an account
  globalThis.__capOn = true;
  r = await E.call('/auth/signup', { phone: '670000031', password: 'secret1secret1', otpId: 'cid', otp: '' }); eq([r.code, r.body.code], [400, 'OTP_REQUIRED']);
  r = await E.call('/auth/signup', { phone: '670000031', password: 'secret1secret1', otpId: 'cid', otp: '9999' }); eq([r.code, r.body.code], [400, 'BAD_OTP']);
  r = await E.call('/auth/signup', { phone: '670000031', password: 'secret1secret1', otpId: 'zzz', otp: '1234' }); eq([r.code, r.body.code], [400, 'BAD_OTP']);
  r = await E.call('/auth/signup', { phone: '670000031', password: 'secret1secret1', otpId: { $ne: 1 }, otp: { $ne: 1 } }); eq([r.code, r.body.code], [400, 'OTP_REQUIRED']);
  ok(![...E.store.authAccounts].some(([, a]) => a.phone && String(a.phone).endsWith('770000031')), 'a failed captcha creates no account');
  globalThis.__capOn = false;
  { const plain = await E.call('/auth/signup', { phone: '670000041', password: 'secret1secret1', otpId: 'zzz', otp: '' }); eq(plain.code, 200, 'with the setting off, no captcha is asked for'); }
  r = await E.call('/auth/captcha', {}); ok(r.body.status === 'success' && r.body.id && /^data:image\/svg\+xml/.test(r.body.image), 'GET /auth/captcha hands out a picture');
  r = await E.call('/auth/signup', { phone: '670000009', password: 'ten1234567' }); eq(r.code, 200, 'ten characters are accepted');
  r = await E.call('/auth/signup', { phone: '670000009', password: 'x'.repeat(129) }); eq(r.code, 400, 'over-long password');
  for (const odd of [{ $gt: '' }, ['abcdefghijk1'], 1234567890123, true]) { r = await E.call('/auth/signup', { phone: '670000009', password: odd }); eq(r.code, 400, 'a password that is not text is refused: ' + JSON.stringify(odd)); }
  r = await E.call('/auth/signup', { phone: ['670000009'], password: 'ten1234567' }); eq(r.code, 400, 'a phone sent as a list is refused');
  r = await E.call('/auth/signup', { phone: 'abc', password: 'abcdef7391xy' }); eq([r.code, r.body.code], [400, 'INVALID_PHONE']);
  const race = await Promise.all([1, 2, 3, 4, 5].map(i => E.call('/auth/signup', { phone: '670000002', password: 'pwpwpw' + i + 'xxx' })));
  eq(race.filter(x => x.code === 200).length, 1, 'five simultaneous signups for one phone create exactly one account'); eq(race.filter(x => x.code === 409).length, 4);
  // ── login ──
  r = await E.call('/auth/login', { phone: '670000001', password: 'abcdef7391xy' });
  ok(r.code === 200 && r.body.uid === acct.uid, 'login with the right password'); const good = r.body;
  // A password with a stray space, a line break or an invisible character at an end (pasted from WhatsApp) still signs in; a really
  // wrong one does not, and the failure is logged with its reason and only the last three digits of the number.
  for (const decorated of [' abcdef7391xy', 'abcdef7391xy ', 'abcdef7391xy\n', '\u200babcdef7391xy\u00a0']) {
    r = await E.call('/auth/login', { phone: '670000001', password: decorated });
    ok(r.code === 200 && r.body.uid === acct.uid, 'login with the right password plus a stray character at an end: ' + JSON.stringify(decorated));
  }
  ok(warnings.some(w => /Login ok after tidying the password/.test(w) && /\*\*\*001/.test(w) && !/abcdef/.test(w)), 'the tidied sign-in is logged without the password');
  warnings.length = 0;
  r = await E.call('/auth/login', { phone: '670000001', password: 'abcdef7391xz ' });
  ok(r.code === 401 && warnings.some(w => /Login failed \(wrong password\)/.test(w) && /space at an end/.test(w) && !/abcdef/.test(w)), 'a wrong password is still refused, and logged with its reason but never its text');
  r = await E.call('/auth/login', { phone: '670009999', password: 'whatever12345' });
  ok(r.code === 401 && warnings.some(w => /no account for this number/.test(w) && /\*\*\*999/.test(w)), 'an unknown number is logged as such');
  const wrong = await E.call('/auth/login', { phone: '670000001', password: 'nope123' });
  const unknown = await E.call('/auth/login', { phone: '670009999', password: 'nope123' });
  eq([wrong.code, wrong.body.code, wrong.body.message], [unknown.code, unknown.body.code, unknown.body.message], 'a wrong password and an unknown phone are indistinguishable');
  eq(wrong.code, 401);
  // lockout: 6 wrong -> locked, even the right password is refused during it
  E = makeEnv(); await E.call('/auth/signup', { phone: '670000003', password: 'abcdef7391xy' });
  for (let i = 0; i < 5; i++) { r = await E.call('/auth/login', { phone: '670000003', password: 'bad' + i + 'xx' }); eq(r.code, 401); }
  r = await E.call('/auth/login', { phone: '670000003', password: 'abcdef7391xy' }); eq(r.code, 200, 'five wrong attempts do not lock a member who then gets it right');
  for (let i = 0; i < 5; i++) await E.call('/auth/login', { phone: '670000003', password: 'bad' + i + 'xx' });
  r = await E.call('/auth/login', { phone: '670000003', password: 'bad6xxx' }); eq(r.code, 401, 'sixth consecutive wrong attempt (the success reset the count)');
  r = await E.call('/auth/login', { phone: '670000003', password: 'abcdef7391xy' }); ok(r.code === 429 && r.body.code === 'TOO_MANY_ATTEMPTS' && r.body.retryAfterSec > 0, 'locked: even the right password is refused: ' + r.code);
  const a3 = [...E.store.authAccounts.values()][0]; ok(!JSON.stringify(a3).includes('"abcdef7391xy"'), 'no plain password anywhere');
  a3.lockedUntil = new Date(Date.now() - 1000); E.store.authAccounts.set([...E.store.authAccounts.keys()][0], a3);
  r = await E.call('/auth/login', { phone: '670000003', password: 'abcdef7391xy' }); eq(r.code, 200, 'works again once the lock has passed');
  // ── sessions through the request check ──
  const req = t => ({ headers: bearer(t), path: '/account' });
  let d = await E.fn.verifyAuthWithEmail(req(r.body.token)); ok(d && d.uid && d.phone === '670000003', 'a valid token resolves to the member and the account phone');
  eq(await E.fn.verifyAuth({ headers: {}, path: '/account' }), null, 'no token');
  eq(await E.fn.verifyAuth({ headers: bearer('x'.repeat(43)), path: '/account' }), null, 'unknown token');
  eq(await E.fn.verifyAuth({ headers: { authorization: 'Basic abc' }, path: '/account' }), null, 'wrong scheme');
  const rq = { headers: bearer(r.body.token), path: '/account' }; await E.fn.verifyAuth(rq); await E.fn.verifyAuth(rq); eq(typeof rq._authDecoded, 'object', 'the answer is remembered on the request');
  E.setFail(true); const rq2 = { headers: bearer(r.body.token), path: '/account' };
  eq(await E.fn.verifyAuth(rq2), null, 'session store down: not authenticated...'); eq(rq2._authTransient, true, '...but flagged so the app is told "try again", not "logged out"'); E.setFail(false);
  // ── logout (revoke) ──
  await E.store.memberSessions.get(sessionPolicy.tokenKey(r.body.token)); await E.call('/auth/session/activity', {}, bearer(r.body.token)).catch(() => {});
  // ── password change ──
  E = makeEnv(); const s1 = (await E.call('/auth/signup', { phone: '670000004', password: 'oldpass1234' })).body;
  const s2 = (await E.call('/auth/login', { phone: '670000004', password: 'oldpass1234' })).body;
  r = await E.call('/auth/password/change', { oldPassword: 'WRONG', newPassword: 'newpass1234' }, bearer(s1.token)); eq([r.code, r.body.code], [401, 'INVALID_CREDENTIAL']);
  r = await E.call('/auth/password/change', { oldPassword: 'oldpass1234', newPassword: '12' }, bearer(s1.token)); eq(r.code, 400, 'weak new password');
  r = await E.call('/auth/password/change', { oldPassword: 'oldpass1234', newPassword: 'newpass1234' }, {}); eq(r.code, 401, 'needs a session');
  r = await E.call('/auth/password/change', { oldPassword: 'oldpass1234', newPassword: 'newpass1234' }, bearer(s1.token)); eq(r.code, 200);
  eq(await E.fn.verifyAuth(req(s1.token)), null, 'the session that changed it ends too: the member signs in again with the new password');
  eq(await E.fn.verifyAuth(req(s2.token)), null, 'every other session of the member is ended');
  eq((await E.call('/auth/login', { phone: '670000004', password: 'oldpass1234' })).code, 401, 'the old password no longer works');
  eq((await E.call('/auth/login', { phone: '670000004', password: 'newpass1234' })).code, 200, 'the new one does');
  // ── reset / owner reset / delete ──
  const s3 = (await E.call('/auth/login', { phone: '670000004', password: 'newpass1234' })).body;
  await E.fn.setMemberPassword(s3.uid, 'resetpw1234');
  eq(await E.fn.verifyAuth(req(s3.token)), null, 'a reset ends all sessions');
  eq((await E.call('/auth/login', { phone: '670000004', password: 'resetpw1234' })).code, 200);
  let threw = null; try { await E.fn.setMemberPassword('nobody', 'abcdef7391xy') } catch (e) { threw = e.code; } eq(threw, 'NO_ACCOUNT', 'resetting a member with no login is an error');
  const s4 = (await E.call('/auth/login', { phone: '670000004', password: 'resetpw1234' })).body;
  await E.fn.deleteMemberLogin(s4.uid);
  eq(await E.fn.verifyAuth(req(s4.token)), null, 'a deleted member\'s session is dead'); eq((await E.call('/auth/login', { phone: '670000004', password: 'resetpw1234' })).code, 401, 'and cannot log in');
  r = await E.call('/auth/signup', { phone: '670000004', password: 'again123456' }); eq(r.code, 200, 'once a member is deleted their phone is free to sign up again');
  // ── the app's sign-in module (index.html) against these same routes ──
  {
    const { JSDOM } = require('jsdom');
    const html = fs.readFileSync(__dirname + '/user-src/index.html', 'utf8');
    const shim = html.match(/<script type="module">\s*\/\/ Snack's own sign-in[\s\S]*?<\/script>/)[0].replace(/^<script type="module">/, '').replace(/<\/script>$/, '');
    E = makeEnv();
    const boot = (storage) => {
      const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://app.example/', runScripts: 'outside-only' }); const w = dom.window;
      if (storage) for (const [k, v] of Object.entries(storage)) w.sessionStorage.setItem(k, v);
      w.events = []; w.addEventListener('snow-auth', e => w.events.push(e.detail));
      w.fetch = async (url, opts) => { const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/^\/k7x2(?=\/)/, ''); if (w.netDown) throw new Error('offline');
        const r = await E.call(path, JSON.parse(opts.body), Object.fromEntries(Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v]))); return { ok: r.code >= 200 && r.code < 300, status: r.code, json: async () => r.body }; };
      w.eval(shim); return w;
    };
    const rej = async p => { try { await p; return null; } catch (e) { return e.code; } };
    let w = boot();
    eq(w.events.length, 1); eq(w.events[0], null, 'startup with no session announces "signed out" once');
    const email = '670000007@snack-platform.com';
    const created = await w.fbCreateUser(email, 'abcdef7391xy');
    ok(created.user.uid && w.events.length === 2 && w.events[1].uid === created.user.uid, 'sign-up announces the new user');
    eq(w.fbAuth.currentUser.email, email, 'the user carries the address the app signed in with');
    const tok = await w.fbAuth.currentUser.getIdToken(); ok(tok && tok.length > 40, 'a token to send as Authorization: Bearer');
    ok(await E.fn.verifyAuth({ headers: bearer(tok), path: '/account' }), 'and the server accepts it');
    const tr = await w.fbAuth.currentUser.getIdTokenResult(); ok(Math.abs(tr.claims.auth_time - Date.now() / 1000) < 5, 'auth_time claim present (the app starts its idle timer from it)');
    eq(await rej(w.fbCreateUser(email, 'abcdef7391xy')), 'auth/email-already-in-use', 'duplicate sign-up uses the code the app already handles');
    eq(await rej(w.fbCreateUser('670000008@snack-platform.com', '123')), 'auth/weak-password');
    // restore after a reload in the same tab
    const saved = { snack_auth_session: w.sessionStorage.getItem('snack_auth_session') };
    ok(saved.snack_auth_session, 'session kept in sessionStorage (ends with the tab)');
    let w2 = boot(saved); ok(w2.events[0] && w2.events[0].uid === created.user.uid, 'a reload in the same tab restores the signed-in user');
    // sign out
    await w.fbSignOut(); eq(w.events[w.events.length - 1], null, 'sign-out announces null'); eq(w.sessionStorage.getItem('snack_auth_session'), null, 'and clears the stored session');
    // expired / junk stored sessions are not "signed in"
    eq(boot({ snack_auth_session: JSON.stringify({ token: 'x'.repeat(40), uid: 'u', authTime: 1, expiresAt: Date.now() - 1000 }) }).events[0], null, 'an expired stored session is ignored');
    eq(boot({ snack_auth_session: 'not json' }).events[0], null, 'junk in storage is ignored');
    // sign in, errors, lockout
    w = boot();
    const signed = await w.fbSignIn(email, 'abcdef7391xy'); ok(signed.user.uid === created.user.uid, 'sign-in works');
    await w.fbSignOut();
    eq(await rej(w.fbSignIn(email, 'wrong1')), 'auth/invalid-credential');
    eq(await rej(w.fbSignIn('670000099@snack-platform.com', 'wrong1')), 'auth/invalid-credential', 'unknown number: same code');
    w.netDown = true; eq(await rej(w.fbSignIn(email, 'abcdef7391xy')), 'auth/network-request-failed', 'offline'); w.netDown = false;
    for (let i = 0; i < 6; i++) await rej(w.fbSignIn(email, 'wrong' + i));
    eq(await rej(w.fbSignIn(email, 'abcdef7391xy')), 'auth/too-many-requests', 'locked out: the app shows its "too many attempts" message');
    // change password through the module
    E = makeEnv(); w = boot(); await w.fbCreateUser('670000010@snack-platform.com', 'oldpass1234');
    eq(await rej(w.fbChangePassword('x', 'WRONG', 'newpass1234')), 'auth/invalid-credential', 'wrong current password');
    await w.fbChangePassword('x', 'oldpass1234', 'newpass1234'); await w.fbSignOut();
    eq(await rej(w.fbSignIn('670000010@snack-platform.com', 'oldpass1234')), 'auth/invalid-credential'); await w.fbSignIn('670000010@snack-platform.com', 'newpass1234');
    await w.fbSignOut(); let thrown = null; try { await w.fbChangePassword('x', 'a', 'bbbbbb'); } catch (e) { thrown = e.message; } eq(thrown, 'not-signed-in', 'changing a password needs a session')
    ok(!/gstatic\.com\/firebasejs|firebase-app\.js|firebaseConfig/.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'the page loads no Firebase script and carries no Firebase config');
  }
  // ── the REAL cleanPhone: every way the app can spell one number is one account ──
  {
    const phoneSrc = cut('const SNACK_REGIONS = {', 'function currentRegionKey()') + 'function currentRegionKey(){}\n' + cut('function localDigits(raw, region) {', '// Synthetic login email') + cut('function cleanPhone(raw, region) {', '// The two shapes a number may be typed in');
    const was = process.env.SNACK_REGION;
    { const cm = new Function('process', phoneSrc + '\nreturn cleanPhone;')(process);   // Snack's country: Cameroon, +237 then 9 digits starting with 6 (no trunk 0)
      eq(cm('611234567'), '+237611234567', 'Cameroon: the plain local number'); eq(cm('0611234567'), '+237611234567', 'a typed leading 0 is a trunk zero and is dropped');
      eq(cm('237611234567'), '+237611234567', 'Cameroon: international form'); eq(cm('+237 6 11 23 45 67'), '+237611234567', 'Cameroon: spaced international form');
      eq(cm('+237 611 234 567'), '+237611234567', 'Cameroon: grouped by three');
      eq(cm('12345'), null, 'junk is not a number'); eq(cm('61123456789'), null, 'too long is not a number'); eq(cm('61123456'), null, 'eight digits is too short'); eq(cm('711234567'), null, 'a number that does not start with 6 is refused'); }
    const real = new Function('process', phoneSrc + '\nreturn cleanPhone;')(process);
    const forms = ['671234567', '237671234567', '+237671234567', '0671234567'];
    eq(new Set(forms.map(x => real(x))).size, 1, 'the national, international and bare forms are one number: ' + forms.map(x => real(x)).join(' '));
    eq(real('12345'), null, 'junk is not a number'); eq(real(''), null);
    eq(real('671234567; drop'), null, 'text around a number makes it not a number');
    eq(real('(+237) 6-71-23.45 67'), '+237671234567', 'spaces, dashes, dots, brackets and a leading + are still fine');
    if (was === undefined) delete process.env.SNACK_REGION; else process.env.SNACK_REGION = was;
  }
  // wiring
  ok(!/admin\.auth\(\)/.test(src), 'no Firebase Auth call is left in the server');
  ok(/pushAdminReady/.test(src) && !/process\.exit\(1\);\s*\}\s*try \{\s*admin\.initializeApp/.test(src), 'Firebase is optional (push only)');
  console.log(`PASS: member login without Firebase (${checks} checks)`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
