// The database side of paying on the blockchain (the chain-reading side is crypto-pay.js).
'use strict';
const { ObjectId } = require('mongodb');
const { getDb } = require('./db');
const crypto = require('./crypto-pay');
const billing = require('./billing');

const CHECK_EVERY_MS = 10 * 1000; // a user's screen cannot make us ask the network more often than this per payment

function readersFor(settings, injected) {
  if (injected) return injected;
  return crypto.makeReaders({ tronKey: settings.tronApiKey || '', bscRpc: settings.bscRpcUrl || undefined });
}

// Starts a crypto payment. Returns { ok, payment } or { ok:false, status, message }.
async function startCryptoPayment({ settings, user, planId, coin, network, readers }) {
  if (settings.cryptoEnabled !== true) return { ok: false, status: 400, message: 'Paying with crypto is not open yet.' };
  if (user.status === 'banned') return { ok: false, status: 403, message: 'This account is suspended.' };
  const plan = billing.activePlans(settings).find((p) => p.id === String(planId || ''));
  if (!plan || !(plan.usd > 0)) return { ok: false, status: 400, message: 'Choose one of the plans.' };
  const asset = crypto.assetKey(coin, network);
  const a = crypto.ASSETS[asset];
  const address = a && settings.wallets && settings.wallets[a.chain];
  if (!a || !address) return { ok: false, status: 400, message: 'That coin is not available right now. Choose another one.' };

  const col = getDb().collection('payments');
  const userId = String(user._id);
  const now = new Date();
  // The same user opening the same payment again: carry on with the one still waiting (so the amount does not change under them).
  const waiting = await col.find({ userId, method: 'crypto', asset, planId: plan.id, status: { $in: ['pending', 'confirming'] } }).sort({ createdAt: -1 }).limit(1).toArray();
  if (waiting[0] && !waiting[0].txid && new Date(waiting[0].expiresAt) > now) return { ok: true, payment: waiting[0], resumed: true };

  const live = await col.find({ method: 'crypto', asset, status: { $in: ['pending', 'confirming'] }, expiresAt: { $gt: now } }).toArray();
  let cryptoAmount;
  try {
    const btcPrice = a.chain === 'btc' ? await (readersFor(settings, readers)).btcPrice() : 0;
    cryptoAmount = crypto.uniqueAmount({ asset, usd: plan.usd, btcPrice, taken: live.map((p) => p.cryptoAmount) });
  } catch (e) {
    return { ok: false, status: 503, message: 'We could not price this coin right now. Please try again in a minute, or choose another coin.' };
  }
  const doc = {
    userId, method: 'crypto', currency: 'USD', planId: plan.id, planName: plan.name, amount: plan.usd, days: plan.days,
    asset, coin: a.coin, network: a.network, networkLabel: a.networkLabel, address, cryptoAmount, cryptoAmountText: crypto.formatAmount(asset, cryptoAmount),
    status: 'pending', granted: false, confirmations: 0, createdAt: now, expiresAt: new Date(now.getTime() + crypto.QUOTE_MINUTES * 60000),
    reference: require('crypto').randomUUID(),
  };
  const inserted = await col.insertOne(doc);
  doc._id = inserted.insertedId;
  return { ok: true, payment: doc };
}

// The user pasted a transaction ID. Returns { ok, payment, note } or { ok:false, status, message }.
async function submitTxid({ settings, userId, paymentId, txid, readers }) {
  const id = ObjectId.isValid(String(paymentId)) ? new ObjectId(String(paymentId)) : null;
  const col = getDb().collection('payments');
  const p = id ? await col.findOne({ _id: id, userId: String(userId), method: 'crypto' }) : null;
  if (!p) return { ok: false, status: 404, message: 'Payment not found' };
  if (p.status === 'paid') return { ok: true, payment: p, note: 'Already confirmed.' };
  const a = crypto.ASSETS[p.asset];
  const clean = crypto.cleanTxid(a.chain, txid);
  if (!clean) return { ok: false, status: 400, message: 'That does not look like a transaction ID. It is 64 letters and numbers; copy it from your wallet or exchange history.' };
  const txKey = `${a.chain}:${clean}`;
  const owner = await col.findOne({ txKey });
  if (owner && String(owner._id) !== String(p._id)) return { ok: false, status: 409, message: 'This transaction ID was already used for another payment. If it is yours, contact support.' };
  if (p.txid && p.txid !== clean && p.status === 'confirming') return { ok: false, status: 409, message: 'This payment already has a transaction ID. Contact support to change it.' };
  if (new Date(p.expiresAt) < new Date() && !p.txid) return { ok: false, status: 410, message: 'This payment request ran out of time. Start a new one (the amount changes).' };
  // The transaction is only CLAIMED (txKey) once it really matches this payment (see recheck): somebody pasting another person's
  // transaction ID against their own payment must not be able to lock the real owner out of it.
  await col.updateOne({ _id: p._id }, { $set: { txid: clean, needsReview: false } });
  return recheck({ settings, paymentId: p._id, readers, force: true });
}

