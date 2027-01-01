/* CHRONOVA'S OWN SIGN-IN ON THE VPS (localauth.js wired into server.js)
   The real server on a fresh VPS database, with NO Firebase keys: members sign up and in with their phone + password, which live on this server.
   Proves: sign-up rules, one account per phone, a wrong password and an unknown phone look the same, the lock after repeated failures, sessions
   (kept across a restart, ended by logout, by a password change, by the owner's reset, and when they expire), the owner's reset and delete buttons,
   and the move-over of members who signed up under the old Firebase sign-in: their password is checked ONCE against Firebase (a local stand-in
   for Google here) and then lives on this server under the SAME user id; Firebase is never asked again.

   Run:  node test-vps-auth.js        (exits 0 = all green) */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
if (process.argv[2] === 'server') { require('./server.js'); return; }

const PORT = 3994, FAKE = 3995, BASE = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'chronova-auth-'));
const DATA = path.join(TMP, 'data'), BAK = path.join(TMP, 'bak');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 300) : '')); } }

// a stand-in for Google's sign-in: knows the members who signed up under the old Firebase sign-in
const FB_MEMBERS = {};   // email -> { password, localId }
let fbAsked = 0, fbServer = null;
function startFake() {
  return new Promise(res => { fbServer = http.createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => { fbAsked++; let j = {}; try { j = JSON.parse(b); } catch (_) {}
    const m = FB_MEMBERS[j.email]; s.setHeader('content-type', 'application/json');
    if (m && m.password === j.password) s.end(JSON.stringify({ localId: m.localId, email: j.email })); else s.end(JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } })); }); }).listen(FAKE, '127.0.0.1', res); });
}
let child = null, logs = '';
function start(extra) {
  logs = '';
  const e = Object.assign({}, process.env, { ADMIN_KEY: 'test-admin-key', PORT: String(PORT), BIND_HOST: '127.0.0.1', DEPLOY_WEBHOOK_SECRET: 'x', CHRONOVA_DATA_DIR: DATA, CHRONOVA_BACKUP_DIR: BAK,
    FIREBASE_API_KEY: 'fake-web-key', FIREBASE_AUTH_BASE: 'http://127.0.0.1:' + FAKE + '/v1', DEPLOY_GIT_DIR: path.join(TMP, 'nogit'), DEPLOY_APP_DIR: path.join(TMP, 'nogit') }, extra || {});
  delete e.MONGODB_URI; delete e.FIREBASE_SERVICE_ACCOUNT; delete e.AUTH_MODE;
  child = spawn(process.execPath, [__filename, 'server'], { cwd: __dirname, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', d => { logs += d; }); child.stderr.on('data', d => { logs += d; });
}
async function up() { for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) return true; } catch (_) {} await sleep(250); } return false; }
const stopServer = () => new Promise(r => { if (!child || child.exitCode !== null) return r(); child.once('exit', () => r()); child.kill('SIGTERM'); setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, 12000).unref(); });
async function post(p, body, token, extraHeaders) {
  const h = Object.assign({ 'content-type': 'application/json' }, extraHeaders || {}); if (token) h.authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, { method: 'POST', headers: h, body: JSON.stringify(body || {}) }); let j = {}; try { j = await r.json(); } catch (_) {} j._http = r.status; return j;
}
const AD = { adminKey: 'test-admin-key' };
const phoneOk = async (phone, pw) => (await post('/auth/login', { phone, password: pw }));

