'use strict';
/**
 * Every threshold of the engine, in ONE documented table. `defaultConfig()` builds the nested object from it,
 * `validateConfig()` checks against it, and the admin panel can draw its form from `configSchema()`.
 *
 * These are conventional starting values. They were NOT optimised on market data (see README).
 */

// [path, default, min, max, why it exists]  (numbers)
const NUMBERS = [
  ['data.minHtfCandles', 220, 210, 5000, 'EMA200 needs 200 candles before it exists, plus some to measure its slope.'],
  ['data.minSetupCandles', 220, 210, 5000, 'Same reason, on the setup timeframe.'],
  ['data.minTriggerCandles', 100, 60, 5000, 'MACD, ATR and swings need warm-up on the trigger timeframe.'],
  ['data.maxCandles', 1000, 300, 5000, 'Only the newest N closed candles are used, so live and backtest see the same amount of history.'],
  ['data.maxStaleCandles', 2, 1, 10, 'A trigger candle that closed longer ago than this many candles is old news: do not trade on it.'],

  ['htf.emaPeriod', 200, 50, 300, 'The long average that defines the overall direction.'],
  ['htf.slopeLookback', 10, 3, 50, 'Candles over which the slope of that average is measured.'],
  ['htf.minSlopeAtr', 0.1, 0, 3, 'Slope (in ATR over the lookback) below which the average counts as flat.'],

  ['zones.swingLeft', 3, 1, 10, 'Candles to the left that a swing must exceed.'],
  ['zones.swingRight', 3, 1, 10, 'Candles to the right needed to CONFIRM a swing. This delay is what prevents look-ahead.'],
  ['zones.widthAtr', 0.6, 0.1, 2, 'Swings closer together than this (ATR) are the same zone. Levels are areas, not lines.'],
  ['zones.minWidthAtr', 0.2, 0.02, 1, 'Smallest thickness of a zone (ATR).'],
  ['zones.minTouches', 2, 1, 5, 'A level respected once can be chance; the latest swing high and low are always kept as well.'],
  ['zones.recencyHalfLife', 150, 10, 2000, 'Candles after which a touch counts half: old levels matter less.'],
  ['zones.maxPerSide', 6, 1, 20, 'How many zones above and below price are kept.'],
  ['zones.minDistanceAtr', 0.5, 0, 5, 'Never enter closer than this (trigger ATR) to an opposing zone.'],

  ['regime.adxPeriod', 14, 5, 50, 'Wilder ADX period.'],
  ['regime.adxTrend', 25, 18, 50, 'ADX at or above this: a trend is present.'],
  ['regime.adxRange', 20, 5, 30, 'ADX at or below this: no trend. Between the two is a transition: stand aside.'],
  ['regime.diConflict', 12, 0, 60, 'If the DI lines disagree with the averages by more than this, the trend is in doubt.'],
  ['regime.bbPeriod', 20, 5, 100, 'Bollinger period.'],
  ['regime.bbStdDev', 2, 0.5, 4, 'Bollinger width in standard deviations.'],
  ['regime.bandwidthLookback', 100, 20, 500, 'History against which the present bandwidth is ranked.'],
  ['regime.squeezePercentile', 10, 0, 50, 'Bandwidth in its lowest X percent = squeeze. Fading a squeeze is dangerous, it often ends in a breakout.'],
  ['regime.atrMedianLookback', 100, 20, 500, 'History for the normal ATR.'],
  ['regime.spikeAtrRatio', 2.2, 1.2, 10, 'ATR this many times its median = abnormal volatility: stand aside.'],
  ['regime.spikeCandleAtr', 3.5, 1.5, 15, 'One candle this many times the previous ATR = shock (often news): stand aside.'],
  ['regime.spikeCandleMemory', 3, 1, 20, 'How many recent trigger candles are checked for a shock.'],

  ['trend.emaFast', 21, 5, 50, 'Near edge of the pullback area.'],
  ['trend.emaSlow', 50, 20, 150, 'Far edge of the pullback area.'],
  ['trend.emaLong', 200, 100, 300, 'Trend filter on the setup timeframe.'],
  ['trend.zoneTolAtr', 0.25, 0, 1, 'How close (setup ATR) price must come to the pullback area.'],
  ['trend.pullbackCandles', 8, 2, 30, 'The pullback must have touched the area within this many trigger candles.'],
  ['trend.failAtr', 0.5, 0, 3, 'A close this far (setup ATR) beyond the slow average means the pullback failed.'],
  ['trend.maxExtensionAtr', 1, 0.1, 5, 'Do not chase: the close must still be this near (setup ATR) to the fast average.'],

  ['range.lookback', 72, 30, 300, 'Setup candles searched for a range.'],
  ['range.minCandles', 20, 8, 200, 'A range younger than this is just a pause.'],
  ['range.minTouches', 2, 2, 6, 'Each side must have been respected this many times.'],
  ['range.toleranceAtr', 0.7, 0.1, 2, 'Swings within this span (setup ATR) are touches of the same edge.'],
  ['range.minHeightAtr', 3, 1, 20, 'A thinner range has no room for a stop and a target after costs.'],
  ['range.maxHeightAtr', 15, 4, 60, 'Something taller is not a tradable range.'],
  ['range.maxOutsidePercent', 8, 0, 40, 'Share of closes allowed outside the edges.'],
  ['range.nearEdgeAtr', 0.5, 0.05, 2, 'How near (setup ATR) price must have come to the edge.'],
  ['range.edgeCandles', 6, 2, 30, 'The edge must have been touched within this many trigger candles.'],
  ['range.percentB', 0.3, 0, 0.5, 'Buy only with %B at or below this (sell: at or above 1 minus this): Bollinger must agree it is an extreme.'],
  ['range.rsiPeriod', 14, 5, 50, 'RSI period.'],
  ['range.rsiOversold', 30, 5, 45, 'Buy side extreme.'],
  ['range.rsiOverbought', 70, 55, 95, 'Sell side extreme.'],

  ['momentum.macdFast', 12, 3, 50, 'MACD fast average.'],
  ['momentum.macdSlow', 26, 10, 100, 'MACD slow average.'],
  ['momentum.macdSignal', 9, 3, 50, 'MACD signal average.'],

  ['patterns.engulfMinBodyAtr', 0.4, 0.05, 3, 'An engulfing body smaller than this (ATR) is noise.'],
  ['patterns.engulfPrevMinBodyAtr', 0.05, 0, 1, 'Swallowing a doji proves nothing.'],
  ['patterns.pinMinRangeAtr', 0.7, 0.1, 5, 'A tiny pin bar is noise.'],
  ['patterns.pinWickToBody', 2, 1, 10, 'Rejection wick at least this many times the body.'],
  ['patterns.pinWickToRange', 0.6, 0.4, 0.95, 'Rejection wick share of the whole candle.'],
  ['patterns.pinOppositeWick', 0.25, 0, 0.5, 'A long wick on the other side too means indecision.'],
  ['patterns.pinCloseLocation', 0.35, 0.05, 0.5, 'The close must be within this share of the favourable end.'],
  ['patterns.bosSwing', 2, 1, 10, 'Swing size (candles each side) for break of structure.'],
  ['patterns.bosBufferAtr', 0.05, 0, 1, 'The close must clear the swing by this much (ATR).'],

  ['stops.atrPeriod', 14, 5, 50, 'Wilder ATR period.'],
  ['stops.slAtr', 1.5, 0.5, 6, 'Smallest stop distance (trigger ATR): closer stops are hit by noise.'],
  ['stops.maxSlAtr', 4, 1, 30, 'If the structure needs a wider stop than this, skip the trade.'],
  ['stops.bufferAtr', 0.25, 0, 2, 'Extra distance beyond the wick or zone, because obvious levels get overshot.'],
  ['stops.rewardRisk', 2, 0.3, 10, 'Target distance as a multiple of risk, when no zone is in the way.'],
  ['stops.minRewardRisk', 1.5, 0.1, 10, 'Least free room (in R) to the next opposing zone.'],
  ['stops.maxCostAtr', 0, 0, 10, 'No trade when spread plus commission are more than this many trigger ATR: the usual move could not even pay for them. 0 = off.'],
  ['stops.maxCostPart', 0, 0, 1, 'No trade when spread plus commission are more than this part of the risk (the distance to the stop). 0 = off.'],
  ['stops.minCostMultiple', 4, 0, 100, 'The full target must be at least this many times the spread plus commission. Stop and target are widened (and the lots get smaller) until it is. 0 = off.'],

  ['spread.maxAtrFraction', 0.15, 0.01, 1, 'Spread above this fraction of ATR is expensive.'],
  ['spread.maxMedianMultiple', 2, 1, 20, 'Spread above this multiple of its recent median is abnormal. Entry is blocked when BOTH are exceeded.'],
  ['spread.hardAtrFraction', 0.3, 0.02, 2, 'Above this fraction of ATR entry is blocked even if such a spread is usual for the symbol.'],
  ['spread.minHistory', 10, 1, 500, 'With fewer samples there is no usable median and the ATR fraction decides alone.'],

  ['news.minutesBefore', 30, 0, 720, 'Used when an event does not carry its own number.'],
  ['news.minutesAfter', 30, 0, 720, 'Used when an event does not carry its own number.'],
  ['news.tightenAtr', 1, 0.2, 5, 'If tightening is on: stop distance (ATR) from price during the news window.'],
  ['news.tightenMinR', -5, -5, 5, 'Only trades with at least this profit (R) are pulled closer during the news window.'],

  ['risk.riskPercent', 1, 0.05, 2, 'Percent of the account risked per trade. 2 is a hard ceiling.'],
  ['risk.dailyLossPercent', 3, 0.5, 10, 'Loss of the day at which no new trades are opened until the next UTC day.'],
  ['risk.maxOpenTrades', 3, 1, 20, 'Open trades at the same time.'],
  ['risk.maxOpenRiskPercent', 3, 0.1, 10, 'Sum of the risk of all open trades, new one included.'],
  ['risk.maxPerSymbol', 1, 1, 5, 'Open trades per symbol. Also protects against sending the same signal twice.'],
  ['risk.maxMarginUsePercent', 80, 5, 95, 'Share of the free margin one new trade may use.'],
  ['risk.assumedLeverage', 30, 1, 500, 'Used only when neither the spec nor the account gives margin or leverage. Low on purpose.'],
  ['risk.maxCorrelated', 1, 1, 10, 'Same-direction trades allowed inside one correlation group.'],

  ['manage.breakEvenR', 1, 0.3, 5, 'Profit (R) at which the stop moves to entry.'],
  ['manage.breakEvenBufferR', 0.05, 0, 0.5, 'Least buffer beyond entry (R); the spread and commission are used when larger.'],
  ['manage.trailAtr', 2.5, 0.5, 10, 'Chandelier distance: best price minus this many ATR.'],
  ['manage.trailStartR', 1, 0.3, 10, 'Profit (R) at which trailing starts.'],
  ['manage.trailStructureBufferAtr', 0.25, 0, 3, 'Buffer beyond the swing in structure mode.'],
  ['manage.minStepAtr', 0.1, 0, 2, 'Ignore stop improvements smaller than this, to avoid flooding the broker.'],
  ['manage.timeStopCandles', 48, 0, 5000, 'Trigger candles after which a trade going nowhere is closed. 0 = off.'],
  ['manage.timeStopMinR', 0.5, -1, 5, 'Trades at or above this profit (R) are left alone by the time stop.'],
  ['manage.maxSeconds', 0, 0, 86400, 'Seconds after which a trade is closed whatever it has earned. 0 = off.'],
  ['manage.maxCandles', 0, 0, 5000, 'Trigger candles after which a trade is closed whatever it has earned. 0 = off.'],
  ['manage.lockFromR', 0.6, 0.2, 10, 'Best profit (R) from which a part of it is locked in with the stop, if lockFraction is above 0.'],
  ['manage.lockFraction', 0, 0, 0.9, 'Part of the best profit the stop protects. 0 = off.'],
  ['manage.turnExitR', 0, 0, 5, 'A trade at or above this profit (R) is closed when a candle closes against it beyond the 9-candle average. 0 = off.'],
  ['manage.partialAtR', 1, 0.3, 10, 'Profit (R) at which a part is closed, if partial closing is on.'],
  ['manage.partialFraction', 0.5, 0.1, 0.9, 'Part of the position closed.'],
  ['manage.tp1R', 0, 0, 10, 'First target (R): a part is closed there and the stop goes to entry plus costs. The last target is the one at the broker. 0 = one target only.'],
  ['manage.tp2R', 0, 0, 20, 'Second target (R): another part is closed and the stop goes to the first target. 0 = off.'],
  ['manage.tp1Part', 0.4, 0.1, 0.9, 'Part of the position closed at the first target.'],
  ['manage.tp2Part', 0.5, 0.1, 0.9, 'Part of what is left closed at the second target.'],
  ['manage.trailTightenPerR', 0, 0, 3, 'For every R of profit beyond trailStartR the trailing distance shrinks by this many ATR. 0 = off.'],
  ['manage.trailMinAtr', 1, 0.3, 10, 'The trailing distance never shrinks below this many ATR.'],
  ['manage.cutLossR', 0, 0, 0.95, 'A trade losing at least this much (R) is closed early when structure and both averages have turned against it. 0 = off.'],
  ['manage.patienceCandles', 0, 0, 500, 'Candles a trade is given before it may be judged. After that it is closed only when no life is left in it: a loser that will not come back, a winner that will not reach its target. It then replaces cutLossR and the time stop. 0 = off.'],
  ['manage.lifeSigns', 4, 2, 5, 'How many of the five signs that a trade is dead must agree, on two candles in a row.'],
  ['manage.extendMax', 0, 0, 5, 'How many times the target may move on while price runs strongly towards it. 0 = off.'],
  ['manage.extendAtPart', 0.85, 0.5, 0.98, 'Part of the way to the target from which it may move on.'],
  ['manage.extendByR', 1, 0.2, 5, 'How far (R) the target moves on.'],
  ['manage.extendLock', 0.6, 0.2, 0.9, 'Part of the present profit the stop protects when the target moves on.'],
  ['manage.weekendCloseMinutes', 0, 0, 600, 'Trades are closed this many minutes before Friday 21:00 UTC, except where trading goes on at weekends. 0 = off.'],
  ['manage.flatAtMinute', 0, 0, 1439, 'Minute of the UTC day at which every open trade is closed (1230 = 20:30): a day trade does not stay over night. 0 = off.'],
  ['manage.maxSpreadR', 0, 0, 5, 'While the spread is wider than this (R) no stop is pulled closer and no trade is closed by judgement. 0 = off.'],

  ['auto.strongAdx', 30, 20, 60, 'Auto mode: a trend this strong is a clean condition.'],
  ['auto.quietAdx', 16, 5, 25, 'Auto mode: a range this quiet is a clean condition.'],
  ['auto.maxAtrRatio', 1.5, 1, 5, 'Auto mode: above this ATR/median ratio all 4 signals are required.'],
  ['auto.maxSpreadUse', 0.6, 0.1, 1, 'Auto mode: above this share of the ATR spread limit all 4 signals are required.'],

  ['risk.correlationLimit', 0.8, 0.3, 1, 'If a measured correlation matrix is supplied: pairs at least this correlated count as one group.'],

  ['analysis.filterVote', 0.3, 0, 1, 'A module set to "filter" blocks an entry when its vote is this strong AGAINST the trade.'],
  ['analysis.minScore', -100, -100, 100, 'Entry needs at least this context score in the direction of the trade. -100 = never blocks.'],
  ['analysis.maxAtrPercentile', 97, 50, 100, 'Volatility module as filter: no entry when ATR is in the top part of its own history.'],
  ['analysis.dayOpenUtcHour', 22, 0, 23, 'UTC hour at which a trading day begins when days are built from smaller candles (17:00 New York = 22 in winter, 21 in summer).'],

  ['manual.maxDriftR', 0.3, 0, 2, 'A market signal is refused once price has moved this far (R) from the entry the admin gave.'],
];
const INTEGERS = new Set(NUMBERS.filter((n) => /(extendMax|Candles|Period|Lookback|lookback|Touches|swing(Left|Right)|bosSwing|maxPer|ema(Fast|Slow|Long)|macd|HalfLife|Memory|minHistory|dayOpenUtcHour|maxOpenTrades|maxCorrelated|minutes)/.test(n[0].split('.')[1])).map((n) => n[0]));

