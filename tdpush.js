'use strict';
// TAP DUEL MEMBER NOTIFICATIONS (push, through Firebase Cloud Messaging -- the same project and key the other apps on this VPS already use).
//
//  * The phone asks the member once (a small sheet in the app; if they say "Not now" it comes back after 6 hours) and, when they allow, registers its
//    push token here:  POST /push/register  {token}   (token = the document id, so registering again is a plain upsert).
//  * This file is the only sender. Every few seconds-to-minutes the VPS looks at each member who has a token and decides, from their wallet and their
//    last duel, whether one of the "calls" is due (to play, to deposit, to withdraw, the players waiting in the arena). EVENT messages go out at once:
//    a deposit that was credited, and the team rewards earned from the duels the member's team played (bundled, never one message per duel).
//  * Limits that keep it polite: no calls in the quiet hours (Kampala time), at most `dailyCap` calls per member per day, a cooldown per kind, and a
//    minimum gap between two calls. The owner switches each kind on or off, edits the words and the limits in Admin > Duels > Notifications.
//  * Messages are DATA-ONLY (title and body travel in `data`); the app's service worker is the only thing that shows them (so one event is never shown twice).
//  * Nothing here can move money. It only reads wallets and sends words.
const crypto = require('crypto');

const DEFAULTS = {
  enabled: true,
  arena: true, deposit: true, play: true, withdraw: true, reward: true, depositDone: true,
  arenaMin: 2,            // "players in the arena" is sent only when at least this many are waiting or playing right now
  withdrawAt: 1000,       // "you can withdraw" when the wallet reaches this (never below the smallest amount the withdrawal table allows)
  playIdleHours: 6,       // "calling to play" only for members who have not played or opened the app for this long
  dailyCap: 4,            // calls (not events) per member per day
  quietFrom: 22, quietTo: 7,   // no calls between these Kampala hours (equal numbers = no quiet hours)
  texts: {
    arena:    { title: 'Players are in the arena', body: '{n} players are waiting for a duel right now. Jump in and earn.' },
    deposit:  { title: 'Top up and play', body: 'Add funds to your wallet and start a duel. Deposits are credited in seconds.' },
    play:     { title: 'Your wallet is ready', body: 'You have {balance} in your wallet. Find an opponent and earn.' },
    withdraw: { title: 'You can withdraw', body: 'Your wallet has reached {balance}. Withdraw your earnings anytime.' }
  }
};
const COOLDOWN_H = { withdraw: 24, play: 12, deposit: 24, arena: 4 };   // per member, per kind
const MIN_GAP_H = 2;                                                       // between any two calls to one member
const ORDER = ['withdraw', 'play', 'deposit', 'arena'];
const REWARD_WINDOW_MS = Math.max(1000, Number(process.env.TAPDUEL_PUSH_REWARD_MS) || 5 * 60 * 1000);
const TICK_MS = Math.max(500, Number(process.env.TAPDUEL_PUSH_TICK_MS) || 60 * 1000);
const KAMPALA_MIN = 180;
const MAX_TOKENS_PER_USER = 5;
const FAKE = process.env.TAPDUEL_PUSH_FAKE === '1' && process.env.NODE_ENV !== 'production';   // tests: record what would be sent, send nothing

// The shared Firebase web app (public values: they are in every page that uses it). A secret named PUSH_WEB_CONFIG (JSON) or PUSH_VAPID_KEY overrides them.
const SHARED_WEB_CONFIG = { apiKey: 'AIzaSyCOij0DRicI7MKDEibIlFfm0n3dl_faOnM', authDomain: 'chnpetrol.firebaseapp.com', projectId: 'chnpetrol', storageBucket: 'chnpetrol.firebasestorage.app', messagingSenderId: '969724557876', appId: '1:969724557876:web:553284e329bdfd146a2861' };
const SHARED_VAPID = 'BOr_34ry9C1u2db466e-6lca-wrAUBgOXYn-P4Mr5f2vt5I-mNtjbakVVrcaxCZQaNw47jRdMV4vuOimFmUZtdY';
function webConfig() {
  let cfg = SHARED_WEB_CONFIG;
  try { if (process.env.PUSH_WEB_CONFIG) { const c = JSON.parse(process.env.PUSH_WEB_CONFIG); if (c && c.apiKey && c.projectId && c.messagingSenderId && c.appId) cfg = c; } } catch (_) {}
  return { config: cfg, vapidKey: String(process.env.PUSH_VAPID_KEY || SHARED_VAPID) };
}

