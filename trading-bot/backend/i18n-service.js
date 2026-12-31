// Translation service: admin overrides > cache > provider, a daily character budget, abuse protection, admin tools.
// Pure provider code and the protection of placeholders/brand terms are in i18n.js. Routes are in routes-support.js. See API-SUPPORT.md.
//
// Collections
//   translations         { lang, hash (sha1 of source), source, text, provider, createdAt }  unique (lang, hash)
//   translationOverrides { lang, hash, source, text, updatedAt }                                 unique (lang, hash); an override ALWAYS wins
//   translationUsage     { _id: 'YYYY-MM-DD' (UTC), chars, calls, date, updatedAt }             characters sent to the provider that day (TTL 90 days)
'use strict';
const crypto = require('crypto');
const i18n = require('./i18n');

const MAX_STRINGS = 80;          // per request
const MAX_PROVIDER_CHARS = 600;  // longer strings are never sent to a provider (overrides still work for them)
const MAX_LOOKUP_CHARS = 3000;   // longer strings are ignored completely
const MAX_OVERRIDE_TEXT = 6000;
const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const USAGE_TTL_SECONDS = 90 * 24 * 3600;

async function ensureIndexes(db) {
  await db.collection('translations').createIndex({ lang: 1, hash: 1 }, { unique: true });
  await db.collection('translationOverrides').createIndex({ lang: 1, hash: 1 }, { unique: true });
  await db.collection('translationOverrides').createIndex({ updatedAt: -1 });
  await db.collection('translationUsage').createIndex({ updatedAt: 1 }, { expireAfterSeconds: USAGE_TTL_SECONDS });
}