const MODULES = ['trendMap', 'levels', 'chartPatterns', 'candles', 'momentum', 'smartMoney', 'volatility', 'crossMarket'];
const CHOICES = [
  ['strategyMode', 'auto', ['auto', 'conservative', 'aggressive', 'scalp', 'day', 'swing', 'reversion', 'follow', 'turbo', 'rapid', 'scalper'], 'Admin default; each user may choose another.'],
  // off = not computed; report = shown and part of the context score; filter = may also BLOCK entries.
  // Default is report for all: no module has shown on real data that it improves results, so none may touch a trade.
  ...MODULES.map((m) => [`analysis.modules.${m}`, 'report', ['off', 'report', 'filter'], `Context module ${m}.`]),
  ['manage.trailMode', 'atr', ['atr', 'structure', 'off'], 'Chandelier (ATR) or behind the last confirmed swing.'],
];
const STRATEGY_IDS = ['trend', 'range', 'breakout', 'session', 'pattern', 'sweep', 'zone', 'divergence', 'quick', 'burst', 'trend_scalp', 'liquidity_scalp', 'momentum_scalp'];
const BOOLEANS = [
  // All on: the owner wants every strategy to work. None has proven itself on real prices yet; results are kept per strategy so that a losing one can be switched off.
  ...STRATEGY_IDS.map((id) => [`strategies.${id}`, true, `Let the ${id} strategy open trades.`]),
  ['analysis.report', false, 'Attach the context report to every analysis. It costs time and changes no decision.'],
  ['sessions.enabled', true, 'Trade only inside the windows below.'],
  ['sessions.always', false, 'True = around the clock and at weekends (meant for a per-symbol override such as BTCUSD). The rollover block still applies.'],
  ['news.enabled', true, 'Block entries around the events the caller supplies.'],
  ['news.tightenStops', false, 'Also pull stops closer during the news window.'],
  ['manage.flatWaits', false, 'Together with holdLosers: at flatAtMinute only trades that are ahead are closed, the ones behind wait for their stop, their target or a later evening.'],
  ['manage.holdLosers', false, 'A trade that is behind is left alone until its stop, its target, the end of the day or the weekend: no time limit and no early judgement closes it.'],
  ['stops.fullTarget', false, 'Levels never bring the target closer. Where one is nearer than minRewardRisk the trade is left out instead.'],
  ['stops.capCosts', false, 'When minCostMultiple asks for more than maxSlAtr: use maxSlAtr and trade, do not refuse. For demo accounts without limits.'],
  ['manage.partialEnabled', false, 'Close a part of the position on the way.'],
];
// Windows are UTC, [start, end). London and New York move by an hour with daylight saving; the defaults are wide
// enough for both seasons. Rollover is 17:00 New York = 21:00 UTC in summer, 22:00 in winter: the block covers both.
const TIMES = [
  ['sessions.rolloverStart', '20:45', 'Start of the thin hour around rollover.'],
  ['sessions.rolloverEnd', '22:15', 'End of it.'],
  ['analysis.asiaStart', '00:00', 'Asian session, for its range.'],
  ['analysis.asiaEnd', '07:00', 'End of the Asian session; breaks of its range count from here.'],
  ['analysis.newYorkOpen', '12:00', 'Opening price of New York is taken here.'],
  ['sessions.fridayCutoff', '19:00', 'No new trades after this on Friday: the weekend gap can jump over a stop.'],
];
const DEFAULT_WINDOWS = [{ name: 'London', start: '07:00', end: '16:00' }, { name: 'New York', start: '12:00', end: '21:00' }];
// sign -1 would mean "moves the opposite way to the others in the group".
const DEFAULT_GROUPS = [
  { name: 'EUR and GBP against USD', symbols: { EURUSD: 1, GBPUSD: 1 } },
  { name: 'US indices', symbols: { US30: 1, NAS100: 1 } },
  { name: 'JPY crosses', symbols: { USDJPY: 1, GBPJPY: 1 } },
];
const DEFAULT_OVERRIDES = { BTCUSD: { sessions: { always: true } } };

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const getPath = (o, p) => p.split('.').reduce((a, k) => (isObj(a) && Object.hasOwn(a, k) ? a[k] : undefined), o);
function setPath(o, p, v) {
  const ks = p.split('.'); const last = ks.pop(); let a = o;
  for (const k of ks) { if (!isObj(a[k])) a[k] = {}; a = a[k]; }
  a[last] = v;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
function freeze(x) { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; }

function defaultConfig() {
  const c = {};
  for (const [p, d] of [...CHOICES, ...NUMBERS, ...BOOLEANS, ...TIMES]) setPath(c, p, d);
  c.sessions.windows = clone(DEFAULT_WINDOWS);
  c.correlationGroups = clone(DEFAULT_GROUPS);
  c.symbolOverrides = clone(DEFAULT_OVERRIDES);
  return c;
}

/** Flat description for an admin form. */
function configSchema() {
  return [
    ...CHOICES.map(([path, def, choices, doc]) => ({ path, type: 'choice', default: def, choices: [...choices], doc })),
    ...NUMBERS.map(([path, def, min, max, doc]) => ({ path, type: INTEGERS.has(path) ? 'integer' : 'number', default: def, min, max, doc })),
    ...BOOLEANS.map(([path, def, doc]) => ({ path, type: 'boolean', default: def, doc })),
    ...TIMES.map(([path, def, doc]) => ({ path, type: 'time', default: def, doc })),
  ];
}

const KNOWN = new Set([...NUMBERS, ...CHOICES, ...BOOLEANS, ...TIMES].map((x) => x[0]).concat('sessions.windows', 'correlationGroups', 'symbolOverrides'));
function unknownPaths(o, prefix = '') {
  const out = [];
  for (const k of Object.keys(o)) {
    const p = prefix + k;
    if (KNOWN.has(p)) continue;
    if (isObj(o[k]) && (!prefix || p === 'analysis.modules')) out.push(...unknownPaths(o[k], p + '.')); else out.push(p);
  }
  return out;
}

// Pairs that must stay in order, otherwise the rules contradict each other.
const ORDER = [
  ['regime.adxRange', 'regime.adxTrend', true], ['trend.emaFast', 'trend.emaSlow', true], ['trend.emaSlow', 'trend.emaLong', true],
  ['momentum.macdFast', 'momentum.macdSlow', true], ['stops.slAtr', 'stops.maxSlAtr', false], ['stops.minRewardRisk', 'stops.rewardRisk', false],
  ['spread.maxAtrFraction', 'spread.hardAtrFraction', false], ['range.minHeightAtr', 'range.maxHeightAtr', true],
  ['zones.minWidthAtr', 'zones.widthAtr', false], ['data.minHtfCandles', 'data.maxCandles', false], ['data.minSetupCandles', 'data.maxCandles', false], ['data.minTriggerCandles', 'data.maxCandles', false], ['range.minCandles', 'range.lookback', true], ['risk.riskPercent', 'risk.maxOpenRiskPercent', false],
];

/**
 * Fill in defaults, CLAMP numbers that are out of bounds (a warning) and REJECT values that make no sense (an error;
 * the default is put in place and ok is false, and the engine refuses to trade on a config with errors).
 * Returns { ok, config (frozen), errors[], warnings[] }.
 */
function validateConfig(input) {
  const errors = []; const warnings = []; const out = defaultConfig();
  if (input !== undefined && input !== null && !isObj(input)) return { ok: false, config: freeze(out), errors: ['config must be an object'], warnings };
  const cfg = input || {};
  for (const p of unknownPaths(cfg)) warnings.push(`${p}: unknown setting, ignored`);
  // A group given as something other than an object would silently hide everything inside it.
  for (const g of new Set([...KNOWN].filter((p) => p.includes('.')).map((p) => p.split('.')[0]))) if (cfg[g] !== undefined && !isObj(cfg[g])) errors.push(`${g}: must be an object`);
  if (isObj(cfg.analysis) && cfg.analysis.modules !== undefined && !isObj(cfg.analysis.modules)) errors.push('analysis.modules: must be an object');

  for (const [p, d, min, max] of NUMBERS) {
    const v = getPath(cfg, p);
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${p}: must be a number (default ${d} used)`); continue; }
    let n = Math.min(max, Math.max(min, v));
    if (n !== v) warnings.push(`${p}: ${v} is outside ${min} to ${max}, set to ${n}`);
    if (INTEGERS.has(p) && !Number.isInteger(n)) { n = Math.round(n); warnings.push(`${p}: rounded to ${n}`); }
    setPath(out, p, n);
  }
  for (const [p, d, list] of CHOICES) { const v = getPath(cfg, p); if (v === undefined) continue; if (list.includes(v)) setPath(out, p, v); else errors.push(`${p}: must be one of ${list.join(', ')} (default ${d} used)`); }
  for (const [p, d] of BOOLEANS) { const v = getPath(cfg, p); if (v === undefined) continue; if (typeof v === 'boolean') setPath(out, p, v); else errors.push(`${p}: must be true or false (default ${d} used)`); }
  for (const [p, d] of TIMES) { const v = getPath(cfg, p); if (v === undefined) continue; if (isTime(v)) setPath(out, p, v); else errors.push(`${p}: must be HH:MM (default ${d} used)`); }

  const w = getPath(cfg, 'sessions.windows');
  if (w !== undefined) {
    if (Array.isArray(w) && w.length && w.every((x) => isObj(x) && isTime(x.start) && isTime(x.end) && x.start !== x.end)) out.sessions.windows = w.map((x) => ({ name: String(x.name || 'session'), start: x.start, end: x.end }));
    else errors.push('sessions.windows: needs a list of { name, start, end } with HH:MM times');
  }
  if (cfg.correlationGroups !== undefined) {
    const g = cfg.correlationGroups;
    if (Array.isArray(g) && g.every((x) => isObj(x) && isObj(x.symbols) && Object.values(x.symbols).every((s) => s === 1 || s === -1))) out.correlationGroups = g.map((x) => ({ name: String(x.name || 'group'), symbols: Object.fromEntries(Object.entries(x.symbols).map(([k, v]) => [k.toUpperCase(), v])) }));
    else errors.push('correlationGroups: needs a list of { name, symbols: { SYMBOL: 1 or -1 } }');
  }
  for (const [a, b, strict] of ORDER) {
    const x = getPath(out, a); const y = getPath(out, b);
    if (strict ? x >= y : x > y) {
      errors.push(`${a} (${x}) must be ${strict ? 'below' : 'at most'} ${b} (${y}); defaults used for both`);
      const d = defaultConfig(); setPath(out, a, getPath(d, a)); setPath(out, b, getPath(d, b));
    }
  }
  if (cfg.symbolOverrides !== undefined) {
    if (!isObj(cfg.symbolOverrides) || !Object.values(cfg.symbolOverrides).every(isObj)) errors.push('symbolOverrides: needs { SYMBOL: { partial config } }');
    else {
      out.symbolOverrides = {};
      for (const [s, o] of Object.entries(cfg.symbolOverrides)) {
        // Account-wide limits are not per symbol; letting them in here would look like it works while doing nothing.
        if (o.risk !== undefined || o.symbolOverrides !== undefined || o.correlationGroups !== undefined) { errors.push(`symbolOverrides.${s}: risk, correlationGroups and symbolOverrides cannot be overridden per symbol`); continue; }
        const r = validateConfig(merge({ ...clone(out), symbolOverrides: {} }, o));
        r.errors.forEach((e) => errors.push(`symbolOverrides.${s}: ${e}`)); r.warnings.forEach((e) => warnings.push(`symbolOverrides.${s}: ${e}`));
        out.symbolOverrides[s.toUpperCase()] = clone(o);
      }
    }
  }
  const config = freeze(out);
  if (!errors.length) VALID.add(config);
  return { ok: !errors.length, config, errors, warnings };
}

function merge(a, b) { const o = { ...a }; for (const k of Object.keys(b)) o[k] = isObj(a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : b[k]; return o; }

// Validated configs are frozen, so remembering them is safe and changes no result, only speed.
const VALID = new WeakSet(); const PER_SYMBOL = new WeakMap();
/** Validated config for one symbol (its overrides applied), or for the whole account when symbol is omitted. */
function resolveConfig(input, symbol) {
  const base = input && VALID.has(input) ? { ok: true, config: input, errors: [], warnings: [] } : validateConfig(input);
  const key = String(symbol || '').toUpperCase();
  if (!base.ok || !key || !Object.hasOwn(base.config.symbolOverrides, key)) return base;
  let m = PER_SYMBOL.get(base.config);
  if (!m) { m = new Map(); PER_SYMBOL.set(base.config, m); }
  if (!m.has(key)) m.set(key, validateConfig(merge({ ...clone(base.config), symbolOverrides: {} }, base.config.symbolOverrides[key])));
  return m.get(key);
}

const MODES = CHOICES[0][2];
/** The user's own mode if it is a real one, otherwise the admin's default. */
const resolveMode = (userMode, cfg) => (MODES.includes(userMode) ? userMode : cfg.strategyMode);

module.exports = { defaultConfig, validateConfig, resolveConfig, resolveMode, configSchema, MODES, MODULES, STRATEGY_IDS, isObj };
