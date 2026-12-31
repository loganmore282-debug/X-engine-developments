'use strict';
/**
 * The context report: what every module sees on one symbol, one vote per module, a score and a plain-English summary.
 *
 * vote: -1 (speaks for lower prices) to 1 (higher prices); 0 = nothing to say; null = could not be judged.
 * score: mean of the votes of all modules that are switched on, -100 to 100, equal weights. It is a description. It has
 * not been shown to predict anything, which is why by default nothing here can block or cause a trade.
 */
const { closedCandles, makeFrame, TF_MS } = require('../candles');
const { findSwings, buildZones, assignRoles } = require('../levels');
const { checkSession, symbolCurrencies } = require('../sessions');
const { ORDER, resample, trendMap } = require('./timeframes');
const { structureEvents } = require('./structure');
const K = require('./keyLevels'); const { detectChartPatterns } = require('./chartPatterns'); const { detectCandles } = require('./candlePatterns');
const M = require('./momentum'); const SM = require('./smartMoney'); const V = require('./volatility'); const X = require('./crossMarket');

const clamp = (v) => Math.max(-1, Math.min(1, v)); const sgn = (side) => (side === 'buy' ? 1 : side === 'sell' ? -1 : 0); const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/** Closed candles per timeframe: the ones supplied, and the missing ones built from the nearest lower timeframe. */
function loadAll(candles, now, cfg) {
  const got = {}; const notes = [];
  for (const tf of ORDER) if (Array.isArray(candles[tf]) && candles[tf].length) { const r = closedCandles(candles[tf], tf, now, cfg.data.maxCandles); if (r.ok && r.candles.length) got[tf] = r.candles; else if (!r.ok) notes.push(r.detail); }
  const native = Object.keys(got);
  for (const tf of ORDER) {
    if (got[tf]) continue; const src = native.filter((s) => TF_MS[s] < TF_MS[tf]).pop(); if (!src) continue;
    const c = resample(got[src], src, tf, { sessionOpenUtc: cfg.analysis.dayOpenUtcHour, now }).filter((q) => !q.forming && !q.partial); if (c.length) got[tf] = c;
  }
  return { got, native, notes };
}

/** Buckets of a period including the running one. Its OPEN is known from the first second, so using it is not look-ahead. */
function periods(data, tf, now, cfg) { const src = (tf === 'MN' ? ['H4', 'D1'] : ['H1', 'M30', 'M15', 'H4', 'M5']).find((s) => data.native.includes(s) && data.got[s].length * TF_MS[s] >= 1.5 * TF_MS[tf]); return src ? resample(data.got[src], src, tf, { sessionOpenUtc: cfg.analysis.dayOpenUtcHour, now }) : []; }

/**
 * { symbol, spec, candles: { any of M1..MN }, now, config (validated), market?: { timeframe, candles: { SYMBOL: [...] } } }
 */
