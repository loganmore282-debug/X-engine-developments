// Machine translation of the interface through a provider API (Google Cloud Translation v2, DeepL or LibreTranslate), with no new dependencies.
// This file is PURE (no database, no settings): the language table, the protection of placeholders and brand/technical terms, the three
// provider adapters and the safety checks. The cache, the overrides, the daily budget and the routes are in i18n-service.js / routes-support.js.
//
// The adapters were written from the providers' public documentation and tested only against a pretend server (i18n-fake.testlib.js).
// The source language is ALWAYS English.
'use strict';

// code, English name, native name, right-to-left
const LANGUAGE_TABLE = [
  ['en', 'English', 'English', false], ['sw', 'Swahili', 'Kiswahili', false], ['fr', 'French', 'Français', false], ['ar', 'Arabic', 'العربية', true],
  ['pt', 'Portuguese', 'Português', false], ['es', 'Spanish', 'Español', false], ['hi', 'Hindi', 'हिन्दी', false], ['lg', 'Luganda', 'Luganda', false],
  ['de', 'German', 'Deutsch', false], ['it', 'Italian', 'Italiano', false], ['nl', 'Dutch', 'Nederlands', false], ['tr', 'Turkish', 'Türkçe', false],
  ['ru', 'Russian', 'Русский', false], ['zh', 'Chinese', '中文', false], ['ja', 'Japanese', '日本語', false], ['ko', 'Korean', '한국어', false],
  ['id', 'Indonesian', 'Bahasa Indonesia', false], ['ur', 'Urdu', 'اردو', true], ['bn', 'Bengali', 'বাংলা', false], ['am', 'Amharic', 'አማርኛ', false],
  ['rw', 'Kinyarwanda', 'Ikinyarwanda', false], ['yo', 'Yoruba', 'Yorùbá', false], ['ha', 'Hausa', 'Hausa', false], ['zu', 'Zulu', 'isiZulu', false],
  ['so', 'Somali', 'Soomaali', false], ['pl', 'Polish', 'Polski', false], ['vi', 'Vietnamese', 'Tiếng Việt', false], ['th', 'Thai', 'ไทย', false],
  ['fa', 'Persian', 'فارسی', true], ['he', 'Hebrew', 'עברית', true],
].map(([code, name, native, rtl]) => ({ code, name, native, rtl }));
const LANG_BY_CODE = new Map(LANGUAGE_TABLE.map((l) => [l.code, l]));
const DEFAULT_LANGUAGES = ['en', 'sw', 'fr', 'ar', 'pt', 'es', 'hi', 'lg'];
const PROVIDERS = ['mymemory', 'google', 'deepl', 'libretranslate'];

// What the browser may see: the enabled languages only. `settings` is the settings document; secrets are never read here.
function languageList(codes) { return (Array.isArray(codes) ? codes : DEFAULT_LANGUAGES).filter((c) => LANG_BY_CODE.has(c)).map((c) => ({ ...LANG_BY_CODE.get(c) })); }
function publicI18n(s) {
  const enabled = s.i18nEnabled === true;
  return { enabled, defaultLang: LANG_BY_CODE.has(s.i18nDefaultLang) ? s.i18nDefaultLang : 'en', languages: enabled ? languageList(s.i18nLanguages) : [] };
}
// A language the visitor may ask a translation for: enabled, in the list, and not English.
const isTranslatable = (s, lang) => s.i18nEnabled === true && lang !== 'en' && languageList(s.i18nLanguages).some((l) => l.code === lang);
// Validates the admin's list of language codes: known codes only, English always first, no repeats.
function cleanLanguages(input) {
  if (!Array.isArray(input) || input.length > 40) return { ok: false, message: 'Choose up to 40 languages from the list.' };
  const out = ['en'];
  for (const c of input) {
    const code = String(c || '').trim().toLowerCase();
    if (!LANG_BY_CODE.has(code)) return { ok: false, message: `"${String(c).slice(0, 20)}" is not a language we can offer. Pick from the list.` };
    if (!out.includes(code)) out.push(code);
  }
  return { ok: true, value: out };
}

