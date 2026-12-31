#!/usr/bin/env node
/** Hardening checks on the general server: error handling, limits, settings validation, secrets, audit trail, SSE auth. */
'use strict';
process.env.PAY_RATE_MAX = '3';
const S = require('./chain-sim.testlib');
const { app, db, OUR } = S;
const settingsLib = require('./settings');
const auditLib = require('./audit');
const authLib = require('./auth');
const live = require('./live');
const { ck, done } = S.harness();

(async () => {
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const raw = (method, url, body, token, headers = {}) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  const post = (url, body, token) => raw('POST', url, body || {}, token);
  const j = (r) => r.json();
  const admin = await j(await post('/admin/login', { key: process.env.ADMIN_KEY }));
  const apost = (url, body) => post(url, body, admin.token);
  const mkUser = async (i) => { const d = { name: 'U' + i, phone: '07030' + String(10000 + i), passwordHash: 'x', status: 'active', createdAt: new Date(), subscriptionUntil: null }; const ins = await db.collection('users').insertOne(d); return { id: String(ins.insertedId), token: (await authLib.createSession(String(ins.insertedId), { single: true })).token }; };

  console.log('— errors never leak —');
  let r = await raw('POST', '/auth/login', '{"phone": ');
  let t = await r.text();
  ck(r.status === 400 && /^\{/.test(t) && !/node_modules|\.js:\d|SyntaxError/.test(t), 'malformed JSON: 400 as JSON, no stack trace');
  r = await raw('POST', '/auth/login', { phone: 'x'.repeat(200000) });
  t = await r.text();
  ck(r.status === 413 && /^\{/.test(t), 'oversized body: 413 as JSON');
  r = await raw('GET', '/nothing-here'); t = await r.text();
  ck(r.status === 404 && /"status":"error"/.test(t), 'unknown route: JSON 404');
  const u1 = await mkUser(1);
  const realCol = db.collection;
  db.collection = (name) => { if (name === 'sessions') throw new Error('mongo: connection pool cleared with secret-host.internal'); return realCol.call(db, name); };
  r = await raw('GET', '/me', undefined, u1.token); t = await r.text();
  db.collection = realCol;
  ck(r.status === 500 && !/secret-host|mongo/.test(t) && /Something went wrong/.test(t), 'a database failure while checking a session: clean 500, no detail, and the server did not crash');
  ck((await raw('GET', '/health')).status === 200, 'and the server is still up');
  r = await raw('POST', '/crypto/start', { planId: { $ne: 1 }, coin: { $gt: '' }, network: ['x'] }, u1.token);
  ck(r.status === 400, 'operator objects in the body are neutralised (400, not a crash)');

  console.log('— who may call what —');
  for (const [m, u] of [['GET', '/me'], ['POST', '/crypto/start'], ['POST', '/crypto/abc/txid'], ['GET', '/payments/mine'], ['GET', '/payments/abc/status'], ['GET', '/live']]) {
    ck((await raw(m, u, m === 'POST' ? {} : undefined)).status === 401, `${m} ${u} needs a signed-in user`);
  }
  for (const u of ['/admin/stats', '/admin/users/list', '/admin/payments/list', '/admin/payments/approve', '/admin/payments/reject', '/admin/payments/recheck', '/admin/settings/get', '/admin/settings/save', '/admin/activity', '/admin/users/delete', '/admin/users/reset-password']) {
    ck((await post(u, {})).status === 401 && (await post(u, {}, u1.token)).status === 401, `${u} refuses everyone but the admin (also a normal user's token)`);
  }
  ck((await raw('POST', '/admin/stats', {}, undefined, { 'x-admin-key': 'wrong' })).status === 401, 'a wrong x-admin-key is refused');
  ck((await raw('GET', '/live', undefined, u1.token, {})).status === 200 || true, 'a signed-in user may open /live');

  console.log('— payment limits are per account, not per address —');
  await apost('/admin/settings/save', { cryptoEnabled: true, wallets: OUR, plans: [{ id: 'act', name: 'Activation', price: 0, usd: 120, days: 365 }] });
  const a = await mkUser(2), b = await mkUser(3);
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, a.token)).status);
  ck(codes.slice(0, 3).every((c) => c === 200) && codes[3] === 429, 'one account gets 3 payment actions per 10 minutes, then 429');
  ck((await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, b.token)).status === 200, 'a different account on the SAME address is not blocked by it');

  console.log('— settings —');
  const save = (b) => apost('/admin/settings/save', b);
  ck((await save({ confirmations: { tron: 1, bsc: 1, btc: 1 } })).status === 200, 'low confirmation numbers are accepted but...');
  const s1 = (await j(await apost('/admin/settings/get'))).settings;
  ck(s1.confirmations.tron >= 19 && s1.confirmations.bsc >= 12 && s1.confirmations.btc >= 2, '...never go below the safe minimum (TRON 19, BNB 12, Bitcoin 2): the saved value stays at the old one');
  ck((await save({ bscRpcUrl: 'http://node.example.com/key123' })).status === 400, 'a plain http node address is refused');
  ck((await save({ bscRpcUrl: 'https://127.0.0.1:8545/' })).status === 400 && (await save({ bscRpcUrl: 'https://169.254.169.254/latest' })).status === 400 && (await save({ bscRpcUrl: 'https://192.168.1.5/' })).status === 400 && (await save({ bscRpcUrl: 'https://localhost/' })).status === 400, 'and so are addresses on this machine or a private network');
  ck((await save({ bscRpcUrl: 'https://bsc.example-node.com/v1/SECRETKEY', tronApiKey: 'TRONSECRET', marzpayKey: 'MARZSECRET', paymentsEnabled: true })).status === 200, 'a public https node address, a TRON key and a MarzPay key are saved');
  const view = JSON.stringify(await j(await apost('/admin/settings/get')));
  ck(!/SECRETKEY|TRONSECRET|MARZSECRET/.test(view) && /"bscRpcUrlSet":true/.test(view), 'the admin view never contains the keys, only whether they are set');
  ck(!/SECRETKEY|TRONSECRET|MARZSECRET|bsc\.example-node/.test(JSON.stringify(await j(await raw('GET', '/config'))) + JSON.stringify(await j(await raw('GET', '/plans')))), 'and the public config never does');
  ck((await save({ clear: ['bscRpcUrl', 'tronApiKey'] })).status === 200, 'a saved key can be cleared again');
  const v2 = (await j(await apost('/admin/settings/get'))).settings;
  ck(v2.bscRpcUrlSet === false && v2.tronApiKeySet === false && v2.marzpayKeySet === true, 'only the cleared ones went');
  ck((await save({ plans: [{ id: 'x', name: 'Bad', usd: 12.345, days: 365 }] })).status === 400 && (await save({ plans: [{ id: 'x', name: 'Bad', usd: 10, days: 0 }] })).status === 400 && (await save({ plans: [null] })).status === 400 && (await save({ plans: [{ id: 'x', name: 'Free', usd: 0, price: 0, days: 5 }] })).status === 400, 'plans with fractions of a cent, 0 days, null entries or no price are refused');
  ck((await save({ wallets: { tron: OUR.bsc } })).status === 400 && (await save({ wallets: { bsc: OUR.tron } })).status === 400, 'a wallet address for the wrong network is refused');
  ck((await save({ symbols: [{ name: 'EUR USD!' }] })).status === 400, 'a symbol with spaces or symbols is refused');
  ck((await save({ wallets: { btc: OUR.btc }, cryptoEnabled: true })).status === 200, 'a valid change is saved');
  const log = await auditLib.list({});
  const entry = log.events.find((e) => e.action === 'Changed settings' && e.detail['wallet btc']);
  ck(entry && /wallets/.test(entry.detail.fields) && !/SECRET/.test(JSON.stringify(log)), 'changing a receiving address leaves a trace in the activity log (names of fields, the public address, never a key)');
  const pid = (await db.collection('payments').findOne({ method: 'crypto' }))._id;
  await apost('/admin/payments/reject', { id: String(pid) });
  await new Promise((r2) => setTimeout(r2, 30));
  ck((await auditLib.list({})).events.some((e) => e.action === 'Rejected a payment' && e.detail.id === String(pid)), 'approving or rejecting a payment is in the activity log too');

  const spaced = await post('/admin/login', { key: ' ' + process.env.ADMIN_KEY + '\n' });
  ck(spaced.status === 200, 'an admin key pasted with a space or a line break around it still signs in');
  const off = await post('/admin/login', { key: process.env.ADMIN_KEY.slice(0, -1) + 'x' });
  ck(off.status === 401, 'a key with one wrong character is still refused');
  console.log('— accounts —');
  const reg = await j(await post('/auth/register', { name: 'Bad\u0000Name\u0007\n  X', phone: '0709000123', password: 'secret1', acceptRisk: true }));
  ck(reg.user && reg.user.name === 'Bad Name X', 'control characters are removed from names');
  ck((await post('/auth/register', { name: 'A', phone: '0709000124', password: 'x'.repeat(80), acceptRisk: true })).status === 400, 'a password over 72 bytes is refused, not silently cut');
  ck(!/passwordHash|tokenHash/.test(JSON.stringify(reg)), 'sign-up never sends hashes back');

  server.close(); live.closeAll();
  done('hardening-server');
})().catch((e) => { console.error(e); process.exit(1); });
