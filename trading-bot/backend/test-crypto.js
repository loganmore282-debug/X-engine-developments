#!/usr/bin/env node
/**
 * Paying the activation on the blockchain: the real routes and the real transaction checks, against an in-memory database and
 * PRETEND chains (answers shaped like TronGrid, a BNB node and mempool.space). It proves our logic; the shape of each real
 * network's answer is from their documentation, so the first real payment per network must be a tiny test.
 */
'use strict';
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PAY_RATE_MAX = '1000';
const nodeCrypto = require('crypto');
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb();
stubDb(db);
const { app, setReadersForTests } = require('./server');
const crypto = require('./crypto-pay');
const cryptoBilling = require('./crypto-billing');
const settingsLib = require('./settings');
const billing = require('./billing');

let bad = 0;
const ck = (ok, label) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + label); };

// ── pretend chains ──────────────────────────────────────────────────────────
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58encode(buf) {
  let n = BigInt('0x' + buf.toString('hex')); let out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const byte of buf) { if (byte === 0) out = '1' + out; else break; }
  return out;
}
const tronAddress = (hex20) => { const payload = Buffer.concat([Buffer.from([0x41]), Buffer.from(hex20, 'hex')]); const sum = nodeCrypto.createHash('sha256').update(nodeCrypto.createHash('sha256').update(payload).digest()).digest().subarray(0, 4); return b58encode(Buffer.concat([payload, sum])); };
const OUR_TRON_HEX = 'aa'.repeat(20);
const OUR_TRON = tronAddress(OUR_TRON_HEX);
const OUR_BSC = '0x' + 'bb'.repeat(20);
const OUR_BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const pad = (hex) => hex.padStart(64, '0');
const chain = { tron: { txs: {}, head: 1000 }, bsc: { txs: {}, head: 5000 }, btc: { txs: {}, head: 800000, price: 100000 } };
const contractHexTron = (asset) => crypto.tronAddressHex(crypto.ASSETS[asset].contract);

function addTronTx(txid, { asset = 'USDT-TRC20', to = OUR_TRON_HEX, units, block = 990, result = 'SUCCESS', contractOverride }) {
  const a = crypto.ASSETS[asset];
  chain.tron.txs[txid] = { id: txid, blockNumber: block, blockTimeStamp: Date.now(), receipt: { result }, log: [{ address: contractOverride || contractHexTron(asset), topics: [crypto.TRANSFER_TOPIC, pad('cc'.repeat(20)), pad(to)], data: pad(BigInt(Math.round(units * 10 ** a.decimals)).toString(16)) }] };
}
function addBscTx(txid, { asset = 'USDT-BEP20', to = OUR_BSC, units, block = 4990, status = '0x1', contractOverride }) {
  const a = crypto.ASSETS[asset];
  chain.bsc.txs['0x' + txid] = { status, transactionHash: '0x' + txid, blockNumber: '0x' + block.toString(16), logs: [{ address: contractOverride || a.contract, topics: ['0x' + crypto.TRANSFER_TOPIC, '0x' + pad('cc'.repeat(20)), '0x' + pad(to.toLowerCase().replace(/^0x/, ''))], data: '0x' + pad((BigInt(Math.round(units * 100)) * 10n ** 16n).toString(16)) }] };
}
function addBtcTx(txid, { to = OUR_BTC, sats, block = 799990 }) {
  chain.btc.txs[txid] = { txid, vout: [{ scriptpubkey_address: 'bc1qother', value: 1000 }, { scriptpubkey_address: to, value: sats }], status: block ? { confirmed: true, block_height: block, block_time: Math.floor(Date.now() / 1000) } : { confirmed: false } };
}
const json = (o, status = 200) => ({ status, json: async () => o, text: async () => String(o) });
async function fakeFetch(url, opts = {}) {
  const u = String(url);
  if (u.includes('/wallet/gettransactioninfobyid')) { const body = JSON.parse(opts.body); return json(chain.tron.txs[body.value] || {}); }
  if (u.includes('/wallet/getnowblock')) return json({ block_header: { raw_data: { number: chain.tron.head } } });
  if (u.includes('bsc-dataseed')) {
    const body = JSON.parse(opts.body);
    if (body.method === 'eth_getTransactionReceipt') return json({ result: chain.bsc.txs[body.params[0]] || null });
    if (body.method === 'eth_getBlockByNumber') return json({ result: { timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) } });
    if (body.method === 'eth_blockNumber') return json({ result: '0x' + chain.bsc.head.toString(16) });
  }
  if (u.endsWith('/v1/prices')) return json({ USD: chain.btc.price });
  if (u.endsWith('/blocks/tip/height')) return { status: 200, text: async () => String(chain.btc.head) };
  const m = u.match(/\/tx\/([0-9a-f]+)$/);
  if (m) return chain.btc.txs[m[1]] ? json(chain.btc.txs[m[1]]) : json({}, 404);
  throw new Error('unexpected request ' + u);
}
const readers = crypto.makeReaders({ fetchImpl: fakeFetch });
setReadersForTests(readers);
const tx = (n) => (n).toString(16).padStart(64, '0');

