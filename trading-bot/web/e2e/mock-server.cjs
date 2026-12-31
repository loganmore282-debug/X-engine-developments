// Runs the REAL trading-bot backend on an in-memory database with PRETEND blockchains, so the website can be driven
// end to end in a browser: the owner's settings are already filled in and a chain stub confirms whatever the test "sends".
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PAY_RATE_MAX = '1000';
process.env.CREDENTIAL_KEY = 'ab'.repeat(32);   // the vault that encrypts MT5 passwords needs a key (the real server gets one from deploy/setup.sh)
process.env.ALLOWED_ORIGINS = 'http://localhost:4174,http://127.0.0.1:4174';
const path = require('path');
const backend = path.join(__dirname, '..', '..', 'backend');
const { makeDb, stubDb } = require(path.join(backend, 'fake-mongo.testlib'));
const db = makeDb(); stubDb(db);
// With MOCK_METAAPI=1 a pretend MetaApi is started and its token saved in the settings, so the Connect and Run screens can be driven too.
const metaMod = require(path.join(backend, 'metaapi-connector'));
let fakeMeta = null; const realCreate = metaMod.createMetaApiConnector;
// POST http://localhost:4012 { own: true } makes new links look like our own MT5 service (their id starts with own-, and `pulse` answers everything at once).
let OWN = false; const jitter = () => (Math.random() - 0.5) * 6;
const asOwn = (c) => {
  const real = (id) => (typeof id === 'string' ? id.replace(/^own-/, '') : id); const o = Object.fromEntries(Object.entries(c).map(([k, f]) => [k, typeof f === 'function' ? (id, ...a) => f(real(id), ...a) : f]));
  o.connect = async (x) => { const r = await c.connect(x); return OWN ? { ...r, accountId: 'own-' + r.accountId } : r; };
  const base = { XAUUSD: 2650, GBPJPY: 198.4, EURUSD: 1.1, BTCUSD: 95000 }; const walk = {}; const seen = {}; const q = (n) => { const b0 = base[n.replace(/m$/, '')] || 1.3; const sp = b0 * 0.00002; walk[n] = (walk[n] || b0) + (0.2 + jitter() * 0.03) * sp; return [walk[n], walk[n] + sp]; };   // a strong trend: every pair rises, a little unevenly
  const price = o.getPrice; o.getPrice = async (id, n) => { const p = await price(id, n); if (!OWN) return p; const [bid, ask] = q(n); return { ...p, bid, ask, spread: ask - bid }; };
  // a steadily rising chart, so that the Scalping signal is there at any time of the day
  const bars = o.getCandles; o.getCandles = async (id, n, tf, x) => { const l = await bars(id, n, tf, x); if (!OWN || !l.length) return l; const e = q(n)[0]; const now = Date.now(); const at = (t) => e * (1 - (now - t) / 36e5 * 0.004) + Math.sin(t / 4e5) * e * 1e-4; const ms = l.length > 1 ? l[1].time - l[0].time : 6e4; const h = e * 1.2e-4 * Math.sqrt(ms / 6e4); return l.map((c) => { const a = at(c.time); const b = at(Math.min(now, c.time + ms)); return { ...c, open: a, close: b, high: Math.max(a, b) + h, low: Math.min(a, b) - h }; }); };
  const list = o.getPositions; o.getPositions = async (id) => (await list(id)).map((p) => { if (!OWN || !p.clientId) return p; const [bid, ask] = q(p.symbol); const e = seen[p.id] || (seen[p.id] = p.side === 'buy' ? ask : bid); const c = p.side === 'buy' ? bid : ask; return { ...p, openPrice: e, currentPrice: c, profit: Math.round((p.side === 'buy' ? c - e : e - c) / e * 1e5) / 100, stopLoss: null, takeProfit: null }; });
  o.pulse = async (id, names) => ({ info: { ...(await o.getAccountInfo(id)), hedging: true }, positions: await o.getPositions(id), prices: Object.fromEntries(names.map((n) => [n, q(n)])) });
  return o;
};
metaMod.createMetaApiConnector = (o) => asOwn(realCreate({ ...o, hosts: fakeMeta.hosts, sleep: async () => {}, pollMs: 1, connectTimeoutMs: 4000, log: { info() {}, warn() {}, error() {} } }));
const { app, runner, setReadersForTests, setMarzForTests } = require(path.join(backend, 'server'));
const crypto = require(path.join(backend, 'crypto-pay'));
const settings = require(path.join(backend, 'settings'));
const nodeCrypto = require('crypto');

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (buf) => { let n = BigInt('0x' + buf.toString('hex')); let o = ''; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } return o; };
const tronAddr = (hex) => { const p = Buffer.concat([Buffer.from([0x41]), Buffer.from(hex, 'hex')]); const s = nodeCrypto.createHash('sha256').update(nodeCrypto.createHash('sha256').update(p).digest()).digest().subarray(0, 4); return b58(Buffer.concat([p, s])); };
const OUR = { tron: tronAddr('aa'.repeat(20)), bsc: '0x' + 'bb'.repeat(20), btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' };

// Any transaction ID ending in "0" is a perfect payment of exactly the amount asked for, with plenty of confirmations (looked up from the payment).
// One ending in "7" is the same payment but with only CONF confirmations; the browser test raises CONF with POST http://localhost:4012 { n }.
let CONF = 3; let lastTx = '';
const json = (o, status = 200) => ({ status, json: async () => o, text: async () => String(o) });
const fakeFetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.endsWith('/v1/prices')) return json({ USD: 100000 });
  if (u.includes('/wallet/getnowblock')) return json({ block_header: { raw_data: { number: 1000 + (lastTx.endsWith('7') ? CONF : 100) - 1 } } });
  if (u.includes('/wallet/gettransactioninfobyid')) {
    const txid = JSON.parse(opts.body).value;
    lastTx = txid;
    if (!txid.endsWith('0') && !txid.endsWith('7')) return json({});
    const pay = await db.collection('payments').findOne({ txid });
    const asset = pay && crypto.ASSETS[pay.asset];
    if (!asset) return json({});
    return json({ id: txid, blockNumber: 1000, blockTimeStamp: Date.now(), receipt: { result: 'SUCCESS' }, log: [{ address: crypto.tronAddressHex(asset.contract), topics: [crypto.TRANSFER_TOPIC, '0'.repeat(64), '0'.repeat(24) + 'aa'.repeat(20)], data: BigInt(Math.round(Number(pay.cryptoAmount) * 1e6)).toString(16).padStart(64, '0') }] });
  }
  return json({}, 404);
};
// Made-up closed trades for the newest account (test data only): POST http://localhost:4012 { seedTrades: 45 }.
async function seedTrades(n) {
  const users = await db.collection('users').find({}).toArray(); const uid = String(users[users.length - 1]._id); const now = Date.now(); const link = await db.collection('brokerAccounts').findOne({ userId: uid }); const acct = link ? require(path.join(backend, 'broker-link')).acctKey(link) : undefined; const pairs = [['XAUUSD', 2650, 12], ['EURUSD', 1.085, 0.004], ['GBPUSD', 1.27, 0.005], ['US30', 42100, 180]];
  for (let i = 0; i < n; i += 1) {
    const [symbol, p0, d] = pairs[i % 4]; const win = i % 5 !== 1 && i % 7 !== 3; const side = i % 3 ? 'buy' : 'sell'; const s = side === 'buy' ? 1 : -1; const closedAt = now - 20 * 60000 - i * 5.5 * 3600000;
    await db.collection('botTrades').insertOne({ userId: uid, acct, symbol, brokerSymbol: symbol, side, lots: 0.01 * (1 + (i % 3)), entry: p0, sl: p0 - s * d, tp: p0 + s * d * 2, status: 'closed', openedAt: closedAt - 95 * 60000, closedAt, createdAt: new Date(closedAt - 95 * 60000), closePrice: p0 + s * (win ? d * 2 : -d), profit: win ? 4.2 + (i % 6) * 1.35 : -(2.1 + (i % 4) * 0.8), closeReason: win ? 'take_profit' : 'stop_loss', confluence: '3 of 4', reasons: ['Uptrend on H4 and H1', 'Pullback to the 50 EMA'], grade: 'strong', checks: { big: 1, flow: 1, path: i % 2 ? 1 : 0, room: -1, candle: 1, volume: 0, others: 1 }, signalId: `seed${i}`, positionId: `seed${i}` });
  }
}
// MOCK_MOMO=1: a pretend MarzPay. Numbers ending in 000 are refused; POST http://localhost:4012 { momo: 'paid' | 'failed' | 'pending' } decides what it answers.
let MOMO = 'pending'; let momoN = 0;
if (process.env.MOCK_MOMO === '1') setMarzForTests({ async configured() { return true; }, async collect({ phone }) { MOMO = 'pending'; return /000$/.test(phone) ? { ok: false, message: 'This number cannot pay right now' } : { ok: true, uuid: 'm' + (++momoN) }; }, async status() { return MOMO; } });
// the test remote control lives on its own port (the real app has a catch-all 404 after its routes)
require('http').createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', async () => { try { const q = JSON.parse(b || '{}'); if (q.momo) { MOMO = q.momo; res.end('{}'); return; } if (q.crypto !== undefined) { await settings.saveSettings({ cryptoEnabled: q.crypto }); res.end('{}'); return; } if (q.own !== undefined) { OWN = !!q.own; if (OWN) { fakeMeta.st.autoPositions = true; fakeMeta.st.tickValue = 1; require(path.join(backend, 'metaapi-fake.testlib')).GEN.rise = true; runner.start(); } else runner.stop(); res.end('{}'); return; } if (q.allPairs && fakeMeta) { const S = fakeMeta.st.symbols; for (const [k, d] of [['GBPUSD', 5], ['USDJPY', 3], ['US30', 2], ['NAS100', 2], ['BTCUSD', 2], ['AUDUSDm', 5], ['USDCHFm', 5], ['USDCADm', 5], ['EURJPYm', 3], ['NZDUSDm', 5], ['EURCHFm', 5], ['USDZARm', 5], ['USDUGXm', 2], ['XAGUSDm', 3], ['XPTUSDm', 2], ['XAUEURm', 2], ['ETHUSDm', 2], ['ADAUSDm', 5], ['SOLUSDm', 2], ['XRPUSDm', 5], ['TONUSDm', 4], ['BTCJPYm', 0], ['BATUSDm', 5], ['DE30m', 1], ['JP225m', 0], ['USOILm', 3], ['XNGUSDm', 3]]) S[k] = { ...S.EURUSD, digits: d }; delete S.EURUSDm; res.end('{}'); return; }   // a broker that offers every pair
    if (q.seedTrades) { await seedTrades(Number(q.seedTrades)); res.end('{}'); return; } } catch (e) { console.error(e); } try { CONF = Number(JSON.parse(b || '{}').n) || 3; } catch (_) { /* keep */ } res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, CONF })); }); }).listen(4012);
