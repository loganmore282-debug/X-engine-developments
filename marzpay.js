'use strict';
// MarzPay (wallet.wearemarz.com) collect money from a member's phone (they approve a prompt), send money to a member's phone (withdrawals), read a
// transaction's state, and read the merchant balance. It only talks to MarzPay; the server decides what to do with the answers. The API key is NOT here: it lives in the server's
// secrets (MARZPAY_KEY, base64 of "api_key:api_secret"). every shape below was checked against MarzPay's integration guide there.
//
// Nothing here ever throws on a normal "no": it returns { status: 'error', message, providerDown? }. providerDown means MarzPay itself was busy or sent something unreadable, which says
// nothing about the payment (it may be live on the member's phone), so callers leave the row for the reconciler instead of failing it.
const BASE = 'https://wallet.wearemarz.com/api/v1';
const TIMEOUT = 20000;
const COUNTRY = 'UG', CURRENCY = 'UGX';

const SUCCESS = new Set(['success', 'successful', 'completed']);
const FAILED = new Set(['failed', 'declined', 'cancelled', 'canceled', 'rejected', 'expired']);

const BUSY_MSG = 'The mobile-money service is busy right now. Please try again in a moment.';
const FAILED_MSG = 'This payment was not completed. This can happen if you did not approve the prompt in time, cancelled it, or had insufficient funds. Please try again.';
const BAD_NUMBER_MSG = 'This number could not be used for the payment. Check that the number is right and that the provider (MTN or Airtel) matches it, then try again.';

// What a member may be told about a MarzPay answer: infrastructure complaints never reach them as if they were about their payment.
function userMsg(mp, fallback) {
  const raw = mp && (mp.message || (mp.data && mp.data.message) || mp.error || (mp.data && mp.data.error));
  if ((mp && (mp.providerDown || mp.error_code === 'DATABASE_ERROR')) ||
      /database error|internal server|server error|unexpected error|try again|temporarily|timeout|timed out|gateway|unavailable|bad gateway/i.test(String(raw || ''))) return BUSY_MSG;
  if (/unsupported[_ ]?network/i.test(String(raw || ''))) return BAD_NUMBER_MSG;
  return typeof raw === 'string' && raw ? raw : (fallback || BUSY_MSG);
}