(async () => {
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (url, body, token) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) });
  const get = (url, token) => fetch(base + url, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  const j = (r) => r.json();

  console.log('— addresses and amounts —');
  ck(crypto.validAddress('tron', OUR_TRON) && !crypto.validAddress('tron', OUR_TRON.slice(0, -1) + (OUR_TRON.endsWith('a') ? 'b' : 'a')), 'a TRON address needs a correct checksum');
  ck(crypto.validAddress('bsc', OUR_BSC) && !crypto.validAddress('bsc', '0x12'), 'a BNB address is 0x + 40 hex');
  ck(crypto.validAddress('btc', OUR_BTC) && !crypto.validAddress('btc', 'hello'), 'a Bitcoin address has the right shape');
  ck(Object.values(crypto.ASSETS).filter((a) => a.chain === 'tron').every((a) => crypto.validAddress('tron', a.contract)), 'both TRON token contract addresses are valid addresses');
  const seq = [0.1, 0.1, 0.5]; let k = 0;
  const a1 = crypto.uniqueAmount({ asset: 'USDT-TRC20', usd: 120, taken: [120.11], random: () => seq[k++] });
  ck(a1 > 120 && a1 < 121 && a1 !== 120.11, 'a stablecoin amount gets cents on top and never repeats a waiting one');
  const b1 = crypto.uniqueAmount({ asset: 'BTC', usd: 100, btcPrice: 100000, taken: [], random: () => 0.5 });
  ck(b1 > 0.001 && b1 < 0.00101, 'a Bitcoin amount is the dollar price plus a few satoshi');
  ck(crypto.amountMatches('USDT-TRC20', 120.37, 120.37) && !crypto.amountMatches('USDT-TRC20', 120.36, 120.37) && !crypto.amountMatches('USDT-TRC20', 120.38, 120.37), 'a stablecoin amount must match to the cent');
  ck(crypto.cleanTxid('tron', ' ' + tx(1).toUpperCase() + ' ') === tx(1) && crypto.cleanTxid('bsc', tx(2)) === '0x' + tx(2) && crypto.cleanTxid('btc', 'xyz') === null, 'transaction IDs are cleaned and checked');

  console.log('— the owner switches crypto on —');
  const adminLogin = await j(await post('/admin/login', { key: process.env.ADMIN_KEY }));
  const apost = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminLogin.token }, body: JSON.stringify(body || {}) });
  ck((await apost('/admin/settings/save', { cryptoEnabled: true })).status === 400, 'crypto cannot be switched on with no address');
  ck((await apost('/admin/settings/save', { wallets: { tron: 'T-not-valid' } })).status === 400, 'a bad TRON address is refused');
  ck((await apost('/admin/settings/save', { wallets: { bsc: '0x123' } })).status === 400, 'a bad BNB address is refused');
  const ok = await apost('/admin/settings/save', { cryptoEnabled: true, wallets: { tron: OUR_TRON, bsc: OUR_BSC, btc: OUR_BTC }, tronApiKey: 'tron-secret-key', plans: [{ id: 'act', name: 'Activation', price: 0, usd: 120, days: 30 }] });
  ck(ok.status === 200, 'the owner saves addresses and a plan priced in dollars only');
  const view = await j(await apost('/admin/settings/get', {}));
  ck(view.settings.tronApiKeySet === true && !JSON.stringify(view).includes('tron-secret-key'), 'the TRON key is never sent back');
  const plans = await j(await get('/plans'));
  ck(plans.cryptoAssets.length === 5 && plans.plans[0].usd === 120 && plans.plans[0].price === 0, 'users see five ways to pay and the dollar price');
  const jon = await j(await post('/auth/register', { name: 'Jon', phone: '0701000001', password: 'secret1', acceptRisk: true }));
  const sue = await j(await post('/auth/register', { name: 'Sue', phone: '0701000002', password: 'secret1', acceptRisk: true }));
  ck((await post('/payments/start', { planId: 'act', phone: '0772123456' }, jon.token)).status === 400, 'a dollar-only plan cannot be bought with mobile money');

  console.log('— paying with USDT on TRON —');
  ck((await post('/crypto/start', { planId: 'act', coin: 'DOGE', network: 'X' }, jon.token)).status === 400, 'an unknown coin is refused');
  const startJon = await j(await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, jon.token));
  const pj = startJon.payment;
  ck(pj.address === OUR_TRON && Number(pj.cryptoAmount) > 120 && Number(pj.cryptoAmount) < 121 && pj.networkLabel === 'TRON (TRC-20)', 'the payment shows OUR address and a locked amount a little over 120');
  const startSue = await j(await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, sue.token));
  ck(startSue.payment.cryptoAmount !== pj.cryptoAmount, 'two people waiting to pay get DIFFERENT amounts');
  ck((await j(await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, jon.token))).payment.id === pj.id, 'opening the same payment again resumes it (same amount)');
  ck((await post('/crypto/' + pj.id + '/txid', { txid: 'abc' }, jon.token)).status === 400, 'a pasted text that is not a transaction ID is refused');

  const T1 = tx(0x1001);
  let r = await j(await post('/crypto/' + pj.id + '/txid', { txid: T1 }, jon.token));
  ck(r.payment.status === 'pending' && /does not know/.test(r.note), 'a transaction the network does not know yet: still waiting, with a clear note');
  addTronTx(T1, { units: Number(pj.cryptoAmount) - 1 }); // wrong amount
  r = await j(await post('/crypto/' + pj.id + '/txid', { txid: T1 }, jon.token));
  ck(r.payment.status === 'pending' && /not the amount asked for/.test(r.note), 'the wrong amount is NOT accepted');
  ck(!(await j(await get('/me', jon.token))).user.subscribed, 'and grants nothing');
  addTronTx(T1, { units: Number(pj.cryptoAmount), to: 'dd'.repeat(20) });
  r = await j(await post('/crypto/' + pj.id + '/txid', { txid: T1 }, jon.token));
  ck(/did not send this token to our address/.test(r.note), 'a payment to somebody else\'s address is NOT accepted');
  addTronTx(T1, { units: Number(pj.cryptoAmount), contractOverride: contractHexTron('USDC-TRC20') });
  r = await j(await post('/crypto/' + pj.id + '/txid', { txid: T1 }, jon.token));
  ck(/did not send this token/.test(r.note), 'USDC sent when USDT was asked for is NOT accepted');
  addTronTx(T1, { units: Number(pj.cryptoAmount), result: 'OUT_OF_ENERGY' });
  r = await j(await post('/crypto/' + pj.id + '/txid', { txid: T1 }, jon.token));
  ck(/failed on the network/.test(r.note) && r.payment.status === 'pending', 'a transaction that failed on the network is NOT accepted');

  // Sue pastes Jon's transaction ID against her own payment before Jon does: it must not lock Jon out.
  addTronTx(T1, { units: Number(pj.cryptoAmount), block: 995 }); // right amount for Jon, 6 confirmations
  const steal = await j(await post('/crypto/' + startSue.payment.id + '/txid', { txid: T1 }, sue.token));
  ck(steal.payment.status === 'pending' && /not the amount asked for/.test(steal.note), 'somebody else\'s transaction does not match THEIR payment (different amount)');
  r = await j(await post('/crypto/' + pj.id + '/txid', { txid: T1 }, jon.token));
  ck(r.payment.status === 'confirming' && r.payment.confirmations === 6 && !r.user.subscribed, 'the real owner can still claim it: now waiting for confirmations, nothing granted yet');
  const stealAfter = await post('/crypto/' + startSue.payment.id + '/txid', { txid: T1 }, sue.token);
  ck(stealAfter.status === 409, 'once claimed, nobody else can use that transaction ID');

  chain.tron.head = 1010; // 16 confirmations: still not enough (19 needed)
  const swept = await cryptoBilling.sweep({ settings: await settingsLib.getSettings(), readers });
  ck(swept >= 1 && (await db.collection('payments').findOne({ txid: T1 })).status === 'confirming', 'the minute sweep rechecks it: 16 of 19, still waiting');
  chain.tron.head = 1020;
  await cryptoBilling.sweep({ settings: await settingsLib.getSettings(), readers });
  const done = await j(await get('/payments/' + pj.id + '/status', jon.token));
  ck(done.payment.status === 'paid' && done.user.subscribed === true, 'enough confirmations: paid and subscribed');
  const u = await db.collection('users').findOne({ phone: '+256701000001' });
  const days = (new Date(u.subscriptionUntil).getTime() - Date.now()) / 86400000;
  ck(days > 29.9 && days < 30.1, 'exactly 30 days, granted once');
  await cryptoBilling.sweep({ settings: await settingsLib.getSettings(), readers });
  const u2 = await db.collection('users').findOne({ phone: '+256701000001' });
  ck(new Date(u2.subscriptionUntil).getTime() === new Date(u.subscriptionUntil).getTime(), 'rechecking a paid payment never grants twice');

  console.log('— USDC on BNB Smart Chain, and Bitcoin —');
  const bsc = await j(await post('/crypto/start', { planId: 'act', coin: 'USDC', network: 'BEP20' }, sue.token));
  ck(bsc.payment.address === OUR_BSC && bsc.payment.asset === 'USDC-BEP20', 'a BEP-20 payment shows our BNB address');
  const TB = tx(0x2002);
  addBscTx(TB, { asset: 'USDC-BEP20', units: Number(bsc.payment.cryptoAmount), block: 4980 });
  r = await j(await post('/crypto/' + bsc.payment.id + '/txid', { txid: TB }, sue.token));
  ck(r.payment.status === 'paid' && r.user.subscribed, 'a confirmed USDC BEP-20 payment (21 confirmations) is paid at once');
  ck(r.payment.txid === '0x' + TB, 'BNB transaction IDs are kept with 0x');
  const sueTwo = await j(await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'BEP20' }, sue.token));
  addBscTx(tx(0x2003), { asset: 'USDT-BEP20', units: Number(sueTwo.payment.cryptoAmount), status: '0x0' });
  r = await j(await post('/crypto/' + sueTwo.payment.id + '/txid', { txid: tx(0x2003) }, sue.token));
  ck(r.payment.status === 'pending' && /failed/.test(r.note), 'a reverted BNB transaction is not accepted');

  const btc = await j(await post('/crypto/start', { planId: 'act', coin: 'BTC', network: 'BTC' }, jon.token));
  const sats = Math.round(Number(btc.payment.cryptoAmount) * 1e8);
  ck(btc.payment.address === OUR_BTC && sats > 120000 && sats < 121000 && btc.payment.cryptoAmount.length === 10, 'a Bitcoin payment is priced from the live rate (120 dollars at 100,000 = 0.0012 BTC plus a few satoshi)');
  const TBTC = tx(0x3003);
  addBtcTx(TBTC, { sats, block: 0 });
  r = await j(await post('/crypto/' + btc.payment.id + '/txid', { txid: TBTC }, jon.token));
  ck(r.payment.status === 'confirming', 'an unconfirmed Bitcoin transaction waits');
  addBtcTx(TBTC, { sats, block: 799999 });
  await cryptoBilling.sweep({ settings: await settingsLib.getSettings(), readers });
  ck((await db.collection('payments').findOne({ txid: TBTC })).status === 'paid', 'confirmed on Bitcoin: paid');
  const u3 = await db.collection('users').findOne({ phone: '+256701000001' });
  ck((new Date(u3.subscriptionUntil).getTime() - Date.now()) / 86400000 > 59.9, 'a second payment adds another 30 days on top');

  console.log('— the admin —');
  const odd = await j(await post('/crypto/start', { planId: 'act', coin: 'USDT', network: 'TRC20' }, sue.token));
  addTronTx(tx(0x4004), { units: Number(odd.payment.cryptoAmount) - 0.5, block: 900 });
  await post('/crypto/' + odd.payment.id + '/txid', { txid: tx(0x4004) }, sue.token);
  const list = await j(await apost('/admin/payments/list', { status: 'pending' }));
  const row = list.payments.find((p) => p.id === odd.payment.id);
  ck(row && /not the amount asked for/.test(row.verifyNote) && row.method === 'crypto' && row.txid === tx(0x4004), 'the admin sees the pending payment with the reason it did not match and its transaction ID');
  const before = (await db.collection('users').findOne({ phone: '+256701000002' })).subscriptionUntil;
  ck((await apost('/admin/payments/approve', { id: odd.payment.id })).status === 200, 'the admin can approve it by hand');
  const after = (await db.collection('users').findOne({ phone: '+256701000002' })).subscriptionUntil;
  ck(new Date(after).getTime() > new Date(before).getTime() + 29 * 86400000, 'and the days are granted');
  const reject = await j(await post('/crypto/start', { planId: 'act', coin: 'BTC', network: 'BTC' }, sue.token));
  ck((await apost('/admin/payments/reject', { id: reject.payment.id })).status === 200 && (await db.collection('payments').findOne({ reference: { $exists: true }, userId: String((await db.collection('users').findOne({ phone: '+256701000002' }))._id), asset: 'BTC' })).status === 'failed', 'the admin can reject one');
  const stats = await j(await apost('/admin/stats', {}));
  ck(stats.payments.USD.all === 480 && stats.payments.UGX.all === 0, 'stats count dollars and shillings separately (4 paid x 120 dollars)');

  // A payment nobody paid lapses.
  const lapse = await j(await post('/crypto/start', { planId: 'act', coin: 'USDC', network: 'TRC20' }, jon.token));
  await db.collection('payments').updateOne({ reference: { $exists: true }, status: 'pending', asset: 'USDC-TRC20' }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await cryptoBilling.sweep({ settings: await settingsLib.getSettings(), readers });
  ck((await db.collection('payments').findOne({ asset: 'USDC-TRC20' })).status === 'expired', 'a payment request nobody paid runs out after its time');
  ck((await post('/crypto/' + lapse.payment.id + '/txid', { txid: tx(0x5005) }, jon.token)).status === 410, 'and a transaction cannot be pasted against an expired request');

  server.close();
  console.log(bad ? `\n${bad} check(s) failed` : '\nall crypto checks pass');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
