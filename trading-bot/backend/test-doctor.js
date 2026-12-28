#!/usr/bin/env node
/** The server check "why does the bot not connect": right words, nothing private printed. */
'use strict';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { makeDb } = require('./fake-mongo.testlib'); const { report, meaning } = require('./doctor');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
(async () => {
  const db = makeDb(); const TOKEN = 'secret-token-abcdef'; const lines = []; const out = (x) => lines.push(x); const run = async (fetchImpl) => { lines.length = 0; await report({ db, out, fetchImpl }); return lines.join('\n'); };
  const ans = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });
  ck(/no MetaApi token/.test(await run(ans(200, []))), 'no token saved is said plainly');
  await db.collection('settings').insertOne({ _id: 'app', metaApiToken: TOKEN });
  await db.collection('brokerAccounts').insertOne({ userId: 'u1', login: '12345678', server: 'Pretend-Server', status: 'error', attempts: 3, passwordEnc: 'ENCRYPTED', info: { name: 'Private Person' }, connectorAccountId: 'acc1', updatedAt: new Date(), error: { code: 'timeout', title: 'Broker did not answer in time', detail: `login 12345678 with ${TOKEN} failed` } });
  let t = await run(ans(200, [{ _id: 'acc1', login: '12345678', server: 'Pretend-Server', state: 'DEPLOYED', connectionStatus: 'DISCONNECTED_FROM_BROKER', region: 'london', reliability: 'regular', name: 'Private Person' }]));
  ck(/RESULT: The terminal runs, but the broker does not let it in/.test(t), 'a refused sign-in is explained');
  ck(!/12345678|secret-token|ENCRYPTED|Private Person/.test(t) && t.includes('***678'), 'no full account number, token, password or name is printed');
  const two = (regions) => async (u) => ({ ok: true, status: 200, json: async () => (/regions$/.test(u) ? regions : []) });
  ck(/new-york is available/.test(await run(two(['new-york', 'london']))) && /NOT on this plan.*london, singapore/.test(await run(two([{ id: 'london' }, { id: 'singapore' }]))), 'the region is checked against what the plan offers');
  ck(/token/.test((await run(ans(401, { message: 'bad token ' + TOKEN }))).split('RESULT')[1]) && !lines.join().includes(TOKEN), 'a refused token is explained and not echoed');
  ck(/plan or balance/.test(await run(ans(403, { message: 'Please top up your account' }))), 'an empty MetaApi balance is explained');
  ck(/has no terminal/.test(await run(ans(200, { items: [] }))), 'a missing cloud account is explained');
  const row = await db.collection('brokerAccounts').findOne({ userId: 'u1' }); await db.collection('brokerAccounts').updateOne({ userId: 'u1' }, { $set: { error: { code: 'credentials_blocked', title: 'Login paused', at: new Date(Date.now() - 5 * 60000) } } });
  t = await run(ans(200, [])); ck(/another (59|60) minutes/.test(t) && !/12345678/.test(t), 'a paused login says how long to wait');
  await db.collection('brokerAccounts').updateOne({ userId: 'u1' }, { $set: { error: { code: 'connector_capacity', title: 'At capacity', detail: 'create account: To allow high reliability please top up your account.', at: new Date() } } });
  t = await run(ans(200, [])); ck(/RESULT: .*asks for money on the MetaApi account/.test(t), 'a refusal about money is named as that');
  await db.collection('brokerAccounts').updateOne({ userId: 'u1' }, { $set: { error: row.error } });
  ck(/could not reach MetaApi/.test(await run(async () => { throw Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }); })), 'no internet is explained');
  ck(/10 minutes/.test(meaning({ state: 'DEPLOYED', connection: 'DISCONNECTED' })) && /still starting/.test(meaning({ state: 'DEPLOYING' })), 'a slow start is not called a failure');
  // copying the two blockchain keys from Smart AI
  const { copyKeys } = require('./copy-keys'); const K = 'tron-key-secret-1'; const U = 'https://node.example/secret-2'; const got = {}; const save = async (x) => { Object.assign(got, x); return { ok: true }; };
  const net = (good) => async (u) => ({ ok: good, status: good ? 200 : 401, json: async () => (good ? (/trongrid/.test(u) ? { blockID: 'b1' } : { result: '0x38' }) : { Error: 'bad' }) });
  lines.length = 0; ck(await copyKeys({ secrets: { TRONGRID_API_KEY: K, BSC_RPC_URL: U }, save, fetchImpl: net(true), out }) === 2 && got.tronApiKey === K && got.bscRpcUrl === U, 'both working keys are copied');
  ck(!lines.join().includes('secret-'), 'the keys are never printed');
  for (const k of Object.keys(got)) delete got[k]; ck(await copyKeys({ secrets: { TRONGRID_API_KEY: K, BSC_RPC_URL: U }, save, fetchImpl: net(false), out }) === 0 && !Object.keys(got).length, 'a key that does not work is not saved');
  ck(await copyKeys({ secrets: {}, save, fetchImpl: net(true), out }) === 0, 'missing keys change nothing');
  // MT5 on our own server
  const ownDoc = async (row, health, settings = {}) => { const d = makeDb(); await d.collection('settings').insertOne({ _id: 'app', ...settings }); if (row) await d.collection('brokerAccounts').insertOne({ login: '12345848', server: 'Exness-MT5Trial10', updatedAt: new Date(), ...row });
    lines.length = 0; await report({ db: d, out, own: async () => { if (health instanceof Error) throw health; return health; } }); return lines.join('\n'); };
  const H = (a) => ({ max: 4, freeMb: 3000, accounts: a }); const A1 = { id: 'own-1', login: '***848', server: 'Exness-MT5Trial10', state: 'starting', stage: 'signing_in', memoryMb: 200 };
  const o1 = await ownDoc({ status: 'connecting', connectorAccountId: 'own-1' }, H([A1])); ck(/1 of 4 places/.test(o1) && /still being connected/.test(o1) && !/12345848|MetaApi/.test(o1), 'own server: still connecting is said plainly, without the account number');
  ck(/automated trading is OFF/.test(await ownDoc({ status: 'connected', connectorAccountId: 'own-1' }, H([{ ...A1, state: 'connected', stage: null, terminal: { algo: false } }]))), 'own server: warns when a terminal would refuse orders');
  ck(/does not answer/.test(await ownDoc({ status: 'reconnecting' }, new Error('ECONNREFUSED'))), 'own server: a stopped service is said'); ck(/ready/.test(await ownDoc(null, H([]))), 'own server: ready for the first account');
  console.log(bad ? bad + ' check(s) failed' : 'all doctor checks pass'); process.exit(bad ? 1 : 0);
})();
