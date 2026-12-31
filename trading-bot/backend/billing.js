// Paying for the bot with MarzPay (MTN / Airtel mobile money), and the subscription that payment buys.
// Same money-safety rules as the Shule Notes payments (they are battle-tested there):
//  * The SERVER picks the price (from the plan), never the browser.
//  * Time is added ONLY after MarzPay itself says the money arrived: the webhook is just a nudge, and every "paid" is
//    asked again from MarzPay's own status endpoint before anything is granted.
//  * A payment turns pending -> paid with ONE atomic update that only one caller can win, so a webhook and a status check
//    arriving together can never grant twice.
//  * Paying again while a subscription is still running adds the days on top of what is left.
// A subscription is `users.subscriptionUntil` (a date). The bot only OPENS new trades while it is in the future.
'use strict';
const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const { getDb } = require('./db');

const MARZPAY_BASE = 'https://wallet.wearemarz.com/api/v1';
const MARZ_TIMEOUT = 20000;
const PENDING_LABEL_AFTER_MS = 15 * 60 * 1000; // a prompt nobody approved is shown as "expired" (a late approval still counts)
const DAY = 86400000;

// The activation is ANNUAL (owner): one plan of 365 days. The dollar price is a PLACEHOLDER the owner edits in the admin panel
// (Settings > Plans); price 0 = not sold by mobile money.
const DEFAULT_PLANS = [
  { id: 'year', name: 'Annual activation', price: 0, usd: 120, days: 365, active: true },
];

function planList(settings) { return Array.isArray(settings.plans) && settings.plans.length ? settings.plans : DEFAULT_PLANS; }
const activePlans = (settings) => planList(settings).filter((p) => p.active !== false);

// Returns { ok, plans } with a clean list, or { ok:false, message }.
function cleanPlans(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 8) return { ok: false, message: 'Add between 1 and 8 plans' };
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    const id = String((raw && raw.id) || '').trim().toLowerCase();
    if (!/^[a-z0-9]{1,12}$/.test(id)) return { ok: false, message: 'Each plan needs a short code of letters and numbers' };
    if (seen.has(id)) return { ok: false, message: 'Two plans have the same code' };
    seen.add(id);
    const name = String(raw.name || '').trim().slice(0, 30);
    if (!name) return { ok: false, message: 'Every plan needs a name' };
    // price = Uganda shillings by mobile money (0 = not sold that way); usd = US dollars on the blockchain (0 = not sold that way).
    const price = raw.price === undefined || raw.price === '' ? 0 : Number(raw.price);
    if (!Number.isInteger(price) || (price !== 0 && (price < 500 || price > 20000000))) return { ok: false, message: `"${name}": the shilling price must be 0 or a whole number from 500 to 20,000,000` };
    const usd = raw.usd === undefined || raw.usd === '' ? 0 : Number(raw.usd);
    if (!Number.isFinite(usd) || usd < 0 || usd > 100000 || Math.round(usd * 100) / 100 !== usd) return { ok: false, message: `"${name}": the dollar price must be 0 or an amount up to 100,000 with at most 2 decimals` };
    if (price === 0 && usd === 0) return { ok: false, message: `"${name}" needs a price in shillings or in dollars` };
    const days = Number(raw.days);
    if (!Number.isInteger(days) || days < 1 || days > 730) return { ok: false, message: `"${name}": the length must be from 1 to 730 days` };
    out.push({ id, name, price, usd, days, active: raw.active !== false });
  }
  if (!out.some((p) => p.active)) return { ok: false, message: 'Keep at least one plan switched on' };
  return { ok: true, plans: out };
}

// ── the subscription ───────────────────────────────────────────────────────
const ms = (d) => (d ? new Date(d).getTime() : 0);
const subscriptionUntil = (user) => (user && user.subscriptionUntil ? new Date(user.subscriptionUntil) : null);
function hasSubscription(user, now = new Date()) { return ms(user && user.subscriptionUntil) > now.getTime(); }

