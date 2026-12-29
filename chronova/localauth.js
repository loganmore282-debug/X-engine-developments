'use strict';
// CHRONOVA'S OWN SIGN-IN (used when the database is the VPS's: AUTH_MODE=local, or ENGINE.json says "local").
// Members' phone + password live on THIS server (collection authAccounts), sessions are random tokens (collection authSessions), nothing is sent
// to Google. Firebase is then used only for push notifications.
//
// Members who were created under the old Firebase sign-in have no password here yet. When one of them signs in for the first time, and
// FIREBASE_API_KEY is set, the password is checked ONCE against Firebase's sign-in and, if right, saved here (a scrypt hash) under the SAME user
// id, so every record that belongs to them (money, team, history) is still theirs. After that Firebase is never asked again for them. Without
// FIREBASE_API_KEY such a member must be given a new password from the admin panel (the same "reset password" button).
const crypto = require('crypto');

const SESSION_DAYS = 90;
const MIN_PASSWORD = 6;
const FAIL_LIMIT = 8, FAIL_WINDOW_MS = 15 * 60 * 1000;
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const digits = p => String(p || '').replace(/\D/g, '');

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(String(pw), salt);
  return 'scrypt1$' + salt.toString('base64') + '$' + h.toString('base64');
}
async function checkHash(pw, stored) {
  const m = /^scrypt1\$([^$]+)\$([^$]+)$/.exec(String(stored || ''));
  if (!m) return false;
  const want = Buffer.from(m[2], 'base64'), got = await scrypt(String(pw), Buffer.from(m[1], 'base64'));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
// a hash to compare against when the phone is unknown, so a wrong phone takes as long as a wrong password
let _dummy = null;
const dummyHash = async () => (_dummy || (_dummy = hashPassword('not-a-real-password')));

function create({ db, FieldValue, phoneToEmail, firebaseApiKey = '', firebaseAuthBase = 'https://identitytoolkit.googleapis.com/v1', fetchImpl = (...a) => fetch(...a), now = () => Date.now(), log = console } = {}) {
  const accounts = () => db.collection('authAccounts'), sessions = () => db.collection('authSessions');
  const fails = new Map();   // phone -> { n, until }
  const locked = k => { const f = fails.get(k); if (!f) return false; if (f.until && f.until > now()) return true; if (f.until && f.until <= now()) fails.delete(k); return false; };
  const failed = k => { const f = fails.get(k) || { n: 0 }; f.n++; if (f.n >= FAIL_LIMIT) { f.until = now() + FAIL_WINDOW_MS; f.n = 0; } fails.set(k, f); if (fails.size > 20000) fails.clear(); };
  const phoneKeys = d => [d, '256' + d, '+256' + d, '0' + d];

  async function findAccount(phone) {
    const s = await accounts().where('phone', '==', phone).limit(1).get();
    return s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() };
  }
  async function findMemberDoc(phone) {   // a member created by the old Firebase sign-in (or by this one) — the users record
    for (const k of phoneKeys(phone)) {
      const s = await db.collection('users').where('phone', '==', k).limit(1).get();
      if (!s.empty) return { id: s.docs[0].id, ...s.docs[0].data() };
    }
    return null;
  }
  async function newSession(uid) {
    const token = 'lt_' + uid + '.' + crypto.randomBytes(32).toString('base64url');
    await sessions().doc(sha256(token)).set({ uid, createdAt: now(), expiresAt: now() + SESSION_DAYS * 86400000 });
    return token;
  }
  async function verify(token) {
    token = String(token || '');
    if (!token.startsWith('lt_') || token.length > 300) return null;
    const d = await sessions().doc(sha256(token)).get();
    if (!d.exists) return null;
    const s = d.data();
    if (!s || !s.uid || !(s.expiresAt > now())) { try { await d.ref.delete(); } catch (_) {} return null; }
    return s.uid;
  }
  async function dropSessions(uid, exceptToken) {
    const keep = exceptToken ? sha256(exceptToken) : null;
    const s = await sessions().where('uid', '==', uid).get();
    for (const d of s.docs) if (d.id !== keep) { try { await d.ref.delete(); } catch (_) {} }
  }
  async function firebaseCheck(phone, password) {   // returns the Firebase uid when Firebase accepts this phone + password, else ''
    if (!firebaseApiKey) return '';
    try {
      const r = await fetchImpl(`${firebaseAuthBase}/accounts:signInWithPassword?key=${firebaseApiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: phoneToEmail(phone), password, returnSecureToken: false }) });
      const j = await r.json();
      return j && !j.error && j.localId ? String(j.localId) : '';
    } catch (e) { log.warn && log.warn('legacy Firebase check failed:', e.message); return ''; }
  }

  return {
    SESSION_DAYS, MIN_PASSWORD,
    verify,
    async register(phone, password) {
      phone = digits(phone); password = String(password || '');
      if (phone.length < 7 || phone.length > 15) return { error: 'bad_phone', message: 'Enter a valid phone number' };
      if (password.length < MIN_PASSWORD) return { error: 'weak', message: 'Password must be at least ' + MIN_PASSWORD + ' characters' };
      if ((await findAccount(phone)) || (await findMemberDoc(phone))) return { error: 'exists', message: 'This phone number is already registered' };
      const uid = crypto.randomBytes(14).toString('hex');
      await accounts().doc(uid).set({ phone, hash: await hashPassword(password), source: 'local', createdAt: now() });
      // two sign-ups for the same number at the same instant: the older record keeps the number, the newer one is withdrawn
      const dup = await accounts().where('phone', '==', phone).get();
      if (dup.size > 1) {
        const first = dup.docs.map(d => ({ id: d.id, t: d.data().createdAt || 0 })).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1))[0];
        if (first.id !== uid) { try { await accounts().doc(uid).delete(); } catch (_) {} return { error: 'exists', message: 'This phone number is already registered' }; }
      }
      return { uid, token: await newSession(uid) };
    },
    async login(phone, password) {
      phone = digits(phone); password = String(password || '');
      const bad = { error: 'bad_credentials', message: 'Incorrect phone or password' };
      if (!phone || !password || password.length > 200) return bad;
      if (locked(phone)) return { error: 'locked', message: 'Too many wrong attempts. Try again in 15 minutes.' };
      let acc = await findAccount(phone);
      if (!acc) {
        // first sign-in of a member who came over from the Firebase sign-in
        const member = await findMemberDoc(phone);
        const fbUid = member ? await firebaseCheck(phone, password) : '';
        if (fbUid) {
          await accounts().doc(fbUid).set({ phone, hash: await hashPassword(password), source: 'firebase-import', createdAt: now() });
          return { uid: fbUid, token: await newSession(fbUid), imported: true };
        }
        await checkHash(password, await dummyHash()); failed(phone); return bad;
      }
      if (!(await checkHash(password, acc.hash))) { failed(phone); return bad; }
      fails.delete(phone);
      return { uid: acc.id, token: await newSession(acc.id) };
    },
    async logout(token) { try { await sessions().doc(sha256(String(token || ''))).delete(); } catch (_) {} },
    async checkPassword(uid, password) {
      const d = await accounts().doc(uid).get();
      return d.exists && (await checkHash(password, d.data().hash));
    },
    async changePassword(uid, current, next, keepToken) {
      next = String(next || '');
      if (next.length < MIN_PASSWORD) return { error: 'weak', message: 'New password must be at least ' + MIN_PASSWORD + ' characters' };
      if (locked('pw:' + uid)) return { error: 'locked', message: 'Too many wrong attempts. Try again in 15 minutes.' };
      if (!(await this.checkPassword(uid, current))) { failed('pw:' + uid); return { error: 'bad_credentials', message: 'Current password is incorrect' }; }
      fails.delete('pw:' + uid);
      await accounts().doc(uid).set({ hash: await hashPassword(next), changedAt: now() }, { merge: true });
      await dropSessions(uid, keepToken);
      return { ok: true };
    },
    // the owner's "reset password" button: sets (or creates) the member's sign-in, and ends every session they had
    async setPassword(uid, password) {
      password = String(password || '');
      if (password.length < MIN_PASSWORD) return { error: 'weak', message: 'New password must be at least ' + MIN_PASSWORD + ' characters' };
      const ref = accounts().doc(uid), cur = await ref.get();
      if (cur.exists) await ref.set({ hash: await hashPassword(password), changedAt: now() }, { merge: true });
      else {
        const u = await db.collection('users').doc(uid).get();
        if (!u.exists) return { error: 'no_user', message: 'User not found' };
        const phone = digits(u.data().phone).replace(/^256/, '').replace(/^0+/, '');
        if (!phone) return { error: 'no_phone', message: 'This member has no phone number on record' };
        await ref.set({ phone, hash: await hashPassword(password), source: 'admin-reset', createdAt: now() });
      }
      await dropSessions(uid);
      fails.clear();
      return { ok: true };
    },
    async deleteAccount(uid) { try { await accounts().doc(uid).delete(); } catch (_) {} await dropSessions(uid); },
    async purgeExpired() {
      const s = await sessions().where('expiresAt', '<', now()).limit(500).get();
      for (const d of s.docs) { try { await d.ref.delete(); } catch (_) {} }
      return s.size;
    },
  };
}
module.exports = { create, hashPassword, checkHash };
