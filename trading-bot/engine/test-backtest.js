#!/usr/bin/env node
'use strict';
/** Tests the backtester, not the strategy. Results on synthetic candles say nothing about markets. */
const B = require('./backtest'); const E = require('./strategyEngine'); const { EXAMPLE_SPECS: S } = require('./symbolSpecs'); const sim = require('./sim.testlib'); const { ck, near, end } = sim.checker(); const { validateConfig } = require('./config');
const o = (c, x = {}) => ({ symbol: 'EURUSD', spec: S.EURUSD, data: { M15: c }, costs: { spread: 0.00005 }, ...x });

// Statistics by hand: +2 -1 -1 +1 -> mean 0.25, wins 3, losses 2, equity 2 1 0 1 -> drawdown 2, streak 2. Variance (1.75^2+2*1.25^2+0.75^2)/3 = 2.25, error 1.5/2 = 0.75.
const s = B.stats([2, -1, -1, 1].map((r) => ({ r }))); ck(s.trades === 4 && s.winRate === 50 && s.expectancyR === 0.25 && s.profitFactor === 1.5 && s.maxDrawdownR === 2 && s.longestLosingStreak === 2 && s.standardErrorR === 0.75 && s.averageWinR === 1.5 && s.averageLossR === -1, 'statistics equal the hand calculation');
ck(B.stats([]).trades === 0 && B.stats([]).expectancyR === null && B.stats([{ r: 1 }]).profitFactor === null, 'no trades and no losses give null, not infinity');

const up = sim.trending(); const base = B.runBacktest(o(up)); const t = base.trades[0]; const at = up.findIndex((c) => c.time === t.openedAt); const live = E.analyzeSymbol({ symbol: 'EURUSD', spec: S.EURUSD, ...sim.snapshot(up, at - 1), spread: 0.00005, spreadHistory: Array(20).fill(0.00005) });
ck(base.trades.length > 5 && live.decision === 'enter' && live.sl === t.sl && live.tp === t.tp && near(t.entry, up[at].open + 0.00005, 1e-9), 'the backtest takes the trade the live engine would take, filled at the next open plus spread');
// Rewrite the candles after the entry and watch the exits.
const alter = (list, x = {}) => { const c = up.slice(0, at).map((q) => ({ ...q })); let time = up[at].time; for (const [open, high, low, close] of list) { c.push({ time, open, high, low, close, volume: 1 }); time += sim.M15; } return B.runBacktest(o(c, x)).trades[0]; };
const O = up[at].open; const en = O + 0.00005; const R = en - t.sl; const flat = [O, O + 0.0001, O - 0.0001, O];
let x = alter([[O, t.tp + 0.001, t.sl - 0.001, O], flat]); ck(x.exitReason === 'stop_loss' && near(x.r, -1, 1e-6), 'stop and target in one candle: the stop counts');
x = alter([flat, [O, t.tp + 0.001, O - 0.0001, t.tp], flat]); ck(x.exitReason === 'take_profit' && near(x.r, (t.tp - en) / R, 1e-6), 'the target pays exactly the target');
x = alter([flat, [t.sl - 0.002, t.sl - 0.001, t.sl - 0.003, t.sl - 0.002], flat]); ck(x.exitReason === 'stop_loss' && near(x.exit, t.sl - 0.002, 1e-9) && x.r < -1.5, 'a gap through the stop fills at the worse price');
x = alter([flat, [t.tp + 0.002, t.tp + 0.003, t.tp + 0.001, t.tp + 0.002], flat]); ck(near(x.exit, t.tp, 1e-9), 'a gap through the target does not pay more');
const hi = en + 1.1 * R; x = alter([[O, hi, O - 0.0001, hi - 0.0001], [hi - 0.0001, hi, O - 0.002, O - 0.002], flat]); ck(x.exitReason === 'stop_in_profit' && x.r > 0 && x.r < 0.5, 'after 1 R the stop is at break-even from the next candle on');
x = alter([[O, hi, t.sl + 0.0001, O - 0.0002], [O - 0.0002, O, t.sl - 0.0001, t.sl], flat]); ck(x.r < 0, 'a stop moved after a candle does not rescue that same candle');
x = alter([flat, [O, O + 0.0001, t.sl - 0.0001, t.sl], flat], { costs: { spread: 0.00005, slippage: 0.0001, commissionPerLot: 7 } }); const R2 = en + 0.0001 - t.sl; ck(near(x.r, -(R2 + 0.0001 + 0.00007) / R2, 1e-6), 'slippage on both fills and commission are charged');
const free = B.runBacktest(o(up, { costs: {} })); const dear = B.runBacktest(o(up, { costs: { spread: 0.0001, slippage: 0.00005, commissionPerLot: 10 } })); ck(dear.report.averageLossR < -1 && free.report.averageLossR >= -1.0001, 'costs make losses larger than 1 R');

