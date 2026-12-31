'use strict';
/** Money protection: spread filter, position size, daily loss lock, exposure caps. */
const { resolveConfig } = require('./config');
const { median } = require('./indicators');
const { specProblem, isNum } = require('./stops');
const { utcDay } = require('./sessions');

/**
 * Spread filter, everything in PRICE units (0.00012, not points). Blocks when the spread is expensive compared with ATR
 * AND abnormal for this symbol; also blocks above a hard ATR fraction, because a symbol whose spread is always terrible
 * has a terrible median too and would otherwise pass.
 */
function checkSpread(spread, history, atr, cfg) {
  const s = cfg.spread;
  if (!isNum(spread) || spread < 0) return { ok: false, code: 'spread_unknown', detail: 'current spread is not known', atrFraction: null, medianMultiple: null };
  if (!(atr > 0)) return { ok: false, code: 'no_atr', detail: 'no volatility to compare the spread with', atrFraction: null, medianMultiple: null };
  const h = (Array.isArray(history) ? history : []).filter((v) => isNum(v) && v > 0); const med = h.length >= s.minHistory ? median(h) : null;
  const atrFraction = spread / atr; const medianMultiple = med ? spread / med : null;
  const expensive = atrFraction > s.maxAtrFraction; const abnormal = medianMultiple === null || medianMultiple > s.maxMedianMultiple; const hard = atrFraction > s.hardAtrFraction;
  const detail = `spread is ${(100 * atrFraction).toFixed(0)} percent of ATR${med ? ` and ${medianMultiple.toFixed(1)} times its median` : ', no usable history'}`;
  const ok = !(hard || (expensive && abnormal));
  return { ok, code: ok ? null : 'spread_too_wide', detail, atrFraction, medianMultiple };
}

/** Loss in account currency of ONE lot if price moves `distance` against it. */
const lossPerLot = (distance, spec) => distance / spec.tickSize * spec.tickValue;

/** Margin for one lot in account currency. tickValue/tickSize already converts from the quote currency. */
function marginPerLot(price, spec, account, cfg) {
  if (isNum(spec.marginPerLot) && spec.marginPerLot > 0) return { value: spec.marginPerLot, assumed: false };
  const lev = [spec.leverage, account.leverage].find((l) => isNum(l) && l > 1);   // some accounts report 1:1 although they trade with far more
  return { value: price * spec.tickValue / spec.tickSize / (lev || cfg.risk.assumedLeverage), assumed: !lev };
}

const roundLots = (v, step) => { const d = Math.min(8, Math.max(0, (String(step).split('.')[1] || '').length, /e-(\d+)/.test(String(step)) ? Number(/e-(\d+)/.exec(String(step))[1]) : 0)); return Number(v.toFixed(d)); };

/**
 * Lots so that a stop-out loses at most riskPercent of the account. Rounded DOWN, and refused when even the smallest
 * lot loses more: taking it anyway is how small accounts get wiped out.
 * risk may be { riskPercent } (the user's choice, never above the 2 percent ceiling); other settings come from config.
 * risk.smallest (percent, at most 5; 20 with risk.free, a demo without limits) is for small accounts: the smallest lot is taken although it risks more than
 * riskPercent, up to this much.
 */
