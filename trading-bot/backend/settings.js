// Settings the owner changes from the admin panel without touching the server. One document, read through a 15 s cache.
// Secret keys (MarzPay now; the cloud MT5 connector and Telegram later) are stored here, written from the panel, and NEVER sent back.
'use strict';
const { MODES, NAMES, modeOf } = require('./modes');
const { getDb } = require('./db');
const { cleanPlans } = require('./billing');
const { cleanSymbols, LIST } = require('./symbols');
const crypto = require('./crypto-pay');

const DEFAULTS = {
  brandName: 'Pip Pilot',     // shown on the site and in the emails/alerts (the owner can rename it in the admin)
  supportPhone: '', supportTelegram: '', whatsappCommunity: '', supportEmail: '', supportHours: '',
  paymentsEnabled: false,     // off until the owner switches it on and pastes the MarzPay key
  plans: null,                // null = the placeholder plans in billing.js
  symbols: null,              // null = the default symbol list in symbols.js
  marzpayKey: '',             // never sent back to the panel
  // Activation on the blockchain (crypto-pay.js). Our receiving addresses (one per network) and how to read each network.
  cryptoEnabled: false,
  wallets: { tron: '', bsc: '', btc: '' }, // USDT/USDC TRC-20 -> tron, USDT/USDC BEP-20 -> bsc, Bitcoin -> btc
  tronApiKey: '',             // optional TronGrid key (never sent back)
  bscRpcUrl: '',              // optional node address with a key, e.g. from NodeReal/Ankr (never sent back); '' = the public BNB node
  confirmations: { tron: 19, bsc: 15, btc: 2 },
  trialDays: 0,               // free days for every NEW account (0 = none)
  signupsOpen: true,
  singleDevice: true,
  riskDefaults: { riskPercent: 0.5, maxDailyLossPercent: 3, maxOpenTrades: 3 }, // what a user's bot starts with (later stages)
  // The strategy runner. It is OFF until the owner switches it on, and it trades DEMO accounts only until the owner also allows real ones.
  runnerEnabled: false,
  runnerAllowReal: false,
  scalpEnabled: true,         // may people choose Scalping? Off = hidden, and whoever chose it trades as Day Trading (modes.js); the same for the next three
  swingEnabled: true,
  reversionEnabled: true,
  followEnabled: true,
  growthPlan: true,           // trade size follows the bot's own results (engine/growth.js); never above the user's setting
  secondLook: true,           // every signal gets the second look of engine/evidence.js; strong ones may run further
  smartCare: true,            // open trades get the professional care of engine/care.js on top of the mode's own exits
  learningEnabled: true,      // the bot leaves out kinds of trade that clearly did worse before (learner.js); off = every signal is taken
  engineMode: 'day',          // an id from modes.js: the default for users who did not pick one
  engineConfig: null,         // overrides for the strategy engine (validated by the engine itself); null = the engine's own defaults
  riskMaxPercent: 2,          // the most a user may risk per trade (the engine itself never allows more than 2)
  metaApiToken: '',           // MetaApi API token (secret: never sent back); the cloud MT5 bridge
  chartsFeedLogin: '',        // MT5 login of a linked account whose market prices feed the charts of people who have not linked one yet ('' = off)
  mt5Connector: 'auto',       // where MT5 runs: 'own' (this server, mt5/bridge.js), 'metaapi', or 'auto' = own server when it is set up
  metaApiRegion: 'new-york',  // where the user's cloud terminals run
  metaApiReliability: 'regular', // 'high' doubles the cost (redundant servers)
  // Support chat help page (support.js has the defaults used while these are null) and the translation API (i18n.js).
  supportFaq: null, supportTroubleshooting: null, supportCanned: null,   // null = the built-in texts; [] = deliberately empty
  i18nEnabled: false,         // machine translation of the interface; off until the owner switches it on
  i18nProvider: 'mymemory',   // mymemory (free, no key) | google | deepl | libretranslate
  i18nApiKey: '',             // provider key (secret: never sent back)
  i18nApiUrl: '',             // LibreTranslate server address; for DeepL an optional override (https://api-free.deepl.com or https://api.deepl.com)
  i18nDefaultLang: 'en',      // the language the site opens in for a visitor who has not chosen one (the texts themselves are always English)
  i18nLanguages: ['en', 'sw', 'fr', 'ar', 'pt', 'es', 'hi', 'lg'],
  i18nDailyCharBudget: 200000, // characters per UTC day sent to the provider, all visitors together
  storeBrokerPassword: true,  // keep the user's MT5 password (AES-256 encrypted) so a dropped link can be rebuilt; OFF = erased once the connector has the account
  legal: { operator: '', country: '', about: '' },   // shown in the Terms, Privacy and Cookies pages: who runs the service and whose law applies (blank = general wording)
  riskWarning: {
    version: 1,
    text: 'Trading foreign exchange, gold, indices and crypto with leverage carries a high level of risk and can result in the loss of all the money in your trading account. Past results do not guarantee future results. This bot follows fixed rules and can lose money, including during news, fast markets and gaps. Nothing here is financial advice or a promise of profit. The activation fee pays for access to the software only, it is not an investment. Only trade with money you can afford to lose.',
  },
  // High-impact news filter (news-calendar.js): no NEW trades 30 minutes before/after a High event for the symbol's currencies.
  news: { enabled: true, minutesBefore: 30, minutesAfter: 30, failMode: 'block', tier1: { enabled: false, minutesBefore: 45, minutesAfter: 60 } },
};