function analyzeContext({ symbol, spec, candles, now, cfg, market }) {
  const on = cfg.analysis.modules; const data = loadAll(candles || {}, now, cfg); const g = data.got; const frames = {};
  for (const tf of ORDER) if (g[tf]) frames[tf] = makeFrame(tf, g[tf], cfg);
  const pickTf = (l) => l.find((tf) => g[tf] && g[tf].length >= 60); const sTf = pickTf(['H1', 'M30', 'M15', 'M5']); const tTf = pickTf(['M15', 'M5', 'H1']);
  const out = { symbol, ok: false, setupTimeframe: sTf || null, triggerTimeframe: tTf || null, modules: {}, score: 0, session: checkSession(now, cfg), summary: '', notes: data.notes };
  if (!sTf || !tTf) { out.summary = 'Not enough candles to describe the market.'; return out; }
  const S = frames[sTf]; const Tr = frames[tTf]; const sAtr = S.atr()[S.last]; const tAtr = Tr.atr()[Tr.last]; const close = Tr.closes[Tr.last];
  if (!(sAtr > 0) || !(tAtr > 0)) { out.summary = 'Price is not moving.'; return out; }
  const sSw = findSwings(S.candles, cfg.zones.swingLeft, cfg.zones.swingRight); const zones = assignRoles(buildZones(S.candles, sSw, sAtr, cfg), close, Tr.closes).map((z) => ({ ...z, timeframe: sTf })); const cur = symbolCurrencies(symbol, spec);
  const say = {}; const put = (name, vote, body, veto = null) => { out.modules[name] = { mode: on[name], vote, veto, ...body }; };
  // Levels are also needed for the location of candle patterns, whatever the switch of the levels module says.
  const dayP = K.periodLevels(periods(data, 'D1', now, cfg), 'day'); const fib = K.fibonacci(S.candles, sSw, sAtr);

  let map = null;
  if (on.trendMap !== 'off') {
    const wanted = ['M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN']; map = trendMap(Object.fromEntries(wanted.filter((t) => frames[t]).map((t) => [t, frames[t]])), cfg);
    put('trendMap', map.known ? clamp(map.alignment / 100) : null, map);
    const words = { up: 'uptrend', down: 'downtrend', range: 'no clear trend' }; const groups = [];
    for (const s of map.states) { if (s.state === 'unknown') continue; const w = words[s.state]; const l = groups[groups.length - 1]; if (l && l.w === w) l.t.push(s.timeframe); else groups.push({ w, t: [s.timeframe] }); }
    say.trend = groups.map((q) => `${q.t.length > 1 ? `${q.t.slice(0, -1).join(', ')} and ${q.t[q.t.length - 1]}` : q.t[0]} ${q.w}`).join(', ');
  }
  const trendOf = (tf) => { const s = map && map.states.find((q) => q.timeframe === tf); return s ? s.state : 'range'; };

  if (on.levels !== 'off') {
    const week = K.periodLevels(periods(data, 'W1', now, cfg), 'week'); const month = K.periodLevels(periods(data, 'MN', now, cfg), 'month'); const asia = K.asianRange(Tr.candles, TF_MS[tTf], now, cfg); const pv = dayP.previous ? K.pivots(dayP.previous) : null;
    const levels = [...dayP.levels, ...week.levels, ...month.levels, ...(asia ? [{ price: asia.high, kind: 'Asian range high', group: 'asia' }, { price: asia.low, kind: 'Asian range low', group: 'asia' }] : []), ...(spec ? K.roundNumbers(close, cur, spec, sAtr) : []), ...(pv ? Object.entries(pv).flatMap(([m, o]) => Object.entries(o).map(([k, price]) => ({ price, kind: `${m} pivot ${k}`, group: 'pivots' }))) : []), ...(fib ? fib.levels : [])];
    const all = K.confluenceZones(levels, zones, close, 0.5 * sAtr); const strong = all.filter((z) => z.points >= 3);
    const near = strong.filter((z) => z.distance <= sAtr).sort((a, b) => a.distance - b.distance)[0] || null;
    // A strong level just under price favours holding, one just above favours rejection; standing in it says neither.
    put('levels', near ? (near.role === 'support' ? 0.5 : near.role === 'resistance' ? -0.5 : 0) : 0, { zones: all.filter((z) => z.points >= 2).slice(0, 12), nearest: near, levels, pivots: pv, fibonacci: fib });
    if (near) say.level = `price ${near.role === 'at price' ? 'at' : near.role === 'support' ? 'just above' : 'just below'} a level confirmed by ${near.points} methods`;
    if (fib && fib.retraced > 0.3 && fib.retraced < 0.85) say.fib = `${sTf} pullback of ${fib.retraced.toFixed(2)} into the last ${fib.side === 'buy' ? 'rise' : 'fall'}`;
  }

  if (on.chartPatterns !== 'off') {
    const list = [];
    for (const tf of new Set([g.H4 && g.H4.length >= 60 ? 'H4' : sTf, sTf])) { const f = frames[tf]; const sw = tf === sTf ? sSw : findSwings(f.candles, cfg.zones.swingLeft, cfg.zones.swingRight); detectChartPatterns(f.candles, sw, f.atr()).forEach((p) => list.push({ timeframe: tf, ...p })); }
    const live = list.filter((p) => ['broken', 'retested'].includes(p.status) && !p.targetHit && p.age <= 20); const shown = list.filter((p) => p.age <= 40).slice(0, 10);
    put('chartPatterns', clamp(mean(live.map((p) => sgn(p.side)))), { patterns: shown });
    const top = live[0] || shown.find((p) => p.status === 'forming'); if (top) say.pattern = `${top.timeframe} ${top.name} ${top.status}`;
  }

  if (on.candles !== 'off') {
    const found = detectCandles(Tr.candles, tAtr, zones); const good = found.filter((p) => p.valid);
    put('candles', clamp(mean(good.map((p) => sgn(p.side)))), { patterns: found }); if (good.length) say.candle = `${tTf} ${good.map((p) => p.name).join(' and ')}${good.some((p) => p.atLevel) ? ' at a zone' : ''}`;
  }

  if (on.momentum !== 'off') {
    const rsi = S.rsi(); const macd = S.macd().line; const div = [...M.divergence(S.candles, sSw, rsi, sAtr, M.RSI_DIFF, 'RSI'), ...M.divergence(S.candles, sSw, macd, sAtr, 0, 'MACD')]; const don = M.donchian(S.candles); const st = M.stochastic(S.candles.slice(-60)); const c = M.cci(S.candles.slice(-60)); const r = M.roc(S.closes); const e = (a) => a[a.length - 1]; const tr = trendOf(sTf);
    put('momentum', div.length ? clamp(mean(div.map((d) => sgn(d.side)))) : don && don.breakout ? 0.5 * sgn(don.breakout) : 0, { divergences: div, donchian: don, rsi: e(rsi), rsiState: M.oscillatorState(e(rsi), 30, 70, tr), stochastic: { k: e(st.k), d: e(st.d) }, stochasticState: M.oscillatorState(e(st.k), 20, 80, tr), cci: e(c), roc: e(r) });
    if (div.length) say.momentum = `${div[0].type} ${div[0].side === 'buy' ? 'bullish' : 'bearish'} ${div[0].indicator} divergence on ${sTf}`;
  }

  if (on.smartMoney !== 'off') {
    const atrs = S.atr(); const eq = SM.equalLevels(S.candles, sSw, sAtr); const ob = SM.orderBlocks(S.candles, atrs); const fvg = SM.fairValueGaps(S.candles, atrs);
    const lv = [...sSw.highs.slice(-10).map((p) => ({ price: p.price, side: 'high', from: p.confirmedAt, kind: 'swing high' })), ...sSw.lows.slice(-10).map((p) => ({ price: p.price, side: 'low', from: p.confirmedAt, kind: 'swing low' }))];
    if (dayP.previous && dayP.currentStart !== null) { const k = S.candles.findIndex((q) => q.time >= dayP.currentStart); if (k > 0) lv.push({ price: dayP.previous.high, side: 'high', from: k - 1, kind: 'previous day high' }, { price: dayP.previous.low, side: 'low', from: k - 1, kind: 'previous day low' }); }
    const sw = SM.sweeps(S.candles, lv, sAtr);
    const usable = ob.filter((o) => o.status !== 'broken'); const inside = usable.filter((o) => close >= o.low - 0.1 * sAtr && close <= o.high + 0.1 * sAtr);
    put('smartMoney', clamp(mean([...sw.slice(0, 1), ...inside.slice(-1)].map((q) => sgn(q.side)))), { equalLevels: eq, sweeps: sw, orderBlocks: usable.slice(-8), insideBlock: inside[inside.length - 1] || null, fairValueGaps: fvg.filter((f) => f.status !== 'filled').slice(-8), premiumDiscount: SM.premiumDiscount(sSw, close), structure: structureEvents(S.candles, sSw) });
    const w = []; if (inside.length) w.push(`in a ${inside[inside.length - 1].kind} zone`); if (sw.length) w.push(`${sw[0].kind} swept`); if (w.length) say.smart = `${sTf} price ${w.join(', ')}`;
  }

  if (on.volatility !== 'off') {
    const pct = V.percentile(S.atr()); const comp = V.compression(S); const story = V.sessionStory(Tr.candles, TF_MS[tTf], now, cfg); const lb = story.londonBreakout;
    put('volatility', lb && lb.holds ? 0.5 * sgn(lb.side) : 0, { atrPercentile: pct, compression: comp, profile: V.sessionProfile(S.candles.slice(-500), cfg), gaps: V.gaps(S.candles, S.atr(), TF_MS[sTf]).slice(-5), shocks: V.shockCandles(Tr.candles, Tr.atr(), cfg.regime.spikeCandleAtr).slice(-5), ...story }, pct !== null && pct > cfg.analysis.maxAtrPercentile ? `volatility is higher than in ${pct.toFixed(0)} percent of its history` : null);
    say.vol = `volatility ${pct === null ? 'unknown' : pct >= 80 ? 'high' : pct <= 20 ? 'low' : 'normal'}${comp && comp.state === 'compressed' ? ' and compressed' : ''}${lb && lb.holds ? `, Asian range broken ${lb.side === 'buy' ? 'upwards' : 'downwards'}` : ''}`;
  }

  if (on.crossMarket !== 'off') {
    const mk = market && market.candles && TF_MS[market.timeframe || 'H1'] ? X.currencyStrength(market.candles, market.timeframe || 'H1', now, symbol) : null; const st = mk ? mk.strength : {}; const pair = cur && cur.length === 2 ? [st[cur[0]], st[cur[1]]] : [undefined, cur ? st[cur[0]] : undefined];
    const known = pair.some((v) => v !== undefined); const index = cur && cur.length === 1;
    // Indices follow risk appetite rather than the dollar.
    const vote = !mk ? null : index ? (mk.riskScore === null ? null : clamp(mk.riskScore / 2)) : known ? clamp(((pair[0] || 0) - (pair[1] || 0)) / 2) : null; put('crossMarket', vote, mk || { note: 'no other markets supplied' });
    if (mk) { const w = Object.keys(st).sort().filter((c) => Math.abs(st[c]) >= 0.75).map((c) => `${c} ${st[c] > 0 ? 'strong' : 'weak'}`); if (mk.risk === 'risk-on' || mk.risk === 'risk-off') w.push(mk.risk); if (w.length) say.cross = w.join(', '); }
  }

  const votes = Object.values(out.modules).map((m) => m.vote).filter((v) => v !== null); out.ok = true; out.score = Math.round(100 * mean(votes));
  const session = out.session.ok ? `${out.session.active.join(' and ')} session` : out.session.detail;
  out.summary = [say.trend, [say.fib, say.smart, say.level].filter(Boolean).join(', '), say.pattern, say.candle, say.momentum, say.cross, say.vol, session].filter(Boolean).join('; ') + '.';
  return out;
}

/** Reasons for which modules set to "filter" (and the minimum score) stand against a trade. */
function contextBlocks(ctx, side, cfg) {
  const s = sgn(side); const out = [];
  if (!ctx.ok) return Object.values(cfg.analysis.modules).includes('filter') || cfg.analysis.minScore > -100 ? [{ code: 'context_unknown', detail: 'a context filter is on but the context could not be computed' }] : [];
  for (const [name, m] of Object.entries(ctx.modules)) {
    if (m.mode !== 'filter') continue;
    if (m.vote !== null && s * m.vote <= -cfg.analysis.filterVote && s * m.vote < 0) out.push({ code: `context_${name}`, detail: `${name} speaks against a ${side} (vote ${m.vote.toFixed(2)})` }); if (m.veto) out.push({ code: `context_${name}`, detail: m.veto });
  }
  if (cfg.analysis.minScore > -100 && s * ctx.score < cfg.analysis.minScore) out.push({ code: 'context_score', detail: `context score ${s * ctx.score} is below ${cfg.analysis.minScore}` });
  return out;
}

module.exports = { analyzeContext, contextBlocks, loadAll };
