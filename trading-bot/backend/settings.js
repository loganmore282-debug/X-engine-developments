// Settings the owner changes from the admin panel without touching the server. One document, read through a 15 s cache.
// Secret keys (MarzPay now; the cloud MT5 connector and Telegram later) are stored here, written from the panel, and NEVER sent back.
'use strict';
const { getDb } = require('./db');
const { cleanPlans } = require('./billing');
const { cleanSymbols } = require('./symbols');

const DEFAULTS = {
  brandName: 'Trading Bot',   // shown on the site; the owner picks the real name later
  supportPhone: '', supportWhatsapp: '', supportEmail: '', supportHours: '',
  paymentsEnabled: false,     // off until the owner switches it on and pastes the MarzPay key
  plans: null,                // null = the placeholder plans in billing.js
  symbols: null,              // null = the default symbol list in symbols.js
  marzpayKey: '',             // never sent back to the panel
  trialDays: 0,               // free days for every NEW account (0 = none)
  signupsOpen: true,
  singleDevice: true,
  riskDefaults: { riskPercent: 0.5, maxDailyLossPercent: 3, maxOpenTrades: 3 }, // what a user's bot starts with (later stages)
};

const TTL_MS = 15 * 1000;
let cached = null;
let cachedAt = 0;
async function getSettings() {
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  const doc = await getDb().collection('settings').findOne({ _id: 'app' });
  cached = { ...DEFAULTS, ...(doc || {}) };
  cachedAt = Date.now();
  return cached;
}
function invalidate() { cached = null; cachedAt = 0; }

const num = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : fallback; };

// What the browser may see before signing in.
function publicConfig(s) {
  return {
    brandName: s.brandName, paymentsEnabled: s.paymentsEnabled === true, signupsOpen: s.signupsOpen !== false,
    support: { phone: s.supportPhone, whatsapp: s.supportWhatsapp, email: s.supportEmail, hours: s.supportHours },
  };
}
// What the admin panel may see: everything except secrets (it only learns whether a key is set).
function adminView(s) {
  const { marzpayKey, ...rest } = s;
  return { ...rest, marzpayKeySet: !!marzpayKey };
}

// Validates and saves what the panel sent. Returns { ok } or { ok:false, message }. A blank key means "keep the one I have".
async function saveSettings(input) {
  const cur = await getSettings();
  const next = {};
  const text = (k, max) => { if (input[k] !== undefined) next[k] = String(input[k] || '').trim().slice(0, max); };
  text('brandName', 40); text('supportPhone', 30); text('supportWhatsapp', 30); text('supportEmail', 80); text('supportHours', 80);
  if (next.brandName === '') delete next.brandName;
  for (const k of ['paymentsEnabled', 'signupsOpen', 'singleDevice']) if (input[k] !== undefined) next[k] = input[k] === true || input[k] === 'true';
  if (input.trialDays !== undefined) next.trialDays = num(input.trialDays, 0, 60, cur.trialDays);
  if (input.plans !== undefined) {
    const r = cleanPlans(input.plans);
    if (!r.ok) return r;
    next.plans = r.plans;
  }
  if (input.symbols !== undefined) {
    const r = cleanSymbols(input.symbols);
    if (!r.ok) return r;
    next.symbols = r.symbols;
  }
  if (input.riskDefaults && typeof input.riskDefaults === 'object') {
    const d = cur.riskDefaults || DEFAULTS.riskDefaults;
    next.riskDefaults = {
      riskPercent: num(input.riskDefaults.riskPercent, 0.05, 2, d.riskPercent),
      maxDailyLossPercent: num(input.riskDefaults.maxDailyLossPercent, 0.5, 10, d.maxDailyLossPercent),
      maxOpenTrades: Math.round(num(input.riskDefaults.maxOpenTrades, 1, 10, d.maxOpenTrades)),
    };
  }
  if (typeof input.marzpayKey === 'string' && input.marzpayKey.trim()) next.marzpayKey = input.marzpayKey.trim().slice(0, 400);
  if (next.paymentsEnabled === true && !(next.marzpayKey || cur.marzpayKey)) return { ok: false, message: 'Paste the MarzPay key before switching payments on' };
  await getDb().collection('settings').updateOne({ _id: 'app' }, { $set: next }, { upsert: true });
  invalidate();
  return { ok: true };
}
module.exports = { DEFAULTS, getSettings, invalidate, publicConfig, adminView, saveSettings };