// One grant at a time per user, so two payments landing together add up instead of overwriting each other.
const chains = new Map();
function grantDays(userId, days, now = new Date()) {
  const key = String(userId);
  const run = async () => {
    const users = getDb().collection('users');
    const id = new ObjectId(key);
    const user = await users.findOne({ _id: id });
    if (!user) throw new Error('User not found');
    const from = Math.max(now.getTime(), ms(user.subscriptionUntil));
    const until = new Date(from + days * DAY);
    await users.updateOne({ _id: id }, { $set: { subscriptionUntil: until }, $unset: { subscriptionExpiredAt: '' } });
    require('./live').publish('user:' + key, 'subscription', { until: until.toISOString(), subscribed: until.getTime() > Date.now() });
    return { until };
  };
  const next = (chains.get(key) || Promise.resolve()).catch(() => {}).then(run);
  chains.set(key, next);
  next.finally(() => { if (chains.get(key) === next) chains.delete(key); }).catch(() => {});
  return next;
}

// ── MarzPay ─────────────────────────────────────────────────────────────────
const SUCCESS = ['completed', 'successful', 'success', 'paid'];
const FAILURE = ['failed', 'cancelled', 'canceled', 'error', 'declined', 'rejected', 'expired'];
function normalizeStatus(raw) {
  const s = String(raw || '').toLowerCase();
  if (SUCCESS.includes(s)) return 'paid';
  if (FAILURE.includes(s)) return 'failed';
  return 'pending';
}
// The key is entered in the admin panel as the credentials string MarzPay gives (already base64), or as user:key.
function credentialsFor(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  return k.includes(':') ? Buffer.from(k).toString('base64') : k;
}
function makeMarz({ getKey, fetchImpl = fetch }) {
  const headers = async () => ({ Authorization: `Basic ${credentialsFor(await getKey())}`, 'Content-Type': 'application/json' });
  return {
    async configured() { return !!credentialsFor(await getKey()); },
    async collect({ amount, phone, reference, description, callbackUrl }) {
      const attempt = async (withCallback) => {
        const payload = { amount: Number(amount), phone_number: phone, country: 'UG', reference, description: description || 'Trading bot plan' };
        if (withCallback && callbackUrl) payload.callback_url = callbackUrl;
        const resp = await fetchImpl(`${MARZPAY_BASE}/collect-money`, { method: 'POST', signal: AbortSignal.timeout(MARZ_TIMEOUT), headers: await headers(), body: JSON.stringify(payload) });
        let data = {};
        try { data = await resp.json(); } catch (_) { /* not JSON */ }
        const sandbox = data.status === 'sandbox' || (data.data && data.data.collection && data.data.collection.mode === 'sandbox');
        const ok = data.status === 'success' || sandbox;
        let detail = '';
        if (!ok && data.errors && typeof data.errors === 'object') detail = Object.entries(data.errors).map(([k, v]) => `${k}: ${[].concat(v).join(' ')}`).join('; ');
        return { ok, sandbox, uuid: (data.data && data.data.transaction && data.data.transaction.uuid) || null, message: data.message || '', detail, http: resp.status };
      };
      let r = await attempt(true);
      if (!r.ok && callbackUrl) r = await attempt(false); // the callback address is only a convenience
      if (!r.ok) console.error('MarzPay refused the payment request:', r.http, r.message, r.detail);
      return r;
    },
    // 'paid' | 'failed' | 'pending' | '' (could not be read right now)
    async status(uuid) {
      try {
        const resp = await fetchImpl(`${MARZPAY_BASE}/collect-money/${encodeURIComponent(uuid)}`, { signal: AbortSignal.timeout(MARZ_TIMEOUT), headers: await headers() });
        const d = await resp.json();
        const raw = (d && d.data && d.data.transaction && d.data.transaction.status) || (d && d.transaction && d.transaction.status) || (d && d.status) || '';
        return raw ? normalizeStatus(raw) : '';
      } catch (_) { return ''; }
    },
  };
}
// MTN and Airtel Uganda only. Returns { ok, local, intl } (0772123456 / +256772123456).
function mobileMoneyPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  let local = '';
  if (/^256\d{9}$/.test(digits)) local = '0' + digits.slice(3);
  else if (/^0\d{9}$/.test(digits)) local = digits;
  else if (/^\d{9}$/.test(digits)) local = '0' + digits;
  if (!/^0(7[0-9]|39|20)\d{7}$/.test(local)) return { ok: false };
  return { ok: true, local, intl: '+256' + local.slice(1) };
}

