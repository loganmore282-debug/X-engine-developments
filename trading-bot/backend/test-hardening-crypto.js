#!/usr/bin/env node
/** Adversarial checks on the crypto payment path: odd network answers, replays, races, admin edge cases, live events. */
'use strict';
const S = require('./chain-sim.testlib');
const { app, db, chain, crypto, readers, OUR, addTronTx, addBscTx, addBtcTx, json, tx, contractHexTron, makeReaders } = S;
const cryptoBilling = require('./crypto-billing');
const settingsLib = require('./settings');
const billing = require('./billing');
const live = require('./live');
const { ck, done } = S.harness();

// Spy on live events.
const events = [];
const realPublish = live.publish;
live.publish = (key, event, data) => { events.push({ key, event, data }); return realPublish(key, event, data); };
const seen = (key, event, f = () => true) => events.filter((e) => e.key === key && e.event === event && f(e.data));
const settle = () => new Promise((r) => setTimeout(r, 30));

(async () => {
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (url, body, token) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) });
  const get = (url, token) => fetch(base + url, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  const j = (r) => r.json();
  const admin = await j(await post('/admin/login', { key: process.env.ADMIN_KEY }));
  const apost = (url, body) => post(url, body, admin.token);
  const settings = () => settingsLib.getSettings();
  const sweep = async (extra = {}) => cryptoBilling.sweep({ settings: await settings(), readers, ...extra });
  let n = 0;
  // Users are made directly (the sign-up route is rate limited to 20 per 15 minutes per address, which is the point of it).
  const authLib = require('./auth');
  const newUser = async () => {
    n += 1;
    const doc = { name: 'User ' + n, phone: '07020' + String(10000 + n), passwordHash: 'x', status: 'active', createdAt: new Date(), subscriptionUntil: null };
    const ins = await db.collection('users').insertOne(doc);
    const { token } = await authLib.createSession(String(ins.insertedId), { single: true });
    return { token, user: { id: String(ins.insertedId), phone: doc.phone } };
  };
  const start = async (u, coin = 'USDT', network = 'TRC20') => (await j(await post('/crypto/start', { planId: 'act', coin, network }, u.token))).payment;
  const submit = (u, p, txid) => post('/crypto/' + p.id + '/txid', { txid }, u.token);
  const row = (id) => db.collection('payments').findOne({ _id: new (require('mongodb').ObjectId)(id) });

  await apost('/admin/settings/save', { cryptoEnabled: true, wallets: OUR, plans: [{ id: 'act', name: 'Activation', price: 0, usd: 120, days: 365 }] });

  console.log('— odd answers from the networks are never a payment —');
  const jon = await newUser();
  let p = await start(jon, 'USDC', 'BEP20');
  addBscTx(tx(1), { asset: 'USDC-BEP20', units: Number(p.cryptoAmount), block: 4980 });
  chain.broken = (u, o) => (u.includes('bsc-dataseed') && JSON.parse(o.body).method === 'eth_blockNumber' ? json({ error: { code: -32005, message: 'rate limited' } }) : null);
  let r = await j(await submit(jon, p, tx(1)));
  ck(r.payment.status !== 'paid' && !(r.user && r.user.subscribed), 'BNB node answers the block number with an error: NOT paid (was paid at 0 confirmations before)');
  chain.broken = (u, o) => (u.includes('bsc-dataseed') && JSON.parse(o.body).method === 'eth_blockNumber' ? json({ result: '0xzz' }) : null);
  r = await j(await submit(jon, p, tx(1)));
  ck(r.payment.status !== 'paid', 'BNB block number that is not a number: NOT paid');
  chain.broken = (u) => (u.includes('bsc-dataseed') ? json({ error: 'busy' }, 429) : null);
  r = await j(await submit(jon, p, tx(1)));
  ck(r.payment.status !== 'paid' && /Could not reach/.test(r.note), 'HTTP 429 from the node: "could not reach", still waiting');
  chain.broken = null;
  ck((await j(await submit(jon, p, tx(1)))).payment.status === 'paid', 'and once the node answers properly it is paid');

  const sue = await newUser();
  const pb = await start(sue, 'BTC', 'BTC');
  const sats = Math.round(Number(pb.cryptoAmount) * 1e8);
  addBtcTx(tx(2), { sats });
  chain.broken = (u) => (u.endsWith('/blocks/tip/height') ? { status: 200, text: async () => '<html>busy</html>' } : null);
  r = await j(await submit(sue, pb, tx(2)));
  ck(r.payment.status !== 'paid', 'Bitcoin tip height that is not a number: NOT paid');
  chain.broken = (u) => (u.includes('/tx/') ? { status: 200, json: async () => { throw new Error('not json'); }, text: async () => 'x' } : null);
  r = await j(await submit(sue, pb, tx(2)));
  ck(r.payment.status !== 'paid' && /Could not reach/.test(r.note), 'Bitcoin explorer answering with something that is not JSON: not paid, retry later');
  chain.broken = (u) => (u.includes('/tx/') ? json({ txid: tx(99), vout: [{ scriptpubkey_address: OUR.btc, value: sats }], status: { confirmed: false } }) : null);
  r = await j(await submit(sue, pb, tx(2)));
  ck(r.payment.status !== 'paid' && /Could not reach/.test(r.note), 'an answer about a DIFFERENT Bitcoin transaction than the one asked for is refused');
  chain.broken = null;

  const readTron = (info, extra = {}) => makeReaders({ fetchImpl: async (u, o) => (String(u).includes('getnowblock') ? json({ block_header: { raw_data: { number: 1000 } } }) : json(info)), ...extra }).tron({ txid: tx(5), address: OUR.tron, contract: crypto.ASSETS['USDT-TRC20'].contract, decimals: 6 });
  const goodLog = (extra = {}) => ({ address: contractHexTron('USDT-TRC20'), topics: [crypto.TRANSFER_TOPIC, '0'.repeat(64), '0'.repeat(24) + S.OUR_TRON_HEX], data: (120370000).toString(16).padStart(64, '0'), ...extra });
  const base5 = { id: tx(5), blockNumber: 990, blockTimeStamp: Date.now(), receipt: { result: 'SUCCESS' } };
  ck((await readTron({ ...base5, log: [goodLog()] })).amount === 120.37, 'TronGrid shape: 20-byte log address, 32-byte topics, hex data without 0x');
  ck((await readTron({ ...base5, log: [goodLog({ address: '41' + contractHexTron('USDT-TRC20') })] })).amount === 120.37, 'a 41-prefixed log address is read too');
  ck((await readTron({ ...base5, log: [goodLog({ topics: [crypto.TRANSFER_TOPIC, '0'.repeat(64), '0'.repeat(24) + S.OUR_TRON_HEX, '0'.repeat(64)] })] })).state === 'wrong', 'a 4-topic (NFT-style) Transfer log is ignored');
  ck((await readTron({ ...base5, log: [goodLog(), goodLog()] })).amount === 240.74, 'two transfers to us inside one transaction are added up');
  ck((await readTron({ ...base5, log: [goodLog({ topics: [crypto.TRANSFER_TOPIC, '0'.repeat(64), '0'.repeat(24) + 'dd'.repeat(20)] }), goodLog()] })).amount === 120.37, 'transfers to other people in the same transaction are not counted');
  ck((await readTron({ ...base5, log: [goodLog({ data: 'zz' })] })).state === 'wrong', 'a log with garbage data is ignored (never throws, never counts)');
  ck((await readTron({ id: tx(5), result: 'FAILED', blockNumber: 990, log: [] })).state === 'failed', 'a top-level FAILED transaction is failed');
  let threw = false; try { await readTron({ ...base5, id: tx(6), log: [goodLog()] }); } catch (_) { threw = true; }
  ck(threw, 'TRON answering with a different transaction than asked for is refused');
  threw = false; try { await readTron({ ...base5, blockTimeStamp: undefined, log: [goodLog()] }); } catch (_) { threw = true; }
  ck(threw, 'a mined transaction with no block time is refused (cannot be tied to its time window)');

  console.log('— amounts, rounding, addresses —');
  const bscAmt = (raw) => { const lg = [{ address: crypto.ASSETS['USDT-BEP20'].contract, topics: ['0x' + crypto.TRANSFER_TOPIC, '0x' + '0'.repeat(64), '0x' + '0'.repeat(24) + 'bb'.repeat(20)], data: '0x' + raw.toString(16).padStart(64, '0') }]; return makeReaders({ fetchImpl: async (u, o) => { const m = JSON.parse(o.body).method; return json({ result: m === 'eth_getTransactionReceipt' ? { status: '0x1', blockNumber: '0x1388', logs: lg } : m === 'eth_blockNumber' ? '0x1400' : { timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) } }); } }).bsc({ txid: '0x' + tx(7), address: OUR.bsc, contract: crypto.ASSETS['USDT-BEP20'].contract, decimals: 18 }); };
  const exact = 120370000000000000000n;
  const a1 = (await bscAmt(exact)).amount, a2 = (await bscAmt(exact - 1n)).amount, a3 = (await bscAmt(exact + 4000000000000000n)).amount;
  ck(crypto.amountMatches('USDT-BEP20', a1, 120.37), '18-decimal token: exactly 120.37 matches');
  ck(!crypto.amountMatches('USDT-BEP20', a2, 120.37), '18-decimal token: 1 wei short (120.369999999999999999) does NOT match');
  ck(!crypto.amountMatches('USDT-BEP20', a3, 120.37) && !crypto.amountMatches('USDT-TRC20', 120.374, 120.37), 'paying more than the locked amount (even half a cent) does not match');
  const taken98 = []; for (let c = 1; c <= 98; c++) taken98.push(Math.round(12000 + c) / 100);
  ck(crypto.uniqueAmount({ asset: 'USDT-TRC20', usd: 120, taken: taken98 }) === 120.99, 'with 98 of 99 amounts taken the last free one is found (no bad luck)');
  threw = false; try { crypto.uniqueAmount({ asset: 'USDT-TRC20', usd: 120, taken: [...taken98, 120.99] }); } catch (_) { threw = true; }
  ck(threw, 'with all 99 taken it refuses (the route answers 503)');
  threw = false; try { crypto.uniqueAmount({ asset: 'BTC', usd: 120, btcPrice: 1e12, taken: [] }); } catch (_) { threw = true; }
  ck(threw, 'an absurd Bitcoin price (would make the activation nearly free) is refused');
  const btcPrice = await makeReaders({ fetchImpl: async (u) => (String(u).endsWith('/v1/prices') ? json({ USD: 1e12 }) : json({ price: '100000.5' })) }).btcPrice();
  ck(btcPrice === 100000.5, 'a crazy price from mempool.space falls back to Binance');
  ck(crypto.isBtcAddress('1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2') && !crypto.isBtcAddress('1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN3') && !crypto.isBtcAddress('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdr') && crypto.isBtcAddress('bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297'), 'a Bitcoin address typo is caught by the checksum (legacy, segwit, taproot)');
  ck((await apost('/admin/settings/save', { wallets: { btc: '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN3' } })).status === 400, 'and the admin cannot save a mistyped Bitcoin address');

  console.log('— replay and front-running —');
  const al = await newUser(); const bo = await newUser();
  p = await start(al);
  const OLD = tx(0x10);
  addTronTx(OLD, { units: Number(p.cryptoAmount), block: 980, time: Date.now() - 3 * 86400000 });
  r = await j(await submit(al, p, OLD));
  ck(r.payment.status === 'pending' && /before this payment request/.test(r.note) && !(r.user && r.user.subscribed), 'an OLD transaction with the same amount cannot pay a new request');
  p = await start(al); // same request again
  const LATE = tx(0x11);
  addTronTx(LATE, { units: Number(p.cryptoAmount), block: 985, time: Date.now() + 3 * 3600000 });
  r = await j(await submit(al, p, LATE));
  ck(/after this payment request ran out/.test(r.note) && r.payment.status === 'pending', 'a transaction made after the request ran out cannot pay it (stale requests cannot steal later payments)');
  const NEW = tx(0x12);
  addTronTx(NEW, { units: Number(p.cryptoAmount), block: 970 });
  r = await j(await submit(al, p, NEW));
  ck(r.payment.status === 'paid' && (r.user && r.user.subscribed), 'a transaction inside the request window pays it');
  const q = await start(bo);
  ck((await submit(bo, q, NEW)).status === 409, 'a paid transaction cannot be pasted against another payment: 409');
  ck((await get('/payments/' + p.id + '/status', bo.token)).status === 404 && (await submit(bo, p, tx(0x13))).status === 404, 'user B cannot read or touch user A\'s payment');
  ck(!JSON.stringify(await j(await get('/payments/mine', bo.token))).includes(p.id), 'user B\'s history never contains user A\'s payments');

  console.log('— races —');
  const users = await Promise.all(Array.from({ length: 25 }, newUser));
  const started = await Promise.all(users.map((u) => post('/crypto/start', { planId: 'act', coin: 'USDC', network: 'TRC20' }, u.token).then(j)));
  ck(new Set(started.map((s) => s.payment.cryptoAmount)).size === 25, '25 people starting at the SAME moment all get different amounts');
  const rc = await newUser(); const pr = await start(rc, 'USDT', 'BEP20');
  addBscTx(tx(0x20), { units: Number(pr.cryptoAmount), block: 4980 });
  await db.collection('payments').updateOne({ _id: new (require('mongodb').ObjectId)(pr.id) }, { $set: { txid: '0x' + tx(0x20) } });
  const st0 = await settings();
  const results = await Promise.all(Array.from({ length: 8 }, () => cryptoBilling.recheck({ settings: st0, paymentId: new (require('mongodb').ObjectId)(pr.id), readers, force: true }).catch((e) => e)).concat(Array.from({ length: 4 }, async () => get('/payments/' + pr.id + '/status', rc.token))));
  const urow = await db.collection('users').findOne({ phone: rc.user.phone });
  const grantedDays = (new Date(urow.subscriptionUntil).getTime() - Date.now()) / 86400000;
  ck(grantedDays > 364.9 && grantedDays < 365.1 && (await row(pr.id)).status === 'paid', '12 rechecks of one payment at once grant the 365 days exactly once');
  const before = chain.calls;
  const pt = await start(await newUser(), 'USDT', 'TRC20');
  const ptRow = await row(pt.id);
  await db.collection('payments').updateOne({ _id: ptRow._id }, { $set: { txid: tx(0x21) } });
  const st5 = await settings();
  await Promise.all([1, 2, 3, 4, 5].map(() => cryptoBilling.recheck({ settings: st5, paymentId: ptRow._id, readers }))); // not forced
  ck(chain.calls - before === 1, 'five unforced checks at once ask the network exactly once (atomic 10-second throttle)');

  console.log('— limits —');
  const cap = await newUser();
  const kinds = [['USDT', 'TRC20'], ['USDC', 'TRC20'], ['USDT', 'BEP20'], ['USDC', 'BEP20'], ['BTC', 'BTC']];
  for (const [c, nw] of kinds) await post('/crypto/start', { planId: 'act', coin: c, network: nw }, cap.token);
  const sixth = await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, cap.token);
  ck(sixth.status === 200, 'asking again for a coin already waiting resumes it');
  await db.collection('payments').updateOne({ userId: cap.user.id, asset: 'BTC' }, { $set: { asset: 'USDT-TRC20', cryptoAmount: 1, expiresAt: new Date(Date.now() + 3e6) } }); // a sixth waiting one
  await db.collection('payments').updateOne({ userId: cap.user.id, asset: 'USDC-TRC20' }, { $set: { planId: 'other' } });
  const blocked = await post('/crypto/start', { planId: 'act', coin: 'USDC', network: 'TRC20' }, cap.token);
  ck(blocked.status === 429, 'one account cannot hold more than 5 waiting requests (amount-hoarding)');
  const ban = await newUser();
  await apost('/admin/users/status', { id: ban.user.id, status: 'banned' });
  ck((await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, ban.token)).status === 401, 'a banned user is signed out and cannot start a payment');
  const gone = await newUser(); const pg = await start(gone, 'USDT', 'TRC20');
  addTronTx(tx(0x30), { units: Number(pg.cryptoAmount), block: 960 });
  await db.collection('payments').updateOne({ _id: new (require('mongodb').ObjectId)(pg.id) }, { $set: { txid: tx(0x30) } });
  await db.collection('users').deleteOne({ _id: new (require('mongodb').ObjectId)(gone.user.id) });
  await sweep();
  const gp = await row(pg.id);
  ck(gp.status !== 'paid' && gp.needsReview === true && /no longer exists/.test(gp.verifyNote), 'money arrived but the account was deleted: held for the admin, no error loop');

  console.log('— forgotten and unknown transactions —');
  const un = await newUser(); const pu = await start(un, 'USDT', 'TRC20');
  await submit(un, pu, tx(0x40));
  await db.collection('payments').updateOne({ _id: new (require('mongodb').ObjectId)(pu.id) }, { $set: { txidAt: new Date(Date.now() - 4 * 3600000) } });
  chain.broken = () => { throw new Error('network down'); };
  await sweep();
  ck((await row(pu.id)).needsReview !== true, 'a network outage never starts the give-up clock');
  chain.broken = null;
  await sweep();
  ck((await row(pu.id)).needsReview === true, 'a transaction the network never showed in 3 hours goes to the admin, and the sweep stops asking');
  const seenAt = String((await row(pu.id)).lastCheckAt); await sweep(); ck(String((await row(pu.id)).lastCheckAt) === seenAt, 'a payment waiting for the admin costs no more network calls');

  console.log('— the admin —');
  const ad = await newUser(); const pa = await start(ad, 'USDT', 'BEP20');
  ck((await apost('/admin/payments/reject', { id: pa.id })).status === 200 && (await row(pa.id)).status === 'failed', 'reject a waiting payment');
  ck((await apost('/admin/payments/approve', { id: pa.id })).status === 409, 'approving a rejected payment is refused (no silent "ok")');
  const pa2 = await start(ad, 'USDT', 'TRC20');
  ck((await apost('/admin/payments/approve', { id: pa2.id })).status === 200 && (await apost('/admin/payments/approve', { id: pa2.id })).status === 200, 'approving twice is allowed');
  const adU = await db.collection('users').findOne({ phone: ad.user.phone });
  ck((new Date(adU.subscriptionUntil).getTime() - Date.now()) / 86400000 < 366, 'but the days were granted only once');
  ck((await apost('/admin/payments/reject', { id: pa2.id })).status === 409, 'rejecting a paid payment is refused');
  // approving with a transaction that already paid another payment
  const dup = await start(await newUser(), 'USDC', 'BEP20');
  await db.collection('payments').updateOne({ _id: new (require('mongodb').ObjectId)(dup.id) }, { $set: { txid: '0x' + tx(0x20) } }); // tx(0x20) paid `pr` above
  ck((await apost('/admin/payments/approve', { id: dup.id })).status === 409, 'the admin cannot approve a second payment with a transaction that already paid one');
  ck((await apost('/admin/payments/approve', { id: 'nope' })).status === 404, 'unknown payment id: 404');
  const list = await j(await apost('/admin/payments/list', {}));
  ck(list.payments.some((x) => x.needsReview === true) && list.payments[0].cryptoAmount !== undefined, 'the admin list says which payments need a look');

  console.log('— real-time events —');
  events.length = 0;
  const ev = await newUser(); const pe = await start(ev, 'USDT', 'TRC20');
  const E1 = tx(0x50);
  addTronTx(E1, { units: Number(pe.cryptoAmount), block: 995 }); // 6 confirmations
  await submit(ev, pe, E1); await settle();
  let ue = seen('user:' + ev.user.id, 'payment');
  ck(ue.length >= 1 && ue[0].data.status === 'confirming' && ue[0].data.confirmations === 6 && ue[0].data.txid === E1 && typeof ue[0].data.note === 'string' && ue[0].data.id === pe.id, 'user hears "confirming" with confirmations, note and own txid');
  let ae = seen('admin', 'payment', (d) => d.id === pe.id);
  ck(ae.length >= 1 && ae[0].data.status === 'confirming', 'admin hears it too');
  ck(ae[0] && ae[0].data.currency === 'USD' && ae[0].data.amount === 120 && ae[0].data.review === false && 'user' in ae[0].data, 'admin payload: id, status, user, amount, currency, review');
  events.length = 0;
  chain.tron.head = 1004; await sweep(); await settle();
  ue = seen('user:' + ev.user.id, 'payment');
  ck(ue.length === 1 && ue[0].data.confirmations === 10, 'confirmations counting up are announced');
  events.length = 0; await sweep(); await settle();
  ck(seen('user:' + ev.user.id, 'payment').length === 0, 'nothing changed: no event spam');
  chain.tron.head = 1020; await sweep(); await settle();
  ue = seen('user:' + ev.user.id, 'payment');
  ck(ue.some((e) => e.data.status === 'paid'), 'paid is announced to the user');
  ck(seen('user:' + ev.user.id, 'subscription').some((e) => /^\d{4}-/.test(e.data.until) && e.data.subscribed === true), 'subscription event carries `until` (ISO) and subscribed: true');
  ck(seen('admin', 'payment', (d) => d.id === pe.id && d.status === 'paid').length >= 1, 'paid is announced to the admin');
  ck(!JSON.stringify(seen('user:' + ev.user.id, 'payment')).includes(OUR.btc), 'user events carry no secrets');
  const wr = await newUser(); const pw = await start(wr, 'USDT', 'TRC20');
  addTronTx(tx(0x51), { units: Number(pw.cryptoAmount) - 1, block: 990 });
  events.length = 0; await submit(wr, pw, tx(0x51)); await settle();
  ck(seen('admin', 'payment', (d) => d.id === pw.id && d.review === true && d.status === 'pending').length === 1, 'a rejected-with-a-note payment is announced to the admin with review: true');
  ck(seen('user:' + wr.user.id, 'payment', (d) => /not the amount asked for/.test(d.note)).length === 1, 'and the user gets the note');
  events.length = 0;
  await apost('/admin/payments/reject', { id: pw.id }); await settle();
  ck(seen('user:' + wr.user.id, 'payment', (d) => d.status === 'failed').length === 1 && seen('admin', 'payment', (d) => d.status === 'failed').length === 1, 'admin rejecting is announced as failed');
  const ex = await newUser(); const pex = await start(ex, 'USDC', 'TRC20');
  await db.collection('payments').updateOne({ _id: new (require('mongodb').ObjectId)(pex.id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  events.length = 0; await sweep(); await settle();
  ck(seen('user:' + ex.user.id, 'payment', (d) => d.status === 'expired').length === 1 && seen('admin', 'payment', (d) => d.status === 'expired').length === 1, 'a lapsed request is announced as expired');
  await apost('/admin/users/give-days', { id: ex.user.id, days: 3 }); await settle();
  ck(seen('user:' + ex.user.id, 'subscription', (d) => d.subscribed === true).length === 1, 'give-days announces the subscription');
  events.length = 0; await apost('/admin/users/remove-sub', { id: ex.user.id }); await settle();
  ck(seen('user:' + ex.user.id, 'subscription', (d) => d.subscribed === false && d.until === null).length === 1, 'remove-sub announces subscribed: false');
  const sg = await post('/auth/register', { name: 'Newbie', phone: '0709999111', password: 'secret1', acceptRisk: true }); await settle();
  ck(seen('admin', 'signup', (d) => d.name === 'Newbie' && d.phone && d.id).length === 1, 'sign-up is announced to the admin');
  events.length = 0; await post('/auth/login', { phone: '0709999111', password: 'secret1' }); await settle();
  ck(seen('admin', 'signin', (d) => d.name === 'Newbie' && d.id).length === 1, 'sign-in is announced to the admin');

  console.log('— /admin/live —');
  ck((await get('/admin/live')).status === 401, '/admin/live refuses a caller with no token');
  ck((await get('/admin/live', 'wrong-token')).status === 401, 'and a wrong token');
  ck((await get('/admin/live', jon.token)).status === 401, 'and a normal user\'s token');
  const ctl = new AbortController();
  const res = await fetch(base + '/admin/live', { headers: { Authorization: 'Bearer ' + admin.token }, signal: ctl.signal });
  ck(res.status === 200 && /text\/event-stream/.test(res.headers.get('content-type')) && !res.headers.get('content-encoding'), '/admin/live opens an uncompressed event stream for the admin');
  const reader = res.body.getReader(); const first = new TextDecoder().decode((await reader.read()).value);
  ck(/retry: 2000/.test(first) || /event: hello/.test(first), 'and starts talking at once');
  const got = reader.read().then((x) => new TextDecoder().decode(x.value));
  await new Promise((r) => setTimeout(r, 50));
  await post('/auth/register', { name: 'Live One', phone: '0709999222', password: 'secret1', acceptRisk: true });
  const chunk = await Promise.race([got, new Promise((r) => setTimeout(() => r(''), 2000))]);
  ck(/event: signup/.test(chunk) && /Live One/.test(chunk), 'the admin stream receives a sign-up the moment it happens');
  ctl.abort();

  server.close(); live.closeAll();
  done('hardening-crypto');
})().catch((e) => { console.error(e); process.exit(1); });
