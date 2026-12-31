// The fast loop for Scalping on a demo without limits (rules: engine/rapid.js). One loop per user, several looks a second: read all prices and open trades in
// one question, close what is due, open what is allowed. Many trades at once, on many pairs, each pair in the direction of its Scalping signal.
// These trades have NO stop-loss and NO take-profit at the broker (the owner's wish). So this loop is the only thing that closes them, and it closes every
// one of them itself when the bot is stopped, another style is chosen, the plan ends or the engine is switched off, also after a restart of the server.
// Needs our own MT5 (connector.pulse) and an account that can hold buys and sells of one pair together; otherwise the usual Scalping runs.
'use strict';
const crypto = require('crypto');
const { classify, saidNo } = require('./broker-errors'); const { modeOf } = require('./modes'); const { isRapid } = require('./small'); const { ownOf } = require('./own-size'); const { symbolList } = require('./symbols'); const { pairsOn, acctKey } = require('./broker-link');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const PAUSE = 200; const PER_STEP = { close: 4, open: 1 }; const SPEC_EVERY = 60000; const LOST_AFTER = 120000; const GONE_AFTER = 3000; const TELL_EVERY = 3000; const KEEP = 2000; const SUM_EVERY = 5 * 60000; const HOUSE = 3000; const HOUSE_LATE = 10000; const SLOW_CLOSE = 2000;

