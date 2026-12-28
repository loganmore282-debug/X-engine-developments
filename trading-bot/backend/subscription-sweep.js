// The scheduled check (owner): a plan that has run out is closed automatically, and its bot is switched OFF.
//
// IMPORTANT, by design: this file does not know the broker connector at all. It only changes OUR records (botRunning = false) and tells the
// user. It cannot close, edit or delete an open trade, so every position keeps the stop-loss and take-profit that were set at the broker.
// New trades stop because the bot is off (and the engine runner must also refuse users whose plan is not active: see `isActive`).
'use strict';
const live = require('./live');

const isActive = (user, now = Date.now()) => !!(user && user.subscriptionUntil && new Date(user.subscriptionUntil).getTime() > now);

// The bell (notifications.js): set once by the server. Optional; a failing notification never stops the sweep.
let defaultNotify = null;
const setNotifier = (fn) => { defaultNotify = fn; };
const DAY = 86400000;

async function sweep({ getDb, now = () => Date.now(), publish = live.publish, limit = 500, notify } = {}) {
  const t = now(); const db = getDb(); const tell = async (uid, payload) => { const f = notify || defaultNotify; if (!f) return; try { await f(String(uid), payload); } catch (_) { /* best effort */ } };
  // Bots that are ON for a user whose plan is over (or was removed).
  const running = await db.collection('brokerAccounts').find({ botRunning: true }, { projection: { userId: 1 } }).limit(limit).toArray();
  let stopped = 0;
  for (const row of running) {
    let user = null;
    try { user = await db.collection('users').findOne({ _id: new (require('mongodb').ObjectId)(row.userId) }); } catch (_) { user = null; }
    if (user && isActive(user, t)) continue;
    // Atomic: only the sweep that really flips it announces it.
    const r = await db.collection('brokerAccounts').updateOne({ userId: row.userId, botRunning: true }, { $set: { botRunning: false, botStoppedReason: user ? 'subscription_expired' : 'account_removed', botStoppedAt: new Date(t) } });
    if (!((r.modifiedCount != null ? r.modifiedCount : r.matchedCount) > 0)) continue;
    stopped += 1;
    await tell(row.userId, { type: 'bot', title: user ? 'Bot stopped: your plan ended' : 'Bot stopped', body: 'The bot stopped opening new trades. Trades you already have keep their stop-loss and take-profit at your broker.', data: { running: false, reason: user ? 'subscription_expired' : 'account_removed' } });
    try { publish('user:' + row.userId, 'bot', { running: false, reason: 'subscription_expired', message: 'Your activation has expired, so the bot has stopped opening new trades. Trades you already have keep their stop-loss and take-profit.' }); publish('admin', 'bot', { userId: row.userId, running: false, reason: 'subscription_expired' }); } catch (_) { /* best effort */ }
  }
  // Plans about to end: ONE notice per threshold (7, 3 and 1 day before), the tightest one that applies. The key holds the end time, so a renewal starts a new round.
  const soon = await db.collection('users').find({ subscriptionUntil: { $gt: new Date(t), $lte: new Date(t + 7 * DAY) } }).limit(2000).toArray();
  let warned = 0;
  for (const u of soon) {
    const until = new Date(u.subscriptionUntil).getTime(); const left = until - t;
    const days = left <= DAY ? 1 : left <= 3 * DAY ? 3 : 7;
    const marker = `${days}:${until}`; if (u.expiryNoticeKey === marker) continue;   // already told for this threshold (saves a lookup every minute)
    await tell(u._id, { type: 'subscription', title: days === 1 ? 'Your plan ends within a day' : `Your plan ends in ${days} days`, body: `Your activation ends on ${new Date(until).toISOString().slice(0, 10)}. When it ends the bot stops opening new trades; trades you already have keep their stop-loss and take-profit. Renew in the Plan tab.`, data: { until: new Date(until).toISOString(), daysLeft: days }, dedupeKey: `sub_expiring_${days}:${until}` });
    await db.collection('users').updateOne({ _id: u._id }, { $set: { expiryNoticeKey: marker } });
    warned += 1;
  }
  // People whose plan ended since the last pass (before the marker below is set, so each is told once).
  const endedNow = await db.collection('users').find({ subscriptionUntil: { $lte: new Date(t) }, subscriptionExpiredAt: { $exists: false } }).limit(2000).toArray();
  for (const u of endedNow) await tell(u._id, { type: 'subscription', title: 'Your plan has ended', body: 'The bot has stopped opening new trades. Trades you already have keep their stop-loss and take-profit. Renew in the Plan tab to start again.', data: { until: new Date(u.subscriptionUntil).toISOString() }, dedupeKey: `sub_expired:${new Date(u.subscriptionUntil).getTime()}` });
  // Mark plans that just ended once (so the admin and the dashboard can say "expired on ...").
  const ended = await db.collection('users').updateMany({ subscriptionUntil: { $lte: new Date(t) }, subscriptionExpiredAt: { $exists: false } }, { $set: { subscriptionExpiredAt: new Date(t) } });
  return { stopped, warned, markedExpired: (ended.modifiedCount != null ? ended.modifiedCount : ended.matchedCount) || 0 };
}
module.exports = { sweep, isActive, setNotifier };
