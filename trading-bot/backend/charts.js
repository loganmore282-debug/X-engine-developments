// Chart data for the website's Charts tab: the list of pairs (price, day change, small line) and the candles of one pair.
// Prices are REAL broker prices read through the MT5 connector, never invented. Whose account they come from:
//   1. the signed-in user's own linked account ('own');
//   2. otherwise the account the owner chose in admin > Settings as the price source ('feed'), for people who have not linked one yet;
//   3. otherwise nothing ('none'): the website then shows the pairs without prices and says how to get them.
// Only market prices leave this file: nothing about the feed account itself (login, balance, name) is ever returned.
// Read-only. Every answer is cached for a few seconds and shared, so many open pages cost the connector one request.
'use strict';
const { mapOne } = require('./symbol-mapper'); const { pairsOn } = require('./broker-link');
const FRAMES = { M1: 60e3, M5: 300e3, M15: 900e3, M30: 1800e3, H1: 3600e3, H4: 14400e3, D1: 86400e3, W1: 604800e3 };
const DAY = 86400e3;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// One day of M15 closes: the line since the day began, the previous close as the baseline, and the change in percent.
function dayLine(candles) {
  const c = candles.filter((x) => num(x.close) !== null); if (!c.length) return null;
  const last = c[c.length - 1]; const start = Math.floor(last.time / DAY) * DAY;
  const i = c.findIndex((x) => x.time >= start); const today = c.slice(i);
  const base = i > 0 ? c[i - 1].close : today[0].open;
  return { price: last.close, base, change: base ? Math.round((last.close / base - 1) * 10000) / 100 : null, points: today.map((x) => [Math.round((x.time - start) / 900e3), x.close]), at: new Date(last.time).toISOString() };
}

