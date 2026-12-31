'use strict';
/**
 * Facade of the decision library. Pure and deterministic: time and all data are passed in, nothing is read from the
 * network, disk or clock, nothing is stored. Order of thought, like a trader working top-down:
 *   1. is the data usable?  2. higher timeframe: direction and zones  3. regime  4. the setup that fits the regime
 *   5. confirmation candle and confluence count  6. stop, target, room  7. session, spread, news
 * Everything is reported, passed or not, so each decision can be explained.
 */
const configLib = require('./config');
const { closedCandles, makeFrame, TF_MS } = require('./candles');
const { findSwings, higherBias, buildZones, assignRoles, nearestZones, detectRange } = require('./levels');
const { classifyRegime } = require('./regime');
const { STRATEGIES, regimeIdea, eventIdeas } = require('./strategies');
const { detectPatterns } = require('./patterns');
const { buildConfluence } = require('./confluence');
const { buildStops, specProblem } = require('./stops');
const { checkSession, checkNews } = require('./sessions');
const { checkSpread, sizeOrder, riskGate, dailyLock } = require('./risk');
const { manageOpenTrade } = require('./tradeManagement'); const { manageTogether } = require('./care'); const { weigh, applyEvidence, farTarget, RIDE } = require('./evidence'); const { growthOf, riskFor } = require('./growth');
const { analyzeContext, contextBlocks } = require('./analysis/context');
const { resample } = require('./analysis/timeframes');
const { correlationMatrix } = require('./analysis/crossMarket');

const { PROFILES, profileOf, fastConfig, freeConfig } = require('./fast');
const { conditionOf, refuse, readingsOf, leanOf: agreeing, TURNS } = require('./playbook'); const { FULL, LEAN, strengthOf, earlyEntry, promising, trendSide, tooCalm } = require('./strength');

const SIGNALS = ['higher_timeframe', 'setup', 'momentum', 'price_action'];
const empty = (symbol, mode) => ({
  decision: 'wait', source: 'engine', symbol: symbol === undefined ? null : symbol, signalId: null, mode, strategy: null, strategies: [], agree: [], side: null, entry: null, sl: null, tp: null, rr: null, reasons: [], blockedBy: [],
  confluence: { passed: 0, required: 4, requiredWhy: 'nothing analysed', mandatory: ['setup', 'price_action'], ok: false, missingMandatory: ['setup', 'price_action'], signals: SIGNALS.map((name) => ({ name, ok: false, detail: 'not analysed' })) },
  regime: { state: 'unknown' }, htf: { timeframe: null, bias: 'neutral', zones: [] }, trigger: { timeframe: null, time: null, pattern: null, patterns: [] },
  filters: { session: null, spread: null, news: null }, atr: null, context: null, strength: 0, lean: null,
});

