#!/usr/bin/env node
'use strict';
/**
 * Backtester. Replays history through the SAME analyzeSymbol, riskGate, sizeOrder and manageOpenTrade that would run
 * live, one closed trigger candle at a time. Where the candle does not say what happened first, the WORSE case is used:
 *   - a decision on candle i is filled at the OPEN of candle i+1, plus slippage;
 *   - stop and target inside one candle: the stop was hit first;
 *   - a gap through the stop fills at the gap, plus slippage; a gap through the target only pays the target;
 *   - a stop moved after candle i counts from candle i+1 on.
 * costs.swapPerYear: what holding over night costs, as a part of the price per year (0.035 = 3.5 percent), charged per calendar night on both sides: careful, because one side is often cheaper.
 * Not simulated: partial fills, requotes, changing spread inside a candle, several symbols at once.
 * The decision library is pure; only the command line part at the bottom reads files.
 */
const { analyzeSymbol, sizeOrder, riskGate, manageOpenTrade, applyEvidence } = require('./strategyEngine');
const { resolveConfig, validateConfig, configSchema, resolveMode, MODES, MODULES } = require('./config');
const { profileOf, fastConfig, freeConfig } = require('./fast');
const { TF_MS, aggregate, closeTime } = require('./candles');
const { resample } = require('./analysis/timeframes');
const { utcDay } = require('./sessions');
const { atr: atrOf } = require('./indicators');

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * data: { M15 | M5, H1?, H4? } full history, closed candles, UTC. Missing H1/H4 are built from the trigger candles.
 * costs: { spread (price units, or a function of the candle; a candle's own `spread` wins), slippage (price units per
 *   fill), commissionPerLot (round turn, account currency) }.
 * market: { timeframe, candles: { SYMBOL: [...] } }, only needed when the crossMarket module is a filter.
 * describe({ decision, candles, now, spread }): called for every signal; what it returns stays with the trade as `facts` (see learning.js).
 * smart: look after trades with the professional care of care.js. memo: a Map shared by two runs that differ only in that, so that signals are worked out once.
 * deep: the second look (evidence.js) decides about every signal and lets strong ones ride.
 * free: "No limits" of the demo accounts, as the runner applies it (fast.js freeConfig, riskGate, a minute of rest).
 * enterFrom: with `free`, the signal strength from which a trade is taken (strength.js).
 * from/to: only OPEN trades in this time window; earlier candles serve as warm-up.
 */
