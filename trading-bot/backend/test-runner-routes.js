#!/usr/bin/env node
/** The runner's switches, the user's bot settings and the activity feed, through the real server routes. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000'; process.env.CREDENTIAL_KEY = 'c4'.repeat(32);
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const http = require('http'); const { startFake } = require('./metaapi-fake.testlib'); const metaMod = require('./metaapi-connector');
let fake; const realCreate = metaMod.createMetaApiConnector;
metaMod.createMetaApiConnector = (o) => realCreate({ ...o, hosts: fake.hosts, sleep: async () => {}, pollMs: 1, connectTimeoutMs: 3000, log: { info() {}, warn() {}, error() {} } });
const { app, runner } = require('./server');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
(async () => {
  fake = await startFake({ connectAfterPolls: 1 }); const srv = app.listen(0); const port = srv.address().port;
  const call = (method, path, body, token) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = {}; } resolve({ status: res.statusCode, json: j, raw: b }); }); }); r.write(d); r.end(); });
  const A = (await call('POST', '/admin/login', { key: process.env.ADMIN_KEY })).json.token;
  const get = async () => (await call('POST', '/admin/settings/get', {}, A)).json.settings;
  let st = await get(); ck(st.runnerEnabled === false && st.runnerAllowReal === false && st.engineMode === 'day' && st.riskMaxPercent === 2, 'the engine is OFF, demo-only, style Day Trading, max risk 2 percent by default');
  ck((await call('POST', '/admin/runner', {}, A)).json.runner.switchedOn === false, 'the admin status says it is off');
  ck((await call('POST', '/admin/settings/save', { engineMode: 'reckless' }, A)).status === 400, 'an unknown strategy mode is refused');
  const badCfg = await call('POST', '/admin/settings/save', { engineConfig: 'nonsense' }, A); ck(badCfg.status === 400, 'nonsense engine settings are refused');
  ck((await call('POST', '/admin/settings/save', { riskMaxPercent: 9 }, A)).status === 200 && (await get()).riskMaxPercent === 2, 'a risk cap above 2 percent is not accepted (the old value stays)');
  ck((await call('POST', '/admin/settings/save', { riskMaxPercent: 0.4, runnerEnabled: true }, A)).status === 200 && (await get()).riskMaxPercent === 0.4 && (await get()).runnerEnabled === true, 'the owner can switch the engine on and set the risk cap');
  ck((await call('POST', '/admin/runner', {}, A)).json.runner.switchedOn === true, 'and the status shows it');
  // the limit was 1 before the owner raised it: an old saved 1 becomes 2, a 1 chosen afterwards stays 1
  const lib = require('./settings'); const raw = async (set) => { await db.collection('settings').updateOne({ _id: 'app' }, { $set: set }, { upsert: true }); lib.invalidate(); return (await lib.getSettings()).riskMaxPercent; };
  ck(await raw({ riskMaxPercent: 1, riskMaxSet: false }) === 2 && await raw({ riskMaxPercent: 0.7, riskMaxSet: false }) === 0.7, 'an old default limit of 1 percent is raised to 2, another old choice is kept');
  await call('POST', '/admin/settings/save', { riskMaxPercent: 1 }, A); lib.invalidate(); ck((await get()).riskMaxPercent === 1, 'a limit of 1 percent chosen now stays 1');
  await call('POST', '/admin/settings/save', { riskMaxPercent: 0.4 }, A);
  // strategies on and off
  st = await get(); ck(st.strategies.length === 13 && st.strategies.every((x) => x.on && x.name), 'all thirteen strategies are on by default');
  ck((await call('POST', '/admin/settings/save', { strategies: { sweep: false } }, A)).status === 200 && (await get()).strategies.filter((x) => !x.on).map((x) => x.id).join() === 'sweep' && (await get()).engineConfig.strategies.sweep === false, 'one strategy can be switched off, the others stay on');
  ck((await call('POST', '/admin/settings/save', { strategies: { magic: true } }, A)).status === 400 && (await call('POST', '/admin/settings/save', { strategies: { trend: 'no' } }, A)).status === 400 && (await call('POST', '/admin/settings/save', { strategies: Object.fromEntries(st.strategies.map((x) => [x.id, false])) }, A)).status === 400, 'unknown names, wrong values and "all off" are refused');

  ck((await call('POST', '/admin/settings/save', { swingEnabled: false, scalpEnabled: false }, A)).status === 200 && (await get()).swingEnabled === false && (await get()).followEnabled !== false && (await call('POST', '/admin/settings/save', { engineMode: 'conservative' }, A)).status === 400, 'a style has its own switch, and the old modes cannot be chosen'); await call('POST', '/admin/settings/save', { swingEnabled: true, scalpEnabled: true }, A);

  ck((await get()).learningEnabled === true && (await call('POST', '/admin/settings/save', { learningEnabled: false }, A)).status === 200 && (await get()).learningEnabled === false, 'learning is on by default and has its own switch'); await call('POST', '/admin/settings/save', { learningEnabled: true }, A);
  await call('POST', '/admin/settings/save', { metaApiToken: fake.token }, A);
  const reg = await call('POST', '/auth/register', { name: 'Run Tester', phone: '0704000222', password: 'secret1', acceptRisk: true }); const U = reg.json.token;
  await db.collection('users').updateOne({ name: 'Run Tester' }, { $set: { subscriptionUntil: new Date(Date.now() + 86400000) } });
  ck((await call('POST', '/broker/bot/settings', { riskPercent: 0.3 }, U)).status === 409, 'bot settings need a linked account first');
  const bs0 = await call('GET', '/broker/status', null, U); ck(bs0.json.limits.riskMax === 0.4 && bs0.json.limits.engineOn === true && bs0.json.limits.realAllowed === false && bs0.json.limits.strategies.length === 12 && bs0.json.limits.modes.join() === 'scalp,day,swing,reversion,follow' && !bs0.json.limits.strategies.includes('sweep'), 'users are told the risk cap and whether the engine is on');
  await call('POST', '/broker/connect', { login: '12345678', password: 'RealPw#1', server: 'Pretend-Server' }, U);
  let r = await call('POST', '/broker/bot/settings', { riskPercent: 0.3, mode: 'scalp', symbols: ['EURUSD', 'XAUUSD'] }, U);
  ck(r.status === 200 && r.json.account.botSettings.riskPercent === 0.3 && r.json.account.botSettings.mode === 'scalp' && r.json.account.botSettings.symbols.length === 2, 'a user saves risk, mode and pairs');
  ck((await call('POST', '/broker/bot/settings', { riskPercent: 0.5 }, U)).status === 400, 'more risk than the owner allows is refused');
  ck((await call('POST', '/broker/bot/settings', { riskPercent: 0.01 }, U)).status === 400 && (await call('POST', '/broker/bot/settings', { riskPercent: 'abc' }, U)).status === 400, 'too little or not a number is refused');
  ck((await call('POST', '/broker/bot/settings', { mode: 'yolo' }, U)).status === 400 && (await call('POST', '/broker/bot/settings', { mode: 'conservative' }, U)).status === 400 && (await call('POST', '/broker/bot/settings', { symbols: ['DOGEUSD'] }, U)).status === 400, 'an unknown mode or pair is refused');
  r = await call('POST', '/broker/bot/settings', { symbols: [] }, U); ck(r.json.account.botSettings.symbols === null && r.json.account.botSettings.riskPercent === 0.3, 'choosing no pair means all pairs, and the other settings stay');
  ck(!(await call('GET', '/broker/status', null, U)).raw.includes('passwordEnc'), 'nothing secret in the status');
  await db.collection('botActivity').insertOne({ userId: (await db.collection('brokerAccounts').findOne({ connectorAccountId: { $exists: true } })).userId, at: new Date(), level: 'trade', code: 'opened', symbol: 'EURUSD', message: 'Opened BUY EURUSD' });
  const feed = await call('GET', '/broker/activity', null, U); ck(feed.json.activity.length === 1 && feed.json.activity[0].message === 'Opened BUY EURUSD' && !('userId' in feed.json.activity[0]) && Array.isArray(feed.json.trades), 'the user reads their own activity feed without internal ids');
  ck((await call('GET', '/broker/activity')).status === 401, 'the feed needs a sign-in');
  const reg2 = await call('POST', '/auth/register', { name: 'Other Person', phone: '0704000333', password: 'secret1', acceptRisk: true }); ck((await call('GET', '/broker/activity', null, reg2.json.token)).json.activity.length === 0, 'and nobody else\'s');
  ck(typeof runner.start === 'function' && runner.status().enabled === false, 'the runner exists and has not ticked yet');
  const tk = await runner.tick(); ck(tk.users === 0 || tk.skipped, 'a tick with nobody running is harmless');
  srv.close(); await fake.close(); console.log(bad ? `\n${bad} check(s) failed` : '\nall runner route checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
