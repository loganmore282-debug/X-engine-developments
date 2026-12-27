// The strategy runner: the part that actually trades for each user.
//
//   every few seconds -> for each user whose bot is ON and whose plan is active:
//     read the account and its open positions from the broker (through the connector)
//     look after the trades the bot opened (break-even, trailing stop, optional partial, time stop) with the ENGINE's manageOpenTrade
//     when a new M15 candle has closed: for each of the user's pairs ask the ENGINE (analyzeSymbol), size the trade (sizeOrder),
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
const { classify } = require('./broker-errors');
const { isActive } = require('./subscription-sweep');
const { enabledSymbols } = require('./symbols');
const live = require('./live');

const MIN = 60000; const M15 = 15 * MIN;
const TF_MS = { M15: M15, H1: 60 * MIN, H4: 240 * MIN };
const LIMITS = { H4: 300, H1: 400, M15: 400 };
const SPEC_TTL = 60 * MIN;
const PENDING_GIVE_UP = 10 * MIN;

const day = (t) => new Date(t).toISOString().slice(0, 10);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// Forex, metals and indices are closed from Friday 22:00 to Sunday 21:00 UTC; crypto is not. (The engine has its own weekend filter; this only saves calls.)
function marketClosed(sym, t) {
  if (/^(BTC|ETH)/.test(sym)) return false;
  const d = new Date(t); const w = d.getUTCDay(); const h = d.getUTCHours();
  return w === 6 || (w === 5 && h >= 22) || (w === 0 && h < 21);
}
const floorStep = (v, step) => Math.floor(v / step + 1e-9) * step;
const fmt = (v, digits) => (isNum(v) ? Number(v).toFixed(Math.min(Math.max(digits == null ? 5 : digits, 0), 8)) : '?');