function runBacktest({ symbol, spec, data, config, mode, costs = {}, account = {}, risk = {}, newsEvents, market, describe, smart = false, deep = false, free = false, enterFrom, memo, from = -Infinity, to = Infinity, historyBars }) {
  const rc = resolveConfig(config, symbol); if (!rc.ok) throw new Error('config: ' + rc.errors.join('; '));
  // The written report changes no decision, so it is switched off here; so are modules that could not block anything.
  const A = rc.config.analysis; const filtering = A.minScore > -100 || Object.values(A.modules).includes('filter');
  const used = resolveMode(mode, rc.config); const fast = profileOf(used); const lean = validateConfig({ ...rc.config, analysis: { ...A, report: false, modules: Object.fromEntries(Object.entries(A.modules).map(([k, v]) => [k, v === 'report' && A.minScore === -100 ? 'off' : v])) } }).config;
  const cfg = free ? freeConfig(lean, used) : fastConfig(lean, used); const rest = fast ? (free ? fast.restMs || 60000 : fast.cooldownMs) : 0; const tf = fast && data[fast.frames[2]] ? fast.frames[2] : data.M15 ? 'M15' : 'M5'; const bars = data[tf]; if (!Array.isArray(bars) || !bars.length) throw new Error('M15 or M5 candles are needed');
  const ms = TF_MS[tf]; const keep = Math.min(historyBars || cfg.data.maxCandles, cfg.data.maxCandles);
  const series = { H1: data.H1 || aggregate(bars, 'H1'), H4: data.H4 || aggregate(bars, 'H4') }; if (fast) for (const k of fast.frames) if (k !== tf && TF_MS[k] > ms && !series[k]) series[k] = data[k] || aggregate(bars, k);
  if (filtering) for (const k of ['D1', 'W1']) series[k] = data[k] || resample(bars, tf, k, { sessionOpenUtc: A.dayOpenUtcHour }).filter((c) => !c.partial);
  const ptr = Object.fromEntries(Object.keys(series).map((k) => [k, 0])); const mTf = (market && market.timeframe) || 'H1'; const others = filtering && market ? Object.keys(market.candles) : []; const mPtr = Object.fromEntries(others.map((k) => [k, 0]));
  const slip = costs.slippage || 0; const commission = costs.commissionPerLot || 0; const fullSpec = { ...spec, commissionPerLot: commission };
  const spreadOf = (c) => (isNum(c.spread) ? c.spread : typeof costs.spread === 'function' ? costs.spread(c) : costs.spread || 0);
  const money = (dist, lots) => dist / spec.tickSize * spec.tickValue * lots; const atrs = atrOf(bars, cfg.stops.atrPeriod);
  const start = isNum(account.balance) ? account.balance : 10000; const leverage = account.leverage || 100;
  let balance = start; let pos = null; let pending = null; let dayStart = null; let lockState = null; let realised = 0; let peak = start; let maxDd = 0;
  const trades = []; const spreads = []; const skipped = {}; const skip = (codes) => codes.forEach((c) => { skipped[c] = (skipped[c] || 0) + 1; }); let analysed = 0; let closedAt = -Infinity;
  const floating = (bid, sp) => (pos ? money(pos.side === 'buy' ? bid - pos.entry : pos.entry - bid - sp, pos.lots) : 0);
  const mark = (equity) => { peak = Math.max(peak, equity); maxDd = Math.max(maxDd, 100 * (peak - equity) / peak); };

  const settle = (price, lots, time, why) => {
    const s = pos.side === 'buy' ? 1 : -1; const nights = Math.floor((time + 7200000) / 86400000) - Math.floor((pos.openedAt + 7200000) / 86400000); const net = money(s * (price - pos.entry) - pos.entry * (costs.swapPerYear || 0) / 365 * nights, lots) - commission * lots;
    balance += net; realised += net; pos.net += net; pos.lots = Number((pos.lots - lots).toFixed(8));
    if (pos.lots > 1e-9) return;
    trades.push({ id: pos.id, symbol, side: pos.side, strategy: pos.strategy, regime: pos.regime, condition: pos.condition, mode: pos.mode, pattern: pos.pattern, openedAt: pos.openedAt, closedAt: time, entry: pos.entry, exit: price, steps: pos.steps || 0, sl: pos.initialSl, tp: pos.tp, lots: pos.startLots, ...(pos.facts ? { facts: pos.facts } : {}), points: pos.points, strength: pos.strength, promising: pos.promising, ok: pos.ok, ride: !!pos.ride, r: pos.net / pos.risk1R, net: pos.net, exitReason: why });
    pos = null; closedAt = time;
  };

  for (let i = 0; i < bars.length; i++) {
    const c = bars[i]; const sp = spreadOf(c); const closeAt = c.time + ms; const day = utcDay(c.time);
    if (!dayStart || dayStart.day !== day) { dayStart = { day, balance, equity: balance + floating(c.open, sp) }; realised = 0; }

    if (pending) { // the decision of the previous candle is filled at this open
      const d = pending; pending = null; const s = d.side === 'buy' ? 1 : -1;
      const fill = Number(((d.side === 'buy' ? c.open + sp : c.open) + s * slip).toFixed(spec.digits + 2)); const age = c.time - d.trigger.time - ms;
      // After a gap the plan may be void: stop already passed, target already reached, or the weekend in between.
      if (age > ms || s * (fill - d.sl) <= 0 || s * (d.tp - fill) <= 0) skip(['gap_before_fill']);
      else {
        const acc = { balance, equity: balance, freeMargin: balance, leverage };
        const size = sizeOrder({ decision: { decision: 'enter', entry: fill, sl: d.sl }, account: acc, spec: fullSpec, risk, config: cfg });
        const gate = riskGate({ account: { ...acc, realisedToday: realised, floatingPnl: 0 }, dayStart, lockState, openPositions: [], candidate: { symbol, side: d.side, riskAmount: size.riskAmount }, config: cfg, now: c.time, free }); lockState = gate.lockState;
        if (!size.ok) skip(size.blockedBy); else if (!gate.allowed) skip(gate.blockedBy);
        // 1R is the price risk without commission, so commission shows up as a loss of a little more than 1R.
        else pos = { id: d.signalId, symbol, commissionPrice: spec.commissionPerLot > 0 ? spec.commissionPerLot * spec.tickSize / spec.tickValue : undefined, side: d.side, entry: fill, sl: d.sl, initialSl: d.sl, tp: d.tp, lots: size.lots, startLots: size.lots, openedAt: c.time, net: 0, risk1R: money(Math.abs(fill - d.sl), size.lots), strategy: d.strategy, regime: d.regime.state, condition: d.condition ? d.condition.name : undefined, mode: d.mode, pattern: d.trigger.pattern, strength: d.strength, promising: d.promising, facts: d.facts, ride: d.ride, points: d.evidence ? d.evidence.points : null, ok: d.evidence ? d.evidence.ok : true, commissionPrice: commission / spec.tickValue * spec.tickSize };
      }
    }

    if (pos) { // price inside candle i, against the stop as it stood BEFORE this candle
      const s = pos.side === 'buy' ? 1 : -1; const add = s < 0 ? sp : 0; const open = c.open + add; const worst = (s > 0 ? c.low : c.high) + add; const bestP = (s > 0 ? c.high : c.low) + add;
      const adverse = s * (worst - pos.sl) <= 0 ? pos.sl : worst; mark(balance + money(s * (adverse - pos.entry), pos.lots));
      if (s * (worst - pos.sl) <= 0) { const why = s * (pos.sl - pos.entry) >= 0 ? 'stop_in_profit' : pos.sl === pos.initialSl ? 'stop_loss' : 'moved_stop'; settle((s * (open - pos.sl) < 0 ? open : pos.sl) - s * slip, pos.lots, closeAt, why); } else if (s * (bestP - pos.tp) >= 0) settle(pos.tp, pos.lots, closeAt, 'take_profit');
    }
    if (pos) { // candle i has closed: same management code as live
      const s = pos.side === 'buy' ? 1 : -1; const out = c.close + (s < 0 ? sp : 0) - s * slip;
      const open = c.open + (s < 0 ? sp : 0); const win = bars.slice(Math.max(0, i + 1 - Math.max(200, Math.round((c.time - pos.openedAt) / ms) + 20)), i + 1);
      for (const a of manageOpenTrade({ position: pos, candles: win, timeframe: tf, atr: atrs[i], config: cfg, now: closeAt, spread: sp, spec, newsEvents, smart })) {
        if (a.type === 'close') { settle(out, pos.lots, closeAt, a.code); break; }
        if (a.type === 'moveStop') pos.sl = a.sl;
        if (a.type === 'moveTarget') { pos.sl = a.sl; pos.tp = a.tp; pos.extended = (pos.extended || 0) + 1; }
        if (a.type === 'partial') { const lots = Math.floor(pos.lots * a.fraction / spec.lotStep + 1e-9) * spec.lotStep; pos.partialDone = true; if (a.step) pos.steps = a.step; if (lots >= spec.minLot && pos.lots - lots >= spec.minLot - 1e-9) settle(a.at ? (s * (a.at - open) > 0 ? a.at : open) - s * slip : out, lots, closeAt, 'partial'); }
      }
    }
    const equity = balance + floating(c.close, sp); mark(equity);
    if (utcDay(closeAt - 1) === day) lockState = riskGate({ account: { balance, equity, realisedToday: realised, floatingPnl: 0 }, dayStart, lockState, openPositions: [], config: cfg, now: closeAt - 1 }).lockState || lockState;

    spreads.push(sp); if (spreads.length > 200) spreads.shift();
    for (const k of Object.keys(series)) while (ptr[k] < series[k].length && closeTime(series[k][ptr[k]].time, k) <= closeAt) ptr[k]++;
    for (const k of others) while (mPtr[k] < market.candles[k].length && market.candles[k][mPtr[k]].time + TF_MS[mTf] <= closeAt) mPtr[k]++;
    // One trade at a time on one symbol, as riskGate's default demands. While a trade is open there is nothing to decide.
    if (pos || closeAt < from || closeAt >= to || i === bars.length - 1 || (fast && closeAt - closedAt < rest)) continue;
    const slice = (a, end, k = keep) => a.slice(Math.max(0, end - k), end); analysed++;
    const known = memo && memo.get(closeAt); const take = (d) => { const x = deep ? applyEvidence(d) : d; if (x.decision === 'enter') pending = x; else skip(x.blockedBy); }; if (known) { take(known); continue; }
    const mk = others.length ? { timeframe: mTf, candles: Object.fromEntries(others.map((k) => [k, slice(market.candles[k], mPtr[k], 300)])) } : undefined;
    const candles = { [tf]: slice(bars, i + 1), ...Object.fromEntries(Object.keys(series).map((k) => [k, slice(series[k], ptr[k])])) };
    const d = analyzeSymbol({ symbol, spec, candles, now: closeAt, spread: sp, spreadHistory: spreads, config: free ? lean : cfg, mode, free, enterFrom, newsEvents, market: mk });
    if (d.decision === 'enter' && describe) d.facts = describe({ decision: d, candles, now: closeAt, spread: sp }); take(d);
    if (memo) memo.set(closeAt, d.decision === 'enter' ? d : { decision: 'wait', blockedBy: d.blockedBy });
  }
  if (pos) { const c = bars[bars.length - 1]; const s = pos.side === 'buy' ? 1 : -1; settle(c.close + (s < 0 ? spreadOf(c) : 0) - s * slip, pos.lots, c.time + ms, 'end_of_data'); }
  return { symbol, mode: mode || cfg.strategyMode, analysed, report: report(trades), balance: { start, end: Number(balance.toFixed(2)), maxDrawdownPercent: Number(maxDd.toFixed(2)) }, skipped, warnings: overfittingWarnings(trades.length, cfg), trades };
}

