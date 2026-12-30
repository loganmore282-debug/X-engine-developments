// The strategy runner: the part that actually trades for each user.
//
//   every few seconds -> for each user whose bot is ON and whose plan is active:
//     read the account and its open positions from the broker (through the connector)
//     look after the trades the bot opened (break-even, trailing stop, optional partial, time stop) with the ENGINE's manageOpenTrade
//     every 5 minutes (the quick modes: every minute, 15 seconds or 5 seconds): for each of the user's pairs ask the ENGINE (analyzeSymbol), size the trade (sizeOrder),
//       pass the safety gate (riskGate: daily loss lock, open-trade and risk caps, correlation) and send ONE order with its stop-loss and take-profit
//   everything it does is written to the user's activity feed in plain words.
//
// SAFETY, by design (each of these has a test):
//   * Off by default. Nothing happens until the owner switches `runnerEnabled` on, and only DEMO accounts trade until `runnerAllowReal` is on too.
//   * An order is never sent twice: one record per (user, signal) is written BEFORE the order is sent (a unique database index backs this up),
//     and an order whose answer was lost is looked up at the broker by its client id instead of being sent again.
//   * Every order carries a stop-loss and a take-profit. The runner never loosens a stop and never touches a trade it did not open.
//   * It never closes anything because a plan expired, the bot was stopped, the link dropped or the runner was switched off: those only stop NEW
//     trades, and the stop-loss and take-profit stay at the broker. (It closes only on the engine's own exit rules, while it is running.)
//   * Unknown means no: no tick value, no spread, stale candles, an unreadable position, an unknown news calendar -> no trade.
//   * The daily loss lock is stored and handed back, so it stays closed for the rest of the UTC day even if equity recovers.
//   * An error with one user or one pair never stops the others.
'use strict';
const crypto = require('crypto');
const { classify, saidNo } = require('./broker-errors');
const { isActive } = require('./subscription-sweep');
const { summarize, RETRY_WINDOW_MS } = require('./trade-results');
const { symbolList } = require('./symbols'); const { isCrypto, engineConfigFor } = require('./instruments'); const { pairsOn, acctKey, onAccount } = require('./broker-link');
const { engineSpec } = require('./engine-spec');
const { rolling } = require('../engine/candles'); const { modeOf, modesOn, stepOf, bellOf } = require('./modes'); const { SMALL, FREE_SMALL, isSmall, smallOn, freeOn } = require('./small'); const { ownOf, floorOf } = require('./own-size'); const { createForm } = require('./form'); const { commissionBySymbol, commissionFor } = require('./trade-costs');
const { describe, marketTf } = require('./study');
const live = require('./live');
const { createRapid } = require('./rapid'); const R1 = require('../engine/rapid');

const MIN = 60000; const M15 = 15 * MIN; const M5 = 5 * MIN;
const TF_MS = { M1: MIN, M5, M15, H1: 60 * MIN, H4: 240 * MIN, D1: 1440 * MIN };
const LIMITS = { M1: 400, D1: 300, H4: 300, H1: 400, M15: 400, M5: 400 };
const SPEC_TTL = 60 * MIN;
const PENDING_GIVE_UP = 10 * MIN;
const RECONCILE_EVERY = 60 * 1000;   // how often trades of users whose bot is OFF are checked (read-only)

const day = (t) => new Date(t).toISOString().slice(0, 10);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// Forex, metals and indices are closed from Friday 22:00 to Sunday 21:00 UTC; crypto is not. (The engine has its own weekend filter; this only saves calls.)
function marketClosed(sym, t) {
  if (isCrypto(sym)) return false;
  const d = new Date(t); const w = d.getUTCDay(); const h = d.getUTCHours();
  return w === 6 || (w === 5 && h >= 22) || (w === 0 && h < 21);
}
// How often it looks for a trade is in modes.js and engine/fast.js. The trigger candles are put together from smaller ones, so that they end at the moment of the
// look. The quick modes that look several times a minute also count the unfinished candle, built from the prices seen so far (`liveCandle`).
const USUAL = { frames: ['H4', 'H1', 'M15'], from: 'M5', live: false, cooldownMs: M15 };
const KEEP = { M1: 2000, M5: 1200, M15: 1700 };  // how many small candles are kept
const FAST = 300;                     // seconds: trades that last no longer than this are visited on every tick
const REST = M15;                     // a pair rests this long after a refused order (after a closed trade: cooldownMs)
const COSTS_EVERY = 30 * MIN;         // how often the commission is read again from the deal history
const LOOK_EVERY = 15 * 1000;         // the dashboard is told about new looks at most this often
const floorStep = (v, step) => Math.floor(v / step + 1e-9) * step;
const fmt = (v, digits) => (isNum(v) ? Number(v).toFixed(Math.min(Math.max(digits == null ? 5 : digits, 0), 8)) : '?');

