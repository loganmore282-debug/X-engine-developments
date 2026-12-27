// The database side of paying on the blockchain (the chain-reading side is crypto-pay.js).
'use strict';
const { ObjectId } = require('mongodb');
const { getDb } = require('./db');
const crypto = require('./crypto-pay');
const billing = require('./billing');

const CHECK_EVERY_MS = 10 * 1000;            // a user's screen cannot make us ask the network more often than this per payment
const GIVE_UP_AFTER_MS = 3 * 3600 * 1000;    // a transaction ID the network has never heard of after this long is handed to the admin (and left alone)
const MAX_NEW_PER_DAY = 20;                  // payment requests one account may open per day (each one reserves an amount)
const MAX_WAITING_PER_USER = 5;              // and how many unexpired ones it may hold at the same time
const SWEEP_BATCH = 50;
const SWEEP_PARALLEL = 5;

function readersFor(settings, injected) {
  if (injected) return injected;
  return crypto.makeReaders({ tronKey: settings.tronApiKey || '', bscRpc: settings.bscRpcUrl || undefined });
}

// One payment request is created at a time (this server is ONE process on purpose): the "pick an amount nobody else holds" step reads
// the waiting amounts and then inserts, so two requests at the same moment could otherwise be handed the same amount.
let startChain = Promise.resolve();
const serialized = (fn) => { const run = startChain.catch(() => {}).then(fn); startChain = run; return run; };

// Starts a crypto payment. Returns { ok, payment } or { ok:false, status, message }.
function startCryptoPayment(args) { return serialized(() => startOne(args)); }
async function startOne({ settings, user, planId, coin, network, readers }) {
  if (settings.cryptoEnabled !== true) return { ok: false, status: 400, message: 'Paying with crypto is not open yet.' };
  if (user.status === 'banned') return { ok: false, status: 403, message: 'This account is suspended.' };
  const plan = billing.activePlans(settings).find((p) => p.id === String(planId || ''));
  if (!plan || !(plan.usd > 0)) return { ok: false, status: 400, message: 'Choose one of the plans.' };
  const asset = Object.keys(crypto.ASSETS).includes(crypto.assetKey(coin, network)) ? crypto.assetKey(coin, network) : '';
  const a = asset && crypto.ASSETS[asset];
  const address = a && settings.wallets && settings.wallets[a.chain];
  if (!a || !address) return { ok: false, status: 400, message: 'That coin is not available right now. Choose another one.' };

  const col = getDb().collection('payments');
  const userId = String(user._id);
  const now = new Date();
  // The same user opening the same payment again: carry on with the one still waiting (so the amount does not change under them).
  // Only while our address and the price are still what they were when it was made.
  const waiting = await col.find({ userId, method: 'crypto', asset, planId: plan.id, status: { $in: ['pending', 'confirming'] } }).sort({ createdAt: -1 }).limit(1).toArray();
  if (waiting[0] && !waiting[0].txid && new Date(waiting[0].expiresAt) > now && waiting[0].address === address && waiting[0].amount === plan.usd && waiting[0].days === plan.days) return { ok: true, payment: waiting[0], resumed: true };

  // Each request reserves an amount for an hour, so one account cannot be allowed to reserve them all.
  const mine = await col.find({ userId, method: 'crypto', createdAt: { $gt: new Date(now.getTime() - 24 * 3600000) } }).toArray();
  if (mine.length >= MAX_NEW_PER_DAY) return { ok: false, status: 429, message: 'Too many payment requests today. Please try again tomorrow or contact support.' };
  if (mine.filter((p) => ['pending', 'confirming'].includes(p.status) && !p.txid && new Date(p.expiresAt) > now).length >= MAX_WAITING_PER_USER) return { ok: false, status: 429, message: 'You already have several payment requests waiting. Use one of them, or wait for them to run out.' };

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
    status: 'pending', granted: false, confirmations: 0, confirmationsNeeded: Math.max(crypto.MIN_CONFIRMATIONS[a.chain], Number((settings.confirmations || {})[a.chain]) || crypto.DEFAULT_CONFIRMATIONS[a.chain]), createdAt: now, expiresAt: new Date(now.getTime() + crypto.QUOTE_MINUTES * 60000),
    reference: require('crypto').randomUUID(),
  };
  const inserted = await col.insertOne(doc);
  doc._id = inserted.insertedId;
  return { ok: true, payment: doc };
}

// A transaction can pay ONE payment ever: a unique key on `${chain}:${txid}`. Returns true when this payment now owns it.
async function claimTx(col, p) {
  const a = crypto.ASSETS[p.asset];
  const txKey = `${a.chain}:${p.txid}`;
  const owner = await col.findOne({ txKey });
  if (owner) return String(owner._id) === String(p._id);
  try { await col.updateOne({ _id: p._id }, { $set: { txKey } }); } catch (e) { if (e && e.code === 11000) return false; throw e; }
  return true;
}