// ── protection ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Terms that must never be translated. The caller adds the brand name and the symbol names.
const GLOSSARY = ['Pip Pilot', 'MetaTrader 5', 'MetaTrader 4', 'MetaTrader', 'MT5', 'MT4', 'MetaApi', 'MarzPay', 'TradingView', 'Telegram', 'WhatsApp', 'Exness', 'TronGrid',
  'USDT', 'USDC', 'BTC', 'USD', 'UGX', 'TRC-20', 'BEP-20', 'TRC20', 'BEP20', 'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'GBPJPY', 'US30', 'NAS100', 'BTCUSD', 'XAUUSDm'];
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// {name} {{name}} and printf-style %s %d %1$s
const PLACEHOLDER_SRC = String.raw`\{\{[^{}\s]{1,40}\}\}|\{[^{}\s]{1,40}\}|%(?:\d+\$)?[sd]`;
const placeholdersIn = (t) => String(t).match(new RegExp(PLACEHOLDER_SRC, 'g')) || [];
function termRegex(terms) {
  const list = [...new Set((terms || []).map((t) => String(t || '').trim()).filter((t) => t.length >= 2 && t.length <= 40))].sort((a, b) => b.length - a.length);
  const termPart = list.length ? `|(?<![A-Za-z0-9_])(?:${list.map(escRe).join('|')})(?![A-Za-z0-9_])` : '';
  return new RegExp(`(?:${PLACEHOLDER_SRC})${termPart}`, 'g');
}
const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decodeHtml = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|([a-zA-Z]{2,6}));/g, (m, dec, hex, name) => {
  if (name) return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : m;
  const cp = dec ? parseInt(dec, 10) : parseInt(hex, 16);
  return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
});

