#!/usr/bin/env node
/** The connector wired into the server: token from the admin settings, never sent back, the test button, and a user linking through the real routes. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000'; process.env.CREDENTIAL_KEY = 'c3'.repeat(32);
const { makeDb, stubDb } = require('./fake-mongo.testlib'); const db = makeDb(); stubDb(db);
const http = require('http');
const { startFake } = require('./metaapi-fake.testlib');
const metaMod = require('./metaapi-connector');
// Point the server's own connector at the pretend MetaApi (the server builds it from settings; we only redirect where it connects).
let fake; const realCreate = metaMod.createMetaApiConnector;
metaMod.createMetaApiConnector = (o) => realCreate({ ...o, hosts: fake.hosts, sleep: async () => {}, pollMs: 1, connectTimeoutMs: 3000, log: { info() {}, warn() {}, error() {} } });
const { app } = require('./server');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
(async () => {
  fake = await startFake({ connectAfterPolls: 1 });
  const srv = app.listen(0); const port = srv.address().port;
  const call = (method, path, body, token) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = { message: b }; } resolve({ status: res.statusCode, json: j, raw: b }); }); }); r.write(d); r.end(); });
  const adm = (await call('POST', '/admin/login', { key: process.env.ADMIN_KEY })).json; const A = adm.token || adm.adminToken;
  const reg = await call('POST', '/auth/register', { name: 'Link Tester', phone: '0704000111', password: 'secret1', acceptRisk: true }); const U = reg.json.token;
  ck((await call('POST', '/admin/connector/test', {}, A)).json.result.ok === false, 'with no token saved the test says so plainly');
  ck((await call('GET', '/broker/status', null, U)).json.linkAvailable === false, 'and linking is not offered to users yet');
  ck((await call('POST', '/admin/settings/save', { metaApiToken: 'short' }, A)).status === 400, 'a token that is obviously wrong is refused when saving');
  const sv = await call('POST', '/admin/settings/save', { metaApiToken: fake.token, metaApiRegion: 'london', metaApiReliability: 'high' }, A); ck(sv.status === 200, 'a token is saved from the admin panel');
  const got = await call('POST', '/admin/settings/get', {}, A);
  ck(got.json.settings.metaApiTokenSet === true && !got.raw.includes(fake.token) && got.json.settings.metaApiRegion === 'london', 'the token is never sent back (only "saved"), the region is');
  ck(!(await call('GET', '/config')).raw.includes(fake.token), 'and it is not in the public config');
  const t = await call('POST', '/admin/connector/test', {}, A); ck(t.json.result.ok === true && /token works/.test(t.json.result.message), '"Test the connector" proves the token works');
  const st = await call('GET', '/broker/status', null, U); ck(st.json.linkAvailable === true, 'now linking is offered');
  await db.collection('users').updateOne({ phone: '704000111' }, { $set: { subscriptionUntil: new Date(Date.now() + 86400000) } });
  await db.collection('users').updateOne({ name: 'Link Tester' }, { $set: { subscriptionUntil: new Date(Date.now() + 86400000) } });
  const bp = await call('POST', '/broker/connect', { login: '12345678', password: 'BADPW', server: 'Pretend-Server' }, U);
  ck(bp.status === 422 && /Invalid MT5 password/.test(bp.json.message) && !bp.raw.includes('BADPW') && !bp.raw.includes(fake.token), 'a user with a wrong password gets "Invalid MT5 password" (no secrets in the answer)');
  const ok = await call('POST', '/broker/connect', { login: '12345678', password: 'RealPw#1', server: 'Pretend-Server' }, U);
  ck(ok.status === 200 && ok.json.account.status === 'connected' && ok.json.account.account.balance === 1000 && ok.json.account.accountType === 'demo', 'a user links their account and sees the real balance and "demo"');
  ck(!ok.raw.includes('RealPw#1') && !ok.raw.includes(fake.token) && !ok.raw.includes('passwordEnc'), 'nothing secret is in the answer');
  const row = JSON.stringify(await db.collection('brokerAccounts').findOne({ connectorAccountId: { $exists: true } })); ck(!row.includes('RealPw#1') && row.includes('passwordEnc'), 'stored encrypted, not in plain text');
  const bot = await call('POST', '/broker/bot/start', {}, U); ck(bot.status === 200 && bot.json.account.botRunning === true, 'the bot can be started');
  ck((await call('POST', '/broker/disconnect', {}, U)).status === 200 && fake.st.accounts.size === 0, 'disconnecting removes the cloud account');
  await call('POST', '/admin/settings/save', { clear: ['metaApiToken'] }, A); ck((await call('GET', '/broker/status', null, U)).json.linkAvailable === false, 'removing the token switches linking off again');
  srv.close(); await fake.close(); console.log(bad ? `\n${bad} check(s) failed` : '\nall MetaApi route checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
