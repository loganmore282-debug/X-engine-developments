# Pip Pilot strategy engine

A pure decision library for Node.js 20 or newer, without dependencies. It takes candles and account figures and answers: enter or wait, with which stop and target, which size, and how to look after an open trade. It has no network, disk, clock, database or randomness; the caller passes the time in. The same input always gives the same output.

`npm test` runs all tests (about one minute).

## What this engine does NOT promise

- **It does not promise profit.** Nobody has tested it on real market data yet. No historical data could be reached from the machine it was written on.
- **The settings are conventional starting values.** They were not optimised and not proven on any market.
- **Results on synthetic candles mean nothing for trading.** The generators draw regular waves, and a rule that buys the bottom of a drawn wave always wins. They exist only to test the code.
- **More indicators do not mean better results.** The context layer looks at the same prices in many ways. Its votes overlap, and every extra rule is one more way to fit the past by chance.
- **A stop is not a guarantee.** After a gap or in fast news it is filled at a worse price, so a loss can exceed 1 R and a day can lose more than the daily limit.

Before any real money: (1) a backtest on several years of the user's own broker data for each symbol, with real spread, commission and slippage; (2) walk-forward results that hold up on data not used for choosing settings; (3) several weeks on a demo account, compared with the backtest of the same weeks.

## Files

| File | Purpose |
|---|---|
| `strategyEngine.js` | Facade, the only file a caller needs |
| `config.js` | Every setting: default, limits, reason |
| `candles.js`, `indicators.js` | Candle checks, timeframe boundaries, indicators |
| `levels.js`, `regime.js`, `patterns.js` | Zones and direction, market state, confirmation candles |
| `strategies/index.js` | The eight strategies: names and which may look when |
| `strategies/trend.js`, `strategies/meanReversion.js` | Regime strategies: trend pullback, range edges |
| `strategies/breakouts.js` | Event strategies: breakout of a tight box, London breakout of the Asian range, chart patterns |
| `strategies/reactions.js` | Event strategies: liquidity sweep, supply and demand (two methods must agree), divergence |
| `confluence.js`, `stops.js` | The four signals and the modes; stop, target, room |
| `risk.js`, `sessions.js` | Spread, size, daily lock, caps; sessions and news |
| `tradeManagement.js`, `manualSignals.js` | Open trades; admin signals |
| `analysis/` | Context layer |
| `backtest.js` | Backtester, walk-forward, ablation, command line |
| `symbolSpecs.js`, `sim.testlib.js` | EXAMPLE specs and synthetic candles, for tests only |

## How a decision is made

1. **Data.** Only closed candles count. Broken, unsorted, short, old or motionless data gives `wait`.
2. **Direction and zones** on H4 (H1 if H4 is missing): price against EMA200, slope of EMA200, swing structure. Swings are clustered into zones.
3. **Regime** on H1:
   - *trending*: ADX 25 or more and averages agreeing
   - *ranging*: ADX 20 or less, no squeeze, not walking outside the bands
   - *spike*: ATR 2.2 times its median, or a candle 3.5 times the ATR
   - *unclear*: everything else. In spike and unclear the engine stands aside.
4. **Setup, confirmation candle and confluence** on H1 and M15 (M5 if M15 is missing).
5. **Stop, target, room.** The stop is at least 1.5 ATR away and beyond the wick, and behind a zone if it would fall inside one. The target is 2 R, or just in front of the next opposing zone, at least 1.5 R.
6. **Filters.** Session, rollover, weekend, spread, news.

### The four confluence signals

| Signal | Trend | Range |
|---|---|---|
| 1 `higher_timeframe` | H4 direction equals the trade's direction (neutral fails) | H4 direction not against it, and an H4 zone backs the range edge |
| 2 `setup` | H1 price and EMA50 on the right side of EMA200; pullback into the EMA21/50 area within 8 trigger candles; not failed, not run away | Proven range (2 or more touches per side); edge reached within 6 trigger candles; Bollinger %B at an extreme |
| 3 `momentum` | M15 MACD histogram turning with the trend, H1 MACD line on that side of zero | M15 RSI(14) was below 30 (buy) or above 70 (sell) within those 6 candles |
| 4 `price_action` | Engulfing, pin bar or break of structure on the last closed M15 candle, without a contradicting pattern | Same |

