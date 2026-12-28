#!/usr/bin/env node
/** Account security: sign-in history (masked IP, device), password change with session rotation, sign out everywhere, two-factor sign-in with an authenticator app. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000'; process.env.CREDENTIAL_KEY = 'c7'.repeat(32);
const logged = []; for (const m of ['log', 'error', 'warn', 'info']) { const orig = console[m].bind(console); console[m] = (...a) => { logged.push(a.map(String).join(' ')); if (m === 'error' || m === 'warn') orig(...a); }; }   // everything the server prints is checked for secrets at the end
const out = (s) => process.stdout.write(s + '\n');
const { makeDb, stubDb, ObjectId } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const http = require('http'); const totp = require('./totp'); const security = require('./security'); const { createVault } = require('./vault');
const { app } = require('./server'); const live = require('./live');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; out((ok ? 'PASS  ' : 'FAIL  ') + l); };
const UA_PHONE = 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';
(async () => {
  console.log('— helpers —');
  ck(security.parseDevice(UA_PHONE) === 'Chrome on Android' && security.parseDevice(UA_PC) === 'Edge on Windows' && security.parseDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1') === 'Safari on iPhone' && security.parseDevice('Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0') === 'Firefox on Linux' && security.parseDevice('curl/8.4') === 'Unknown device' && security.parseDevice('') === 'Unknown device' && security.parseDevice(undefined) === 'Unknown device', 'the user-agent parser names browser and system');
  ck(security.maskIp('197.239.12.34') === '197.239.x.x' && security.maskIp('::ffff:10.1.2.3') === '10.1.x.x' && security.maskIp('2001:db8:85a3::1') === '2001:db8:x:x' && security.maskIp('') === '' && security.maskIp('not an ip') === '', 'IP addresses are masked (IPv4: first two parts; IPv6: first two groups)');

  const srv = app.listen(0); const port = srv.address().port; let xff = 1;
  const call = (method, path, body, token, h = {}) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), 'x-forwarded-for': h.ip || `10.20.${xff++ % 250}.${xff % 250}`, 'user-agent': h.ua || UA_PHONE, ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = { message: b }; } resolve({ status: res.statusCode, json: j, raw: b }); }); }); r.write(d); r.end(); });
  const A = (await call('POST', '/admin/login', { key: process.env.ADMIN_KEY })).json.token;
  const events = (id) => db.collection('loginEvents').find({ userId: id }).toArray();
  const notes = (id) => db.collection('notifications').find({ userId: id }).toArray();

  console.log('— sign-in history —');
  let r = await call('POST', '/auth/register', { name: 'Sec One', phone: '0704003001', password: 'secret1', acceptRisk: true }, null, { ip: '197.239.12.34', ua: UA_PHONE });
  const U1 = r.json.user.id; let tok1 = r.json.token;
  let ev = await events(U1); ck(ev.length === 1 && ev[0].kind === 'register' && ev[0].ok === true && ev[0].ip === '197.239.x.x' && ev[0].device === 'Chrome on Android' && ev[0].at instanceof Date, 'sign-up is recorded: masked IP, device label, time');
  ck(!JSON.stringify(ev).includes('197.239.12'), 'the full IP address is never stored');
  r = await call('POST', '/auth/login', { phone: '0704003001', password: 'WRONG-pass' }, null, { ip: '41.210.1.9', ua: UA_PC }); ck(r.status === 401, 'wrong password is still refused');
  await call('POST', '/auth/login', { phone: '0799999999', password: 'whatever1' }, null, { ip: '41.210.1.9' });
  ev = await events(U1); ck(ev.length === 2 && ev[1].ok === false && ev[1].kind === 'login' && ev[1].ip === '41.210.x.x' && ev[1].device === 'Edge on Windows', 'a failed sign-in for a known phone is recorded (not ok)');
  ck((await db.collection('loginEvents').find({}).toArray()).length === 2, 'a failed sign-in for an unknown phone records nothing');
  r = await call('POST', '/auth/login', { phone: '0704003001', password: 'secret1' }, null, { ip: '197.239.12.35', ua: UA_PC });
  ck(r.status === 200 && r.json.status === 'success' && r.json.token && r.json.user.id === U1, 'existing sign-in behaviour is unchanged');
  const tok2 = r.json.token;
  ev = await events(U1); ck(ev.length === 3 && ev[2].ok === true && ev[2].device === 'Edge on Windows', 'a good sign-in is recorded');
  r = await call('GET', '/me', null, tok1); ck(r.status === 401 && r.json.code === 'signed_in_elsewhere' && /Edge on Windows/.test(r.json.message), 'one device at a time: the old session is told it was replaced, and by which device');
  const n1 = await notes(U1); ck(n1.some((x) => x.type === 'security' && x.title === 'Signed in on another device' && /Edge on Windows/.test(x.body) && x.data.ip === '197.239.x.x'), 'the user gets a security notification that another device signed in');
  r = await call('GET', '/me/security', null, tok2);
  ck(r.status === 200 && r.json.status === 'success' && r.json.events.length === 3 && r.json.events[0].ok === true && r.json.events[0].device === 'Edge on Windows' && r.json.events[0].ip === '197.239.x.x' && r.json.events[0].kind === 'login' && typeof r.json.events[0].at === 'string' && !('userId' in r.json.events[0]), 'GET /me/security: events newest first, no internal ids');
  ck(r.json.activeDevice && r.json.activeDevice.device === 'Edge on Windows' && r.json.activeDevice.ipMasked === '197.239.x.x' && typeof r.json.activeDevice.since === 'string' && typeof r.json.activeDevice.lastSeenAt === 'string', 'the active device: since, last seen, device, masked IP');
  ck(r.json.twoFactor.enabled === false && r.json.passwordChangedAt === null, 'two-factor is off and the password was never changed');
  for (let i = 0; i < 25; i += 1) await db.collection('loginEvents').insertOne({ userId: U1, at: new Date(Date.now() + 1000 + i), ok: true, kind: 'login', ip: '1.2.x.x', device: 'X' });
  ck((await call('GET', '/me/security', null, tok2)).json.events.length === 20, 'only the last 20 events are returned');
  ck((await call('GET', '/me/security')).status === 401, 'it needs a sign-in');

  console.log('— changing the password —');
  const signedOut = []; const realClose = live.publishAndClose; live.publishAndClose = (k, e, d) => { signedOut.push({ k, e, code: d && d.code }); return realClose(k, e, d); };
  let rr = await call('POST', '/me/password', { current: 'nope', next: 'brand-new-pw' }, tok2); ck(rr.status === 401 && /current password/.test(rr.json.message), 'a wrong current password is refused');
  ck((await call('POST', '/me/password', { current: 'secret1', next: 'abc' }, tok2)).status === 400, 'a new password under 6 characters is refused (same rule as sign-up)');
  ck((await call('POST', '/me/password', { current: 'secret1', next: 'x'.repeat(80) }, tok2)).status === 400, 'one over 72 bytes is refused');
  ck((await call('POST', '/me/password', { current: 'secret1', next: 'secret1' }, tok2)).status === 400 && (await call('POST', '/me/password', { current: 'secret1' }, tok2)).status === 400, 'the same password, or a missing one, is refused');
  await call('POST', '/admin/settings/save', { singleDevice: false }, A);
  const other = (await call('POST', '/auth/login', { phone: '0704003001', password: 'secret1' }, null, { ua: UA_PHONE })).json.token;
  ck((await call('GET', '/me', null, other)).status === 200 && (await call('GET', '/me', null, tok2)).status === 200, 'two devices are signed in (single-device switched off for this test)');
  const sess = (await db.collection('sessions').find({ userId: U1 }).toArray()).length;
  rr = await call('POST', '/me/password', { current: 'secret1', next: 'brand-new-pw' }, tok2);
  ck(rr.status === 200 && rr.json.status === 'success' && rr.json.token && rr.json.token !== tok2 && rr.json.user.id === U1, 'the password is changed and a NEW session token is returned');
  const tok3 = rr.json.token;
  ck((await call('GET', '/me', null, tok2)).status === 401 && (await call('GET', '/me', null, other)).status === 401 && (await call('GET', '/me', null, tok3)).status === 200, 'every old session is dead (this device and the other one); the new token works');
  ck(signedOut.filter((x) => x.e === 'signed_out' && x.code === 'password_changed').length >= 1, 'the other device is told live that it was signed out');
  ck((await db.collection('sessions').find({ userId: U1 }).toArray()).length === 1 && sess >= 2, 'only the new session exists now');
  ck((await call('POST', '/auth/login', { phone: '0704003001', password: 'secret1' })).status === 401 && (await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' })).status === 200, 'the old password no longer signs in; the new one does');
  const un = (await db.collection('users').findOne({ name: 'Sec One' })); ck(un.passwordChangedAt instanceof Date && un.passwordHash.startsWith('$2') && !JSON.stringify(un).includes('brand-new-pw'), 'passwordChangedAt is set and the password is only stored hashed');
  ck((await notes(U1)).some((x) => x.type === 'security' && x.title === 'Password changed' && !x.body.includes('brand-new-pw')), 'a "Password changed" security notification');
  const aud = (await call('POST', '/admin/activity', {}, A)).json.events; ck(aud.some((e) => /changed their password/.test(e.action) && e.detail.student === 'Sec One') && !JSON.stringify(aud).includes('brand-new-pw'), 'the change is in the admin activity log (without any password)');
  ck((await call('GET', '/me/security', null, tok3)).json.passwordChangedAt !== null, 'GET /me/security shows when the password was changed');
  let lim = []; for (let i = 0; i < 24; i += 1) lim.push((await call('POST', '/me/password', {}, tok3)).status); const firstBlocked = lim.indexOf(429); ck(firstBlocked > 0 && lim.slice(0, firstBlocked).every((s) => s === 400) && lim.slice(firstBlocked).every((s) => s === 429) && firstBlocked + 6 === 20, 'rate limited: 20 tries per 15 minutes per user (6 were used above), then 429');

  console.log('— sign out everywhere —');
  const d1 = (await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' })).json.token; const d2 = (await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' })).json.token;
  ck((await call('GET', '/me', null, d1)).status === 200 && (await call('GET', '/me', null, d2)).status === 200, 'two sessions are open');
  signedOut.length = 0; r = await call('POST', '/auth/logout-all', {}, d1);
  ck(r.status === 200 && (await call('GET', '/me', null, d1)).status === 401 && (await call('GET', '/me', null, d2)).status === 401 && (await call('GET', '/me', null, tok3)).status === 401, 'POST /auth/logout-all ends every session, including this one');
  ck(signedOut.some((x) => x.code === 'logged_out_everywhere') && (await call('POST', '/auth/logout-all', {})).status === 401, 'other devices are told live; it needs a sign-in');
  await call('POST', '/admin/settings/save', { singleDevice: true }, A);
  live.publishAndClose = realClose;

  console.log('— two-factor sign-in —');
  r = await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' }); let T = r.json.token;
  ck((await call('POST', '/me/2fa/setup')).status === 401 && (await call('POST', '/me/2fa/enable', { code: '123456' })).status === 401 && (await call('POST', '/me/2fa/disable', {})).status === 401, 'the 2FA routes need a sign-in');
  ck((await call('POST', '/me/2fa/enable', { code: '123456' }, T)).status === 409, 'enabling without setting up first: refused');
  r = await call('POST', '/me/2fa/setup', {}, T);
  const secret = r.json.secret; const key = totp.base32Decode(secret);
  ck(r.status === 200 && /^[A-Z2-7]{32}$/.test(secret) && r.json.otpauthUrl.startsWith('otpauth://totp/') && r.json.otpauthUrl.includes('secret=' + secret) && r.json.otpauthUrl.includes('Pip%20Pilot'), 'setup returns the base32 secret and an otpauth:// URL with the brand name');
  // The codes change every 30 seconds. From here the clock starts at the beginning of such a period and runs 100 times slower, so none can change halfway (slow server).
  const realNow = Date.now.bind(Date); const from = realNow(); const base = Math.ceil(from / 30000) * 30000 + 1000; Date.now = () => Math.floor(base + (realNow() - from) / 100);
  const stepNow = () => Math.floor(Date.now() / 30000); const code = (d) => totp.hotp(key, stepNow() + d);
  const urow = async () => db.collection('users').findOne({ _id: new ObjectId(U1) });
  ck(!JSON.stringify(await urow()).includes(secret) && (await urow()).twoFactorPending.secretEnc.startsWith('v1.'), 'the pending secret is stored ENCRYPTED, never in plain text');
  ck((await call('GET', '/me/security', null, T)).json.twoFactor.enabled === false, 'not enabled until a code is confirmed');
  ck((await call('POST', '/me/2fa/enable', { code: '000000' }, T)).status === 400 && (await call('POST', '/me/2fa/enable', {}, T)).status === 400, 'a wrong or missing code does not enable it');
  const bare = totp.hotp(key, stepNow() + 5); ck((await call('POST', '/me/2fa/enable', { code: bare }, T)).status === 400, 'a code from the far future does not count');
  r = await call('POST', '/me/2fa/enable', { code: code(-1) }, T); ck(r.status === 200 && r.json.twoFactor.enabled === true, 'a correct code enables it');
  const u2 = await urow(); ck(u2.twoFactor.enabled === true && u2.twoFactor.secretEnc.startsWith('v1.') && !JSON.stringify(u2).includes(secret) && !u2.twoFactorPending && createVault(process.env).decrypt(u2.twoFactor.secretEnc, 'totp:' + U1) === secret, 'stored encrypted with the vault, bound to the user id (decrypts only with it)');
  let bound = null; try { createVault(process.env).decrypt(u2.twoFactor.secretEnc, 'totp:' + new ObjectId()); } catch (e) { bound = e; } ck(bound && bound.code === 'vault_tampered', 'copied onto another user it would not decrypt');
  ck((await call('POST', '/me/2fa/setup', {}, T)).status === 409 && (await call('GET', '/me/security', null, T)).json.twoFactor.enabled === true, 'cannot be set up again while on; the security screen says it is on');
  ck((await notes(U1)).some((x) => x.title === 'Two-factor sign-in is on'), 'a security notification says it was turned on');

  console.log('— signing in with a code —');
  r = await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' });
  ck(r.status === 200 && r.json.status === '2fa_required' && typeof r.json.challenge === 'string' && r.json.challenge.length >= 24 && !r.json.token && !r.json.user && !r.raw.includes('token'), 'the password alone no longer signs in: {status:"2fa_required", challenge} and no token');
  const ch1 = r.json.challenge;
  r = await call('POST', '/auth/login/2fa', { challenge: ch1, code: '000000' }); ck(r.status === 401 && r.json.triesLeft === 4 && !r.json.token, 'a wrong code: 401 with the tries left');
  ck((await call('POST', '/auth/login/2fa', { challenge: 'nonsense', code: code(0) })).status === 401 && (await call('POST', '/auth/login/2fa', { code: code(0) })).status === 401, 'an unknown or missing challenge: 401');
  r = await call('POST', '/auth/login/2fa', { challenge: ch1, code: code(-1) }); ck(r.status === 401 && /already used/.test(r.json.message), 'the code used to enable it cannot be used again (one use per code)');
  r = await call('POST', '/auth/login/2fa', { challenge: ch1, code: code(0) }, null, { ua: UA_PC, ip: '102.88.3.4' });
  ck(r.status === 200 && r.json.status === 'success' && r.json.token && r.json.user.id === U1, 'the right code completes the sign-in with a token and the user');
  const firstTok = r.json.token; const elsewhere0 = (await notes(U1)).filter((x) => x.title === 'Signed in on another device').length;
  ck((await call('GET', '/me', null, firstTok)).status === 200, 'and the token works');
  ev = await events(U1); const last = ev.filter((e) => e.ok).pop(); ck(last.device === 'Edge on Windows' && last.ip === '102.88.x.x' && ev.some((e) => e.kind === 'login_2fa' && e.ok === false), 'both the good sign-in and the wrong code were recorded');
  r = await call('POST', '/auth/login/2fa', { challenge: ch1, code: code(0) }); ck(r.status === 401, 'a challenge works once only');
  const T2 = (await (async () => { const c = (await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' })).json.challenge; return call('POST', '/auth/login/2fa', { challenge: c, code: code(0) }); })());
  ck(T2.status === 401, 'the same code cannot sign in a second time (replay refused)');
  // five wrong codes kill the challenge
  const ch2 = (await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' })).json.challenge; let tl = [];
  for (let i = 0; i < 5; i += 1) tl.push((await call('POST', '/auth/login/2fa', { challenge: ch2, code: '111111' })).json.triesLeft);
  ck(tl.join() === '4,3,2,1,0', 'five wrong codes: the tries count down to zero');
  r = await call('POST', '/auth/login/2fa', { challenge: ch2, code: code(1) }); ck(r.status === 401 && /expired|password again/.test(r.json.message), 'then even the right code is refused: the challenge is dead (max 5 tries)');
  ck((await call('POST', '/auth/login', { phone: '0704003001', password: 'wrong-pass-123' })).status === 401, 'a wrong password still never reaches the second step');

  console.log('— turning it off —');
  const tk = (await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' }).then(async (x) => (await call('POST', '/auth/login/2fa', { challenge: x.json.challenge, code: code(1) })).json.token));
  ck(tk, 'signed in again with the next code');
  const gone = await call('GET', '/me', null, firstTok); ck(gone.status === 401 && gone.json.code === 'signed_in_elsewhere' && (await notes(U1)).filter((x) => x.title === 'Signed in on another device').length === elsewhere0 + 1, 'a two-factor sign-in obeys the one-device rule too: the older session is replaced and the user is notified');
  ck((await call('POST', '/me/2fa/disable', { password: 'wrong', code: code(1) }, tk)).status === 401, 'turning it off needs the password');
  ck((await call('POST', '/me/2fa/disable', { password: 'brand-new-pw', code: '123456' }, tk)).status === 400, 'and a correct code');
  r = await call('POST', '/me/2fa/disable', { password: 'brand-new-pw', code: code(1) }, tk); ck(r.status === 400 && /already used/.test(r.json.message), 'a code that was just used for sign-in cannot be used again here');
  r = await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' });
  ck(r.json.status === '2fa_required', 'still on (the failed attempts changed nothing)');
  // the next valid step is code(2) which is outside the window: use unit-level time instead (below). Here switch off via the admin reset path.
  r = await call('POST', '/admin/users/2fa-reset', { id: U1 }, A); ck(r.status === 200 && !(await urow()).twoFactor, 'admin: a user who lost their phone can be reset');
  ck((await call('POST', '/admin/users/2fa-reset', { id: U1 })).status === 401 && (await call('POST', '/admin/users/2fa-reset', { id: String(new ObjectId()) }, A)).status === 404, 'admin only; unknown user is 404');
  r = await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' }); ck(r.json.status === 'success' && r.json.token, 'after the reset the password alone signs in again');
  ck((await notes(U1)).some((x) => /turned off by support/.test(x.title)), 'the user is told support turned it off');
  // full cycle again for the user-side disable, with a code from the next step (valid because the clock window is +-1)
  T = r.json.token; const s2 = (await call('POST', '/me/2fa/setup', {}, T)).json.secret; const k2 = totp.base32Decode(s2); const c2 = (d) => totp.hotp(k2, stepNow() + d);
  await call('POST', '/me/2fa/enable', { code: c2(-1) }, T);
  r = await call('POST', '/me/2fa/disable', { password: 'brand-new-pw', code: c2(1) }, T); ck(r.status === 200 && r.json.twoFactor.enabled === false && !(await urow()).twoFactor && (await notes(U1)).some((x) => x.title === 'Two-factor sign-in is off'), 'with password and a fresh code it is turned off, a notification says so');
  ck((await call('POST', '/auth/login', { phone: '0704003001', password: 'brand-new-pw' })).json.status === 'success', 'and sign-in is password-only again');
  ck((await db.collection('auditLog').find({}).toArray()).some((x) => /two-factor/.test(x.action)), 'the change is in the admin activity log');

  console.log('— the phone lock counts wrong codes —');
  r = await call('POST', '/auth/register', { name: 'Sec Two', phone: '0704003002', password: 'secret1', acceptRisk: true }); const T3 = r.json.token; const U2 = r.json.user.id;
  const s3 = (await call('POST', '/me/2fa/setup', {}, T3)).json.secret; const k3 = totp.base32Decode(s3); await call('POST', '/me/2fa/enable', { code: totp.hotp(k3, stepNow()) }, T3);
  for (let round = 0; round < 2; round += 1) { const c = (await call('POST', '/auth/login', { phone: '0704003002', password: 'secret1' })).json.challenge; for (let i = 0; i < 5; i += 1) await call('POST', '/auth/login/2fa', { challenge: c, code: '222222' }); }
  r = await call('POST', '/auth/login', { phone: '0704003002', password: 'secret1' }); ck(r.status === 429, 'ten wrong codes lock that phone number for the usual 15 minutes (guessing codes cannot go on)');
  ck((await db.collection('users').findOne({ _id: new ObjectId(U2) })).twoFactor.enabled === true, 'the account itself is unchanged');

  console.log('— the challenge (unit, with a clock) —');
  const clock = { t: Date.UTC(2026, 5, 1, 12) }; const dbx = makeDb(); const vault = createVault(process.env);
  const uid = new ObjectId(); const sec = totp.generateSecret(); await dbx.collection('users').insertOne({ _id: uid, phone: '256700000000', twoFactor: { enabled: true, secretEnc: vault.encrypt(sec, 'totp:' + uid), lastStep: -1 } });
  const S = security.create({ getDb: () => dbx, vault, now: () => clock.t, log: { error() {} } }); const kk = totp.base32Decode(sec); const cc = (t) => totp.hotp(kk, Math.floor(t / 30000));
  let c = S.startChallenge(uid, ''); clock.t += 5 * 60 * 1000 + 1000; let res = await S.completeChallenge(c, cc(clock.t)); ck(res.ok === false && res.status === 401 && /expired/.test(res.message), 'a challenge expires after 5 minutes');
  c = S.startChallenge(uid, ''); clock.t += 4 * 60 * 1000; res = await S.completeChallenge(c, cc(clock.t)); ck(res.ok === true && String(res.user._id) === String(uid), 'but is valid at 4 minutes');
  c = S.startChallenge(uid, ''); clock.t += 30000; res = await S.completeChallenge(c, cc(clock.t)); ck(res.ok === true, 'the next 30-second code works');
  c = S.startChallenge(uid, ''); res = await S.completeChallenge(c, cc(clock.t)); ck(res.ok === false && res.status === 401, 'a code from the same 30 seconds as the last one is refused (single use)');
  c = S.startChallenge(uid, ''); clock.t += 30000; res = await S.completeChallenge(c, cc(clock.t - 30000)); ck(res.ok === false, 'an older step than the last used is refused too');
  c = S.startChallenge(uid, ''); res = await S.completeChallenge(c, cc(clock.t)); ck(res.ok === true, 'while the current step is accepted');
  await dbx.collection('users').updateOne({ _id: uid }, { $set: { status: 'banned' } }); c = S.startChallenge(uid, ''); clock.t += 60000; res = await S.completeChallenge(c, cc(clock.t)); ck(res.ok === false, 'a suspended user cannot finish a sign-in');
  await dbx.collection('users').updateOne({ _id: uid }, { $set: { status: 'active' }, $unset: { twoFactor: '' } }); c = S.startChallenge(uid, ''); res = await S.completeChallenge(c, cc(clock.t)); ck(res.ok === false, 'nor can a challenge outlive the 2FA setting');
  const many = new Set(); for (let i = 0; i < 50; i += 1) many.add(S.startChallenge(uid, '')); ck(many.size === 50 && [...many].every((x) => /^[A-Za-z0-9_-]{32}$/.test(x)), 'challenge tokens are random and unique (32 URL-safe characters)');

  console.log('— secrets never reach the log —');
  const text = logged.join('\n'); ck(!text.includes(secret) && !text.includes(s2) && !text.includes('brand-new-pw') && !text.includes('secret1'), 'no password and no 2FA secret appears in anything the server printed');

  srv.close(); out(bad ? `\n${bad} check(s) failed` : '\nall security checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