const flatM = sim.ranging(); const down = sim.trending({ dir: -1, base: 2 }); const dn = B.runBacktest(o(down)); ck(dn.trades.length > 3 && dn.trades.every((q) => q.side === 'sell' && q.sl > q.entry && q.tp < q.entry), 'sells are simulated');
const dt = dn.trades.find((q) => q.exitReason === 'stop_loss'); const db = dt && down.filter((c) => c.time >= dt.openedAt && c.time < dt.closedAt); ck(dt && db.slice(0, -1).every((c) => c.high + 0.00005 < dt.sl) && db[db.length - 1].high + 0.00005 >= dt.sl, "a sell's stop is triggered by the ask price");
ck(JSON.stringify(B.runBacktest(o(up))) === JSON.stringify(base), 'same data, same result');
const cut = up.slice(0, 4300); const part = B.runBacktest(o(cut)).trades.filter((q) => q.exitReason !== 'end_of_data'); ck(part.length > 0 && JSON.stringify(part) === JSON.stringify(base.trades.slice(0, part.length)), 'no look-ahead: a shorter history gives the same first trades');
const lossy = B.runBacktest(o(up, { config: { risk: { riskPercent: 2, dailyLossPercent: 1.9 } } })); const days = {}; lossy.trades.forEach((q) => { const d = new Date(q.closedAt - 1).toISOString().slice(0, 10); (days[d] = days[d] || []).push(q); }); ck(Object.values(days).every((l) => { const k = l.findIndex((q) => q.r <= -0.99); return k < 0 || !l.slice(k + 1).some((q) => q.openedAt >= l[k].closedAt); }) && lossy.skipped.daily_loss_lock > 0, 'after the daily limit no trade is opened on the same day');

const modes = B.compareModes(o(flatM)); ck(Object.keys(modes).join() === 'auto,conservative,aggressive' && modes.conservative.report.byRegime.ranging.trades === modes.conservative.report.trades && modes.aggressive.report.byMode.aggressive.trades === modes.aggressive.trades.length, 'comparison of modes, breakdown by regime and mode');
const wf = B.walkForward({ ...o(sim.trending({ n: 7000 })), folds: 2, warmupMs: 40 * 86400000, minTrades: 1, configs: [{}, { strategyMode: 'conservative' }] }); ck(wf.folds.length === 2 && wf.folds.every((f) => f.testFrom > f.trainFrom && f.testTo > f.testFrom && [0, 1].includes(f.chosenConfig)) && wf.test.trades === wf.folds.reduce((a, f) => a + f.test.trades, 0), 'walk-forward chooses on train and reports only test');

const mk = { timeframe: 'H1', candles: { GBPUSD: require('./candles').aggregate(sim.randomWalk({ n: 7000, seed: 2 }), 'H1') } }; const ab = B.ablation({ ...o(sim.trending({ n: 7000 })), warmupMs: 40 * 86400000, market: mk }); ck(ab.modules.map((m) => m.module).join() === [...E.MODULES, 'all'].join() && ab.modules.every((m) => m.outOfSample.trades >= 0 && m.verdict), 'ablation reports every module, in and out of sample');
ck(ab.modules.filter((m) => m.verdict !== 'improves out-of-sample results').every((m) => ab.warnings.some((w) => w.startsWith(m.module + ':'))) && ab.warnings.some((w) => /too few/.test(w)) && ab.warnings.some((w) => /overfitting/.test(w)), 'and warns about modules without proven benefit, few trades and many settings');
ck(B.overfittingWarnings(5000, validateConfig({}).config).length === 0 && B.overfittingWarnings(5000, validateConfig({ stops: { slAtr: 2 } }).config).length === 1, 'enough trades and default settings give no warning; changed settings do');

const csv = B.parseCsv('time,open,high,low,close,volume\n2024-01-02 07:00,1.1,1.2,1.0,1.15,10\r\n2024-01-02T07:15:00Z,1.15,1.2,1.1,1.12,11\n'); ck(csv.length === 2 && csv[0].time === Date.UTC(2024, 0, 2, 7) && csv[1].close === 1.12 && csv[0].spread === undefined, 'simple CSV');
const mt5 = '<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\t<VOL>\t<SPREAD>\n2024.01.02\t09:00:00\t1.1\t1.2\t1.0\t1.15\t10\t0\t12\n2024.07.02\t10:00:00\t1.1\t1.2\t1.0\t1.15\t10\t0\t9\n'; const m5 = B.parseCsv(mt5, { offset: 'nyclose', pointSize: 0.00001 }); ck(m5[0].time === Date.UTC(2024, 0, 2, 7) && m5[1].time === Date.UTC(2024, 6, 2, 7) && near(m5[0].spread, 0.00012, 1e-12), 'MT5 export with broker time (summer and winter) and spread in points');
ck(B.parseCsv('1704178800,1,2,0.5,1.5,3')[0].time === 1704178800000 && B.parseCsv('1704178800000;1;2;0.5;1.5;3')[0].time === 1704178800000, 'Unix seconds and milliseconds, no header');
const thr = (txt) => { try { B.parseCsv(txt); return false; } catch (e) { return /line 2/.test(e.message); } }; ck(thr('2024-01-02 07:00,1,2,0.5,1.5\n2024-01-02 07:00,1,2,0.5,1.5') && thr('h,o\n2024-01-02 07:00,1,2,x,1.5') && thr('h,o\n02/01/2024 07:00,1,2,0.5,1.5') && thr('h,o\n2024-01-02 07:00,1,0.9,0.5,1.5'), 'repeated times, broken numbers, unknown dates and impossible candles name the line');
const dst = (y, m, d, h) => B.nyCloseOffset(Date.UTC(y, m, d, h)); ck(dst(2024, 2, 10, 8) === 120 && dst(2024, 2, 10, 9) === 180 && dst(2024, 10, 3, 8) === 180 && dst(2024, 10, 3, 9) === 120, 'US clock changes of 2024');
end('backtest');