function sizeOrder({ decision, account, spec, risk = {}, config } = {}) {
  const reasons = []; const blockedBy = []; const out = { ok: false, lots: 0, riskAmount: 0, riskPercent: 0, marginRequired: null, blockedBy, reasons };
  const no = (code, why) => { blockedBy.push(code); reasons.push(why); return out; };
  if (!decision || decision.decision !== 'enter' || !isNum(decision.entry) || !isNum(decision.sl) || !(decision.entry > 0) || decision.entry === decision.sl) return no('no_decision', 'there is no entry to size');
  const bad = specProblem(spec); if (bad) return no('bad_spec', bad);
  if (!account || !isNum(account.balance) || !isNum(account.equity) || !isNum(account.freeMargin)) return no('bad_account', 'balance, equity or free margin is not known');
  if (account.currency && spec.accountCurrency && String(account.currency).toUpperCase() !== String(spec.accountCurrency).toUpperCase()) return no('currency_mismatch', `tick value is in ${spec.accountCurrency} but the account is in ${account.currency}`);
  const rc = resolveConfig(config); if (!rc.ok) return no('bad_config', rc.errors[0]);
  const cfg = rc.config; let pct = cfg.risk.riskPercent;
  if (risk && risk.riskPercent !== undefined) {
    if (!isNum(risk.riskPercent) || risk.riskPercent <= 0) return no('bad_risk', 'risk percent must be above zero');
    pct = Math.min(2, risk.riskPercent); if (pct !== risk.riskPercent) reasons.push('risk reduced to the 2 percent ceiling');
  }
  // With open losses the equity is what is really left, so the smaller figure counts.
  const base = Math.min(account.balance, account.equity);
  if (!(base > 0)) return no('bad_account', 'the account is empty');
  const commission = isNum(spec.commissionPerLot) && spec.commissionPerLot > 0 ? spec.commissionPerLot : 0; // round turn, account currency
  const perLot = lossPerLot(Math.abs(decision.entry - decision.sl), spec) + commission; const allowed = base * pct / 100;
  let steps = Math.floor(Math.min(allowed / perLot, spec.maxLot) / spec.lotStep + 1e-9); let lots = roundLots(steps * spec.lotStep, spec.lotStep);
  const least = 100 * perLot * spec.minLot / base;
  if (lots < spec.minLot && isNum(risk.smallest) && least <= Math.min(risk.free === true ? 20 : 5, risk.smallest)) { lots = spec.minLot; reasons.push('small account: the smallest lot'); }
  if (lots < spec.minLot) return no('min_lot_too_risky', `the smallest lot (${spec.minLot}) would risk ${(perLot * spec.minLot).toFixed(2)}, that is ${(100 * perLot * spec.minLot / base).toFixed(1)} percent of the account; allowed is ${allowed.toFixed(2)} (${pct} percent)`);
  if (lots >= spec.maxLot) reasons.push('capped at the largest lot the broker allows');
  const m = marginPerLot(decision.entry, spec, account, cfg); let margin = m.value * lots; const most = account.freeMargin * cfg.risk.maxMarginUsePercent / 100;
  if (margin > most && m.value * spec.minLot <= most) {   // a smaller trade is safer than the wanted one, so it is taken instead of skipped
    steps = Math.floor(most / m.value / spec.lotStep + 1e-9); lots = roundLots(steps * spec.lotStep, spec.lotStep); margin = m.value * lots; reasons.push('made smaller to fit the free margin');
  }
  if (m.assumed) reasons.push(`leverage is not known, 1:${cfg.risk.assumedLeverage} assumed`);
  out.marginRequired = Number(margin.toFixed(2));
  if (margin > most || lots < spec.minLot) return no('insufficient_margin', `needs ${margin.toFixed(2)} margin, ${account.freeMargin.toFixed(2)} is free`);
  reasons.push(`${lots} lots risk ${(perLot * lots).toFixed(2)} (${(100 * perLot * lots / base).toFixed(2)} percent)`);
  return { ...out, ok: true, lots, riskAmount: Number((perLot * lots).toFixed(2)), riskPercent: Number((100 * perLot * lots / base).toFixed(4)) };
}

/**
 * Daily loss lock. The worse of two views counts: equity against the start of the day, and the profit and loss booked
 * today. A deposit hides a loss from the first view but not from the second.
 * The caller must STORE the returned lockState and hand it back: that keeps the lock closed when equity recovers.
 */
function dailyLock({ account, dayStart, lockState, now, config }) {
  const cfg = resolveConfig(config).config; const day = utcDay(now); const limit = cfg.risk.dailyLossPercent;
  const base = isNum(dayStart.equity) ? dayStart.equity : dayStart.balance;
  const booked = (isNum(account.realisedToday) ? account.realisedToday : 0) + (isNum(account.floatingPnl) ? account.floatingPnl : 0);
  const loss = Math.max(0, base - account.equity, -booked); const lossPercent = 100 * loss / base;
  // Figures that cannot be read must close the gate, not open it.
  if (!isNum(loss) || !(base > 0)) return { locked: true, lossPercent: null, lockState: { day, locked: true } };
  const was = !!lockState && lockState.locked === true && lockState.day === day;
  const locked = was || lossPercent >= limit - 1e-9;
  return { locked, lossPercent, lockState: { day, locked } };
}

/** Risk still open in a position, in account currency; null if it cannot be known. */
function openRisk(p, specs) {
  const s = p.side === 'buy' ? 1 : -1;
  if (!isNum(p.sl) || !(p.sl > 0)) return null; // no stop: no amount given by the caller can be trusted
  if (isNum(p.entry) && s * (p.sl - p.entry) >= 0) return 0; // stop at or beyond entry
  if (isNum(p.riskAmount) && p.riskAmount >= 0) return p.riskAmount;
  const spec = specs && Object.hasOwn(specs, p.symbol) ? specs[p.symbol] : null;
  if (!isNum(p.entry) || !isNum(p.lots) || specProblem(spec)) return null;
  return lossPerLot(Math.abs(p.entry - p.sl), spec) * p.lots;
}

const FREED = new Set(['daily_loss_lock', 'max_open_trades', 'max_open_risk', 'position_without_stop']);
/**
 * May a new trade be opened at all? candidate = { symbol, side, riskAmount? | riskPercent? } adds the per-symbol,
 * total-risk and correlation checks. correlations = output of correlationMatrix (optional): adds measured correlations to
 * the fixed groups of the config. bypass = { correlation: true } is used only for admin signals that ask for it.
 */
