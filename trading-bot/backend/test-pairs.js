#!/usr/bin/env node
/** Pairs: recognised by the broker's name, only the ones on the owner's list are offered, and the engine is told what each one is. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const { identify, byRank, engineConfigFor, isCrypto } = require('./instruments'); const { createLink, pairsOn } = require('./broker-link'); const { DEFAULT_SYMBOLS, MAX_ON } = require('./symbols');
const { createVault, generateKey } = require('./vault'); const { createCharts } = require('./charts'); const { marketClosed } = require('./runner'); const { currenciesFor } = require('./news-calendar'); const { createOwnConnector } = require('./mt5-own-connector');
const E = require('../engine/strategyEngine'); const S = require('../engine/sessions');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const is = (n, name, kind) => { const i = identify(n); return !!i && i.name === name && i.kind === kind && !!i.label && i.currencies.length > 0; };
(async () => {
  console.log('— names —');
  ck([['EURUSDm', 'EURUSD', 'forex'], ['USDZARm', 'USDZAR', 'forex'], ['usdugx', 'USDUGX', 'forex'], ['GOLD', 'XAUUSD', 'metal'], ['XAUEURm', 'XAUEUR', 'metal'], ['XPTUSDm', 'XPTUSD', 'metal'], ['BTCJPYm', 'BTCJPY', 'crypto'], ['BATUSDm', 'BATUSD', 'crypto'], ['1INCHUSDm', '1INCHUSD', 'crypto'], ['BTCXAUm', 'BTCXAU', 'crypto'], ['USTECm', 'NAS100', 'index'], ['JP225m', 'JP225', 'index'], ['STOXX50m', 'EU50', 'index'], ['XNGUSDm', 'XNGUSD', 'energy'], ['USOILm', 'USOIL', 'energy']].every((x) => is(...x)), 'pairs, metals, coins, indices and energies are recognised with a broker ending');
  ck(['BTCUSDT', 'BTCUSDC', 'ETHUSDCm', 'XAUUSDF', 'EURUSD5', 'US30_x10m', 'AAPLm', 'TSLA', 'EURO', '', null, 'USDUSD', '***'].every((n) => identify(n) === null), 'stable coins, futures, leveraged variants, shares and nonsense are not taken for a pair');
  ck(['ADAUSD', 'EURUSD', 'USDZAR', 'XAUUSD', 'US30', 'GBPUSD', 'BTCUSD', 'EURCHF', 'AUDUSD'].sort(byRank).join() === 'EURUSD,GBPUSD,AUDUSD,EURCHF,USDZAR,XAUUSD,BTCUSD,ADAUSD,US30', 'the best known come first');
  console.log('— what the engine is told —');
  const sat = Date.UTC(2026, 3, 4, 12); ck(!marketClosed('ADAUSD', sat) && !marketClosed('BTCJPY', sat) && marketClosed('USDZAR', sat) && marketClosed('XAUEUR', sat) && isCrypto('SOLUSD'), 'every coin trades at the weekend, nothing else does');
  ck(currenciesFor('USDZAR').join() === 'USD,ZAR' && currenciesFor('ADAUSDm').join() === 'USD' && currenciesFor('BTCJPY').includes('JPY') && currenciesFor('XAUEUR').join() === 'EUR,USD' && currenciesFor('JP225').join() === 'JPY', 'big news stops the right pairs, exotic ones too');
  const cfg = E.validateConfig(engineConfigFor({ strategies: { sweep: false } }, ['EURUSD', 'GBPJPY', 'USDJPY', 'XAUUSD', 'XAGUSD', 'ADAUSD', 'BTCUSD', 'US30', 'GER40', 'USOIL'])); ck(cfg.ok && !cfg.warnings.length && cfg.config.strategies.sweep === false, 'the settings are valid and keep the admin\'s own');
  const adaCfg = require('../engine/config').resolveConfig(cfg.config, 'ADAUSD').config; ck(S.checkSession(sat, adaCfg).ok && !S.checkSession(sat, cfg.config).ok, 'coins get round-the-clock sessions');
  const now = Date.UTC(2026, 3, 1, 10); const day = '2026-04-01'; const acc = { balance: 1000, equity: 1000, currency: 'USD' }; const open = (symbol, side) => [{ id: 1, symbol, side, entry: 1, sl: 0.9, lots: 0.01, riskAmount: 5 }];
  const gate = (o, c) => E.riskGate({ account: acc, dayStart: { day, balance: 1000, equity: 1000 }, openPositions: o, candidate: { ...c, riskAmount: 5 }, specs: {}, config: cfg.config, now }).blockedBy.includes('correlated_exposure');
  ck(gate(open('EURUSD', 'buy'), { symbol: 'USDJPY', side: 'sell' }) && gate(open('BTCUSD', 'buy'), { symbol: 'ADAUSD', side: 'buy' }) && gate(open('US30', 'sell'), { symbol: 'GER40', side: 'sell' }) && gate(open('XAUUSD', 'buy'), { symbol: 'XAGUSD', side: 'buy' }), 'the same bet twice is refused: dollar twice, two coins, two indices, gold and silver');
  ck(!gate(open('EURUSD', 'buy'), { symbol: 'GBPJPY', side: 'buy' }) && !gate(open('XAUUSD', 'buy'), { symbol: 'US30', side: 'buy' }) && !gate(open('EURUSD', 'buy'), { symbol: 'USDJPY', side: 'buy' }), 'different bets are allowed');

  console.log('— an account —');
  const fx = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD']; const names = []; fx.forEach((a, i) => fx.slice(i + 1).forEach((b) => names.push(`${a}${b}m`)));
  const list = [...names, 'EURUSDm', 'GBPUSDm', 'AUDUSDm', 'NZDUSDm', 'EURJPYm', 'XAUUSDm', 'XAGUSDm', 'US30m', 'USTECm', 'BTCUSDm', 'ETHUSDm', 'ADAUSDm', 'BTCUSDT', 'AAPLm'].map((symbol) => ({ symbol, contractSize: 1 })); list.push({ symbol: 'SOLUSDm', contractSize: 1, tradeMode: 'SYMBOL_TRADE_MODE_DISABLED' }, { symbol: 'LTCUSD', contractSize: 1 }, { symbol: 'LTCUSDm', contractSize: 100 });
  let asked = 0; const alive = { v: true }; const connector = { connect: async () => ({ accountId: 'own-1', info: { balance: 1000, equity: 1000, currency: 'USD', accountType: 'demo' }, symbols: list }), isConnected: async () => alive.v, listSymbols: async () => { asked += 1; return list; }, remove: async () => {} };
  let admin = DEFAULT_SYMBOLS; let clock = now; const quiet = { info() {}, warn() {}, error() {} };
  const link = createLink({ getDb: () => db, connector, vault: createVault({ CREDENTIAL_KEY: generateKey() }), getSettings: async () => ({}), symbolNames: async () => admin, now: () => clock, publish() {}, log: quiet });
  const U = 'u1'; const c = await link.connect(U, { login: '12345678', password: 'x', server: 'S' }); const p = await link.pairs(U); const get = (n) => p.pairs.find((x) => x.name === n);
  const on = p.pairs.filter((x) => x.on).map((x) => x.name); ck(on.length === 10 && DEFAULT_SYMBOLS.every((d) => on.includes(d.name)), 'the seven majors, gold and two indices are on from the start');
  ck(p.pairs.length === 10 && !['ADAUSD', 'BTCUSD', 'EURJPY', 'XAGUSD', 'AAPL'].some(get) && p.max === MAX_ON, 'nothing else the broker sells is offered');
  ck(Object.keys(c.account.mapping).length === 10 && c.account.mapping.XAUUSD.on === true && c.account.mapping.XAUUSD.label === 'Gold', 'the account view carries the same ten');
  const set = (symbols) => link.setBotSettings(U, { symbols }, { enabled: admin.map((x) => x.name) }); const row = () => db.collection('brokerAccounts').findOne({ userId: U });
  let r = await set(on.filter((x) => x !== 'USDCHF')); ck(r.ok && !r.account.mapping.USDCHF.on && pairsOn(await row()).length === 9, 'a user switches one off');
  r = await set(['NZDUSD', 'XAUUSD']); ck(r.ok && r.account.mapping.EURUSD.on === false && r.account.mapping.NZDUSD.on === true, 'and chooses only their own');
  ck((await set(['AAPL'])).status === 400 && (await set(['EURUSD', 'EURJPY'])).status === 400, 'a pair that is not on the list is refused');
  await set([]); ck((await link.pairs(U)).pairs.filter((x) => x.on).length === 10, 'back to the starting set');
  await link.tick(); ck(asked === 0, 'nothing is read again while the list is the same');
  admin = DEFAULT_SYMBOLS.map((x) => (x.name === 'NAS100' ? { ...x, enabled: false } : x)).concat(['ADAUSD', 'LTCUSD'].map((name) => ({ name, label: '', kind: 'crypto', enabled: true }))); clock += 1000; await link.tick();
  const q = await link.pairs(U); const one = (n) => q.pairs.find((x) => x.name === n); ck(asked === 1 && !one('NAS100') && one('ADAUSD').on && one('ADAUSD').label === 'Cardano / US Dollar' && one('LTCUSD').status === 'ambiguous', 'a change by the admin reaches connected accounts by itself: closed pairs vanish, new ones are on');
  ck((await link.chooseSymbol(U, 'LTCUSD', 'LTCUSDm')).ok && (await link.pairs(U)).pairs.find((x) => x.name === 'LTCUSD').broker === 'LTCUSDm', 'when the broker has two of one, the user chooses');
  { const x0 = await row(); const m = x0.mapping; await db.collection('brokerAccounts').updateOne({ userId: U }, { $set: { mapKey: 'v2:old', mapping: { ...m, EURJPY: { status: 'mapped', broker: 'EURJPYm' }, AUDCAD: { status: 'mapped', broker: 'AUDCADm' } }, botSettings: { ...x0.botSettings, symbols: ['EURJPY', 'EURUSD', 'AUDCAD', 'XAUUSD'] } } }); ck(pairsOn(await row()).length === 4, 'an account from before this change trades four pairs');
    clock += 61000; await link.tick(); ck(pairsOn(await row()).join() === 'EURUSD,XAUUSD' && !(await link.pairs(U)).pairs.some((x) => /EURJPY|AUDCAD/.test(x.name)), 'then only the two that stayed, without connecting again'); }
  await set(['XAUUSD']); await db.collection('brokerAccounts').updateOne({ userId: U }, { $set: { mapping: { EURUSD: { status: 'mapped', broker: 'EURUSDm' } } } }); ck((await link.startBot(U, { subscribed: true })).status === 409, 'a bot whose chosen pairs are all gone does not start on others by itself'); clock += 61000; await db.collection('brokerAccounts').updateOne({ userId: U }, { $set: { mapKey: null } }); await link.tick();

  console.log('— charts —');
  const read = []; const charts = createCharts({ getDb: () => db, connector: { getCandles: async (id, s) => { read.push(s); return [{ time: now, open: 1, high: 1, low: 1, close: 1 }]; }, getSymbolSpec: async () => ({ digits: 5 }), getPrice: async () => ({ bid: 1, ask: 1 }) }, getSettings: async () => ({}), symbols: async () => admin.filter((x) => x.enabled !== false), now: () => now });
  await set(['XAUUSD', 'ADAUSD']); const l = await charts.list(U); ck(l.items.map((x) => x.symbol).join() === 'XAUUSD,ADAUSD' && l.items[1].label === 'Cardano / US Dollar' && read.join() === 'XAUUSDm,ADAUSDm', 'charts show the pairs that are on, and only those prices are read');
  ck((await charts.candles(U, { symbol: 'NZDUSD', tf: 'H1' })).candles.length === 1 && await charts.candles(U, { symbol: 'AAPL', tf: 'H1' }).then(() => false, (e) => e.http === 400), 'any pair of the account can be opened, others cannot');

  console.log('— our own MT5 server —');
  const own = createOwnConnector({ call: async (path, a) => (a.cmd === 'ready' ? { symbols: [['EURUSDm', 100000, 'FULL'], ['AAPLm', 1, 'FULL'], ['ADAUSDm', 1, 'FULL'], ['WEIRDm', 1, 'FULL']] } : {}) });
  ck((await own.listSymbols('own-1', ['EURUSD', 'WEIRD'])).map((x) => x.symbol).join() === 'EURUSDm,ADAUSDm,WEIRDm', 'it passes on what we recognise and what the admin added by name');
  console.log(bad ? bad + ' check(s) failed' : 'all pairs checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