**Signals 2 and 4 are mandatory in every mode**, because a trade without them would break the rule "confirmation at the zone, never an indicator alone". So "3 of 4" can only miss signal 1 or 3.

| Mode | Needs |
|---|---|
| `conservative` | 4 of 4 |
| `aggressive` | 3 of 4 |
| `auto` | 3 of 4 in clean conditions, otherwise 4. Clean = trend with ADX 30 or more, or range with ADX 16 or less; ATR at most 1.5 times its median; spread at most 60 percent of the ATR limit |

The five trading styles people choose (`scalp`, `day`, `swing`, `reversion`, `follow`) are the first profiles in `fast.js`: own candles, strategies, hours and exits. The old quick modes `turbo`, `rapid` and `scalper` stay for open trades and comparison; they use smaller candles and need 2 of 4 (setup and candle; the scalper needs only one, whichever); the rules on direction and zones below are looser for them.

All modes choose the logic by regime. These rules hold in every mode: never against the H4 direction, never into an opposing zone, always the room to target.

## API

```js
const E = require('./strategyEngine');
```

Conventions: times are UTC milliseconds. Candles are `{ time, open, high, low, close, volume?, forming? }`, with `time` = opening time and BID prices. **Spreads are in price units** (0.00012, not 12 points). MT5 delivers broker time: the caller must convert it to UTC.

`spec` = `{ digits, tickSize, tickValue, contractSize, minLot, maxLot, lotStep, accountCurrency?, currencies?, leverage?, marginPerLot?, commissionPerLot?, minStopDistance? }`. `tickValue` is the value of one tick for one lot in account currency. Always use the broker's own figures.

### analyzeSymbol(input)

Input: `{ symbol, spec, candles: { H4, H1, M15, M5, ... }, now, spread, spreadHistory, config, mode, newsEvents, market? }`. Supply at least 220 closed H4 and H1 candles and 100 M15 candles; 1,000 is better.

Output: `{ decision: 'enter' | 'wait', side, entry, sl, tp, rr, signalId, mode, strategy, atr, reasons[], blockedBy[], confluence: { passed, required, requiredWhy, signals: [{ name, ok, detail }] }, regime: { state, adx, plusDI, minusDI, bandwidth, squeeze, percentB, atrRatio, range, why }, htf: { timeframe, bias, zones[], localZones[] }, trigger: { timeframe, time, pattern, patterns[] }, filters, context }`.

- `blockedBy` holds codes, `reasons` holds sentences. Trust only `decision`: entry, stop and target can be filled in on a `wait`.
- `signalId` is the same for every call on the same candle. Use it to send each signal once.
- The function never throws.

### sizeOrder({ decision, account, spec, risk, config })

`account` = `{ balance, equity, freeMargin, currency, leverage? }`, `risk` = `{ riskPercent }`. Returns `{ ok, lots, riskAmount, riskPercent, marginRequired, blockedBy, reasons }`. Lots are rounded down. Refusals: `min_lot_too_risky`, `insufficient_margin`, `currency_mismatch` and others. More than 2 percent is impossible.

### riskGate({ account, dayStart, lockState, openPositions, candidate, specs, correlations, config, now })

`dayStart` = `{ day: 'YYYY-MM-DD', balance, equity }` of the present UTC day. `account` may add `realisedToday` and `floatingPnl`. `candidate` = `{ symbol, side, riskAmount }`. Returns `{ allowed, locked, lossPercent, lockState, blockedBy, reasons }`.

**Store `lockState` and pass it back**, otherwise the daily lock opens again when equity recovers. Count waiting limit orders as open positions. Use the same symbol names everywhere: broker names such as `XAUUSDm` must be translated by the caller.

### manageOpenTrade({ position, candles, timeframe, atr, config, now, spread, price, spec, newsEvents })

`position` = `{ id, symbol, side, entry, sl, initialSl, lots, openedAt, partialDone?, steps?, commissionPrice? }`. Returns a list of `moveStop { sl }`, `close`, `partial { fraction, step? }` (step 1 = TP1, 2 = TP2) or `alert { code }`. An empty list means do nothing. `initialSl` must be the stop at opening, unchanged.