// mode 'html'  (Google, format html): protected pieces become <span translate="no">…</span>, everything else is HTML-escaped.
// mode 'token' (DeepL, LibreTranslate): protected pieces become numbered tokens [[1]], [[2]] …
function protect(text, terms, mode) {
  const re = termRegex(terms); const items = []; let out = ''; let last = 0; let m;
  while ((m = re.exec(text))) {
    const before = text.slice(last, m.index);
    out += mode === 'html' ? escHtml(before) : before;
    items.push(m[0]);
    out += mode === 'html' ? `<span translate="no">${escHtml(m[0])}</span>` : `[[${items.length}]]`;
    last = m.index + m[0].length;
  }
  const rest = text.slice(last);
  out += mode === 'html' ? escHtml(rest) : rest;
  return { text: out, items };
}
function restore(translated, items, mode) {
  let t = String(translated);
  if (mode === 'html') {
    t = t.replace(/<span\b[^>]*\btranslate\s*=\s*["']?no["']?[^>]*>([\s\S]*?)<\/span>/gi, '$1');
    return decodeHtml(t);
  }
  return t.replace(/\[\[\s*(\d+)\s*\]\]/g, (m, n) => (items[Number(n) - 1] !== undefined ? items[Number(n) - 1] : m));
}
// A translation is kept only if every placeholder and protected term of the source is still there, nothing was invented, and no marker is left over.
function verify(source, translated, items) {
  if (typeof translated !== 'string' || !translated.trim()) return { ok: false, reason: 'empty' };
  if (/\[\[\s*\d+\s*\]\]/.test(translated) && !/\[\[\s*\d+\s*\]\]/.test(source)) return { ok: false, reason: 'token left over' };
  if (/<\/?span\b/i.test(translated) && !/<\/?span\b/i.test(source)) return { ok: false, reason: 'markup left over' };
  if (translated.length > source.length * 8 + 60) return { ok: false, reason: 'too long' };
  const need = new Map();
  for (const it of items) need.set(it, (need.get(it) || 0) + 1);
  for (const [it, n] of need) { let c = 0; let i = -1; while ((i = translated.indexOf(it, i + 1)) >= 0) c += 1; if (c < n) return { ok: false, reason: 'lost ' + it }; }
  const src = new Set(placeholdersIn(source));
  for (const p of placeholdersIn(translated)) if (!src.has(p)) return { ok: false, reason: 'invented ' + p };
  return { ok: true };
}
// Things that must never be sent to a provider: e-mail addresses, long digit runs (phones, accounts, card-like numbers), long unbroken codes (txids, addresses, keys).
function looksPersonal(s) {
  const t = String(s);
  if (/[^\s@]+@[^\s@]+\.[^\s@]{2,}/.test(t)) return true;
  if (/\d{7,}/.test(t.replace(/(\d)[\s\-.()]+(?=\d)/g, '$1'))) return true;
  if (/[A-Za-z0-9]{32,}/.test(t)) return true;
  return false;
}
const hasLetters = (s) => /\p{L}/u.test(s);

// ── providers ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
class ProviderError extends Error {
  constructor(provider, code, message, status) { super(message); this.name = 'ProviderError'; this.provider = provider; this.code = code; this.status = status || 0; }
}
const BATCH = 50, TIMEOUT_MS = 10000;
const DEFAULT_ENDPOINTS = { google: 'https://translation.googleapis.com/language/translate/v2', deeplFree: 'https://api-free.deepl.com', deeplPro: 'https://api.deepl.com', mymemory: 'https://api.mymemory.translated.net' };
const FREE_DAILY_CHARS = 4500;   // MyMemory without an account: about 5,000 characters a day for this server's address

function redactor(secrets) {
  const list = secrets.filter((s) => s && String(s).length >= 4).map(String);
  return (text) => {
    let t = String(text == null ? '' : text);
    for (const s of list) t = t.split(s).join('***');
    return t.replace(/([?&]key=)[^&\s"']+/gi, '$1***').replace(/(DeepL-Auth-Key\s+)\S+/gi, '$1***').replace(/("?api_key"?\s*[:=]\s*"?)[^",\s}]+/gi, '$1***');
  };
}

// MyMemory: free, no key and no card. One text per request (at most 500 bytes), so a few run side by side. When the day's free amount is used up it
// answers with a WARNING sentence in place of the translation: that must never reach the website.
function myMemory({ base, fetchImpl, timeoutMs }) {
  const name = 'mymemory';
  const CODES = { zh: 'zh-CN' };
  async function one(text, lang) {
    if (Buffer.byteLength(text) > 500) return '';
    let res; let j = null;
    try { res = await fetchImpl(`${base}/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent('en|' + (CODES[lang] || lang))}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) }); j = await res.json().catch(() => null); }
    catch (e) { const late = e && (e.name === 'TimeoutError' || e.name === 'AbortError'); throw new ProviderError(name, late ? 'timeout' : 'network', late ? 'MyMemory did not answer in time.' : 'Could not reach MyMemory.'); }
    const status = Number(j && j.responseStatus) || res.status; const out = j && j.responseData && j.responseData.translatedText;
    if (status === 429 || (j && j.quotaFinished === true) || /MYMEMORY WARNING/i.test(String(out || ''))) throw new ProviderError(name, 'quota', 'The free translations for today are used up. They continue tomorrow.', 429);
    if (status !== 200) throw new ProviderError(name, status >= 500 ? 'server_error' : 'rejected', `MyMemory answered ${status}.`, status);
    if (typeof out !== 'string') throw new ProviderError(name, 'bad_response', 'MyMemory sent an answer we could not read.');
    return decodeHtml(out);
  }
  return { name, mode: 'token', batchSize: 5, stopOnError: true, translateBatch: (texts, lang) => Promise.all(texts.map((t) => one(t, lang.toLowerCase()))) };
}

// opts: provider, apiKey, apiUrl, fetchImpl (default global fetch), timeoutMs, sleep, endpoints (tests), allowHttp (tests/self-hosted)
function createProvider(opts) {
  const name = opts.provider;
  if (!PROVIDERS.includes(name)) throw new ProviderError(name, 'not_configured', 'Unknown translation provider');
  const key = String(opts.apiKey || '');
  const redact = redactor([key]);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const timeoutMs = opts.timeoutMs || TIMEOUT_MS;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const ep = { ...DEFAULT_ENDPOINTS, ...(opts.endpoints || {}) };
  const apiUrl = String(opts.apiUrl || '').trim().replace(/\/+$/, '');
  if (name === 'mymemory') return myMemory({ base: ep.mymemory, fetchImpl, timeoutMs });
  let spec;
  if (name === 'google') {
    spec = {
      mode: 'html',
      build: (texts, target) => ({ url: `${ep.google}?key=${encodeURIComponent(key)}`, headers: {}, body: { q: texts, target, source: 'en', format: 'html' } }),
      parse: (j) => (j && j.data && Array.isArray(j.data.translations) ? j.data.translations.map((x) => x && x.translatedText) : null),
      errMsg: (j) => j && j.error && j.error.message,
      lang: (c) => c.toLowerCase(),
    };
  } else if (name === 'deepl') {
    // DeepL's key is sent in a header, so it only ever goes to DeepL's own two addresses: any other saved address (for example one left over from LibreTranslate) is ignored.
    const own = /^https:\/\/api(-free)?\.deepl\.com$/i.test(apiUrl) ? apiUrl : '';
    const base = own || (key.endsWith(':fx') ? ep.deeplFree : ep.deeplPro);
    spec = {
      mode: 'token',
      build: (texts, target) => ({ url: `${base}/v2/translate`, headers: { Authorization: `DeepL-Auth-Key ${key}` }, body: { text: texts, source_lang: 'EN', target_lang: target } }),
      parse: (j) => (j && Array.isArray(j.translations) ? j.translations.map((x) => x && x.text) : null),
      errMsg: (j) => j && (j.message || j.detail),
      lang: (c) => c.toUpperCase(),
    };
  } else {
    if (!apiUrl) throw new ProviderError(name, 'not_configured', 'LibreTranslate needs the address of its server (i18nApiUrl).');
    spec = {
      mode: 'token',
      build: (texts, target) => ({ url: `${apiUrl}/translate`, headers: {}, body: { q: texts, source: 'en', target, format: 'text', ...(key ? { api_key: key } : {}) } }),
      parse: (j) => (j && Array.isArray(j.translatedText) ? j.translatedText : null),
      errMsg: (j) => j && j.error,
      lang: (c) => c.toLowerCase(),
    };
  }
  if (name !== 'libretranslate' && !key) throw new ProviderError(name, 'not_configured', 'No API key is saved for the translation provider.');

  async function post(req) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res; let raw = '';
      try {
        res = await fetchImpl(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...req.headers }, body: JSON.stringify(req.body), signal: ctl.signal });
        raw = await res.text();
      } catch (e) {
        clearTimeout(timer);
        const timedOut = e && (e.name === 'AbortError' || ctl.signal.aborted);
        throw new ProviderError(name, timedOut ? 'timeout' : 'network', timedOut ? `The ${name} server did not answer within ${Math.round(timeoutMs / 1000)} seconds.` : `Could not reach the ${name} server (${redact((e && (e.cause && e.cause.code || e.code)) || 'network error')}).`);
      }
      clearTimeout(timer);
      let json = null; try { json = raw ? JSON.parse(raw) : null; } catch (_) { json = null; }
      if (res.status >= 200 && res.status < 300) return json;
      const detail = redact(spec.errMsg(json) || raw || '').replace(/\s+/g, ' ').slice(0, 200);
      lastErr = new ProviderError(name, res.status === 429 ? 'rate_limited' : res.status >= 500 ? 'server_error' : res.status === 401 || res.status === 403 ? 'auth' : 'rejected', `${name} answered HTTP ${res.status}${detail ? ': ' + detail : ''}`, res.status);
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        const ra = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 3) * 1000 : 600);
        continue;
      }
      throw lastErr;
    }
    throw lastErr;
  }

  // One provider call (<= 50 texts) -> the translated texts in the same order.
  async function translateBatch(texts, lang) {
    const req = spec.build(texts, spec.lang(lang));
    const json = await post(req);
    const out = spec.parse(json);
    if (!out || out.length !== texts.length) throw new ProviderError(name, 'bad_response', `${name} sent an answer we could not read.`);
    return out.map((t) => (typeof t === 'string' ? t : ''));
  }
  return { name, mode: spec.mode, batchSize: BATCH, translateBatch };
}

// Translates `sources` (unique strings, English) into `lang`. Never throws: provider failures end up in `error` and the strings in `failed`.
//   -> { done: Map(source -> text), discarded: [{source, reason}], failed: [source], error: ProviderError|null, sent: number of characters sent }
async function translateMany(provider, sources, lang, terms) {
  const done = new Map(); const discarded = []; const failed = []; let error = null; let sent = 0;
  const prepared = sources.map((s) => ({ source: s, ...protect(s, terms, provider.mode) }));
  for (let i = 0; i < prepared.length; i += provider.batchSize) {
    const chunk = prepared.slice(i, i + provider.batchSize);
    let out;
    if (error && provider.stopOnError) { for (const c of chunk) failed.push(c.source); continue; }
    try { out = await provider.translateBatch(chunk.map((c) => c.text), lang); sent += chunk.reduce((a, c) => a + c.source.length, 0); }
    catch (e) { error = error || (e instanceof ProviderError ? e : new ProviderError(provider.name, 'error', 'Translation failed')); for (const c of chunk) failed.push(c.source); continue; }
    chunk.forEach((c, k) => {
      const text = restore(out[k], c.items, provider.mode).trim();
      const v = verify(c.source, text, c.items);
      if (v.ok) done.set(c.source, text); else discarded.push({ source: c.source, reason: v.reason });
    });
  }
  return { done, discarded, failed, error, sent };
}

module.exports = {
  LANGUAGE_TABLE, DEFAULT_LANGUAGES, PROVIDERS, GLOSSARY, BATCH, TIMEOUT_MS, ProviderError,
  languageList, publicI18n, isTranslatable, cleanLanguages,
  protect, restore, verify, looksPersonal, hasLetters, placeholdersIn, termRegex, decodeHtml, escHtml,
  createProvider, translateMany, FREE_DAILY_CHARS,
};