const DEFAULTS = Object.fromEntries(configSchema().map((x) => [x.path, x.default]));
/** Many settings and few trades: almost any result can be produced by chance or by trying around. */
function overfittingWarnings(trades, cfg) {
  const get = (p) => p.split('.').reduce((o, k) => o[k], cfg); const nums = configSchema().filter((x) => x.type === 'number' || x.type === 'integer'); const changed = nums.filter((x) => get(x.path) !== DEFAULTS[x.path]).length; const out = [];
  if (trades < 100) out.push(`only ${trades} trades: too few to judge anything`);
  if (trades < 10 * nums.length) out.push(`${nums.length} adjustable numbers against ${trades} trades: high risk of overfitting if settings are chosen by looking at these results`);
  if (changed) out.push(`${changed} settings differ from the defaults; if they were chosen on this history, only data they have never seen can confirm them`);
  return out;
}

const round = (v, d = 3) => (isNum(v) ? Number(v.toFixed(d)) : null);
/** Figures of a list of trades, in R (multiples of the risk taken), which compares fairly across symbols. */
function stats(trades) {
  const rs = trades.map((t) => t.r); const n = rs.length;
  if (!n) return { trades: 0, winRate: null, averageWinR: null, averageLossR: null, expectancyR: null, profitFactor: null, totalR: 0, maxDrawdownR: 0, longestLosingStreak: 0, standardErrorR: null };
  const wins = rs.filter((r) => r > 0); const losses = rs.filter((r) => r <= 0); const sum = (a) => a.reduce((x, y) => x + y, 0);
  let eq = 0; let peak = 0; let dd = 0; let streak = 0; let worst = 0;
  for (const r of rs) { eq += r; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); streak = r <= 0 ? streak + 1 : 0; worst = Math.max(worst, streak); }
  const mean = eq / n; const lossSum = -sum(losses);
  return {
    trades: n, winRate: round(100 * wins.length / n, 1), averageWinR: wins.length ? round(sum(wins) / wins.length) : null, averageLossR: losses.length ? round(sum(losses) / losses.length) : null,
    expectancyR: round(mean), // average R per trade, costs included
    profitFactor: lossSum > 0 ? round(sum(wins) / lossSum) : null, totalR: round(eq), maxDrawdownR: round(dd), longestLosingStreak: worst,
    // An expectancy smaller than about twice this figure cannot be told apart from luck.
    standardErrorR: n > 1 ? round(Math.sqrt(rs.reduce((a, r) => a + (r - mean) ** 2, 0) / (n - 1) / n)) : null,
  };
}
function report(trades) {
  const by = (k) => Object.fromEntries([...new Set(trades.map((t) => t[k]))].sort().map((v) => [v, stats(trades.filter((t) => t[k] === v))]));
  return { ...stats(trades), byRegime: by('regime'), byMode: by('mode'), bySide: by('side'), byExit: by('exitReason'), byStrategy: by('strategy') };
}

