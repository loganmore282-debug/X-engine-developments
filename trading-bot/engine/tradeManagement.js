'use strict';
/**
 * Looking after an open trade: break-even at 1R, trailing stop, optional partial close, time stop, news tightening.
 * Returns a list of actions; an empty list means leave it alone. A stop is only ever moved in the trade's favour.
 */
const { resolveConfig } = require('./config');
const { closedCandles } = require('./candles');
const { fastConfig, profileOf } = require('./fast');
const { careConfig } = require('./care');
const { atr: atrOf, ema } = require('./indicators');
const { findSwings } = require('./levels');
const { checkNews } = require('./sessions');
const { roundPrice, isNum } = require('./stops');

/**
 * smart: true adds the professional care of care.js to the exits of the mode.
 * position = { id, symbol, side, entry, sl, tp?, initialSl, lots, openedAt, partialDone?, extended?, commissionPrice?, mode? }
 *   ride: a strong setup that may run (evidence.js): it gets more room.
 *   steps: how many of the targets on the way (TP1, TP2) have been taken.
 *   extended: how often the target has already moved on.
 *   seconds, wait: the person's own time for this trade and whether it may stay open while it is behind (both optional, they replace the style's).
 *   mode: the mode that opened it; the quick modes have their own exits (fast.js).
 *   initialSl: the stop at opening; 1R is measured from it, so it must be stored and never changed.
 *   commissionPrice: round-turn commission expressed as a price distance (optional).
 * candles = trigger-timeframe candles. timeframe defaults to M15. price = { bid, ask } live quote (optional).
 */