function createRapid({ col, connector, rapid: R, calendar, getSettings, now, specFor, marketClosed, publish, activity, tradeFailure, locks, wanted, cycle, active, lean, log, guard = () => null, groups = async () => [] }) {
  const RULES = R.RAPID; const mem = new Map(); const without = new Map();   // without: accounts where the fast loop cannot work, and since when
  let stopped = false; const sleep = (ms) => new Promise((r) => { const h = setTimeout(r, ms); if (h.unref) h.unref(); });
  const memory = (uid) => { let m = mem.get(uid); if (!m) { m = { trades: null, prices: new Map(), specs: new Map(), asking: new Set(), last: {}, rest: {}, opens: [], why: {}, shut: [], lean: new Map(), thinking: null, toldAt: 0, since: now(), sumAt: 0, seq: 0, running: false }; mem.set(uid, m); } return m; };
  /** Does this account scalp the fast way? */
  function on(a, s) {
    if (!a || !isRapid(a) || modeOf(a.botSettings, s) !== 'scalp') return false;
    const w = without.get(a.connectorAccountId); return !(w && now() - w < 30000);
  }
  const wishes = (a) => { const x = ownOf(a.botSettings, 'scalp', true); const st = (((a.botSettings || {}).styles || {}).scalp) || {}; const set = (v) => (st.rapid && Number.isInteger(v) ? v : RULES.each); return { lots: x.lots, buy: set(st.buys), sell: set(st.sells), from: x.from, holdMs: Math.min(st.rapid && x.seconds ? x.seconds * 1000 : RULES.holdMs, RULES.holdMs) }; };
  const tell = (uid, m = memory(uid), t = now()) => { if (t - m.toldAt < TELL_EVERY) return; m.toldAt = t; try { publish('user:' + uid, 'trade', { rapid: true }); } catch (_) { /* ignore */ } };
  const gone = async (m, tr, set) => { m.lastGone = now(); if (set.status === 'closed') m.shut.push({ k: tr.symbol + tr.side, t: m.lastGone }); m.trades = m.trades.filter((x) => x !== tr); await col('botTrades').updateOne({ _id: tr._id, status: { $in: ['open', 'pending'] } }, { $set: set }); };
  const WORDS = { scalp_win: 'profit taken', scalp_cut: 'price went the wrong way', scalp_time: 'its time was up', scalp_turn: 'the trend turned round', scalp_stop: 'the bot was stopped' };

  // The signal of each pair, read beside the loop: charts can take a while, and closing trades must never wait for them.
  function think(a, s, pairs, m) {
    if (m.thinking) return; const old = pairs.filter((k) => !marketClosed(k, now()) && now() - ((m.lean.get(k) || {}).at || 0) >= RULES.leanMs); if (!old.length) return; const from = wishes(a).from;
    m.thinking = (async () => { for (const k of old) { let r; try { r = await lean({ a, s, sym: k, brokerSym: a.mapping[k].broker, from, pairs }); } catch (_) { r = { side: null, percent: 0, why: 'no_answer' }; } m.lean.set(k, { ...r, at: now() }); } })().catch(() => {}).finally(() => { m.thinking = null; });
  }

  async function step(uid) {
    const s = await getSettings(); const a = await col('brokerAccounts').findOne({ userId: uid }); const m = memory(uid); let t = now();
    if (!m.trades) m.trades = await col('botTrades').find({ userId: uid, rapid: true, status: { $in: ['pending', 'open'] } }).toArray();
    if (!a || !a.connectorAccountId) return 'done';
    if (a.status !== 'connected') return m.trades.length || (a.botRunning && on(a, s)) ? 'wait' : 'done';
    let run = !!s.runnerEnabled && !!a.botRunning && on(a, s);
    if (run && (!m.planAt || t - m.planAt > 30000)) { m.plan = await active(uid, t); m.planAt = t; } if (run && !m.plan) run = false;
    const sweep = m.lastGone && t - m.lastGone < 2 * GONE_AFTER;   // after the last one closed: look a few seconds more whether really nothing of ours is left
    if (!run && !m.trades.length && !sweep) return 'done';
    const id = a.connectorAccountId; const mapping = a.mapping || {}; const shut = new Set(symbolList(s).filter((x) => x.enabled === false).map((x) => x.name));
    const pairs = run ? pairsOn(a).filter((x) => mapping[x] && mapping[x].status === 'mapped' && !shut.has(x)) : [];
    const names = new Map(pairs.map((x) => [x, mapping[x].broker])); for (const tr of m.trades) names.set(tr.symbol, tr.brokerSymbol);
    const asked = now(); let p; try { p = await connector.pulse(id, [...new Set(names.values())]); }
    catch (e) { if (/unknown command|is not a function/.test(String(e && e.message))) { without.set(id, t); return m.trades.length ? 'wait' : 'done'; } throw e; }
    m.lookAt = now(); if (m.lookAt - asked > 5000 && m.lookAt - (m.slowAt || 0) > 60000) { m.slowAt = m.lookAt; try { log.warn(`[rapid] MT5 needed ${Math.round((m.lookAt - asked) / 1000)} s for the prices (${m.trades.length} open)`); } catch (_) { /* ignore */ } }
    { const g = guard(uid); const e = p.info.equity; if (g && isNum(e) && ((isNum(g.low) && e <= g.low) || (isNum(g.high) && e >= g.high))) m.house = true; }   // a limit is reached: do not wait for the next round
    if (p.info.accountType !== 'demo') return m.trades.length ? 'wait' : 'done'; if (p.info.hedging === false && run) { await col('brokerAccounts').updateOne({ userId: uid }, { $set: { 'info.hedging': false } }); await activity(uid, 'warn', 'no_hedging', null, 'Your account cannot hold buys and sells of one pair at the same time, so Scalping runs the usual way.', { dedupeMs: 0 }); run = false; pairs.length = 0; }
    t = now(); for (const [k, b] of names) { const q = p.prices[b]; if (!q) continue; const list = m.prices.get(k) || []; list.push({ t, bid: q[0], ask: q[1] }); while (list.length > 2 && t - list[1].t > RULES.keepMs) list.shift(); m.prices.set(k, list); }

    // 1. our records against what is really open at the broker
    const byId = new Map(p.positions.map((x) => [String(x.id), x])); const byClient = new Map(p.positions.filter((x) => x.clientId).map((x) => [x.clientId, x])); let changed = false;
    for (const tr of [...m.trades]) {
      const pos = byId.get(String(tr.positionId)) || byClient.get(tr.clientId);
      if (pos) { tr.missing = 0; if (tr.status === 'pending' || tr.entry !== pos.openPrice) { Object.assign(tr, { status: 'open', positionId: String(pos.id), entry: pos.openPrice }); await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'open', positionId: tr.positionId, entry: tr.entry } }); } continue; }
      if (tr.status === 'pending') { if (t - tr.openedAt > LOST_AFTER) await gone(m, tr, { status: 'failed', closedAt: t, closeNote: 'the broker never confirmed this order' }); continue; }
      if (!tr.missing) tr.missing = t; if (t - tr.missing < GONE_AFTER && !tr.closing) continue;   // the terminal can be a moment behind with a trade that has just opened
      await gone(m, tr, { status: 'closed', closedAt: t, closeCode: tr.closing || null, closeReason: tr.closing ? 'engine' : 'unknown', closeNote: tr.closing ? WORDS[tr.closing] : 'closed at your broker', closePrice: null, profit: null }); changed = true;
    }

    // A trade of ours that is open at the broker but closed in our records (the terminal listed it late): it has no stop-loss, so it must be looked after again.
    const mine = new Set(m.trades.flatMap((x) => [x.clientId, String(x.positionId)])); const stray = p.positions.filter((x) => String(x.clientId || '').startsWith('pp') && !mine.has(x.clientId) && !mine.has(String(x.id)));
    for (const x of stray) {
      const tr = await col('botTrades').findOne({ userId: uid, clientId: x.clientId }); if (!tr || !tr.rapid || t - (tr.closedAt || 0) < GONE_AFTER) continue;
      Object.assign(tr, { status: 'open', positionId: String(x.id), entry: x.openPrice, closing: null }); await col('botTrades').updateOne({ _id: tr._id }, { $set: { status: 'open', positionId: tr.positionId, entry: tr.entry, closedAt: null, closeCode: null, closeReason: null, profit: null } });
      m.trades.push(tr); names.set(tr.symbol, tr.brokerSymbol);
    }

    // 2. close what is due, winners first
    const info = { ...a.info, ...p.info }; const facts = async (sym) => {
      let c = m.specs.get(sym); if ((!c || t - c.at > SPEC_EVERY) && !m.asking.has(sym)) {
        const old = c; const read = async () => { const b = names.get(sym); try { const price = await connector.getPrice(id, b); const sp = await specFor(a, info, sym, b, price, t); c = { at: now(), spec: sp.problem ? null : sp.spec }; }
        catch (_) { c = { at: t - SPEC_EVERY + 10000, spec: old ? old.spec : null }; }   // no answer about one pair must never keep the open trades from being looked at: again in ten seconds
        m.specs.set(sym, c); m.asking.delete(sym); };
        // Known already: refreshed beside the loop, because a close must not wait for it.
        m.asking.add(sym); if (old && old.spec) read(); else await read(); c = m.specs.get(sym) || c;
      }
      if (!c || !c.spec) return null; const q = R.readPrices(m.prices.get(sym) || [], t, RULES); const n = c.spec.commissionPerLot; return q && { q, spec: c.spec, commission: n > 0 ? n * c.spec.tickSize / c.spec.tickValue : 0 };
    };
    const want = wishes(a); const due = []; let near = false;
    for (const tr of m.trades) {
      if (tr.status !== 'open' || (tr.retryAt || 0) > t) continue; if (!run) { due.push([tr, { code: 'scalp_stop', net: 0 }]); continue; }
      const f = (await facts(tr.symbol)) || (isNum(tr.fee) && R.readPrices(m.prices.get(tr.symbol) || [], t, RULES) ? { q: R.readPrices(m.prices.get(tr.symbol), t, RULES), commission: tr.fee } : null); if (!f || !isNum(tr.entry)) { if (t - tr.openedAt > want.holdMs) due.push([tr, { code: 'scalp_time', net: 0 }]); continue; }
      const j = R.judge({ side: tr.side, entry: tr.entry, openedAt: tr.openedAt, holdMs: want.holdMs, peak: tr.peak }, f.q, f.commission, t, RULES); tr.peak = j.top; if (j.net > 0) near = true;
      { const g = m.lean.get(tr.symbol); if (!j.code && g && g.side && g.side !== tr.side && t - g.at <= RULES.leanOld) j.code = j.net > 0 ? 'scalp_win' : 'scalp_turn'; }   // the signal points the other way now: no buys and sells of one pair side by side
      if (j.code) due.push([tr, j]);
    }
    m.near = near; due.sort((x, y) => y[1].net - x[1].net);
    for (const [tr, j] of due.slice(0, run ? PER_STEP.close : 40)) {
      tr.closing = j.code; const closed = { status: 'closed', closedAt: now(), closeCode: j.code, closeReason: 'engine', closeNote: WORDS[j.code], closePrice: null, profit: null };
      const asked_ = now(); try { await connector.closePosition(id, tr.positionId); await gone(m, tr, closed); changed = true; if (now() - asked_ > SLOW_CLOSE && now() - (m.slowShut || 0) > 60000) { m.slowShut = now(); try { log.warn(`[rapid] MT5 needed ${((now() - asked_) / 1000).toFixed(1)} s to close a trade`); } catch (_) { /* ignore */ } } }
      catch (e) {
        if (Number(e.numericCode) === 10036) { await gone(m, tr, closed); changed = true; continue; }          // it was closed already
        tr.retryAt = now() + (saidNo(e) ? 5000 : 1000); if (saidNo(e)) { tr.closing = null; await tradeFailure(a, uid, e, tr.symbol, 'closing a scalp'); } else throw e;   // an answer that was lost: the next look shows whether it is gone
      }
    }

    // 3. open: the pair and side that price favours most come first, then the ones with the fewest trades
    if (run && !wanted.has(uid)) {
      m.opens = m.opens.filter((x) => t - x < 60000); m.shut = m.shut.filter((x) => t - x.t < RULES.restMs); const places = []; const newsCfg = s.news; m.why = {}; t = now(); think(a, s, pairs, m);
      for (const sym of pairs) {
        if ((m.rest[sym] || 0) > t) { m.why[sym] = 'order_refused'; continue; } if (marketClosed(sym, t)) { m.why[sym] = 'weekend'; continue; } if (calendar.check(sym, t, newsCfg).blocked) { m.why[sym] = 'news_pause'; continue; }
        const f = await facts(sym); if (!f) { m.why[sym] = 'pair_problem'; continue; }
        const sig = m.lean.get(sym); if (!sig || t - sig.at > RULES.leanOld) { m.why[sym] = 'thinking'; continue; } if (!sig.side) { m.why[sym] = sig.why || 'no_signal'; continue; }
        { const side = sig.side;   // one side only. When the signal turns round, the trades of the other side are closed first (see above).
          const open = m.trades.filter((x) => x.symbol === sym && x.side === side).length + m.shut.filter((x) => x.k === sym + side).length; const r = R.mayOpen({ side, open, max: want[side], lastAt: m.last[sym + side], move: isNum(sig.move) ? sig.move : null }, f.q, f.commission, t, RULES);
          if (r.ok) places.push({ sym, side, open, f, score: r.score }); else if (r.why !== 'full' && !m.why[sym]) m.why[sym] = r.why;
        }
      }
      // Pairs that move alike are one bigger bet: at most RULES.alike of them the same way, the best signal first.
      const key = pairs.join(); if (m.groupsOf !== key) { m.groups = await groups(pairs); m.groupsOf = key; } const sign = (g, k, side) => (Object.hasOwn(g.symbols, k) ? g.symbols[k] * (side === 'buy' ? 1 : -1) : 0);
      const alike = (x) => m.groups.some((g) => { const mine = sign(g, x.sym, x.side); return !!mine && new Set(m.trades.filter((q) => q.symbol !== x.sym && sign(g, q.symbol, q.side) === mine).map((q) => q.symbol)).size >= RULES.alike; });
      places.sort((x, y) => (y.score - y.open * 0.5) - (x.score - x.open * 0.5)); let free = p.info.freeMargin - p.info.equity * (1 - RULES.marginPercent / 100);
      let sent = 0; for (const x of places) {
        if (sent >= PER_STEP.open || m.trades.length >= RULES.open || m.opens.filter((v) => t - v < 10000).length + sent >= RULES.per10s) break;
        if ((m.rest[x.sym] || 0) > now()) continue; if (alike(x)) { m.why[x.sym] = 'correlated_exposure'; continue; }
        const { spec, q, commission } = x.f; const cost = R.costOf(q, commission); const step_ = spec.lotStep || 0.01; const lots = want.lots ? Number(Math.min(spec.maxLot || 500, Math.max(spec.minLot, Math.floor(want.lots / step_ + 1e-9) * step_)).toFixed(8)) : R.rapidLots({ equity: p.info.equity, spec, cost, rules: RULES });
        const margin = (spec.marginPerLot || 0) * lots; if (margin > free) { m.why[x.sym] = 'insufficient_margin'; continue; }
        // Stop pressed while this look was going on: nothing more is opened.
        const fresh = await col('brokerAccounts').findOne({ userId: uid }); if (!fresh || fresh.botRunning !== true) break;
        free -= margin; sent += 1; const at = now(); m.last[x.sym + x.side] = at; m.opens.push(at); m.seq += 1;
        const signalId = `rapid|${at}|${m.seq}|${x.sym}|${x.side}`; const clientId = 'pp' + crypto.createHash('sha1').update(uid + signalId).digest('hex').slice(0, 22);
        const rec = { userId: uid, signalId, clientId, rapid: true, symbol: x.sym, brokerSymbol: names.get(x.sym), side: x.side, lots, entry: x.side === 'buy' ? q.ask : q.bid, sl: null, initialSl: null, tp: null, riskAmount: Number((RULES.cut * cost / spec.tickSize * spec.tickValue * lots).toFixed(2)), acct: acctKey(a), status: 'pending', createdAt: new Date(at), openedAt: at, strategy: 'rapid', by: (m.lean.get(x.sym) || {}).by || null, market: (m.lean.get(x.sym) || {}).market || null, mode: 'scalp', fee: commission, confluence: '', reasons: [] };
        const r = await col('botTrades').insertOne(rec); rec._id = (r && r.insertedId) || rec._id; m.trades.push(rec);
        try { const res = await connector.placeOrder(id, { symbol: rec.brokerSymbol, side: x.side, volume: lots, clientId, comment: 'PipPilot' }); Object.assign(rec, { status: 'open', positionId: String(res.positionId || res.orderId || '') }); await col('botTrades').updateOne({ _id: rec._id }, { $set: { status: 'open', positionId: rec.positionId } }); changed = true; }
        catch (e) { if (!saidNo(e)) throw e; await gone(m, rec, { status: 'failed', closedAt: now(), closeNote: String(e.message || '').slice(0, 200), errorCode: classify(e).code }); m.rest[x.sym] = now() + 30000; m.why[x.sym] = 'order_refused'; await tradeFailure(a, uid, e, x.sym, 'sending a scalp'); }
      }
    }
    if (changed) tell(uid, m, t); await summary(a, uid, m, t); return 'on';
  }
  // One line every five minutes instead of one for every trade.
  async function summary(a, uid, m, t) {
    if (!m.sumAt) { m.sumAt = t; return; } if (t - m.sumAt < SUM_EVERY) return; const from = m.sumAt; m.sumAt = t;
    const rows = await col('botTrades').find({ userId: uid, status: 'closed', closedAt: { $gte: from } }).toArray(); const l = rows.filter((x) => x.rapid && !x.folded && isNum(x.profit)); try { await fold(uid); } catch (e) { log.warn('[rapid] old trades not folded: ' + (e && e.message)); } if (!l.length) return;
    const sum = l.reduce((n, x) => n + x.profit, 0); await activity(uid, 'trade', 'scalp_sum', null, `Scalping: ${l.length} ${l.length === 1 ? 'trade' : 'trades'} closed in 5 minutes, ${l.filter((x) => x.profit > 0).length} in profit. Result ${sum > 0 ? '+' : ''}${sum.toFixed(2)} ${(a.info || {}).currency || ''}.`.replace(' .', '.'), { dedupeMs: 0 });
  }

  // Thousands of rows a day would make every page slow. The newest are kept as they are, older ones become one row per day, pair, side and won or lost.
  async function fold(uid, keep = KEEP) {
    const all = { userId: uid, rapid: true, status: 'closed', profit: { $ne: null }, folded: { $exists: false } }; const n = await col('botTrades').countDocuments(all) - keep; if (n <= 0) return 0;
    const old = await col('botTrades').find(all).sort({ closedAt: 1 }).limit(Math.min(n, 3000)).toArray(); const st = await col('botState').findOne({ userId: uid }); const fund = (st && st.fund && st.fund.at) || 0; const sums = new Map();
    for (const x of old) {
      const day = Math.floor(x.closedAt / 86400000) * 86400000; const at = Math.max(day, fund && x.closedAt >= fund ? fund : 0) + 1; const won = x.profit > 0 ? 'won' : x.profit < 0 ? 'lost' : 'even';   // a large deposit starts a new count (runner.noticeFunds)
      const key = ['fold', x.acct || '', at, x.symbol, x.side, won].join('|'); const s = sums.get(key) || { row: { userId: uid, signalId: key, rapid: true, symbol: x.symbol, side: x.side, status: 'closed', acct: x.acct, strategy: 'rapid', mode: 'scalp', closedAt: at, openedAt: at, createdAt: new Date(at) }, n: 0, profit: 0, lots: 0, ids: [] };
      s.n += 1; s.profit += x.profit; s.lots += x.lots || 0; s.ids.push(x._id); sums.set(key, s);
    }
    for (const s of sums.values()) { const had = await col('botTrades').findOne({ userId: uid, signalId: s.row.signalId }); if (!had) await col('botTrades').insertOne({ ...s.row, profit: s.profit, lots: s.lots, folded: s.n }); else await col('botTrades').updateOne({ _id: had._id }, { $inc: { profit: s.profit, lots: s.lots, folded: s.n } }); await col('botTrades').deleteMany({ _id: { $in: s.ids } }); }
    return old.length;
  }
  /** Before an account is unlinked: close everything. Returns how many are still open after about 15 seconds. */
  async function flush(uid) {
    const left = () => col('botTrades').countDocuments({ userId: uid, rapid: true, status: { $in: ['pending', 'open'] } }); wanted.add(uid);
    try { for (let i = 0; i < 60; i++) { if (!(await left())) return 0; try { await look(uid); } catch (_) { /* the next look */ } if (await left()) await new Promise((r) => setTimeout(r, 250)); } return await left(); } finally { wanted.delete(uid); }
  }

  /** One look, with the user's lock held. 'busy' when somebody else has it. */
  async function look(uid) { if (locks.has(uid)) return 'busy'; locks.add(uid); try { return await step(uid); } finally { locks.delete(uid); } }
  async function loop(uid) {
    const m = memory(uid); if (m.running) return; m.running = true; let house = 0; let bad = 0;
    try {
      while (!stopped) {
        if (wanted.has(uid)) { await sleep(60); continue; }
        let r; try { r = await look(uid); bad = 0; } catch (e) { bad += 1; r = 'wait'; const c = classify(e); if (bad === 1 || bad % 30 === 0) { try { log.warn(`[rapid] ${c.code}: ${String((e && e.message) || e).slice(0, 160)}`); } catch (_) { /* ignore */ } } }
        if (r === 'done') break;
        // not while a trade is in profit and about to be closed: the round can take seconds. A limit that is reached does not wait.
        // the usual round (limits, results, figures) runs in between, in this loop, so the two never wait for each other
        if (r === 'on' && now() - house > (m.house ? 700 : m.near ? HOUSE_LATE : HOUSE)) { house = now(); m.house = false; const a = await col('brokerAccounts').findOne({ userId: uid }); if (a && a.botRunning && a.status === 'connected') { try { await cycle(a, await getSettings(), now()); } catch (e) { await tradeFailure(a, uid, e, null, 'a pass'); } } }
        await sleep(r === 'on' ? PAUSE : r === 'busy' ? 40 : Math.min(1000 * Math.max(1, bad), 5000));
      }
    } catch (e) { try { log.error('[rapid] the loop ended:', e && e.message); } catch (_) { /* ignore */ } }
    finally { mem.delete(uid); }
  }
  /** Which users need the fast loop: the ones who scalp, and anybody with such a trade still open. */
  async function users(accts, s) {
    const ids = new Set(accts.filter((a) => on(a, s)).map((a) => String(a.userId)));
    for (const x of await col('botTrades').find({ rapid: true, status: { $in: ['pending', 'open'] } }).toArray()) ids.add(String(x.userId)); return ids;
  }
  /** For the page: how many buys and sells are open on each pair, or why there are none. */
  function view(uid) {
    const m = mem.get(uid); if (!m || !m.trades) return null; const pairs = {}; for (const [k, v] of Object.entries(m.why)) pairs[k] = { buys: 0, sells: 0, why: v };
    for (const tr of m.trades) { const x = pairs[tr.symbol] || (pairs[tr.symbol] = { buys: 0, sells: 0, why: '' }); x[tr.side === 'buy' ? 'buys' : 'sells'] += 1; }
    for (const [k, x] of m.lean) if (now() - x.at <= RULES.leanOld) { if (!x.side && !x.market) continue; const p = pairs[k] || (pairs[k] = { buys: 0, sells: 0, why: '' }); if (x.market) p.market = x.market; if (x.agree) p.agree = x.agree; if (x.side) p.signal = { side: x.side, percent: x.percent, by: x.by || null }; }
    return { open: m.trades.length, slow: now() - (m.lookAt || m.since || now()) > 8000, minute: m.opens.filter((x) => now() - x < 60000).length, pairs };
  }
  return { on, thought: async (uid) => { const m = mem.get(uid); if (m && m.thinking) await m.thinking; }, tell: (uid) => tell(uid), fold, flush, look, loop, users, view, running: (uid) => !!(mem.get(uid) || {}).running, stop: () => { stopped = true; }, start: () => { stopped = false; }, _mem: mem };
}
module.exports = { createRapid };