/** The same history in every mode. */
const compareModes = (o) => Object.fromEntries(MODES.map((mode) => [mode, runBacktest({ ...o, mode })]));

/**
 * Walk-forward: the history is cut into `folds` parts, each split into train and test. Of the given configs the one with
 * the best TRAIN expectancy is chosen, and only its result on the following, unseen TEST part counts. With one config
 * nothing is chosen and this simply shows whether results hold up over time.
 */
function walkForward({ folds = 4, trainFraction = 0.7, configs, warmupMs = 220 * TF_MS.H4 * 1.5, minTrades = 20, ...o }) {
  if (!Number.isInteger(folds) || folds < 1 || !(trainFraction > 0 && trainFraction < 1)) throw new Error('folds must be 1 or more and trainFraction between 0 and 1');
  const bars = o.data.M15 || o.data.M5; const t0 = bars[0].time + warmupMs; const t1 = bars[bars.length - 1].time + 1;
  if (t1 <= t0) throw new Error('history is shorter than the warm-up');
  const list = configs && configs.length ? configs : [o.config]; const len = (t1 - t0) / folds; const out = []; const tests = [];
  for (let k = 0; k < folds; k++) {
    const a = t0 + k * len; const cut = a + trainFraction * len; const b = a + len;
    const train = list.map((config, index) => ({ index, s: runBacktest({ ...o, config, from: a, to: cut }).report }));
    const usable = train.filter((x) => x.s.trades >= minTrades); const pick = (usable.length ? usable : [train[0]]).reduce((p, x) => (x.s.expectancyR > p.s.expectancyR ? x : p));
    const test = runBacktest({ ...o, config: list[pick.index], from: cut, to: b }); tests.push(...test.trades);
    out.push({ fold: k + 1, trainFrom: a, testFrom: cut, testTo: b, chosenConfig: pick.index, enoughTrainTrades: usable.length > 0, train: pick.s, test: test.report });
  }
  return { folds: out, test: report(tests) };
}

