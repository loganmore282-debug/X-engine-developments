'use strict';
// BankPay (pay.bankpay.cfd) -- a payment gateway for Uganda (UGX) in Choco. Written from the BankPay "Global Payments System API Documentation":
//   * every request is a POST form (application/x-www-form-urlencoded, UTF-8), never JSON;
//   * signature = MD5 (upper case) of the non-empty parameters sorted by name (ASCII), written k=v and joined with &, then "&key=" + the merchant key;
//     the fields sign, pay_md5sign, return_type and pay_attach never take part;
//   * online collection: POST {base}/Pay-payment.aspx with pay_memberid, pay_orderid (16-32 characters), pay_applydate (YYYY-MM-DD HH:mm:ss),
//     pay_bankcode (the payment type code: `bank`; the old `paytd` is read as `bank`), pay_currency, pay_notifyurl, pay_callbackurl (the FAQ: it cannot be blank and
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
// The amount the way the gateway wants it. Uganda (UGX) keeps two decimals like the doc's examples ("10.00"); the whole-only currencies (XAF, XOF) are written as whole numbers.
function money2(n) { return (Math.round(Number(n) * 100) / 100).toFixed(2); }
function wholeCurrency(c) { return /^(XAF|XOF)$/i.test(String(c || '')); }
function amountText(currency, n) { return wholeCurrency(currency) ? String(Math.floor(Number(n) + 1e-9)) : money2(n); }