function createRunner({ getDb, connector, engine, calendar, link, getSettings, publish = live.publish, now = () => Date.now(), log = console, tickMs = 5000, watchMs = 20000, concurrency = 4, entryDelayMs = 5000, notify = null, learner = null, rapidLean = null }) {
  const col = (n) => getDb().collection(n);
  const locks = new Set();          // one cycle at a time per user
  const inflight = new Set();       // signals being sent right now
  const cache = new Map();          // candles per account+symbol+timeframe
  const specCache = new Map();      // static symbol facts per account+symbol
  const recent = new Map();         // activity de-duplication
  const costs = new Map();          // commission per lot, per account
  const forming = new Map();        // the unfinished 1-minute candle, per account+symbol
  const visited = new Map();        // when each user was last visited
  const toldLook = new Map();
  const status = { enabled: false, lastTickAt: null, lastTickMs: null, usersLastTick: 0, ordersTotal: 0, errorsTotal: 0, lastError: null, running: false };
  let ticking = false; let lastReconcileAt = 0; let timer = null; const wanted = new Set();   // wanted: somebody waits for this user's lock, so the fast loop lets go
  const ObjectId = () => require('mongodb').ObjectId;
  // The admin's engine settings plus what this set of pairs needs (coins trade at weekends, look-alike trades count as one). Checked once, then remembered.
  const configs = new Map();
  function configFor(base, names) {
    const key = JSON.stringify([base || 0, [...names].sort()]); if (configs.has(key)) return configs.get(key);
    const raw = engineConfigFor(base, names); const v = engine.validateConfig ? engine.validateConfig(raw) : null; const r = v && v.ok ? v.config : raw;
    if (configs.size > 200) configs.clear(); configs.set(key, r); return r;
  }
  // Notifications (the bell): optional, and never allowed to disturb trading.
  let notifier = notify;
  const setNotifier = (fn) => { notifier = fn; };
  const tell = async (uid, payload) => { if (!notifier) return; try { await notifier(String(uid), payload); } catch (_) { /* a failed bell must not stop trading */ } };
  const money = (v, cur) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.abs(v).toFixed(2)}${cur ? ' ' + cur : ''}`;

  // ── the user's activity feed ────────────────────────────────────────────
  async function activity(uid, level, code, symbol, message, { dedupeMs = 10 * MIN, data, once = false } = {}) {
    const t = now(); const k = `${uid}|${code}|${symbol || ''}|${once ? '' : message}`;   // once: the figures in the message change, its meaning does not
    if (recent.has(k) && t - recent.get(k) < dedupeMs) return;
    recent.set(k, t); if (recent.size > 5000) recent.delete(recent.keys().next().value);
    const doc = { userId: String(uid), at: new Date(t), level, code, symbol: symbol || null, message, ...(data ? { data } : {}) };
    try { await col('botActivity').insertOne(doc); } catch (_) { /* the feed is a convenience: never let it stop trading */ }
    try { publish('user:' + uid, 'activity', { at: doc.at, level, code, symbol: doc.symbol, message }); } catch (_) { /* ignore */ }
  }
  const publicTrade = (r) => ({ id: String(r._id || ''), symbol: r.symbol, side: r.side, lots: r.lots, entry: r.entry, sl: r.sl, tp: r.tp, status: r.status, openedAt: r.openedAt || null, closedAt: r.closedAt || null, closePrice: isNum(r.closePrice) ? r.closePrice : null, profit: isNum(r.profit) ? r.profit : null, closeReason: r.closeReason || null, closeCode: r.closeCode || null, closeNote: r.closeNote || '', steps: r.steps || 0, grade: r.grade || null, reasons: r.reasons || [], strategy: r.strategy || '', confluence: r.confluence || '' });

  // ── data from the broker ────────────────────────────────────────────────
  // Candles are cached until the next candle of that timeframe has closed, then fetched again (and retried briefly while the broker catches up).
  async function candles(a, brokerSym, tf, t) {
    const key = `${a.connectorAccountId}|${brokerSym}|${tf}`; const c = cache.get(key);
    if (c && t < c.nextAt) return c.list;
    const list = await connector.getCandles(a.connectorAccountId, brokerSym, tf, { limit: LIMITS[tf] });
    const ms = TF_MS[tf]; const boundary = Math.floor(t / ms) * ms;
    const closed = list.filter((x) => !x.forming); const lastClosedOpen = closed.length ? closed[closed.length - 1].time : 0;
    const stale = lastClosedOpen < boundary - ms && t - boundary < MIN;   // the candle that just closed has not arrived yet: look again in a few seconds
    cache.set(key, { list, nextAt: stale ? t + 8000 : boundary + ms + 3000, lastClosedOpen });
    if (cache.size > 2000) cache.delete(cache.keys().next().value);
    return list;
  }

  // Small candles, kept and topped up: the first time two pages are read, later only what is new.
  async function fineCandles(a, brokerSym, { tf, keep }, t) {
    const key = `${a.connectorAccountId}|${brokerSym}|fine-${tf}`; const ms = TF_MS[tf]; let list = cache.get(key) || []; const read = async (o) => (await connector.getCandles(a.connectorAccountId, brokerSym, tf, o)).filter((c) => !c.forming && c.time + ms <= t);
    const last = list.length ? list[list.length - 1].time : 0; const missing = Math.ceil((t - last) / ms) + 3;
    if (last && last + 2 * ms > t) return list;   // no newer candle can have closed yet
    if (!last || missing > 1000) { list = await read({ limit: 1000 }); if (list.length) { const first = list[0].time; const older = await read({ limit: 1000, before: first - 1 }); list = [...older.filter((c) => c.time < first), ...list]; } }
    else { const fresh = await read({ limit: Math.max(10, missing) }); if (fresh.length) list = [...list.filter((c) => c.time < fresh[0].time), ...fresh]; }
    list = list.slice(-keep); cache.set(key, list); if (cache.size > 2000) cache.delete(cache.keys().next().value);
    return list;
  }

  // The minute that is still running, from the prices the bot has seen in it. Its true high and low can be a little wider.
  function liveCandle(a, brokerSym, fine, bid, t) {
    const key = `${a.connectorAccountId}|${brokerSym}`; const time = Math.floor(t / MIN) * MIN; const last = fine[fine.length - 1]; let c = forming.get(key);
    if (!c || c.time !== time) { const open = last && last.time === time - MIN ? last.close : bid; c = { time, open, high: Math.max(open, bid), low: Math.min(open, bid), close: bid, volume: 0 }; forming.set(key, c); if (forming.size > 5000) forming.delete(forming.keys().next().value); }
    c.high = Math.max(c.high, bid); c.low = Math.min(c.low, bid); c.close = bid;
    return [...fine.filter((x) => x.time < time), { ...c }];
  }

  // Commission per lot from the last week's deals. Unknown stays unknown: then only the spread counts.
  async function learnCosts(a, t, quick) {   // quick: hundreds of trades an hour, so a short look back is enough and does not hold up the terminal
    if (typeof connector.getDeals !== 'function') return; const k = a.connectorAccountId; const c = costs.get(k); if (c && t - c.at < COSTS_EVERY) return;
    const next = { at: t, by: (c && c.by) || {} }; costs.set(k, next); if (costs.size > 3000) costs.delete(costs.keys().next().value);
    try { next.by = { ...next.by, ...commissionBySymbol(await connector.getDeals(k, new Date(t - (quick ? 3 * 3600000 : 7 * 86400000)).toISOString(), new Date(t + MIN).toISOString())) }; } catch (_) { /* asked again later */ }
  }

  // The engine needs the broker's own numbers. tickValue comes from the LIVE price (it moves with exchange rates) and is the value for a LOSING trade,
  // the cautious one. If it is not there, there is no trade: guessing a tick value would mis-size the order.
  async function specFor(a, info, sym, brokerSym, price, t) {
    const key = `${a.connectorAccountId}|${brokerSym}`; let c = specCache.get(key);
    if (!c || t - c.at > SPEC_TTL) { c = { at: t, s: await connector.getSymbolSpec(a.connectorAccountId, brokerSym) }; specCache.set(key, c); if (specCache.size > 3000) specCache.delete(specCache.keys().next().value); }
    const s = c.s;
    const nc = calendar.check(sym, t, undefined);   // only for the currency list; the real check is done with the admin's settings
    const known = (costs.get(a.connectorAccountId) || {}).by; const sizes = {}; if (known) for (const x of Object.keys(known)) { const q = specCache.get(`${a.connectorAccountId}|${x}`); if (q) sizes[x] = q.s.contractSize; }
    return engineSpec({ s, price, info, brokerSym, currencies: nc.currencies, commission: commissionFor(known, brokerSym, s.contractSize, sizes) });
  }

  // ── closed trades: record that they closed, then find out what they earned ──
  // A trade of ours that is no longer in the positions list was closed by its stop-loss, its take-profit, by hand, or by the engine. The result (profit, price,
  // reason) comes from the broker's deal history: see settleResults. Until then the row is 'closed' with profit null.
  async function markVanished(uid, tr, t) {
    await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'closed', closedAt: t, closeReason: 'unknown', closePrice: null, profit: null, closeNote: tr.closeNote || 'closed at your broker (stop-loss, take-profit or by hand)' } });
    await activity(uid, 'trade', 'closed', tr.symbol, `The ${tr.side} trade on ${tr.symbol} is closed.`, { dedupeMs: 0 });
    tr.status = 'closed'; tr.closedAt = t;
    try { publish('user:' + uid, 'trade', publicTrade({ ...tr, status: 'closed', closedAt: t })); } catch (_) { /* ignore */ }
  }
  // Looks the result up in the deal history (up to 30 minutes after the close, because the broker may be slow to report it). Idempotent: the update only
  // matches a row whose profit is still null, so a result can never be counted twice. Read-only at the broker.
  async function settleResults(a, uid, t) {
    if (typeof connector.getDeals !== 'function' || !a || !a.connectorAccountId) return 0;
    const rows = (await col('botTrades').find({ userId: uid, status: 'closed', profit: null, closedAt: { $gt: t - RETRY_WINDOW_MS } }).toArray()).filter((r) => r.positionId);
    if (!rows.length) return 0;
    const from = Math.min(...rows.map((r) => (isNum(r.openedAt) ? r.openedAt : r.closedAt))) - 2 * MIN;
    let deals; try { deals = await connector.getDeals(a.connectorAccountId, new Date(from).toISOString(), new Date(t + MIN).toISOString()); } catch (e) { try { log.warn(`[runner] deal history unavailable (${(e && e.code) || 'error'}); will retry`); } catch (_) { /* ignore */ } return 0; }
    let settled = 0; let news_ = false; const cur = (a.info && a.info.currency) || '';
    for (const row of rows) {
      const sum = summarize(deals, row); if (!sum) continue;
      const reason = row.closeReason && row.closeReason !== 'unknown' ? row.closeReason : (sum.closeReason || 'unknown');
      const r = await col('botTrades').updateOne({ _id: row._id, status: 'closed', profit: null }, { $set: { profit: sum.profit, closePrice: sum.closePrice, closedAt: sum.closedAt || row.closedAt, closeReason: reason, resultAt: new Date(t) } });
      if (!r || !r.matchedCount) continue;
      settled += 1; if (row.rapid) { news_ = true; continue; }   // hundreds of these: rapid.js sums them up
      const done = { ...row, profit: sum.profit, closePrice: sum.closePrice, closedAt: sum.closedAt || row.closedAt, closeReason: reason };
      await activity(uid, 'trade', 'result', row.symbol, `${row.symbol} ${row.side} trade result: ${money(sum.profit, cur)}${reason === 'stop_loss' ? ' (stop-loss)' : reason === 'take_profit' ? ' (take-profit)' : ''}.`, { dedupeMs: 0 });
      try { publish('user:' + uid, 'trade', publicTrade(done)); } catch (_) { /* ignore */ }
      if (bellOf(row.mode) !== 'none') await tell(uid, { type: 'trade', title: `${row.symbol} trade closed: ${money(sum.profit, cur)}`, body: `Your ${String(row.side).toUpperCase()} ${row.symbol} trade closed${reason === 'stop_loss' ? ' at its stop-loss' : reason === 'take_profit' ? ' at its take-profit' : ''} with a result of ${money(sum.profit, cur)}.`, data: { tradeId: String(row._id), symbol: row.symbol, profit: sum.profit, closeReason: reason }, dedupeKey: 'trade_closed:' + String(row._id) });
    }
    if (news_) rapid.tell(uid);
    return settled;
  }
  // What the bot's trades closed today (UTC) have earned in total: handed to the daily loss lock as `realisedToday` (known results only).
  // How the account has grown through the bot, and the trade size that goes with it (engine/growth.js). Read again at most every 30 seconds.
  const grown = new Map();
  async function growthFor(a, uid, info, positions, t, from) {
    if (!engine.growthOf) return null;
    try {
      const key = uid + acctKey(a); let c = grown.get(uid);
      if (!c || c.key !== key || t - c.at >= 30000 || t < c.at) { const rows = await col('botTrades').find({ userId: uid, status: 'closed' }, { projection: { profit: 1, closedAt: 1, openedAt: 1, createdAt: 1, acct: 1, folded: 1 } }).toArray(); c = { key, at: t, closed: rows.filter(onAccount(a)).map((x) => ({ profit: x.profit, trades: x.folded || 1, closedAt: new Date(x.closedAt).getTime() })) }; grown.set(uid, c); }
      const g = engine.growthOf({ closed: from ? c.closed.filter((x) => x.closedAt >= from) : c.closed, balance: info.balance, floating: positions.reduce((n, p) => n + (isNum(p.profit) ? p.profit : 0), 0), now: t });
      if (g && g.state !== 'full') await activity(uid, 'info', 'growth_' + g.state, null, g.state === 'guard' ? 'Half of today\'s best profit was given back. Trades are half size until tomorrow (UTC), to keep the rest.' : `The bot is ${g.fallPercent.toFixed(1)} percent below its best result. Trades are smaller until that is won back.`, { dedupeMs: 12 * 60 * MIN, once: true });
      return g;
    } catch (e) { try { log.warn('[runner] no growth figures: ' + (e && e.message)); } catch (_) { /* ignore */ } return null; }
  }
  // Money paid in or taken out is neither a profit nor a loss. Without this, a withdrawal looked like a loss of the whole account and closed the daily limit
  // (seen on 2026-12-29: 203,000 -> 20 on the demo). The broker's history names these movements. `st.fund.at` = the last large one: growth and the equity
  // line start there. Returns false while a big change cannot be explained yet: then nothing new is opened, and nothing is locked either.
  const MOVES = new Set(['DEAL_TYPE_BALANCE', 'DEAL_TYPE_CREDIT', 'DEAL_TYPE_BONUS']); const LARGE = 0.2;
  async function noticeFunds(a, st, info, t) {
    const key = acctKey(a); const first = !st.fund || !!st.fund.first;   // no balance has been checked yet
    if (st.fund && st.fund.key !== key) { st.fund = null; st.dayStart = { day: day(t), balance: info.balance, equity: info.equity, from: t }; st.lockState = null; }   // another MT5 account was linked today
    const f = st.fund || { key, ids: [], at: null, balance: st.dayStart.balance, seen: null };
    if (st.fund && !f.puzzled && f.balance === info.balance) return true;
    if (typeof connector.getDeals !== 'function') return true;
    const day0 = Date.parse(day(t)); let deals;
    try { deals = await connector.getDeals(a.connectorAccountId, new Date(f.seen ? f.seen - 10 * MIN : t - 7 * 86400000).toISOString(), new Date(t + MIN).toISOString()); } catch (_) { return false; }
    const ms = (d) => new Date(d.time).getTime(); const moves = (deals || []).filter((d) => d && MOVES.has(d.type) && isNum(d.profit) && d.profit !== 0 && !f.ids.includes(String(d.id))).sort((x, y) => ms(x) - ms(y));
    const change = isNum(f.balance) ? info.balance - f.balance : 0;
    // A large change that neither the trades nor a movement explains: wait two minutes, because the history can be a moment behind. If it still says nothing,
    // somebody set the balance (demo accounts allow that): a real loss would be there as a trade.
    const from = f.seen || (st.dayStart && st.dayStart.at) || day0; const n0 = (x) => (isNum(x) ? x : 0);
    const traded = (deals || []).filter((d) => d && /^DEAL_TYPE_(BUY|SELL|COMMISSION|CHARGE|CORRECTION)/.test(String(d.type)) && ms(d) >= from).reduce((n, d) => n + n0(d.profit) + n0(d.swap) + n0(d.commission), 0);
    if (!moves.length && Math.abs(change - traded) >= LARGE * Math.max(1, f.balance || 0)) {
      if (t - (f.puzzled || t) < 2 * MIN) { st.fund = { ...f, first, puzzled: f.puzzled || t }; return false; }
      moves.push({ id: 'set' + t, profit: change - traded, time: new Date(f.puzzled).toISOString() });
    }
    if (moves.length) {
      const moved = moves.reduce((n, d) => n + d.profit, 0);
      if (st.session && st.session.key.endsWith(key)) { const m = moves.filter((d) => ms(d) >= st.session.at - MIN).reduce((n, d) => n + d.profit, 0); if (m) st.session = { ...st.session, equity: st.session.equity + m, base: Math.abs(m) >= LARGE * Math.max(st.session.base, 0) ? info.balance : st.session.base }; } const last = ms(moves[moves.length - 1]); const before = info.balance - moved; const since = Math.max(day0, (st.dayStart && st.dayStart.at) || 0); const now_ = moves.filter((d) => ms(d) >= since).reduce((n, d) => n + d.profit, 0);
      if (Math.abs(moved) >= LARGE * Math.max(before, 0)) {
        f.at = last; if (now_) { st.dayStart = { day: day(t), balance: info.balance, equity: info.equity, at: t, from: last }; if (first) st.lockState = null; }   // `first`: the lock was set before the bot knew about such movements
      } else if (now_) st.dayStart = { ...st.dayStart, balance: st.dayStart.balance + now_, equity: st.dayStart.equity + now_ };
    }
    st.fund = { key, at: f.at, ids: [...f.ids, ...moves.map((d) => String(d.id))].slice(-20), balance: info.balance, seen: t }; return true;
  }
  async function realisedToday(uid, t, from = 0) {
    const since = Math.max(Date.parse(day(t)), from);
    return (await col('botTrades').find({ userId: uid, status: 'closed', closedAt: { $gte: since } }).toArray()).reduce((n, r) => n + (isNum(r.profit) ? r.profit : 0), 0);
  }
  // Our records whose order answer was lost: adopt them when the broker shows the position (found by client id), drop them after 10 minutes.
  async function syncPending(uid, trades, positions, t) {
    const byClient = new Map(positions.filter((p) => p.clientId).map((p) => [p.clientId, p]));
    for (const tr of trades) {
      if (tr.status !== 'pending') continue;
      const p = byClient.get(tr.clientId);
      if (p) { tr.status = 'open'; tr.positionId = String(p.id); await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'open', positionId: String(p.id), entry: p.openPrice } }); await activity(uid, 'trade', 'confirmed', tr.symbol, `${tr.symbol}: the ${tr.side} order was confirmed at your broker.`, { dedupeMs: 0 }); await tell(uid, { type: 'trade', title: `Trade opened: ${String(tr.side).toUpperCase()} ${tr.symbol}`, body: `${tr.lots} lots, stop-loss ${tr.sl}, take-profit ${tr.tp}.`, data: { tradeId: String(tr._id), symbol: tr.symbol, side: tr.side }, dedupeKey: 'trade_open:' + tr.signalId }); }
      else if (t - (tr.openedAt || t) > PENDING_GIVE_UP) { tr.status = 'failed'; await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'failed', closedAt: t, closeNote: 'the broker never confirmed this order' } }); await activity(uid, 'warn', 'unconfirmed', tr.symbol, `${tr.symbol}: the order could not be confirmed and was dropped. Nothing is open for it.`, { dedupeMs: 0 }); }
    }
  }

  // ── looking after the trades the bot opened ─────────────────────────────
  async function closeTrade({ a, uid, tr, p, act, t, quiet }) {
    await connector.closePosition(a.connectorAccountId, p.id);
    await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'closed', closedAt: t, closeNote: act.reason || act.code, closeCode: act.code || null, closeReason: 'engine', closePrice: null, profit: null } }); tr.status = 'closed';
    if (!quiet) await activity(uid, 'trade', 'closed_by_bot', tr.symbol, `${tr.symbol}: trade closed (${act.reason || act.code}).`, { dedupeMs: 0 });
    try { publish('user:' + uid, 'trade', publicTrade({ ...tr, status: 'closed', closedAt: t, closeCode: act.code, closeReason: 'engine' })); } catch (_) { /* ignore */ }
  }
  // The loss and the profit at which the person wants the bot to stop, in percent of the account, counted from Start (or from the moment the limit was
  // set). It is read from the equity, so it holds everything: closed trades, open ones and costs. Deposits and withdrawals are taken out (noticeFunds).
  // At the limit all trades of the bot are closed and the bot is switched off. Returns true while that is going on: then nothing else is done.
  const KEPT_REST = 60 * MIN;   // after saving a profit: not straight back into the move that just turned
  const guards = new Map();   // the equity at which a limit is reached: the fast loop asks for a full round at once when it sees that (rapid.js)
  async function accountLimit({ a, uid, trades, positions, info, st, t, own, days, goOn }) {
    const key = [new Date(a.botSince || 0).getTime(), (a.botSettings || {}).limitsAt || 0, acctKey(a)].join('|');
    if (!st.session || st.session.key !== key) { st.session = { key, at: t, base: info.balance, equity: info.equity }; delete st.restUntil; }
    else if (st.session.kept) st.session = { key, at: t, base: info.balance, equity: info.equity, since: st.session.since || st.session.at, before: Number(((st.session.before || 0) + info.equity - st.session.equity).toFixed(2)) };   // profit saved: it is counted from here, and the page still shows the total
    const x = st.session; const change = info.equity - x.equity; const percent = x.base > 0 ? 100 * change / x.base : 0; x.change = Number(change.toFixed(2)); x.percent = Number(percent.toFixed(2));
    const had = isNum(x.floor); x.best = Math.max(isNum(x.best) ? x.best : 0, percent); x.floor = floorOf(x.best, own.keep, isSmall(info), days);
    // Protection that only begins now (switched on, or its rules changed) cannot keep a profit that is gone already: it counts from here.
    if (!had && x.floor !== null && percent <= x.floor) { x.best = Math.max(0, percent); x.floor = floorOf(x.best, own.keep, isSmall(info), days); if (x.floor !== null && percent <= x.floor) x.floor = null; }
    { const at = (p) => x.equity + x.base * p / 100; const lows = [x.floor, own.lossLimit ? -own.lossLimit : null].filter(isNum); guards.set(uid, { low: lows.length ? at(Math.max(...lows)) : null, high: own.profitLimit ? at(own.profitLimit) : null }); }
    if (!x.hit) {
      x.hit = own.lossLimit && percent <= -own.lossLimit ? 'loss_limit' : own.profitLimit && percent >= own.profitLimit ? 'profit_limit' : x.floor !== null && percent <= x.floor ? 'profit_kept' : null; if (!x.hit) return false;
      x.hitAt = t; const cur = info.currency || '';
      await activity(uid, 'warn', x.hit, null, x.hit === 'loss_limit' ? `Your loss limit of ${own.lossLimit} percent was reached (${money(change, cur)}). The bot closes its trades and stops.` : x.hit === 'profit_kept' ? `Profit protected: the best was ${money(x.base * x.best / 100, cur)}, now ${money(change, cur)}. The bot closes its trades${goOn ? ', rests for an hour and carries on' : ' and stops'}.` : `Your profit limit of ${own.profitLimit} percent was reached (${money(change, cur)}). The bot closes its trades and stops.`, { dedupeMs: 0 });
    }
    let left = 0;
    for (const tr of trades) {
      if (tr.status === 'pending') { left += 1; continue; } if (tr.status !== 'open') continue;
      const p = positions.find((q) => String(q.id) === String(tr.positionId)); if (!p) { await markVanished(uid, tr, t); continue; }
      try { await closeTrade({ a, uid, tr, p, t, act: { loss_limit: { code: 'own_stop', reason: 'your loss limit was reached' }, profit_limit: { code: 'own_profit', reason: 'your profit limit was reached' }, profit_kept: { code: 'kept_profit', reason: 'the profit was falling back and is protected' } }[x.hit] }); } catch (e) { left += 1; await tradeFailure(a, uid, e, tr.symbol, 'closing the trade'); }
    }
    if (x.hit === 'profit_kept' && goOn) {
      if (left && t - x.hitAt <= 2 * MIN) return true;
      x.kept = true; st.restUntil = t + KEPT_REST; guards.delete(uid);
      await tell(uid, { type: 'bot', title: 'Your profit was protected', body: 'The profit was falling back, so the bot closed its trades to keep the rest. It looks for new trades again in an hour.', data: { running: true, reason: 'profit_kept' } });
      return true;
    }
    if (!left || t - x.hitAt > 2 * MIN) await link.stopBot(uid, x.hit);   // what could not be closed keeps its stop-loss and take-profit
    return true;
  }
  async function manageTrades({ a, s, uid, trades, positions, info, st, t, config, mode, own }) {
    const byId = new Map(positions.map((p) => [String(p.id), p]));
    const newsEvents = calendar.eventsForEngine(s.news); const smartIn = {};
    const smartFor = async (mode) => { if (!(mode in smartIn)) smartIn[mode] = s.smartCare !== false && (!learner || !learner.care || await learner.care(mode, s)); return smartIn[mode]; };   // the nightly study may have found that it does worse in this mode
    if (s.smartCare !== false && engine.manageTogether) {   // all trades together: well ahead as a group and much of it gone again
      const group = trades.filter((x) => x.status === 'open' && !(engine.profileOf && ((q) => q && (q.together === false || q.over.manage.maxSeconds))(engine.profileOf(x.mode))) && byId.has(String(x.positionId)));
      const g = engine.manageTogether({ trades: group.map((x) => { const p = byId.get(String(x.positionId)); return { id: String(p.id), lots: p.volume, profit: p.profit }; }), balance: info.balance, state: st.together }); st.together = g.state;
      for (const tr of group) if (g.close.includes(String(tr.positionId))) { try { await closeTrade({ a, uid, tr, p: byId.get(String(tr.positionId)), t, act: { code: 'together', reason: 'open profit of all trades was falling back, this winner was taken' } }); } catch (e) { await tradeFailure(a, uid, e, tr.symbol, 'closing the trade'); } }
    }
    for (const tr of trades) {
      if (tr.status !== 'open') continue;
      const p = byId.get(String(tr.positionId));
      if (!p) { await markVanished(uid, tr, t); continue; }
      try {
        const price = await connector.getPrice(a.connectorAccountId, tr.brokerSymbol);
        const sp = await specFor(a, info, tr.symbol, tr.brokerSymbol, price, t); if (sp.problem) continue;
        const prof = engine.profileOf ? engine.profileOf(tr.mode) : null; const tf = prof ? prof.frames[2] : 'M15'; const bars = await candles(a, tr.brokerSymbol, tf, t);   // a trade keeps the exits of the mode that opened it
        const smart = await smartFor(tr.mode); const buy = p.side === 'buy';
        if (smart && !(p.stopLoss > 0) && tr.sl > 0 && (buy ? price.bid > tr.sl : price.ask < tr.sl)) {   // no trade of the bot stays without its stop
          await connector.modifyPosition(a.connectorAccountId, p.id, { stopLoss: tr.sl, takeProfit: p.takeProfit || undefined }); p.stopLoss = tr.sl;
          await activity(uid, 'warn', 'stop_restored', tr.symbol, `${tr.symbol}: the stop-loss was missing at your broker and has been put back at ${fmt(tr.sl, sp.spec.digits)}.`, { dedupeMs: 0 });
        }
        const position = { id: String(p.id), symbol: tr.symbol, side: p.side, entry: p.openPrice, sl: p.stopLoss, initialSl: tr.initialSl, lots: p.volume, openedAt: tr.openedAt, partialDone: !!tr.partialDone, steps: tr.steps || 0, mode: tr.mode, tp: p.takeProfit, ride: tr.ride === true, extended: tr.extended || 0, ...(tr.mode === mode ? { seconds: own.seconds || undefined, wait: own.wait } : { seconds: tr.seconds, wait: tr.wait }), commissionPrice: sp.spec.commissionPerLot ? sp.spec.commissionPerLot * sp.spec.tickSize / sp.spec.tickValue : undefined };
        const actions = engine.manageOpenTrade({ position, candles: bars, timeframe: tf, config, smart, now: t, spread: price.ask - price.bid, price: { bid: price.bid, ask: price.ask }, spec: sp.spec, newsEvents });
        actions.sort((x, y) => (y.type === 'moveStop') - (x.type === 'moveStop'));   // the stop first: if closing a part fails, the risk is off all the same
        for (const act of actions) {
          if (act.type === 'moveStop') {
            const better = p.side === 'buy' ? act.sl > p.stopLoss : act.sl < p.stopLoss;
            if (!better || !isNum(act.sl) || !(act.sl > 0)) continue;   // the runner NEVER loosens a stop, whatever it is told
            await connector.modifyPosition(a.connectorAccountId, p.id, { stopLoss: act.sl, takeProfit: p.takeProfit || undefined });
            await col('botTrades').updateOne({ _id: tr._id }, { $set: { sl: act.sl } }); tr.sl = act.sl; p.stopLoss = act.sl;
            await activity(uid, 'trade', 'stop_moved', tr.symbol, `${tr.symbol}: stop-loss moved to ${fmt(act.sl, sp.spec.digits)} (${act.reason || act.code}).`, prof ? { dedupeMs: 5 * MIN, once: true } : { dedupeMs: 0 });
          } else if (act.type === 'close') {
            await closeTrade({ a, uid, tr, p, act, t, quiet: !!prof && bellOf(tr.mode) === 'none' });
            break;
          } else if (act.type === 'moveTarget') {
            const further = buy ? act.tp > p.takeProfit : act.tp < p.takeProfit; const safe = buy ? act.sl >= p.stopLoss && act.sl > p.openPrice : act.sl <= p.stopLoss && act.sl < p.openPrice;
            if (!further || !safe || !isNum(act.tp) || !(act.tp > 0) || !(act.sl > 0)) continue;   // the target only moves on together with a stop that is in profit
            await connector.modifyPosition(a.connectorAccountId, p.id, { stopLoss: act.sl, takeProfit: act.tp });
            tr.sl = act.sl; tr.tp = act.tp; tr.extended = (tr.extended || 0) + 1; p.stopLoss = act.sl; p.takeProfit = act.tp; await col('botTrades').updateOne({ _id: tr._id }, { $set: { sl: tr.sl, tp: tr.tp, extended: tr.extended } });
            await activity(uid, 'trade', 'target_moved', tr.symbol, `${tr.symbol}: strong move, target now ${fmt(act.tp, sp.spec.digits)} and stop-loss ${fmt(act.sl, sp.spec.digits)}, in profit.`, { dedupeMs: 0 });
          } else if (act.type === 'partial') {
            if (act.step ? (tr.steps || 0) >= act.step : tr.partialDone) continue;   // each part once only, whatever the engine says
            const done = act.step ? { partialDone: true, steps: act.step } : { partialDone: true };
            const vol = Number(floorStep(p.volume * act.fraction, sp.spec.lotStep).toFixed(8));
            if (vol >= sp.spec.minLot && p.volume - vol >= sp.spec.minLot - 1e-9) {
              // Written down BEFORE it is sent: if the answer gets lost, it must not be done a second time.
              Object.assign(tr, done); await col('botTrades').updateOne({ _id: tr._id }, { $set: done });
              await connector.closePartial(a.connectorAccountId, p.id, vol); tr.bankedLots = Number(((tr.bankedLots || 0) + vol).toFixed(8)); await col('botTrades').updateOne({ _id: tr._id }, { $set: { bankedLots: tr.bankedLots } });
              await activity(uid, 'trade', 'partial', tr.symbol, `${tr.symbol}: closed ${vol} lots to bank part of the profit (${act.reason || act.code}).`, { dedupeMs: 0 });
            } else {   // too small to be split: the whole trade goes on, and the stop moves into profit
              Object.assign(tr, done); await col('botTrades').updateOne({ _id: tr._id }, { $set: done });
              if (act.step) await activity(uid, 'trade', 'target_reached', tr.symbol, `${tr.symbol}: ${act.reason}. The trade is too small to close a part, so its stop-loss moves into profit.`, { dedupeMs: 0 });
            }
          } else if (act.type === 'alert') {
            await activity(uid, 'warn', 'alert_' + act.code, tr.symbol, `${tr.symbol}: ${act.reason || act.code}`, { dedupeMs: 6 * 60 * MIN });
          }
        }
      } catch (e) { await tradeFailure(a, uid, e, tr.symbol, 'looking after the trade'); }
    }
  }

  // A failed broker call: tell the user in plain words (once in a while), and let the link record fatal ones.
  async function tradeFailure(a, uid, err, symbol, doing) {
    status.errorsTotal += 1; const c = classify(err); status.lastError = { at: now(), userId: uid, code: c.code, message: String(err && err.message || '').slice(0, 200) };
    if (['connection_lost', 'timeout', 'connector_unavailable', 'too_many_requests'].includes(c.code)) { log.warn(`[runner] ${doing}: ${c.code} for a user (will try again)`); return c; }
    try { await link.recordTradeError(uid, err, symbol); } catch (_) { /* ignore */ }
    await activity(uid, 'warn', 'broker_' + c.code, symbol, `${symbol ? symbol + ': ' : ''}${c.title}. ${c.message}`, { dedupeMs: 30 * MIN });
    return c;
  }

  // ── one user, one pass ──────────────────────────────────────────────────
  // again: look at every pair now, whatever was looked at before (settings changed, bot started). force: a pair the person wants to trade right now.
  async function cycle(a, s, t, { again = false, force = null } = {}) {
    const uid = String(a.userId); const out = { orders: 0, analysed: 0, skipped: null };
    if (locks.has(uid)) { out.skipped = 'busy'; return out; }
    locks.add(uid); const quick = rapid.on(a, s);
    try {
      let user = null; try { user = await col('users').findOne({ _id: new (ObjectId())(uid) }); } catch (_) { user = null; }
      if (!user || !isActive(user, t)) { out.skipped = 'plan'; return out; }
      if (((a.info && a.info.accountType) || null) !== 'demo' && !s.runnerAllowReal) { await link.setBotNote(uid, 'Trading on real accounts is not open yet. The bot only trades demo accounts for now.'); out.skipped = 'real_off'; return out; }
      await link.setBotNote(uid, '');

      const id = a.connectorAccountId;
      const info = await connector.getAccountInfo(id); const positions = await connector.getPositions(id);
      const st = (await col('botState').findOne({ userId: uid })) || { userId: uid };
      st.lastM15 = st.lastM15 || {}; st.decisions = st.decisions || {};
      if (!st.dayStart || st.dayStart.day !== day(t)) { st.dayStart = { day: day(t), balance: info.balance, equity: info.equity, at: t }; st.lockState = null; }
      if (again) st.lastM15 = {};
      const fundsClear = await noticeFunds(a, st, info, t);
      // Fresh figures for the dashboard (at most every 15 s, only when they changed).
      if (!st.infoAt || t - st.infoAt > 15000) { const prev = a.info || {}; if (prev.balance !== info.balance || prev.equity !== info.equity) { try { await link.updateInfo(uid, info); } catch (_) { /* ignore */ } } st.infoAt = t; }

      const mapping = a.mapping || {}; const symbolsByBroker = {}; for (const [k, m] of Object.entries(mapping)) if (m.status === 'mapped' && m.broker) symbolsByBroker[m.broker] = k;
      const bs = a.botSettings || {};
      const closed = new Set(symbolList(s).filter((x) => x.enabled === false).map((x) => x.name));      // the admin's switch works at once, before the mapping is renewed
      const todo = pairsOn(a).filter((x) => mapping[x].status === 'mapped' && !closed.has(x));
      const mode = modeOf(bs, s); const fast = engine.profileOf ? engine.profileOf(mode) : null; const rules = fast || USUAL;
      let riskPercent = Math.min(isNum(bs.riskPercent) ? bs.riskPercent : (s.riskDefaults || {}).riskPercent || 0.5, s.riskMaxPercent == null ? 2 : s.riskMaxPercent);
      const free = freeOn(bs, info.accountType || null, (a.info && a.info.accountType) || null);   // a demo without limits
      if (fast) riskPercent = Math.min(riskPercent, fast.maxRisk);
      const base = configFor(s.engineConfig, [...new Set([...todo, ...positions.map((p) => symbolsByBroker[p.symbol]).filter(Boolean)])]);
      const usual = fast ? engine.modeConfig(base, mode) : base;
      const own = ownOf(bs, mode, free);   // what the person set for this style
      const small = !own.lots && smallOn(bs, info, (a.info && a.info.accountType) || info.accountType || null); const cfg = small ? engine.validateConfig({ ...JSON.parse(JSON.stringify(usual)), risk: { ...usual.risk, maxOpenRiskPercent: SMALL.open, dailyLossPercent: SMALL.daily } }).config : own.lots && !free ? engine.validateConfig({ ...JSON.parse(JSON.stringify(usual)), risk: { ...usual.risk, maxOpenRiskPercent: Math.max(own.loss + 0.01, usual.risk.maxOpenRiskPercent) } }).config : usual;

      // 1. our trades: find the ones whose order answer was lost, and the ones that have closed
      const all = await col('botTrades').find({ userId: uid, status: { $in: ['pending', 'open'] } }).toArray(); const trades = all.filter((x) => !x.rapid);   // rapid scalps are looked after by their own loop (rapid.js)
      await syncPending(uid, trades, positions, t);
      // keep our record of the real fill price (R is measured from it)
      for (const tr of trades) if (tr.status === 'open') { const p = positions.find((x) => String(x.id) === String(tr.positionId)); if (p && isNum(p.openPrice) && p.openPrice !== tr.entry) { tr.entry = p.openPrice; await col('botTrades').updateOne({ _id: tr._id }, { $set: { entry: p.openPrice } }); } }

      await learnCosts(a, t, quick);

      // 2. look after them
      if (fundsClear && await accountLimit({ a, uid, trades: all, positions, info, st, t, own, days: !!fast && fast.frames[0] === 'D1', goOn: !quick && mode !== 'scalp' })) { st.updatedAt = new Date(t); const { _id: id_, ...now_ } = st; await col('botState').updateOne({ userId: uid }, { $set: now_ }, { upsert: true }); out.skipped = 'limit'; return out; }
      await manageTrades({ a, s, uid, trades, positions, info, st, t, config: base, mode, own });
      try { await settleResults(a, uid, t); } catch (e) { try { log.warn('[runner] could not record closed-trade results: ' + (e && e.message)); } catch (_) { /* ignore */ } }

      // 3. new trades, as often as the mode looks
      const growth = s.growthPlan === false || small || quick ? null : await growthFor(a, uid, info, positions, t, (st.fund && st.fund.at) || 0);
      const step = stepOf(mode); const boundary = Math.floor(t / step) * step; const lastClosed = boundary - step;
      const due = quick ? [] : todo.filter((x) => !marketClosed(x, t) && (force ? x === force : (st.lastM15[x] || 0) < lastClosed));
      if (force && !due.length) out.why = todo.includes(force) ? 'weekend' : 'pair_off';
      let waiting = false;   // true while some pair still waits for the broker to deliver the newest candle
      const delay = rules.live ? 0 : entryDelayMs;
      if (!fundsClear) { waiting = true; if (force) out.why = 'no_answer'; }
      if (fundsClear && due.length && (force || t >= boundary + delay)) {
        const live = positions.map((p) => ({ id: String(p.id), symbol: symbolsByBroker[p.symbol] || p.symbol, side: p.side, entry: p.openPrice, sl: p.stopLoss, lots: p.volume, riskAmount: (trades.find((x) => String(x.positionId) === String(p.id)) || {}).riskAmount }));
        const account = { balance: info.balance, equity: info.equity, freeMargin: info.freeMargin, currency: info.currency, leverage: info.leverage, floatingPnl: positions.reduce((n, p) => n + (isNum(p.profit) ? p.profit : 0), 0), realisedToday: await realisedToday(uid, t, st.dayStart.from) };
        // Looking this often, the same move would be traded again at once: after a loss, after a refused order, or while an order's answer is still missing.
        const resting = new Set(trades.filter((x) => x.status === 'pending').map((x) => x.symbol)); let today = 0;
        for (const x of await col('botTrades').find({ userId: uid, status: { $in: ['closed', 'failed'] }, closedAt: { $gt: t - Math.max(REST, rules.cooldownMs) } }).toArray()) if (!force && ((x.status === 'failed' && x.closedAt > t - (free ? MIN : REST)) || x.closedAt > t - (free ? rules.restMs || Math.min(MIN, rules.cooldownMs) : rules.cooldownMs))) resting.add(x.symbol);
        if (fast && !free) {
          today = (await col('botTrades').find({ userId: uid, mode, openedAt: { $gte: Date.parse(day(t)) } }).toArray()).filter((x) => x.status !== 'failed').length;
        }
        const specs = {}; const newsEvents = calendar.eventsForEngine(s.news);
        for (const sym of due) {
          const brokerSym = mapping[sym].broker; let mark = true;
          try {
            if (!force && st.restUntil > t) { st.decisions[sym] = { at: t, decision: 'wait', why: '', blockedBy: ['profit_saved'] }; continue; }
            const nc = calendar.check(sym, t, s.news);
            if (nc.blocked) {
              st.decisions[sym] = { at: t, decision: 'wait', why: 'news', blockedBy: ['news_pause'] };
              const ev = nc.event ? ` ${nc.event.currency} ${nc.event.title}${nc.minutesUntil >= 0 ? ' in ' + nc.minutesUntil : ', ' + Math.abs(nc.minutesUntil) + ' minutes ago,'} min.` : '';
              await activity(uid, 'warn', 'news_pause', sym, `Paused due to High-Impact News: ${sym}.${ev}${nc.resumesAt ? ' New trades resume at ' + new Date(nc.resumesAt).toISOString().slice(11, 16) + ' UTC.' : ''}${nc.event ? '' : ' ' + nc.reason}`, { dedupeMs: 45 * MIN, once: true });
              continue;
            }
            const price = await connector.getPrice(id, brokerSym);
            const sp = await specFor(a, info, sym, brokerSym, price, t);
            if (sp.problem) { st.decisions[sym] = { at: t, decision: 'wait', why: String(sp.problem).slice(0, 200), blockedBy: ['pair_problem'] }; await activity(uid, 'warn', 'skip_symbol', sym, `${sym} is skipped: ${sp.problem}.`, { dedupeMs: 6 * 60 * MIN }); continue; }
            specs[sym] = sp.spec;
            const seenNow = await view({ a, brokerSym, rules, step, boundary, sp, price, t }); const { tHigh, tSetup, tTrig, higher, setup, trig, history } = seenNow;
            if (!seenNow.fresh && !force) { mark = false; continue; }   // the broker has not sent the newest candle yet: look again shortly
            out.analysed += 1;
            const { config: cfgHere, tired } = await inForm(a, uid, mode, sym, cfg);
            const raw = engine.analyzeSymbol({ symbol: sym, spec: sp.spec, candles: { [tHigh]: higher, [tSetup]: setup, [tTrig]: trig }, now: t, spread: price.ask - price.bid, spreadHistory: history, config: cfgHere, mode, newsEvents, free, enterFrom: force && free ? 1 : tired.includes('early') ? Math.max(own.from, engine.FULL_SIGNAL || 70) : own.from });
            let d = !free && engine.applyEvidence && s.secondLook !== false && (!learner || !learner.look || await learner.look(mode, s)) ? engine.applyEvidence(raw) : raw;
            st.decisions[sym] = { at: t, decision: d.decision, regime: d.regime && d.regime.state, why: (d.reasons || [])[0] || '', blockedBy: d.blockedBy || [], side: d.side || null, passed: d.confluence ? d.confluence.passed : null, needed: d.confluence ? d.confluence.required : null, percent: isNum(raw.strength) ? raw.strength : null, market: raw.condition ? raw.condition.name : null, lean: raw.lean || null };
            if (d.decision !== 'enter') continue;
            if (!force && isNum(raw.strength) && raw.strength < own.from) { st.decisions[sym].decision = 'wait'; st.decisions[sym].blockedBy = ['below_percent']; continue; }
            const count = own[d.side]; if (!count) { st.decisions[sym].decision = 'wait'; st.decisions[sym].blockedBy = ['side_off']; continue; }
            if (resting.has(sym)) { st.decisions[sym].decision = 'wait'; st.decisions[sym].blockedBy = ['resting']; continue; }
            if (fast && !free && today >= rules.maxPerDay) { st.decisions[sym].decision = 'wait'; st.decisions[sym].blockedBy = ['enough_today']; await activity(uid, 'info', 'enough_today', null, `${rules.maxPerDay} trades today. No new ones until tomorrow (UTC), because every trade also costs spread.`, { dedupeMs: 6 * 60 * MIN }); continue; }

            // Does the record of past trades speak against this one? (engine/learning.js; it can only leave a trade out)
            const seen = d.early ? { skip: false, grade: 'fair' } : await secondOpinion({ a, s, sym, spec: sp.spec, d, mode, cfg, t, spread: price.ask - price.bid, candles: { [tHigh]: higher, [tSetup]: setup, [tTrig]: trig }, mapping, todo });
            st.decisions[sym].grade = seen.grade;
            if (seen.skip && !free) { st.decisions[sym].decision = 'wait'; st.decisions[sym].blockedBy = ['weak_setup']; await activity(uid, 'info', 'weak_setup', sym, `${sym}: a ${d.side} signal was left out, because trades like it have done worse before.`, { dedupeMs: 60 * MIN, once: true }); continue; }

            // The signal was worked out from a candle; the order is filled at the price of this moment. Lots and risk must be right for that price.
            const quote = await connector.getPrice(id, brokerSym); const market = d.side === 'buy' ? quote.ask : quote.bid;
            if (!isNum(market) || Math.abs(market - d.entry) > 0.25 * Math.abs(d.entry - d.sl)) { st.decisions[sym].decision = 'wait'; st.decisions[sym].blockedBy = ['price_moved']; continue; }
            d = { ...d, entry: market };
            const strong = !d.evidence || d.evidence.strong || seen.grade === 'strong'; const risk = s.growthPlan === false || !engine.riskFor ? riskPercent : engine.riskFor(riskPercent, growth, strong);
            const plan = own.lots ? engine.ownOrder({ decision: d, account, spec: sp.spec, lots: own.lots, count, lossPercent: own.loss, config: cfg }) : null;
            let size = plan || engine.sizeOrder({ decision: d, account, spec: sp.spec, risk: { riskPercent: risk }, config: cfg });
            if (!plan && !size.ok && risk < riskPercent && size.blockedBy[0] === 'min_lot_too_risky') { const least = engine.sizeOrder({ decision: d, account, spec: { ...sp.spec, maxLot: sp.spec.minLot }, risk: { riskPercent }, config: cfg }); if (least.ok) size = least; }   // a small account: the smallest lot, if the user's own setting allows it
            if (!size.ok && small && size.blockedBy[0] === 'min_lot_too_risky') size = engine.sizeOrder({ decision: d, account, spec: sp.spec, risk: { riskPercent, smallest: free ? FREE_SMALL : SMALL.perTrade, free }, config: cfg });
            const skipped = (codes) => { st.decisions[sym].decision = 'wait'; st.decisions[sym].blockedBy = codes; };
            if (!size.ok) { skipped(size.blockedBy); await activity(uid, 'info', 'no_size', sym, `${sym}: a ${d.side} signal was skipped. ${(size.reasons || [])[0] || size.blockedBy[0]}.`, { dedupeMs: 60 * MIN, once: true }); continue; }
            const ask = () => engine.riskGate({ account, dayStart: st.dayStart, lockState: st.lockState, openPositions: live, candidate: { symbol: sym, side: d.side, riskAmount: size.riskAmount }, specs: { ...specs }, config: cfg, now: t, free });
            let gate = ask();
            // Only the total open risk is in the way: take the trade smaller, so that a high risk setting does not mean one trade at a time.
            if (!plan && !gate.allowed && gate.blockedBy.length === 1 && gate.blockedBy[0] === 'max_open_risk' && gate.roomPercent >= 0.25) {
              const smaller = engine.sizeOrder({ decision: d, account, spec: sp.spec, risk: { riskPercent: Math.min(risk, gate.roomPercent) }, config: cfg });
              if (smaller.ok) { size = smaller; gate = ask(); }
            }
            st.lockState = gate.lockState;
            if (!gate.allowed) {
              skipped(gate.blockedBy);
              if (gate.locked) await activity(uid, 'warn', 'daily_lock', null, `Daily loss limit reached${isNum(gate.lossPercent) ? ' (' + gate.lossPercent.toFixed(2) + ' percent)' : ''}. The bot opens no new trades until tomorrow (UTC). Trades already open keep their stop-loss and take-profit.`, { dedupeMs: 6 * 60 * MIN });
              else await activity(uid, 'info', 'gate_' + gate.blockedBy[0], sym, `${sym}: a ${d.side} signal was skipped. ${gate.reasons[0]}.`, { dedupeMs: 60 * MIN, once: true });
              continue;
            }
            // One signal, one or several trades. All of them open now, none is ever added later; if one is refused, the rest is not sent.
            const parts = plan ? { count: plan.count, lots: plan.lots } : engine.split ? engine.split(size.lots, count, sp.spec) : { count: 1, lots: size.lots };
            if (!free) parts.count = Math.max(1, Math.min(parts.count, cfg.risk.maxOpenTrades - live.length));
            const share = plan ? 1 / plan.count : parts.lots / size.lots; const each = { lots: parts.lots, riskAmount: Number((size.riskAmount * share).toFixed(2)), riskPercent: Number((size.riskPercent * share).toFixed(4)) };
            for (let k = 1; k <= parts.count; k++) {
              const one = { ...d, seconds: own.seconds, wait: own.wait, ...(plan ? { sl: plan.sl } : {}), signalId: k === 1 ? d.signalId : `${d.signalId}#${k}` };
              const sent = await openTrade({ a, uid, sym, brokerSym, d: one, chartSl: d.sl, own: !!plan, part: parts.count > 1 ? `${k} of ${parts.count}` : '', seen: k === 1 && !plan ? seen : { grade: seen.grade }, size: each, spec: sp.spec, t, quiet: bellOf(mode) !== 'all' }); if (!sent) break;
              out.orders += 1; today += 1; status.ordersTotal += 1; live.push({ id: sent.positionId || 'new', symbol: sym, side: d.side, entry: d.entry, sl: one.sl, lots: each.lots, riskAmount: each.riskAmount });
            }
          } catch (e) { if (!st.decisions[sym] || st.decisions[sym].at !== t) st.decisions[sym] = { at: t, decision: 'wait', why: '', blockedBy: ['no_answer'] }; await tradeFailure(a, uid, e, sym, 'analysing ' + sym); mark = t >= boundary + MIN; }   // try again for a minute, then give this candle up
          finally { if (force) out.why = ((st.decisions[sym] || {}).blockedBy || [])[0] || (out.orders ? '' : 'no_answer'); else if (mark) st.lastM15[sym] = lastClosed; else waiting = true; }
        }
      }
      // This candle is fully dealt with (also when the market is closed and there was nothing to look at): idle users are not visited again until the next one.
      if (!waiting && !force && t >= boundary + delay) st.checkedM15 = lastClosed;
      st.updatedAt = new Date(t);
      const { _id, ...rest } = st; await col('botState').updateOne({ userId: uid }, { $set: rest }, { upsert: true });
      if (due.length && t >= boundary + delay && t - (toldLook.get(uid) || 0) >= Math.min(LOOK_EVERY, step)) { toldLook.set(uid, t); try { publish('user:' + uid, 'look', { at: t }); } catch (_) { /* ignore */ } }      // the dashboard shows what was decided for each pair
      return out;
    } finally { locks.delete(uid); }
  }

  // The candles of one pair for one style, up to this moment. Used by the bot itself and by the percentages on the style cards.
  async function view({ a, brokerSym, rules, step, boundary, sp, price, t }) {
    const [tHigh, tSetup, tTrig] = rules.frames; const ms = TF_MS[rules.from]; const edge = Math.floor(boundary / ms) * ms;
    const fine = await fineCandles(a, brokerSym, { tf: rules.from, keep: KEEP[rules.from] }, t); const newest = fine.length ? fine[fine.length - 1].time : 0;
    const higher = await candles(a, brokerSym, tHigh, t); const setup = await candles(a, brokerSym, tSetup, t);
    return { tHigh, tSetup, tTrig, higher, setup, fresh: newest >= edge - ms || t >= edge + (step <= MIN ? 25000 : MIN), trig: rolling(rules.live ? liveCandle(a, brokerSym, fine, price.bid, t) : fine, tTrig, boundary), history: fine.slice(-100).map((c) => (isNum(c.spread) ? c.spread * sp.point : null)).filter((v) => v > 0) };
  }
  // How strong the signal is on every pair in every style, for the style cards. Read-only: nothing is opened, nothing is saved. Remembered for 15 seconds.
  const strengths = new Map();
  function signals(uid) {
    const id = String(uid); const t = now(); const c = strengths.get(id); if (c && t - c.at < (rapid.running(id) ? 90000 : 15000)) return c.p;   // while somebody scalps, the terminal is needed for that
    if (strengths.size > 2000) strengths.clear(); const p = readSignals(id, t).catch((e) => { strengths.delete(id); throw e; }); strengths.set(id, { at: t, p }); return p;
  }
  async function readSignals(uid, t) {
    const a = await col('brokerAccounts').findOne({ userId: uid }); const s = await getSettings(); if (!a || a.status !== 'connected' || !a.connectorAccountId) return { at: t, styles: {} };
    const mapping = a.mapping || {}; const shut = new Set(symbolList(s).filter((x) => x.enabled === false).map((x) => x.name)); const pairs = pairsOn(a).filter((x) => mapping[x] && mapping[x].status === 'mapped' && !shut.has(x));
    const info = a.info || {}; const free = freeOn(a.botSettings || {}, null, info.accountType || null); const base = configFor(s.engineConfig, pairs); const newsEvents = calendar.eventsForEngine(s.news); const styles = Object.fromEntries(modesOn(s).map((m) => [m, []]));
    for (const sym of pairs) {
      const none = (why) => { for (const m of Object.keys(styles)) styles[m].push({ symbol: sym, side: null, percent: 0, why }); };
      if (marketClosed(sym, t)) { none('weekend'); continue; } if (calendar.check(sym, t, s.news).blocked) { none('news_pause'); continue; }
      try {
        const brokerSym = mapping[sym].broker; const price = await connector.getPrice(a.connectorAccountId, brokerSym); const sp = await specFor(a, info, sym, brokerSym, price, t); if (sp.problem) { none('pair_problem'); continue; }
        for (const m of Object.keys(styles)) {
          const rules = engine.profileOf(m); const step = stepOf(m); const v = await view({ a, brokerSym, rules, step, boundary: Math.floor(t / step) * step, sp, price, t });
          const d = engine.analyzeSymbol({ symbol: sym, spec: sp.spec, candles: { [v.tHigh]: v.higher, [v.tSetup]: v.setup, [v.tTrig]: v.trig }, now: t, spread: price.ask - price.bid, spreadHistory: v.history, config: engine.modeConfig(base, m), mode: m, newsEvents, free });
          styles[m].push({ symbol: sym, side: d.lean || null, percent: d.strength || 0, why: d.decision === 'enter' ? '' : d.blockedBy[0] || '' }); await new Promise((r) => setImmediate(r));   // other people's requests go first
        }
      } catch (e) { const have = new Set(Object.keys(styles).filter((m) => styles[m].some((x) => x.symbol === sym))); for (const m of Object.keys(styles)) if (!have.has(m)) styles[m].push({ symbol: sym, side: null, percent: 0, why: 'no_answer' }); }
    }
    for (const l of Object.values(styles)) l.sort((x, y) => y.percent - x.percent); return { at: t, styles };
  }
  // One pass right now for one person: after they started the bot or saved settings (again), or to trade one pair at once (force).
  async function visit(uid, opts = {}) {
    const id = String(uid); const s = await getSettings(); if (!s.runnerEnabled) return { orders: 0, skipped: 'off', why: 'engine_off' };
    for (let i = 0; i < 40; i++) {
      const a = await col('brokerAccounts').findOne({ userId: id }); if (!a || !a.botRunning) return { orders: 0, skipped: 'stopped', why: 'stopped' }; if (a.status !== 'connected') return { orders: 0, skipped: 'link', why: 'no_answer' };
      if (rapid.on(a, s)) { if (timer) rapid.loop(id); return { orders: 0, skipped: 'rapid', why: 'rapid' }; }
      wanted.add(id); let r; try { r = await cycle(a, s, now(), opts); } finally { if (!r || r.skipped !== 'busy') wanted.delete(id); } if (r.skipped !== 'busy') return r; await new Promise((ok) => setTimeout(ok, 250));
    }
    wanted.delete(id); return { orders: 0, skipped: 'busy', why: 'busy' };
  }

  // The facts about a signal (kept with the trade, so that the nightly study can learn from its result) and what the record says about such trades.
  // Nothing in here may stop trading: if something goes wrong there is simply no opinion.
  async function secondOpinion({ a, s, sym, spec, d, mode, cfg, t, spread, candles: seen, mapping, todo }) {
    if (!learner) return { skip: false, grade: null };
    try {
      const tf = marketTf(mode); const others = {}; for (const x of todo) { const c = mapping[x] && cache.get(`${a.connectorAccountId}|${mapping[x].broker}|${tf}`); if (c) others[x] = c.list.filter((k) => !k.forming); }
      const facts = describe({ symbol: sym, spec, decision: d, candles: Object.fromEntries(Object.entries(seen).map(([k, l]) => [k, l.filter((c) => !c.forming)])), now: t, spread, config: cfg, market: { timeframe: tf, candles: others } });
      return { ...(await learner.judge(mode, facts, s)), facts };
    } catch (e) { try { log.warn('[runner] no second opinion: ' + (e && e.message)); } catch (_) { /* ignore */ } return { skip: false, grade: null }; }
  }

  // Writes the record FIRST, then sends the order. A lost answer is resolved by the client id on the next pass, never by sending again.
  // Strategies that kept losing on this pair lately are left out for a while (form.js); the others go on.
  const resting_ = createForm({ col, now }); const nameOfStrategy = (k) => (((engine.STRATEGIES || []).find((x) => x.id === k)) || {}).name || (k === 'early' ? 'Early entry' : k);
  async function inForm(a, uid, mode, sym, config) {
    let tired = []; try { tired = await resting_(uid, acctKey(a), mode, sym); } catch (e) { try { log.warn('[runner] recent results not read: ' + (e && e.message)); } catch (_) { /* ignore */ } } if (!tired.length) return { config, tired };
    for (const k of tired) await activity(uid, 'info', 'resting_' + k, sym, `${sym}: ${nameOfStrategy(k)} kept losing lately, so the bot uses its other strategies there for a while.`, { dedupeMs: 60 * MIN, once: true });
    const off = Object.fromEntries(tired.filter((k) => (engine.STRATEGIES || []).some((x) => x.id === k)).map((k) => [k, false])); return { config: { ...config, strategies: { ...(config.strategies || {}), ...off } }, tired };
  }
  async function openTrade({ a, uid, sym, brokerSym, d, chartSl = d.sl, own = false, part = '', seen = {}, size, spec, t, quiet = false }) {
    const key = `${uid}|${d.signalId}`; if (inflight.has(key)) return null; inflight.add(key);
    try {
      if (await col('botTrades').findOne({ userId: uid, signalId: d.signalId })) return null;
      const clientId = 'pp' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 22);
      const rec = { userId: uid, signalId: d.signalId, clientId, symbol: sym, brokerSymbol: brokerSym, side: d.side, lots: size.lots, entry: d.entry, sl: d.sl, initialSl: chartSl, ...(own ? { ownLots: true, firstSl: d.sl } : {}), ...(d.seconds ? { seconds: d.seconds } : {}), ...(d.wait === false ? { wait: false } : {}), ...(d.early ? { early: true } : {}), ...(isNum(d.strength) ? { strength: d.strength } : {}), tp: d.tp, riskAmount: size.riskAmount, riskPercent: size.riskPercent, acct: acctKey(a), status: 'pending', createdAt: new Date(t), openedAt: t, strategy: d.strategy, mode: d.mode, confluence: `${d.confluence.passed} of ${d.confluence.required}`, reasons: (d.reasons || []).slice(0, 4), ...(seen.facts ? { facts: seen.facts } : {}), ...(d.ride ? { ride: true } : {}), ...(d.evidence ? { checks: Object.fromEntries(d.evidence.checks.map((c) => [c.name, c.v])) } : {}), ...(seen.grade || d.evidence ? { grade: seen.grade || (d.evidence.strong ? 'strong' : 'fair') } : {}) };
      try { const r = await col('botTrades').insertOne(rec); rec._id = r && r.insertedId; } catch (e) { if (e && e.code === 11000) return null; throw e; }
      // The user may have pressed Stop (or the plan ended) since this pass began: re-read the switch right before sending, so a stopped bot opens nothing.
      const fresh = await col('brokerAccounts').findOne({ userId: uid });
      if (!fresh || fresh.botRunning !== true) {
        await col('botTrades').updateOne({ userId: uid, signalId: d.signalId }, { $set: { status: 'failed', closedAt: t, closeNote: 'the bot was stopped before the order was sent' } });
        await activity(uid, 'info', 'stopped_before_order', sym, `${sym}: a ${d.side} signal was dropped because the bot was stopped. Nothing was sent.`, { dedupeMs: 0 });
        return null;
      }
      let res;
      try {
        res = await connector.placeOrder(a.connectorAccountId, { symbol: brokerSym, side: d.side, volume: size.lots, stopLoss: d.sl, takeProfit: d.tp, clientId, comment: 'PipPilot' });
      } catch (e) {
        const definite = saidNo(e);   // the broker ANSWERED and said no, versus a timeout where the order may have gone through
        if (definite) {
          await col('botTrades').updateOne({ userId: uid, signalId: d.signalId }, { $set: { status: 'failed', closedAt: t, closeNote: String(e.message || '').slice(0, 200), errorCode: classify(e).code } });
          await tradeFailure(a, uid, e, sym, 'sending the order');
        } else {
          await activity(uid, 'warn', 'order_unconfirmed', sym, `${sym}: the ${d.side} order was sent but the answer was lost. It will be checked at your broker before anything else is done.`, { dedupeMs: 0 });
          status.errorsTotal += 1;
        }
        return null;
      }
      await col('botTrades').updateOne({ userId: uid, signalId: d.signalId }, { $set: { status: 'open', orderId: res.orderId, positionId: String(res.positionId || res.orderId || ''), openedAt: t } });
      const plan = (engine.STRATEGIES || []).find((x) => x.id === d.strategy); const why = `${plan ? plan.name + ' strategy. ' : ''}${(d.reasons || []).slice(0, 1).join(' ')}`;
      await activity(uid, 'trade', 'opened', sym, `Opened ${d.side.toUpperCase()} ${sym}${part ? ` (${part})` : ''}: ${size.lots} lots, stop-loss ${fmt(d.sl, spec.digits)}, take-profit ${fmt(d.tp, spec.digits)}, risk ${size.riskAmount.toFixed(2)} ${spec.accountCurrency || ''} (${size.riskPercent} percent). ${why}`.trim(), { dedupeMs: 0 });
      try { publish('user:' + uid, 'trade', publicTrade({ ...rec, status: 'open', openedAt: t })); } catch (_) { /* ignore */ }
      if (!quiet) await tell(uid, { type: 'trade', title: `Trade opened: ${d.side.toUpperCase()} ${sym}`, body: `${size.lots} lots, stop-loss ${fmt(d.sl, spec.digits)}, take-profit ${fmt(d.tp, spec.digits)}, risk ${size.riskAmount.toFixed(2)} ${spec.accountCurrency || ''} (${size.riskPercent} percent).`, data: { tradeId: rec._id ? String(rec._id) : null, symbol: sym, side: d.side, lots: size.lots }, dedupeKey: 'trade_open:' + d.signalId });
      return { positionId: String(res.positionId || res.orderId || '') };
    } finally { inflight.delete(key); }
  }

  // ── trades of users whose bot is OFF ────────────────────────────────────
  // A stopped bot (or one stopped by the emergency button, or a plan that ended) leaves its trades at the broker with their stop-loss and take-profit.
  // They still close one day, and the user's history must show it. This pass is READ-ONLY at the broker (positions + deal history): it changes no
  // order and closes nothing. Once a minute at most.
  async function reconcileIdle(skip) {
    const t = now(); if (t - lastReconcileAt < RECONCILE_EVERY) return 0; lastReconcileAt = t;
    const live_ = await col('botTrades').find({ status: { $in: ['pending', 'open'] } }).limit(5000).toArray();
    const unsettled = await col('botTrades').find({ status: 'closed', profit: null, closedAt: { $gt: t - RETRY_WINDOW_MS } }).limit(5000).toArray();
    const uids = [...new Set([...live_, ...unsettled].map((x) => String(x.userId)))].filter((u) => !skip.has(u)).slice(0, 200);
    let n = 0;
    for (const uid of uids) {
      if (locks.has(uid)) continue;
      locks.add(uid);
      try {
        const a = await col('brokerAccounts').findOne({ userId: uid });
        if (!a || a.status !== 'connected' || !a.connectorAccountId) continue;
        const trades = live_.filter((x) => String(x.userId) === uid);
        if (trades.length) {
          const positions = await connector.getPositions(a.connectorAccountId);
          await syncPending(uid, trades, positions, t);
          for (const tr of trades) if (tr.status === 'open' && !positions.some((p) => String(p.id) === String(tr.positionId))) await markVanished(uid, tr, t);
        }
        await settleResults(a, uid, t); n += 1;
      } catch (e) { try { log.warn(`[runner] checking the trades of a stopped bot failed: ${(e && e.code) || (e && e.message)}`); } catch (_) { /* ignore */ } }
      finally { locks.delete(uid); }
    }
    return n;
  }

  // ── the clock ───────────────────────────────────────────────────────────
  // paced: the clock ticks every few seconds for the quickest mode; users of the calmer modes with open trades are still visited every 20 seconds only.
  async function tick({ paced = false } = {}) {
    if (ticking) return { skipped: 'busy' }; ticking = true; const t0 = now();
    try {
      const s = await getSettings(); status.enabled = !!s.runnerEnabled; status.lastTickAt = t0;
      const fastOnes = await rapid.users(s.runnerEnabled ? await col('brokerAccounts').find({ botRunning: true, status: 'connected' }).limit(3000).toArray() : [], s); if (timer) for (const u of fastOnes) rapid.loop(u);   // each has a loop of its own; also when the bot or the engine was just stopped, to close what is open
      if (!s.runnerEnabled) { status.usersLastTick = 0; await reconcileIdle(new Set()); return { skipped: 'off' }; }
      const accts = await col('brokerAccounts').find({ botRunning: true, status: 'connected' }).limit(3000).toArray();
      if (!accts.length) { status.usersLastTick = 0; await reconcileIdle(new Set()); return { users: 0 }; }
      const ids = accts.map((x) => String(x.userId));
      const open = new Set((await col('botTrades').find({ userId: { $in: ids }, status: { $in: ['pending', 'open'] } }).toArray()).map((x) => x.userId));
      // a trade that closed but whose result is still being looked up also needs a visit (up to 30 minutes)
      for (const x of await col('botTrades').find({ userId: { $in: ids }, status: 'closed', profit: null, closedAt: { $gt: t0 - RETRY_WINDOW_MS } }).toArray()) open.add(x.userId);
      const states = new Map((await col('botState').find({ userId: { $in: ids } }).toArray()).map((x) => [x.userId, x]));
      const often = (x, mode, step) => { const m = engine.profileOf ? engine.profileOf(mode) : null; const sec = ownOf(x.botSettings, mode, true).seconds || (m && m.over.manage.maxSeconds) || 0; return sec > 0 && sec <= FAST ? 0 : Math.min(watchMs, step) - 1000; };
      // Users with open trades are visited every pass; the others only when a new candle has closed since their last full pass.
      const todo = accts.filter((x) => { const uid = String(x.userId); if (rapid.running(uid)) return false; const mode = modeOf(x.botSettings, s); const step = stepOf(mode); if (open.has(uid) && (!paced || t0 - (visited.get(uid) || 0) >= often(x, mode, step))) return true; const p = engine.profileOf ? engine.profileOf(mode) : null; const st = states.get(uid); const boundary = Math.floor(t0 / step) * step; return t0 >= boundary + (p && p.live ? 0 : entryDelayMs) && (!st || (st.checkedM15 || 0) < boundary - step); });
      if (visited.size > 5000) visited.clear(); for (const x of todo) visited.set(String(x.userId), t0);
      status.usersLastTick = todo.length;
      let i = 0; const worker = async () => { while (i < todo.length) { const a = todo[i++]; try { await cycle(a, s, now()); } catch (e) { await tradeFailure(a, String(a.userId), e, null, 'a pass'); } } };
      await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
      await reconcileIdle(new Set(ids));
      return { users: todo.length };
    } finally { status.lastTickMs = now() - t0; ticking = false; }
  }
  const start = () => { if (timer) return; rapid.start(); timer = setInterval(() => { tick({ paced: true }).catch((e) => { status.errorsTotal += 1; status.lastError = { at: now(), message: String(e && e.message).slice(0, 200) }; console.error('runner tick failed:', e && e.message); }); }, tickMs); if (timer.unref) timer.unref(); };
  const stop = () => { if (timer) clearInterval(timer); timer = null; rapid.stop(); };

  // For the dashboard.
  async function recent_(userId, n = 40) { return (await col('botActivity').find({ userId: String(userId) }).sort({ at: -1 }).limit(n).toArray()).map((x) => ({ at: x.at, level: x.level, code: x.code, symbol: x.symbol, message: x.message })); }
  async function tradesOf(userId, n = 30) { return (await col('botTrades').find({ userId: String(userId), folded: { $exists: false } }).sort({ createdAt: -1 }).limit(n).toArray()).filter((x) => x.status !== 'failed').map(publicTrade); }
  /** What the page shows under "Since you started it": also what was saved before the bot carried on. */
  function sessionMoney(x) {
    const was = x.before || 0; const inMoney = (p) => Number((was + x.base * p / 100).toFixed(2)); const change = Number((was + (x.change || 0)).toFixed(2)); const start = x.base - was;
    return { change, percent: was ? (start > 0 ? Number((100 * change / start).toFixed(2)) : 0) : x.percent || 0, best: inMoney(x.best || 0), floor: isNum(x.floor) ? inMoney(x.floor) : null };
  }
  async function decisionsOf(userId) { const st = await col('botState').findOne({ userId: String(userId) }); return st ? { decisions: st.decisions || {}, lock: st.lockState || null, dayStart: st.dayStart || null, session: st.session ? { at: st.session.since || st.session.at, ...sessionMoney(st.session) } : null, rapid: rapid.view(String(userId)) } : { decisions: {}, lock: null, dayStart: null, session: null, rapid: rapid.view(String(userId)) }; }

  // Which way the Scalping style would trade this pair right now, for the fast loop: its strategies, the admin's switches and the person's percentage all count.
  async function scalpLean({ a, s, sym, brokerSym, from: from_, pairs }) {
    let from = from_; const t = now(); const rules = engine.profileOf('scalp'); const step = stepOf('scalp'); const price = await connector.getPrice(a.connectorAccountId, brokerSym); const sp = await specFor(a, a.info || {}, sym, brokerSym, price, t); if (sp.problem) return { side: null, why: 'pair_problem' };
    const v = await view({ a, brokerSym, rules, step, boundary: Math.floor(t / step) * step, sp, price, t });
    const { config, tired } = await inForm(a, a.userId, 'scalp', sym, engine.modeConfig(configFor(s.engineConfig, pairs), 'scalp')); if (tired.includes('early')) from = Math.max(from, engine.FULL_SIGNAL || 70);
    const d = engine.analyzeSymbol({ symbol: sym, spec: sp.spec, candles: { [v.tHigh]: v.higher, [v.tSetup]: v.setup, [v.tTrig]: v.trig }, now: t, spread: price.ask - price.bid, spreadHistory: v.history, config, mode: 'scalp', newsEvents: calendar.eventsForEngine(s.news), free: true, enterFrom: from });
    await new Promise((r) => setImmediate(r)); const move = R1.minuteMove(v.trig); const wants = d.decision === 'enter' && d.strength >= from; const go = wants && R1.strong(d.condition);
    return { side: go ? d.side : null, by: go ? d.strategy : null, percent: d.strength || 0, move, market: d.condition ? d.condition.name : null, agree: go && d.readings && d.readings.known ? [d.readings.passed, d.readings.known] : null, why: go ? '' : wants ? 'weak_trend' : d.decision === 'enter' ? 'below_percent' : d.blockedBy[0] || 'no_signal' };
  }
  const rapid = createRapid({ lean: rapidLean || scalpLean, guard: (uid) => guards.get(uid) || null, groups: async (pairs) => configFor((await getSettings()).engineConfig, pairs).correlationGroups || [], col, connector, rapid: engine.rapid || require('../engine/rapid'), calendar, getSettings, now, specFor, marketClosed, publish, activity, tradeFailure, locks, wanted, cycle, log, active: async (uid, t) => { let u = null; try { u = await col('users').findOne({ _id: new (ObjectId())(uid) }); } catch (_) { /* no such user */ } return !!u && isActive(u, t); } });
  return { rapid, tick, cycle, visit, signals, start, stop, status: () => ({ ...status }), activityOf: recent_, tradesOf, decisionsOf, setNotifier, logActivity: activity, settleResults, reconcileIdle, _cache: cache, _specCache: specCache };
}
module.exports = { createRunner, marketClosed };