### evaluateManualSignal(input)

`signal` = `{ id, symbol, side, type: 'market' | 'limit', entry, sl, tp, expiresAt, note, bypass }`, plus `spec, candles, account, dayStart, lockState, openPositions, price: { bid, ask }, spreadHistory, newsEvents, risk, mode, config, now`. The result has `source: 'manual'`, `decision`, `size`, `gate`, `bypassed`.

- Bypass flags: `ignoreSession`, `ignoreConfluence`, `ignoreNews`, `ignoreSpread`, `ignoreCorrelation`.
- Without `ignoreConfluence`, the engine must see the same trade itself.
- Never bypassed: daily lock, trade and risk caps, size, margin, stop, expiry.

### Settings

`defaultConfig()`, `validateConfig(cfg)` returning `{ ok, config, errors, warnings }`, and `configSchema()` with limits and reasons, for an admin form. Numbers out of bounds are clamped with a warning. Senseless values are errors, and the engine refuses to trade on them. `symbolOverrides` changes settings per symbol; BTCUSD is preset to trade around the clock except at rollover. The user's `mode` wins, otherwise `strategyMode` from the config applies.

Spread rule: blocked when the spread is above 15 percent of ATR AND above twice its median. In addition it is always blocked above 30 percent of ATR, because a symbol with a permanently bad spread has a bad median too.

### Worked example

```js
const d = E.analyzeSymbol({ symbol: 'EURUSD', spec, candles: { H4, H1, M15 }, now, spread: 0.00005, spreadHistory, mode: user.strategyMode, config: adminConfig });
if (d.decision === 'enter') {
  const size = E.sizeOrder({ decision: d, account, spec, risk: { riskPercent: 1 }, config: adminConfig });
  const gate = E.riskGate({ account, dayStart, lockState, openPositions, candidate: { symbol: 'EURUSD', side: d.side, riskAmount: size.riskAmount }, config: adminConfig, now });
  save(gate.lockState);
  if (size.ok && gate.allowed) send({ id: d.signalId, side: d.side, lots: size.lots, sl: d.sl, tp: d.tp });
}
```

On a synthetic uptrend this gave: buy 1.36926, stop 1.36804, target 1.3717, rr 2, 4 of 4 signals (3 needed), pattern `bullish engulfing`. For a 1,000 dollar account at 1 percent: 0.08 lots, risk 9.76, margin 109.54 at 1:100.

### Small accounts

With 100 dollars and 1 percent risk, one dollar may be lost per trade. The smallest lot (0.01) with a 12 pip stop on EURUSD loses 1.20, and with a 6 dollar stop on gold 6.00. Most trades will be refused with `min_lot_too_risky`. That is intended.

## Context layer (`analysis/`)

`describeMarket({ symbol, spec, candles, now, config, market })` returns `{ ok, score, summary, modules, session }`. It accepts M1 to MN and builds missing timeframes from lower ones. `market` = `{ timeframe: 'H1', candles: { SYMBOL: [...] } }`. With `analysis.report: true` the same object appears as `context` in `analyzeSymbol`.

Example summary: `H4 uptrend, H1 and M30 no clear trend, M15 downtrend; H4 bull flag broken; volatility normal; London session.`

Each module gives a vote from -1 (down) to 1 (up). `score` is their plain average, -100 to 100. It is a description, not a forecast.

| Module | Reads | Vote |
|---|---|---|
| `trendMap` | Per timeframe: swing structure, averages, Supertrend, Ichimoku, ADX/DI | Agreement of the timeframes |
| `levels` | Previous day/week/month, opens, Asian range, round numbers, pivots (three kinds), Fibonacci, zones; ranked by how many different kinds coincide | Strong level just below or above price |
| `chartPatterns` | Double/triple top and bottom, head and shoulders, triangles, wedges, flags, pennants, channels, rectangles; with breakout, target, invalidation, status | Recent breaks still in play |
| `candles` | Candlestick library | Only patterns in the right place |
| `momentum` | RSI and MACD divergence, stochastic, CCI, rate of change, Donchian | Divergence, else Donchian break |
| `smartMoney` | Equal highs/lows, sweeps, order blocks, fair-value gaps, premium/discount | Latest sweep, and block price stands in |
| `volatility` | ATR percentile, compression, session profile, gaps, shocks, London breakout | Breakout of the Asian range; veto above the 97th ATR percentile |
| `crossMarket` | Currency strength without the symbol itself, risk-on/off | Base against quote currency |