const TTL_MS = 15 * 1000;
let cached = null;
let cachedAt = 0;
async function getSettings() {
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  const doc = await getDb().collection('settings').findOne({ _id: 'app' });
  cached = { ...DEFAULTS, ...(doc || {}) };
  // The limit was 1 until the owner raised it to 2. A 1 saved before that was only the old default; one saved since (riskMaxSet) is a choice and stays.
  if (doc && !doc.riskMaxSet && doc.riskMaxPercent === 1) cached.riskMaxPercent = DEFAULTS.riskMaxPercent;
  cachedAt = Date.now();
  return cached;
}
function invalidate() { cached = null; cachedAt = 0; }

const num = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : fallback; };

// Every strategy the engine has, and whether it may trade.
function strategyList(s) {
  const engine = require('../engine/strategyEngine'); const set = ((s && s.engineConfig) || {}).strategies || {};
  return engine.STRATEGIES.map((x) => ({ id: x.id, name: x.name, on: set[x.id] !== false }));
}

// What the browser may see before signing in.
function publicConfig(s) {
  return {
    brandName: s.brandName, paymentsEnabled: s.paymentsEnabled === true && !!s.marzpayKey, signupsOpen: s.signupsOpen !== false,
    cryptoAssets: cryptoAssetsOn(s), legal: { operator: (s.legal || DEFAULTS.legal).operator || '', country: (s.legal || DEFAULTS.legal).country || '', about: (s.legal || DEFAULTS.legal).about || '' }, riskWarning: { version: (s.riskWarning || DEFAULTS.riskWarning).version, text: (s.riskWarning || DEFAULTS.riskWarning).text },
    support: { phone: s.supportPhone, telegram: s.supportTelegram, community: s.whatsappCommunity, email: s.supportEmail, hours: s.supportHours },
    i18n: require('./i18n').publicI18n(s),
  };
}
// The coins a user may pay with right now: crypto switched on AND a receiving address set for that network.
function cryptoAssetsOn(s) {
  if (s.cryptoEnabled !== true) return [];
  const w = s.wallets || {};
  return Object.entries(crypto.ASSETS).filter(([, a]) => w[a.chain]).map(([key, a]) => ({ key, coin: a.coin, network: a.network, networkLabel: a.networkLabel }));
}
// What the admin panel may see: everything except secrets (it only learns whether a key is set).
function adminView(s) {
  const { marzpayKey, tronApiKey, bscRpcUrl, metaApiToken, i18nApiKey, ...rest } = s;
  return { ...rest, engineMode: modeOf(null, s), marzpayKeySet: !!marzpayKey, tronApiKeySet: !!tronApiKey, bscRpcUrlSet: !!bscRpcUrl, metaApiTokenSet: !!metaApiToken, i18nApiKeySet: !!i18nApiKey };
}