// ── granting ────────────────────────────────────────────────────────────────
// The payment is already marked paid; make sure the user has the days (once, even if called twice).
async function ensureGranted(paymentId) {
  const col = getDb().collection('payments');
  const claim = await col.updateOne({ _id: paymentId, status: 'paid', granted: false }, { $set: { granted: true } });
  if (!claim.matchedCount) return false;
  try {
    const p = await col.findOne({ _id: paymentId });
    const g = await grantDays(p.userId, p.days);
    await col.updateOne({ _id: paymentId }, { $set: { grantedUntil: g.until } });
    return true;
  } catch (e) {
    await col.updateOne({ _id: paymentId }, { $set: { granted: false } }); // an admin can press "Check again"
    throw e;
  }
}
// Money confirmed by MarzPay: flip to paid (only one caller wins) and grant.
async function completePayment(paymentId) {
  const col = getDb().collection('payments');
  const won = await col.updateOne({ _id: paymentId, status: { $in: ['pending', 'expired', 'confirming'] } }, { $set: { status: 'paid', paidAt: new Date(), granted: false } });
  if (won.matchedCount) await ensureGranted(paymentId);
  else await ensureGranted(paymentId).catch(() => {}); // already paid: finish a grant that failed earlier
  const done = await col.findOne({ _id: paymentId });
  if (won.matchedCount && done) announcePayment(done);
  return done;
}
async function failPayment(paymentId, reason) {
  const r = await getDb().collection('payments').updateOne({ _id: paymentId, status: { $in: ['pending', 'expired', 'confirming'] } }, { $set: { status: 'failed', failedAt: new Date(), failureReason: String(reason || 'Payment was not completed').slice(0, 200) } });
  if (r.matchedCount) { const p = await getDb().collection('payments').findOne({ _id: paymentId }); if (p) announcePayment(p); }
}
// Tells the screens about a payment that just changed. The USER hears about their own payment only (their own channel);
// the ADMIN panel hears about every one, with `review: true` when a human has to look at it.
//   user  'payment': { id, status, confirmations, note, txid }
//   admin 'payment': { id, status, user (name), amount, currency, planName, confirmations, review }
// The bell (notifications.js): set once by the server. Optional; never allowed to disturb a payment.
let payNotify = null;
const setNotifier = (fn) => { payNotify = fn; };
function tellPayment(p) {
  if (!payNotify) return;
  const id = String(p._id);
  const run = (payload) => { try { Promise.resolve(payNotify(String(p.userId), payload)).catch(() => {}); } catch (_) { /* ignore */ } };
  if (p.status === 'paid') run({ type: 'payment', title: 'Payment confirmed', body: `Your payment for ${p.planName || 'your plan'} was received and your activation is on.`, data: { paymentId: id, status: 'paid' }, dedupeKey: 'payment_paid:' + id });
  else if (p.needsReview === true && (p.status === 'pending' || p.status === 'confirming')) run({ type: 'payment', title: 'Your payment needs a look', body: `${String(p.verifyNote || 'We could not match your payment automatically.').slice(0, 200)} Our team will check it, or contact support.`, data: { paymentId: id, status: p.status }, dedupeKey: 'payment_review:' + id });
}
function announcePayment(p) {
  tellPayment(p);
  const live = require('./live');
  const note = String(p.failureReason || p.verifyNote || '').slice(0, 300);
  live.publish('user:' + p.userId, 'payment', { id: String(p._id), status: p.status, confirmations: p.confirmations || 0, note, txid: p.txid || null });
  const review = p.needsReview === true && (p.status === 'pending' || p.status === 'confirming');
  getDb().collection('users').findOne({ _id: ObjectId.isValid(p.userId) ? new ObjectId(p.userId) : null }).then((u) => {
    live.publish('admin', 'payment', { id: String(p._id), status: p.status, user: (u && u.name) || 'A user', amount: p.amount || 0, currency: p.currency || 'UGX', planName: p.planName || '', confirmations: p.confirmations || 0, review });
  }).catch(() => {});
}
// Ask MarzPay what happened to one pending payment, and act on a final answer.
async function refreshPayment(payment, marz) {
  if (!payment || payment.method === 'crypto' || (payment.status !== 'pending' && payment.status !== 'expired')) return payment;
  if (payment.marzUuid) {
    const real = await marz.status(payment.marzUuid);
    if (real === 'paid') return completePayment(payment._id);
    if (real === 'failed') { await failPayment(payment._id); return getDb().collection('payments').findOne({ _id: payment._id }); }
  }
  if (payment.status === 'pending' && Date.now() - new Date(payment.createdAt).getTime() > PENDING_LABEL_AFTER_MS) {
    await getDb().collection('payments').updateOne({ _id: payment._id, status: 'pending' }, { $set: { status: 'expired' } });
    const late = await getDb().collection('payments').findOne({ _id: payment._id });
    if (late && late.status === 'expired') announcePayment(late);
    return late;
  }
  return payment;
}