const MIN_TRADES = 30; const NOISE = 2.73; // about 5 percent error over eight modules tested together
/**
 * Ablation: the plain engine against the engine with ONE context module allowed to block trades, in the first part of the
 * history (inSample) and in the later part (outOfSample). `all` = every module at once. A module earns the setting
 * "filter" only if it helps out of sample by clearly more than chance. Testing eight modules and keeping the luckiest is
 * itself overfitting, hence the strict limit.
 */
function ablation({ modules = MODULES, trainFraction = 0.7, warmupMs = 220 * TF_MS.H4 * 1.5, ...o }) {
  const rc = resolveConfig(o.config, o.symbol); if (!rc.ok) throw new Error('config: ' + rc.errors.join('; ')); const bars = o.data.M15 || o.data.M5; const a = bars[0].time + warmupMs; const b = bars[bars.length - 1].time + 1; if (b <= a) throw new Error('history is shorter than the warm-up'); const cut = a + trainFraction * (b - a);
  const run = (on) => { const config = validateConfig({ ...rc.config, analysis: { ...rc.config.analysis, minScore: -100, modules: Object.fromEntries(MODULES.map((m) => [m, on.includes(m) ? 'filter' : 'off'])) } }).config; const go = (from, to) => runBacktest({ ...o, config, from, to }); return { i: go(a, cut), t: go(cut, b) }; };
  const base = run([]); const brief = (r) => { const s = r.report; return { trades: s.trades, expectancyR: s.expectancyR, profitFactor: s.profitFactor, maxDrawdownR: s.maxDrawdownR, standardErrorR: s.standardErrorR }; }; const warnings = overfittingWarnings(base.t.report.trades, rc.config).map((w) => `out of sample: ${w}`);
  const rows = [...modules.map((m) => [m, [m]]), ['all', modules]].map(([module, on]) => {
    const r = run(on); const s = r.t.report; const z = base.t.report; const delta = s.expectancyR === null || z.expectancyR === null ? null : round(s.expectancyR - z.expectancyR); const se = Math.hypot(s.standardErrorR || 0, z.standardErrorR || 0);
    const verdict = JSON.stringify(r.t.trades) === JSON.stringify(base.t.trades) ? 'changed nothing' : s.trades < MIN_TRADES || z.trades < MIN_TRADES ? 'not enough trades to judge' : !(delta > 0) ? 'does not improve out-of-sample results' : delta < NOISE * se ? 'improvement is within chance' : 'improves out-of-sample results';
    if (verdict !== 'improves out-of-sample results') warnings.push(`${module}: ${verdict}; keep it out of the trading decision`);
    return { module, inSample: brief(r.i), outOfSample: brief(r.t), deltaExpectancyR: delta, verdict };
  });
  return { testFrom: cut, baseline: { inSample: brief(base.i), outOfSample: brief(base.t) }, modules: rows, warnings };
}