async function parse(resp) {
  let data;
  try { data = await resp.json(); } catch (_) { return { status: 'error', providerDown: true, message: 'Invalid response from the payment service' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 'error', providerDown: true, message: 'Invalid response from the payment service' };
  if (resp.status >= 500 || [408, 409, 429].includes(resp.status)) data.providerDown = true;
  if (resp.ok && typeof data.status !== 'string') data.providerDown = true;
  if (!resp.ok && !data.status) data.status = 'error';
  return data;
}

// '0771234567' / '+256771234567' / '771234567' -> '+256771234567' (the shape MarzPay takes); '' when it is not a Ugandan mobile number.
function e164(raw) {
  let d = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (d.startsWith('256') && d.length === 12) d = d.slice(3);
  else if (d.startsWith('0') && d.length === 10) d = d.slice(1);
  return /^7\d{8}$/.test(d) ? '+256' + d : '';
}

module.exports = function createMarzPay(opts) {
  const o = opts || {};
  const key = () => String(o.key != null ? (typeof o.key === 'function' ? o.key() : o.key) : (process.env.MARZPAY_KEY || ''));
  const base = String(o.base || process.env.MARZPAY_BASE || BASE).replace(/\/+$/, '');
  const f = o.fetch || fetch;
  const auth = () => ({ Authorization: 'Basic ' + key() });
  const body = ({ amount, phone, reference, description }) => ({ amount: Number(amount), phone_number: phone, country: COUNTRY, reference, description: description || 'Mobile Money' });

  async function post(path, payload) {
    const resp = await f(base + path, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT), headers: Object.assign({ 'Content-Type': 'application/json' }, auth()), body: JSON.stringify(payload) });
    return parse(resp);
  }
  // `reference` must be a UUID v4 (MarzPay's rule); `phone` is the +256 form.
  const collect = ({ amount, phone, reference, description, callbackUrl }) => post('/collect-money', Object.assign(body({ amount, phone, reference, description }), callbackUrl ? { callback_url: callbackUrl } : {}));
  const send = ({ amount, phone, reference, description, callbackUrl }) => post('/send-money', Object.assign(body({ amount, phone, reference, description }), callbackUrl ? { callback_url: callbackUrl } : {}));

  const inner = d => (d && d.data && (d.data.transaction || d.data.collection || d.data.payout || d.data)) || d || {};
  function extractTx(d) {
    const tx = inner(d);
    // NOT d.status: on a status read that is the envelope's own "success" (the call worked); using it turned a transaction with no status into a paid one.
    const status = String(tx.status || tx.state || tx.transaction_status || tx.payment_status || '').toLowerCase();
    const message = tx.message || tx.reason || tx.status_reason || tx.failure_reason || (d && d.message) || (d && d.data && d.data.message) || null;
    return { status, reference: tx.reference || tx.transaction_reference || null, providerReference: tx.provider_reference || null, uuid: tx.uuid || null, amount: Number(tx.amount && tx.amount.raw != null ? tx.amount.raw : tx.amount) || 0, message };
  }
  // fast = a member is watching the screen (their next check is seconds away): one short try. Otherwise two tries and the documented /transactions fallback.
  async function getTx(path, uuid, opts2) {
    const fast = !!(opts2 && opts2.fast), attempts = fast ? 1 : 2, timeoutMs = fast ? 7000 : TIMEOUT;
    let lastErr = null;
    for (let i = 1; i <= attempts; i++) {
      try {
        const resp = await f(base + path, { signal: AbortSignal.timeout(timeoutMs), headers: auth() });
        const d = await resp.json().catch(() => ({}));
        if (resp.ok) return extractTx(d);
        lastErr = new Error('HTTP ' + resp.status);
      } catch (e) { lastErr = e; }
      if (i < attempts) await new Promise(r => setTimeout(r, 350));
    }
    if (fast) return { status: '', reference: null };
    try {
      const resp = await f(base + '/transactions/' + uuid, { signal: AbortSignal.timeout(TIMEOUT), headers: auth() });
      const d = await resp.json().catch(() => ({}));
      if (resp.ok) { const t = extractTx(d); if (t.status) return t; }
    } catch (_) {}
    if (lastErr) console.error('MarzPay status read gave no answer for ' + String(uuid).slice(0, 8) + ': ' + lastErr.message);
    return { status: '', reference: null };
  }
  const getCollect = (uuid, opts2) => getTx('/collect-money/' + encodeURIComponent(uuid), uuid, opts2);
  const getSend = (uuid, opts2) => getTx('/send-money/' + encodeURIComponent(uuid), uuid, opts2);

  // The merchant balance of the Uganda wallet. "requires IP whitelist" per the guide: a 401/403 with the money paths working is that, not a bad key.
  async function balance() {
    try {
      const resp = await f(base + '/balance?' + new URLSearchParams({ country: COUNTRY }), { signal: AbortSignal.timeout(TIMEOUT), headers: auth() });
      const d = await parse(resp);
      if (d.status === 'error') return { ok: false, message: userMsg(d, 'Could not read the balance'), raw: String(d.message || '').slice(0, 160) };
      const acct = (d.data && d.data.account) || d.account || d.data || d || {};
      const bal = acct.balance;
      const raw = (bal && typeof bal === 'object') ? (bal.raw != null ? bal.raw : bal.amount != null ? bal.amount : bal.value) : bal;
      const n = Number(raw);
      if (!Number.isFinite(n)) return { ok: false, message: 'MarzPay did not send a balance', raw: JSON.stringify(d).slice(0, 160) };
      return { ok: true, balance: n, currency: (bal && typeof bal === 'object' && bal.currency) || acct.currency || CURRENCY };
    } catch (e) { return { ok: false, message: 'MarzPay did not answer', raw: String(e && e.message || e).slice(0, 160) }; }
  }

  // PHONE VERIFICATION (a KYC lookup of the name registered on a Uganda mobile-money number; not an OTP). One call: POST /phone-verification/verify { phone_number: "256XXXXXXXXX" } answers
  // the registered name. It is billed as a verification query, so callers cache what they learn. The answer is always one of these kinds, never an exception:
  //   ok (name)  |  not_registered (400: no mobile-money name on that number)  |  not_subscribed (403)  |  bad_key (401: key or server IP not allowed)  |  unavailable (503, 5xx, a timeout, anything unreadable)
  async function verifyPhone(phone) {
    const num = String(e164(phone) || '').replace(/\D/g, '');
    if (!num) return { ok: false, kind: 'not_registered', message: 'That is not a valid Uganda mobile number.' };
    let resp, d;
    try {
      resp = await f(base + '/phone-verification/verify', { method: 'POST', signal: AbortSignal.timeout(12000), headers: Object.assign({ 'Content-Type': 'application/json' }, auth()), body: JSON.stringify({ phone_number: num }) });
      d = await resp.json().catch(() => null);
    } catch (e) { return { ok: false, kind: 'unavailable', message: 'The number check did not answer.' }; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, kind: 'unavailable', message: 'The number check sent something unreadable.' };
    const raw = String(d.message || d.error || (d.data && d.data.message) || '').slice(0, 160);
    if (resp.status === 401) return { ok: false, kind: 'bad_key', message: 'MarzPay refused the key or this server\'s address for the number check.', raw };
    if (resp.status === 403) return { ok: false, kind: 'not_subscribed', message: 'The business is not subscribed to Phone Number Verification.', raw };
    if (resp.status >= 500 || resp.status === 408 || resp.status === 429) return { ok: false, kind: 'unavailable', message: 'The number check is busy right now.', raw };
    const data = (d.data && typeof d.data === 'object') ? d.data : {};
    const name = String(data.full_name || [data.first_name, data.last_name].filter(Boolean).join(' ') || '').replace(/\s+/g, ' ').trim();
    if (resp.ok && d.success !== false && name) return { ok: true, name: name.slice(0, 60) };
    // a 404 (no such route) is NOT "no name": it is the service missing, so it falls to unavailable below
    if (resp.status === 400 || resp.status === 422 || (resp.ok && d.success === false)) return { ok: false, kind: 'not_registered', message: 'This number has no registered mobile-money name.', raw };
    return { ok: false, kind: 'unavailable', message: 'The number check gave no answer.', raw };
  }
  // Whether the business is subscribed to Phone Number Verification (a free read). true / false / null (MarzPay did not say).
  async function verifySubscribed() {
    try {
      const resp = await f(base + '/phone-verification/subscription-status', { signal: AbortSignal.timeout(TIMEOUT), headers: auth() });
      const d = await resp.json().catch(() => null);
      if (resp.status === 401) return { ok: false, kind: 'bad_key', subscribed: null };
      if (resp.status === 403) return { ok: true, subscribed: false };
      if (!resp.ok || !d || typeof d !== 'object') return { ok: false, kind: 'unavailable', subscribed: null };
      const x = (d.data && typeof d.data === 'object') ? d.data : d, pick = [x.subscribed, x.is_subscribed, d.subscribed, d.is_subscribed].find(v => typeof v === 'boolean');
      if (typeof pick === 'boolean') return { ok: true, subscribed: pick };
      const st = String(x.status || x.subscription_status || '').toLowerCase();
      if (/^(active|subscribed)$/.test(st)) return { ok: true, subscribed: true };
      if (/^(inactive|not[_ ]?subscribed|expired|none)$/.test(st)) return { ok: true, subscribed: false };
      return { ok: true, subscribed: null };
    } catch (e) { return { ok: false, kind: 'unavailable', subscribed: null }; }
  }

  const configured = () => !!key();
  return { collect, send, getCollect, getSend, balance, verifyPhone, verifySubscribed, configured };
};
module.exports.SUCCESS = SUCCESS;
module.exports.FAILED = FAILED;
module.exports.userMsg = userMsg;
module.exports.e164 = e164;
module.exports.BUSY_MSG = BUSY_MSG;
// The reason MarzPay gives for a failed payment, turned into a plain sentence. Not enough money names the member's own network (MTN or Airtel, from the number); anything else stays the general message.
const NO_FUNDS = /insufficient|not enough|low balance|no funds|balance is too low|exceeds.*balance/i;
function failMsg(reason, phone) {
  if (!NO_FUNDS.test(String(reason || ''))) return FAILED_MSG;
  const n = String(phone || '').replace(/\D/g, '').slice(-9), who = /^(77|78|76|39|31)/.test(n) ? 'MTN ' : /^(70|74|75|20)/.test(n) ? 'Airtel ' : 'mobile money ';
  return 'Insufficient funds in your ' + who + 'account to complete this transaction. Please fund your account and try again.';
}
module.exports.FAILED_MSG = FAILED_MSG;
module.exports.failMsg = failMsg;
module.exports.COUNTRY = COUNTRY;
