'use strict';
// BankPay (pay.bankpay.cfd) -- the deposit gateway. Written from the BankPay "Global Payments System API Documentation":
//   * every request is a POST form (application/x-www-form-urlencoded, UTF-8), never JSON;
//   * signature = MD5 (upper case) of the non-empty parameters sorted by name (ASCII), written k=v and joined with &, then "&key=" + the merchant key;
//     the fields sign, pay_md5sign, return_type and pay_attach never take part;
//   * online collection: POST {base}/Pay-payment.aspx with pay_memberid, pay_orderid (16-32 characters), pay_applydate (YYYY-MM-DD HH:mm:ss),
//     pay_bankcode (the payment type code for the currency: `bank` for ETB), pay_currency, pay_notifyurl, pay_callbackurl (the FAQ: it cannot be blank and
//     must be the same address as pay_notifyurl), pay_amount, pay_md5sign; with
//     return_type=json the answer is {returncode:200, payurl, ...};
//   * the payment result is POSTed to pay_notifyurl as memId, orderNo, transId, payAmount, datetime, code (1 = paid), msg, attach, sign; the signature
//     covers exactly memId, orderNo, transId, payAmount, datetime, code; the receiver answers the text OK; the money booked is the ACTUAL payAmount;
//   * order query: POST {base}/Pay-Trade-query.aspx with memberid, orderid, sign -> returncode "00", trade_state SUCCESS, act_amount.
// This file only knows the protocol; server.js decides what to do with the answers.
const crypto = require('crypto');

const EXCLUDED = new Set(['sign', 'pay_md5sign', 'return_type', 'pay_attach']);

function signString(params) {
  const keys = Object.keys(params || {}).filter(k => !EXCLUDED.has(k) && params[k] !== '' && params[k] !== null && params[k] !== undefined).sort();
  return keys.map(k => k + '=' + params[k]).join('&');
}
function sign(params, key) {
  return crypto.createHash('md5').update(signString(params) + '&key=' + String(key), 'utf8').digest('hex').toUpperCase();
}
function safeEqualText(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
// The payment result: only these six fields are signed.
const NOTIFY_FIELDS = ['memId', 'orderNo', 'transId', 'payAmount', 'datetime', 'code'];
function verifyNotify(body, key) {
  const b = body || {};
  if (!b.sign) return false;
  const signed = {}; for (const f of NOTIFY_FIELDS) signed[f] = b[f] === undefined || b[f] === null ? '' : String(b[f]);
  return safeEqualText(sign(signed, key), String(b.sign).toUpperCase());
}
// The time BankPay asks for: UTC+8 is the one the FAQ recommends.
function applyDate(ms) {
  const d = new Date((ms === undefined ? Date.now() : ms) + 8 * 3600 * 1000), p = n => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
}
// The amount the way the gateway wants it: whole units written with two decimals ("100.00").
function money2(n) { return (Math.round(Number(n) * 100) / 100).toFixed(2); }

function orderForm(cfg, o) {
  const f = {
    pay_memberid: cfg.memberId, pay_orderid: o.orderId, pay_applydate: applyDate(o.atMs), pay_bankcode: cfg.bankcode, pay_currency: cfg.currency,
    pay_notifyurl: o.notifyUrl, pay_callbackurl: o.callbackUrl, pay_amount: money2(o.amount),
  };
  f.pay_md5sign = sign(f, cfg.key);
  f.return_type = 'json';
  return f;
}
function formBody(f) { return Object.keys(f).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(f[k])).join('&'); }
async function post(url, form, timeoutMs, fetchImpl) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs || 15000);
  try {
    const r = await (fetchImpl || fetch)(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: formBody(form), signal: ctl.signal });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (_) {}
    return { http: r.status, json: j, text };
  } finally { clearTimeout(t); }
}
// Asks BankPay for a payment link. Returns { ok:true, payUrl } or { ok:false, message }.
async function createOrder(cfg, o, fetchImpl) {
  try {
    const r = await post(String(cfg.base).replace(/\/+$/, '') + '/Pay-payment.aspx', orderForm(cfg, o), cfg.timeoutMs, fetchImpl);
    const j = r.json;
    if (j && Number(j.returncode) === 200 && typeof j.payurl === 'string' && /^https?:\/\//i.test(j.payurl)) return { ok: true, payUrl: j.payurl, qr: j.qrCode || j.qrcode || '' };
    const why = j ? String(j.msg || j.message || ('code ' + (j.returncode !== undefined ? j.returncode : j.status))) : ('HTTP ' + r.http);
    return { ok: false, message: why.slice(0, 200) };
  } catch (e) { return { ok: false, message: 'The payment service did not answer' }; }
}
// Asks BankPay how an order stands. Returns { ok:true, paid:boolean, amount, transId } or { ok:false }.
async function queryOrder(cfg, orderId, fetchImpl) {
  try {
    const f = { memberid: cfg.memberId, orderid: orderId };
    f.sign = sign(f, cfg.key);
    const r = await post(String(cfg.base).replace(/\/+$/, '') + '/Pay-Trade-query.aspx', f, cfg.timeoutMs, fetchImpl);
    const j = r.json;
    if (!j || String(j.returncode) !== '00') return { ok: false };
    if (j.orderid && String(j.orderid) !== String(orderId)) return { ok: false };
    const state = String(j.trade_state || '').toUpperCase(), paid = state === 'SUCCESS';
    // The order is over without a payment (BankPay's own page then says "Order Expired" / "No payment channel is available").
    const closed = /^(CLOSED?|EXPIRED?|TIMEOUT|TIME_OUT|FAIL(ED)?|CANCEL(L?ED)?|REVOKED|REFUSE(D)?|ERROR|INVALID)$/.test(state);
    return { ok: true, paid, closed, state, amount: Number(j.act_amount !== undefined && j.act_amount !== '' ? j.act_amount : j.amount) || 0, transId: String(j.transaction_id || '') };
  } catch (e) { return { ok: false }; }
}

module.exports = { sign, signString, verifyNotify, applyDate, money2, orderForm, createOrder, queryOrder, NOTIFY_FIELDS };
