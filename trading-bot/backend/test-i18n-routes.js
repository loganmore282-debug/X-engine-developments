#!/usr/bin/env node
/** Translation API through the real server routes: settings, languages, translate (override > cache > provider), budget, abuse protection, admin tools. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000';
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const http = require('http');
const { startProviderFake } = require('./i18n-fake.testlib');
const { app } = require('./server');
const routes = require('./routes-support');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { log() {}, info() {}, warn() {}, error() {} };

(async () => {
  const SECRET = 'SECRET-LIBRE-KEY-123456';
  const fake = await startProviderFake({ libreKey: SECRET });
  let clock = Date.now();
  Object.assign(routes._test.i18nOptions, { now: () => clock, log: quiet, sleep: async () => {}, endpoints: fake.endpoints });
  const srv = app.listen(0); const port = srv.address().port;
  const call = (method, path, body, token, ip) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(ip ? { 'x-forwarded-for': ip } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = {}; } resolve({ status: res.statusCode, json: j, raw: b, headers: res.headers }); }); }); r.on('error', () => resolve({ status: 0, json: {}, raw: '', headers: {} })); r.write(d); r.end(); });
  const A = (await call('POST', '/admin/login', { key: process.env.ADMIN_KEY })).json.token;
  const adm = (path, body) => call('POST', path, body || {}, A);
  const save = (body) => adm('/admin/settings/save', body);
  const settings = async () => (await adm('/admin/settings/get')).json.settings;
  const tr = (lang, strings, ip) => call('POST', '/i18n/translate', { lang, strings }, null, ip || '10.1.0.1');
  const col = (n) => db.data[n] || [];

  // ── off by default ──────────────────────────────────────────────────────────
  let r = await call('GET', '/i18n/languages');
  ck(r.status === 200 && r.json.enabled === false && r.json.defaultLang === 'en' && Array.isArray(r.json.languages) && r.json.languages.length === 0, 'GET /i18n/languages: off by default, no languages');
  r = await call('GET', '/config'); ck(r.json.config.i18n && r.json.config.i18n.enabled === false && r.json.config.i18n.languages.length === 0, '/config carries i18n (off)');
  ck((await tr('sw', ['Hello'])).status === 400, 'translating while it is off is refused');
  let st = await settings();
  ck(st.i18nEnabled === false && st.i18nProvider === 'mymemory' && st.i18nDefaultLang === 'en' && st.i18nDailyCharBudget === 200000 && st.i18nLanguages.join() === 'en,sw,fr,ar,pt,es,hi,lg' && st.i18nApiKeySet === false && !('i18nApiKey' in st), 'settings defaults: off, the free service, en, 200000 characters a day, the 8 languages, no key');

  // ── settings validation and secrets ─────────────────────────────────────────
  ck((await save({ i18nProvider: 'bing' })).status === 400 && (await save({ i18nLanguages: ['sw', 'klingon'] })).status === 400 && (await save({ i18nApiUrl: 'ftp://x' })).status === 400 && (await save({ i18nApiUrl: 'http://169.254.169.254/' })).status === 400 && (await save({ i18nApiUrl: 'https://u:p@x.com' })).status === 400, 'bad provider, language, server address are refused');
  ck((await save({ i18nDailyCharBudget: -1 })).status === 400 && (await save({ i18nDailyCharBudget: 'lots' })).status === 400 && (await save({ i18nDailyCharBudget: 1.5 })).status === 400 && (await save({ i18nApiKey: 'has space in it' })).status === 400, 'bad budget and bad key are refused');
  ck((await save({ i18nLanguages: ['sw'], i18nDefaultLang: 'fr' })).status === 400 && (await save({ i18nDefaultLang: 'fr' })).status === 200 && (await settings()).i18nDefaultLang === 'fr', 'the default language must be one of the offered ones');
  await save({ i18nDefaultLang: 'en' });
  r = await save({ i18nProvider: 'libretranslate', i18nApiUrl: fake.base + '/', i18nApiKey: SECRET, i18nEnabled: true, i18nDailyCharBudget: 100000 });
  st = await settings(); const rawSettings = (await adm('/admin/settings/get')).raw; const pub = (await call('GET', '/config')).raw + (await call('GET', '/i18n/languages')).raw;
  ck(r.status === 200 && st.i18nApiKeySet === true && st.i18nApiUrl === fake.base && !rawSettings.includes(SECRET) && !pub.includes(SECRET), 'the key is saved, the admin only sees i18nApiKeySet, and it is in no public answer');
  await save({ i18nApiKey: '' }); ck((await settings()).i18nApiKeySet === true, 'a blank key field means keep the one I have');
  r = await call('GET', '/i18n/languages');
  ck(r.json.enabled === true && r.json.languages.length === 8 && r.json.languages[0].code === 'en' && r.json.languages.find((l) => l.code === 'ar').rtl === true && r.json.languages.find((l) => l.code === 'sw').native === 'Kiswahili' && Object.keys(r.json.languages[0]).sort().join() === 'code,name,native,rtl', 'GET /i18n/languages when on: 8 languages with code, name, native, rtl');
  r = await call('GET', '/config'); ck(r.json.config.i18n.enabled === true && r.json.config.i18n.languages.length === 8 && r.json.config.i18n.defaultLang === 'en', '/config carries the same list');

  // ── translate: provider, cache, order ───────────────────────────────────────
  fake.st.requests.length = 0;
  r = await tr('sw', ['Hello {name}', 'Press Start on MT5', 'Hello {name}', '  ', 5, null]);
  const tl = r.json.translations;
  ck(r.status === 200 && r.json.lang === 'sw' && Object.keys(tl).length === 2 && tl['Hello {name}'].includes('{name}') && tl['Press Start on MT5'].includes('MT5') && tl['Press Start on MT5'].includes('PRESS START ON'), 'POST /i18n/translate: translations keyed by the English text, placeholders and MT5 kept');
  ck(fake.st.requests.length === 1 && fake.st.requests[0].body.q.length === 2, 'duplicates are sent once, in ONE provider call');
  const row = col('translations').find((c) => c.source === 'Press Start on MT5');
  ck(col('translations').length === 2 && row && row.lang === 'sw' && /^[0-9a-f]{40}$/.test(row.hash) && row.provider === 'libretranslate' && row.createdAt instanceof Date && row.text === tl['Press Start on MT5'], 'cache rows: lang, sha1 hash, source, text, provider, createdAt');
  r = await tr('sw', ['Hello {name}', 'Press Start on MT5']); ck(Object.keys(r.json.translations).length === 2 && fake.st.requests.length === 1, 'the second request is served from the cache: no provider call');
  r = await tr('fr', ['Hello {name}']); ck(fake.st.requests.length === 2 && col('translations').length === 3 && r.json.translations['Hello {name}'].startsWith('[fr]'), 'another language is another cache entry');
  // override > cache
  r = await adm('/admin/i18n/overrides/save', { lang: 'sw', source: 'Press Start on MT5', text: 'Bonyeza Anza kwenye MT5 (imehakikiwa)' });
  ck(r.status === 200 && r.json.override.text.includes('imehakikiwa'), 'admin saves a human translation');
  r = await tr('sw', ['Press Start on MT5', 'Hello {name}']);
  ck(r.json.translations['Press Start on MT5'] === 'Bonyeza Anza kwenye MT5 (imehakikiwa)' && r.json.translations['Hello {name}'].startsWith('[sw]') && fake.st.requests.length === 2, 'the override ALWAYS wins over the cached machine translation (no provider call)');
  // override for a string that was never cached: no provider call
  await adm('/admin/i18n/overrides/save', { lang: 'sw', source: 'Risk warning text for people', text: 'Onyo la hatari kwa watu' });
  r = await tr('sw', ['Risk warning text for people']);
  ck(r.json.translations['Risk warning text for people'] === 'Onyo la hatari kwa watu' && fake.st.requests.length === 2, 'an override for a brand-new string needs no provider');
  // a long legal text (over 600 characters) can have an override, but is never sent to a provider
  const legal = 'Trading carries risk. '.repeat(40);
  ck(legal.length > 600, 'precondition: the legal text is over 600 characters');
  r = await tr('sw', [legal]); ck(Object.keys(r.json.translations).length === 0 && fake.st.requests.length === 2, 'a string over 600 characters is never sent to the provider');
  await adm('/admin/i18n/overrides/save', { lang: 'sw', source: legal, text: 'Biashara ina hatari. '.repeat(40) });
  r = await tr('sw', [legal]); ck(r.json.translations[legal] === 'Biashara ina hatari. '.repeat(40).trim(), '...but a human override for it is served');
  await adm('/admin/i18n/overrides/delete', { lang: 'sw', source: 'Press Start on MT5' });
  r = await tr('sw', ['Press Start on MT5']); ck(r.json.translations['Press Start on MT5'] === row.text, 'deleting the override brings the cached translation back');

  // ── input rules ─────────────────────────────────────────────────────────────
  ck((await tr('en', ['Hi'])).status === 400 && (await tr('de', ['Hi'])).status === 400 && (await tr('', ['Hi'])).status === 400 && (await tr('SW'.toLowerCase(), 'nope')).status === 400, 'English, a language that is not offered, no language, or strings that are not a list: 400');
  ck((await tr('sw', Array.from({ length: 81 }, (_, i) => 's' + i))).status === 400 && (await tr('sw', Array.from({ length: 80 }, (_, i) => 'Word ' + i))).status === 200, 'at most 80 strings');
  ck((await tr('sw', [])).status === 200, 'an empty list is fine');
  // personal data never reaches the provider
  const before = fake.st.requests.length;
  r = await tr('sw', ['Call me on 0704 000 222', 'Mail a.person@example.com please', 'Order 12345678 is late', '0x' + 'ab'.repeat(30), 'x'.repeat(700)]);
  ck(Object.keys(r.json.translations).length === 0 && fake.st.requests.length === before, 'phone numbers, e-mail addresses, long digit runs, long codes and over-long strings are never sent');
  r = await tr('sw', ['{count}', 'MT5', 'XAUUSD', '1 / 2']); ck(Object.keys(r.json.translations).length === 4 && r.json.translations['{count}'] === '{count}' && fake.st.requests.length === before, 'strings with nothing to translate are returned as they are, free of cost');

  // ── no key = no provider ────────────────────────────────────────────────────
  await save({ clear: ['i18nApiKey'] }); await save({ i18nProvider: 'google' });
  const n0 = fake.st.requests.length;
  r = await tr('sw', ['Hello {name}', 'A sentence nobody translated yet']);
  ck(r.status === 200 && Object.keys(r.json.translations).length === 1 && r.json.translations['Hello {name}'] && fake.st.requests.length === n0 && (await settings()).i18nApiKeySet === false, 'without a key: cached and override strings still come back, nothing is sent to a provider');
  await save({ i18nProvider: 'libretranslate', i18nApiKey: SECRET });

  // ── the daily budget ────────────────────────────────────────────────────────
  col('translationUsage').length = 0;
  await save({ i18nDailyCharBudget: 50 });
  const s1 = 'Alpha beta gamma', s2 = 'Delta epsilon zeta', s3 = 'Another quite long sentence here';
  const calls0 = fake.st.requests.length;
  r = await tr('sw', [s1, s2, s3]);
  ck(r.status === 200 && r.json.translations[s1] && r.json.translations[s2] && !r.json.translations[s3] && r.headers['x-translate-budget'] === 'exhausted', 'budget 50: the first two (34 characters) fit, the third does not, header X-Translate-Budget: exhausted');
  r = await adm('/admin/i18n/usage'); ck(r.json.usage.charsUsed === 34 && r.json.usage.budget === 50 && r.json.usage.remaining === 16 && r.json.usage.date === new Date(clock).toISOString().slice(0, 10), 'usage: 34 of 50 characters used, counted for provider calls only');
  r = await tr('sw', [s1, 'Fresh words please now']);
  ck(r.json.translations[s1] && !r.json.translations['Fresh words please now'] && r.headers['x-translate-budget'] === 'exhausted' && fake.st.requests.length === calls0 + 1, 'cached strings are still served; the new one is not translated (no provider call)');
  ck((await adm('/admin/i18n/usage')).json.usage.charsUsed === 34, 'cache hits and refusals cost no budget');
  r = await tr('sw', [s1]); ck(!r.headers['x-translate-budget'], 'no header when nothing was held back');
  clock += 26 * 3600 * 1000;   // next UTC day
  r = await tr('sw', [s3]); ck(r.json.translations[s3] && !r.headers['x-translate-budget'] && (await adm('/admin/i18n/usage')).json.usage.charsUsed === s3.length, 'a new UTC day starts a new budget');
  // many at once can never pass the limit
  await save({ i18nDailyCharBudget: 60 }); clock += 26 * 3600 * 1000;
  // a slow database: every request reads today's usage BEFORE any of them has booked its characters (the worst case for a race)
  const origCol = db.collection; db.collection = (n) => { const c = origCol(n); if (n === 'translationUsage') { const f = c.findOne; c.findOne = async (...a) => { const v = await f.apply(c, a); await new Promise((x) => setTimeout(x, 40)); return v; }; } return c; };
  const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => tr('sw', ['Concurrent text number ' + String.fromCharCode(97 + i) + 'x'], '10.2.0.' + i)));
  const got = rs.filter((x) => Object.keys(x.json.translations).length).length;
  db.collection = origCol;
  const used = (await adm('/admin/i18n/usage')).json.usage.charsUsed;
  ck(used <= 60 && got <= 3 && got >= 1, `six simultaneous requests of 23 characters against a budget of 60 never overspend (used ${used}, served ${got})`);
  await save({ i18nDailyCharBudget: 200000 }); clock += 26 * 3600 * 1000;

  // ── one provider call for the same new string, even at the same moment ─────
  fake.st.delayMs = 120; const c1 = fake.st.requests.length;
  const dd = await Promise.all([tr('sw', ['Same new sentence for everyone'], '10.3.0.1'), tr('sw', ['Same new sentence for everyone'], '10.3.0.2'), tr('sw', ['Same new sentence for everyone'], '10.3.0.3')]);
  fake.st.delayMs = 0;
  ck(dd.every((x) => x.json.translations['Same new sentence for everyone']) && fake.st.requests.length === c1 + 1, 'three visitors asking for the same new string at once cost ONE provider call');

  // ── provider trouble ────────────────────────────────────────────────────────
  const u0 = (await adm('/admin/i18n/usage')).json.usage.charsUsed; const cache0 = col('translations').length;
  fake.st.failNext = [{ status: 500 }, { status: 500 }];
  r = await tr('sw', ['This one will fail at the provider'], '10.4.0.1');
  ck(r.status === 200 && Object.keys(r.json.translations).length === 0 && col('translations').length === cache0 && (await adm('/admin/i18n/usage')).json.usage.charsUsed === u0, 'a provider failure answers 200 without that string, caches nothing and gives the budget back');
  const c2 = fake.st.requests.length; r = await tr('sw', ['Try again right away please'], '10.4.0.1');
  ck(Object.keys(r.json.translations).length === 0 && fake.st.requests.length === c2, 'after a failure the provider is left alone for 30 seconds');
  clock += 31000; r = await tr('sw', ['Try again right away please'], '10.4.0.1'); ck(r.json.translations['Try again right away please'], 'and used again afterwards');
  // a translation that loses a placeholder is discarded and English stays
  fake.st.dropMarkers = true; const c3 = fake.st.requests.length;
  r = await tr('sw', ['Hello {name}, welcome to MT5 today'], '10.4.0.2');
  ck(r.status === 200 && !r.json.translations['Hello {name}, welcome to MT5 today'] && !col('translations').some((c) => c.source === 'Hello {name}, welcome to MT5 today') && fake.st.requests.length === c3 + 1, 'a translation that lost {name} or MT5 is DISCARDED and not cached (the client shows English)');
  fake.st.dropMarkers = false;
  r = await tr('sw', ['Hello {name}, welcome to MT5 today'], '10.4.0.2');
  ck(!r.json.translations['Hello {name}, welcome to MT5 today'] && fake.st.requests.length === c3 + 1, 'the same string is not sent again for an hour');
  clock += 2 * 3600 * 1000; r = await tr('sw', ['Hello {name}, welcome to MT5 today'], '10.4.0.2');
  ck(r.json.translations['Hello {name}, welcome to MT5 today'].includes('{name}'), 'and is tried again later');

  // the other two providers, wired through the same route (settings -> adapter -> cache)
  for (const [prov, key, path] of [['google', fake.st.googleKey, '/language/translate/v2'], ['deepl', fake.st.deeplKey, '/v2/translate']]) {
    await save({ i18nProvider: prov, i18nApiKey: key });
    const c = fake.st.requests.length; r = await tr('sw', ['Wiring check for the ' + prov + ' provider on MT5'], '10.5.0.1');
    const cached = col('translations').find((x) => x.source.startsWith('Wiring check for the ' + prov));
    ck(r.status === 200 && fake.st.requests.length === c + 1 && fake.st.requests[c].path === path && Object.values(r.json.translations)[0].includes('MT5') && cached && cached.provider === prov, `${prov} through the route: right address, MT5 kept, cached with provider "${prov}"`);
  }
  await save({ i18nProvider: 'libretranslate', i18nApiKey: SECRET });

  // ── admin tools ─────────────────────────────────────────────────────────────
  r = await adm('/admin/i18n/test', { lang: 'fr', text: 'Press {action} to open MT5' });
  ck(r.status === 200 && r.json.result.ok === true && r.json.result.text.includes('{action}') && r.json.result.text.includes('MT5') && r.json.result.provider === 'libretranslate' && typeof r.json.result.ms === 'number', 'POST /admin/i18n/test calls the provider and shows the result');
  ck((await adm('/admin/i18n/test', { lang: 'en', text: 'Hi' })).json.result.ok === false && (await adm('/admin/i18n/test', { lang: 'fr', text: '' })).json.result.ok === false, 'the test refuses English and empty text');
  await save({ i18nApiKey: 'WRONG-KEY-FOR-LIBRE-1' });
  r = await adm('/admin/i18n/test', { lang: 'fr', text: 'Hello there' });
  ck(r.json.result.ok === false && /400/.test(r.json.result.message) && !r.raw.includes('WRONG-KEY-FOR-LIBRE-1'), 'the test shows the provider\'s own error, never the key');
  await save({ i18nApiKey: SECRET }); fake.st.dropMarkers = true;
  r = await adm('/admin/i18n/test', { lang: 'fr', text: 'Hello {name}' }); fake.st.dropMarkers = false;
  ck(r.json.result.ok === false && r.json.result.code === 'discarded', 'the test says when an answer would be thrown away');
  await save({ clear: ['i18nApiKey'] }); r = await adm('/admin/i18n/test', { lang: 'fr', text: 'Hello' }); ck(r.json.result.ok === false, 'the test without a key says so'); await save({ i18nProvider: 'google' }); r = await adm('/admin/i18n/test', { lang: 'fr', text: 'Hello' }); ck(r.json.result.ok === false && /API key/.test(r.json.result.message), 'google without a key: the message says the key is missing'); await save({ i18nProvider: 'libretranslate' }); await save({ i18nApiKey: SECRET });
  r = await adm('/admin/i18n/overrides/list', { lang: 'sw' });
  ck(r.status === 200 && r.json.total === 2 && r.json.overrides.length === 2 && Object.keys(r.json.overrides[0]).sort().join() === 'id,lang,source,text,updatedAt' && r.json.nextCursor === null, 'overrides/list: rows with id, lang, source, text, updatedAt');
  for (let i = 0; i < 5; i += 1) await adm('/admin/i18n/overrides/save', { lang: 'fr', source: 'Source number ' + i, text: 'Texte ' + i });
  r = await adm('/admin/i18n/overrides/list', { lang: 'fr', limit: 2 }); const p2 = await adm('/admin/i18n/overrides/list', { lang: 'fr', limit: 2, cursor: r.json.nextCursor });
  ck(r.json.total === 5 && r.json.overrides.length === 2 && r.json.nextCursor && p2.json.overrides.length === 2 && p2.json.overrides[0].id !== r.json.overrides[0].id, 'overrides/list pages with a cursor');
  r = await adm('/admin/i18n/overrides/list', { q: 'number 3' }); ck(r.json.overrides.length === 1 && r.json.overrides[0].text === 'Texte 3', 'overrides/list searches the English and the translated text');
  ck((await adm('/admin/i18n/overrides/save', { lang: 'sw', source: 'Hello {name}, you have {count}', text: 'Habari {name}' })).status === 400, 'an override must keep every placeholder');
  ck((await adm('/admin/i18n/overrides/save', { lang: 'en', source: 'Hi', text: 'Hi' })).status === 400 && (await adm('/admin/i18n/overrides/save', { lang: 'sw', source: '', text: 'x' })).status === 400 && (await adm('/admin/i18n/overrides/save', { lang: 'sw', source: 'x', text: '' })).status === 400, 'English, an empty source or an empty translation are refused');
  await adm('/admin/i18n/overrides/save', { lang: 'sw', source: 'Risk warning text for people', text: 'Onyo jipya' });
  ck(col('translationOverrides').filter((o) => o.lang === 'sw' && o.source === 'Risk warning text for people').length === 1 && col('translationOverrides').find((o) => o.source === 'Risk warning text for people').text === 'Onyo jipya', 'saving the same source again updates it (one row)');
  ck((await adm('/admin/i18n/overrides/delete', { lang: 'sw', source: 'never saved' })).status === 404 && (await adm('/admin/i18n/overrides/delete', { lang: 'fr', source: 'Source number 0' })).status === 200, 'delete: 404 for an unknown one');
  r = await adm('/admin/i18n/cache/stats'); ck(r.status === 200 && r.json.total === col('translations').length && r.json.byLang.sw > 0 && r.json.byLang.fr > 0 && r.json.byLang.ar === 0, 'cache/stats: total and per language');
  const swBefore = r.json.byLang.sw; r = await adm('/admin/i18n/cache/clear', { lang: 'fr' });
  ck(r.json.deleted > 0 && (await adm('/admin/i18n/cache/stats')).json.byLang.fr === 0 && (await adm('/admin/i18n/cache/stats')).json.byLang.sw === swBefore, 'cache/clear {lang} clears one language only');
  r = await adm('/admin/i18n/cache/clear', {}); ck(r.json.deleted === swBefore && col('translations').length === 0 && col('translationOverrides').length > 0, 'cache/clear with no language clears all cached text, never the overrides');
  r = await adm('/admin/i18n/usage'); ck(r.json.usage.provider === 'libretranslate' && r.json.usage.configured === true && r.json.usage.overrides.sw === 2 && typeof r.json.usage.cached.sw === 'number' && r.json.usage.exhausted === false, 'usage: provider, configured, per-language cached/override counts');
  r = await adm('/admin/i18n/catalog'); ck(r.json.languages.length >= 30 && r.json.enabledCodes.length === 8 && r.json.providers.join() === 'mymemory,google,deepl,libretranslate', 'catalog: every language the admin may offer');
  const log = col('auditLog'); const logText = JSON.stringify(log);
  ck(log.some((e) => e.action === 'Saved a translation') && log.some((e) => e.action === 'Deleted a translation') && log.some((e) => e.action === 'Cleared the translation cache') && !logText.includes('imehakikiwa') && !logText.includes('Onyo la hatari') && !logText.includes(SECRET), 'admin changes are audit-logged, without the texts and without the key');
  for (const p of ['/admin/i18n/test', '/admin/i18n/overrides/list', '/admin/i18n/overrides/save', '/admin/i18n/overrides/delete', '/admin/i18n/cache/stats', '/admin/i18n/cache/clear', '/admin/i18n/usage', '/admin/i18n/catalog']) { if ((await call('POST', p, {})).status !== 401) { ck(false, p + ' needs the admin'); } }
  ck((await call('POST', '/admin/i18n/usage', {})).status === 401, 'the admin routes need an admin sign-in');

  // ── per-address limit: 60 requests per 10 minutes ───────────────────────────
  let last; for (let i = 0; i < 60; i += 1) last = await tr('sw', [], '10.9.9.9');
  const sixtyFirst = await tr('sw', [], '10.9.9.9'); const other = await tr('sw', [], '10.9.9.10');
  ck(last.status === 200 && sixtyFirst.status === 429 && /Too many/.test(sixtyFirst.json.message) && other.status === 200, 'the 61st request from one address in 10 minutes gets 429; another address is fine');
  ck((await call('GET', '/i18n/languages', null, null, '10.9.9.9')).status === 200, 'the language list is not part of that limit');

  srv.close(); await fake.close();
  console.log(bad ? `\n${bad} check(s) failed` : '\nall translation route checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
