// Runs the REAL trading-bot backend on an in-memory database with PRETEND blockchains, so the website can be driven
// end to end in a browser: the owner's settings are already filled in and a chain stub confirms whatever the test "sends".
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PAY_RATE_MAX = '1000';
process.env.ALLOWED_ORIGINS = 'http://localhost:4174,http://127.0.0.1:4174';
const path = require('path');
const backend = path.join(__dirname, '..', '..', 'backend');
const { makeDb, stubDb } = require(path.join(backend, 'fake-mongo.testlib'));
const db = makeDb(); stubDb(db);
const { app, setReadersForTests } = require(path.join(backend, 'server'));
const crypto = require(path.join(backend, 'crypto-pay'));
const settings = require(path.join(backend, 'settings'));
const nodeCrypto = require('crypto');

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (buf) => { let n = BigInt('0x' + buf.toString('hex')); let o = ''; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } return o; };
const tronAddr = (hex) => { const p = Buffer.concat([Buffer.from([0x41]), Buffer.from(hex, 'hex')]); const s = nodeCrypto.createHash('sha256').update(nodeCrypto.createHash('sha256').update(p).digest()).digest().subarray(0, 4); return b58(Buffer.concat([p, s])); };
const OUR = { tron: tronAddr('aa'.repeat(20)), bsc: '0x' + 'bb'.repeat(20), btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' };

// Any transaction ID ending in "0" is a perfect payment of exactly the amount asked for, with plenty of confirmations (looked up from the payment).
const json = (o, status = 200) => ({ status, json: async () => o, text: async () => String(o) });
const fakeFetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.endsWith('/v1/prices')) return json({ USD: 100000 });
  if (u.includes('/wallet/getnowblock')) return json({ block_header: { raw_data: { number: 2000 } } });
  if (u.includes('/wallet/gettransactioninfobyid')) {
    const txid = JSON.parse(opts.body).value;
    if (!txid.endsWith('0')) return json({});
    const pay = await db.collection('payments').findOne({ txid });
    const asset = pay && crypto.ASSETS[pay.asset];
    if (!asset) return json({});
    return json({ id: txid, blockNumber: 1000, receipt: { result: 'SUCCESS' }, log: [{ address: crypto.tronAddressHex(asset.contract), topics: [crypto.TRANSFER_TOPIC, '0'.repeat(64), '0'.repeat(24) + 'aa'.repeat(20)], data: BigInt(Math.round(Number(pay.cryptoAmount) * 1e6)).toString(16).padStart(64, '0') }] });
  }
  return json({}, 404);
};
setReadersForTests(crypto.makeReaders({ fetchImpl: fakeFetch }));

(async () => {
  await settings.saveSettings({ brandName: 'Pip Pilot', supportWhatsapp: '+256700000000', supportEmail: 'help@example.com', supportHours: 'Daily, 8am to 10pm',
    cryptoEnabled: true, wallets: OUR, plans: [{ id: 'act', name: 'Activation', price: 0, usd: 120, days: 30 }] });
  app.listen(4011, () => console.log('trading-bot mock server up on 4011'));
})();