const lasted = (ms) => (ms < 120000 ? `${Math.round(ms / 1000)} seconds` : ms < 7200000 ? `${Math.round(ms / 60000)} minutes` : `${Math.round(ms / 3600000)} hours`);
function manageOpenTrade({ position, candles, timeframe = 'M15', atr, config, now, spread = 0, price, spec, newsEvents, smart = false } = {}) {
  const alert = (code, reason) => [{ type: 'alert', code, reason }];
  const p = position;
  if (!p || !['buy', 'sell'].includes(p.side) || !isNum(p.entry) || !(p.entry > 0) || !isNum(p.openedAt)) return alert('bad_position', 'the position is not readable');
  const s = p.side === 'buy' ? 1 : -1;
  if (!isNum(p.sl) || !(p.sl > 0)) return alert('missing_stop', 'the position has no stop loss');
  if (!isNum(now) || now < 1e11) return alert('bad_time', 'the time is not known');
  const rc = resolveConfig(config, p.symbol); if (!rc.ok) return alert('bad_config', rc.errors[0]);
  const own = fastConfig(rc.config, p.mode); const cfg = smart ? careConfig(own, p.mode, !!p.ride) : own; const m = { ...cfg.manage };
  if (typeof p.wait === 'boolean') m.holdLosers = p.wait;
  if (p.seconds > 0) { m.maxSeconds = p.seconds; m.maxCandles = 0; m.timeStopCandles = 0; m.patienceCandles = 0; if (p.seconds >= 6 * 3600) m.flatAtMinute = 0; }
  const first = isNum(p.initialSl) ? p.initialSl : p.sl; const R = s * (p.entry - first);
  if (!(R > 0)) return alert('unknown_risk', 'the opening stop is not known, so profit cannot be measured in R');
  // Before anything that needs candles: a trade that is only meant to last seconds must not stay open because a candle is missing.
  // holdLosers: the owner's wish that a trade that is behind gets its chance. What it costs to close counts, so "behind" means behind after costs.
  const behind = (x) => m.holdLosers && !(s * (x - p.entry) > (isNum(p.commissionPrice) && p.commissionPrice > 0 ? p.commissionPrice : 0));
  const quote = price && isNum(price.bid) && isNum(price.ask) && price.ask >= price.bid ? (s > 0 ? price.bid : price.ask) : null;
  if (m.maxSeconds > 0 && now - p.openedAt >= m.maxSeconds * 1000 && !(m.holdLosers && (quote === null || behind(quote)))) return [{ type: 'close', code: 'max_time', reason: `closed after ${lasted(now - p.openedAt)}` }];
  if (m.weekendCloseMinutes > 0 && !cfg.sessions.always) { // the weekend gap can jump over a stop
    const d = new Date(now); const left = 21 * 60 - (d.getUTCHours() * 60 + d.getUTCMinutes());
    if (d.getUTCDay() === 5 && left <= m.weekendCloseMinutes) return [{ type: 'close', code: 'weekend', reason: 'closed before the weekend' }];
  }
  // A day trade that is behind waits over the night when losing trades may wait (the owner's wish, and what the setting promises). On real past prices this won 69
  // percent instead of 62 to 64, and the average result was no worse. The weekend rule above closes both.
  const minute = Math.floor(now / 60000) % 1440; const evening = m.flatAtMinute > 0 && m.flatWaits && m.holdLosers;
  if (!evening && m.flatAtMinute > 0) { const day = 86400000; const at = Math.floor(p.openedAt / day) * day + m.flatAtMinute * 60000; if (now >= (p.openedAt < at ? at : at + day)) return [{ type: 'close', code: 'day_end', reason: 'closed for the night' }]; }
  if (!['H4', 'H1', 'M15', 'M5', 'M1'].includes(timeframe)) return alert('bad_timeframe', 'management works on candles from M1 to H4');
  const got = closedCandles(candles, timeframe, now, cfg.data.maxCandles); if (!got.ok) return alert(got.code, got.detail);
  const all = got.candles; if (!all.length) return [];
  const A = isNum(atr) && atr > 0 ? atr : atrOf(all, cfg.stops.atrPeriod)[all.length - 1];
  const sp = isNum(spread) && spread > 0 ? spread : 0; const cost = s < 0 ? sp : 0; // a sell is closed at ask

  // Only candles that opened after the trade: the extreme of the opening candle may be older than the trade itself.
  const since = all.filter((c) => c.time >= p.openedAt); const lastClose = all[all.length - 1].close;
  const live = price && isNum(price.bid) && isNum(price.ask) && price.ask >= price.bid ? (s > 0 ? price.bid : price.ask) : null;
  const nowPrice = live !== null ? live : lastClose + cost;
  let best = live !== null ? live : p.entry;
  for (const c of since) { const x = s > 0 ? c.high : c.low + cost; if (s * (x - best) > 0) best = x; }
  const bestR = s * (best - p.entry) / R; const nowR = s * (nowPrice - p.entry) / R; const actions = [];

  if (evening && minute >= m.flatAtMinute && minute < m.flatAtMinute + 15 && !behind(nowPrice)) return [{ type: 'close', code: 'day_end', reason: 'in profit, closed for the night' }];

  // Patience first: a trade that is merely behind often comes back, so it gets time. Then only a trade without life is closed.
  const patient = m.patienceCandles > 0; const quiet = !(m.maxSpreadR > 0 && sp > m.maxSpreadR * R);
  if (patient && quiet && since.length >= m.patienceCandles && nowR < 1) {
    const closes = all.map((c) => c.close); const averages = [ema(closes, 9), ema(closes, 21), ema(closes, 63)]; const need = nowR > 0 ? m.lifeSigns - 1 : m.lifeSigns;   // giving up on a loser takes more proof than taking a profit
    const life = (i, gone) => deadSigns({ all, i, s, A, position: p, cfg, averages, left: Math.max(1, (m.maxCandles || 96) - gone) });
    const a = life(all.length - 1, since.length); const b = a && a.length >= need ? life(all.length - 2, since.length - 1) : null;
    if (b && b.length >= need && !behind(nowPrice)) return [nowR > 0 ? { type: 'close', code: 'target_unlikely', reason: `the target will probably not be reached (${a.join(', ')}), profit taken` } : { type: 'close', code: 'no_life', reason: `no life left in it after ${since.length} candles (${a.join(', ')})` }];
  }
  // Going nowhere: the reason for the trade is gone, and the risk and margin are still in use.
  if (!patient && m.timeStopCandles > 0 && since.length >= m.timeStopCandles && nowR < m.timeStopMinR && !behind(nowPrice)) return [{ type: 'close', code: 'time_stop', reason: `${since.length} candles without reaching ${m.timeStopMinR} R` }];

  if (m.holdLosers && m.maxSeconds > 0 && now - p.openedAt >= m.maxSeconds * 1000 && !behind(nowPrice)) return [{ type: 'close', code: 'max_time', reason: `closed in profit after ${lasted(now - p.openedAt)}` }];
  if (m.maxCandles > 0 && since.length >= m.maxCandles && !behind(nowPrice)) return [{ type: 'close', code: 'max_time', reason: `open for ${since.length} candles, closed with what it has` }];
  // At the daily changeover the spread can be many times its usual size: what price "says" then is not a reason to do anything.
  if (m.maxSpreadR > 0 && sp > m.maxSpreadR * R) return [];
  const n = all.length - 1; const averages = m.cutLossR > 0 || m.extendMax > 0 ? [ema(all.map((c) => c.close), 9), ema(all.map((c) => c.close), 21)] : null; const has = averages && averages[1][n] !== null && averages[0][n - 3] != null;
  if (!patient && !m.holdLosers && m.cutLossR > 0 && has && since.length >= 2 && nowR <= -m.cutLossR && s * (averages[0][n] - averages[1][n]) < 0 && s * (lastClose - averages[1][n]) < 0) {
    // The last turning point between stop and entry held the trade up; a candle has closed beyond it.
    const sw = findSwings(all, cfg.patterns.bosSwing, cfg.patterns.bosSwing); const l = (s > 0 ? sw.lows : sw.highs).filter((q) => s * (p.entry - q.price) > 0 && s * (q.price - p.sl) > 0); const q = l[l.length - 1];
    if (q && s * (lastClose - q.price) < 0) return [{ type: 'close', code: 'cut_early', reason: 'the chart turned against it, closed before the full loss' }];
  }
  // Price ran up and fell back between two checks: a stop at the locked level would now be refused, so what is left is taken.
  if (m.lockFraction > 0 && bestR >= m.lockFromR && nowR > 0 && nowR <= m.lockFraction * bestR && s * (p.sl - p.entry) < m.lockFraction * bestR * R) return [{ type: 'close', code: 'gave_back', reason: 'the move fell back, what is left of the profit taken' }];
  if (m.turnExitR > 0 && since.length && nowR >= m.turnExitR) {
    const e = ema(all.map((c) => c.close), 9)[all.length - 1]; const c = all[all.length - 1];
    if (e !== null && s * (c.close - e) < 0 && s * (c.close - c.open) < 0) return [{ type: 'close', code: 'turned', reason: 'the move turned, profit taken' }];
  }

  // Several targets: TP1 and TP2 each close a part, TP3 is the target at the broker. The stop follows: to entry after TP1, to TP1 after TP2.
  const at = (x) => p.entry + s * x * R; const steps = p.steps || 0; const commission = isNum(p.commissionPrice) && p.commissionPrice > 0 ? p.commissionPrice : 0;
  if (m.tp1R > 0) {
    if (steps < 1 && bestR >= m.tp1R && nowR > 0) actions.push({ type: 'partial', code: 'tp1', step: 1, at: at(m.tp1R), fraction: m.tp1Part, reason: 'TP1 reached' });
    else if (steps === 1 && m.tp2R > 0 && bestR >= m.tp2R && nowR > 0) actions.push({ type: 'partial', code: 'tp2', step: 2, at: at(m.tp2R), fraction: m.tp2Part, reason: 'TP2 reached' });
  } else if (m.partialEnabled && !p.partialDone && bestR >= m.partialAtR && nowR > 0) actions.push({ type: 'partial', code: 'partial', fraction: m.partialFraction, reason: `${m.partialAtR} R reached` });

  const want = [];
  if (bestR >= m.breakEvenR) {
    // A buffer so that "break-even" pays its own costs; capped, or a wide spread would put the stop in front of price.
    // The smallest lot cannot be taken in parts: its stop keeps half of TP1 instead of only the costs.
    const whole = m.tp1R > 0 && spec && isNum(spec.minLot) && p.lots < 2 * spec.minLot - 1e-9;
    want.push({ sl: p.entry + s * Math.min(0.5 * R, Math.max(sp + commission, (whole ? 0.5 * m.tp1R : m.breakEvenBufferR) * R)), code: 'break_even', reason: `${m.breakEvenR} R reached, stop to entry plus costs` });
  }
  if (m.tp1R > 0 && m.tp2R > 0 && bestR >= m.tp2R) want.push({ sl: at(m.tp1R), code: 'after_tp2', reason: 'TP2 reached, stop to TP1' });
  if (m.lockFraction > 0 && bestR >= m.lockFromR) want.push({ sl: p.entry + s * m.lockFraction * bestR * R, code: 'lock_profit', reason: 'part of the profit locked in' });
  if (A > 0 && m.trailMode !== 'off' && bestR >= Math.max(m.breakEvenR, m.trailStartR)) {
    const trail = Math.max(Math.min(m.trailAtr, m.trailMinAtr), m.trailAtr - m.trailTightenPerR * Math.max(0, bestR - m.trailStartR));
    if (m.trailMode === 'atr') want.push({ sl: best - s * trail * A, code: 'trail_atr', reason: `trailing ${Number(trail.toFixed(1))} ATR behind the best price` });
    else {
      const sw = findSwings(all, cfg.patterns.bosSwing, cfg.patterns.bosSwing); const l = (s > 0 ? sw.lows : sw.highs).filter((q) => all[q.index].time >= p.openedAt); const q = l[l.length - 1];
      if (q) want.push({ sl: q.price - s * m.trailStructureBufferAtr * A + cost, code: 'trail_structure', reason: 'trailing behind the last confirmed swing' });
    }
  }
  if (A > 0 && cfg.news.tightenStops && nowR >= cfg.news.tightenMinR) { const w = checkNews(p.symbol, spec, newsEvents, now, cfg); if (w.active.length) want.push({ sl: nowPrice - s * cfg.news.tightenAtr * A, code: 'news_tighten', reason: w.detail }); }

  const round = (v) => (spec && isNum(spec.tickSize) && spec.tickSize > 0 && Number.isInteger(spec.digits) ? roundPrice(v, spec, -s) : v);
  const gap = Math.max(spec && isNum(spec.minStopDistance) ? spec.minStopDistance : 0, 0);
  // A stop at or past the present price would be refused by the broker, so that candidate waits for the next check.
  const ok = want.map((w) => ({ ...w, sl: round(w.sl) })).filter((w) => w.sl > 0 && s * (w.sl - p.sl) > 0 && s * (nowPrice - w.sl) > gap).sort((a, b) => s * (b.sl - a.sl));
  const top = ok[0];
  // Close to the target and still running: the target moves on, but only together with a stop that already protects most of the profit.
  if (m.extendMax > 0 && has && isNum(p.tp) && p.tp > 0 && (p.extended || 0) < m.extendMax) {
    const goal = s * (p.tp - p.entry) / R; const c = all[n]; const e = averages;
    const strong = s * (c.close - e[0][n]) > 0 && s * (e[0][n] - e[1][n]) > 0 && s * (e[0][n] - e[0][n - 3]) > 0.2 * A && s * (c.close - (c.high + c.low) / 2) > 0;
    const sl = Math.max(s * round(p.entry + s * m.extendLock * nowR * R), s * p.sl, top ? s * top.sl : -Infinity) * s;
    if (goal > 0 && strong && nowR >= m.extendAtPart * goal && nowR < goal && s * (nowPrice - sl) > gap) return [...actions, { type: 'moveTarget', code: 'let_run', tp: round(p.tp + s * m.extendByR * R), sl, reason: 'strong move, target further away and profit protected' }];
  }
  // Break-even is never skipped as "too small a step": it is the move that takes the risk off.
  const crossesEntry = top && s * (p.sl - p.entry) < 0 && s * (top.sl - p.entry) >= 0;
  if (top && (crossesEntry || s * (top.sl - p.sl) >= m.minStepAtr * (A || 0))) actions.push({ type: 'moveStop', code: top.code, sl: top.sl, reason: top.reason });
  return actions;
}

