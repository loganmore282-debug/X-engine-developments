// The economic calendar: avoids trading into HIGH-IMPACT ("red folder") news.
//
// Where it fits: the strategy ENGINE (../engine) is a pure library with no network. THIS module fetches and caches the weekly
// calendar and answers "is this symbol inside a news danger window right now?". The runner that connects the two lives in a later
// stage; `eventsForEngine()` already produces the list the engine's news blackout takes.
//
// Source: the free Forex Factory weekly JSON feed (https://nfs.faireconomy.media/ff_calendar_thisweek.json). Format expected from the
// feed: an array of { title, country (a currency such as "USD"), date (ISO 8601 with offset), impact ("High"|"Medium"|"Low"|"Holiday"),
// forecast, previous }. The shape comes from the feed's published examples; if the feed ever changes, parsing skips what it does not
// understand (and the admin panel shows the count) instead of guessing. THE FIRST REAL FETCH MUST BE CHECKED in the admin > News tab.
//
// Good-citizen behaviour (the feed throttles hard): one request per source per 6 hours, one request at a time, exponential back-off
// after a failure (and Retry-After on a 429), the last good copy is kept (in memory AND in the database, so a restart does not call the
// feed again), and stale data is still used until it is a week old.
//
// Rules (owner): only impact "High"; a symbol is blocked when ANY of its currencies has a High event within `minutesBefore` before or
// `minutesAfter` after now (default 30 / 30); new trades only: trades already open keep their stop-loss, take-profit and trailing stop.
'use strict';
const { identify } = require('./instruments');
const crypto = require('crypto');

const HOUR = 3600000;
const MIN = 60000;
const PAUSE_REASON = 'Paused due to High-Impact News';
const THIS_WEEK = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const NEXT_WEEK = 'https://nfs.faireconomy.media/ff_calendar_nextweek.json'; // published later in the week; optional

const DEFAULT_NEWS = {
  enabled: true,
  minutesBefore: 30,
  minutesAfter: 30,
  failMode: 'block',        // when the calendar is unknown/too old: 'block' new trades (safe) or 'allow' them
  staleMaxHours: 192,       // data older than 8 days counts as unknown
  // Optional: longer windows around the events that move markets most (central-bank decisions, jobs, inflation). OFF by default: the
  // owner's rule is a flat 30 + 30 minutes.
  tier1: { enabled: false, minutesBefore: 45, minutesAfter: 60, keywords: ['FOMC', 'Federal Funds Rate', 'Non-Farm', 'NFP', 'CPI', 'Interest Rate', 'Rate Decision', 'ECB Press Conference', 'Monetary Policy'] },
};

// ── symbols -> currencies ───────────────────────────────────────────────────
const CCY = new Set(['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF', 'CNY', 'XAU', 'XAG']);
const INSTRUMENTS = [ // indices, metals, oil and crypto are priced in a currency whose news moves them
  [/^(US30|DJ30|DJI|WS30|US500|SPX500?|SP500|US100|NAS100|USTEC|NDX100?)/, ['USD']],
  [/^(DE40|GER40|DE30|DAX\d*|EU50|STOXX50)/, ['EUR']], [/^(UK100|FTSE100?)/, ['GBP']], [/^(JP225|JPN225|NIKKEI225?|NI225)/, ['JPY']],
  [/^(AUS200|AU200)/, ['AUD']], [/^(FR40|CAC40)/, ['EUR']],
  [/^(XAU|XAG|GOLD|SILVER)/, ['USD']], [/^(USOIL|UKOIL|WTI|BRENT|XTI|XBR)/, ['USD']],
  [/^(BTC|ETH|LTC|XRP|SOL)/, ['USD']],
];
// The currencies whose news can move a symbol. Brokers add suffixes (EURUSDm, EURUSD.r, XAUUSD#): only the leading letters count.
function currenciesFor(symbol, overrides = {}) {
  const raw = String(symbol || '').toUpperCase().trim();
  if (overrides[raw]) return overrides[raw].map(String);
  const known = identify(raw); if (known) return known.currencies;
  const clean = raw.replace(/[^A-Z0-9]/g, '');
  for (const [re, list] of INSTRUMENTS) if (re.test(clean)) return list;
  const m = clean.match(/^([A-Z]{3})([A-Z]{3})/);
  if (m && CCY.has(m[1]) && CCY.has(m[2])) return [m[1], m[2]].filter((c) => c !== 'XAU' && c !== 'XAG').concat(m[1] === 'XAU' || m[1] === 'XAG' ? ['USD'] : []);
  return []; // unknown instrument: no currency to check (the engine's own guards still apply)
}

