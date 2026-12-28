// Account security: the sign-in history (loginEvents), the device label, two-factor sign-in with an authenticator app, and the short-lived
// challenge that sits between "password correct" and "code correct".
//
// Collection `loginEvents`: { userId, at (Date), ok (bool), kind ('login'|'login_2fa'|'register'|'password'), ip (MASKED, e.g. '197.239.x.x'), device ('Chrome on Android') }.
//   indexes (db.js): (userId, at -1) and a TTL of 180 days on `at`. The full IP address is never stored.
// Two-factor: on the user row `twoFactor: { enabled, secretEnc, enabledAt, lastStep }` and, while setting up, `twoFactorPending: { secretEnc, at }`.
//   The secret is ALWAYS stored encrypted (vault.js AES-256-GCM, bound to the user id as 'totp:<id>'); it is shown to the user once at setup.
//   A code can be used once: `lastStep` rejects a repeat of the same 30-second step (or an older one).
// Challenge: held in memory only (single process by design, see CLAUDE.md): a random token, valid 5 minutes, 5 wrong codes kill it.
'use strict';
const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const totp = require('./totp');
const loginGuard = require('./login-guard');

const CHALLENGE_MS = 5 * 60 * 1000;
const CHALLENGE_TRIES = 5;
const MAX_CHALLENGES = 20000;

