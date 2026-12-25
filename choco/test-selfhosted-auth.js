'use strict';
// SELF-HOSTED LOGIN. The REAL server.js on a fresh local database, no Firebase and no MongoDB anywhere, driven over HTTP:
//   sign-up and login in BOTH countries (the same number is two accounts), the same words for an unknown number and a wrong password, lockouts and
//   throttling, only hashes at rest (password AND session token), session expiry (idle and absolute), revocation (logout, password change, owner
//   reset), parallel logins, tampered/forged tokens, member tokens never opening the admin and admin tokens never opening member routes, and the
//   password-reset path while SMS codes are off.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { harness } = require('./test-choco-lib');
const h = harness('selfhosted-auth');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const UGN = '256770300001', CIN = '0770300001', PW = 'Correct-horse-1', PW2 = 'Another-passw0rd';
const login = (name, password, extra) => h.call('POST', '/auth/login', Object.assign({ phone: name, password }, extra || {}));
const signup = (name, password) => h.call('POST', '/auth/signup', { phone: name, password });
const HOUR = 3600e3;
let T = Date.now();   // what the server's clock says; it only ever moves forward
const jump = ms => { T += ms; return h.setNow(T); };
(async () => {
  await h.start();

  // ── 1. sign-up and login, both countries, the same local number ──
  const su = await signup(UGN, PW), sc = await signup(CIN, PW);
  h.ok(su.s === 200 && su.j.status === 'success' && su.j.token && su.j.uid, 'UG sign-up', su.j);
  h.ok(sc.s === 200 && sc.j.status === 'success' && sc.j.token && sc.j.uid, 'CI sign-up', sc.j);
  h.ok(su.j.uid !== sc.j.uid, 'the two countries are two accounts');
  h.ok(/^[A-Za-z0-9_-]{43}$/.test(su.j.token), '256-bit token, base64url (43 characters)', su.j.token.length);
  h.ok(su.j.expiresAt > Date.now() && su.j.authTime > 1e9 && su.j.authTime < 1e11, 'expiry and authTime (seconds) come back');
  let r = await signup(UGN, PW); h.ok(r.s === 409 && r.j.code === 'PHONE_IN_USE', 'the same number cannot sign up twice in one country', r.j);
  r = await signup('+256 770 300 001', PW); h.ok(r.s === 409, 'a differently typed same number is the same account', r.j);
  r = await signup('12345', PW); h.ok(r.s === 400 && r.j.code === 'INVALID_PHONE', 'not a number of either country', r.j);
  r = await signup('256770300002', '12345'); h.ok(r.s === 400 && r.j.code === 'WEAK_PASSWORD', 'too short a password', r.j);
  r = await signup('256770300002', 'x'.repeat(129)); h.ok(r.s === 400 && r.j.code === 'WEAK_PASSWORD', 'absurdly long password refused (no hashing a megabyte)', r.j);
  r = await signup('256770300002', { $ne: 1 }); h.ok(r.s === 400, 'an object instead of a password is refused', r.j);
  const lu = await login(UGN, PW), lc = await login(CIN, PW);
  h.ok(lu.s === 200 && lc.s === 200 && lu.j.uid === su.j.uid && lc.j.uid === sc.j.uid, 'login returns each country its own account');
  // each token lives in its own country
  let a = await h.call('POST', '/account/create-profile', { phone: '0770300001' }, lu.j.token); h.ok(a.s === 200, 'UG profile', a.j);
  a = await h.call('POST', '/account/create-profile', { phone: '0770300001' }, lc.j.token); h.ok(a.s === 200, 'CI profile', a.j);
  const regU = await h.call('POST', '/register', { phone: '0770300001' }, lu.j.token), regC = await h.call('POST', '/register', { phone: '0770300001' }, lc.j.token);
  h.ok(regU.s === 200 && regC.s === 200, 'both register', [regU.j, regC.j]);
  const accU = (await h.call('GET', '/account', null, lu.j.token)).j, accC = (await h.call('GET', '/account', null, lc.j.token)).j;
  h.ok(accU.region && accU.region.key === 'ug' && accC.region && accC.region.key === 'ci', 'the session carries the right country', [accU.region && accU.region.key, accC.region && accC.region.key]);
  h.ok(String(accU.account.phone).replace(/\D/g, '').startsWith('256') && String(accC.account.phone).replace(/\D/g, '').startsWith('225'), 'the phone on the account is the one the login named, never a typed one', [accU.account.phone, accC.account.phone]);

  // ── 2. no account enumeration: unknown and wrong are the same ──
  const wrong = await login(UGN, 'Wrong-password-9'), unknown = await login('256770399999', 'Wrong-password-9'), badShape = await login('hello', 'Wrong-password-9'), emptyPw = await login(UGN, '');
  for (const x of [wrong, unknown, badShape, emptyPw]) h.ok(x.s === 401 && x.j.code === 'INVALID_CREDENTIAL', 'refusal is 401 INVALID_CREDENTIAL', [x.s, x.j]);
  h.eq([unknown.j.message, emptyPw.j.message], [wrong.j.message, wrong.j.message], 'identical message for unknown, empty password and wrong (same country)');
  h.ok(badShape.j.message === (await login('0770300999', 'Wrong-password-9')).j.message, 'a malformed name answers like an unknown number in the default country');
  h.eq(Object.keys(unknown.j).sort(), Object.keys(wrong.j).sort(), 'identical body shape');
  // timing: an unknown number costs a full password check (dummy hash), not a shortcut
  const t = async (n, p) => { const t0 = process.hrtime.bigint(); await login(n, p); return Number(process.hrtime.bigint() - t0) / 1e6; };
  const tw = [], tu = [];
  for (let i = 0; i < 3; i++) { tw.push(await t(CIN, 'Wrong-password-' + i)); tu.push(await t('0770399' + (100 + i), 'Wrong-password-' + i)); }
  const med = xs => xs.slice().sort((x, y) => x - y)[1];
  h.ok(med(tu) > med(tw) * 0.5 && med(tu) > 15, 'an unknown number takes as long as a wrong password (no timing shortcut)', { unknown: tu, wrong: tw });

  // ── 3. lockout: 5 wrong from one address on one account, the SAME for an account that does not exist ──
  const L = '0770300777', Lreal = '0770300778';
  await signup(Lreal, PW);
  const seq = async name => { const out = []; for (let i = 0; i < 7; i++) { const x = await login(name, 'Nope-nope-' + i); out.push([x.s, x.j.code]); } return out; };
  const realSeq = await seq(Lreal), fakeSeq = await seq(L);
  h.eq(realSeq, fakeSeq, 'the lockout sequence is the same for a real and an unknown account');
  h.eq(realSeq.map(x => x[0]), [401, 401, 401, 401, 401, 429, 429], 'five wrong attempts, then locked');
  h.ok(realSeq[6][1] === 'TOO_MANY_ATTEMPTS', 'locked code', realSeq[6]);
  const lockedGood = await login(Lreal, PW); h.ok(lockedGood.s === 429 && lockedGood.j.retryAfterSec > 0, 'even the CORRECT password is refused while locked', lockedGood.j);
  await jump(16 * 60e3);
  const afterLock = await login(Lreal, PW); h.ok(afterLock.s === 200, 'the lock ends after 15 minutes', afterLock.j);
  // a spread-out guesser: 10 wrong in a window from "different addresses" is the per-account guard; here the single test address trips the per-address one first.
  // per-address: 40 wrong tries against many different numbers lock the address out of everything
  for (let i = 0; i < 40; i++) await login('0770390' + String(100 + i), 'Nope-nope');
  const stuffed = await login(CIN, PW); h.ok(stuffed.s === 429, 'an address that tried 40 wrong logins is locked out even for a real account', [stuffed.s, stuffed.j]);
  await jump(40 * 60e3);
  h.ok((await login(CIN, PW)).s === 200, 'and is let back after the lock');

  // ── 4. only hashes at rest: the password and the session token ──
  const tokenNow = (await login(CIN, PW)).j.token;
  await h.withDb(async st => {
    const acct = await st.collection('authAccounts').find({}).toArray(), sess = await st.collection('memberSessions').find({}).toArray();
    const all = JSON.stringify(acct) + JSON.stringify(sess);
    h.ok(!all.includes(PW) && !all.includes(tokenNow) && !all.includes(su.j.token), 'no plain password and no plain token anywhere in the database');
    const mine = acct.find(d => d._id === 'ci-2250770300001');
    h.ok(mine && /^scrypt\$32768\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(mine.passwordHash), 'password stored as scrypt N=32768 r=8 p=1, random 16-byte salt, 64-byte key', mine && mine.passwordHash.slice(0, 30));
    const ids = acct.map(d => d.passwordHash);
    h.ok(new Set(ids).size === ids.length, 'every hash has its own salt');
    h.ok(sess.some(d => d._id === sha(tokenNow)), 'a session is stored under the SHA-256 of its token');
    h.ok(sess.every(d => /^[a-f0-9]{64}$/.test(d._id)), 'every session id is a 64-character hash');
    // the journal on disk must not hold them either
    const raw = fs.readdirSync(h.dir).filter(f => !/\.(txt|js)$/.test(f)).map(f => { try { return fs.readFileSync(path.join(h.dir, f), 'latin1'); } catch (_) { return ''; } }).join('');
    h.ok(!raw.includes(PW) && !raw.includes(tokenNow), 'nor in the files on disk');
  });
  // the hashed token survives a restart (the database was reopened above): the member is still signed in
  r = await h.call('GET', '/account', null, tokenNow); h.ok(r.s === 200, 'a session survives a server restart', r.s);

  // ── 5. tampered and forged tokens ──
  const good = tokenNow;
  const flip = good.slice(0, -1) + (good.slice(-1) === 'A' ? 'B' : 'A');
  for (const [label, tok] of [['one character changed', flip], ['truncated', good.slice(0, 20)], ['padded', good + 'x'], ['empty', ''], ['wrong alphabet', good.replace(/./g, '!')], ['an old-style uid:email token', 'ci1:0707100001@choco-platform.com'],
    ['the admin key', h.KEY], ['sha256 of the token (what the database holds)', sha(good)], ['null', 'null'], ['huge', 'a'.repeat(5000)]]) {
    const x = await h.call('GET', '/account', null, tok || undefined); h.ok(x.s === 401, 'refused: ' + label, [x.s, x.j]);
  }
  r = await h.call('GET', '/account', null, good); h.ok(r.s === 200, 'the real token still works', r.s);

  // ── 6. logout revokes just this session ──
  const s1 = (await login(UGN, PW)).j.token, s2 = (await login(UGN, PW)).j.token;
  h.ok(s1 !== s2, 'two logins, two different tokens (parallel logins are allowed)');
  h.ok((await h.call('GET', '/account', null, s1)).s === 200 && (await h.call('GET', '/account', null, s2)).s === 200, 'both live at once');
  r = await h.call('POST', '/auth/session/logout', {}, s1); h.ok(r.s === 200, 'logout answers');
  h.ok((await h.call('GET', '/account', null, s1)).s === 401, 'the logged-out token is dead at once (not after a cache)');
  h.ok((await h.call('GET', '/account', null, s2)).s === 200, 'the other device is untouched');
  r = await h.call('POST', '/auth/session/logout', {}, s1); h.ok(r.s === 200, 'logging out twice (or with a dead token) still answers');
  r = await h.call('POST', '/auth/session/logout', {}); h.ok(r.s === 200, 'logging out with no token still answers');

  // ── 7. expiry: 7 days unused, 30 days in all ──
  const idle = (await login(CIN, PW)).j.token, busy = (await login(CIN, PW)).j.token;
  const now = T;
  await jump(6 * 24 * HOUR); h.ok((await h.call('POST', '/auth/session/activity', {}, busy)).s === 200, 'activity ping after 6 days keeps a session alive');
  await jump(2 * 24 * HOUR);
  h.ok((await h.call('GET', '/account', null, idle)).s === 401, 'a session unused for over 7 days has ended');
  h.ok((await h.call('GET', '/account', null, busy)).s === 200, 'one that was used 2 days ago is alive');
  let ping = T;
  for (let i = 0; i < 5; i++) { ping += 5 * 24 * HOUR; await jump(5 * 24 * HOUR); const x = await h.call('POST', '/auth/session/activity', {}, busy); if (x.s !== 200) break; }
  h.ok((await h.call('GET', '/account', null, busy)).s === 401, 'even one that is used every 5 days ends after 30 days in all', (ping - now) / HOUR);
  r = await login(CIN, PW); h.ok(r.s === 200, 'logging in again after expiry works');

  // ── 8. password change revokes the OTHER sessions; wrong current password is counted ──
  const A = (await login(CIN, PW)).j.token, B = (await login(CIN, PW)).j.token, C = (await login(UGN, PW)).j.token;
  r = await h.call('POST', '/auth/password/change', { oldPassword: 'not-it-at-all', newPassword: PW2 }, A); h.ok(r.s === 401 && r.j.code === 'INVALID_CREDENTIAL', 'wrong current password refused', r.j);
  r = await h.call('POST', '/auth/password/change', { oldPassword: PW, newPassword: '123' }, A); h.ok(r.s === 400 && r.j.code === 'WEAK_PASSWORD', 'weak new password refused', r.j);
  r = await h.call('POST', '/auth/password/change', { oldPassword: PW, newPassword: PW2 }); h.ok(r.s === 401, 'no session, no change', r.s);
  r = await h.call('POST', '/auth/password/change', { oldPassword: PW, newPassword: PW2 }, A); h.ok(r.s === 200, 'password changed', r.j);
  h.ok((await h.call('GET', '/account', null, A)).s === 200, 'the device that changed it stays signed in');
  h.ok((await h.call('GET', '/account', null, B)).s === 401, 'every OTHER device of that member was signed out');
  h.ok((await h.call('GET', '/account', null, C)).s === 200, 'the other country\'s member is not affected');
  h.ok((await login(CIN, PW)).s === 401 && (await login(CIN, PW2)).s === 200, 'old password dead, new one works');

  // ── 9. the session cap, and a new login does not end the others ──
  const many = []; for (let i = 0; i < 10; i++) many.push((await login(UGN, PW)).j.token);
  const alive = []; for (const tk of many) alive.push((await h.call('GET', '/account', null, tk)).s === 200);
  h.eq(alive.filter(Boolean).length, 8, 'at most 8 live sessions per member: the oldest are ended');
  h.ok(alive.slice(-8).every(Boolean) && !alive[0] && !alive[1], 'the newest ones survive');

  // ── 10. parallel logins and sign-ups ──
  const par = await Promise.all(Array.from({ length: 6 }, () => login(CIN, PW2)));
  h.ok(par.every(x => x.s === 200) && new Set(par.map(x => x.j.token)).size === 6, 'six simultaneous correct logins all succeed with different tokens');
  const race = await Promise.all(Array.from({ length: 6 }, () => signup('0770300555', PW)));
  h.eq(race.filter(x => x.s === 200).length, 1, 'six simultaneous sign-ups for one number create exactly one account');
  h.eq(race.filter(x => x.s === 409).length, 5, 'the rest are told it exists');
  const guessRace = await Promise.all(Array.from({ length: 12 }, (_, i) => login('0770300556', 'guess-' + i)));
  h.ok(guessRace.filter(x => x.s === 401).length <= 5, 'parallel guesses cannot beat the lockout: at most 5 are even checked', guessRace.map(x => x.s));

  // ── 11. admin and member tokens are separate worlds ──
  const memberTok = (await login(CIN, PW2)).j.token;
  r = await h.call('GET', '/admin/users?region=ci', null, memberTok); h.ok(r.s === 401, 'a member token does not open the admin', [r.s, r.j]);
  r = await h.call('POST', '/admin/deposit', { userId: su.j.uid, amount: 1000 }, memberTok); h.ok(r.s === 401, 'a member token cannot credit money', r.s);
  r = await h.call('POST', '/admin/check-key', { key: h.KEY }); h.ok(r.s === 200 && /^[a-f0-9]{64}$/.test(r.j.token), 'admin login (owner key) gives its own 64-hex token', r.j);
  const adminTok = r.j.token;
  r = await h.call('GET', '/account', null, adminTok); h.ok(r.s === 401, 'an admin token is no member session', r.s);
  r = await h.call('GET', '/admin/users?region=ci', null, adminTok); h.ok(r.s === 200 && r.j.users.some(u => u.id === sc.j.uid || u.uid === sc.j.uid), 'the admin sees the member', Object.keys(r.j));
  await h.withDb(async st => {
    const ids = (await st.collection('adminSessions').find({}).toArray()).map(d => d._id);
    h.ok(ids.length && ids.every(i => /^[a-f0-9]{64}$/.test(i)) && !ids.includes(adminTok), 'admin sessions are stored hashed too');
    h.ok(!(await st.collection('memberSessions').findOne({ _id: adminTok })) && !(await st.collection('adminSessions').findOne({ _id: sha(memberTok) })), 'the two session tables never mix');
  });
  r = await h.call('POST', '/admin/logout', {}, adminTok); h.ok(r.s === 200, 'admin logout');
  r = await h.call('GET', '/admin/users?region=ci', null, adminTok); h.ok(r.s === 401, 'a logged-out admin token is dead');
  r = await h.call('POST', '/admin/check-key', { key: 'wrong-key' }); h.ok(r.s === 401, 'wrong owner key refused');

  // ── 12. password reset while SMS codes are off ──
  r = await h.call('POST', '/auth/otp/send', { phone: '+2250770300001', purpose: 'reset' }); h.ok(r.s === 503 && r.j.code === 'OTP_DISABLED', 'no SMS reset while the codes are off: "contact Support"', [r.s, r.j]);
  r = await h.call('POST', '/auth/reset/confirm', { phone: '+2250770300001', newPassword: 'Brand-new-pw-1', ticket: 'forged-ticket-value' }); h.ok(r.s === 400 && r.j.code === 'OTP_REQUIRED', 'a self-service reset without a real ticket is refused', [r.s, r.j]);
  h.ok((await login(CIN, PW2)).s === 200, 'and nothing changed');
  const target = (await login(CIN, PW2)).j.token, other = (await login(CIN, PW2)).j.token;
  r = await h.admin('POST', '/admin/user/reset-password', { userId: sc.j.uid, newPassword: 'Owner-set-pw-77' }, 'ci'); h.ok(r.s === 200, 'the owner resets the password from the admin panel', r.j);
  h.ok((await h.call('GET', '/account', null, target)).s === 401 && (await h.call('GET', '/account', null, other)).s === 401, 'the reset signs the member out everywhere');
  h.ok((await login(CIN, PW2)).s === 401 && (await login(CIN, 'Owner-set-pw-77')).s === 200, 'old password dead, the owner-set one works');
  r = await h.admin('POST', '/admin/user/reset-password', { userId: sc.j.uid, newPassword: '12' }, 'ci'); h.ok(r.s === 400, 'owner reset still enforces a minimum length', r.j);
  r = await h.admin('POST', '/admin/user/reset-password', { userId: 'no-such-member-0000', newPassword: 'Owner-set-pw-77' }, 'ci'); h.ok(r.s >= 400 && r.s < 500, 'unknown member', [r.s, r.j]);
  // a lockout is lifted by the owner's reset (the member is not stuck behind it)
  const lk = '0770300888'; await signup(lk, PW); const lkUid = (await login(lk, PW)).j.uid;
  await jump(60 * 60e3);
  for (let i = 0; i < 6; i++) await login(lk, 'nope-nope-' + i);
  r = await h.admin('POST', '/admin/user/reset-password', { userId: lkUid, newPassword: 'After-lock-pw-9' }, 'ci');
  h.ok(r.s === 200 && (await login(lk, 'After-lock-pw-9')).s === 200, 'a reset clears the account lock', r.j);

  // ── 13. deleting a member removes the login and every session ──
  const delTok = (await login(lk, 'After-lock-pw-9')).j.token;
  await h.call('POST', '/account/create-profile', { phone: lk }, delTok); await h.call('POST', '/register', { phone: lk }, delTok);
  r = await h.admin('POST', '/admin/user/delete', { userId: lkUid }, 'ci'); h.ok(r.s === 200, 'owner deletes the member', r.j);
  h.ok((await h.call('GET', '/account', null, delTok)).s === 401 && (await login(lk, 'After-lock-pw-9')).s === 401, 'its sessions and its login are gone');
  r = await signup(lk, PW); h.ok(r.s === 200, 'the number can sign up again (a new account)', r.j);

  // ── 14. nothing secret in the log ──
  const log = h.out();
  h.ok(!log.includes(PW) && !log.includes(PW2) && !log.includes('Owner-set-pw-77') && !log.includes(good) && !log.includes(tokenNow), 'no password and no token in the server log');
  h.ok(!/firebase|gstatic|googleapis/i.test(log), 'no word of Firebase or Google in the server log');
  await h.finish('self-hosted login');
})().catch(h.fail);