function riskGate({ account, dayStart, lockState, openPositions, candidate, specs, correlations, config, now, bypass = {}, free = false } = {}) {
  const reasons = []; const blockedBy = []; let lock = { locked: false, lossPercent: null, lockState: lockState || null }; let roomPercent = null;
  // free = a demo account without limits: the caps on loss, number and size do not count. Unreadable figures, a second trade on the same pair and pairs that move alike still do.
  const block = (code, why) => { if (free === true && FREED.has(code)) return; blockedBy.push(code); reasons.push(why); };
  const done = () => ({ allowed: !blockedBy.length, locked: lock.locked, lossPercent: lock.lossPercent, lockState: lock.lockState, roomPercent, blockedBy, reasons });
  if (!isNum(now) || now < 1e11) { block('bad_time', 'the time is not known'); return done(); }
  const rc = resolveConfig(config); if (!rc.ok) { block('bad_config', rc.errors[0]); return done(); }
  const cfg = rc.config; const day = utcDay(now);
  if (!account || !isNum(account.balance) || !isNum(account.equity) || !(account.equity > 0)) { block('bad_account', 'balance or equity is not known'); return done(); }

  if (lockState && lockState.locked === true && lockState.day === day) lock = { ...lock, locked: true };
  const base = dayStart && (isNum(dayStart.equity) ? dayStart.equity : dayStart.balance);
  // Without a fresh start-of-day figure the daily loss is unknown, and unknown must not mean allowed.
  if (!isNum(base) || !(base > 0) || dayStart.day !== day) block('day_start_unknown', 'the balance at the start of this UTC day is not known');
  else lock = dailyLock({ account, dayStart, lockState, now, config: cfg });
  if (lock.locked) block('daily_loss_lock', `daily loss limit of ${cfg.risk.dailyLossPercent} percent reached; no new trades until the next UTC day`);

  if (!Array.isArray(openPositions)) { block('positions_unknown', 'the open trades are not known'); return done(); }
  if (openPositions.some((p) => !p || typeof p !== 'object' || !p.symbol || !['buy', 'sell'].includes(p.side))) { block('positions_unknown', 'an open trade is not readable'); return done(); }
  if (openPositions.length >= cfg.risk.maxOpenTrades) block('max_open_trades', `${openPositions.length} trades are open, limit ${cfg.risk.maxOpenTrades}`);

  const up = (s) => String(s).toUpperCase(); const money = Math.min(account.balance, account.equity); let total = 0;
  for (const p of openPositions) {
    const r = openRisk(p, specs);
    if (r === null && !(isNum(p.sl) && p.sl > 0)) block('position_without_stop', `${p.symbol} is open without a stop: its risk has no limit`);
    // Has a stop but the spec is missing: count it as the largest risk the engine would ever have allowed.
    total += r === null ? 0.02 * money : r;
  }
  roomPercent = Math.max(0, cfg.risk.maxOpenRiskPercent - 100 * total / money);   // how much one more trade could still risk
  if (candidate) {
    const own = isNum(candidate.riskAmount) ? candidate.riskAmount : money * (isNum(candidate.riskPercent) ? candidate.riskPercent : cfg.risk.riskPercent) / 100;
    if (100 * (total + own) / money > cfg.risk.maxOpenRiskPercent + 1e-6) block('max_open_risk', `open risk would be ${(100 * (total + own) / money).toFixed(2)} percent, limit ${cfg.risk.maxOpenRiskPercent}`);
    const same = openPositions.filter((p) => up(p.symbol) === up(candidate.symbol)).length;
    if (same >= cfg.risk.maxPerSymbol) block('symbol_already_open', `${candidate.symbol} already has ${same} open`);
    if (!bypass.correlation) {
      // Two buys on EURUSD and GBPUSD are mostly one bigger bet against the dollar.
      for (const g of cfg.correlationGroups) {
        const sign = (sym, side) => (Object.hasOwn(g.symbols, up(sym)) ? g.symbols[up(sym)] * (side === 'buy' ? 1 : -1) : 0);
        const mine = sign(candidate.symbol, candidate.side); if (!mine) continue;
        const like = openPositions.filter((p) => up(p.symbol) !== up(candidate.symbol) && sign(p.symbol, p.side) === mine).map((p) => up(p.symbol)); const n = free === true ? new Set(like).size : like.length;   // without limits several trades of one pair count as one
        if (n >= cfg.risk.maxCorrelated) block('correlated_exposure', `already in the same direction on ${g.name}`);
      }
      const row = correlations && Object.hasOwn(correlations, up(candidate.symbol)) ? correlations[up(candidate.symbol)] : null;
      if (row && !blockedBy.includes('correlated_exposure')) {
        // A strong negative correlation makes OPPOSITE sides the same bet.
        const hits = openPositions.filter((p) => { const c = row[up(p.symbol)]; return up(p.symbol) !== up(candidate.symbol) && isNum(c) && Math.abs(c) >= cfg.risk.correlationLimit && (p.side === candidate.side) === (c > 0); });
        if (hits.length >= cfg.risk.maxCorrelated) block('correlated_exposure', `moves almost like the open ${hits.map((p) => p.symbol).join(', ')}`);
      }
    }
  } else if (100 * total / money >= cfg.risk.maxOpenRiskPercent) block('max_open_risk', `open risk is ${(100 * total / money).toFixed(2)} percent, limit ${cfg.risk.maxOpenRiskPercent}`);
  return done();
}

module.exports = { marginPerLot, roundLots, checkSpread, sizeOrder, dailyLock, riskGate, openRisk, lossPerLot };
