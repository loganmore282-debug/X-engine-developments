'use strict';
/**
 * Price-action confirmation on the last CLOSED trigger candle. An indicator touching a level says where a reaction
 * could happen; one of these candles says that buyers or sellers actually did react.
 */
const body = (c) => Math.abs(c.close - c.open);

/** The body swallows the previous, opposite body and is big enough to matter: control changed hands in one candle. */
function engulfing(prev, cur, atr, p) {
  if (!prev || !cur || !(atr > 0) || body(cur) < p.engulfMinBodyAtr * atr || body(prev) < p.engulfPrevMinBodyAtr * atr || body(cur) <= body(prev)) return null;
  if (prev.close < prev.open && cur.close > cur.open && cur.open <= prev.close && cur.close >= prev.open) return 'buy';
  if (prev.close > prev.open && cur.close < cur.open && cur.open >= prev.close && cur.close <= prev.open) return 'sell';
  return null;
}

/** Price went somewhere and was thrown back: long wick one side, small body closing at the other end. */
function pinBar(c, atr, p) {
  const range = c ? c.high - c.low : 0;
  if (!(atr > 0) || !(range > 0) || range < p.pinMinRangeAtr * atr) return null;
  const up = c.high - Math.max(c.open, c.close); const down = Math.min(c.open, c.close) - c.low; const b = body(c);
  const ok = (wick, other, closeFromEnd) => wick >= p.pinWickToBody * b && wick >= p.pinWickToRange * range && other <= p.pinOppositeWick * range && closeFromEnd <= p.pinCloseLocation * range;
  if (ok(down, up, c.high - c.close)) return 'buy';
  if (ok(up, down, c.close - c.low)) return 'sell';
  return null;
}

/**
 * First close beyond the last swing that was already confirmed BEFORE this candle. Only the first close counts: later
 * candles above the level are not new information. A wick through the level is not a break either.
 */
function breakOfStructure(candles, i, swings, atr, p) {
  if (!(atr > 0) || i < 1) return null;
  const lastKnown = (list) => { for (let k = list.length - 1; k >= 0; k--) if (list[k].confirmedAt < i) return list[k]; return null; };
  const h = lastKnown(swings.highs); const l = lastKnown(swings.lows); const buf = p.bosBufferAtr * atr; const now = candles[i].close; const before = candles[i - 1].close;
  if (h && now > h.price + buf && before <= h.price + buf) return { side: 'buy', level: h.price };
  if (l && now < l.price - buf && before >= l.price - buf) return { side: 'sell', level: l.price };
  return null;
}

/** All patterns completed by candle i. */
function detectPatterns(candles, i, atr, swings, p) {
  const out = []; const e = engulfing(candles[i - 1], candles[i], atr, p); const pin = pinBar(candles[i], atr, p); const b = breakOfStructure(candles, i, swings, atr, p);
  if (e) out.push({ name: e === 'buy' ? 'bullish engulfing' : 'bearish engulfing', side: e });
  if (pin) out.push({ name: pin === 'buy' ? 'bullish pin bar' : 'bearish pin bar', side: pin });
  if (b) out.push({ name: b.side === 'buy' ? 'break of structure up' : 'break of structure down', side: b.side, level: b.level });
  return out;
}

module.exports = { engulfing, pinBar, breakOfStructure, detectPatterns };