(async () => {
  process.env.CHRONOVA_DATA_DIR = DATA; process.env.CHRONOVA_BACKUP_DIR = BAK;
  require('./dbengine').initFresh('chronova', {});
  await startFake(); start(); 
  check('the server comes up with no Firebase service account saved', await up(), logs.slice(-300));
  check('the log says sign-in is Chronova\'s own and push is off', /Sign-in: Chronova's own accounts/.test(logs) && /Push notifications are off/.test(logs), logs.slice(0, 400));

  console.log('\n── 1. Signing up');
  let r = await post('/auth/register', { phone: '771000001', password: '123' });
  check('a password under 6 characters is refused', r.status === 'error' && /at least 6/.test(r.message), r);
  r = await post('/auth/register', { phone: '12', password: 'secret12' });
  check('a phone number that is not a phone number is refused', r.status === 'error', r);
  const reg = await post('/auth/register', { phone: '771000001', password: 'secret12' });
  check('a good sign-up returns a session token that starts lt_<user id>.', reg.status === 'success' && new RegExp('^lt_' + reg.uid + '\\.').test(reg.customToken || ''), reg);
  r = await post('/auth/register', { phone: '771000001', password: 'another1' });
  check('the same phone cannot sign up twice', r.status === 'error' && /already registered/.test(r.message), r);
  const par = await Promise.all(Array.from({ length: 6 }, () => post('/auth/register', { phone: '771000009', password: 'secret12' })));
  check('six sign-ups for one phone at the same instant leave exactly one account', par.filter(x => x.status === 'success').length === 1, par.map(x => x.status + ':' + (x.message || '')));
  const prof = await post('/account/create-profile', { username: 'amina', phone: '0771000001' }, reg.customToken);
  check('the session token works for the app\'s calls (create profile)', prof.status === 'success', prof);
  const ckEmpty = await post('/auth/check-referral', { referralCode: '' }), ckBlank = await post('/auth/check-referral', {}), ckBad = await post('/auth/check-referral', { referralCode: 'NOSUCHCODE' }), ckOk = await post('/auth/check-referral', { referralCode: 'amina' });
  check('the invitation code is required: an empty or missing code is refused with "Invitation code is required"', ckEmpty.valid === false && ckBlank.valid === false && ckEmpty.reason === 'Invitation code is required', [ckEmpty, ckBlank]);
  check('a code that belongs to nobody is refused, a real one is accepted', ckBad.valid === false && /does not exist/.test(ckBad.reason) && ckOk.valid === true, [ckBad, ckOk]);
  const noTok = await post('/account/create-profile', { phone: '0771000099' });
  check('with no token the same call is refused', noTok._http === 401, noTok);

  console.log('\n── 2. Signing in');
  let li = await phoneOk('771000001', 'secret12');
  check('the right password signs in and gives the same user id', li.status === 'success' && li.uid === reg.uid, li);
  const wrong = await phoneOk('771000001', 'wrong-pass');
  const unknown = await phoneOk('771999999', 'whatever1');
  check('a wrong password and an unknown phone get the very same message', wrong.status === 'error' && wrong.message === 'Incorrect phone or password' && unknown.message === wrong.message, [wrong, unknown]);
  const tokens = [li.customToken];
  r = await post('/local/session', {}, tokens[0]); check('/local/session says the session is good', r.status === 'success' && r.uid === reg.uid, r);
  r = await post('/local/session', {}); check('/local/session without a token is 401', r._http === 401, r);
  r = await post('/local/session', {}, tokens[0].slice(0, -3) + 'abc'); check('a token with its last letters changed is 401', r._http === 401, r);
  r = await post('/local/session', {}, 'lt_' + reg.uid + '.' + 'x'.repeat(43)); check('a made-up token for a real user id is 401', r._http === 401, r);
  await post('/local/logout', {}, tokens[0]);
  r = await post('/local/session', {}, tokens[0]); check('after sign-out that token is dead', r._http === 401, r);

  console.log('\n── 3. Too many wrong passwords lock the phone for a while');
  await post('/auth/register', { phone: '771000002', password: 'secret12' });
  for (let i = 0; i < 8; i++) await phoneOk('771000002', 'wrong-pass-' + i);
  r = await phoneOk('771000002', 'secret12');
  check('after 8 wrong tries even the right password is refused with a "try again in 15 minutes"', r.status === 'error' && /15 minutes/.test(r.message), r);
  r = await phoneOk('771000001', 'secret12'); check('another member is not affected', r.status === 'success', r);

  console.log('\n── 4. Changing the password');
  const a = await phoneOk('771000001', 'secret12'), b = await phoneOk('771000001', 'secret12');
  r = await post('/local/check-password', { password: 'nope' }, a.customToken); check('check-password says no to a wrong password', r.status === 'success' && r.ok === false, r);
  r = await post('/local/check-password', { password: 'secret12' }, a.customToken); check('and yes to the right one', r.ok === true, r);
  r = await post('/local/change-password', { current: 'nope', password: 'brandnew1' }, a.customToken); check('a wrong current password changes nothing', r.status === 'error' && /incorrect/i.test(r.message), r);
  r = await post('/local/change-password', { current: 'secret12', password: '123' }, a.customToken); check('a new password under 6 characters is refused', r.status === 'error', r);
  r = await post('/local/change-password', { current: 'secret12', password: 'brandnew1' }, a.customToken); check('the right current password changes it', r.status === 'success', r);
  check('the session that changed it stays signed in', (await post('/local/session', {}, a.customToken)).status === 'success');
  check('every other session of that member is signed out', (await post('/local/session', {}, b.customToken))._http === 401);
  check('the old password no longer works', (await phoneOk('771000001', 'secret12')).status === 'error');
  check('the new password works', (await phoneOk('771000001', 'brandnew1')).status === 'success');

  console.log('\n── 5. The owner\'s buttons');
  const tok1 = (await phoneOk('771000001', 'brandnew1')).customToken;
  r = await post('/admin/user/reset-password', { ...AD, userId: reg.uid, newPassword: '123' }); check('reset: a short password is refused', r._http === 400, r);
  r = await post('/admin/user/reset-password', { ...AD, userId: reg.uid, newPassword: 'ownerset9' }); check('reset: the owner sets a new password', r.status === 'success', r);
  check('reset: the member\'s open sessions are ended', (await post('/local/session', {}, tok1))._http === 401);
  check('reset: the new password works at once', (await phoneOk('771000001', 'ownerset9')).status === 'success');
  r = await post('/admin/user/reset-password', { ...AD, userId: 'no-such-user', newPassword: 'ownerset9' }); check('reset: an unknown member is a 404', r._http === 404, r);
  const tokDel = (await phoneOk('771000001', 'ownerset9')).customToken;
  r = await post('/admin/user/delete', { ...AD, userId: reg.uid, confirm: 'DELETE' }); check('delete: the owner deletes the member', r.status === 'success', r);
  check('delete: their sign-in is gone', (await phoneOk('771000001', 'ownerset9')).status === 'error' && (await post('/local/session', {}, tokDel))._http === 401);
  const again = await post('/auth/register', { phone: '771000001', password: 'secret12' });
  check('delete: the phone number is free to sign up again, with a new user id', again.status === 'success' && again.uid !== reg.uid, again);

  console.log('\n── 6. Members who signed up under the old Firebase sign-in');
  // three members the old way: a profile on this server, an account only in "Firebase"
  const old = {};
  for (const [label, phone] of [['ann', '771100001'], ['ben', '771100002'], ['cy', '771100003']]) {
    const x = await post('/auth/register', { phone, password: 'tmp-pass-1' });
    await post('/account/create-profile', { username: label, phone: '0' + phone }, x.customToken);
    old[label] = { phone, uid: x.uid }; FB_MEMBERS[phone + '@chronova-app.com'] = { password: 'oldsecret-' + label, localId: x.uid };
  }
  await stopServer();
  // what a copy from MongoDB looks like: the member records are there, the sign-in records are not
  const { openStore } = require('./localstore');
  const st = await openStore({ dir: DATA, backupDir: BAK, keepBackups: 2, log: { log() {}, warn() {}, error() {} } });
  for (const k of Object.keys(old)) { await st.collection('authAccounts').deleteOne({ _id: old[k].uid }); }
  check('(setup) the three old-style members have no sign-in record here', (await st.collection('authAccounts').findOne({ phone: '771100001' })) === null);
  // an expired session
  const exp = await phoneOkOffline(st, again.uid); await st.close();
  start(); check('the server restarts on the same database', await up(), logs.slice(-200));
  check('a session made before the restart still works', (await post('/local/session', {}, again.customToken)).status === 'success');
  check('a session whose time has run out does not', (await post('/local/session', {}, exp))._http === 401);

  r = await phoneOk(old.ann.phone, 'tmp-pass-1');
  check('a member with no sign-in record and a wrong password is refused', r.status === 'error', r);
  const asked0 = fbAsked;
  r = await phoneOk(old.ann.phone, 'oldsecret-ann');
  check('with the password they used before, the first sign-in works and keeps their user id', r.status === 'success' && r.uid === old.ann.uid, r);
  check('Firebase (the stand-in) was asked exactly once for it', fbAsked === asked0 + 1, fbAsked - asked0);
  await new Promise(res => fbServer.close(res)); fbServer.closeAllConnections && fbServer.closeAllConnections();
  r = await phoneOk(old.ann.phone, 'oldsecret-ann');
  check('the second sign-in works with Firebase switched OFF: the password now lives here', r.status === 'success' && r.uid === old.ann.uid, r);
  check('and Firebase was not asked again', fbAsked === asked0 + 1, fbAsked - asked0);
  r = await post('/auth/register', { phone: old.ben.phone, password: 'secret12' });
  check('an old-style member who has not signed in yet cannot be signed up again under their phone', r.status === 'error' && /already registered/.test(r.message), r);
  r = await post('/admin/user/reset-password', { ...AD, userId: old.cy.uid, newPassword: 'ownerset9' });
  check('the owner can give an old-style member a password even without Firebase', r.status === 'success', r);
  r = await phoneOk(old.cy.phone, 'ownerset9');
  check('and they sign in with it, under their own user id', r.status === 'success' && r.uid === old.cy.uid, r);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  await stopServer(); try { fbServer.close(); } catch (_) {} fs.rmSync(TMP, { recursive: true, force: true }); process.exit(fail ? 1 : 0);
})().catch(async e => { console.error('SUITE CRASH:', e); await stopServer(); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(1); });

// writes an expired session for a user straight into the stopped database and returns its token
async function phoneOkOffline(st, uid) {
  const crypto = require('crypto');
  const token = 'lt_' + uid + '.' + crypto.randomBytes(32).toString('base64url');
  await st.collection('authSessions').insertOne({ _id: crypto.createHash('sha256').update(token).digest('hex'), uid, createdAt: 1, expiresAt: Date.now() - 1000 });
  return token;
}
