// In-app notifications (the bell). Everything else calls `notifier.notify(userId, { type, title, body, data, dedupeKey })` and must not care how it is stored.
//
// Collection `notifications`: { userId, type, title, body, data, createdAt (Date), readAt (Date|null), dedupeKey? }.
//   indexes (db.js): (userId, createdAt), unique partial (userId, dedupeKey), TTL on createdAt = 90 days.
// Collection `notificationPrefs`: { userId, muted: [type...] }  (only the types in MUTABLE can be muted).
// A muted type is simply not created (no row, no live event). notify() NEVER throws into its caller: a failed bell must not break a trade or a payment.
// Live: every created notification is pushed to the user as the SSE event 'notification' (same fields as the list rows).
'use strict';
const { ObjectId } = require('mongodb');

const TYPES = ['trade', 'bot', 'link', 'marketing', 'security', 'payment', 'subscription', 'announcement', 'maintenance', 'support'];
const MUTABLE = ['trade', 'bot', 'link', 'marketing'];          // a user may switch these off
const ALWAYS_ON = TYPES.filter((t) => !MUTABLE.includes(t));      // security, payment, subscription, announcement, maintenance, support (a reply from the support team)
const MAX_LIMIT = 100;

const iso = (d) => (d ? new Date(d).toISOString() : null);
const publicNote = (n) => ({ id: String(n._id), type: n.type, title: n.title, body: n.body || '', data: n.data || null, createdAt: iso(n.createdAt), readAt: iso(n.readAt) });
const cleanText = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanData = (d) => { if (d == null || typeof d !== 'object') return null; try { const s = JSON.stringify(d); return s.length > 2000 ? null : JSON.parse(s); } catch (_) { return null; } };
const { encodeCursor, decodeCursor, afterCursor } = require('./paging');

