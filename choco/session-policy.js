'use strict';
// Member and admin session rules for Choco's OWN sign-in (no Firebase, no third party).
//
//   member: stays signed in, also after closing the app, until 7 days without using it (IDLE_MS), and in any case 30 days after the login (MAX_MS)
//   admin : 15 minutes idle (ADMIN_IDLE_MS), 8 hours at most (ADMIN_MAX_MS)
//
// A login creates one record in `memberSessions`. The token handed to the app is 32 random bytes (256 bits); ONLY its SHA-256 is stored
// (as the document id), so a copy of the database or of a backup does not contain a single usable token. Every request looks its record
// up, so logging out, changing a password, a ban or a delete takes effect at once. Tokens are never logged.
const crypto = require('crypto');
const DAY_MS = 24 * 60 * 60 * 1000;
const IDLE_MS = 7 * DAY_MS;
const ADMIN_IDLE_MS = 15 * 60 * 1000;
const MAX_MS = 30 * DAY_MS;
const ADMIN_MAX_MS = 8 * 60 * 60 * 1000;
// One member may be signed in on a few devices at once (phone, tablet, a second browser); beyond this the OLDEST login is ended.
const MAX_LIVE_SESSIONS = 8;
const millis = value => value instanceof Date ? value.getTime() : Number(value) || Date.parse(value) || 0;
function validSession(session, now = Date.now(), idleMs = IDLE_MS) {
  return !!session && !session.revoked && millis(session.expiresAt) > now &&
    millis(session.lastActiveAt) > now - idleMs;
}
const tokenKey = token => crypto.createHash('sha256').update(String(token || '')).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
// A token this server could have issued: 32 bytes in base64url = 43 characters. Anything else is refused without touching the database.
const looksLikeToken = t => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

// A live session is remembered in this process for a short while, so a request does not have to read the database again just to be
// recognised (the app asks for fresh data every few seconds). It is re-validated against the clock on every use (idle limit, expiry), and it
// is dropped at once whenever this process revokes it (logout, password change, ban, delete). The server runs as ONE process, so that is
// exact; the cap on its age is only a safety net for a change made outside the process. Only used when the caller does not pass its own clock.
const SESSION_CACHE_MS = 10 * 1000, SESSION_CACHE_MAX = 20000;
const _caches = new WeakMap();
const cacheFor = db => { let c = _caches.get(db); if (!c) { c = new Map(); _caches.set(db, c); } return c; };

async function createMemberSession(db, uid, phone, regionKey, now = Date.now()) {
  const token = newToken();
  await db.collection('memberSessions').doc(tokenKey(token)).set({
    uid, phone: phone || '', regionKey: regionKey || '', authTime: Math.floor(now / 1000),
    createdAt: new Date(now), lastActiveAt: new Date(now), expiresAt: new Date(now + MAX_MS), revoked: false,
  });
  // Keep the number of live logins per member bounded (oldest first). Best effort: a failure here must never fail the login itself.
  try {
    const snap = await db.collection('memberSessions').where('uid', '==', uid).get();
    const live = snap.docs.filter(d => validSession(d.data(), now)).sort((a, b) => millis(a.data().createdAt) - millis(b.data().createdAt));
    const surplus = live.length - MAX_LIVE_SESSIONS;
    if (surplus > 0) for (const d of live.slice(0, surplus)) { cacheFor(db).delete(d.id); await d.ref.update({ revoked: true }); }
  } catch (_) {}
  return { token, authTime: Math.floor(now / 1000), expiresAt: now + MAX_MS };
}
// Returns { uid, phone, regionKey, auth_time, key } for a live session, else null. `touch` renews the idle window (the app's activity
// ping); every other request only reads.
async function checkMemberSession(db, token, touch = false, clock) {
  if (!looksLikeToken(token)) return null;
  const useCache = clock === undefined, now = useCache ? Date.now() : clock;
  const key = tokenKey(token), cache = cacheFor(db);
  let s = null;
  const hit = useCache ? cache.get(key) : null;
  if (hit && now - hit.at < SESSION_CACHE_MS) s = hit.s;
  const ref = db.collection('memberSessions').doc(key);
  if (!s) {
    const snap = await ref.get();
    if (!snap.exists) { cache.delete(key); return null; }
    s = snap.data();
  }
  if (!validSession(s, now)) { cache.delete(key); return null; }
  if (touch) {
    if (!(await ref.updateIf({ revoked: false, expiresAt: { $gt: new Date(now) },
      lastActiveAt: { $gt: new Date(now - IDLE_MS) } }, { lastActiveAt: new Date(now) }))) { cache.delete(key); return null; }
    s = Object.assign({}, s, { lastActiveAt: new Date(now) });
  }
  if (useCache) {
    if (cache.size >= SESSION_CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { s, at: hit && hit.s === s ? hit.at : now });
  }
  return { uid: s.uid, phone: s.phone || '', regionKey: s.regionKey || '', auth_time: Number(s.authTime) || 0, key };
}
// Drops the remembered copy of one session (by its stored key) after it was revoked elsewhere.
function forgetSession(db, key) { cacheFor(db).delete(key); }
async function revokeMemberSession(db, token) {
  const key = tokenKey(token);
  cacheFor(db).delete(key);
  const ref = db.collection('memberSessions').doc(key);
  const snap = await ref.get();
  if (snap.exists) await ref.update({ revoked: true });
}
// Ends every session of one member (password changed or reset, account suspended or deleted). `exceptKey` keeps the session that made the change.
async function revokeAllMemberSessions(db, uid, exceptKey) {
  const cache = cacheFor(db);
  for (const [k, v] of cache) if (v.s && v.s.uid === uid && k !== exceptKey) cache.delete(k);
  const snap = await db.collection('memberSessions').where('uid', '==', uid).get();
  await Promise.all(snap.docs.filter(d => d.id !== exceptKey && !d.data().revoked).map(d => d.ref.update({ revoked: true })));
}
module.exports = { IDLE_MS, ADMIN_IDLE_MS, MAX_MS, ADMIN_MAX_MS, MAX_LIVE_SESSIONS, validSession, tokenKey, newToken, looksLikeToken,
  createMemberSession, checkMemberSession, revokeMemberSession, revokeAllMemberSessions, forgetSession };