function createCharts({ getDb, connector, getSettings, symbols, now = () => Date.now(), listTtlMs = 20000, candleTtlMs = 5000, priceTtlMs = 2000, ownListTtlMs = 8000, ownPriceTtlMs = 800 }) {
  // Our own MT5 server answers in milliseconds and costs nothing per request, so its prices may be fresher than those of a paid service with request limits.
  const isOwn = (id) => /^own-/.test(String(id));
  const cache = new Map();   // key -> { at, data, promise }
  // Fresh enough: the saved answer. Otherwise ask once (callers share it); if that fails, an older answer (up to 5 minutes) is better than an error.
  async function cached(key, ttl, load) {
    let e = cache.get(key); if (!e) { e = { at: 0, data: null, promise: null }; cache.set(key, e); if (cache.size > 4000) cache.delete(cache.keys().next().value); }
    if (e.data && now() - e.at < ttl) return e.data;
    if (e.promise) return e.promise;
    e.promise = (async () => {
      try { e.data = await load(); e.at = now(); return e.data; }
      catch (err) { if (e.data && now() - e.at < 300000) return e.data; throw err; }
      finally { e.promise = null; }
    })();
    return e.promise;
  }
  const usable = (a) => !!a && a.status === 'connected' && !!a.connectorAccountId;
  async function source(userId) {
    const col = getDb().collection('brokerAccounts');
    const own = await col.findOne({ userId: String(userId) }); if (usable(own)) return { kind: 'own', a: own };
    const login = String(((await getSettings()) || {}).chartsFeedLogin || '');
    if (login) { const feed = await col.findOne({ login, status: 'connected' }); if (usable(feed)) return { kind: 'feed', a: feed }; }
    return { kind: 'none', a: null };
  }
  const brokerName = (a, name) => { const m = (a.mapping || {})[name]; if (m) return m.status === 'mapped' ? m.broker : m.status === 'ambiguous' ? (m.candidates || [])[0] || null : null; /* two contracts of one instrument have the same price: a chart needs no choice */ const r = mapOne(name, (a.symbols || []).map((s) => s.symbol)); return r.status === 'mapped' ? r.broker : r.status === 'ambiguous' ? r.candidates[0] || null : null; };
  const digitsOf = (id, bs) => cached(`d:${id}:${bs}`, 6 * 3600e3, async () => ({ d: num((await connector.getSymbolSpec(id, bs)).digits) })).then((r) => r.d).catch(() => null);

  // Your own account: the pairs your bot watches. Prices of the hundreds of others would keep the user's MT5 busy for nothing.
  const mineOf = (a) => pairsOn(a).map((name) => ({ name, label: a.mapping[name].label || '', kind: a.mapping[name].kind || '' }));
  async function list(userId) {
    const { kind, a } = await source(userId); const own = kind === 'own' ? mineOf(a) : []; const std = await symbols(); const all = own.length ? own.map((x) => ({ ...(std.find((s) => s.name === x.name) || {}), ...x, label: x.label || (std.find((s) => s.name === x.name) || {}).label || '' })) : std; const items = new Array(all.length); let next = 0;
    const one = async (i) => {
      const s = all[i]; const base = { symbol: s.name, label: s.label || '', kind: s.kind || '', digits: null, price: null, change: null, base: null, points: [], at: null };
      const bs = a ? brokerName(a, s.name) : null;
      if (!bs) { items[i] = { ...base, missing: !!a }; return; }
      try {
        const [line, digits] = await Promise.all([cached(`l:${a.connectorAccountId}:${bs}`, isOwn(a.connectorAccountId) ? ownListTtlMs : listTtlMs, async () => dayLine(await connector.getCandles(a.connectorAccountId, bs, 'M15', { limit: 110 })) || {}), digitsOf(a.connectorAccountId, bs)]);
        items[i] = { ...base, ...line, digits };
      } catch (_) { items[i] = { ...base, failed: true }; }
    };
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < all.length) { const i = next; next += 1; await one(i); } }));   // four at a time: gentle on the connector
    return { source: kind, items };
  }

  async function resolve(userId, symbol) {
    const { kind, a } = await source(userId); const known = (kind === 'own' && a.mapping && Object.hasOwn(a.mapping, symbol)) || (await symbols()).some((s) => s.name === symbol); if (!known) throw Object.assign(new Error('Unknown pair.'), { http: 400 });
    if (!a) throw Object.assign(new Error('Connect your MT5 account to see live charts.'), { http: 409 });
    const bs = brokerName(a, symbol); if (!bs) throw Object.assign(new Error('Your broker does not offer this pair.'), { http: 404 });
    return { kind, id: a.connectorAccountId, bs };
  }
  async function candles(userId, { symbol, tf, before }) {
    if (!FRAMES[tf]) throw Object.assign(new Error('Unknown timeframe.'), { http: 400 });
    const at = before ? Number(before) : 0; if (before && !(at > 0 && at < now() + DAY)) throw Object.assign(new Error('Bad time.'), { http: 400 });
    const { kind, id, bs } = await resolve(userId, symbol);
    const [rows, digits] = await Promise.all([
      cached(`c:${id}:${bs}:${tf}:${at}`, at ? 300000 : candleTtlMs, async () => (await connector.getCandles(id, bs, tf, { limit: 300, ...(at ? { before: at } : {}) })).filter((c) => (!at || c.time < at) && [c.open, c.high, c.low, c.close].every((v) => num(v) !== null)).map((c) => [c.time, c.open, c.high, c.low, c.close])),
      digitsOf(id, bs)]);
    return { source: kind, symbol, tf, digits, candles: rows };
  }
  async function price(userId, symbol) {
    const { id, bs } = await resolve(userId, symbol);
    const p = await cached(`p:${id}:${bs}`, isOwn(id) ? ownPriceTtlMs : priceTtlMs, async () => { const x = await connector.getPrice(id, bs); return { bid: num(x.bid), ask: num(x.ask), time: x.time }; });
    return { symbol, ...p };
  }
  return { list, candles, price, source };
}

function mount({ app, ah, fail, requireAuth, rateLimit, charts }) {
  const lim = rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => 'ch:' + (req.userId || req.ip) });
  const run = (f) => ah(async (req, res) => {
    try { res.json({ status: 'success', ...(await f(req)) }); }
    catch (e) { if (e.http) return fail(res, e.http, e.message); return fail(res, 502, 'Could not read prices from the broker right now. Try again in a moment.'); }
  });
  app.get('/charts/list', requireAuth, lim, run((req) => charts.list(req.userId)));
  app.get('/charts/candles', requireAuth, lim, run((req) => charts.candles(req.userId, { symbol: String(req.query.symbol || ''), tf: String(req.query.tf || 'H1'), before: req.query.before })));
  app.get('/charts/price', requireAuth, lim, run((req) => charts.price(req.userId, String(req.query.symbol || ''))));
}
module.exports = { createCharts, mount, dayLine, FRAMES };