function create({ getDb, live, phone = null, now = () => Date.now(), log = console }) {
  const col = () => getDb().collection('notifications');
  const prefs = () => getDb().collection('notificationPrefs');
  const inflight = new Set();

  async function mutedOf(uid) { const p = await prefs().findOne({ userId: String(uid) }); return Array.isArray(p && p.muted) ? p.muted : []; }
  const build = (uid, { type, title, body, data, dedupeKey }) => ({ userId: String(uid), type, title: cleanText(title, 120), body: cleanText(body, 500), data: cleanData(data), createdAt: new Date(now()), readAt: null, ...(dedupeKey ? { dedupeKey: String(dedupeKey).slice(0, 160) } : {}) });
  const valid = (p) => p && TYPES.includes(p.type) && cleanText(p.title, 120);
  const push = (uid, doc) => { try { if (live && live.publish) live.publish('user:' + uid, 'notification', publicNote(doc)); } catch (_) { /* live is best effort */ } try { if (phone) phone.push(uid, publicNote(doc)); } catch (_) { /* so is the phone (push.js) */ } };

  // One notification for one user. Returns the public row, or null (muted, duplicate, invalid, or failed).
  async function notify(userId, payload) {
    try {
      const uid = String(userId || ''); if (!uid || !valid(payload)) return null;
      if (MUTABLE.includes(payload.type) && (await mutedOf(uid)).includes(payload.type)) return null;
      const flight = payload.dedupeKey ? uid + '|' + String(payload.dedupeKey).slice(0, 160) : null;
      if (flight) { if (inflight.has(flight)) return null; inflight.add(flight); }   // two callers racing in this process: only one goes on
      try {
        if (payload.dedupeKey && await col().findOne({ userId: uid, dedupeKey: String(payload.dedupeKey).slice(0, 160) })) return null;
        const doc = build(uid, payload);
        try { const r = await col().insertOne(doc); doc._id = r.insertedId; }
        catch (e) { if (e && e.code === 11000) return null; throw e; }   // the unique (userId, dedupeKey) index is the backstop (also across processes)
        push(uid, doc);
        return publicNote(doc);
      } finally { if (flight) inflight.delete(flight); }
    } catch (e) { try { log.error('notify failed:', e && e.message); } catch (_) { /* ignore */ } return null; }
  }

  // The same notification for many users at once (announcements): one batch insert per call, in pieces of 1000. Returns how many were created.
  // Muted users (for a mutable type) are skipped. A dedupeKey, if given, is made per user (`${dedupeKey}`), so running a half-finished batch again never doubles anyone.
  async function notifyAll(userIds, payload) {
    try {
      if (!Array.isArray(userIds) || !valid(payload)) return 0;
      let ids = [...new Set(userIds.map(String))];
      if (MUTABLE.includes(payload.type)) { const muted = new Set((await prefs().find({}).limit(200000).toArray()).filter((p) => Array.isArray(p.muted) && p.muted.includes(payload.type)).map((p) => p.userId)); ids = ids.filter((x) => !muted.has(x)); }
      if (payload.dedupeKey) { const have = new Set((await col().find({ dedupeKey: String(payload.dedupeKey).slice(0, 160), userId: { $in: ids } }).toArray()).map((x) => x.userId)); ids = ids.filter((x) => !have.has(x)); }
      let made = 0;
      for (let i = 0; i < ids.length; i += 1000) {
        const docs = ids.slice(i, i + 1000).map((uid) => build(uid, payload));
        await col().insertMany(docs, { ordered: false }).catch((e) => { if (!(e && (e.code === 11000 || (e.writeErrors || []).every((w) => w.code === 11000)))) throw e; });
        for (const d of docs) push(d.userId, d);
        made += docs.length;
      }
      return made;
    } catch (e) { try { log.error('notifyAll failed:', e && e.message); } catch (_) { /* ignore */ } return 0; }
  }

  async function list(userId, { cursor, limit } = {}) {
    const uid = String(userId); const n = Math.min(Math.max(parseInt(limit, 10) || 30, 1), MAX_LIMIT);
    const filter = { userId: uid };
    const c = cursor ? decodeCursor(cursor) : null;
    if (cursor && !c) return { ok: false, status: 400, message: 'That page marker is not valid.' };
    if (c) Object.assign(filter, afterCursor(c));
    const rows = await col().find(filter).sort({ createdAt: -1, _id: -1 }).limit(n + 1).toArray();
    const page = rows.slice(0, n);
    return { ok: true, notifications: page.map(publicNote), nextCursor: rows.length > n ? encodeCursor(page[page.length - 1]) : null, unread: await unreadCount(uid) };
  }
  const unreadCount = (userId) => col().countDocuments({ userId: String(userId), readAt: null });

  // ids (max 200) or all:true. Only the user's own rows can change. Returns the new unread count.
  async function markRead(userId, { ids, all } = {}) {
    const uid = String(userId); const at = new Date(now());
    if (all === true) await col().updateMany({ userId: uid, readAt: null }, { $set: { readAt: at } });
    else if (Array.isArray(ids)) {
      const oids = ids.slice(0, 200).map((x) => { try { return new ObjectId(String(x)); } catch (_) { return null; } }).filter(Boolean);
      if (oids.length) await col().updateMany({ userId: uid, readAt: null, _id: { $in: oids } }, { $set: { readAt: at } });
    }
    return { unread: await unreadCount(uid) };
  }

  // muted: list of types. Immutable ones (security, payment, subscription, announcement, maintenance) are refused.
  async function setMuted(userId, muted) {
    if (!Array.isArray(muted)) return { ok: false, status: 400, message: 'Send the list of types to mute, for example {"muted":["trade"]}.' };
    const want = [...new Set(muted.map((x) => String(x)))];
    const bad = want.filter((t) => !MUTABLE.includes(t));
    if (bad.length) return { ok: false, status: 400, message: `These cannot be muted: ${bad.join(', ')}. You can mute: ${MUTABLE.join(', ')}.` };
    await prefs().updateOne({ userId: String(userId) }, { $set: { userId: String(userId), muted: want, updatedAt: new Date(now()) } }, { upsert: true });
    return { ok: true, muted: want };
  }

  return { notify, notifyAll, list, unreadCount, markRead, setMuted, mutedOf, publicNote, TYPES, MUTABLE, ALWAYS_ON };
}
module.exports = { create, TYPES, MUTABLE, ALWAYS_ON };
