'use strict';
/**
 * Stop loss and take profit. Everything is measured in ATR and price structure, so the same code gives a few pips on
 * EURUSD and hundreds of points on US30.
 *
 * Candles are BID prices. A buy opens at ask (bid + spread) and closes at bid; a sell opens at bid and closes at ask.
 * A sell's stop therefore has to sit one spread higher, or the spread alone would trigger it.
 */
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** null when the spec is usable, otherwise what is wrong with it. */
function specProblem(spec) {
  if (!spec || typeof spec !== 'object') return 'symbol spec is missing';
  for (const k of ['tickSize', 'tickValue', 'contractSize', 'minLot', 'maxLot', 'lotStep']) if (!isNum(spec[k]) || spec[k] <= 0) return `symbol spec: ${k} is missing or not above zero`;
  if (!Number.isInteger(spec.digits) || spec.digits < 0 || spec.digits > 10) return 'symbol spec: digits is missing or wrong';
  if (spec.maxLot < spec.minLot) return 'symbol spec: maxLot is below minLot';
  return null;
}

/** Round to a tradable price. dir: 1 up, -1 down, 0 nearest. */
function roundPrice(price, spec, dir = 0) {
  const n = price / spec.tickSize; const r = dir > 0 ? Math.ceil(n - 1e-6) : dir < 0 ? Math.floor(n + 1e-6) : Math.round(n);
  return Number((r * spec.tickSize).toFixed(spec.digits));
}

/**
 * zones must already carry their role for the present price.
 * Returns { ok, code?, detail?, entry, sl, tp, rr, notes[] }.
 */
function buildStops({ side, close, spread, atr, extreme, zones, cfg, spec }) {
  const st = cfg.stops; const s = side === 'buy' ? 1 : -1; const notes = []; const buf = st.bufferAtr * atr;
  const entry = roundPrice(side === 'buy' ? close + spread : close, spec);
  const cost = side === 'sell' ? spread : 0; const far = side === 'buy' ? Math.min : Math.max;
  // The same edge serves two purposes. Buy: a support's low is its far side (stop goes below), a resistance's low is
  // the first part price meets (target stays below). Mirrored for a sell.
  const edge = (z) => (side === 'buy' ? z.low : z.high);

  // Beyond the pullback or wick, but never nearer than k ATR.
  let sl = far(extreme - s * buf + cost, entry - s * st.slAtr * atr + cost);
  // A stop INSIDE a protecting zone gets hit by an ordinary retest of that zone: put it behind the zone if affordable.
  for (const z of zones.filter((q) => q.role === (side === 'buy' ? 'support' : 'resistance')).sort((a, b) => s * (edge(b) - edge(a)))) {
    if (sl >= z.low - buf && sl <= z.high + buf) { const w = far(sl, edge(z) - s * buf + cost); if (Math.abs(entry - w) <= st.maxSlAtr * atr && w !== sl) { sl = w; notes.push('stop moved behind the zone'); } }
  }
  // Costs are the same for a small and a large move, so a small one is not worth them: widen stop and target together.
  const costs = spread + (isNum(spec.commissionPerLot) && spec.commissionPerLot > 0 ? spec.commissionPerLot * spec.tickSize / spec.tickValue : 0); let least = st.minCostMultiple * costs / st.rewardRisk;
  if (st.capCosts) least = Math.min(least, st.maxSlAtr * atr);   // demo without limits: as wide as the style allows, but not refused
  if (st.maxCostAtr > 0 && costs > st.maxCostAtr * atr) return { ok: false, code: 'costs_too_high', detail: `spread and commission are ${(costs / atr).toFixed(2)} ATR, at most ${st.maxCostAtr} makes sense here`, entry, sl: null, tp: null, rr: null, notes };
  if (Math.abs(entry - sl) < least) {
    if (least > st.maxSlAtr * atr) return { ok: false, code: 'costs_too_high', detail: `spread and commission are ${(costs / atr).toFixed(2)} ATR, too much for a move this small`, entry, sl: null, tp: null, rr: null, notes };
    sl = entry - s * least; notes.push('stop and target widened to be worth the costs');
  }
  sl = roundPrice(sl, spec, -s);
  const risk = Math.abs(entry - sl);
  const out = { ok: false, entry, sl, tp: null, rr: null, notes };
  const no = (code, detail) => ({ ...out, code, detail });
  if (!(risk > 0) || !(sl > 0)) return no('bad_stop', 'no sensible stop could be placed');
  if (risk > st.maxSlAtr * atr + spread + spec.tickSize) return no('stop_too_wide', `the structure needs a stop of ${(risk / atr).toFixed(1)} ATR, limit ${st.maxSlAtr}`);
  if (isNum(spec.minStopDistance) && risk < spec.minStopDistance) return no('stop_too_close_for_broker', 'the broker does not allow a stop this close');

  if (st.maxCostPart > 0 && costs > st.maxCostPart * risk) return no('costs_too_high', `spread and commission are ${(100 * costs / risk).toFixed(1)} percent of the risk, at most ${(100 * st.maxCostPart).toFixed(0)} makes sense here`);

  // Never buy into resistance or sell into support.
  const opp = zones.filter((z) => z.role === 'both' || z.role === (side === 'buy' ? 'resistance' : 'support')).map((z) => ({ z, dist: z.inside ? 0 : s * (edge(z) - entry) })).sort((a, b) => a.dist - b.dist)[0];
  let tp = entry + s * st.rewardRisk * risk;
  if (opp) {
    const label = side === 'buy' ? 'resistance' : 'support';
    if (opp.dist < cfg.zones.minDistanceAtr * atr) return no('into_opposing_zone', `entry is ${Math.max(0, opp.dist / atr).toFixed(1)} ATR from ${label}`);
    // Leave the target just in front of the zone: orders waiting there often turn price before it is reached. A sell's
    // target is filled at ask, so it also needs the spread.
    const stopShort = edge(opp.z) - s * (buf + cost); const room = s * (stopShort - entry) / risk;
    if (room < st.minRewardRisk) return no('no_room_to_target', `only ${room.toFixed(2)} R of room to ${label}, ${st.minRewardRisk} needed`);
    if (!st.fullTarget && s * (tp - stopShort) > 0) { tp = stopShort; notes.push(`target placed in front of ${label}`); }
  }
  tp = roundPrice(tp, spec, 0);
  if (!(tp > 0) || s * (tp - entry) <= 0) return no('bad_target', 'no sensible target could be placed');
  return { ...out, ok: true, tp, rr: Number((Math.abs(tp - entry) / risk).toFixed(4)) };
}

module.exports = { buildStops, roundPrice, specProblem, isNum };
