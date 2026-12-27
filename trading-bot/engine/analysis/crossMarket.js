'use strict';
/** Strength of currencies and correlation between symbols, from the candles of several markets. */
const { closedCandles } = require('../candles');
const { symbolCurrencies } = require('../sessions');
const LOOKBACK = 24; const RISK = ['US30', 'NAS100', 'BTCUSD']; const METAL = 'XAUUSD';

const returns = (c) => { const out = []; for (let i = 1; i < c.length; i++) out.push(Math.log(c[i].close / c[i - 1].close)); return out; };
/** Move over the last 24 candles in units of what is normal for this market, so that gold and EURUSD can be compared. */
function normalisedMove(candles) {
  if (candles.length < 60) return null; const r = returns(candles.slice(-201)); const sd = Math.sqrt(r.reduce((s, x) => s + x * x, 0) / r.length); if (!(sd > 0)) return null;
  return Math.log(candles[candles.length - 1].close / candles[candles.length - 1 - LOOKBACK].close) / (sd * Math.sqrt(LOOKBACK));
}

/**
 * market = { SYMBOL: candles } of ONE timeframe. `exclude` leaves a symbol out: judging EURUSD by a euro strength that
 * was itself computed from EURUSD would only repeat its own chart.
 */
function currencyStrength(market, tf, now, exclude) {
  const got = {}; const strength = {}; const n = {}; const put = (c, v, w) => { strength[c] = (strength[c] || 0) + w * v; n[c] = (n[c] || 0) + w; };
  for (const sym of Object.keys(market || {}).sort()) {
    if (sym === exclude) continue; const r = closedCandles(market[sym], tf, now, 300); if (!r.ok) continue; const last = r.candles[r.candles.length - 1]; const z = last && now - last.time <= 4 * 86400000 ? normalisedMove(r.candles) : null; if (z === null) continue; got[sym] = z;
    if (RISK.includes(sym)) continue; const c = symbolCurrencies(sym); if (!c) continue;
    if (sym === METAL) put('USD', -z, 0.5); // gold falls when the dollar rises, but also has a life of its own: half weight
    else { put(c[0], z, 1); put(c[1], -z, 1); }
  }
  for (const c of Object.keys(strength)) strength[c] /= n[c];
  const risk = RISK.filter((s) => got[s] !== undefined).map((s) => got[s]); const riskScore = risk.length ? risk.reduce((a, b) => a + b, 0) / risk.length : null;
  return { strength, moves: got, riskScore, risk: riskScore === null ? 'unknown' : riskScore > 0.5 ? 'risk-on' : riskScore < -0.5 ? 'risk-off' : 'mixed' };
}

/** Pearson correlation of returns on candles both markets have. At least 50 common ones, otherwise null. */
function correlationMatrix(market, tf, now, bars = 200) {
  const syms = Object.keys(market || {}).sort(); const rets = {}; const out = {};
  for (const s of syms) { const r = closedCandles(market[s], tf, now, bars + 1); if (!r.ok) continue; const m = new Map(); for (let i = 1; i < r.candles.length; i++) m.set(r.candles[i].time, Math.log(r.candles[i].close / r.candles[i - 1].close)); rets[s] = m; }
  for (const a of Object.keys(rets)) {
    out[a] = {}; for (const b of Object.keys(rets)) {
      if (b < a && out[b]) { out[a][b] = out[b][a]; continue; } let n = 0; let sx = 0; let sy = 0; let xx = 0; let yy = 0; let xy = 0;
      for (const [t, x] of rets[a]) { const y = rets[b].get(t); if (y === undefined) continue; n++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; }
      const vx = xx - sx * sx / n; const vy = yy - sy * sy / n; out[a][b] = n >= 50 && vx > 0 && vy > 0 ? Math.max(-1, Math.min(1, (xy - sx * sy / n) / Math.sqrt(vx * vy))) : null;
    }
  }
  return out;
}

module.exports = { currencyStrength, correlationMatrix, normalisedMove };
