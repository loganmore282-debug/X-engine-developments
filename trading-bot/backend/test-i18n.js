#!/usr/bin/env node
/** Translation building blocks: languages, protection of placeholders/brand terms, the three provider adapters (against a pretend server). */
'use strict';
const i18n = require('./i18n');
const { startProviderFake } = require('./i18n-fake.testlib');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const terms = [...i18n.GLOSSARY, 'EURUSD', 'Acme Bot'];
const noSleep = async () => {};

(async () => {
  // ── languages ───────────────────────────────────────────────────────────────
  const dflt = i18n.languageList(i18n.DEFAULT_LANGUAGES);
  ck(dflt.map((l) => l.code).join() === 'en,sw,fr,ar,pt,es,hi,lg' && dflt.find((l) => l.code === 'ar').rtl === true && dflt.filter((l) => l.rtl).length === 1, 'default languages: en sw fr ar pt es hi lg, only Arabic is right-to-left');
  ck(dflt.find((l) => l.code === 'sw').native === 'Kiswahili' && dflt.find((l) => l.code === 'fr').native === 'Français' && dflt.find((l) => l.code === 'hi').native === 'हिन्दी' && dflt.find((l) => l.code === 'lg').name === 'Luganda', 'display names are right');
  ck(i18n.publicI18n({ i18nEnabled: false, i18nLanguages: ['en', 'sw'] }).languages.length === 0, 'no languages are offered while translation is off');
  ck(i18n.publicI18n({ i18nEnabled: true, i18nLanguages: ['en', 'sw', 'xx'], i18nDefaultLang: 'zz' }).languages.length === 2 && i18n.publicI18n({ i18nEnabled: true, i18nDefaultLang: 'zz' }).defaultLang === 'en', 'unknown codes are never offered and a bad default falls back to en');
  ck(i18n.cleanLanguages(['sw', 'fr', 'sw']).value.join() === 'en,sw,fr' && !i18n.cleanLanguages(['sw', 'klingon']).ok && !i18n.cleanLanguages('sw').ok, 'the language list: English first, no repeats, unknown codes refused');
  ck(!i18n.isTranslatable({ i18nEnabled: true }, 'en') && !i18n.isTranslatable({ i18nEnabled: true }, 'de') && i18n.isTranslatable({ i18nEnabled: true }, 'sw') && !i18n.isTranslatable({ i18nEnabled: false }, 'sw'), 'only an enabled non-English language can be translated into');

  // ── protection ──────────────────────────────────────────────────────────────
  const src = 'Hello {name}, you have {count} open trades on XAUUSD and EURUSD with MT5. Pip Pilot never holds your USDT (TRC-20). {{brand}} 100%s';
  const pt = i18n.protect(src, terms, 'token');
  ck(pt.items.join('|') === '{name}|{count}|XAUUSD|EURUSD|MT5|Pip Pilot|USDT|TRC-20|{{brand}}|%s' && /\[\[1\]\]/.test(pt.text) && !/XAUUSD|MT5|Pip Pilot/.test(pt.text), 'token mode hides placeholders, symbols, brand and technical terms');
  ck(i18n.restore(pt.text.toUpperCase().replace(/\[\[(\d+)\]\]/g, '[[ $1 ]]'), pt.items, 'token').includes('XAUUSD') && i18n.verify(src, i18n.restore(pt.text, pt.items, 'token'), pt.items).ok, 'and restores them, even if the provider put spaces inside the marker');
  const ph = i18n.protect(`It's <b> & "quoted" {name} on MT5`, terms, 'html');
  ck(ph.text === `It's &lt;b&gt; &amp; "quoted" <span translate="no">{name}</span> on <span translate="no">MT5</span>`, 'html mode escapes the text and wraps protected pieces in translate="no" spans');
  ck(i18n.restore(ph.text.replace(/'/g, '&#39;').replace(/ "quoted" /, ' &quot;quoted&quot; '), ph.items, 'html') === `It's <b> & "quoted" {name} on MT5`, 'html answers (spans, entities) restore to the exact original characters');
  ck(i18n.protect('BTCUSDT and XAUUSDm and US30', terms, 'token').items.join() === 'XAUUSDm,US30', 'a term is protected only as a whole word (BTCUSDT is not BTCUSD or USDT)');
  ck(i18n.protect('Welcome to Acme Bot', terms, 'token').items.join() === 'Acme Bot', 'extra terms (the brand name, symbols) can be added');
  ck(i18n.verify('Hi {name}', 'Habari {name}', ['{name}']).ok, 'a good translation passes');
  ck(!i18n.verify('Hi {name}', 'Habari', ['{name}']).ok && !i18n.verify('Hi {name}', 'Habari {jina}', ['{name}']).ok && !i18n.verify('Hi {name}', 'Habari {name} {extra}', ['{name}']).ok, 'a lost, renamed or invented placeholder fails');
  ck(!i18n.verify('Open MT5', 'Fungua MT-5', ['MT5']).ok && !i18n.verify('Open MT5', 'Fungua [[1]]', ['MT5']).ok && !i18n.verify('Hi', '   ', []).ok && !i18n.verify('Hi', '<span translate="no">x</span>', []).ok, 'a changed brand term, a leftover marker, an empty answer or leftover markup fails');
  ck(!i18n.verify('Hi', 'x'.repeat(200), []).ok, 'an absurdly long answer fails');
  ck(i18n.looksPersonal('Call me on 0704 000 222') && i18n.looksPersonal('+256 704-000-222') && i18n.looksPersonal('mail me at a.b@example.com') && i18n.looksPersonal('0x' + 'a'.repeat(40)) && i18n.looksPersonal('Order 1234567'), 'personal-looking strings are recognised (phone, e-mail, long codes, long digit runs)');
  ck(!i18n.looksPersonal('Your plan ends in 30 days') && !i18n.looksPersonal('Risk 0.5% per trade, 3 open trades') && !i18n.looksPersonal('Press Start'), 'normal interface text is not');

  // ── adapters against the pretend provider ──────────────────────────────────
  const fake = await startProviderFake();
  const mk = (provider, extra = {}) => i18n.createProvider({ provider, apiKey: provider === 'google' ? fake.st.googleKey : provider === 'deepl' ? fake.st.deeplKey : fake.st.libreKey, apiUrl: provider === 'libretranslate' ? fake.base : '', endpoints: { google: fake.endpoints.google, deeplFree: fake.base, deeplPro: fake.base }, sleep: noSleep, ...extra });
  const text = 'Hello {name}, you have {count} open trades on XAUUSD with MT5. Pip Pilot is not a promise.';
  for (const name of ['google', 'deepl', 'libretranslate']) {
    fake.st.requests.length = 0;
    const p = mk(name);
    const r = await i18n.translateMany(p, [text, "Don't press <Stop> & wait"], 'sw', terms);
    const out = r.done.get(text);
    ck(r.done.size === 2 && !r.error && out && out.startsWith('[') && out.includes('{name}') && out.includes('{count}') && out.includes('XAUUSD') && out.includes('MT5') && out.includes('Pip Pilot') && out.includes('HELLO'), `${name}: translated, placeholders and protected terms survived`);
    ck(r.done.get("Don't press <Stop> & wait").includes("DON'T PRESS <STOP> & WAIT"), `${name}: apostrophes, < > and & come back as typed`);
    const q = fake.st.requests[0];
    if (name === 'google') ck(q.path === '/language/translate/v2' && q.query.key === fake.st.googleKey && Array.isArray(q.body.q) && q.body.target === 'sw' && q.body.source === 'en' && q.body.format === 'html' && /translate="no"/.test(q.body.q[0]), 'google: POST with the key as query parameter, q array, target, source en, format html, translate="no" spans');
    if (name === 'deepl') ck(q.path === '/v2/translate' && q.headers.authorization === 'DeepL-Auth-Key ' + fake.st.deeplKey && Array.isArray(q.body.text) && q.body.target_lang === 'SW' && q.body.source_lang === 'EN' && /\[\[1\]\]/.test(q.body.text[0]), 'deepl: Authorization DeepL-Auth-Key header, text array, uppercase target_lang, numbered tokens');
    if (name === 'libretranslate') ck(q.path === '/translate' && Array.isArray(q.body.q) && q.body.source === 'en' && q.body.target === 'sw' && q.body.api_key === fake.st.libreKey && q.body.format === 'text' && /\[\[1\]\]/.test(q.body.q[0]), 'libretranslate: POST /translate with q array, source en, target, api_key, numbered tokens');
  }
  // free or pro DeepL address
  const seen = [];
  const stub = (u, o) => { seen.push(u); return Promise.resolve({ status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ translations: [{ text: 'x' }] }) }); };
  await i18n.createProvider({ provider: 'deepl', apiKey: 'abc:fx', fetchImpl: stub }).translateBatch(['a'], 'fr');
  await i18n.createProvider({ provider: 'deepl', apiKey: 'abcdef', fetchImpl: stub }).translateBatch(['a'], 'fr');
  await i18n.createProvider({ provider: 'deepl', apiKey: 'abcdef', apiUrl: 'https://api-free.deepl.com/', fetchImpl: stub }).translateBatch(['a'], 'fr');
  ck(seen[0] === 'https://api-free.deepl.com/v2/translate' && seen[1] === 'https://api.deepl.com/v2/translate' && seen[2] === 'https://api-free.deepl.com/v2/translate', 'deepl: a key ending in :fx uses the free address, others the pro address, and an override wins');
  const gseen = []; await i18n.createProvider({ provider: 'google', apiKey: 'AIza key&x', fetchImpl: (u) => { gseen.push(u); return stub(u); } }).translateBatch(['a'], 'fr').catch(() => {});
  ck(gseen[0] === 'https://translation.googleapis.com/language/translate/v2?key=AIza%20key%26x', 'google: the real address with the key encoded in the query');
  let threw = null; try { i18n.createProvider({ provider: 'google', apiKey: '' }); } catch (e) { threw = e; }
  ck(threw && threw.code === 'not_configured', 'no key = no provider');
  seen.length = 0; await i18n.createProvider({ provider: 'deepl', apiKey: 'abcdef12', apiUrl: 'https://evil.example.com', fetchImpl: stub }).translateBatch(['a'], 'fr');
  ck(seen[0] === 'https://api.deepl.com/v2/translate', 'the DeepL key is only ever sent to DeepL\'s own addresses (any other saved address is ignored)');
  threw = null; try { i18n.createProvider({ provider: 'libretranslate', apiKey: '', apiUrl: '' }); } catch (e) { threw = e; }
  ck(threw && threw.code === 'not_configured', 'LibreTranslate without an address = no provider');

  // batches of 50
  fake.st.requests.length = 0;
  const many = Array.from({ length: 120 }, (_, i) => 'Sentence number ' + i);
  const rm = await i18n.translateMany(mk('libretranslate'), many, 'fr', terms);
  ck(rm.done.size === 120 && fake.st.requests.length === 3 && fake.st.requests.map((x) => x.body.q.length).join() === '50,50,20', '120 strings go out in provider calls of 50, 50 and 20');

  // retries: once on 429 / 5xx, never on other errors
  fake.st.calls = 0; fake.st.failNext = [{ status: 429, body: { error: 'slow down' }, headers: { 'Retry-After': '0' } }];
  let r1 = await i18n.translateMany(mk('libretranslate'), ['Hello there'], 'fr', terms);
  ck(r1.done.size === 1 && fake.st.calls === 2, 'one retry after HTTP 429, then it works');
  fake.st.calls = 0; fake.st.failNext = [{ status: 503 }, { status: 502 }];
  r1 = await i18n.translateMany(mk('libretranslate'), ['Hello there'], 'fr', terms);
  ck(r1.done.size === 0 && r1.failed.length === 1 && r1.error && r1.error.code === 'server_error' && fake.st.calls === 2, 'two failures in a row: given up after exactly one retry, the string is reported as failed');
  fake.st.calls = 0; fake.st.failNext = [{ status: 400, body: { error: 'bad request' } }];
  r1 = await i18n.translateMany(mk('libretranslate'), ['Hello there'], 'fr', terms);
  ck(r1.error && r1.error.code === 'rejected' && fake.st.calls === 1, 'a 400 is not retried');
  // timeout
  fake.st.delayMs = 2500;
  const tm = Date.now(); r1 = await i18n.translateMany(mk('libretranslate', { timeoutMs: 60 }), ['Hello there'], 'fr', terms);
  ck(r1.error && r1.error.code === 'timeout' && Date.now() - tm < 2300, 'a slow provider is cut off at the timeout');
  fake.st.delayMs = 0;
  ck(i18n.TIMEOUT_MS === 10000 && i18n.BATCH === 50, 'defaults: 10 second timeout, 50 strings per call');
  // keys never leak
  const wrong = i18n.createProvider({ provider: 'google', apiKey: 'WRONG-SECRET-KEY-999', endpoints: { google: fake.endpoints.google }, sleep: noSleep });
  const rw = await i18n.translateMany(wrong, ['Hello there'], 'fr', terms);
  ck(rw.error && rw.error.code === 'rejected' && rw.error.message.includes('API key not valid') && !rw.error.message.includes('WRONG-SECRET-KEY-999') && !JSON.stringify(rw.error).includes('WRONG-SECRET-KEY-999'), 'a provider error that echoes the key does not leak it');
  const wrongD = i18n.createProvider({ provider: 'deepl', apiKey: 'WRONG-DEEPL-KEY-999:fx', endpoints: { deeplFree: fake.base }, sleep: noSleep });
  const rd = await i18n.translateMany(wrongD, ['Hello there'], 'fr', terms);
  ck(rd.error && rd.error.code === 'auth' && rd.error.status === 403 && !rd.error.message.includes('WRONG-DEEPL'), 'deepl: a refused key is reported as an auth problem');
  const netFail = i18n.createProvider({ provider: 'google', apiKey: 'NET-SECRET-KEY-12345', fetchImpl: async (u) => { throw new Error('connect ECONNREFUSED ' + u); }, sleep: noSleep });
  const rn = await i18n.translateMany(netFail, ['Hello there'], 'fr', terms);
  ck(rn.error && rn.error.code === 'network' && !rn.error.message.includes('NET-SECRET-KEY-12345') && !JSON.stringify(rn.error).includes('NET-SECRET'), 'a network error never carries the address with the key');
  // answers we do not trust
  fake.st.shortAnswer = true;
  const rs = await i18n.translateMany(mk('google'), ['One thing', 'Two things'], 'fr', terms);
  fake.st.shortAnswer = false;
  ck(rs.done.size === 0 && rs.error && rs.error.code === 'bad_response', 'an answer with the wrong number of texts is refused as a whole');
  for (const name of ['google', 'deepl', 'libretranslate']) {
    fake.st.dropMarkers = true;
    const rl = await i18n.translateMany(mk(name), [text, 'No special words here'], 'sw', terms);
    fake.st.dropMarkers = false;
    ck(rl.done.size === 1 && !rl.done.has(text) && rl.done.has('No special words here') && rl.discarded.length === 1 && /lost/.test(rl.discarded[0].reason), `${name}: when the provider loses a placeholder or brand term, that translation is DISCARDED (the others are kept)`);
  }
  fake.st.inventPlaceholder = true;
  const ri = await i18n.translateMany(mk('libretranslate'), ['Plain words'], 'sw', terms);
  fake.st.inventPlaceholder = false;
  ck(ri.done.size === 0 && /invented/.test(ri.discarded[0].reason), 'an invented placeholder is discarded too');

  // the free service (MyMemory)
  const mm = i18n.createProvider({ provider: 'mymemory', endpoints: fake.endpoints });
  let free = await i18n.translateMany(mm, ["Don't stop {name}", 'Your MT5 account', 'Three', 'Four', 'Five', 'Six'], 'sw', terms);
  ck(free.done.size === 6 && free.done.get("Don't stop {name}") === "[sw] DON'T STOP {name}" && free.done.get('Your MT5 account').includes('MT5'), 'MyMemory: works with no key, keeps placeholders and brand terms');
  fake.st.memoryQuota = true; const before = fake.st.calls;
  free = await i18n.translateMany(mm, Array.from({ length: 30 }, (_, i) => 'Text ' + i), 'sw', terms); fake.st.memoryQuota = false;
  ck(free.done.size === 0 && free.error.code === 'quota' && free.failed.length === 30 && fake.st.calls - before <= 5, 'MyMemory: its "used up" warning is never taken for a translation, and we stop asking');

  await fake.close();
  console.log(bad ? `\n${bad} check(s) failed` : '\nall translation building-block checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