// Asks MarzPay about requests that are still open, also when nobody is looking at the page: every 15 seconds while a prompt is fresh,
// then every 10 minutes for a day (a late approval still counts).
let sweepingMobile = false;
async function sweepMobile(marz, now = Date.now()) {
  if (sweepingMobile || !(await marz.configured())) return 0;
  sweepingMobile = true;
  try {
    const col = getDb().collection('payments');
    const rows = await col.find({ method: 'mobile', status: { $in: ['pending', 'expired'] }, createdAt: { $gt: new Date(now - DAY) } }).sort({ lastCheckAt: 1 }).limit(200).toArray();
    const due = rows.filter((p) => now - ms(p.lastCheckAt) >= (p.status === 'pending' ? 14000 : 600000)).slice(0, 20);
    for (const p of due) {
      await col.updateOne({ _id: p._id }, { $set: { lastCheckAt: new Date(now) } });
      try { await refreshPayment(p, marz); } catch (e) { console.error('mobile money check failed:', e.message); }
    }
    return due.length;
  } finally { sweepingMobile = false; }
}

// ── starting a payment ──────────────────────────────────────────────────────
// Returns { ok, payment } or { ok:false, status, message }.
async function startPayment({ settings, user, planId, phone, marz, callbackUrl }) {
  if (settings.paymentsEnabled !== true) return { ok: false, status: 400, message: 'Payments are not open yet.' };
  if (!(await marz.configured())) return { ok: false, status: 503, message: 'Payments are not set up yet. Please try again later.' };
  if (user.status === 'banned') return { ok: false, status: 403, message: 'This account is suspended.' };
  const plan = activePlans(settings).find((p) => p.id === String(planId || ''));
  if (!plan || !(plan.price > 0)) return { ok: false, status: 400, message: 'Choose one of the plans.' };
  const number = mobileMoneyPhone(phone || user.phone);
  if (!number.ok) return { ok: false, status: 400, message: 'Enter an MTN or Airtel mobile money number, like 0772 123 456.' };

  const col = getDb().collection('payments');
  const userId = String(user._id);
  // The same user tapping twice (same number): carry on with the payment already waiting instead of asking MarzPay again.
  const waiting = await col.find({ userId, method: 'mobile', phone: number.local, status: 'pending', planId: plan.id }).sort({ createdAt: -1 }).limit(1).toArray();
  if (waiting[0] && Date.now() - new Date(waiting[0].createdAt).getTime() < 60 * 1000) return { ok: true, payment: waiting[0], resumed: true };

  const reference = crypto.randomUUID();
  const doc = { userId, method: 'mobile', currency: 'UGX', planId: plan.id, planName: plan.name, amount: plan.price, days: plan.days, phone: number.local, reference, marzUuid: null, status: 'pending', granted: false, createdAt: new Date() };
  const inserted = await col.insertOne(doc);
  doc._id = inserted.insertedId;
  let result;
  try { result = await marz.collect({ amount: plan.price, phone: number.intl, reference, description: `Trading bot ${plan.name}`, callbackUrl }); }
  catch (e) { result = { ok: false, message: '' }; }
  if (!result.ok) {
    if (result.http === 401 || result.http === 403) {   // our key is wrong, not their number: the person gets a plain sentence, the owner gets the reason
      const say = 'Mobile money is not working right now. Please contact support.';
      await col.updateOne({ _id: doc._id }, { $set: { verifyNote: 'MarzPay did not accept the key saved in Settings' } });
      await failPayment(doc._id, say);
      return { ok: false, status: 502, message: say };
    }
    await failPayment(doc._id, [result.message, result.detail].filter(Boolean).join(' | ') || 'Could not start the payment');
    return { ok: false, status: 502, message: result.message || 'We could not start the payment. Check the number and try again.' };
  }
  await col.updateOne({ _id: doc._id }, { $set: { marzUuid: result.uuid } });
  doc.marzUuid = result.uuid;
  return { ok: true, payment: doc };
}