const clampInt = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) && Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// What the owner stored, made safe: unknown keys dropped, numbers clamped, words trimmed. `texts` falls back kind by kind.
function cleanSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, out = JSON.parse(JSON.stringify(DEFAULTS));
  for (const k of ['enabled', 'arena', 'deposit', 'play', 'withdraw', 'reward', 'depositDone']) if (typeof r[k] === 'boolean') out[k] = r[k];
  out.arenaMin = clampInt(r.arenaMin, 1, 1000, DEFAULTS.arenaMin);
  out.withdrawAt = clampInt(r.withdrawAt, 100, 100000000, DEFAULTS.withdrawAt);
  out.playIdleHours = clampInt(r.playIdleHours, 0, 168, DEFAULTS.playIdleHours);
  out.dailyCap = clampInt(r.dailyCap, 1, 20, DEFAULTS.dailyCap);
  out.quietFrom = clampInt(r.quietFrom, 0, 23, DEFAULTS.quietFrom);
  out.quietTo = clampInt(r.quietTo, 0, 23, DEFAULTS.quietTo);
  for (const k of Object.keys(DEFAULTS.texts)) {
    const t = r.texts && r.texts[k] ? r.texts[k] : {};
    const title = clean(t.title, 60), body = clean(t.body, 160);
    if (title) out.texts[k].title = title;
    if (body) out.texts[k].body = body;
  }
  return out;
}
const fill = (s, vars) => String(s).replace(/\{(n|balance|amount)\}/g, (_, k) => vars[k] == null ? '' : String(vars[k]));
function inQuiet(s, nowMs) {
  if (s.quietFrom === s.quietTo) return false;
  const h = new Date(nowMs + KAMPALA_MIN * 60000).getUTCHours();
  return s.quietFrom < s.quietTo ? (h >= s.quietFrom && h < s.quietTo) : (h >= s.quietFrom || h < s.quietTo);
}
const dayKey = nowMs => new Date(nowMs + KAMPALA_MIN * 60000).toISOString().slice(0, 10);

