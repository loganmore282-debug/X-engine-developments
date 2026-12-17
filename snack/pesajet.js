'use strict';
// PesaJet (payments.pesajet.com) for the UGANDA copy of Snack, as a second choice next to MarzPay: collect money from a member's phone (they approve a prompt), send money to a member's
// phone (withdrawals) and read one transaction's state. It only talks to PesaJet; the server decides what to do with the answers. The API key is NOT here: it lives in the server's
// secrets (PESAJET_API_KEY, the "pk_..." key; PESAJET_WEBHOOK_SECRET, the "whsec_..." one, checks the webhook). The contract is recorded in docs/pesajet-api.md.
//
// It deliberately has the SAME shape as marzpay.js ({ collect, send, getCollect, getSend, balance, configured } and the SUCCESS / FAILED / userMsg / e164 helpers, answers wrapped as
// { status: 'success', data: { transaction: { uuid, status, reference } } }), so the server can use either one through the same code. PesaJet's "transactionId" is what the server calls
// uuid. Nothing here ever throws on a normal "no": it returns { status: 'error', message, providerDown? }. providerDown means PesaJet itself was busy or sent something unreadable,
// which says nothing about the payment (it may be live on the member's phone), so callers leave the row for the reconciler instead of failing it.
const crypto = require('crypto');
const BASE = 'https://payments.pesajet.com/api/v1';
const TIMEOUT = 20000, READ_TIMEOUT = 7000;
const CURRENCY = 'UGX';

// PesaJet's own words are COMPLETED / FAILED / EXPIRED (terminal) and PENDING / PROCESSING (still going). Compared lower-case, like MarzPay's.
const SUCCESS = new Set(['completed', 'success', 'successful']);
const FAILED = new Set(['failed', 'expired', 'declined', 'cancelled', 'canceled', 'rejected']);

const BUSY_MSG = 'The mobile-money service is busy right now. Please try again in a moment.';
const FAILED_MSG = 'This payment was not completed. This can happen if you did not approve the prompt in time, cancelled it, or had insufficient funds. Please try again.';
const BAD_NUMBER_MSG = 'This number could not be used for the payment. Check that the number is right and that the provider (MTN or Airtel) matches it, then try again.';

// What a member may be told about a PesaJet answer: infrastructure complaints never reach them as if they were about their payment.
function userMsg(pj, fallback) {
  const raw = pj && (pj.message || (pj.error && pj.error.message) || (typeof pj.error === 'string' ? pj.error : '') || (pj.data && pj.data.message) || pj.failureReason);
  if ((pj && pj.providerDown) ||
      /database error|internal server|server error|unexpected error|try again|temporarily|timeout|timed out|gateway|unavailable|bad gateway|rate limit|too many/i.test(String(raw || ''))) return BUSY_MSG;
  if (/phone|number|provider|msisdn|unsupported/i.test(String(raw || '')) && /invalid|format|unsupported|not supported|mismatch|detect/i.test(String(raw || ''))) return BAD_NUMBER_MSG;
  return typeof raw === 'string' && raw && raw.length < 200 ? raw : (fallback || BUSY_MSG);
}

// PesaJet's documented error body NESTS everything under `error`; the SDK's is flat. Both are read, and flattened to { status: 'error', message, errorCode, requestId }.
async function parse(resp) {
  let data;
  try { data = await resp.json(); } catch (_) { return { status: 'error', providerDown: true, message: 'Invalid response from the payment service', httpStatus: resp.status }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 'error', providerDown: true, message: 'Invalid response from the payment service', httpStatus: resp.status };
  if (!resp.ok) {
    const e = data.error && typeof data.error === 'object' ? data.error : data;
    const out = { status: 'error', message: String(e.message || (typeof data.error === 'string' ? data.error : '') || 'The payment was refused').slice(0, 300), errorCode: String(e.code || e.errorCode || data.errorCode || ''), requestId: String(e.requestId || data.requestId || ''), httpStatus: resp.status };
    // 408 / 409 / 429 / 5xx say nothing about the payment: it may be live. (409 = "reuse the original response", never a refusal.)
    if (resp.status >= 500 || [408, 409, 429].includes(resp.status)) out.providerDown = true;
    return out;
  }
  return data;
}

// '0771234567' / '+256771234567' / '771234567' -> '+256771234567'; '' when it is not a Ugandan mobile number.
function e164(raw) {
  let d = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (d.startsWith('256') && d.length === 12) d = d.slice(3);
  else if (d.startsWith('0') && d.length === 10) d = d.slice(1);
  return /^7\d{8}$/.test(d) ? '+256' + d : '';
}
// PesaJet's `provider` is optional ("mtn" | "airtel", lower-case). Their own detection list: 77 78 76 79 39 -> mtn, 70 75 74 -> airtel; 073 cuts across both networks, so it is left out and
// PesaJet resolves it itself. A network the member chose (the withdrawal row's "MTN" / "AIRTEL") wins over the prefix.
// THE NUMBER DECIDES (same rule as Tap Duel, whose PesaJet is live: PesaJet refuses a number on the wrong network with "Phone number prefix 75 is not supported by mtn"):
// MTN = 77 78 76 79 86 31 39, Airtel = 75 70 74 20. A number on both networks (073) or an unknown prefix falls back to the network the member chose.
function providerFor(network, phone) {
  const m = /^\+?256(\d{2})\d{7}$/.exec(String(phone || '').replace(/[^\d+]/g, ''));
  if (m) {
    if (['77', '78', '76', '79', '86', '31', '39'].includes(m[1])) return 'mtn';
    if (['70', '75', '74', '20'].includes(m[1])) return 'airtel';
  }
  const n = String(network || '').toLowerCase();
  if (n.includes('mtn')) return 'mtn';
  if (n.includes('airtel')) return 'airtel';
  return '';
}