// The user pasted a transaction ID. Returns { ok, payment, note } or { ok:false, status, message }.
async function submitTxid({ settings, userId, paymentId, txid, readers }) {
  const id = ObjectId.isValid(String(paymentId)) ? new ObjectId(String(paymentId)) : null;
  const col = getDb().collection('payments');
  const p = id ? await col.findOne({ _id: id, userId: String(userId), method: 'crypto' }) : null;
  if (!p) return { ok: false, status: 404, message: 'Payment not found' };
  if (p.status === 'paid') return { ok: true, payment: p, note: 'Already confirmed.' };
  if (p.status === 'failed') return { ok: false, status: 409, message: 'This payment was closed. Start a new one, or contact support if you already paid.' };
  const a = crypto.ASSETS[p.asset];
  const clean = crypto.cleanTxid(a.chain, txid);
  if (!clean) return { ok: false, status: 400, message: 'That does not look like a transaction ID. It is 64 letters and numbers; copy it from your wallet or exchange history.' };
  const txKey = `${a.chain}:${clean}`;
  const owner = await col.findOne({ txKey });
  if (owner && String(owner._id) !== String(p._id)) return { ok: false, status: 409, message: 'This transaction ID was already used for another payment. If it is yours, contact support.' };
  // Once a transaction matched this payment (it is claimed) it cannot be swapped for another one.
  if (p.txid && p.txid !== clean && (p.status === 'confirming' || p.txKey)) return { ok: false, status: 409, message: 'This payment already has a transaction ID. Contact support to change it.' };
  if (new Date(p.expiresAt) < new Date() && !p.txid) return { ok: false, status: 410, message: 'This payment request ran out of time. Start a new one (the amount changes).' };
  // The transaction is only CLAIMED (txKey) once it really matches this payment (see recheck): somebody pasting another person's
  // transaction ID against their own payment must not be able to lock the real owner out of it.
  const set = await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming', 'expired'] } }, { $set: { txid: clean, txidAt: new Date(), needsReview: false } });
  if (!set.matchedCount) return { ok: false, status: 409, message: 'This payment was just closed. Reload the page.' };
  return recheck({ settings, paymentId: p._id, readers, force: true });
}

// Reads the chain for one payment that has a transaction ID, and moves it forward. Never grants without a full match.
async function recheck({ settings, paymentId, readers, force = false }) {
  const col = getDb().collection('payments');
  let p = await col.findOne({ _id: paymentId });
  if (!p || p.method !== 'crypto' || !p.txid) return { ok: true, payment: p, note: '' };
  if (p.status === 'paid' || p.status === 'failed') return { ok: true, payment: p, note: p.verifyNote || '' };
  if (force) await col.updateOne({ _id: p._id }, { $set: { lastCheckAt: new Date() } });
  else {
    // One caller wins the right to ask the network (a single atomic update), so a screen refreshing twice at once asks once.
    const won = await col.updateOne({ _id: p._id, $or: [{ lastCheckAt: { $exists: false } }, { lastCheckAt: { $lt: new Date(Date.now() - CHECK_EVERY_MS) } }] }, { $set: { lastCheckAt: new Date() } });
    if (!won.matchedCount) return { ok: true, payment: p, note: p.verifyNote || '' };
  }
  const before = { status: p.status, confirmations: p.confirmations, verifyNote: p.verifyNote, needsReview: p.needsReview };
  const r = await crypto.checkPayment({ payment: p, readers: readersFor(settings, readers), confirmations: settings.confirmations || crypto.DEFAULT_CONFIRMATIONS });
  if (r.outcome === 'paid' || r.outcome === 'confirming') {
    // It matches this payment: claim the transaction. A unique key makes sure only one payment can ever own it.
    if (!(await claimTx(col, p))) {
      await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { status: 'pending', verifyNote: 'This transaction ID was already used for another payment.', needsReview: true } });
      const dup = await col.findOne({ _id: p._id }); billing.announcePayment(dup);
      return { ok: true, payment: dup, note: 'This transaction ID was already used for another payment.', outcome: 'rejected' };
    }
  }
  if (r.outcome === 'paid') {
    // The money arrived but the account is gone: nothing to give days to. Leave it for the admin instead of failing in a loop.
    const owner = ObjectId.isValid(p.userId) ? await getDb().collection('users').findOne({ _id: new ObjectId(p.userId) }) : null;
    if (!owner) {
      await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { verifyNote: 'Paid on the network, but this account no longer exists. Check with the admin.', needsReview: true, confirmations: r.confirmations || 0 } });
      const gone = await col.findOne({ _id: p._id }); billing.announcePayment(gone);
      return { ok: true, payment: gone, note: 'Paid on the network, but this account no longer exists.', outcome: 'rejected' };
    }
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming', 'expired'] } }, { $set: { verifyNote: r.note, confirmations: r.confirmations || 0, needsReview: false } }); // before the grant, so the screens hear the final note
    await billing.completePayment(p._id); // announces "paid" itself
  } else if (r.outcome === 'confirming') {
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { status: 'confirming', verifyNote: r.note, confirmations: r.confirmations || 0 } });
  } else if (r.outcome === 'rejected') {
    // Not failed for good: an admin can still approve it by hand (a wrong amount, say) after looking at the transaction.
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: { status: 'pending', verifyNote: r.note, needsReview: true, confirmations: r.confirmations || 0 } });
  } else {
    // Not found. Nothing stays "waiting for the network" forever: after a few hours the admin is asked to look (the minute sweep leaves it).
    // A network that merely did not answer is not the transaction's fault, so that never starts the clock.
    const since = new Date(p.txidAt || p.createdAt).getTime();
    const giveUp = !r.unreachable && Date.now() - since > GIVE_UP_AFTER_MS;
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming'] } }, { $set: giveUp ? { verifyNote: 'The network never showed this transaction. Check the transaction ID, or contact support.', needsReview: true } : { verifyNote: r.note } });
  }
  const after = await col.findOne({ _id: p._id });
  // Real time: tell the screens whenever anything they show changed (status, confirmations counting up, the note, needing a look).
  // A payment that just became "paid" was already announced by completePayment.
  if (after && after.status !== 'paid' && (after.status !== before.status || (after.confirmations || 0) !== (before.confirmations || 0) || (after.verifyNote || '') !== (before.verifyNote || '') || !!after.needsReview !== !!before.needsReview)) billing.announcePayment(after);
  return { ok: true, payment: after, note: r.note, outcome: r.outcome };
}