/**
 * Is there still life in the trade? Five signs that there is not, read from candles up to and including index i:
 *   turned    price and the short average are on the wrong side of the longer one
 *   bigger    so is the bigger direction (a five times longer average, by where it stands and where it goes)
 *   stalled   no new best price for six candles
 *   broken    a candle closed beyond the last turning point that held the trade up
 *   too far   the target is further away than price usually travels in the time that is left
 * One candle in the trade's favour larger than half an ATR counts as a sign of life, whatever the rest says.
 */
function deadSigns({ all, i, s, A, position: p, cfg, averages, left }) {
  const [fast, slow, big] = averages; const c = all[i]; if (slow[i] === null || !(A > 0)) return null;
  if (s * (c.close - c.open) > 0.5 * A) return [];
  const out = []; if (s * (c.close - slow[i]) < 0 && s * (fast[i] - slow[i]) < 0) out.push('turned');
  if (big[i] !== null && big[i - 6] != null && s * (c.close - big[i]) < 0 && s * (big[i] - big[i - 6]) < 0) out.push('bigger');
  let best = -1; for (let k = 0; k <= i; k++) if (all[k].time >= p.openedAt && (best < 0 || (s > 0 ? all[k].high >= all[best].high : all[k].low <= all[best].low))) best = k; if (best >= 0 && i - best >= 6) out.push('stalled');
  const sw = findSwings(all.slice(0, i + 1), cfg.patterns.bosSwing, cfg.patterns.bosSwing); const l = s > 0 ? sw.lows : sw.highs; const q = l[l.length - 1]; if (q && s * (c.close - q.price) < 0) out.push('broken');
  if (isNum(p.tp) && p.tp > 0 && s * (p.tp - c.close) > 0.8 * A * Math.sqrt(Math.max(1, left))) out.push('too far');
  return out;
}

/** The prices of TP1 and TP2 of a trade, for the screens. null when its style has one target only. */
function targetsOf({ mode, side, entry, initialSl, spec }) {
  const pr = profileOf(mode); const m = pr && pr.over.manage; const s = side === 'buy' ? 1 : -1; const R = s * (entry - initialSl);
  if (!m || !(m.tp1R > 0) || !(m.tp2R > 0) || !(R > 0)) return null;
  return [m.tp1R, m.tp2R].map((x) => { const v = entry + s * x * R; return spec && Number.isInteger(spec.digits) ? Number(v.toFixed(spec.digits)) : v; });
}
module.exports = { targetsOf, manageOpenTrade, deadSigns };