// ── tiny user-agent parser (no dependency): 'Chrome on Android', 'Safari on iPhone', ... ──
function parseDevice(ua) {
  const s = String(ua || '');
  if (!s || /^(curl|wget|node|python|okhttp|axios|postman)/i.test(s)) return 'Unknown device';
  let os = '';
  if (/Android/i.test(s)) os = 'Android';
  else if (/iPhone/i.test(s)) os = 'iPhone';
  else if (/iPad/i.test(s)) os = 'iPad';
  else if (/CrOS/i.test(s)) os = 'ChromeOS';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'Mac';
  else if (/Linux|X11/i.test(s)) os = 'Linux';
  let br = '';
  if (/SamsungBrowser/i.test(s)) br = 'Samsung Internet';
  else if (/EdgA?\/|Edge\//i.test(s)) br = 'Edge';
  else if (/OPR\/|Opera/i.test(s)) br = 'Opera';
  else if (/Firefox\/|FxiOS/i.test(s)) br = 'Firefox';
  else if (/Chrome\/|CriOS/i.test(s)) br = 'Chrome';
  else if (/Safari\//i.test(s) && /Version\//i.test(s)) br = 'Safari';
  if (!br && !os) return 'Unknown device';
  return br && os ? `${br} on ${os}` : br || os;
}

// 197.239.12.34 -> '197.239.x.x'; an IPv6 address keeps its first two groups; anything else -> ''.
function maskIp(ip) {
  const s = String(ip || '').trim();
  const v4 = s.match(/^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/i);
  if (v4) return `${v4[1]}.${v4[2]}.x.x`;
  if (/^[0-9a-f:]+$/i.test(s) && s.includes(':')) { const g = s.split(':').filter(Boolean); if (g.length >= 2) return `${g[0]}:${g[1]}:x:x`; }
  return '';
}

function create({ getDb, vault, notify = null, now = () => Date.now(), log = console }) {
  let notifier = notify;
  const setNotifier = (fn) => { notifier = fn; };
  const tell = async (uid, payload) => { if (!notifier) return; try { await notifier(String(uid), payload); } catch (_) { /* a failed bell must not break sign-in */ } };
  const challenges = new Map();   // token -> { userId, phone, exp, tries }
  const busy = new Set();         // one code check at a time per user (a code can be used once)

  // ── sign-in history ──
  async function recordEvent(userId, { ok, kind = 'login', req } = {}) {
    try {
      await getDb().collection('loginEvents').insertOne({ userId: String(userId), at: new Date(now()), ok: !!ok, kind, ip: maskIp(req && req.ip), device: parseDevice(req && req.headers && req.headers['user-agent']) });
    } catch (e) { try { log.error('could not record a sign-in event:', e && e.message); } catch (_) { /* ignore */ } }
  }
  const publicEvent = (e) => ({ at: e.at ? new Date(e.at).toISOString() : null, ok: !!e.ok, kind: e.kind || 'login', ip: e.ip || '', device: e.device || 'Unknown device' });
  async function events(userId, n = 20) { return (await getDb().collection('loginEvents').find({ userId: String(userId) }).sort({ at: -1 }).limit(n).toArray()).map(publicEvent); }

  // What to do right after a successful sign-in: the event, and a notice when another device was signed out.
  async function afterLogin(user, req, { signedOut = 0, kind = 'login' } = {}) {
    await recordEvent(user._id, { ok: true, kind, req });
    if (signedOut > 0) await tell(user._id, { type: 'security', title: 'Signed in on another device', body: `Your account was opened on ${parseDevice(req && req.headers && req.headers['user-agent'])}. The device that was signed in before was signed out. If this was not you, change your password.`, data: { device: parseDevice(req && req.headers && req.headers['user-agent']), ip: maskIp(req && req.ip) } });
  }

  // ── challenge (between the password and the code) ──
  function startChallenge(userId, phone) {
    const t = now();
    if (challenges.size >= MAX_CHALLENGES) for (const [k, c] of challenges) { if (c.exp < t) challenges.delete(k); if (challenges.size < MAX_CHALLENGES * 0.9) break; }
    if (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value);
    const token = crypto.randomBytes(24).toString('base64url');
    challenges.set(token, { userId: String(userId), phone: phone || '', exp: t + CHALLENGE_MS, tries: 0 });
    return token;
  }
  const dropChallengesOf = (userId) => { for (const [k, c] of challenges) if (c.userId === String(userId)) challenges.delete(k); };

  // ── codes ──
  const secretOf = (user, field) => { const e = user && user[field] && user[field].secretEnc; if (!e) return null; try { return vault.decrypt(e, 'totp:' + String(user._id)); } catch (_) { return null; } };
  // Checks a 6-digit code against the user's stored secret. A code (or older step) that was already used is refused. Returns { ok, step }.
  async function checkCode(user, code) {
    const uid = String(user._id);
    if (busy.has(uid)) return { ok: false };
    busy.add(uid);
    try {
      const fresh = await getDb().collection('users').findOne({ _id: user._id });
      const secret = secretOf(fresh, 'twoFactor'); if (!secret) return { ok: false };
      const step = totp.verify(secret, code, now()); if (step == null) return { ok: false };
      const last = fresh.twoFactor && Number.isFinite(fresh.twoFactor.lastStep) ? fresh.twoFactor.lastStep : -1;
      if (step <= last) return { ok: false, reused: true };
      await getDb().collection('users').updateOne({ _id: user._id }, { $set: { twoFactor: { ...fresh.twoFactor, lastStep: step } } });
      return { ok: true, step };
    } finally { busy.delete(uid); }
  }

  // Finishes a sign-in: returns { ok:true, user } or { ok:false, status, message, triesLeft? }.
  async function completeChallenge(token, code, req) {
    const t = now(); const c = challenges.get(String(token || ''));
    const expired = { ok: false, status: 401, message: 'This sign-in has expired. Enter your password again.' };
    if (!c || c.exp < t) { if (c) challenges.delete(String(token)); return expired; }
    if (c.phone && loginGuard.isLocked(c.phone)) return { ok: false, status: 429, message: `Too many wrong tries. Try again in ${loginGuard.minutesLeft(c.phone)} minutes, or ask support.` };
    let user = null; try { user = await getDb().collection('users').findOne({ _id: new ObjectId(c.userId) }); } catch (_) { user = null; }
    if (!user || user.status === 'banned' || !(user.twoFactor && user.twoFactor.enabled)) { challenges.delete(String(token)); return expired; }
    const r = await checkCode(user, code);
    if (!r.ok) {
      c.tries += 1; if (c.phone) loginGuard.recordFailure(c.phone);
      await recordEvent(user._id, { ok: false, kind: 'login_2fa', req });
      if (c.tries >= CHALLENGE_TRIES) { challenges.delete(String(token)); return { ok: false, status: 401, message: 'Too many wrong codes. Enter your password again.', triesLeft: 0 }; }
      return { ok: false, status: 401, message: r.reused ? 'That code was already used. Wait for the next one.' : 'That code is not correct.', triesLeft: CHALLENGE_TRIES - c.tries };
    }
    challenges.delete(String(token));
    if (c.phone) loginGuard.clear(c.phone);
    return { ok: true, user };
  }

  // ── setting up / switching off ──
  async function beginSetup(user) {
    if (!vault.ready) return { ok: false, status: 503, message: 'Two-factor sign-in is not available yet. Please try again later.' };
    if (user.twoFactor && user.twoFactor.enabled) return { ok: false, status: 409, message: 'Two-factor sign-in is already on. Turn it off first to set it up again.' };
    const secret = totp.generateSecret();
    await getDb().collection('users').updateOne({ _id: user._id }, { $set: { twoFactorPending: { secretEnc: vault.encrypt(secret, 'totp:' + String(user._id)), at: new Date(now()) } } });
    return { ok: true, secret };
  }
  async function finishSetup(user, code) {
    const fresh = await getDb().collection('users').findOne({ _id: user._id });
    if (fresh.twoFactor && fresh.twoFactor.enabled) return { ok: false, status: 409, message: 'Two-factor sign-in is already on.' };
    const secret = secretOf(fresh, 'twoFactorPending');
    if (!secret) return { ok: false, status: 409, message: 'Start the setup first.' };
    const step = totp.verify(secret, code, now());
    if (step == null) return { ok: false, status: 400, message: 'That code is not correct. Check the code in your authenticator app and try again.' };
    await getDb().collection('users').updateOne({ _id: user._id }, { $set: { twoFactor: { enabled: true, secretEnc: fresh.twoFactorPending.secretEnc, enabledAt: new Date(now()), lastStep: step } }, $unset: { twoFactorPending: '' } });
    await tell(user._id, { type: 'security', title: 'Two-factor sign-in is on', body: 'From now on signing in needs a code from your authenticator app.', data: { twoFactor: true } });
    return { ok: true };
  }
  async function turnOff(user, code) {
    if (!(user.twoFactor && user.twoFactor.enabled)) return { ok: false, status: 409, message: 'Two-factor sign-in is not on.' };
    const r = await checkCode(user, code);
    if (!r.ok) return { ok: false, status: 400, message: r.reused ? 'That code was already used. Wait for the next one.' : 'That code is not correct.' };
    await getDb().collection('users').updateOne({ _id: user._id }, { $unset: { twoFactor: '', twoFactorPending: '' } });
    dropChallengesOf(user._id);
    await tell(user._id, { type: 'security', title: 'Two-factor sign-in is off', body: 'Signing in needs only your password now. If you did not do this, change your password.', data: { twoFactor: false } });
    return { ok: true };
  }
  async function adminReset(userId) {
    const r = await getDb().collection('users').updateOne({ _id: userId }, { $unset: { twoFactor: '', twoFactorPending: '' } });
    dropChallengesOf(userId);
    if (r && r.matchedCount) await tell(userId, { type: 'security', title: 'Two-factor sign-in was turned off by support', body: 'Signing in needs only your password now. You can turn it on again in your profile.', data: { twoFactor: false } });
    return !!(r && r.matchedCount);
  }

  // ── what the Profile screen shows ──
  async function summary(user) {
    const sessions = await getDb().collection('sessions').find({ userId: String(user._id), replaced: { $ne: true } }).sort({ createdAt: -1 }).limit(1).toArray();
    const s = sessions[0]; const live_ = s && (!s.expiresAt || new Date(s.expiresAt).getTime() > now());
    return {
      events: await events(user._id, 20),
      activeDevice: live_ ? { since: new Date(s.createdAt).toISOString(), lastSeenAt: s.lastSeenAt ? new Date(s.lastSeenAt).toISOString() : null, device: parseDevice(s.device), ipMasked: s.ipMasked || '' } : null,
      twoFactor: { enabled: !!(user.twoFactor && user.twoFactor.enabled) },
      passwordChangedAt: user.passwordChangedAt ? new Date(user.passwordChangedAt).toISOString() : null,
    };
  }

  return { recordEvent, events, afterLogin, startChallenge, completeChallenge, dropChallengesOf, beginSetup, finishSetup, turnOff, adminReset, summary, setNotifier, parseDevice, maskIp, _challenges: challenges };
}
module.exports = { create, parseDevice, maskIp, CHALLENGE_MS, CHALLENGE_TRIES };