// Reads the chain for one payment that has a transaction ID, and moves it forward. Never grants without a full match.
async function recheck({ settings, paymentId, readers, force = false }) {
  const col = getDb().collection('payments');
  let p = await col.findOne({ _id: paymentId });
  if (!p || p.method !== 'crypto' || !p.txid) return { ok: true, payment: p, note: '' };
  if (p.status === 'paid' || p.status === 'failed') return { ok: true, payment: p, note: p.verifyNote || '' };
  if (!force && p.lastCheckAt && Date.now() - new Date(p.lastCheckAt).getTime() < CHECK_EVERY_MS) return { ok: true, payment: p, note: p.verifyNote || '' };
  await col.updateOne({ _id: p._id }, { $set: { lastCheckAt: new Date() } });
  const r = await crypto.checkPayment({ payment: p, readers: readersFor(settings, readers), confirmations: settings.confirmations || crypto.DEFAULT_CONFIRMATIONS });
  if (r.outcome === 'paid' || r.outcome === 'confirming') {
    // It matches this payment: claim the transaction. A unique key makes sure only one payment can ever own it.
    const a = crypto.ASSETS[p.asset];
    const txKey = `${a.chain}:${p.txid}`;
    const owner = await col.findOne({ txKey });
    let taken = !!owner && String(owner._id) !== String(p._id);
    if (!taken) { try { await col.updateOne({ _id: p._id }, { $set: { txKey } }); } catch (e) { if (e && e.code === 11000) taken = true; else throw e; } }
    if (taken) {
      await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { status: 'pending', verifyNote: 'This transaction ID was already used for another payment.', needsReview: true } });
      return { ok: true, payment: await col.findOne({ _id: p._id }), note: 'This transaction ID was already used for another payment.', outcome: 'rejected' };
    }
  }
  if (r.outcome === 'paid') {
    p = await billing.completePayment(p._id);
    await col.updateOne({ _id: p._id }, { $set: { verifyNote: r.note, confirmations: r.confirmations || 0 } });
  } else if (r.outcome === 'confirming') {
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { status: 'confirming', verifyNote: r.note, confirmations: r.confirmations || 0 } });
  } else if (r.outcome === 'rejected') {
    // Not failed for good: an admin can still approve it by hand (a wrong amount, say) after looking at the transaction.
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { status: 'pending', verifyNote: r.note, needsReview: true, confirmations: r.confirmations || 0 } });
  } else {
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { verifyNote: r.note } });
  }
  return { ok: true, payment: await col.findOne({ _id: p._id }), note: r.note, outcome: r.outcome };
}

// Run every minute: finish payments waiting for confirmations, and let unpaid requests lapse.
async function sweep({ settings, readers }) {
  const col = getDb().collection('payments');
  const waiting = await col.find({ method: 'crypto', status: { $in: ['pending', 'confirming'] }, txid: { $type: 'string' }, needsReview: { $ne: true } }).limit(50).toArray();
  for (const p of waiting) { try { await recheck({ settings, paymentId: p._id, readers, force: true }); } catch (e) { console.error('crypto recheck failed:', e.message); } }
  await col.updateMany({ method: 'crypto', status: 'pending', needsReview: { $ne: true }, txid: { $exists: false }, expiresAt: { $lt: new Date() } }, { $set: { status: 'expired' } });
  return waiting.length;
}

// Admin: after looking at the transaction, approve (grants the days) or reject a crypto payment.
async function adminDecide(paymentId, approve) {
  const id = ObjectId.isValid(String(paymentId)) ? new ObjectId(String(paymentId)) : null;
  const col = getDb().collection('payments');
  const p = id ? await col.findOne({ _id: id }) : null;
  if (!p || p.method !== 'crypto') return { ok: false, status: 404, message: 'Payment not found' };
  if (approve) {
    if (p.status === 'paid') return { ok: true };
    await col.updateOne({ _id: p._id }, { $set: { verifyNote: 'Approved by the admin', needsReview: false } });
    await billing.completePayment(p._id);
  } else {
    await billing.failPayment(p._id, 'Rejected by the admin');
  }
  return { ok: true };
}

module.exports = { startCryptoPayment, submitTxid, recheck, sweep, adminDecide };