// ── reading the feed ────────────────────────────────────────────────────────
// Turns the feed's JSON into clean High-impact events. Anything unreadable is skipped and counted.
function parseEvents(json, source = 'thisweek') {
  const out = []; let skipped = 0;
  if (!Array.isArray(json)) return { events: out, skipped: 0, invalid: true };
  for (const r of json) {
    try {
      if (!r || String(r.impact || '').trim().toLowerCase() !== 'high') continue; // STRICTLY High (Medium, Low and Holiday are ignored)
      const time = Date.parse(r.date);
      const currency = String(r.country || r.currency || '').trim().toUpperCase();
      if (!Number.isFinite(time) || !/^([A-Z]{3}|ALL)$/.test(currency)) { skipped += 1; continue; }
      const title = String(r.title || r.event || 'High-impact event').trim().slice(0, 120);
      out.push({ id: crypto.createHash('sha1').update(`${currency}|${title}|${time}`).digest('hex').slice(0, 16), title, currency, time, impact: 'High', forecast: String(r.forecast || ''), previous: String(r.previous || ''), source });
    } catch (_) { skipped += 1; }
  }
  // The same event listed twice is one event.
  const seen = new Set(); const unique = out.filter((e) => (seen.has(e.id) ? false : seen.add(e.id)));
  unique.sort((a, b) => a.time - b.time);
  return { events: unique, skipped, invalid: false };
}

