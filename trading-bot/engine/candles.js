'use strict';
/**
 * Candle checking. A candle is { time, open, high, low, close, volume?, forming? }: time = OPEN time, UTC milliseconds;
 * prices = BID prices, as MT5 charts show them.
 *
 * This is the gate against look-ahead: a candle only gets in once it is finished at the moment `now`.
 */
const { ema, rsi, atr, adx, macd, bollinger } = require('./indicators');

const DAY = 86400000;
const TF_MS = { M1: 60000, M5: 300000, M15: 900000, M30: 1800000, H1: 3600000, H4: 14400000, D1: DAY, W1: 7 * DAY, MN: 30 * DAY };

/**
 * Start of the candle of timeframe tf that contains time t. openHour = UTC hour at which the trading day begins (FX:
 * about 22, 17:00 New York; 0 = calendar day). Weeks begin on Sunday at that hour, so Sunday evening belongs to the NEW
 * week. A day that begins at or after noon carries the date of the next calendar day, which decides its month.
 */
function bucketStart(t, tf, openHour = 0) {
  const o = openHour * 3600000;
  if (tf === 'W1') return Math.floor((t - o + 4 * DAY) / (7 * DAY)) * 7 * DAY - 4 * DAY + o; // 1 January 1970 was a Thursday
  if (tf === 'MN') { const shift = openHour >= 12 ? DAY : 0; const d = new Date(t - o + shift); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) + o - shift; }
  if (tf === 'D1' || tf === 'H4') return Math.floor((t - o) / TF_MS[tf]) * TF_MS[tf] + o;
  return Math.floor(t / TF_MS[tf]) * TF_MS[tf];
}
/** Moment at which a candle opened at t is finished. Months differ in length. */
const closeTime = (t, tf) => (tf === 'MN' ? bucketStart(t + 32 * DAY, 'MN', new Date(t).getUTCHours()) : t + TF_MS[tf]);

function closedCandles(raw, tf, now, max) {
  if (!Array.isArray(raw)) return { ok: false, code: 'missing_timeframe', detail: `${tf} candles are missing` };
  const ms = TF_MS[tf]; const month = tf === 'MN'; const out = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    const bad = (why) => ({ ok: false, code: 'bad_candles', detail: `${tf} candle ${i}: ${why}` });
    if (!c || typeof c !== 'object') return bad('not an object');
    if (!Number.isFinite(c.time)) return bad('time is not a number');
    if (c.time < 1e11) return bad('time must be in milliseconds');
    if (c.forming === true || (month ? closeTime(c.time, tf) : c.time + ms) > now) continue;
    if (![c.open, c.high, c.low, c.close].every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)) return bad('a price is missing or not a number');
    if (c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close)) return bad('high or low does not contain open and close');
    if (out.length && c.time <= out[out.length - 1].time) return bad('candles are not in time order, or one is repeated');
    out.push(c);
  }
  return { ok: true, candles: out.length > max ? out.slice(-max) : out };
}

/** Candles plus their indicators, each computed at most once and only if a rule asks for it. */
function makeFrame(tf, candles, cfg) {
  const memo = new Map();
  const once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  const closes = candles.map((c) => c.close);
  return {
    tf, candles, closes, last: candles.length - 1,
    ema: (p) => once('ema' + p, () => ema(closes, p)),
    atr: () => once('atr', () => atr(candles, cfg.stops.atrPeriod)),
    rsi: () => once('rsi', () => rsi(closes, cfg.range.rsiPeriod)),
    adx: () => once('adx', () => adx(candles, cfg.regime.adxPeriod)),
    macd: () => once('macd', () => macd(closes, cfg.momentum.macdFast, cfg.momentum.macdSlow, cfg.momentum.macdSignal)),
    bb: () => once('bb', () => bollinger(closes, cfg.regime.bbPeriod, cfg.regime.bbStdDev)),
  };
}

/** Build a higher timeframe from a lower one, on UTC boundaries. Used by the backtester and tests. */
function aggregate(candles, tf) {
  const ms = TF_MS[tf]; const out = [];
  for (const c of candles) {
    const t = Math.floor(c.time / ms) * ms; const g = out[out.length - 1];
    if (g && g.time === t) { g.high = Math.max(g.high, c.high); g.low = Math.min(g.low, c.low); g.close = c.close; g.volume += c.volume || 0; } else out.push({ time: t, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume || 0 });
  }
  return out;
}

/**
 * Candles of timeframe tf that end exactly at `end`, also between two full quarters: at 10:07 the last M5 candle runs from 10:02 to 10:07.
 * Lets a runner look every minute without shrinking the candles (a 1-minute candle is hardly larger than the spread).
 * At a full boundary the result is the same as aggregate().
 */
function rolling(candles, tf, end) {
  const ms = TF_MS[tf]; const out = [];
  for (const c of candles) {
    if (c.time >= end) break;
    const t = end - Math.ceil((end - c.time) / ms) * ms; const g = out[out.length - 1];
    if (g && g.time === t) { g.high = Math.max(g.high, c.high); g.low = Math.min(g.low, c.low); g.close = c.close; g.volume += c.volume || 0; } else out.push({ time: t, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume || 0 });
  }
  return out;
}

module.exports = { rolling, TF_MS, bucketStart, closeTime, closedCandles, makeFrame, aggregate };
