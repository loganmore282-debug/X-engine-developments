'use strict';
/**
 * Signals typed in by the admin. They pass the SAME protections as the engine's own trades. The admin can switch off
 * only the checks named in BYPASS, each explicitly and per signal. The daily loss lock, trade and risk caps, position
 * size, margin, stop loss and expiry can never be switched off: one typing mistake would reach every user.
 */
const { resolveConfig, resolveMode, isObj } = require('./config');
const { closedCandles } = require('./candles');
const { atr: atrOf } = require('./indicators');
const { checkSession, checkNews } = require('./sessions');
const { checkSpread, sizeOrder, riskGate } = require('./risk');
const { roundPrice, specProblem, isNum } = require('./stops');

const BYPASS = ['ignoreSession', 'ignoreConfluence', 'ignoreNews', 'ignoreSpread', 'ignoreCorrelation'];

/**
 * signal = { id, symbol, side, type: 'market' | 'limit', entry, sl, tp, expiresAt, note, bypass: { ignoreSession: true, ... } }
 *   entry is required for a limit; for a market signal it is the price the admin had in mind (optional, checked for drift).
 * price = { bid, ask } live quote of the user's broker. risk = { riskPercent } of the user.
 */
function evaluateManualSignal(input, analyzeSymbol) {
  const i = isObj(input) ? input : {}; const { spec, candles, account, dayStart, lockState, openPositions, specs, config, now, newsEvents, risk, price, spread, spreadHistory, mode } = i;
  const sig = isObj(i.signal) ? i.signal : {};
  const out = { decision: 'wait', source: 'manual', signalId: sig.id === undefined ? null : `manual:${sig.id}`, symbol: sig.symbol || null, note: typeof sig.note === 'string' ? sig.note : '', orderType: null, side: null, entry: null, sl: null, tp: null, rr: null, expiresAt: isNum(sig.expiresAt) ? sig.expiresAt : null, bypassed: [], blockedBy: [], reasons: [], size: null, gate: null, analysis: null };
  const block = (code, why) => { out.blockedBy.push(code); out.reasons.push(why); return out; };
  try {
    const rc = resolveConfig(config, sig.symbol); if (!rc.ok) return block('bad_config', rc.errors[0]);
    const cfg = rc.config;
    if (sig.id === undefined || sig.id === null || sig.id === '' || typeof sig.symbol !== 'string' || !sig.symbol || !['buy', 'sell'].includes(sig.side)) return block('bad_signal', 'id, symbol or side is missing');
    if (!isNum(now) || now < 1e11) return block('bad_time', 'the time is not known');
    if (!isNum(sig.expiresAt)) return block('no_expiry', 'the signal has no expiry time');
    if (now >= sig.expiresAt) return block('expired', 'the signal has expired');
    const bad = specProblem(spec); if (bad) return block('bad_spec', bad);
    const type = sig.type === undefined ? 'market' : sig.type; if (type !== 'market' && type !== 'limit') return block('bad_signal', 'type must be market or limit');
    if (!isNum(sig.sl) || !(sig.sl > 0) || !isNum(sig.tp) || !(sig.tp > 0)) return block('no_stop_or_target', 'stop loss and take profit are both required');
    if (!isObj(price) || !isNum(price.bid) || !isNum(price.ask) || !(price.bid > 0) || price.ask < price.bid) return block('price_unknown', 'the current price is not known');
    const flags = isObj(sig.bypass) ? sig.bypass : {}; out.bypassed = BYPASS.filter((f) => flags[f] === true);
    for (const f of Object.keys(flags)) if (!BYPASS.includes(f)) out.reasons.push(`flag ${f} does not exist and was ignored`);

    const s = sig.side === 'buy' ? 1 : -1; const live = s > 0 ? price.ask : price.bid;
    if (type === 'limit' && (!isNum(sig.entry) || !(sig.entry > 0))) return block('bad_signal', 'a limit signal needs an entry price');
    if (type === 'limit' && s * (live - sig.entry) <= 0) return block('limit_wrong_side', 'the limit is not better than the current price');
    const entry = roundPrice(type === 'limit' ? sig.entry : live, spec); const sl = roundPrice(sig.sl, spec, -s); const tp = roundPrice(sig.tp, spec);
    Object.assign(out, { orderType: type, side: sig.side, entry, sl, tp });
    // Checked against the REAL price: after a move the stop may already be on the wrong side.
    if (s * (entry - sl) <= 0 || s * (tp - entry) <= 0) return block('levels_wrong_side', 'stop or target is on the wrong side of the entry');
    out.rr = Number((Math.abs(tp - entry) / Math.abs(entry - sl)).toFixed(4));
    if (out.rr < 1) out.reasons.push(`warning: the target is only ${out.rr} times the risk`);
    if (isNum(spec.minStopDistance) && Math.abs(entry - sl) < spec.minStopDistance) block('stop_too_close_for_broker', 'the broker does not allow a stop this close');
    if (type === 'market' && isNum(sig.entry) && sig.entry !== sl) {
      const drift = Math.abs(live - sig.entry) / Math.abs(sig.entry - sl);
      if (drift > cfg.manual.maxDriftR) block('price_moved', `price moved ${drift.toFixed(2)} R away from the signal`);
    }

    const say = (flag, ok, code, detail) => { if (ok) return; if (out.bypassed.includes(flag)) out.reasons.push(`ignored on the admin's instruction: ${detail}`); else block(code, detail); };
    const ses = checkSession(now, cfg); say('ignoreSession', ses.ok, ses.code, ses.detail);
    const news = checkNews(sig.symbol, spec, newsEvents, now, cfg); say('ignoreNews', news.ok, 'news_blackout', news.detail);
    const tf = isObj(candles) && Array.isArray(candles.M15) && candles.M15.length ? 'M15' : 'M5';
    const got = closedCandles(isObj(candles) ? candles[tf] : null, tf, now, cfg.data.maxCandles);
    const atr = isNum(i.atr) && i.atr > 0 ? i.atr : got.ok ? atrOf(got.candles, cfg.stops.atrPeriod)[got.candles.length - 1] : null;
    const sprd = checkSpread(isNum(spread) ? spread : price.ask - price.bid, spreadHistory, atr, cfg); say('ignoreSpread', sprd.ok, sprd.code, sprd.detail);

    // Without the flag, the engine's own reading of the market must agree with the admin.
    if (!out.bypassed.includes('ignoreConfluence')) {
      const a = analyzeSymbol({ symbol: sig.symbol, spec, candles, now, spread: isNum(spread) ? spread : price.ask - price.bid, spreadHistory, config: cfg, mode: resolveMode(mode, cfg), newsEvents });
      out.analysis = { side: a.side, confluence: a.confluence, regime: a.regime.state, blockedBy: a.blockedBy };
      if (a.side !== sig.side || !a.confluence.ok) block('confluence', `the engine does not confirm this: ${a.side ? `it sees ${a.side} with ${a.confluence.passed} of 4 signals, ${a.confluence.required} needed` : `it stands aside (${a.regime.state})`}`);
    } else out.reasons.push("confluence ignored on the admin's instruction");

    const size = sizeOrder({ decision: { decision: 'enter', entry, sl }, account, spec, risk, config: cfg }); out.size = size;
    if (!size.ok) size.blockedBy.forEach((c, k) => block(c, size.reasons[size.reasons.length - size.blockedBy.length + k])); else out.reasons.push(...size.reasons);
    const gate = riskGate({ account, dayStart, lockState, openPositions, specs, config: cfg, now, candidate: { symbol: sig.symbol, side: sig.side, ...(size.ok ? { riskAmount: size.riskAmount } : {}) }, bypass: { correlation: out.bypassed.includes('ignoreCorrelation') } }); out.gate = gate;
    gate.blockedBy.forEach((c, k) => block(c, gate.reasons[k]));
    if (!out.blockedBy.length) out.decision = 'enter';
    return out;
  } catch (e) { return block('internal_error', `internal error: ${e && e.message}`); }
}

module.exports = { evaluateManualSignal, BYPASS };