function orderForm(cfg, o) {
  const f = {
    pay_memberid: cfg.memberId, pay_orderid: o.orderId, pay_applydate: applyDate(o.atMs), pay_bankcode: cfg.bankcode, pay_currency: cfg.currency,
    pay_notifyurl: o.notifyUrl, pay_callbackurl: o.callbackUrl, pay_amount: amountText(cfg.currency, o.amount),
  };
  f.pay_md5sign = sign(f, cfg.key);
  f.return_type = 'json';
  // The payer's own wallet number (optional, NOT part of the signature in BankPay's doc): without it BankPay's payment page fills its own 0000000000.
  // It is only a default: the member can still change it on BankPay's page.
  if (o.mobile && /^\d{9,12}$/.test(String(o.mobile))) f.mobile = String(o.mobile);
  return f;
}
function formBody(f) { return Object.keys(f).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(f[k])).join('&'); }
// BankPay reads the address the request comes FROM and only accepts an IPv4 one ("The IP format is wrong, you need to use an IP in IPV4"), so every call is
// made over IPv4 only (family: 4), never over the server's IPv6 address. A test may pass its own fetchImpl instead.
const nodeHttp = require('http'), nodeHttps = require('https');
function postV4(url, bodyText, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), lib = u.protocol === 'https:' ? nodeHttps : nodeHttp;
    const req = lib.request({ protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: 'POST', family: 4, timeout: timeoutMs || 15000,
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8', 'content-length': Buffer.byteLength(bodyText) } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(bodyText);
  });
}
async function post(url, form, timeoutMs, fetchImpl) {
  let status, text;
  if (fetchImpl) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs || 15000);
    try { const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: formBody(form), signal: ctl.signal }); status = r.status; text = await r.text(); }
    finally { clearTimeout(t); }
  } else { const r = await postV4(url, formBody(form), timeoutMs); status = r.status; text = r.text; }
  let j = null; try { j = JSON.parse(text); } catch (_) {}
  return { http: status, json: j, text };
}
// Asks BankPay for a payment link. Returns { ok:true, payUrl } or { ok:false, message }.
async function createOrder(cfg, o, fetchImpl) {
  try {
    const r = await post(String(cfg.base).replace(/\/+$/, '') + '/Pay-payment.aspx', orderForm(cfg, o), cfg.timeoutMs, fetchImpl);
    const j = r.json;
    if (j && Number(j.returncode) === 200 && typeof j.payurl === 'string' && /^https?:\/\//i.test(j.payurl)) return { ok: true, payUrl: j.payurl, qr: j.qrCode || j.qrcode || '', transId: String(j.transaction_id || j.transId || j.tradeNo || j.trade_no || '').slice(0, 80), raw: String(r.text || '').replace(/\s+/g, ' ').slice(0, 300) };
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
    const j = r.json, raw = String(r.text || '').replace(/\s+/g, ' ').slice(0, 160);
    if (!j || String(j.returncode) !== '00') return { ok: false, raw: raw || ('HTTP ' + r.http) };
    if (j.orderid && String(j.orderid) !== String(orderId)) return { ok: false, raw: 'a different order came back' };
    const state = String(j.trade_state || '').toUpperCase(), paid = state === 'SUCCESS';
    // The order is over without a payment (BankPay's own page then says "Order Expired" / "No payment channel is available").
    const closed = /^(CLOSED?|EXPIRED?|TIMEOUT|TIME_OUT|FAIL(ED)?|CANCEL(L?ED)?|REVOKED|REFUSE(D)?|ERROR|INVALID)$/.test(state);
    return { ok: true, paid, closed, state, amount: Number(j.act_amount !== undefined && j.act_amount !== '' ? j.act_amount : j.amount) || 0, transId: String(j.transaction_id || ''), stateText: String(j.trade_state || '') };
  } catch (e) { return { ok: false, raw: 'BankPay did not answer (' + String(e && e.message || e).slice(0, 60) + ')' }; }
}

// ── Payouts (代付 "payment on behalf"), the same signature rule ──
//   * POST {base}/Pay-payment-draw.aspx with memberid, orderid (16-32 characters), bankcode, notifyurl, amount, mobile, email, pay_currency and the
//     recipient fields (bankname, cardnumber, accountname, bankno); every non-empty field except sign is signed. Answer (JSON):
//     {status:1, msg:{trade_state:"SUCCESS", transaction_id, ...}} = accepted for payment; {status:0, msg:"Error 99, ..."} = refused (nothing sent);
//   * the result is POSTed to notifyurl as memberid, orderid, transaction_id, amount, datetime, returncode ("00" = paid), msg, utr, sign; the signature
//     covers memberid, orderid, transaction_id, amount, datetime, returncode; the receiver answers OK;
//   * query: POST {base}/Pay-Trade-dfquery.aspx with memberid, orderid, sign -> returncode "00", trade_state WAIT PAY / SUCCESS / REFUSE, trade_msg.
const PAYOUT_NOTIFY_FIELDS = ['memberid', 'orderid', 'transaction_id', 'amount', 'datetime', 'returncode'];
function verifyPayoutNotify(body, key) {
  const b = body || {};
  if (!b.sign) return false;
  const signed = {}; for (const f of PAYOUT_NOTIFY_FIELDS) signed[f] = b[f] === undefined || b[f] === null ? '' : String(b[f]);
  return safeEqualText(sign(signed, key), String(b.sign).toUpperCase());
}
function payoutForm(cfg, o) {
  const f = {
    memberid: cfg.memberId, orderid: o.orderId, bankcode: o.bankcode || cfg.bankcode, notifyurl: o.notifyUrl, amount: amountText(cfg.currency, o.amount),
    mobile: o.mobile, email: o.email, pay_currency: cfg.currency, bankname: o.bankname || '', cardnumber: o.cardnumber || '', accountname: o.accountname || '', bankno: o.bankno || '',
  };
  for (const k of Object.keys(f)) if (f[k] === '' || f[k] === null || f[k] === undefined) delete f[k];
  f.sign = sign(f, cfg.key);
  return f;
}
// Uganda wallets. BankPay's own Uganda bank list gives MTN the code 30 and Airtel the code 31 (the doc's "bankno"); cardnumber is the wallet number
// ("0" + nine digits, e.g. 0771234567, unless the admin turns the zero off) and mobile is the nine digits.
const UG_WALLETS = { 'MTN Mobile Money': { bankname: 'MTN', bankno: '30' }, 'Airtel Money': { bankname: 'AIRTEL', bankno: '31' } };
// The 29 Uganda banks of the same list (code = the doc's "bankno"). `name` is what members see and what is saved with their account, so never rename one: add a new row.
const UG_BANKS = Object.freeze([
  [1, 'Absa Bank Uganda', 'Absa Bank Uganda Limited'], [2, 'Bank of Africa Uganda', 'Bank of Africa Uganda Limited'], [3, 'BRAC Uganda Bank', 'BRAC Uganda Bank Limited'], [4, 'Centenary Bank', 'Centenary Bank'],
  [5, 'Cairo Bank Uganda', 'Cairo Bank Uganda'], [6, 'DFCU Bank', 'DFCU Bank'], [7, 'Diamond Trust Bank (DTB)', 'Diamond Trust Bank'], [8, 'Equity Bank Uganda', 'Equity Bank Uganda Limited'],
  [9, 'Ecobank Uganda', 'ECObank Uganda'], [10, 'Exim Bank Uganda', 'Exim Bank Uganda'], [11, 'EFC Uganda', 'EFC Uganda Limited'], [12, 'Finance Trust Bank', 'Finance Trust Bank'],
  [13, 'FINCA Uganda', 'Foundation of International Community Assistance Uganda'], [14, 'Guaranty Trust Bank (GTBank)', 'Guaranty Trust Bank Uganda'], [15, 'Housing Finance Bank', 'Housing Finance Bank'],
  [16, 'I&M Bank Uganda', 'I M Bank Uganda'], [17, 'KCB Bank Uganda', 'KCB Bank Uganda Limited'], [18, 'Mercantile Credit Bank', 'Mercantile Credit Bank'], [19, 'NCBA Bank Uganda', 'NCBA Bank Uganda'],
  [20, 'Opportunity Bank Uganda', 'Opportunity Bank Uganda Limited'], [21, 'Pride Microfinance', 'Pride Microfinance Ltd'], [22, 'PostBank Uganda', 'PostBank Uganda'], [23, 'Stanbic Bank Uganda', 'Stanbic Bank Uganda Limited'],
  [24, 'Standard Chartered Uganda', 'Standard Chartered Uganda'], [25, 'Tropical Bank', 'Tropical Bank'], [26, 'Salaam Bank Uganda', 'Salaam Bank Uganda'], [27, 'UGAFODE Microfinance', 'UGAFODE Microfinance Limited'],
  [28, 'United Bank for Africa (UBA)', 'United Bank for Africa'], [29, 'Wazalendo SACCO', 'Wazalendo Savings and Credit Cooperative Society'],
].map(([code, name, sent]) => Object.freeze({ code: String(code), name, sent })));
const UG_BANK_BY_NAME = new Map(UG_BANKS.map(b => [b.name, b]));
const ugBank = network => UG_BANK_BY_NAME.get(String(network || '')) || null;
// memberPhone: the member's own number. A bank payout has no wallet number, but BankPay asks for the recipient's mobile with every payout.
function ugRecipient(network, phone, zero, memberPhone) {
  const bank = ugBank(network);
  if (bank) {
    const acct = String(phone || '').replace(/[\s-]/g, ''), own = ugRecipient('MTN Mobile Money', memberPhone);
    if (!/^[A-Za-z0-9]{6,34}$/.test(acct) || !own) return null;
    return { bank: true, bankname: bank.sent, bankno: bank.code, cardnumber: acct, mobile: own.mobile };
  }
  const w = UG_WALLETS[String(network || '')];
  if (!w) return null;
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('256') && d.length > 9) d = d.slice(3);
  d = d.replace(/^0+/, '');
  if (!/^7\d{8}$/.test(d)) return null;
  return { bankname: w.bankname, bankno: w.bankno, cardnumber: (zero === false ? '' : '0') + d, mobile: d };
}
// Returns { ok:true, accepted:true, transId } when BankPay took the payout, { ok:true, accepted:false, message } when it REFUSED it (nothing was sent),
// and { ok:false } when the answer is unknown (the payout may or may not have been taken: check the order before doing anything else).
async function createPayout(cfg, o, fetchImpl) {
  try {
    const r = await post(String(cfg.base).replace(/\/+$/, '') + '/Pay-payment-draw.aspx', payoutForm(cfg, o), cfg.timeoutMs, fetchImpl);
    const j = r.json;
    if (!j || (j.status === undefined && j.returncode === undefined)) return { ok: false };
    if (Number(j.status) === 1 && j.msg && typeof j.msg === 'object') {
      const st = String(j.msg.trade_state || '').toUpperCase();
      // status 1 means BankPay took the order. Its state can be SUCCESS, WAIT PAY or PENDING (still being processed): all of those are "taken".
      // Only a clear refusal state counts as not accepted: treating PENDING as a refusal put the row back to Pending while BankPay held the payout, and a second press paid it twice.
      if (/^(REFUSE(D)?|REJECT(ED)?|FAIL(ED)?|ERROR|CLOSED?|CANCEL(L?ED)?|INVALID|DENIED)$/.test(st.replace(/[\s_]+/g, ''))) return { ok: true, accepted: false, message: ('BankPay refused the payout (' + st + ')').slice(0, 200) };
      return { ok: true, accepted: true, transId: String(j.msg.transaction_id || ''), state: st || 'ACCEPTED' };
    }
    if (Number(j.status) === 0) return { ok: true, accepted: false, message: String(typeof j.msg === 'string' ? j.msg : (j.msg && j.msg.msg) || 'The payout was refused').slice(0, 200) };
    return { ok: false };
  } catch (e) { return { ok: false }; }
}
// { ok:true, state:'paid'|'wait'|'refused', amount, fee, message } or { ok:false }.
async function queryPayout(cfg, orderId, fetchImpl) {
  try {
    const f = { memberid: cfg.memberId, orderid: orderId };
    f.sign = sign(f, cfg.key);
    const r = await post(String(cfg.base).replace(/\/+$/, '') + '/Pay-Trade-dfquery.aspx', f, cfg.timeoutMs, fetchImpl);
    const j = r.json, raw = String(r.text || '').replace(/\s+/g, ' ').slice(0, 160);
    if (!j || String(j.returncode) !== '00') return { ok: false, raw: raw || ('HTTP ' + r.http) };
    if (j.orderid && String(j.orderid) !== String(orderId)) return { ok: false, raw: 'a different order came back' };
    const st = String(j.trade_state || '').toUpperCase().replace(/[\s_]+/g, '');
    const state = st === 'SUCCESS' ? 'paid' : st === 'REFUSE' || st === 'REFUSED' ? 'refused' : 'wait';
    return { ok: true, state, state_text: String(j.trade_state || ''), amount: Number(j.amount) || 0, fee: Number(j.fee) || 0, message: String(j.trade_msg || '').slice(0, 200) };
  } catch (e) { return { ok: false, raw: 'BankPay did not answer (' + String(e && e.message || e).slice(0, 60) + ')' }; }
}

