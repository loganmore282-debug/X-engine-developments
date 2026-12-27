#!/usr/bin/env node
'use strict';
const E = require('./strategyEngine'); const { EXAMPLE_SPECS: S } = require('./symbolSpecs'); const sim = require('./sim.testlib'); const { ck, end } = sim.checker();
const c = sim.trending(); let i = 3700; let d; const hist = Array(20).fill(0.00005);
for (; i < c.length; i++) { d = E.analyzeSymbol({ symbol: 'EURUSD', spec: S.EURUSD, ...sim.snapshot(c, i), spread: 0.00005, spreadHistory: hist }); if (d.decision === 'enter') break; }
const sn = sim.snapshot(c, i); const bid = c[i].close; const ask = Number((bid + 0.00005).toFixed(5)); const day = new Date(sn.now).toISOString().slice(0, 10);
const base = { spec: S.EURUSD, ...sn, account: { balance: 10000, equity: 10000, freeMargin: 10000, currency: 'USD', leverage: 100 }, dayStart: { day, balance: 10000, equity: 10000 }, openPositions: [], price: { bid, ask }, spreadHistory: hist, risk: { riskPercent: 1 } };
const sig = { id: 'a1', symbol: 'EURUSD', side: 'buy', type: 'market', entry: ask, sl: ask - 0.002, tp: ask + 0.004, expiresAt: sn.now + 3600000, note: 'test' };
const run = (s = {}, o = {}) => E.evaluateManualSignal({ ...base, ...o, signal: { ...sig, ...s } }); const has = (r, code) => r.decision === 'wait' && r.blockedBy.includes(code); const only = (r, code) => r.decision === 'wait' && r.blockedBy.join() === code;
const IC = { ignoreConfluence: true };

let r = run(); ck(r.decision === 'enter' && r.source === 'manual' && r.signalId === 'manual:a1' && r.size.lots === 0.5 && r.bypassed.length === 0, 'a signal the engine agrees with passes, marked manual and sized');
r = run({ side: 'sell', entry: bid, sl: bid + 0.002, tp: bid - 0.004 }); ck(only(r, 'confluence') && r.analysis.side === 'buy', 'a signal against the engine is refused');
r = run({ side: 'sell', entry: bid, sl: bid + 0.002, tp: bid - 0.004, bypass: IC }); ck(r.decision === 'enter' && r.bypassed.join() === 'ignoreConfluence', 'unless the admin sets ignoreConfluence');
ck(only(run({ expiresAt: sn.now }), 'expired') && only(run({ expiresAt: undefined }), 'no_expiry'), 'expired signals and signals without expiry');
ck(only(run({ sl: undefined }), 'no_stop_or_target') && only(run({ tp: 0 }), 'no_stop_or_target') && only(run({ sl: ask + 0.001 }), 'levels_wrong_side') && only(run({ tp: ask - 0.001 }), 'levels_wrong_side'), 'stop and target are required and must be on the right side');
ck(only(run({ entry: ask - 0.0012, sl: ask - 0.003, bypass: IC }), 'price_moved'), 'a market signal is refused after price has moved away');
r = run({ type: 'limit', entry: ask - 0.001, sl: ask - 0.003, bypass: IC }); ck(r.decision === 'enter' && r.orderType === 'limit' && Math.abs(r.entry - (ask - 0.001)) < 1e-9, 'a limit below the price');
ck(only(run({ type: 'limit', entry: ask + 0.001, bypass: IC }), 'limit_wrong_side') && only(run({ type: 'stop' }), 'bad_signal') && only(run({ type: 'limit', entry: undefined }), 'bad_signal'), 'limit on the wrong side, unknown type, limit without price');
const news = { newsEvents: [{ time: sn.now, currency: 'EUR', impact: 'high' }] }; ck(only(run({ bypass: IC }, news), 'news_blackout') && run({ bypass: { ...IC, ignoreNews: true } }, news).decision === 'enter', 'news blocks unless the admin says otherwise');
const night = { now: Date.parse(day + 'T03:00:00Z'), candles: { M15: sn.candles.M15.map((x) => ({ ...x, time: x.time - (sn.now - Date.parse(day + 'T03:00:00Z')) })) } }; ck(only(run({ bypass: IC }, night), 'off_session') && run({ bypass: { ...IC, ignoreSession: true } }, night).decision === 'enter', 'session filter likewise');
const wide = { price: { bid, ask: bid + 0.0005 }, spread: 0.0005 }; ck(has(run({ entry: undefined, bypass: IC }, wide), 'spread_too_wide') && run({ entry: undefined, bypass: { ...IC, ignoreSpread: true } }, wide).decision === 'enter', 'spread filter likewise');
const every = { ignoreSession: true, ignoreConfluence: true, ignoreNews: true, ignoreSpread: true, ignoreCorrelation: true, ignoreDailyLock: true, ignoreRisk: true };
ck(only(run({ bypass: every }, { lockState: { day, locked: true } }), 'daily_loss_lock') && run({ bypass: every }).reasons.filter((x) => /does not exist/.test(x)).length === 2, 'the daily loss lock cannot be bypassed; unknown flags are named');
const pos = (symbol) => ({ symbol, side: 'buy', entry: 1, sl: 1.1, lots: 0.1 }); ck(only(run({ bypass: every }, { openPositions: ['XAUUSD', 'US30', 'BTCUSD'].map(pos) }), 'max_open_trades') && only(run({ bypass: every }, { openPositions: [pos('EURUSD')] }), 'symbol_already_open'), 'trade caps cannot be bypassed');
ck(only(run({ bypass: IC }, { openPositions: [pos('GBPUSD')] }), 'correlated_exposure') && run({ bypass: every }, { openPositions: [pos('GBPUSD')] }).decision === 'enter', 'correlation can');
const poor = { account: { balance: 50, equity: 50, freeMargin: 50, currency: 'USD', leverage: 100 }, dayStart: { day, balance: 50, equity: 50 } }; ck(only(run({ bypass: every }, poor), 'min_lot_too_risky'), 'position size cannot be bypassed');
ck(has(run({ bypass: { ignoreSession: 'yes', ignoreConfluence: 1 } }, night), 'off_session'), 'only a real true counts as a flag');
ck(has(run({}, { candles: undefined }), 'confluence') && only(run({ bypass: { ...IC } }, { candles: undefined }), 'no_atr') && run({ bypass: IC }, { candles: undefined, atr: 0.0008 }).decision === 'enter', 'without candles there is no confirmation and no volatility, unless ATR is given');
ck([undefined, null, {}, { signal: null }, { signal: sig }].every((x) => E.evaluateManualSignal(x).decision === 'wait') && only(run({}, { price: null }), 'price_unknown') && only(run({}, { spec: null }), 'bad_spec') && has(run({}, { account: null }), 'bad_account'), 'missing input never passes and never throws');
end('manual signals');