setReadersForTests(crypto.makeReaders({ fetchImpl: fakeFetch }));

(async () => {
  // Support details are left empty on purpose (the site must then hide the Support block). MOCK_SUPPORT=1 fills them in to see the filled-in look.
  const support = process.env.MOCK_SUPPORT === '1' ? { supportTelegram: '@pilot_help', whatsappCommunity: 'https://chat.whatsapp.com/abc123', supportEmail: 'help@pilot-support.test', supportHours: 'Daily, 8am to 10pm' } : {};
  await settings.saveSettings({ brandName: 'Pip Pilot', ...support,
    cryptoEnabled: true, wallets: OUR, plans: [{ id: 'act', name: 'Annual activation', price: 0, usd: 120, days: 365 }] });
  if (process.env.MOCK_MOMO === '1') await settings.saveSettings({ paymentsEnabled: true, marzpayKey: 'test:test', plans: [{ id: 'act', name: 'Annual activation', price: 450000, usd: 120, days: 365 }] });
  if (process.env.MOCK_METAAPI === '1') {
    fakeMeta = await require(path.join(backend, 'metaapi-fake.testlib')).startFake({ connectAfterPolls: 3 });
    fakeMeta.st.symbols.GBPUSD = { ...fakeMeta.st.symbols.EURUSD };
    fakeMeta.st.candleGen = true;   // made-up candles, for the charts (test data only)
    await settings.saveSettings({ metaApiToken: fakeMeta.token, metaApiRegion: 'new-york' });
  }
  // MOCK_I18N=1: translation is switched on and answered by the backend's pretend provider (it upper-cases the words and prefixes "[sw] ").
  if (process.env.MOCK_I18N === '1') {
    const fake = await require(path.join(backend, 'i18n-fake.testlib')).startProviderFake();
    const r = await settings.saveSettings({ i18nEnabled: true, i18nProvider: 'libretranslate', i18nApiUrl: fake.base, i18nApiKey: fake.st.libreKey, i18nLanguages: ['en', 'sw', 'ar'], i18nDefaultLang: 'en' });
    if (!r.ok) console.error('i18n settings refused:', r.message);
  }
  app.listen(4011, () => console.log('trading-bot mock server up on 4011'));
})();