// Validates and saves what the panel sent. Returns { ok } or { ok:false, message }. A blank key means "keep the one I have".
async function saveSettings(input) {
  const cur = await getSettings();
  const next = {};
  const text = (k, max) => { if (input[k] !== undefined) next[k] = String(input[k] || '').trim().slice(0, max); };
  text('brandName', 40); text('supportPhone', 30); text('supportTelegram', 80); text('whatsappCommunity', 200); text('supportEmail', 80); text('supportHours', 80);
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
    next.symbols = r.symbols; next.symbolsSet = LIST;
  }
  if (input.riskDefaults && typeof input.riskDefaults === 'object') {
    const d = cur.riskDefaults || DEFAULTS.riskDefaults;
    next.riskDefaults = {
      riskPercent: num(input.riskDefaults.riskPercent, 0.05, 2, d.riskPercent),
      maxDailyLossPercent: num(input.riskDefaults.maxDailyLossPercent, 0.5, 10, d.maxDailyLossPercent),
      maxOpenTrades: Math.round(num(input.riskDefaults.maxOpenTrades, 1, 10, d.maxOpenTrades)),
    };
  }
  if (input.metaApiToken !== undefined) {
    const t = String(input.metaApiToken).trim();
    if (t && (/\s/.test(t) || t.length < 40 || t.length > 4000)) return { ok: false, message: 'That does not look like a MetaApi token. Copy the whole API token from your MetaApi account.' };
    next.metaApiToken = t;   // '' removes it
  }
  if (input.chartsFeedLogin !== undefined) { const v = String(input.chartsFeedLogin).trim(); if (v && !/^\d{4,12}$/.test(v)) return { ok: false, message: 'The price source is an MT5 login number (digits only).' }; next.chartsFeedLogin = v; }
  if (input.mt5Connector !== undefined) next.mt5Connector = ['own', 'metaapi'].includes(input.mt5Connector) ? input.mt5Connector : 'auto';
  if (input.metaApiRegion !== undefined) { const r = String(input.metaApiRegion).trim().toLowerCase(); if (!/^[a-z0-9-]{2,30}$/.test(r)) return { ok: false, message: 'Region names use letters, digits and dashes, like new-york.' }; next.metaApiRegion = r; }
  if (input.metaApiReliability !== undefined) next.metaApiReliability = input.metaApiReliability === 'high' ? 'high' : 'regular';
  if (input.runnerEnabled !== undefined) next.runnerEnabled = !!input.runnerEnabled;
  if (input.runnerAllowReal !== undefined) next.runnerAllowReal = !!input.runnerAllowReal;
  for (const k of ['scalpEnabled', 'swingEnabled', 'reversionEnabled', 'followEnabled', 'learningEnabled', 'smartCare', 'secondLook', 'growthPlan']) if (input[k] !== undefined) next[k] = !!input[k];
  if (input.engineMode !== undefined) { if (!MODES.some((m) => m.id === input.engineMode)) return { ok: false, message: NAMES }; next.engineMode = input.engineMode; }
  if (input.riskMaxPercent !== undefined) next.riskMaxSet = true;
  if (input.riskMaxPercent !== undefined) next.riskMaxPercent = num(input.riskMaxPercent, 0.1, 2, cur.riskMaxPercent == null ? DEFAULTS.riskMaxPercent : cur.riskMaxPercent);
  if (input.engineConfig !== undefined) {
    if (input.engineConfig === null) next.engineConfig = null;
    else {
      const v = require('../engine/strategyEngine').validateConfig(input.engineConfig);
      if (!v.ok) return { ok: false, message: 'The engine settings were refused: ' + (v.errors || []).slice(0, 3).join('; ') };
      next.engineConfig = input.engineConfig;
    }
  }
  if (input.strategies !== undefined) {   // { trend: true, sweep: false, ... }: which strategies may open trades
    const g = input.strategies; const list = strategyList(cur);
    if (!g || typeof g !== 'object' || Object.entries(g).some(([k, v]) => !list.some((x) => x.id === k) || typeof v !== 'boolean')) return { ok: false, message: 'The list of strategies is not valid.' };
    const strategies = Object.fromEntries(list.map((x) => [x.id, g[x.id] === undefined ? x.on : g[x.id]]));
    if (!Object.values(strategies).some(Boolean)) return { ok: false, message: 'Keep at least one strategy on. To stop all trading, switch the trading engine off.' };
    next.engineConfig = { ...((next.engineConfig !== undefined ? next.engineConfig : cur.engineConfig) || {}), strategies };
  }
  const sup = require('./support');
  for (const [key, clean] of [['supportFaq', sup.cleanFaq], ['supportTroubleshooting', sup.cleanTroubleshooting], ['supportCanned', sup.cleanCanned]]) {
    if (input[key] === undefined) continue;
    if (input[key] === null) { next[key] = null; continue; }   // null = back to the built-in texts
    const r = clean(input[key]);
    if (!r.ok) return r;
    next[key] = r.value;
  }
  if (input.i18nEnabled !== undefined) next.i18nEnabled = input.i18nEnabled === true || input.i18nEnabled === 'true';
  if (input.i18nProvider !== undefined) { if (!require('./i18n').PROVIDERS.includes(input.i18nProvider)) return { ok: false, message: 'The translation provider must be mymemory, google, deepl or libretranslate.' }; next.i18nProvider = input.i18nProvider; }
  if (typeof input.i18nApiKey === 'string' && input.i18nApiKey.trim()) {
    const k = input.i18nApiKey.trim();
    if (/\s/.test(k) || k.length < 8 || k.length > 400) return { ok: false, message: 'That does not look like an API key. Copy the whole key from the translation provider.' };
    next.i18nApiKey = k;
  }
  if (input.i18nApiUrl !== undefined) {
    const u = String(input.i18nApiUrl || '').trim().replace(/\/+$/, '');
    if (u) {
      let url = null;
      try { url = new URL(u); } catch (_) { /* refused below */ }
      // http or https, no embedded password, never the cloud metadata address. (A LibreTranslate server on the same machine is allowed; only the admin can set this.)
      if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || u.length > 200 || /^169\.254\./.test(url.hostname)) return { ok: false, message: 'The translation server address must look like https://translate.example.com' };
    }
    next.i18nApiUrl = u;
  }
  if (input.i18nLanguages !== undefined) { const r = require('./i18n').cleanLanguages(input.i18nLanguages); if (!r.ok) return r; next.i18nLanguages = r.value; }
  if (input.i18nDefaultLang !== undefined) next.i18nDefaultLang = String(input.i18nDefaultLang || 'en').trim().toLowerCase();
  if (input.i18nDailyCharBudget !== undefined) { const n = Number(input.i18nDailyCharBudget); if (!Number.isInteger(n) || n < 0 || n > 50000000) return { ok: false, message: 'The daily translation budget must be a whole number of characters from 0 to 50,000,000.' }; next.i18nDailyCharBudget = n; }
  if (next.i18nDefaultLang !== undefined || next.i18nLanguages !== undefined) {
    const list = next.i18nLanguages || cur.i18nLanguages || DEFAULTS.i18nLanguages; const def = next.i18nDefaultLang !== undefined ? next.i18nDefaultLang : (cur.i18nDefaultLang || 'en');
    if (!list.includes(def)) return { ok: false, message: 'The default language must be one of the offered languages.' };
  }
  if (input.storeBrokerPassword !== undefined) next.storeBrokerPassword = !!input.storeBrokerPassword;
  if (input.legal && typeof input.legal === 'object') {
    const d = cur.legal || DEFAULTS.legal; const one = (v, was) => (v === undefined ? was || '' : String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80));
    // the owner's own words for the About us page: plain text, line breaks kept
    const about = input.legal.about === undefined ? d.about || '' : String(input.legal.about == null ? '' : input.legal.about).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f<>]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (about.length > 1500) return { ok: false, message: 'The About us text can have at most 1500 characters.' };
    next.legal = { operator: one(input.legal.operator, d.operator), country: one(input.legal.country, d.country), about };
  }
  if (input.riskWarning && typeof input.riskWarning === 'object') {
    const d = cur.riskWarning || DEFAULTS.riskWarning; const text = String(input.riskWarning.text == null ? d.text : input.riskWarning.text).trim();
    if (text.length < 80 || text.length > 3000) return { ok: false, message: 'The risk warning must be between 80 and 3000 characters.' };
    // Changing the wording is a NEW version: it is how a user's saved acceptance is tied to the exact text they saw.
    next.riskWarning = { version: text === d.text ? d.version : (Number(d.version) || 1) + 1, text };
  }
  if (input.news && typeof input.news === 'object') {
    const d = cur.news || DEFAULTS.news; const n = input.news; const t = n.tier1 || {}; const dt = d.tier1 || DEFAULTS.news.tier1;
    next.news = {
      enabled: n.enabled === undefined ? d.enabled !== false : !!n.enabled,
      minutesBefore: Math.round(num(n.minutesBefore, 5, 240, d.minutesBefore)),
      minutesAfter: Math.round(num(n.minutesAfter, 5, 240, d.minutesAfter)),
      failMode: n.failMode === 'allow' ? 'allow' : n.failMode === 'block' ? 'block' : d.failMode,
      tier1: { enabled: t.enabled === undefined ? !!dt.enabled : !!t.enabled, minutesBefore: Math.round(num(t.minutesBefore, 5, 480, dt.minutesBefore)), minutesAfter: Math.round(num(t.minutesAfter, 5, 480, dt.minutesAfter)) },
    };
  }
  if (input.wallets && typeof input.wallets === 'object') {
    const w = { ...(cur.wallets || {}) };
    for (const chain of ['tron', 'bsc', 'btc']) {
      if (input.wallets[chain] === undefined) continue;
      const v = String(input.wallets[chain] || '').trim();
      if (v && !crypto.validAddress(chain, v)) return { ok: false, message: `That is not a valid ${chain === 'tron' ? 'TRON (starts with T)' : chain === 'bsc' ? 'BNB Smart Chain (starts with 0x)' : 'Bitcoin'} address. Copy it again from your wallet.` };
      w[chain] = v;
    }
    next.wallets = w;
  }
  if (input.confirmations && typeof input.confirmations === 'object') {
    const c = cur.confirmations || DEFAULTS.confirmations;
    // Never below the safe minimum for each network (crypto-pay.js MIN_CONFIRMATIONS): a payment that can still be reversed must not count.
    const M = crypto.MIN_CONFIRMATIONS;
    next.confirmations = { tron: Math.round(num(input.confirmations.tron, M.tron, 100, c.tron)), bsc: Math.round(num(input.confirmations.bsc, M.bsc, 100, c.bsc)), btc: Math.round(num(input.confirmations.btc, M.btc, 12, c.btc)) };
  }
  if (input.cryptoEnabled !== undefined) next.cryptoEnabled = input.cryptoEnabled === true || input.cryptoEnabled === 'true';
  if (typeof input.tronApiKey === 'string' && input.tronApiKey.trim()) next.tronApiKey = input.tronApiKey.trim().slice(0, 200);
  if (typeof input.bscRpcUrl === 'string' && input.bscRpcUrl.trim()) {
    const url = input.bscRpcUrl.trim();
    let host = '';
    try { host = new URL(url).hostname; } catch (_) { /* refused below */ }
    // https only, and never this machine or a private network (the server would otherwise be talking to its own insides).
    if (!/^https:\/\//i.test(url) || !host || /^(localhost|127\.|10\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(host) || !host.includes('.')) return { ok: false, message: 'The BNB node address must be a public https:// address' };
    next.bscRpcUrl = url.slice(0, 300);
  }
  if (typeof input.marzpayKey === 'string' && input.marzpayKey.trim()) next.marzpayKey = input.marzpayKey.trim().slice(0, 400);
  // A saved key or node address can be taken OFF again (a blank field only means "keep it"): { clear: ['tronApiKey', 'bscRpcUrl', 'marzpayKey'] }.
  const cleared = (Array.isArray(input.clear) ? input.clear : []).filter((k) => ['tronApiKey', 'bscRpcUrl', 'marzpayKey', 'metaApiToken', 'i18nApiKey'].includes(k));
  for (const k of cleared) next[k] = '';
  if (next.paymentsEnabled === true && !(next.marzpayKey || cur.marzpayKey)) return { ok: false, message: 'Paste the MarzPay key before switching payments on' };
  const wallets = next.wallets || cur.wallets || {};
  if (next.cryptoEnabled === true && !(wallets.tron || wallets.bsc || wallets.btc)) return { ok: false, message: 'Add at least one receiving address before switching crypto payments on' };
  await getDb().collection('settings').updateOne({ _id: 'app' }, { $set: next }, { upsert: true });
  invalidate();
  return { ok: true };
}
module.exports = { DEFAULTS, getSettings, invalidate, publicConfig, adminView, saveSettings, strategyList };