function createRunner({ getDb, connector, engine, calendar, link, getSettings, publish = live.publish, now = () => Date.now(), log = console, tickMs = 20000, concurrency = 4, entryDelayMs = 5000 }) {
  const col = (n) => getDb().collection(n);
  const locks = new Set();          // one cycle at a time per user
  const inflight = new Set();       // signals being sent right now
  const cache = new Map();          // candles per account+symbol+timeframe
  const specCache = new Map();      // static symbol facts per account+symbol
  const recent = new Map();         // activity de-duplication
  const status = { enabled: false, lastTickAt: null, lastTickMs: null, usersLastTick: 0, ordersTotal: 0, errorsTotal: 0, lastError: null, running: false };
  let ticking = false;
  const ObjectId = () => require('mongodb').ObjectId;

  // ── the user's activity feed ────────────────────────────────────────────
  async function activity(uid, level, code, symbol, message, { dedupeMs = 10 * MIN, data } = {}) {
    const t = now(); const k = `${uid}|${code}|${symbol || ''}|${message}`;
    if (recent.has(k) && t - recent.get(k) < dedupeMs) return;
    recent.set(k, t); if (recent.size > 5000) recent.delete(recent.keys().next().value);
    const doc = { userId: String(uid), at: new Date(t), level, code, symbol: symbol || null, message, ...(data ? { data } : {}) };
    try { await col('botActivity').insertOne(doc); } catch (_) { /* the feed is a convenience: never let it stop trading */ }
    try { publish('user:' + uid, 'activity', { at: doc.at, level, code, symbol: doc.symbol, message }); } catch (_) { /* ignore */ }
  }
  const publicTrade = (r) => ({ id: String(r._id || ''), symbol: r.symbol, side: r.side, lots: r.lots, entry: r.entry, sl: r.sl, tp: r.tp, status: r.status, openedAt: r.openedAt || null, closedAt: r.closedAt || null, closeNote: r.closeNote || '', reasons: r.reasons || [], strategy: r.strategy || '', confluence: r.confluence || '' });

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
  const lastClosedOpenOf = (a, brokerSym, tf) => { const c = cache.get(`${a.connectorAccountId}|${brokerSym}|${tf}`); return c ? c.lastClosedOpen : 0; };

  // The engine needs the broker's own numbers. tickValue comes from the LIVE price (it moves with exchange rates) and is the value for a LOSING trade,
  // the cautious one. If it is not there, there is no trade: guessing a tick value would mis-size the order.
  async function specFor(a, info, sym, brokerSym, price, t) {
    const key = `${a.connectorAccountId}|${brokerSym}`; let c = specCache.get(key);
    if (!c || t - c.at > SPEC_TTL) { c = { at: t, s: await connector.getSymbolSpec(a.connectorAccountId, brokerSym) }; specCache.set(key, c); if (specCache.size > 3000) specCache.delete(specCache.keys().next().value); }
    const s = c.s;
    if (s.tradeMode && s.tradeMode !== 'SYMBOL_TRADE_MODE_FULL') return { problem: `your broker only allows ${String(s.tradeMode).replace('SYMBOL_TRADE_MODE_', '').toLowerCase()} on ${brokerSym}` };
    const tickValue = isNum(price.lossTickValue) && price.lossTickValue > 0 ? price.lossTickValue : isNum(price.profitTickValue) && price.profitTickValue > 0 ? price.profitTickValue : null;
    if (!tickValue) return { problem: `the broker did not give a tick value for ${brokerSym}, so a safe trade size cannot be worked out` };
    if (![s.digits, s.tickSize, s.contractSize, s.minVolume, s.maxVolume, s.volumeStep].every(isNum)) return { problem: `the broker's details for ${brokerSym} are incomplete` };
    const point = isNum(s.point) ? s.point : s.tickSize;
    const nc = calendar.check(sym, t, undefined);   // only for the currency list; the real check is done with the admin's settings
    const spec = { digits: s.digits, tickSize: s.tickSize, tickValue, contractSize: s.contractSize, minLot: s.minVolume, maxLot: s.maxVolume, lotStep: s.volumeStep, accountCurrency: info.currency, leverage: info.leverage, currencies: nc.currencies };
    if (isNum(s.stopsLevel) && s.stopsLevel > 0) spec.minStopDistance = s.stopsLevel * point;
    return { spec, point };
  }

  // ── looking after the trades the bot opened ─────────────────────────────
  async function manageTrades({ a, s, uid, trades, positions, info, st, t, symbolsByBroker }) {
    const byId = new Map(positions.map((p) => [String(p.id), p]));
    const newsEvents = calendar.eventsForEngine(s.news);
    for (const tr of trades) {
      if (tr.status !== 'open') continue;
      const p = byId.get(String(tr.positionId));
      if (!p) { await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'closed', closedAt: t, closeNote: tr.closeNote || 'closed at your broker (stop-loss, take-profit or by hand)' } }); await activity(uid, 'trade', 'closed', tr.symbol, `The ${tr.side} trade on ${tr.symbol} is closed.`, { dedupeMs: 0 }); tr.status = 'closed'; try { publish('user:' + uid, 'trade', publicTrade({ ...tr, status: 'closed', closedAt: t })); } catch (_) { /* ignore */ } continue; }
      try {
        const price = await connector.getPrice(a.connectorAccountId, tr.brokerSymbol);
        const sp = await specFor(a, info, tr.symbol, tr.brokerSymbol, price, t); if (sp.problem) continue;
        const m15 = await candles(a, tr.brokerSymbol, 'M15', t);
        const position = { id: String(p.id), symbol: tr.symbol, side: p.side, entry: p.openPrice, sl: p.stopLoss, initialSl: tr.initialSl, lots: p.volume, openedAt: tr.openedAt, partialDone: !!tr.partialDone };
        const actions = engine.manageOpenTrade({ position, candles: m15, timeframe: 'M15', config: s.engineConfig || undefined, now: t, spread: price.ask - price.bid, price: { bid: price.bid, ask: price.ask }, spec: sp.spec, newsEvents });
        for (const act of actions) {
          if (act.type === 'moveStop') {
            const better = p.side === 'buy' ? act.sl > p.stopLoss : act.sl < p.stopLoss;
            if (!better || !isNum(act.sl) || !(act.sl > 0)) continue;   // the runner NEVER loosens a stop, whatever it is told
            await connector.modifyPosition(a.connectorAccountId, p.id, { stopLoss: act.sl, takeProfit: p.takeProfit || undefined });
            await col('botTrades').updateOne({ _id: tr._id }, { $set: { sl: act.sl } }); tr.sl = act.sl; p.stopLoss = act.sl;
            await activity(uid, 'trade', 'stop_moved', tr.symbol, `${tr.symbol}: stop-loss moved to ${fmt(act.sl, sp.spec.digits)} (${act.reason || act.code}).`, { dedupeMs: 0 });
          } else if (act.type === 'close') {
            await connector.closePosition(a.connectorAccountId, p.id);
            await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'closed', closedAt: t, closeNote: act.reason || act.code } }); tr.status = 'closed';
            await activity(uid, 'trade', 'closed_by_bot', tr.symbol, `${tr.symbol}: trade closed (${act.reason || act.code}).`, { dedupeMs: 0 });
            try { publish('user:' + uid, 'trade', publicTrade({ ...tr, status: 'closed', closedAt: t })); } catch (_) { /* ignore */ }
            break;
          } else if (act.type === 'partial') {
            if (tr.partialDone) continue;   // once only, whatever the engine says
            const vol = Number(floorStep(p.volume * act.fraction, sp.spec.lotStep).toFixed(8));
            if (vol >= sp.spec.minLot && p.volume - vol >= sp.spec.minLot - 1e-9) {
              await connector.closePartial(a.connectorAccountId, p.id, vol);
              await col('botTrades').updateOne({ _id: tr._id }, { $set: { partialDone: true } }); tr.partialDone = true;
              await activity(uid, 'trade', 'partial', tr.symbol, `${tr.symbol}: closed ${vol} lots to bank part of the profit (${act.reason || act.code}).`, { dedupeMs: 0 });
            } else { await col('botTrades').updateOne({ _id: tr._id }, { $set: { partialDone: true } }); tr.partialDone = true; }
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
  async function cycle(a, s, t) {
    const uid = String(a.userId); const out = { orders: 0, analysed: 0, skipped: null };
    if (locks.has(uid)) { out.skipped = 'busy'; return out; }
    locks.add(uid);
    try {
      let user = null; try { user = await col('users').findOne({ _id: new (ObjectId())(uid) }); } catch (_) { user = null; }
      if (!user || !isActive(user, t)) { out.skipped = 'plan'; return out; }
      if (((a.info && a.info.accountType) || null) !== 'demo' && !s.runnerAllowReal) { await link.setBotNote(uid, 'Trading on real accounts is not open yet. The bot only trades demo accounts for now.'); out.skipped = 'real_off'; return out; }
      await link.setBotNote(uid, '');

      const id = a.connectorAccountId;
      const info = await connector.getAccountInfo(id); const positions = await connector.getPositions(id);
      const st = (await col('botState').findOne({ userId: uid })) || { userId: uid };
      st.lastM15 = st.lastM15 || {}; st.decisions = st.decisions || {};
      if (!st.dayStart || st.dayStart.day !== day(t)) { st.dayStart = { day: day(t), balance: info.balance, equity: info.equity }; st.lockState = null; }
      // Fresh figures for the dashboard (at most every 15 s, only when they changed).
      if (!st.infoAt || t - st.infoAt > 15000) { const prev = a.info || {}; if (prev.balance !== info.balance || prev.equity !== info.equity) { try { await link.updateInfo(uid, info); } catch (_) { /* ignore */ } } st.infoAt = t; }

      const mapping = a.mapping || {}; const symbolsByBroker = {}; for (const [k, m] of Object.entries(mapping)) if (m.status === 'mapped' && m.broker) symbolsByBroker[m.broker] = k;
      const enabled = enabledSymbols(s).map((x) => String(x.name || x).toUpperCase());
      const bs = a.botSettings || {};
      const chosen = (bs.symbols && bs.symbols.length ? bs.symbols : enabled).filter((x) => enabled.includes(x));
      const todo = chosen.filter((x) => mapping[x] && mapping[x].status === 'mapped');
      const riskPercent = Math.min(isNum(bs.riskPercent) ? bs.riskPercent : (s.riskDefaults || {}).riskPercent || 0.5, s.riskMaxPercent == null ? 1 : s.riskMaxPercent);
      const mode = bs.mode || s.engineMode || 'auto';
      const cfg = s.engineConfig || undefined;

      // 1. our trades: find the ones whose order answer was lost, and the ones that have closed
      const trades = await col('botTrades').find({ userId: uid, status: { $in: ['pending', 'open'] } }).toArray();
      const byClient = new Map(positions.filter((p) => p.clientId).map((p) => [p.clientId, p]));
      for (const tr of trades) {
        if (tr.status !== 'pending') continue;
        const p = byClient.get(tr.clientId);
        if (p) { tr.status = 'open'; tr.positionId = String(p.id); await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'open', positionId: String(p.id), entry: p.openPrice } }); await activity(uid, 'trade', 'confirmed', tr.symbol, `${tr.symbol}: the ${tr.side} order was confirmed at your broker.`, { dedupeMs: 0 }); }
        else if (t - (tr.openedAt || t) > PENDING_GIVE_UP) { tr.status = 'failed'; await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'failed', closedAt: t, closeNote: 'the broker never confirmed this order' } }); await activity(uid, 'warn', 'unconfirmed', tr.symbol, `${tr.symbol}: the order could not be confirmed and was dropped. Nothing is open for it.`, { dedupeMs: 0 }); }
      }
      // keep our record of the real fill price (R is measured from it)
      for (const tr of trades) if (tr.status === 'open') { const p = positions.find((x) => String(x.id) === String(tr.positionId)); if (p && isNum(p.openPrice) && p.openPrice !== tr.entry) { tr.entry = p.openPrice; await col('botTrades').updateOne({ _id: tr._id }, { $set: { entry: p.openPrice } }); } }

      // 2. look after them
      await manageTrades({ a, s, uid, trades, positions, info, st, t, symbolsByBroker });

      // 3. new trades, once per closed M15 candle
      const boundary = Math.floor(t / M15) * M15; const lastClosed = boundary - M15;
      const due = todo.filter((x) => !marketClosed(x, t) && (st.lastM15[x] || 0) < lastClosed);
      let waiting = false;   // true while some pair still waits for the broker to deliver the newest candle
      if (due.length && t >= boundary + entryDelayMs) {
        const live = positions.map((p) => ({ id: String(p.id), symbol: symbolsByBroker[p.symbol] || p.symbol, side: p.side, entry: p.openPrice, sl: p.stopLoss, lots: p.volume, riskAmount: (trades.find((x) => String(x.positionId) === String(p.id)) || {}).riskAmount }));
        const account = { balance: info.balance, equity: info.equity, freeMargin: info.freeMargin, currency: info.currency, leverage: info.leverage, floatingPnl: positions.reduce((n, p) => n + (isNum(p.profit) ? p.profit : 0), 0) };
        const specs = {}; const newsEvents = calendar.eventsForEngine(s.news);
        for (const sym of due) {
          const brokerSym = mapping[sym].broker; let mark = true;
          try {
            const nc = calendar.check(sym, t, s.news);
            if (nc.blocked) {
              const ev = nc.event ? ` ${nc.event.currency} ${nc.event.title}${nc.minutesUntil >= 0 ? ' in ' + nc.minutesUntil : ', ' + Math.abs(nc.minutesUntil) + ' minutes ago,'} min.` : '';
              await activity(uid, 'warn', 'news_pause', sym, `Paused due to High-Impact News: ${sym}.${ev}${nc.resumesAt ? ' New trades resume at ' + new Date(nc.resumesAt).toISOString().slice(11, 16) + ' UTC.' : ''}${nc.event ? '' : ' ' + nc.reason}`, { dedupeMs: 45 * MIN });
              continue;
            }
            const price = await connector.getPrice(id, brokerSym);
            const sp = await specFor(a, info, sym, brokerSym, price, t);
            if (sp.problem) { await activity(uid, 'warn', 'skip_symbol', sym, `${sym} is skipped: ${sp.problem}.`, { dedupeMs: 6 * 60 * MIN }); continue; }
            specs[sym] = sp.spec;
            const [h4, h1, m15] = [await candles(a, brokerSym, 'H4', t), await candles(a, brokerSym, 'H1', t), await candles(a, brokerSym, 'M15', t)];
            if (lastClosedOpenOf(a, brokerSym, 'M15') < lastClosed && t < boundary + MIN) { mark = false; continue; }   // the broker has not sent the newest candle yet: look again shortly
            const history = m15.slice(-100).map((c) => (isNum(c.spread) ? c.spread * sp.point : null)).filter((v) => v > 0);
            out.analysed += 1;
            const d = engine.analyzeSymbol({ symbol: sym, spec: sp.spec, candles: { H4: h4, H1: h1, M15: m15 }, now: t, spread: price.ask - price.bid, spreadHistory: history, config: cfg, mode, newsEvents });
            st.decisions[sym] = { at: t, decision: d.decision, regime: d.regime && d.regime.state, why: (d.reasons || [])[0] || '', blockedBy: d.blockedBy || [] };
            if (d.decision !== 'enter') continue;

            const size = engine.sizeOrder({ decision: d, account, spec: sp.spec, risk: { riskPercent }, config: cfg });
            if (!size.ok) { await activity(uid, 'info', 'no_size', sym, `${sym}: a ${d.side} signal was skipped. ${(size.reasons || [])[0] || size.blockedBy[0]}.`, { dedupeMs: 30 * MIN }); continue; }
            const gate = engine.riskGate({ account, dayStart: st.dayStart, lockState: st.lockState, openPositions: live, candidate: { symbol: sym, side: d.side, riskAmount: size.riskAmount }, specs: { ...specs }, config: cfg, now: t });
            st.lockState = gate.lockState;
            if (!gate.allowed) {
              if (gate.locked) await activity(uid, 'warn', 'daily_lock', null, `Daily loss limit reached${isNum(gate.lossPercent) ? ' (' + gate.lossPercent.toFixed(2) + ' percent)' : ''}. The bot opens no new trades until tomorrow (UTC). Trades already open keep their stop-loss and take-profit.`, { dedupeMs: 6 * 60 * MIN });
              else await activity(uid, 'info', 'gate_' + gate.blockedBy[0], sym, `${sym}: a ${d.side} signal was skipped. ${gate.reasons[0]}.`, { dedupeMs: 30 * MIN });
              continue;
            }
            const sent = await openTrade({ a, uid, sym, brokerSym, d, size, spec: sp.spec, t });
            if (sent) { out.orders += 1; status.ordersTotal += 1; live.push({ id: sent.positionId || 'new', symbol: sym, side: d.side, entry: d.entry, sl: d.sl, lots: size.lots, riskAmount: size.riskAmount }); }
          } catch (e) { await tradeFailure(a, uid, e, sym, 'analysing ' + sym); mark = t >= boundary + MIN; }   // try again for a minute, then give this candle up
          finally { if (mark) st.lastM15[sym] = lastClosed; else waiting = true; }
        }
      }
      // This candle is fully dealt with (also when the market is closed and there was nothing to look at): idle users are not visited again until the next one.
      if (!waiting && t >= boundary + entryDelayMs) st.checkedM15 = lastClosed;
      st.updatedAt = new Date(t);
      const { _id, ...rest } = st; await col('botState').updateOne({ userId: uid }, { $set: rest }, { upsert: true });
      return out;
    } finally { locks.delete(uid); }
  }

  // Writes the record FIRST, then sends the order. A lost answer is resolved by the client id on the next pass, never by sending again.
  async function openTrade({ a, uid, sym, brokerSym, d, size, spec, t }) {
    const key = `${uid}|${d.signalId}`; if (inflight.has(key)) return null; inflight.add(key);
    try {
      if (await col('botTrades').findOne({ userId: uid, signalId: d.signalId })) return null;
      const clientId = 'pp' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 22);
      const rec = { userId: uid, signalId: d.signalId, clientId, symbol: sym, brokerSymbol: brokerSym, side: d.side, lots: size.lots, entry: d.entry, sl: d.sl, initialSl: d.sl, tp: d.tp, riskAmount: size.riskAmount, riskPercent: size.riskPercent, status: 'pending', createdAt: new Date(t), openedAt: t, strategy: d.strategy, mode: d.mode, confluence: `${d.confluence.passed} of ${d.confluence.required}`, reasons: (d.reasons || []).slice(0, 4) };
      try { const r = await col('botTrades').insertOne(rec); rec._id = r && r.insertedId; } catch (e) { if (e && e.code === 11000) return null; throw e; }
      let res;
      try {
        res = await connector.placeOrder(a.connectorAccountId, { symbol: brokerSym, side: d.side, volume: size.lots, stopLoss: d.sl, takeProfit: d.tp, clientId, comment: 'PipPilot' });
      } catch (e) {
        const definite = !!e.stringCode || e.status === 400;   // the broker ANSWERED and said no, versus a timeout where the order may have gone through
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
      const why = (d.reasons || []).slice(0, 2).join(' ');
      await activity(uid, 'trade', 'opened', sym, `Opened ${d.side.toUpperCase()} ${sym}: ${size.lots} lots, stop-loss ${fmt(d.sl, spec.digits)}, take-profit ${fmt(d.tp, spec.digits)}, risk ${size.riskAmount.toFixed(2)} ${spec.accountCurrency || ''} (${size.riskPercent} percent). ${why}`.trim(), { dedupeMs: 0 });
      try { publish('user:' + uid, 'trade', publicTrade({ ...rec, status: 'open', openedAt: t })); } catch (_) { /* ignore */ }
      return { positionId: String(res.positionId || res.orderId || '') };
    } finally { inflight.delete(key); }
  }

  // ── the clock ───────────────────────────────────────────────────────────
  async function tick() {
    if (ticking) return { skipped: 'busy' }; ticking = true; const t0 = now();
    try {
      const s = await getSettings(); status.enabled = !!s.runnerEnabled; status.lastTickAt = t0;
      if (!s.runnerEnabled) { status.usersLastTick = 0; return { skipped: 'off' }; }
      const accts = await col('brokerAccounts').find({ botRunning: true, status: 'connected' }).limit(3000).toArray();
      if (!accts.length) { status.usersLastTick = 0; return { users: 0 }; }
      const ids = accts.map((x) => String(x.userId));
      const open = new Set((await col('botTrades').find({ userId: { $in: ids }, status: { $in: ['pending', 'open'] } }).toArray()).map((x) => x.userId));
      const states = new Map((await col('botState').find({ userId: { $in: ids } }).toArray()).map((x) => [x.userId, x]));
      const boundary = Math.floor(t0 / M15) * M15;
      // Users with open trades are visited every pass; the others only when a new M15 candle has closed since their last full pass.
      const todo = accts.filter((x) => { const uid = String(x.userId); if (open.has(uid)) return true; const st = states.get(uid); return t0 >= boundary + entryDelayMs && (!st || (st.checkedM15 || 0) < boundary - M15); });
      status.usersLastTick = todo.length;
      let i = 0; const worker = async () => { while (i < todo.length) { const a = todo[i++]; try { await cycle(a, s, now()); } catch (e) { await tradeFailure(a, String(a.userId), e, null, 'a pass'); } } };
      await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
      return { users: todo.length };
    } finally { status.lastTickMs = now() - t0; ticking = false; }
  }
  let timer = null;
  const start = () => { if (timer) return; timer = setInterval(() => { tick().catch((e) => { status.errorsTotal += 1; status.lastError = { at: now(), message: String(e && e.message).slice(0, 200) }; console.error('runner tick failed:', e && e.message); }); }, tickMs); if (timer.unref) timer.unref(); };
  const stop = () => { if (timer) clearInterval(timer); timer = null; };

  // For the dashboard.
  async function recent_(userId, n = 40) { return (await col('botActivity').find({ userId: String(userId) }).sort({ at: -1 }).limit(n).toArray()).map((x) => ({ at: x.at, level: x.level, code: x.code, symbol: x.symbol, message: x.message })); }
  async function tradesOf(userId, n = 30) { return (await col('botTrades').find({ userId: String(userId) }).sort({ createdAt: -1 }).limit(n).toArray()).filter((x) => x.status !== 'failed').map(publicTrade); }
  async function decisionsOf(userId) { const st = await col('botState').findOne({ userId: String(userId) }); return st ? { decisions: st.decisions || {}, lock: st.lockState || null, dayStart: st.dayStart || null } : { decisions: {}, lock: null, dayStart: null }; }

  return { tick, cycle, start, stop, status: () => ({ ...status }), activityOf: recent_, tradesOf, decisionsOf, _cache: cache, _specCache: specCache };
}
module.exports = { createRunner, marketClosed };