// ── the cache + checker ─────────────────────────────────────────────────────
function createCalendar({ fetchImpl = fetch, now = () => Date.now(), store = null, log = console, sources, ttlMs = 6 * HOUR, minRetryMs = 10 * MIN, maxBackoffMs = 2 * HOUR, timeoutMs = 15000, overrides = {} } = {}) {
  const feeds = sources || [{ key: 'thisweek', url: THIS_WEEK, required: true }, { key: 'nextweek', url: NEXT_WEEK, required: false }];
  const state = { events: [], fetchedAt: 0, lastError: '', failures: 0, nextAttemptAt: 0, sources: {} };
  let inflight = null;
  const logged = new Map(); // de-duplicates the "paused" log lines

  async function persist() { if (store) try { await store.save({ events: state.events, fetchedAt: state.fetchedAt, sources: state.sources }); } catch (e) { log.error('[news] could not save the calendar:', e.message); } }
  async function init() {
    if (!store) return state;
    try { const saved = await store.load(); if (saved && Array.isArray(saved.events)) { state.events = saved.events; state.fetchedAt = Number(saved.fetchedAt) || 0; state.sources = saved.sources || {}; } }
    catch (e) { log.error('[news] could not load the saved calendar:', e.message); }
    return state;
  }

  async function fetchOne(feed) {
    let res;
    try { res = await fetchImpl(feed.url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json', 'User-Agent': 'PipPilot/1.0 (calendar)' } }); }
    catch (e) { return { ok: false, error: 'Could not reach the calendar: ' + (e && e.message ? e.message : 'network error') }; }
    if (res.status === 429) {
      const ra = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
      return { ok: false, error: 'The calendar feed is rate-limiting us (429)', retryAfterMs: Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 6 * HOUR) : 0 };
    }
    if (res.status < 200 || res.status >= 300) return { ok: false, error: `The calendar feed answered HTTP ${res.status}` };
    let json; try { json = await res.json(); } catch (e) { return { ok: false, error: 'The calendar feed did not return JSON' }; }
    const parsed = parseEvents(json, feed.key);
    if (parsed.invalid) return { ok: false, error: 'The calendar feed has an unexpected shape' };
    return { ok: true, events: parsed.events, skipped: parsed.skipped };
  }

  // Refreshes when the copy is older than 6 hours (or `force`). One request at a time; never faster than the back-off allows.
  function refresh({ force = false } = {}) {
    if (inflight) return inflight;
    const t = now();
    const due = t - state.fetchedAt >= ttlMs;
    if (!force && !due) return Promise.resolve(false);
    if (t < state.nextAttemptAt && !(force && t - (state.lastAttemptAt || 0) > minRetryMs / 2)) return Promise.resolve(false);
    inflight = (async () => {
      state.lastAttemptAt = now();
      const results = {};
      for (const f of feeds) results[f.key] = await fetchOne(f);
      const main = results[feeds[0].key];
      let retryAfter = 0;
      for (const f of feeds) { const r = results[f.key]; state.sources[f.key] = { ok: r.ok, at: now(), error: r.ok ? '' : r.error, count: r.ok ? r.events.length : (state.sources[f.key] || {}).count || 0, skipped: r.ok ? r.skipped : 0 }; if (r.retryAfterMs) retryAfter = Math.max(retryAfter, r.retryAfterMs); }
      if (main.ok) {
        // Fresh events from every source that answered; events of a source that failed this time are kept while they are still ahead.
        const keep = state.events.filter((e) => !(results[e.source] && results[e.source].ok) && e.time > now() - 2 * HOUR);
        const fresh = feeds.flatMap((f) => (results[f.key].ok ? results[f.key].events : []));
        const byId = new Map(); for (const e of [...keep, ...fresh]) byId.set(e.id, e);
        state.events = [...byId.values()].sort((a, b) => a.time - b.time);
        state.fetchedAt = now(); state.failures = 0; state.lastError = ''; state.nextAttemptAt = 0;
        log.info(`[news] calendar refreshed: ${state.events.length} High-Impact events`);
      } else {
        state.failures += 1; state.lastError = main.error;
        state.nextAttemptAt = now() + Math.max(retryAfter, Math.min(maxBackoffMs, minRetryMs * 2 ** (state.failures - 1)));
        log.error('[news] ' + main.error + ' (will use the last copy and retry later)');
      }
      await persist();
      return main.ok;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  const effective = (cfg) => ({ ...DEFAULT_NEWS, ...(cfg || {}), tier1: { ...DEFAULT_NEWS.tier1, ...((cfg && cfg.tier1) || {}) } });
  function windowFor(ev, c) {
    if (c.tier1.enabled && c.tier1.keywords.some((k) => ev.title.toLowerCase().includes(String(k).toLowerCase()))) return { before: c.tier1.minutesBefore, after: c.tier1.minutesAfter };
    return { before: c.minutesBefore, after: c.minutesAfter };
  }
  function dataState(c, t) {
    if (!state.fetchedAt) return 'unknown';
    return t - state.fetchedAt > c.staleMaxHours * HOUR ? 'unknown' : 'ok';
  }

  // "May a NEW trade on this symbol be opened at time `at`?" -> { blocked, reason, state, currencies, event?, minutesUntil?, resumesAt? }
  function check(symbol, at, cfg) {
    const c = effective(cfg); const t = Number.isFinite(at) ? at : now();
    const currencies = currenciesFor(symbol, overrides);
    if (c.enabled === false) return { blocked: false, state: 'off', currencies, reason: '' };
    if (dataState(c, t) === 'unknown') {
      const block = c.failMode !== 'allow';
      return { blocked: block, state: 'unknown', currencies, reason: block ? 'News calendar unavailable: no new trades until it loads' : '' };
    }
    let hit = null;
    for (const ev of state.events) {
      if (ev.currency !== 'ALL' && !currencies.includes(ev.currency)) continue;
      const w = windowFor(ev, c);
      const from = ev.time - w.before * MIN; const to = ev.time + w.after * MIN;
      if (t >= from && t <= to && (!hit || Math.abs(ev.time - t) < Math.abs(hit.event.time - t))) hit = { event: ev, to };
    }
    if (!hit) return { blocked: false, state: 'ok', currencies, reason: '' };
    const minutesUntil = Math.round((hit.event.time - t) / MIN);
    const result = { blocked: true, state: 'ok', currencies, reason: PAUSE_REASON, event: { id: hit.event.id, title: hit.event.title, currency: hit.event.currency, time: hit.event.time }, minutesUntil, resumesAt: hit.to };
    const key = symbol + '|' + hit.event.id;
    if (!logged.has(key) || t - logged.get(key) > 5 * MIN) {
      logged.set(key, t); if (logged.size > 500) logged.delete(logged.keys().next().value);
      log.warn(`[news] ${PAUSE_REASON}: ${hit.event.currency} ${hit.event.title} ${minutesUntil >= 0 ? 'in ' + minutesUntil : Math.abs(minutesUntil) + ' ago,'} min: no new ${symbol} trades until ${new Date(hit.to).toISOString()}`);
    }
    return result;
  }

  const upcoming = (hours = 168, at = now()) => state.events.filter((e) => e.time >= at - 2 * HOUR && e.time <= at + hours * HOUR);
  function status(cfg) {
    const c = effective(cfg); const t = now();
    return { enabled: c.enabled !== false, dataState: dataState(c, t), fetchedAt: state.fetchedAt || null, ageMinutes: state.fetchedAt ? Math.round((t - state.fetchedAt) / MIN) : null, count: state.events.length, lastError: state.lastError, failures: state.failures, nextAttemptAt: state.nextAttemptAt || null, nextRefreshAt: state.fetchedAt ? state.fetchedAt + ttlMs : null, sources: state.sources };
  }
  // The shape the strategy engine's news blackout takes (../engine/sessions.js checkNews): time in milliseconds, a window per event.
  // Give the engine each symbol's currencies too: spec.currencies = currenciesFor(symbol) (indices, gold and Bitcoin follow the dollar).
  function eventsForEngine(cfg) {
    const c = effective(cfg);
    return state.events.map((e) => { const w = windowFor(e, c); return { id: e.id, time: e.time, currency: e.currency, impact: 'High', title: e.title, minutesBefore: w.before, minutesAfter: w.after }; });
  }
  let timer = null;
  const startAutoRefresh = (everyMs = 10 * MIN) => { if (timer) return; timer = setInterval(() => refresh().catch(() => {}), everyMs); if (timer.unref) timer.unref(); };
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  return { init, refresh, check, upcoming, status, eventsForEngine, startAutoRefresh, stop, _state: state };
}

// Saves the last good copy in MongoDB so a restart does not ask the feed again.
function mongoStore(getDb) {
  return {
    async load() { return getDb().collection('newsCache').findOne({ _id: 'ff' }); },
    async save(doc) { await getDb().collection('newsCache').updateOne({ _id: 'ff' }, { $set: { ...doc, savedAt: new Date() } }, { upsert: true }); },
  };
}

module.exports = { createCalendar, parseEvents, currenciesFor, mongoStore, DEFAULT_NEWS, PAUSE_REASON, THIS_WEEK, NEXT_WEEK };
