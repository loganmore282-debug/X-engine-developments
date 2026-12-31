// Shared by the hardening tests: the real server on an in-memory database, with PRETEND chains whose answers are shaped like
// TronGrid, a BNB node and mempool.space. Each chain call is counted, and any answer can be broken on purpose.
'use strict';
process.env.ADMIN_KEY = process.env.ADMIN_KEY || 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PAY_RATE_MAX = process.env.PAY_RATE_MAX || '1000';
const nodeCrypto = require('crypto');
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb();
stubDb(db);
const { app, setReadersForTests } = require('./server');
const crypto = require('./crypto-pay');

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58encode = (buf) => { let n = BigInt('0x' + buf.toString('hex')); let out = ''; while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; } for (const byte of buf) { if (byte === 0) out = '1' + out; else break; } return out; };
const tronAddress = (hex20) => { const p = Buffer.concat([Buffer.from([0x41]), Buffer.from(hex20, 'hex')]); const sum = nodeCrypto.createHash('sha256').update(nodeCrypto.createHash('sha256').update(p).digest()).digest().subarray(0, 4); return b58encode(Buffer.concat([p, sum])); };
const OUR_TRON_HEX = 'aa'.repeat(20);
const OUR = { tron: tronAddress(OUR_TRON_HEX), bsc: '0x' + 'bb'.repeat(20), btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' };
const pad = (hex) => hex.padStart(64, '0');
const chain = { tron: { txs: {}, head: 1000 }, bsc: { txs: {}, head: 5000 }, btc: { txs: {}, head: 800000, price: 100000 }, calls: 0, broken: null };
const contractHexTron = (asset) => crypto.tronAddressHex(crypto.ASSETS[asset].contract);
const tx = (n) => (n).toString(16).padStart(64, '0');
const now = () => Date.now();

function addTronTx(txid, { asset = 'USDT-TRC20', to = OUR_TRON_HEX, units, block = 990, result = 'SUCCESS', time = now(), logs } = {}) {
  const a = crypto.ASSETS[asset];
  const log = (u, rcpt) => ({ address: contractHexTron(asset), topics: [crypto.TRANSFER_TOPIC, pad('cc'.repeat(20)), pad(rcpt)], data: pad(BigInt(Math.round(u * 10 ** a.decimals)).toString(16)) });
  chain.tron.txs[txid] = { id: txid, blockNumber: block, blockTimeStamp: time, receipt: { result }, log: logs ? logs(log) : [log(units, to)] };
}
// units may be a BigInt of raw 18-decimal wei when `raw` is given
function addBscTx(txid, { asset = 'USDT-BEP20', to = OUR.bsc, units, raw, block = 4990, status = '0x1', time = now() } = {}) {
  const a = crypto.ASSETS[asset];
  const value = raw !== undefined ? raw : BigInt(Math.round(units * 100)) * 10n ** 16n;
  chain.bsc.txs['0x' + txid] = { status, transactionHash: '0x' + txid, blockNumber: '0x' + block.toString(16), blockTime: time, logs: [{ address: a.contract, topics: ['0x' + crypto.TRANSFER_TOPIC, '0x' + pad('cc'.repeat(20)), '0x' + pad(to.toLowerCase().replace(/^0x/, ''))], data: '0x' + pad(value.toString(16)) }] };
}
function addBtcTx(txid, { to = OUR.btc, sats, block = 799990, time = now() } = {}) {
  chain.btc.txs[txid] = { txid, vout: [{ scriptpubkey_address: 'bc1qother', value: 1000 }, { scriptpubkey_address: to, value: sats }], status: block ? { confirmed: true, block_height: block, block_time: Math.floor(time / 1000) } : { confirmed: false } };
}
const json = (o, status = 200) => ({ status, json: async () => o, text: async () => String(o) });
async function fakeFetch(url, opts = {}) {
  chain.calls += 1;
  const u = String(url);
  if (chain.broken && chain.broken(u, opts)) return chain.broken(u, opts);
  if (u.includes('/wallet/gettransactioninfobyid')) return json(chain.tron.txs[JSON.parse(opts.body).value] || {});
  if (u.includes('/wallet/getnowblock')) return json({ block_header: { raw_data: { number: chain.tron.head } } });
  if (u.includes('bsc-dataseed')) {
    const body = JSON.parse(opts.body);
    if (body.method === 'eth_getTransactionReceipt') return json({ result: chain.bsc.txs[body.params[0]] || null });
    if (body.method === 'eth_blockNumber') return json({ result: '0x' + chain.bsc.head.toString(16) });
    if (body.method === 'eth_getBlockByNumber') {
      const t = Object.values(chain.bsc.txs).find((x) => x.blockNumber === body.params[0]);
      return json({ result: { timestamp: '0x' + Math.floor(((t && t.blockTime) || now()) / 1000).toString(16) } });
    }
  }
  if (u.endsWith('/v1/prices')) return json({ USD: chain.btc.price });
  if (u.endsWith('/blocks/tip/height')) return { status: 200, text: async () => String(chain.btc.head) };
  const m = u.match(/\/tx\/([0-9a-f]+)$/);
  if (m) return chain.btc.txs[m[1]] ? json(chain.btc.txs[m[1]]) : json({}, 404);
  throw new Error('unexpected request ' + u);
}
const readers = crypto.makeReaders({ fetchImpl: fakeFetch });
setReadersForTests(readers);

function harness() {
  let bad = 0, total = 0;
  const ck = (ok, label) => { total++; if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + label); };
  return { ck, done: (name) => { console.log(bad ? `\n${bad} of ${total} ${name} check(s) failed` : `\nall ${total} ${name} checks pass`); process.exit(bad ? 1 : 0); } };
}
module.exports = { app, db, chain, crypto, readers, OUR, OUR_TRON_HEX, addTronTx, addBscTx, addBtcTx, json, tx, harness, contractHexTron, fakeFetch, makeReaders: crypto.makeReaders };