module.exports = function mountTapDuelPush(ctx) {
  const { app, db, verifyAuth, verifyOwner, getSettings, fmtMoney, getMessaging, playersNow, lowestStake, minWithdraw, logAdminAction } = ctx;
  const err = (res, code, message) => res.status(code).json({ status: 'error', message });
  let _cache = null, _cacheAt = 0;
  async function settings() {
    if (_cache && Date.now() - _cacheAt < 15000) return _cache;
    try { const s = await db.collection('settings').doc('memberPush').get(); _cache = cleanSettings(s.exists ? s.data() : {}); } catch (_) { _cache = _cache || cleanSettings({}); }
    _cacheAt = Date.now(); return _cache;
  }
  const messaging = () => { try { return getMessaging && getMessaging(); } catch (_) { return null; } };
  const ready = () => FAKE || !!messaging();

  // ---------------------------------------------------------------- the phone's side
  app.get('/public/push-config', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const s = await settings(), w = webConfig();
    res.json({ status: 'success', enabled: !!(s.enabled && ready()), config: w.config, vapidKey: w.vapidKey });
  });
  app.post('/push/register', async (req, res) => {
    const uid = await verifyAuth(req); if (!uid) return err(res, 401, 'Please sign in again');
    const token = String(req.body && req.body.token || '').trim();
    if (!token || token.length < 20 || token.length > 4096 || /\s/.test(token)) return err(res, 400, 'Missing token');
    try {
      const ref = db.collection('pushTokens').doc(token), prev = await ref.get(), now = Date.now();
      await ref.set({ token, uid, createdAt: prev.exists && prev.data().createdAt || now, seenAt: now, ua: clean(req.headers['user-agent'], 120) });
      // a member keeps at most a handful of devices: the oldest registrations go
      const mine = (await db.collection('pushTokens').where('uid', '==', uid).get()).docs.map(d => d.data()).sort((a, b) => (b.seenAt || 0) - (a.seenAt || 0));
      for (const t of mine.slice(MAX_TOKENS_PER_USER)) await db.collection('pushTokens').doc(t.token).delete().catch(() => {});
      res.json({ status: 'success' });
    } catch (e) { err(res, 500, 'Could not turn on notifications'); }
  });
  app.post('/push/unregister', async (req, res) => {
    const uid = await verifyAuth(req); if (!uid) return err(res, 401, 'Please sign in again');
    const token = String(req.body && req.body.token || '').trim(); if (!token) return err(res, 400, 'Missing token');
    try {
      const ref = db.collection('pushTokens').doc(token), s = await ref.get();
      if (s.exists && s.data().uid === uid) await ref.delete();
      res.json({ status: 'success' });
    } catch (e) { err(res, 500, 'Could not turn off notifications'); }
  });

  // ---------------------------------------------------------------- the sender
  // Sends one notification to every device of every uid in `uids`; returns { sent, failed }. A token the push service says is gone is deleted.
  async function sendTo(uids, msg) {
    const want = new Set(uids); if (!want.size) return { sent: 0, failed: 0 };
    const tokens = [];
    if (want.size <= 20) { for (const u of want) (await db.collection('pushTokens').where('uid', '==', u).get()).docs.forEach(d => tokens.push(d.id)); }
    else (await db.collection('pushTokens').get()).docs.forEach(d => { if (want.has(d.data().uid)) tokens.push(d.id); });
    if (!tokens.length) return { sent: 0, failed: 0 };
    if (FAKE) return { sent: tokens.length, failed: 0 };
    const m = messaging(); if (!m) return { sent: 0, failed: tokens.length };
    const data = { title: clean(msg.title, 80), body: clean(msg.body, 200), tag: clean(msg.tag || msg.type || 'td', 40), type: clean(msg.type || 'td', 20), url: clean(msg.url || '/', 60) };
    let sent = 0, failed = 0; const stale = [];
    for (let i = 0; i < tokens.length; i += 500) {
      const chunk = tokens.slice(i, i + 500);
      try {
        const resp = await m.sendEach(chunk.map(t => ({ token: t, data, webpush: { headers: { Urgency: 'high', TTL: String(msg.ttl || 3600) } } })));
        resp.responses.forEach((r, j) => {
          if (r.success) sent++; else { failed++; const c = r.error && r.error.code; if (c === 'messaging/registration-token-not-registered' || c === 'messaging/invalid-registration-token') stale.push(chunk[j]); }
        });
      } catch (e) { failed += chunk.length; console.warn('Member push failed (non-critical):', e.message); }
    }
    if (stale.length) await Promise.all(stale.map(t => db.collection('pushTokens').doc(t).delete().catch(() => {})));
    return { sent, failed };
  }
  async function log(type, title, res, extra) {
    try { await db.collection('pushLog').doc(Date.now() + '-' + crypto.randomBytes(3).toString('hex')).set(Object.assign({ at: Date.now(), type, title: clean(title, 80), sent: res.sent, failed: res.failed }, extra || {})); } catch (_) {}
  }

  // ---------------------------------------------------------------- events (sent at once)
  const rewardsWait = new Map();   // uid -> { amount, n, first }
  function onDeposit(uid, amount) {
    (async () => {
      const s = await settings(); if (!s.enabled || !s.depositDone) return;
      const r = await sendTo([uid], { type: 'deposit', tag: 'td-dep', url: '/?go=account', title: 'Deposit received', body: fmtMoney(amount) + ' was added to your wallet.' });
      if (r.sent || r.failed) await log('deposit-done', 'Deposit received', r);
    })().catch(() => {});
  }
  function onReward(uid, amount) {
    const w = rewardsWait.get(uid) || { amount: 0, n: 0, first: Date.now() };
    w.amount += Number(amount) || 0; w.n++; rewardsWait.set(uid, w);
  }
  async function flushRewards(force) {
    const s = await settings(), now = Date.now(), due = [];
    for (const [uid, w] of rewardsWait) if (force || now - w.first >= REWARD_WINDOW_MS) due.push([uid, w]);
    for (const [uid] of due) rewardsWait.delete(uid);
    if (!s.enabled || !s.reward) return 0;
    let n = 0;
    for (const [uid, w] of due) {
      const r = await sendTo([uid], { type: 'reward', tag: 'td-reward', url: '/?go=team', title: 'Team reward', body: 'You earned ' + fmtMoney(w.amount) + ' in team rewards from ' + w.n + (w.n === 1 ? ' first deposit' : ' first deposits') + ' made by your team.' });
      if (r.sent || r.failed) { await log('reward', 'Team reward', r, { amount: w.amount }); n++; }
    }
    return n;
  }

  // ---------------------------------------------------------------- the calls (decided by the VPS every minute)
  let _busy = false;
  async function tick(nowMs, opts) {
    if (_busy) return { skipped: true }; _busy = true;
    const now = nowMs || Date.now(), out = { sent: { withdraw: 0, play: 0, deposit: 0, arena: 0 }, rewards: 0 };
    try {
      out.rewards = await flushRewards(opts && opts.flushRewards);
      const s = await settings(); if (!s.enabled || !ready()) return out;
      if (inQuiet(s, now) && !(opts && opts.ignoreQuiet)) return out;
      const kinds = ORDER.filter(k => s[k]); if (!kinds.length) return out;
      const sett = await getSettings(), stake = lowestStake(sett), minW = Math.max(s.withdrawAt, minWithdraw(sett)), online = playersNow();
      const toks = (await db.collection('pushTokens').get()).docs.map(d => d.data()), byUid = new Map();
      for (const t of toks) { const a = byUid.get(t.uid) || { seen: 0 }; a.seen = Math.max(a.seen, t.seenAt || 0); byUid.set(t.uid, a); }
      const day = dayKey(now), batches = {};
      for (const [uid, info] of byUid) {
        const us = await db.collection('users').doc(uid).get(); if (!us.exists) continue;
        const u = us.data(); if (u.status === 'banned') continue;
        const ps = await db.collection('pushState').doc(uid).get(), st = ps.exists ? ps.data() : {};
        const count = st.day === day ? (Number(st.count) || 0) : 0, last = st.last || {};
        if (count >= s.dailyCap) continue;
        if (now - (Number(st.any) || 0) < MIN_GAP_H * 3600000) continue;
        const bal = Number(u.walletBalance) || 0, active = Math.max(Number(u.duelLastAt) || 0, info.seen);
        const idleH = (now - active) / 3600000;
        let pick = null;
        for (const k of kinds) {
          if (now - (Number(last[k]) || 0) < COOLDOWN_H[k] * 3600000) continue;
          if (k === 'withdraw' && bal >= minW) pick = k;
          else if (k === 'play' && bal >= stake && idleH >= s.playIdleHours) pick = k;
          else if (k === 'deposit' && bal < stake && idleH >= 1) pick = k;
          else if (k === 'arena' && online >= s.arenaMin && bal >= stake && idleH >= 0.33) pick = k;
          if (pick) break;
        }
        if (!pick) continue;
        (batches[pick] = batches[pick] || []).push({ uid, bal });
        await db.collection('pushState').doc(uid).set({ day, count: count + 1, any: now, last: Object.assign({}, last, { [pick]: now }) });
      }
      for (const k of Object.keys(batches)) {
        const t = s.texts[k]; let sent = 0, failed = 0;
        for (const m of batches[k]) {
          const r = await sendTo([m.uid], { type: k, tag: 'td-' + k, url: k === 'withdraw' ? '/?go=withdraw' : k === 'deposit' ? '/?go=deposit' : '/', title: fill(t.title, { n: online, balance: fmtMoney(m.bal) }), body: fill(t.body, { n: online, balance: fmtMoney(m.bal) }) });
          sent += r.sent; failed += r.failed;
        }
        out.sent[k] = sent; if (sent || failed) await log(k, t.title, { sent, failed }, { members: batches[k].length });
      }
      if (now - (tick._trim || 0) > 30 * 60000) {   // keep the log a week long, the per-member bookkeeping two days
        tick._trim = now;
        const old = (await db.collection('pushLog').where('at', '<', now - 7 * 86400000).get().catch(() => ({ docs: [] }))).docs;
        for (const d of old.slice(0, 500)) await d.ref.delete().catch(() => {});
      }
      return out;
    } catch (e) { console.warn('Member push tick:', e.message); return out; } finally { _busy = false; }
  }
  function start() { const t = setInterval(() => { tick().catch(() => {}); }, TICK_MS); if (t.unref) t.unref(); }

  // ---------------------------------------------------------------- the owner
  app.get('/admin/push', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const s = await settings(), toks = (await db.collection('pushTokens').get()).docs, users = new Set(toks.map(d => d.data().uid));
      const log2 = (await db.collection('pushLog').orderBy('at', 'desc').limit(30).get().catch(() => ({ docs: [] }))).docs.map(d => d.data());
      res.json({ status: 'success', settings: s, defaults: DEFAULTS, ready: ready(), project: webConfig().config.projectId, devices: toks.length, members: users.size, log: log2, online: playersNow(), lowestStake: lowestStake(await getSettings()) });
    } catch (e) { err(res, 500, 'Could not load notifications'); }
  });
  app.post('/admin/push/save', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    try {
      const clean2 = cleanSettings(req.body && req.body.settings);
      await db.collection('settings').doc('memberPush').set(clean2); _cache = clean2; _cacheAt = Date.now();
      try { logAdminAction && logAdminAction(req, 'member-push-settings', {}); } catch (_) {}
      res.json({ status: 'success', settings: clean2 });
    } catch (e) { err(res, 500, 'Could not save'); }
  });
  // Send one message now: to everybody who allowed notifications, or only to the devices of one phone number (a test).
  app.post('/admin/push/send', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    const title = clean(req.body && req.body.title, 60), body = clean(req.body && req.body.body, 160);
    if (!title || !body) return err(res, 400, 'Write a title and a message');
    if (!ready()) return err(res, 409, 'Notifications are not set up on this server yet (the Firebase key is missing)');
    try {
      let uids;
      const phone = clean(req.body && req.body.phone, 20).replace(/[^\d+]/g, '');
      if (phone) {
        const q = await db.collection('users').where('phone', '==', phone.startsWith('+') ? phone : (phone.startsWith('256') ? '+' + phone : '+256' + phone.replace(/^0/, ''))).get();
        uids = q.docs.map(d => d.id); if (!uids.length) return err(res, 404, 'No member with that number');
      } else uids = [...new Set((await db.collection('pushTokens').get()).docs.map(d => d.data().uid))];
      const r = await sendTo(uids, { type: 'note', tag: 'td-note-' + Date.now(), url: '/', title, body, ttl: 86400 });
      await log('broadcast', title, r, { members: uids.length });
      res.json({ status: 'success', sent: r.sent, failed: r.failed, members: uids.length });
    } catch (e) { err(res, 500, 'Could not send'); }
  });
  // Run the decision pass now (handy for a test; the normal pass runs every minute).
  app.post('/admin/push/run', async (req, res) => {
    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');
    const at = FAKE && req.body && Number(req.body.at) > 0 ? Number(req.body.at) : Date.now();   // (tests only: pretend it is later)
    const r = await tick(at, { flushRewards: true, ignoreQuiet: !!(req.body && req.body.ignoreQuiet) });
    res.json({ status: 'success', result: r });
  });

  return { start, tick, onDeposit, onReward, sendTo, _flush: flushRewards };
};
module.exports.cleanSettings = cleanSettings;
module.exports.DEFAULTS = DEFAULTS;
module.exports.inQuiet = inQuiet;