// The webhook is signed with HMAC-SHA256 (hex) under the webhook secret, in the header X-Webhook-Signature. The dashboard says the digest is of the RAW payload; the SDK computes it over
// JSON.stringify(payload) WITHOUT its `signature` field. Both are accepted (forging either needs the secret). The signature is only a filter: the server still re-reads the transaction
// from PesaJet's API before it moves any money.
function verifyWebhook(rawBody, body, headerSig, secret) {
  if (!secret) return false;
  const got = String(headerSig || (body && body.signature) || '').trim().toLowerCase().replace(/^sha256=/, '');
  if (!/^[0-9a-f]{64}$/.test(got)) return false;
  const cands = [];
  if (rawBody != null) cands.push(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody)));
  if (body && typeof body === 'object') { const c = Object.assign({}, body); delete c.signature; cands.push(Buffer.from(JSON.stringify(c))); }
  const want = Buffer.from(got, 'hex');
  return cands.some(buf => { const h = crypto.createHmac('sha256', secret).update(buf).digest(); return h.length === want.length && crypto.timingSafeEqual(h, want); });
}

module.exports = function createPesaJet(opts) {
  const o = opts || {};
  const key = () => String(o.key != null ? (typeof o.key === 'function' ? o.key() : o.key) : (process.env.PESAJET_API_KEY || '')).trim();
  const base = String(o.base || process.env.PESAJET_BASE_URL || BASE).replace(/\/+$/, '');
  const f = o.fetch || fetch;
  const headers = (extra) => Object.assign({ 'X-API-Key': key(), 'Content-Type': 'application/json' }, extra || {});

  // One call creates a collection OR a disbursement. The reference is also sent as the Idempotency-Key, so a retry of the very same request returns the original transaction instead of a second one.
  async function create(type, { amount, phone, network, reference, description }) {
    const provider = providerFor(network, phone);
    const payload = Object.assign({ type, amount: Number(amount), currency: CURRENCY, phoneNumber: phone, reference, description: description || (type === 'COLLECTION' ? 'Wallet recharge' : 'Withdrawal') }, provider ? { provider } : {});
    let resp;
    try { resp = await f(base + '/payments', { method: 'POST', signal: AbortSignal.timeout(TIMEOUT), headers: headers({ 'Idempotency-Key': String(reference) }), body: JSON.stringify(payload) }); }
    catch (e) { return { status: 'error', providerDown: true, message: String(e && e.message || e).slice(0, 160) }; }
    const d = await parse(resp);
    if (d.status === 'error') return d;
    const tx = d.data && typeof d.data === 'object' && (d.data.transactionId || d.data.id) ? d.data : d;
    const id = String(tx.transactionId || tx.id || '');
    // Accepted but unreadable: it may be live on the phone, so it is NOT a refusal.
    if (!id) return { status: 'error', providerDown: true, message: 'PesaJet did not give a transaction id' };
    return { status: 'success', data: { transaction: { uuid: id, status: String(tx.status || 'PENDING').toLowerCase(), reference: tx.reference || reference } } };
  }
  const collect = args => create('COLLECTION', args);
  const send = args => create('DISBURSEMENT', args);

  function extractTx(d) {
    const tx = (d && d.data && typeof d.data === 'object' && (d.data.transactionId || d.data.status) ? d.data : d) || {};
    return {
      status: String(tx.status || '').toLowerCase(),
      reference: tx.reference || null, providerReference: tx.providerReference || null, uuid: tx.transactionId || tx.id || null,
      amount: Number(tx.amount) || 0, message: tx.failureReason || tx.message || null,
    };
  }
  // fast = a member is watching the screen (their next check is seconds away): one short try. Otherwise two tries.
  async function getTx(id, opts2) {
    const fast = !!(opts2 && opts2.fast), attempts = fast ? 1 : 2, timeoutMs = fast ? READ_TIMEOUT : TIMEOUT;
    let lastErr = null;
    for (let i = 1; i <= attempts; i++) {
      try {
        const resp = await f(base + '/payments/' + encodeURIComponent(id), { signal: AbortSignal.timeout(timeoutMs), headers: headers() });
        const d = await resp.json().catch(() => ({}));
        if (resp.ok) return extractTx(d);
        if (resp.status === 404) return { status: '', reference: null };   // unknown to PesaJet: an answer, not an outage
        lastErr = new Error('HTTP ' + resp.status);
      } catch (e) { lastErr = e; }
      if (i < attempts) await new Promise(r => setTimeout(r, 350));
    }
    if (lastErr && !fast) console.error('PesaJet status read gave no answer for ' + String(id).slice(0, 8) + ': ' + lastErr.message);
    return { status: '', reference: null };
  }
  const getCollect = (id, opts2) => getTx(id, opts2);
  const getSend = (id, opts2) => getTx(id, opts2);

  // PesaJet's API has no balance call (docs/pesajet-api.md): the server then skips the "is there enough float" check and lets PesaJet refuse a payout it cannot fund.
  async function balance() { return { ok: false, message: 'PesaJet does not report a balance. See it in the PesaJet dashboard.' }; }

  const configured = () => !!key();
  return { collect, send, getCollect, getSend, balance, configured };
};
module.exports.SUCCESS = SUCCESS;
module.exports.FAILED = FAILED;
module.exports.userMsg = userMsg;
module.exports.e164 = e164;
module.exports.providerFor = providerFor;
module.exports.verifyWebhook = verifyWebhook;
module.exports.BUSY_MSG = BUSY_MSG;
module.exports.FAILED_MSG = FAILED_MSG;
module.exports.BAD_NUMBER_MSG = BAD_NUMBER_MSG;
module.exports.COUNTRY = 'UG';