/** Pick H4/H1/M15, with the fallbacks H1 for direction and M5 for the trigger. */
function loadFrames(candles, now, cfg, fast) {
  // The quick modes read smaller candles; without those they work on the usual ones.
  const [T1, T2, T3, T3b] = fast && candles && Array.isArray(candles[fast.frames[2]]) && candles[fast.frames[2]].length ? [...fast.frames, fast.frames[2]] : ['H4', 'H1', 'M15', 'M5'];
  const d = cfg.data; const src = candles && typeof candles === 'object' ? candles : {}; const notes = [];
  const load = (tf, min) => {
    if (src[tf] === undefined || src[tf] === null || (Array.isArray(src[tf]) && !src[tf].length)) return { missing: true, code: 'missing_timeframe', detail: `${tf} candles are missing` };
    const r = closedCandles(src[tf], tf, now, d.maxCandles); if (!r.ok) return r;
    if (r.candles.length < min) return { missing: true, code: 'not_enough_candles', detail: `${tf} has ${r.candles.length} closed candles, ${min} needed` };
    return { ok: true, frame: makeFrame(tf, r.candles, cfg) };
  };
  // Only a MISSING or too short series falls back. Broken data stops the analysis: something is wrong with the feed.
  const pick = (a, b, min) => { const x = load(a, min); if (x.ok || !x.missing) return x; const y = load(b, min); if (y.ok) notes.push(`${x.detail}; ${b} used instead`); return y.ok || !y.missing ? y : x; };
  // Never fewer than the longest indicator needs, even if somebody configures a small minimum with a long average.
  const m = cfg.momentum; const macdNeed = m.macdSlow + m.macdSignal; const p = Math.max(2 * cfg.regime.adxPeriod, cfg.regime.bbPeriod + 1, cfg.stops.atrPeriod, macdNeed);
  const needHtf = Math.max(d.minHtfCandles, cfg.htf.emaPeriod + cfg.htf.slopeLookback, cfg.stops.atrPeriod); const needSetup = Math.max(d.minSetupCandles, cfg.trend.emaLong, p); const needTrig = Math.max(d.minTriggerCandles, macdNeed + 1, cfg.range.rsiPeriod + cfg.range.edgeCandles + 1, cfg.stops.atrPeriod + cfg.regime.spikeCandleMemory);
  const h1 = load(T2, needSetup); if (!h1.ok && !h1.missing) return h1;
  const h4 = load(T1, needHtf); if (!h4.ok && !h4.missing) return h4;
  const trigger = pick(T3, T3b, needTrig); if (!trigger.ok) return trigger;
  if (!h4.ok && !h1.ok) return { code: h4.code, detail: `${h4.detail}; ${h1.detail}` };
  const h1Direction = h1.ok && h1.frame.last + 1 >= needHtf;
  if (!h4.ok && !h1Direction) return { code: h4.code, detail: `${h4.detail}; ${T2} is too short to replace it` };
  let setup = h1;
  if (!h1.ok) { if (trigger.frame.last + 1 < needSetup) return h1; setup = trigger; notes.push(`${h1.detail}; ${trigger.frame.tf} used for the setup`); }
  if (!h4.ok) notes.push(`${h4.detail}; ${T2} used for the direction`);
  return { ok: true, higher: h4.ok ? h4.frame : h1.frame, setup: setup.frame, trigger: trigger.frame, notes };
}

/** Old data looks exactly like fresh data, so its age must be checked. */
function staleProblem({ higher, setup, trigger }, now, cfg) {
  const t = trigger.candles; const ms = TF_MS[trigger.tf];
  if (now - (t[t.length - 1].time + ms) > cfg.data.maxStaleCandles * ms) return `the last ${trigger.tf} candle is too old`;
  for (const f of [higher, setup]) {
    if (f === trigger) continue;
    // Age counted in trigger candles instead of hours, so a weekend does not make Friday's H4 candle look stale.
    const end = f.candles[f.last].time + TF_MS[f.tf]; let n = 0; for (let i = t.length - 1; i >= 0 && t[i].time >= end; i--) n++;
    if (n > 2 * TF_MS[f.tf] / ms) return `${f.tf} candles stopped while ${trigger.tf} went on`;
  }
  return null;
}

