#!/usr/bin/env node
'use strict';
const { defaultConfig, validateConfig, resolveConfig, resolveMode, configSchema } = require('./config');
const { checkSession, checkNews, symbolCurrencies } = require('./sessions');
const { ck, end } = require('./sim.testlib').checker();

ck(validateConfig(defaultConfig()).ok && !validateConfig(defaultConfig()).warnings.length, 'the default config is valid');
ck(JSON.stringify(validateConfig({}).config) === JSON.stringify(defaultConfig()), 'an empty config gives the defaults');
let v = validateConfig({ risk: { riskPercent: 50, dailyLossPercent: 80, maxOpenRiskPercent: 5 } });
ck(v.ok && v.config.risk.riskPercent === 2 && v.config.risk.dailyLossPercent === 10 && v.warnings.length === 2, 'risk per trade is clamped to 2 percent, daily limit to 10, with warnings');
v = validateConfig({ risk: { riskPercent: '1' }, stops: { slAtr: NaN } }); ck(!v.ok && v.errors.length === 2 && v.config.risk.riskPercent === 1 && v.config.stops.slAtr === 1.5, 'text and NaN are rejected and replaced by the default');
ck(!validateConfig({ regime: { adxTrend: 20, adxRange: 25 } }).ok, 'ADX limits in the wrong order are rejected');
ck(!validateConfig({ stops: { minRewardRisk: 5 } }).ok, 'minimum reward above the target reward is rejected');
ck(!validateConfig({ strategyMode: 'yolo' }).ok && !validateConfig({ sessions: { rolloverStart: '25:00' } }).ok && !validateConfig({ news: { enabled: 'yes' } }).ok, 'unknown mode, impossible time and text instead of true/false are rejected');
ck(!validateConfig({ sessions: { windows: [] } }).ok && !validateConfig({ sessions: { windows: [{ start: '08:00', end: '08:00' }] } }).ok, 'empty session windows are rejected');
ck(!validateConfig({ risk: 5 }).ok && !validateConfig([]).ok && validateConfig(null).ok, 'a group or the whole config of the wrong type is rejected');
ck(validateConfig({ risk: { riskPercnt: 1 } }).warnings.length === 1, 'a misspelled setting gives a warning');
ck(!validateConfig({ symbolOverrides: { EURUSD: { risk: { riskPercent: 2 } } } }).ok && !validateConfig({ symbolOverrides: { EURUSD: { stops: { slAtr: 'x' } } } }).ok, 'account limits and wrong values are refused in symbol overrides');
v = validateConfig({ symbolOverrides: { xauusd: { stops: { slAtr: 2 } } } }); ck(v.ok && resolveConfig(v.config, 'XAUUSD').config.stops.slAtr === 2 && resolveConfig(v.config, 'EURUSD').config.stops.slAtr === 1.5, 'a symbol override changes only that symbol');
const mine = defaultConfig(); validateConfig(mine); mine.stops.slAtr = 3; ck(validateConfig(mine).config.stops.slAtr === 3 && defaultConfig().stops.slAtr === 1.5, 'defaults cannot be changed by accident');
ck(resolveMode('conservative', { strategyMode: 'auto' }) === 'conservative' && resolveMode(undefined, { strategyMode: 'aggressive' }) === 'aggressive' && resolveMode('x', { strategyMode: 'auto' }) === 'auto', "the user's mode wins, otherwise the admin default");
ck(configSchema().every((s) => s.doc.length > 5 && s.default !== undefined), 'every setting has a default and an explanation');

const cfg = validateConfig({}).config; const at = (d, h, m = 0) => Date.UTC(2024, 0, d, h, m); // 1 January 2024 is a Monday
const code = (t, c = cfg) => { const r = checkSession(t, c); return r.ok ? 'ok' : r.code; };
ck(code(at(2, 6, 59)) === 'off_session' && code(at(2, 7)) === 'ok' && code(at(2, 20, 44)) === 'ok', 'London opens at 07:00 UTC, New York runs until the rollover block');
ck(code(at(2, 20, 45)) === 'rollover' && code(at(2, 22, 14)) === 'rollover' && code(at(2, 22, 15)) === 'off_session', 'rollover block');
ck(checkSession(at(2, 13), cfg).active.join() === 'London,New York', 'overlap names both sessions');
ck(code(at(6, 12)) === 'weekend' && code(at(7, 12)) === 'weekend' && code(at(5, 18, 59)) === 'ok' && code(at(5, 19)) === 'friday_cutoff', 'weekend and Friday evening are blocked');
const btc = resolveConfig({}, 'BTCUSD').config; ck(code(at(6, 3), btc) === 'ok' && code(at(6, 21), btc) === 'rollover', 'BTCUSD trades at night and at weekends, not at rollover');
const asia = validateConfig({ sessions: { windows: [{ name: 'Asia', start: '23:00', end: '08:00' }] } }).config; ck(code(at(2, 23, 30), asia) === 'ok' && code(at(3, 2), asia) === 'ok' && code(at(3, 9), asia) === 'off_session', 'a window past midnight works');

const t = at(2, 13, 30); const ev = (o) => [{ time: t, impact: 'high', currency: 'USD', minutesBefore: 30, minutesAfter: 15, ...o }]; const MIN = 60000;
const news = (sym, e, when = t, spec) => checkNews(sym, spec, e, when, cfg).ok;
ck(!news('EURUSD', ev()) && !news('EURUSD', ev(), t - 30 * MIN) && news('EURUSD', ev(), t - 31 * MIN) && !news('EURUSD', ev(), t + 15 * MIN) && news('EURUSD', ev(), t + 16 * MIN), 'news window before and after the event');
ck(news('EURUSD', ev({ impact: 'low' })) && news('GBPJPY', ev()) && !news('XAUUSD', ev()), 'only high impact and only the currencies concerned');
ck(!news('US30', ev(), t, { currencies: ['USD'] }) && news('US30', ev({ currency: 'EUR' }), t, { currencies: ['USD'] }) && !news('GER40', ev()), 'indices use the currencies of their spec; an unknown symbol is blocked to be safe');
ck(!news('GBPJPY', ev({ currency: undefined, symbols: ['GBPJPY'] })) && news('EURUSD', ev({ currency: undefined, symbols: ['GBPJPY'] })) && !news('GBPJPY', ev({ currency: 'ALL' })) && !news('GBPJPY', ev({ currency: undefined })), 'events by symbol, for all, and without a target');
ck(!news('EURUSD', ev({ minutesBefore: undefined }), t - 30 * MIN) && checkNews('EURUSD', null, [{ time: 'x' }], t, cfg).invalid === 1 && !checkNews('EURUSD', null, 'junk', t, cfg).ok, 'default window, invalid events are counted, an unreadable list blocks');
ck(symbolCurrencies('BTCUSD').join() === 'BTC,USD' && symbolCurrencies('US30') === null, 'currencies read from the symbol name');
end('config, sessions, news');