// `opts.now`, `opts.fetchImpl`, `opts.endpoints` and `opts.sleep` are read at every use (tests change them after the server started).
function createI18nService(opts) {
  const { getDb, getSettings, symbolNames } = opts;
  const log = { warn: (...a) => (opts.log || console).warn(...a) };
  const now = () => (opts.now ? opts.now() : Date.now());
  const cache = () => getDb().collection('translations');
  const overrides = () => getDb().collection('translationOverrides');
  const usageCol = () => getDb().collection('translationUsage');
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const inflight = new Map(); // "lang|hash" -> Promise<string|null>: two visitors asking for the same new string cost ONE provider call
  const badUntil = new Map(); // "lang|hash" -> time: a string whose translation was thrown away is not sent again for an hour (it would cost budget every time)
  let pausedUntil = 0;        // after a provider failure we leave the provider alone for 30 seconds instead of hammering a service that is down

  // The provider as the settings describe it: { provider } or { why } (nothing configured = no provider call, ever).
  function build(s) {
    try { return { provider: i18n.createProvider({ provider: s.i18nProvider, apiKey: s.i18nApiKey, apiUrl: s.i18nApiUrl, fetchImpl: opts.fetchImpl, endpoints: opts.endpoints, sleep: opts.sleep }) }; }
    catch (e) { return { provider: null, why: e && e.message ? e.message : 'The translation provider is not set up.' }; }
  }
  const providerFrom = (s) => build(s).provider;
  async function termsFor(s) {
    let symbols = [];
    try { symbols = typeof symbolNames === 'function' ? await symbolNames(s) : []; } catch (_) { symbols = []; }
    return [...i18n.GLOSSARY, s.brandName, ...symbols];
  }
  const budgetOf = (s) => { const n = Number(s.i18nDailyCharBudget); const b = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 200000; return s.i18nProvider === 'mymemory' ? Math.min(b, i18n.FREE_DAILY_CHARS) : b; };

  async function usedToday() { const d = await usageCol().findOne({ _id: today() }); return d ? d.chars || 0 : 0; }
  // Takes `n` characters of today's budget; false (and nothing taken) when that would pass the limit. The counter is increased first and
  // checked after, so two requests at once can never both squeeze through the last characters.
  async function reserve(n, budget) {
    const id = today();
    await usageCol().updateOne({ _id: id }, { $inc: { chars: n, calls: 1 }, $set: { date: id, updatedAt: new Date(now()) } }, { upsert: true });
    const d = await usageCol().findOne({ _id: id });
    if ((d.chars || 0) > budget) { await usageCol().updateOne({ _id: id }, { $inc: { chars: -n, calls: -1 } }); return false; }
    return true;
  }
  const refund = (n) => usageCol().updateOne({ _id: today() }, { $inc: { chars: -n } });

  async function storeCache(lang, source, text, provider) {
    const hash = sha1(source);
    if (await cache().findOne({ lang, hash })) return;
    try { await cache().insertOne({ lang, hash, source, text, provider, createdAt: new Date(now()) }); }
    catch (e) { if (!e || e.code !== 11000) throw e; /* someone stored it a moment ago */ }
  }

  // ── the public translate ──────────────────────────────────────────────────
  // strings: array of English strings. Returns { translations (source -> text, only the ones we have), budgetExhausted }.
  async function translate(lang, strings) {
    const s = await getSettings();
    const translations = Object.create(null);
    let budgetExhausted = false;
    const unique = [...new Set(strings.filter((x) => typeof x === 'string' && x.trim() && x.length <= MAX_LOOKUP_CHARS))];
    if (!unique.length) return { translations, budgetExhausted };
    const hashes = new Map(unique.map((x) => [x, sha1(x)]));
    // 1. the admin's own wording always wins
    const ov = await (await overrides().find({ lang, hash: { $in: [...hashes.values()] } })).toArray();
    for (const o of ov) if (hashes.has(o.source)) translations[o.source] = o.text;
    // 2. what we already translated
    const afterOv = unique.filter((x) => translations[x] === undefined);
    if (afterOv.length) {
      const hit = await (await cache().find({ lang, hash: { $in: afterOv.map((x) => hashes.get(x)) } })).toArray();
      for (const c of hit) if (hashes.has(c.source)) translations[c.source] = c.text;
    }
    // 3. the provider, for what is left and safe to send
    const terms = await termsFor(s);
    const termRe = i18n.termRegex(terms);
    const todo = [];
    for (const x of afterOv.filter((y) => translations[y] === undefined)) {
      if (x.length > MAX_PROVIDER_CHARS || i18n.looksPersonal(x)) continue;
      if (!i18n.hasLetters(x.replace(termRe, ''))) { translations[x] = x; continue; } // only placeholders / brand terms / symbols: nothing to translate
      todo.push(x);
    }
    const provider = todo.length && now() >= pausedUntil ? providerFrom(s) : null;
    if (!todo.length || !provider) return { translations, budgetExhausted };

    // somebody else may already be translating the same new string
    const waiting = []; const mine = []; const deferred = new Map();
    for (const x of todo) {
      const key = lang + '|' + hashes.get(x);
      if ((badUntil.get(key) || 0) > now()) continue;
      if (inflight.has(key)) { waiting.push([x, inflight.get(key)]); continue; }
      let resolve; const p = new Promise((r) => { resolve = r; });
      inflight.set(key, p); deferred.set(x, { key, resolve }); mine.push(x);
    }
    const finish = (x, text) => { const d = deferred.get(x); if (d && d.key) { inflight.delete(d.key); d.resolve(text); d.key = null; } };
    try {
      if (mine.length) {
        // the daily budget: take the strings that fit in what is left today
        const budget = budgetOf(s);
        const left = budget - await usedToday();
        let take = []; let sum = 0;
        for (const x of mine) { if (sum + x.length <= left) { take.push(x); sum += x.length; } else budgetExhausted = true; }
        if (take.length && !(await reserve(sum, budget))) { take = []; sum = 0; budgetExhausted = true; }
        for (const x of mine) if (!take.includes(x)) finish(x, null);
        if (take.length) {
          const r = await i18n.translateMany(provider, take, lang, terms);
          const refundChars = r.failed.reduce((a, x) => a + x.length, 0); // a call that failed did not use the provider's quota
          if (refundChars) await refund(refundChars);
          if (r.error) { pausedUntil = now() + (r.error.code === 'quota' ? 3600000 : 30000); log.warn(`[i18n] ${provider.name} failed for ${lang}: ${String(r.error.message).slice(0, 200)}`); }
          for (const d of r.discarded) badUntil.set(lang + '|' + hashes.get(d.source), now() + 3600000);
          if (badUntil.size > 5000) badUntil.clear();
          for (const d of r.discarded) log.warn(`[i18n] translation to ${lang} discarded (${d.reason}) and English kept: "${d.source.slice(0, 60)}"`);
          for (const [x, text] of r.done) { await storeCache(lang, x, text, provider.name); translations[x] = text; finish(x, text); }
          for (const x of take) finish(x, null);
        }
      }
    } finally { for (const x of mine) finish(x, null); }
    for (const [x, p] of waiting) { const text = await p; if (text) translations[x] = text; }
    return { translations, budgetExhausted };
  }

  // ── admin ─────────────────────────────────────────────────────────────────
  async function test(lang, rawText) {
    const s = await getSettings();
    if (lang === 'en' || !i18n.languageList(s.i18nLanguages).some((l) => l.code === lang)) return { ok: false, message: 'Choose one of the languages in the list (not English).' };
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text || text.length > MAX_PROVIDER_CHARS) return { ok: false, message: `Type a sentence of up to ${MAX_PROVIDER_CHARS} characters to translate.` };
    const { provider, why } = build(s);
    if (!provider) return { ok: false, message: why };
    const started = now();
    const r = await i18n.translateMany(provider, [text], lang, await termsFor(s));
    if (r.error) return { ok: false, provider: provider.name, message: r.error.message, code: r.error.code };
    if (r.discarded.length) return { ok: false, provider: provider.name, message: `The provider answered, but its answer lost a placeholder or a protected term (${r.discarded[0].reason}), so it would be thrown away and English shown instead.`, code: 'discarded' };
    return { ok: true, provider: provider.name, lang, source: text, text: r.done.get(text), ms: Math.max(0, now() - started) };
  }

  const cleanSource = (v) => (typeof v === 'string' && v.trim() && v.length <= MAX_LOOKUP_CHARS ? v : null);
  async function overrideSave({ lang, source, text }) {
    const s = await getSettings();
    if (lang === 'en' || !i18n.languageList(s.i18nLanguages).some((l) => l.code === lang)) return { ok: false, status: 400, message: 'Choose one of the languages in the list (not English).' };
    const src = cleanSource(source);
    if (!src) return { ok: false, status: 400, message: `The English text is required (up to ${MAX_LOOKUP_CHARS} characters).` };
    const out = typeof text === 'string' ? text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() : '';
    if (!out || out.length > MAX_OVERRIDE_TEXT) return { ok: false, status: 400, message: `The translation is required (up to ${MAX_OVERRIDE_TEXT} characters).` };
    const need = i18n.placeholdersIn(src); const have = i18n.placeholdersIn(out);
    const missing = need.filter((p, i, a) => have.filter((h) => h === p).length < a.filter((q) => q === p).length);
    if (missing.length) return { ok: false, status: 400, message: `The translation must keep ${[...new Set(missing)].join(' ')} exactly as written.` };
    const hash = sha1(src); const at = new Date(now());
    const existing = await overrides().findOne({ lang, hash });
    let id;
    if (existing) { await overrides().updateOne({ _id: existing._id }, { $set: { text: out, updatedAt: at } }); id = existing._id; }
    else {
      try { id = (await overrides().insertOne({ lang, hash, source: src, text: out, updatedAt: at })).insertedId; }
      catch (e) { if (!e || e.code !== 11000) throw e; const again = await overrides().findOne({ lang, hash }); await overrides().updateOne({ _id: again._id }, { $set: { text: out, updatedAt: at } }); id = again._id; }
    }
    return { ok: true, override: { id: String(id), lang, source: src, text: out, updatedAt: at } };
  }
  async function overrideDelete({ lang, source }) {
    const src = cleanSource(source);
    const r = src ? await overrides().deleteOne({ lang: String(lang || ''), hash: sha1(src) }) : { deletedCount: 0 };
    return r.deletedCount ? { ok: true } : { ok: false, status: 404, message: 'No such saved translation.' };
  }
  async function overrideList({ lang, q, cursor, limit, toId }) {
    const size = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    const filter = {};
    if (lang) filter.lang = String(lang).slice(0, 10);
    const text = String(q || '').trim().slice(0, 60);
    if (text) { const rx = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); filter.$or = [{ source: { $regex: rx, $options: 'i' } }, { text: { $regex: rx, $options: 'i' } }]; }
    const total = await overrides().countDocuments(filter);
    const page = { ...filter };
    if (cursor) { const id = toId(cursor); if (!id) return { ok: false, status: 400, message: 'That page marker is not valid.' }; page._id = { $lt: id }; }
    const rows = await (await overrides().find(page).sort({ _id: -1 }).limit(size + 1)).toArray();
    const more = rows.length > size; const shown = rows.slice(0, size);
    return { ok: true, total, overrides: shown.map((o) => ({ id: String(o._id), lang: o.lang, source: o.source, text: o.text, updatedAt: o.updatedAt })), nextCursor: more ? String(shown[shown.length - 1]._id) : null };
  }

  async function perLanguage(col, s) {
    const out = {};
    for (const l of i18n.languageList(s.i18nLanguages)) if (l.code !== 'en') out[l.code] = await col().countDocuments({ lang: l.code });
    return out;
  }
  async function cacheStats() {
    const s = await getSettings();
    return { total: await cache().countDocuments({}), byLang: await perLanguage(cache, s) };
  }
  async function cacheClear(lang) {
    const r = await cache().deleteMany(lang ? { lang: String(lang).slice(0, 10) } : {});
    return { deleted: r.deletedCount || 0 };
  }
  async function usage() {
    const s = await getSettings(); const budget = budgetOf(s); const used = await usedToday();
    return { date: today(), charsUsed: used, budget, remaining: Math.max(0, budget - used), exhausted: used >= budget, provider: s.i18nProvider, configured: !!providerFrom(s), cached: await perLanguage(cache, s), overrides: await perLanguage(overrides, s) };
  }

  return { translate, test, overrideSave, overrideDelete, overrideList, cacheStats, cacheClear, usage, sha1 };
}

module.exports = { createI18nService, ensureIndexes, MAX_STRINGS, MAX_PROVIDER_CHARS, MAX_LOOKUP_CHARS, sha1 };