function analyse({ symbol, spec, candles, now, spread, spreadHistory, config, mode, newsEvents, market, free, enterFrom = FULL }) {
  const rc = configLib.resolveConfig(config, symbol); const usedMode = configLib.resolveMode(mode, rc.config); const style = profileOf(usedMode); const fast = style && style.loose ? style : null; const cfg = !rc.ok ? rc.config : free === true ? freeConfig(rc.config, usedMode) : fastConfig(rc.config, usedMode);
  const out = empty(symbol, usedMode); const block = (code, why) => { out.blockedBy.push(code); out.reasons.push(why); return out; };
  if (!rc.ok) return block('bad_config', rc.errors[0]);
  if (typeof symbol !== 'string' || !symbol) return block('bad_symbol', 'no symbol given');
  if (typeof now !== 'number' || !Number.isFinite(now) || now < 1e11 || now > 8e15) return block('bad_time', 'now must be UTC milliseconds');
  const sp = specProblem(spec); if (sp) return block('bad_spec', sp);
  const frames = loadFrames(candles, now, cfg, style); if (!frames.ok) return block(frames.code, frames.detail);
  const stale = staleProblem(frames, now, cfg); if (stale) return block('stale_data', stale);
  const { higher, setup, trigger } = frames; out.reasons.push(...frames.notes);
  if (mode !== undefined && mode !== null && mode !== usedMode) out.reasons.push(`mode "${mode}" is not known, ${usedMode} used`);

  const j = trigger.last; const atr = trigger.atr()[j]; const close = trigger.closes[j]; out.atr = atr;
  if (!(atr > 0) || !(setup.atr()[setup.last] > 0) || !(higher.atr()[higher.last] > 0)) return block('no_volatility', 'price is not moving (ATR is zero)');

  // Higher timeframe.
  const z = cfg.zones; const hs = findSwings(higher.candles, z.swingLeft, z.swingRight); const ss = setup === higher ? hs : findSwings(setup.candles, z.swingLeft, z.swingRight);
  const bias = higherBias(higher, hs, cfg);
  const major = assignRoles(buildZones(higher.candles, hs, higher.atr()[higher.last], cfg), close, trigger.closes).map((q) => ({ ...q, timeframe: higher.tf }));
  // Zones of the setup timeframe also stand in the way, but only the repeatedly tested ones.
  const local = setup === higher ? [] : assignRoles(buildZones(setup.candles, ss, setup.atr()[setup.last], cfg).filter((q) => q.touches >= z.minTouches), close, trigger.closes).map((q) => ({ ...q, timeframe: setup.tf }));
  out.htf = { timeframe: higher.tf, ...bias, zones: nearestZones(major, close, z.maxPerSide), localZones: nearestZones(local, close, z.maxPerSide) };

  // Regime and the matching idea.
  const regime = classifyRegime(setup, trigger, cfg); out.regime = regime;
  const range = detectRange(setup, ss, cfg); out.regime.range = range;
  const ps = findSwings(trigger.candles, cfg.patterns.bosSwing, cfg.patterns.bosSwing); const patterns = detectPatterns(trigger.candles, j, atr, ps, cfg.patterns);
  const sprd = checkSpread(spread, spreadHistory, atr, cfg); const ctx = { higher, setup, trigger, regime, range, bias, zones: major, patterns, now, cfg, fast, mode: usedMode };
  // Scalping: what kind of market is this? Only strategies made for it may trade, and several independent readings have to agree.
  const cond = style && style.playbook ? conditionOf({ frames, regime, now, cfg, calm: style.calm }) : null; if (cond) out.condition = cond;
  // The quickest modes trade through a single recent high or low; only levels that held several times stand in their way.
  const walls = fast && fast.live ? major.filter((q) => q.touches >= z.minTouches) : major;
  // Without limits (demo only) the quick modes trade through every level; only the idea's own target still counts, and levels that protect the stop.
  const inWay = (idea) => [...[...walls, ...local].filter((q) => !((free === true && fast) || (style && style.open)) || q.role === (idea.side === 'buy' ? 'support' : 'resistance')), ...(idea.target && !(free === true && cfg.stops.fullTarget) ? [idea.target] : [])];
  /** One idea against all the rules. Nothing here depends on which strategy had the idea. */
  const judge = (idea) => {
    const r = { idea, codes: [], why: [], stops: null }; const no = (code, detail) => { r.codes.push(code); r.why.push(detail); };
    r.conf = buildConfluence({ idea, bias, zones: major, patterns, regime, mode: usedMode, atrFraction: sprd.atrFraction, cfg });
    if (idea.side) {
      // Hard rule in every mode but the quick ones: never trade against the direction of the higher timeframe.
      if (!fast && bias.bias === (idea.side === 'buy' ? 'down' : 'up')) no('against_higher_timeframe', `higher timeframe points ${bias.bias}`);
      if (cond) { const c = refuse(cond, idea, frames); r.votes = readingsOf(frames, idea.side, TURNS.has(idea.strategy)); if (c) no(c, c === 'other_market' ? `${idea.strategy} is not made for this market (${cond.name})` : c === 'trend_not_agreed' ? 'the charts point the other way' : `${r.votes.passed} of ${r.votes.known} independent readings agree, that is not enough`); }
      if (idea.extreme !== null) {
        r.stops = buildStops({ side: idea.side, close, spread: sprd.atrFraction === null ? 0 : spread, atr, extreme: idea.extreme, zones: inWay(idea), cfg, spec });
        r.why.push(...r.stops.notes); if (!r.stops.ok) no(r.stops.code, r.stops.detail);
      }
    }
    r.conf.signals.forEach((q) => r.why.push(`${q.ok ? 'yes' : 'no'}: ${q.name}: ${q.detail}`));
    for (const name of r.conf.missingMandatory) r.codes.push(`no_${name}`);
    if (r.conf.passed < r.conf.required) no('confluence', `${r.conf.passed} of 4 signals, ${r.conf.required} needed (${r.conf.requiredWhy})`);
    r.ready = !!idea.side && !r.codes.length && !!r.stops;
    return r;
  };
  const main = judge(regimeIdea(ctx)); const events = eventIdeas(ctx).map(judge); const ready = [main, ...events].filter((r) => r.ready);
  // Most signals first, then the better reward; the regime's own idea wins a tie. With nothing ready, show the one that came closest.
  const first = (r) => (style && style.first && style.first.includes(r.idea.strategy) ? 1 : 0);
  const better = (r, p) => cond && r.votes && p.votes && r.votes.passed !== p.votes.passed ? r.votes.passed > p.votes.passed : first(r) !== first(p) ? first(r) > first(p) : r.conf.passed > p.conf.passed || (r.conf.passed === p.conf.passed && p !== main && r.stops.rr > p.stops.rr);
  const pick = ready.length ? ready.reduce((p, r) => (better(r, p) ? r : p)) : events.filter((r) => r.conf.signals[1].ok).reduce((p, r) => (r.conf.passed > p.conf.passed ? r : p), main);
  const { idea, conf } = pick; const mine = patterns.filter((q) => q.side === idea.side);
  out.strategy = idea.strategy; out.side = idea.side; out.confluence = conf; out.strategies = [...new Set([main, ...events].filter((r) => r.idea.strategy).map((r) => r.idea.strategy))]; out.agree = ready.filter((r) => r !== pick && r.idea.side === idea.side).map((r) => r.idea.strategy);
  out.trigger = { timeframe: trigger.tf, time: trigger.candles[j].time, pattern: mine.length ? mine[0].name : null, patterns };

  if (regime.state === 'spike') block('volatility_spike', regime.why); else if (regime.state === 'unclear' && pick === main) block('regime_unclear', regime.why); else out.reasons.push(regime.why);
  if (!fast && ready.some((r) => r.idea.side !== idea.side)) block('strategies_disagree', 'two strategies point in opposite directions');
  if (out.agree.length) out.reasons.push(`also seen by: ${out.agree.join(', ')}`);
  if (pick.stops) Object.assign(out, { entry: pick.stops.entry, sl: pick.stops.sl, tp: pick.stops.tp, rr: pick.stops.rr });
  out.blockedBy.push(...pick.codes); out.reasons.push(...pick.why);

  const ses = checkSession(now, cfg); if (!ses.ok) block(ses.code, ses.detail);
  if (!sprd.ok) block(sprd.code, sprd.detail);
  const trend = style && style.trend ? trendSide(frames, now, cfg) : undefined;   // undefined = this style does not ask
  if (trend !== undefined && idea.side && trend !== idea.side) block('trend_not_agreed', trend ? `the bigger charts point the other way (${trend})` : 'the 5-minute, 15-minute and 1-hour charts do not point the same way');
  if (cond) out.readings = pick.votes || null;
  const calm = cond ? (cond.name === 'quiet' ? 'too_quiet' : '') : style && style.calm ? tooCalm(frames, style.calm) : ''; if (calm) block(calm, calm === 'too_quiet' ? 'the market moves far less than usual (ATR)' : 'the trend is too weak (ADX)');
  const news = checkNews(symbol, spec, newsEvents, now, cfg); if (!news.ok) block('news_blackout', news.detail);
  if (news.invalid) out.reasons.push(`warning: ${news.invalid} news entries have no valid time and were ignored`);
  out.filters = { session: ses, spread: sprd, news };

  // Second layer. By default it only describes. A module set to "filter" can block a trade, never cause one, so when
  // something else blocks already there is no need to spend time on it unless the report was asked for.
  const A = cfg.analysis; const filtering = A.minScore > -100 || Object.values(A.modules).includes('filter');
  if (A.report || (filtering && !out.blockedBy.length && idea.side)) {
    out.context = analyzeContext({ symbol, spec, candles, now, cfg, market });
    if (idea.side) contextBlocks(out.context, idea.side, cfg).forEach((b) => block(b.code, b.detail));
  }
  if (!out.blockedBy.length && idea.side && out.tp !== null) {
    out.decision = 'enter';
    // Same candle, same id: the runner uses it to send each signal only once.
    out.signalId = `${symbol}:${out.side}:${out.trigger.time}`;
    // The second look only reports here; whoever trades decides whether it counts (applyEvidence).
    out.evidence = weigh({ idea, side: idea.side, bias, setup, trigger, mode: usedMode, same: out.agree.length > 0, opposite: ready.some((r) => r.idea.side !== idea.side) });
    if (out.evidence.ride) out.tpFar = farTarget(out, buildStops({ side: idea.side, close, spread: sprd.atrFraction === null ? 0 : spread, atr, extreme: idea.extreme, zones: inWay(idea), spec, cfg: { ...cfg, stops: { ...cfg.stops, rewardRisk: Math.max(cfg.stops.rewardRisk, RIDE[usedMode]), minCostMultiple: cfg.stops.minCostMultiple * Math.max(1, RIDE[usedMode] / cfg.stops.rewardRisk) } } }));
  }
  const how = strengthOf(out, frames, usedMode); let agreed = true;
  // Scalping: below a full signal the percentage says how many of the independent readings agree, never what one average does.
  if (cond && out.decision !== 'enter' && how.percent > 0) { const l = agreeing(cond, frames); Object.assign(how, { side: l.side, percent: l.side ? Math.round((FULL - 1) * l.passed / l.known) : 0 }); agreed = l.ok; }
  // The chart itself is why nothing is traded (not the news, the hours or the costs): say so in plain words.
  if (cond && out.decision !== 'enter' && (cond.name === 'range' || cond.name === 'mixed') && CHART.has(out.blockedBy[0])) out.blockedBy.unshift(cond.name === 'range' ? 'sideways' : 'charts_disagree');
  out.strength = how.percent; out.lean = how.side; out.promising = !!how.side && how.percent > 0 && (cond ? agreed : promising(frames, how.side, usedMode));
  // Only on a demo without limits: enter before the whole signal is there, from the percentage the person chose. In the yellow the chart must also look promising.
  if (out.decision !== 'enter' && free === true && enterFrom >= LEAN && how.side && how.percent >= enterFrom && !out.promising && !(cond && !cond.side && cond.name !== 'breakout')) out.blockedBy.unshift('not_promising');
  if (out.decision !== 'enter' && free === true && enterFrom < FULL && how.side && how.percent > 0 && how.percent >= enterFrom && (trend === undefined || trend === how.side) && !calm && (out.promising || enterFrom < (cond ? 10 : LEAN))) {
    const early = earlyEntry({ out, side: how.side, close, spread: sprd.atrFraction === null ? 0 : spread, atr, spec, cfg }); if (early) return early; out.blockedBy.unshift('costs_too_high');
  }
  return out;
}