// Run every minute: finish payments waiting for confirmations, and let unpaid requests lapse.
let sweeping = false;
// `minGapMs`: skip a payment that was looked at that recently (the 15-second timer in server.js passes 10 s, so a user's own screen
// polling and the timer never ask the network twice for the same payment inside 10 s).
async function sweep({ settings, readers, minGapMs = 0 }) {
  if (sweeping) return 0; // a slow network must not pile sweeps on top of each other
  sweeping = true;
  try {
    const col = getDb().collection('payments');
    // The ones checked longest ago first, so a pile of unknown transaction IDs can never starve a real payment.
    const waiting = (await col.find({ method: 'crypto', status: { $in: ['pending', 'confirming'] }, txid: { $type: 'string' }, needsReview: { $ne: true } }).sort({ lastCheckAt: 1 }).limit(SWEEP_BATCH).toArray())
      .filter((p) => !(minGapMs && p.lastCheckAt && Date.now() - new Date(p.lastCheckAt).getTime() < minGapMs));
    const queue = [...waiting];
    await Promise.all(Array.from({ length: SWEEP_PARALLEL }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) { try { await recheck({ settings, paymentId: p._id, readers, force: true }); } catch (e) { console.error('crypto recheck failed:', e.message); } }
    }));
    // Requests nobody paid lapse, and the screens are told ("expired").
    const lapsed = await col.find({ method: 'crypto', status: 'pending', needsReview: { $ne: true }, txid: { $exists: false }, expiresAt: { $lt: new Date() } }).limit(200).toArray();
    for (const p of lapsed) {
      const r = await col.updateOne({ _id: p._id, status: 'pending', txid: { $exists: false } }, { $set: { status: 'expired' } });
      if (r.matchedCount) billing.announcePayment({ ...p, status: 'expired' });
    }
    return waiting.length;
  } finally { sweeping = false; }
}

// Admin: after looking at the transaction, approve (grants the days) or reject a crypto payment.
async function adminDecide(paymentId, approve) {
  const id = ObjectId.isValid(String(paymentId)) ? new ObjectId(String(paymentId)) : null;
  const col = getDb().collection('payments');
  const p = id ? await col.findOne({ _id: id }) : null;
  if (!p || p.method !== 'crypto') return { ok: false, status: 404, message: 'Payment not found' };
  if (approve) {
    if (p.status === 'paid') return { ok: true };
    if (p.status === 'failed') return { ok: false, status: 409, message: 'This payment was rejected. Ask the user to start a new one.' };
    // Whatever the admin saw, one transaction still pays one payment only.
    if (p.txid && !(await claimTx(col, p))) return { ok: false, status: 409, message: 'This transaction ID already paid another payment.' };
    await col.updateOne({ _id: p._id, status: { $in: ['pending', 'confirming', 'expired'] } }, { $set: { verifyNote: 'Approved by the admin', needsReview: false } });
    const done = await billing.completePayment(p._id);
    if (!done || done.status !== 'paid') return { ok: false, status: 409, message: 'This payment could not be approved (it was just closed).' };
  } else {
    if (p.status === 'paid') return { ok: false, status: 409, message: 'This payment is already paid. Take the days away from the user instead (Remove subscription).' };
    await billing.failPayment(p._id, 'Rejected by the admin');
  }
  return { ok: true };
}

module.exports = { startCryptoPayment, submitTxid, recheck, sweep, adminDecide, GIVE_UP_AFTER_MS };