Each module is set in `analysis.modules.<name>`:

- `off`: not computed
- `report` (**default for all**): shown and counted in the score, no influence on trades
- `filter`: may also block an entry when its vote is 0.3 or more against the trade

**Why report is the default for all:** describing the market is useful to users and harmless. Letting a module touch trades needs evidence, and there is none yet. A module can only block trades, never cause one. `analysis.minScore` is a further optional filter, off by default.

Chart patterns do not repaint: points and lines are fixed when the last swing is confirmed (3 candles later), and only the status changes. The exception is a flag or pennant that is still `forming`: its lines follow the pause until it breaks, and it disappears if the pause becomes too long or too deep. A pattern that does nothing for 60 candles is also marked `failed`. Detector tolerances are constants in the code, not settings, to keep the number of adjustable values down.

`resample(candles, fromTf, toTf, { sessionOpenUtc, now })` marks the last candle `forming` and an incomplete first one `partial`. `correlationMatrix(candlesBySymbol, timeframe, now)` can be passed to `riskGate` as `correlations`, in addition to the fixed groups.

## Backtest

```
node backtest.js --symbol=EURUSD --m15=EURUSD_M15.csv --h1=EURUSD_H1.csv --h4=EURUSD_H4.csv --offset=nyclose --spec=spec.json --spread=0.00012 --slippage=0.00002 --commission=7
node backtest.js ... --mode=all        all three modes
node backtest.js ... --folds=4         walk-forward
node backtest.js ... --ablation=yes    effect of each context module
```

Files: `time,open,high,low,close,volume`, or an MT5 bar export (its spread column is used, and may understate the real spread). `--offset=nyclose` converts the usual broker time (UTC+2, UTC+3 in US summer); otherwise give minutes ahead of UTC. **Check this first**: a wrong offset shifts every session. Missing H1 and H4 are built from M15.

Rules: filled at the next candle's open, at bid or ask plus slippage. If stop and target lie in one candle, the stop counts. Gaps through the stop fill at the gap. A moved stop works from the next candle. Not simulated: swap, news slippage, spread changes inside a candle, several symbols together (so correlation and total-risk caps are not exercised).

Reported: trades, win rate, average and expected R, standard error, profit factor, drawdown, losing streak, by regime, mode, side and exit. An expectancy below about twice its standard error cannot be told apart from luck.

**Ablation** compares the plain engine with the engine plus one module as `filter`, in an earlier and a later part of the history. Set a module to `filter` only if the verdict is `improves out-of-sample results`. Checking again and again on the same later part uses it up. The report warns about few trades and about the 101 adjustable numbers.

## Known limitations

- The daily lock stops new trades; it does not close open ones, which can still lose more.
- Trading days are UTC days for the lock. Built daily candles use a fixed opening hour (22 UTC), one hour off in US summer time; supply the broker's own D1 candles to avoid that.
- Session windows are fixed UTC windows, wide enough for summer and winter.
- News protection is only as good as the event list the admin enters.
- ATR uses Wilder's smoothing; the ATR shown in MT5 is a simple average and differs slightly.
- The engine keeps no memory. The caller stores `lockState`, `initialSl`, `partialDone`, `steps` and the used `signalId`s.

## Eight strategies, one decision

Every strategy that is switched on (`strategies.<id>`, all on by default) proposes an idea on the same closed candle. Each idea goes through the SAME
four signals, higher-timeframe rule, stop, target, spread, session and news checks. The best ready one is taken (most signals, then most reward).
If two ready ideas point in opposite directions nothing is traded (`strategies_disagree`). Nothing but a confirmed idea trades during a price spike.

None of them is proven on real prices. The synthetic tests check behaviour, not profit. `backend/strategy-test.sh` plays the broker's real past prices
through all of them and prints the result per strategy; a losing one can be switched off in admin.