/** Minutes a "New York close" broker server (UTC+2 in winter, UTC+3 in US summer time) is ahead of UTC. */
function nyCloseOffset(serverMs) {
  const y = new Date(serverMs).getUTCFullYear(); const sunday = (month, nth) => { const d = new Date(Date.UTC(y, month, 1)).getUTCDay(); return Date.UTC(y, month, 1 + ((7 - d) % 7) + 7 * (nth - 1)); };
  // US clocks change at 02:00 New York time, which is 09:00 server time in both cases (Sunday, market closed).
  return serverMs >= sunday(2, 2) + 9 * 3600000 && serverMs < sunday(10, 1) + 9 * 3600000 ? 180 : 120;
}

/**
 * Read `time,open,high,low,close,volume[,spread]`, or a file exported from MT5's History Center / Bars window (tab
 * separated, date and time in two columns). Wrong lines raise an error with the line number: silent gaps falsify a test.
 * offset: minutes the times are ahead of UTC, or 'nyclose'. pointSize: turns an MT5 spread column (points) into price;
 * without it the spread column is ignored.
 */
function parseCsv(text, { offset = 0, pointSize } = {}) {
  const out = []; const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/); let spreadCol = -1; let split = false; let seen = false;
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k].trim(); if (!line) continue;
    const f = line.split(/[\t;,]/).map((x) => x.trim()); const fail = (why) => { throw new Error(`CSV line ${k + 1}: ${why}`); };
    if (!seen) { seen = true; if (/^[<a-z]/i.test(f[0])) { spreadCol = f.map((x) => x.replace(/[<>]/g, '').toLowerCase()).indexOf('spread'); continue; } }
    split = /^\d{4}[.\-/]\d{2}[.\-/]\d{2}$/.test(f[0]) && /^\d{1,2}:\d{2}/.test(f[1] || '');
    const v = split ? [`${f[0]} ${f[1]}`, ...f.slice(2)] : f; let t;
    if (/^\d{9,13}$/.test(v[0])) t = Number(v[0]) * (v[0].length <= 10 ? 1000 : 1);
    else { const m = /^(\d{4})[.\-/](\d{2})[.\-/](\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?)?$/.exec(v[0]); if (!m) fail(`time "${v[0]}" is not readable`); t = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); }
    t -= (offset === 'nyclose' ? nyCloseOffset(t) : offset) * 60000;
    const [open, high, low, close] = v.slice(1, 5).map((x) => (x === '' || x === undefined ? NaN : Number(x)));
    if (![open, high, low, close].every((x) => Number.isFinite(x) && x > 0)) fail('a price is missing or not a number');
    if (high < Math.max(open, close) || low > Math.min(open, close)) fail('high or low does not contain open and close');
    if (out.length && t <= out[out.length - 1].time) fail('time is not after the previous line');
    const c = { time: t, open, high, low, close, volume: Number(v[5]) || 0 };
    const sp = spreadCol >= 0 && pointSize ? Number(f[spreadCol]) : NaN; if (Number.isFinite(sp) && sp > 0) c.spread = sp * pointSize;
    out.push(c);
  }
  return out;
}