// Balance inquiry: POST {base}/Pay-Trade-getBalance.aspx with memberid, currency (NOT signed; blank = every currency) and sign over memberid alone
// -> {memberid, balance, returncode:"00", sign}. Returns { ok:true, balance } or { ok:false }.
async function getBalance(cfg, fetchImpl) {
  try {
    const f = { memberid: cfg.memberId };
    f.sign = sign(f, cfg.key);
    if (cfg.currency) f.currency = cfg.currency;
    const r = await post(String(cfg.base).replace(/\/+$/, '') + '/Pay-Trade-getBalance.aspx', f, cfg.timeoutMs, fetchImpl);
    const j = r.json;
    if (!j || String(j.returncode) !== '00') return { ok: false, message: j && (j.msg || j.message) ? String(j.msg || j.message).slice(0, 200) : '' };
    const b = Number(j.balance);
    if (!Number.isFinite(b)) return { ok: false };
    return { ok: true, balance: b, raw: String(r.text || '').slice(0, 300) };
  } catch (e) { return { ok: false }; }
}

module.exports = { sign, signString, verifyNotify, applyDate, money2, amountText, orderForm, createOrder, queryOrder, NOTIFY_FIELDS, PAYOUT_NOTIFY_FIELDS, verifyPayoutNotify, UG_BANKS, ugBank, ugRecipient, UG_WALLETS, payoutForm, createPayout, queryPayout, getBalance };