const CHART = new Set(['other_market', 'trend_not_agreed', 'too_few_agree', 'regime_unclear', 'confluence', 'no_signal']);

/** Last safety net: whatever goes wrong in here, the answer is "wait", never an exception and never a trade. */
function analyzeSymbol(input) {
  const i = input && typeof input === 'object' ? input : {};
  try { return analyse(i); } catch (e) { const out = empty(i.symbol, 'auto'); out.blockedBy.push('internal_error'); out.reasons.push(`internal error: ${e && e.message}`); return out; }
}

/** The context report on its own, with the same checks and the same "never throws" promise. */
function describeMarket(input) {
  const i = input && typeof input === 'object' ? input : {}; const fail = (why) => ({ symbol: i.symbol === undefined ? null : i.symbol, ok: false, modules: {}, score: 0, session: null, summary: why, notes: [why] });
  try {
    const rc = configLib.resolveConfig(i.config, i.symbol); if (!rc.ok) return fail(rc.errors[0]);
    if (typeof i.symbol !== 'string' || !i.symbol || !Number.isFinite(i.now) || i.now < 1e11 || i.now > 8e15) return fail('Symbol or time is missing.');
    return analyzeContext({ symbol: i.symbol, spec: specProblem(i.spec) ? undefined : i.spec, candles: i.candles, now: i.now, cfg: rc.config, market: i.market });
  } catch (e) { return fail(`internal error: ${e && e.message}`); }
}

module.exports = { ...require('./ownsize'), rapid: require('./rapid'), growthOf, riskFor,
  describeMarket, resample, correlationMatrix, MODULES: configLib.MODULES, STRATEGIES: STRATEGIES.map(({ id, name }) => ({ id, name })),
  PROFILES, profileOf, modeConfig: (config, mode) => { const r = configLib.resolveConfig(config); return r.ok && profileOf(mode) ? fastConfig(r.config, mode) : config; },
  FULL_SIGNAL: FULL, analyzeSymbol, sizeOrder, manageOpenTrade, manageTogether, applyEvidence, riskGate, dailyLock,
  evaluateManualSignal: (input) => require('./manualSignals').evaluateManualSignal(input, analyzeSymbol),
  defaultConfig: configLib.defaultConfig, validateConfig: configLib.validateConfig, configSchema: configLib.configSchema, resolveMode: configLib.resolveMode, MODES: configLib.MODES,
};