module.exports = { runBacktest, compareModes, walkForward, ablation, overfittingWarnings, parseCsv, stats, report, nyCloseOffset };

/* c8 ignore start: command line, see README */
if (require.main === module) {
  const fs = require('fs'); const { EXAMPLE_SPECS } = require('./symbolSpecs'); const a = {};
  process.argv.slice(2).forEach((x) => { const m = /^--([\w-]+)=(.*)$/.exec(x); if (m) a[m[1]] = m[2]; });
  if (!a.symbol || !(a.m15 || a.m5)) { console.log('node backtest.js --symbol=EURUSD --m15=file.csv [--h1=file.csv --h4=file.csv] [--offset=nyclose|minutes] --spread=0.00012 [--slippage=0.00002] [--commission=7] [--balance=10000] [--risk=1] [--mode=auto|all] [--folds=4 | --ablation=yes] [--market=GBPUSD:h1.csv,XAUUSD:h1.csv] [--spec=spec.json] [--config=config.json] [--news=events.json]'); process.exit(1); }
  const json = (p) => (p ? JSON.parse(fs.readFileSync(p, 'utf8')) : undefined); const num = (k) => { if (a[k] === undefined) return undefined; const v = Number(a[k]); if (!Number.isFinite(v)) { console.error(`--${k} must be a number`); process.exit(1); } return v; };
  const spec = json(a.spec) || EXAMPLE_SPECS[a.symbol]; if (!spec) { console.error('no spec for this symbol, give --spec=file.json'); process.exit(1); }
  if (!a.spec) console.error('WARNING: the EXAMPLE symbol spec is used. Give --spec with the real figures of the broker.');
  if (a.spread === undefined) console.error('WARNING: no --spread given; without a spread column in the file the test runs WITHOUT spread and looks better than reality.');
  const offset = a.offset === 'nyclose' ? 'nyclose' : num('offset') || 0; const read = (p) => (p ? parseCsv(fs.readFileSync(p, 'utf8'), { offset, pointSize: spec.tickSize }) : undefined);
  const data = {}; for (const [k, p] of [['M15', a.m15], ['M5', a.m15 ? undefined : a.m5], ['H1', a.h1], ['H4', a.h4]]) if (p) data[k] = read(p);
  const o = { symbol: a.symbol, spec, data, config: json(a.config), newsEvents: json(a.news), costs: { spread: num('spread') || 0, slippage: num('slippage') || 0, commissionPerLot: num('commission') || 0 }, account: { balance: num('balance') || 10000 }, risk: a.risk ? { riskPercent: num('risk') } : {} };
  if (a.market) o.market = { timeframe: 'H1', candles: Object.fromEntries(a.market.split(',').map((x) => { const k = x.indexOf(':'); return [x.slice(0, k), read(x.slice(k + 1))]; })) };
  const show = (r) => { const { trades, ...rest } = r; return rest; };
  if (a.ablation) console.log(JSON.stringify(ablation({ ...o, mode: a.mode === 'all' ? undefined : a.mode }), null, 2));
  else if (a.folds) console.log(JSON.stringify(walkForward({ ...o, mode: a.mode === 'all' ? undefined : a.mode, folds: num('folds') }), null, 2));
  else if (a.mode === 'all') console.log(JSON.stringify(Object.fromEntries(Object.entries(compareModes(o)).map(([k, r]) => [k, show(r)])), null, 2));
  else console.log(JSON.stringify(show(runBacktest({ ...o, mode: a.mode })), null, 2));
}
/* c8 ignore stop */
