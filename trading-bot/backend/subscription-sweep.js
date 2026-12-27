// The scheduled check (owner): a plan that has run out is closed automatically, and its bot is switched OFF.
//
// IMPORTANT, by design: this file does not know the broker connector at all. It only changes OUR records (botRunning = false) and tells the
// user. It cannot close, edit or delete an open trade, so every position keeps the stop-loss and take-profit that were set at the broker.
// New trades stop because the bot is off (and the engine runner must also refuse users whose plan is not active: see `isActive`).
'use strict';
const live = require('./live');

const isActive = (user, now = Date.now()) => !!(user && user.subscriptionUntil && new Date(user.subscriptionUntil).getTime() > now);

async function sweep({ getDb, now = () => Date.now(), publish = live.publish, limit = 500 } = {}) {
  const t = now(); const db = getDb();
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
    try { publish('user:' + row.userId, 'bot', { running: false, reason: 'subscription_expired', message: 'Your activation has expired, so the bot has stopped opening new trades. Trades you already have keep their stop-loss and take-profit.' }); publish('admin', 'bot', { userId: row.userId, running: false, reason: 'subscription_expired' }); } catch (_) { /* best effort */ }
  }
  // Mark plans that just ended once (so the admin and the dashboard can say "expired on ...").
  const ended = await db.collection('users').updateMany({ subscriptionUntil: { $lte: new Date(t) }, subscriptionExpiredAt: { $exists: false } }, { $set: { subscriptionExpiredAt: new Date(t) } });
  return { stopped, markedExpired: (ended.modifiedCount != null ? ended.modifiedCount : ended.matchedCount) || 0 };
}
module.exports = { sweep, isActive };