// ── MarzPay's webhook ───────────────────────────────────────────────────────
// A nudge only: whatever it says, the real status is asked from MarzPay before anyone is given time.
async function handleCallback(body, marz) {
  const reference = String((body && body.transaction && body.transaction.reference) || (body && body.reference) || (body && body.merchant_reference) || '');
  if (!reference) return { handled: false };
  const col = getDb().collection('payments');
  const payment = await col.findOne({ reference });
  if (!payment) return { handled: false };
  if (payment.status === 'paid' || payment.status === 'failed') return { handled: true, status: payment.status };
  const updated = await refreshPayment(payment, marz);
  return { handled: true, status: updated.status };
}

function publicPayment(p) {
  const base = { id: String(p._id), status: p.status, method: p.method || 'mobile', currency: p.currency || 'UGX', planName: p.planName, amount: p.amount, days: p.days, phone: p.phone || '', createdAt: p.createdAt, subscriptionUntil: p.grantedUntil || null, message: p.failureReason || p.verifyNote || '' };
  if (p.method === 'crypto') Object.assign(base, { asset: p.asset, coin: p.coin, network: p.network, networkLabel: p.networkLabel, address: p.address, cryptoAmount: p.cryptoAmountText, expiresAt: p.expiresAt, txid: p.txid || null, confirmations: p.confirmations || 0, confirmationsNeeded: p.confirmationsNeeded || 0 });
  return base;
}
async function userHistory(userId) {
  const rows = await getDb().collection('payments').find({ userId: String(userId) }).sort({ createdAt: -1 }).limit(50).toArray();
  return rows.map((p) => ({ ...publicPayment(p), gift: !!p.manual, amount: p.manual ? 0 : (p.amount || 0) }));
}

// ── admin ───────────────────────────────────────────────────────────────────
async function listPayments({ status, q, page, pageSize } = {}) {
  const db = getDb();
  const size = Math.min(Math.max(parseInt(pageSize, 10) || 25, 1), 100);
  const current = Math.max(parseInt(page, 10) || 1, 1);
  const filter = {};
  if (['pending', 'confirming', 'paid', 'failed', 'expired'].includes(status)) filter.status = status;
  const search = String(q || '').trim().slice(0, 40);
  if (search) {
    const digits = search.replace(/\D/g, '');
    const ors = [];
    if (digits.length >= 4) ors.push({ phone: { $regex: digits.slice(-9) } });
    const users = await db.collection('users').find({ name: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }).limit(50).toArray();
    if (users.length) ors.push({ userId: { $in: users.map((u) => String(u._id)) } });
    if (!ors.length) return { total: 0, page: current, pageSize: size, payments: [] };
    filter.$or = ors;
  }
  const col = db.collection('payments');
  const total = await col.countDocuments(filter);
  const rows = await col.find(filter).sort({ createdAt: -1 }).skip((current - 1) * size).limit(size).toArray();
  const ids = [...new Set(rows.map((r) => r.userId))].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const people = ids.length ? await db.collection('users').find({ _id: { $in: ids } }).toArray() : [];
  const byId = Object.fromEntries(people.map((u) => [String(u._id), u]));
  return {
    total, page: current, pageSize: size,
    payments: rows.map((r) => ({
      id: String(r._id), userId: r.userId, user: (byId[r.userId] && byId[r.userId].name) || 'Deleted user',
      planName: r.planName, amount: r.amount, currency: r.currency || 'UGX', method: r.method || 'mobile', asset: r.asset || '', txid: r.txid || '', verifyNote: r.verifyNote || '', phone: r.phone, status: r.status, manual: !!r.manual,
      createdAt: r.createdAt, paidAt: r.paidAt || null, subscriptionUntil: r.grantedUntil || null, needsAttention: r.status === 'paid' && r.granted === false,
      failureReason: r.failureReason || '', reference: r.reference || '',
      needsReview: r.needsReview === true, confirmations: r.confirmations || 0, network: r.network || '', cryptoAmount: r.cryptoAmountText || '', expiresAt: r.expiresAt || null,
    })),
  };
}
async function paymentSummary(now = new Date()) {
  const rows = await getDb().collection('payments').find({ status: 'paid', manual: { $ne: true } }).toArray();
  const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
  const ago = (d) => new Date(now.getTime() - d * DAY);
  const sum = (cur, since) => rows.filter((r) => (r.currency || 'UGX') === cur && (!since || new Date(r.paidAt || r.createdAt) >= since)).reduce((a, r) => a + (r.amount || 0), 0);
  const per = (cur) => ({ today: sum(cur, startOfDay), week: sum(cur, ago(7)), month: sum(cur, ago(30)), all: sum(cur, null) });
  const pending = await getDb().collection('payments').countDocuments({ status: { $in: ['pending', 'confirming'] } });
  const subscribers = await getDb().collection('users').countDocuments({ subscriptionUntil: { $gt: now } });
  return { UGX: per('UGX'), USD: per('USD'), paidCount: rows.length, pending, attention: rows.filter((r) => r.granted === false).length, subscribers };
}
// The owner gives days for free (a prize, an apology, testing). Stored as a payment of 0 so the history is complete.
async function adminGiveDays(userId, days) {
  const id = ObjectId.isValid(String(userId)) ? new ObjectId(String(userId)) : null;
  const user = id ? await getDb().collection('users').findOne({ _id: id }) : null;
  if (!user) return { ok: false, status: 404, message: 'User not found' };
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 730) return { ok: false, status: 400, message: 'Choose from 1 to 730 days' };
  const g = await grantDays(user._id, n);
  await getDb().collection('payments').insertOne({ userId: String(user._id), planId: 'manual', method: 'manual', currency: 'UGX', planName: 'Given by admin', amount: 0, days: n, phone: user.phone || '', reference: crypto.randomUUID(), status: 'paid', manual: true, granted: true, grantedUntil: g.until, createdAt: new Date(), paidAt: new Date() });
  return { ok: true, subscriptionUntil: g.until };
}
async function adminRemoveSubscription(userId) {
  const id = ObjectId.isValid(String(userId)) ? new ObjectId(String(userId)) : null;
  const user = id ? await getDb().collection('users').findOne({ _id: id }) : null;
  if (!user) return { ok: false, status: 404, message: 'User not found' };
  await getDb().collection('users').updateOne({ _id: id }, { $set: { subscriptionUntil: null } });
  require('./live').publish('user:' + String(id), 'subscription', { until: null, subscribed: false, removed: true });
  return { ok: true };
}
async function adminRecheck(paymentId, marz) {
  const id = ObjectId.isValid(String(paymentId)) ? new ObjectId(String(paymentId)) : null;
  const p = id ? await getDb().collection('payments').findOne({ _id: id }) : null;
  if (!p) return { ok: false, status: 404, message: 'Payment not found' };
  if (p.status === 'paid') await ensureGranted(p._id).catch(() => {});
  else await refreshPayment(p, marz);
  return { ok: true };
}

module.exports = {
  failPayment, ensureGranted, announcePayment, setNotifier, DAY,
  DEFAULT_PLANS, planList, activePlans, cleanPlans, hasSubscription, subscriptionUntil, grantDays,
  sweepMobile, makeMarz, normalizeStatus, credentialsFor, mobileMoneyPhone,
  startPayment, refreshPayment, handleCallback, completePayment, publicPayment, userHistory,
  listPayments, paymentSummary, adminGiveDays, adminRemoveSubscription, adminRecheck,
};
