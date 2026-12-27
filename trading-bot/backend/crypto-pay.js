// Activation paid on the blockchain: USDT and USDC on TRON (TRC-20) and BSC (BEP-20), and Bitcoin.
//
// How a payment is checked (nobody is trusted, every claim is read from the chain):
//  1. The user picks a coin and network. The server creates the payment with OUR receiving address, a locked amount that is UNIQUE
//     among waiting payments (a few cents / satoshis on top), and 60 minutes to pay.
//  2. The user sends exactly that amount, then pastes the transaction ID.
//  3. The server reads the transaction from a public explorer/node and requires ALL of: the transaction exists and did not fail,
//     it paid OUR address, in the right token contract (or BTC), the amount equals the locked amount, and it has enough confirmations.
//  4. A transaction ID can pay ONE payment ever (a unique key on it). The unique amount is what stops someone pasting another
//     person's transaction (all payments to our address are public): it would carry a different amount.
// Nothing is granted until step 3 passes. An admin can also approve one by hand (admin > Payments) after looking at it.
// The parsing of each explorer's answer was written from the documentation and is covered by tests with sample answers; the FIRST
// real payment on each network must be tried with a tiny amount (see CLAUDE.md).
'use strict';
const crypto = require('crypto');

const TRANSFER_TOPIC = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'; // ERC-20 / TRC-20 Transfer(address,address,uint256)

// Token contracts. Verify each on the explorer before the first real payment (tronscan.org / bscscan.com).
const ASSETS = {
  'USDT-TRC20': { coin: 'USDT', network: 'TRC20', chain: 'tron', decimals: 6, contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', networkLabel: 'TRON (TRC-20)' },
  'USDC-TRC20': { coin: 'USDC', network: 'TRC20', chain: 'tron', decimals: 6, contract: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8', networkLabel: 'TRON (TRC-20)' },
  'USDT-BEP20': { coin: 'USDT', network: 'BEP20', chain: 'bsc', decimals: 18, contract: '0x55d398326f99059fF775485246999027B3197955', networkLabel: 'BNB Smart Chain (BEP-20)' },
  'USDC-BEP20': { coin: 'USDC', network: 'BEP20', chain: 'bsc', decimals: 18, contract: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', networkLabel: 'BNB Smart Chain (BEP-20)' },
  'BTC': { coin: 'BTC', network: 'BTC', chain: 'btc', decimals: 8, contract: null, networkLabel: 'Bitcoin' },
};
const assetKey = (coin, network) => (String(coin).toUpperCase() === 'BTC' ? 'BTC' : `${String(coin).toUpperCase()}-${String(network).toUpperCase().replace('-', '')}`);

// Confirmations needed before money counts (the owner can change them in the admin panel).
const DEFAULT_CONFIRMATIONS = { tron: 19, bsc: 15, btc: 2 };
const QUOTE_MINUTES = 60;
const TOLERANCE = { stable: 0, btc: 0 }; // the amount must EQUAL the locked amount (only floating-point dust is forgiven)
// Never fewer confirmations than this, whatever an old saved setting says (TRON is final at 19 blocks).
const MIN_CONFIRMATIONS = { tron: 19, bsc: 12, btc: 2 };
// A payment only counts a transaction mined between (request created - 5 minutes) and (request expires + grace): an OLD transaction
// to our address can never be pasted against a new request, nor a later one against an old request. Bitcoin's time is the time of
// the BLOCK (hours after sending is normal), so it gets a long grace.
const TX_EARLY_MS = 5 * 60000;
const TX_LATE_MS = { tron: 15 * 60000, bsc: 15 * 60000, btc: 12 * 3600000 };

// ── addresses ───────────────────────────────────────────────────────────────
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(s) {
  let n = 0n;
  for (const ch of String(s)) { const i = B58.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  let hex = n.toString(16); if (hex.length % 2) hex = '0' + hex;
  const bytes = Buffer.from(hex, 'hex');
  let zeros = 0; for (const ch of String(s)) { if (ch === '1') zeros += 1; else break; }
  return Buffer.concat([Buffer.alloc(zeros), bytes]);
}
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
// A TRON address as 20 raw bytes (hex), or null when it is not a valid T... address.
function tronAddressHex(addr) {
  const raw = b58decode(addr);
  if (!raw || raw.length !== 25 || raw[0] !== 0x41) return null;
  const check = sha256(sha256(raw.subarray(0, 21))).subarray(0, 4);
  if (!check.equals(raw.subarray(21))) return null;
  return raw.subarray(1, 21).toString('hex');
}
const isEvmAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || ''));
// Bitcoin: legacy (1..., 3...) with the base58 checksum, or segwit/taproot (bc1...) with the bech32 / bech32m checksum.
// A mistyped receiving address would send every customer's money into the void, so the checksum is really checked.
const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) { const top = chk >>> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i]; }
  return chk >>> 0;
}
function segwitProgramLength(addr) {
  const s = String(addr || '');
  if (s !== s.toLowerCase() || s.length < 14 || s.length > 74 || !s.startsWith('bc1')) return null;
  const data = [];
  for (const ch of s.slice(3)) { const i = BECH.indexOf(ch); if (i < 0) return null; data.push(i); }
  const version = data[0];
  if (data.length < 7 || version > 16) return null;
  const expect = version === 0 ? 1 : 0x2bc830a3;
  if (bech32Polymod([3, 3, 0, 2, 3, ...data]) !== expect) return null; // hrp "bc" expanded: 3,3,0,2,3
  let acc = 0, bits = 0, len = 0;
  for (const v of data.slice(1, -6)) { acc = (acc << 5) | v; bits += 5; if (bits >= 8) { bits -= 8; acc &= (1 << bits) - 1; len += 1; } }
  if (bits >= 5 || acc !== 0) return null; // padding must be zero bits
  if (version === 0 && len !== 20 && len !== 32) return null;
  if (len < 2 || len > 40) return null;
  return len;
}
function isBtcAddress(a) {
  const s = String(a || '');
  if (s.startsWith('bc1')) return segwitProgramLength(s) !== null;
  if (!/^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(s)) return false;
  const raw = b58decode(s);
  if (!raw || raw.length !== 25 || (raw[0] !== 0x00 && raw[0] !== 0x05)) return false;
  return sha256(sha256(raw.subarray(0, 21))).subarray(0, 4).equals(raw.subarray(21));
}
function validAddress(chain, addr) {
  if (chain === 'tron') return !!tronAddressHex(addr);
  if (chain === 'bsc') return isEvmAddress(addr);
  if (chain === 'btc') return isBtcAddress(addr);
  return false;
}

// ── amounts ─────────────────────────────────────────────────────────────────
// Raw token units (BigInt) to a normal number with at most 8 decimals.
function toUnits(big, decimals) {
  const cut = Math.max(decimals - 8, 0);
  return Number(big / 10n ** BigInt(cut)) / 10 ** Math.min(decimals, 8);
}
// Picks a locked amount nobody else waiting has: stablecoins get +0.01..+0.99, Bitcoin gets +1..+999 satoshi.
// `taken` = the amounts (as numbers) of payments for the same asset that are still waiting. The choice is made among the FREE
// values only, so it only fails when every value really is taken (never by bad luck).
const BTC_PRICE_RANGE = [1000, 5000000]; // a price outside this is a broken answer, not a market: refuse instead of pricing at nonsense
function uniqueAmount({ asset, usd, btcPrice, taken, random = Math.random }) {
  const a = ASSETS[asset];
  const used = new Set((taken || []).map((x) => Number(x).toFixed(8)));
  const free = [];
  if (a.chain === 'btc') {
    if (!(btcPrice >= BTC_PRICE_RANGE[0] && btcPrice <= BTC_PRICE_RANGE[1])) throw new Error('No usable Bitcoin price');
    const base = Math.round((usd / btcPrice) * 1e8);
    for (let i = 1; i <= 999; i++) { const v = Number(((base + i) / 1e8).toFixed(8)); if (!used.has(v.toFixed(8))) free.push(v); }
  } else {
    for (let cents = 1; cents <= 99; cents++) { const v = Math.round(usd * 100 + cents) / 100; if (!used.has(v.toFixed(8))) free.push(v); }
  }
  if (!free.length) throw new Error('Too many waiting payments');
  return free[Math.min(free.length - 1, Math.floor(random() * free.length))];
}
const formatAmount = (asset, n) => (ASSETS[asset].chain === 'btc' ? Number(n).toFixed(8) : Number(n).toFixed(2));
const amountMatches = (asset, got, expected) => {
  const tol = ASSETS[asset].chain === 'btc' ? TOLERANCE.btc : TOLERANCE.stable;
  const eps = ASSETS[asset].chain === 'btc' ? 5e-9 : 1e-9;
  return got >= expected - eps && got <= expected + tol + eps;
};

// ── reading the chains ──────────────────────────────────────────────────────
// Every reader returns { state: 'notfound' | 'failed' | 'wrong' | 'ok', confirmations, amount, time, note }.
//   notfound: the network does not know this transaction (yet).   failed: it was mined but reverted.
//   wrong: it exists but paid nothing to us in this token.        ok: it paid us `amount` (confirmations counted separately),
//   `time` = when it was mined (ms; null only for an unconfirmed Bitcoin transaction).
// An answer that is odd in ANY way (HTTP error, not JSON, a JSON-RPC error, a number that is not a number, a different transaction
// ID than the one we asked for) THROWS: the caller treats that as "could not reach the network, try again", never as a payment.
const strip0x = (s) => String(s == null ? '' : s).replace(/^0x/i, '').toLowerCase();
const odd = (what) => { throw new Error('odd answer from the network: ' + what); };
const hexInt = (v, what) => { if (typeof v !== 'string' || !/^0x[0-9a-fA-F]{1,15}$/.test(v)) odd(what); return parseInt(v, 16); };
async function readJson(r, what) {
  if (!r || r.status >= 400) odd(what + ' (HTTP ' + (r && r.status) + ')');
  let d;
  try { d = await r.json(); } catch (_) { odd(what + ' (not JSON)'); }
  return d;
}
// Adds up the Transfer(from, to, value) logs of ONE token contract that pay `want` (20 raw bytes as hex). `same(logAddress)` tells
// whether a log was written by the token contract: only the real token contract can write a log under its own address.
function sumTransfers(logs, same, want) {
  let total = 0n;
  for (const log of Array.isArray(logs) ? logs : []) {
    if (!log || !same(log.address)) continue;
    const topics = (Array.isArray(log.topics) ? log.topics : []).map(strip0x);
    if (topics.length !== 3 || topics[0] !== TRANSFER_TOPIC || !/^[0-9a-f]{64}$/.test(topics[2])) continue; // 3 topics = ERC-20 (an NFT transfer has 4)
    if (topics[2].slice(-40) !== want) continue;
    const data = strip0x(log.data);
    if (!/^[0-9a-f]{1,64}$/.test(data)) continue;
    total += BigInt('0x' + data);
  }
  return total;
}

function makeReaders({ fetchImpl = fetch, tronBase = 'https://api.trongrid.io', tronKey = '', bscRpc = 'https://bsc-dataseed.binance.org/', btcBase = 'https://mempool.space/api', timeoutMs = 15000 } = {}) {
  const sig = () => AbortSignal.timeout(timeoutMs);

  async function tron({ txid, address, contract, decimals }) {
    const headers = { 'Content-Type': 'application/json', ...(tronKey ? { 'TRON-PRO-API-KEY': tronKey } : {}) };
    const post = async (path, body) => readJson(await fetchImpl(tronBase + path, { method: 'POST', headers, body: JSON.stringify(body || {}), signal: sig() }), 'TRON ' + path);
    const info = await post('/wallet/gettransactioninfobyid', { value: txid });
    if (!info || typeof info !== 'object' || Array.isArray(info)) odd('TRON transaction');
    if (!info.id) return { state: 'notfound', note: 'The TRON network does not know this transaction yet.' };
    if (strip0x(info.id) !== txid.toLowerCase()) odd('TRON returned a different transaction');
    if (String(info.result || '').toUpperCase() === 'FAILED' || (info.receipt && info.receipt.result && info.receipt.result !== 'SUCCESS')) {
      return { state: 'failed', note: 'The transaction failed on the network (' + String((info.receipt && info.receipt.result) || info.result).slice(0, 40) + ').' };
    }
    const want = tronAddressHex(address);
    const contractHex = tronAddressHex(contract);
    // TronGrid writes a log's address as 20 raw bytes without the 41 prefix; accept the prefixed form too (21 bytes).
    const total = sumTransfers(info.log, (addr) => { let x = strip0x(addr); if (x.length === 42 && x.startsWith('41')) x = x.slice(2); return x === contractHex; }, want);
    if (total === 0n) return { state: 'wrong', note: 'This transaction did not send this token to our address.' };
    const block = Number(info.blockNumber), time = Number(info.blockTimeStamp);
    if (!Number.isSafeInteger(block) || block <= 0 || !Number.isFinite(time) || time <= 0) odd('TRON block number or time missing');
    const now = await post('/wallet/getnowblock', {});
    const head = Number(now && now.block_header && now.block_header.raw_data && now.block_header.raw_data.number);
    if (!Number.isSafeInteger(head) || head < block) odd('TRON latest block');
    return { state: 'ok', amount: toUnits(total, decimals), confirmations: head - block + 1, time };
  }

  async function bsc({ txid, address, contract, decimals }) {
    let n = 0;
    const rpc = async (method, params) => {
      const d = await readJson(await fetchImpl(bscRpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }), signal: sig() }), 'BNB ' + method);
      if (!d || typeof d !== 'object' || d.error) odd('BNB ' + method + ' error');
      return d.result;
    };
    const receipt = await rpc('eth_getTransactionReceipt', [txid]);
    if (receipt == null) return { state: 'notfound', note: 'The BNB Smart Chain does not know this transaction yet.' };
    if (typeof receipt !== 'object') odd('BNB receipt');
    if (receipt.transactionHash && strip0x(receipt.transactionHash) !== strip0x(txid)) odd('BNB returned a different transaction');
    if (receipt.status !== '0x1') return { state: 'failed', note: 'The transaction failed on the network.' };
    const want = strip0x(address);
    const token = strip0x(contract);
    const total = sumTransfers(receipt.logs, (addr) => strip0x(addr) === token, want);
    if (total === 0n) return { state: 'wrong', note: 'This transaction did not send this token to our address.' };
    const block = hexInt(receipt.blockNumber, 'BNB block number');
    const head = hexInt(await rpc('eth_blockNumber', []), 'BNB latest block');
    if (head < block) odd('BNB latest block');
    const header = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false]);
    if (!header || typeof header !== 'object') odd('BNB block');
    const time = hexInt(header.timestamp, 'BNB block time') * 1000;
    return { state: 'ok', amount: toUnits(total, decimals), confirmations: head - block + 1, time };
  }

  async function btc({ txid, address }) {
    const r = await fetchImpl(`${btcBase}/tx/${encodeURIComponent(txid)}`, { signal: sig() });
    if (r && r.status === 404) return { state: 'notfound', note: 'The Bitcoin network does not know this transaction yet.' };
    const tx = await readJson(r, 'Bitcoin transaction');
    if (!tx || !Array.isArray(tx.vout)) odd('Bitcoin transaction');
    if (tx.txid && strip0x(tx.txid) !== txid.toLowerCase()) odd('Bitcoin returned a different transaction');
    let sats = 0;
    for (const o of tx.vout) if (o && o.scriptpubkey_address === address) { const v = Number(o.value); if (!Number.isSafeInteger(v) || v < 0) odd('Bitcoin output value'); sats += v; }
    if (!sats) return { state: 'wrong', note: 'This transaction did not pay our Bitcoin address.' };
    let confirmations = 0, time = null;
    if (tx.status && tx.status.confirmed) {
      const height = Number(tx.status.block_height), seconds = Number(tx.status.block_time);
      if (!Number.isSafeInteger(height) || height <= 0 || !Number.isFinite(seconds) || seconds <= 0) odd('Bitcoin block height or time');
      const tipRes = await fetchImpl(`${btcBase}/blocks/tip/height`, { signal: sig() });
      if (!tipRes || tipRes.status >= 400) odd('Bitcoin tip height');
      const tip = Number(String(await tipRes.text()).trim());
      if (!Number.isSafeInteger(tip) || tip < height) odd('Bitcoin tip height');
      confirmations = tip - height + 1;
      time = seconds * 1000;
    }
    return { state: 'ok', amount: sats / 1e8, confirmations, time };
  }

  // The Bitcoin price in US dollars (mempool.space, then Binance as a fallback). Out-of-range answers count as no answer.
  async function btcPrice() {
    const sane = (v) => (Number(v) >= BTC_PRICE_RANGE[0] && Number(v) <= BTC_PRICE_RANGE[1] ? Number(v) : 0);
    try { const d = await readJson(await fetchImpl(`${btcBase}/v1/prices`, { signal: sig() }), 'Bitcoin price'); if (d && sane(d.USD)) return sane(d.USD); } catch (_) { /* try the next one */ }
    const d = await readJson(await fetchImpl('https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT', { signal: sig() }), 'Bitcoin price');
    const price = sane(d && d.price);
    if (!price) odd('Bitcoin price');
    return price;
  }
  return { tron, bsc, btc, btcPrice };
}

// Reads a transaction for one asset and decides what to do with a payment. `payment` has asset, address, cryptoAmount, createdAt, expiresAt.
// Returns { outcome: 'paid' | 'confirming' | 'rejected' | 'notfound', note, confirmations, unreachable }.
async function checkPayment({ payment, readers, confirmations = DEFAULT_CONFIRMATIONS }) {
  const a = ASSETS[payment.asset];
  if (!a) return { outcome: 'rejected', note: 'Unknown coin.' };
  const txid = a.chain === 'tron' ? String(payment.txid).replace(/^0x/, '') : String(payment.txid);
  let r;
  try { r = await readers[a.chain]({ txid, address: payment.address, contract: a.contract, decimals: a.decimals }); }
  catch (e) { return { outcome: 'notfound', unreachable: true, note: 'Could not reach the network just now. We will try again.' }; }
  if (!r || typeof r !== 'object') return { outcome: 'notfound', unreachable: true, note: 'Could not reach the network just now. We will try again.' };
  if (r.state === 'notfound') return { outcome: 'notfound', note: r.note };
  if (r.state === 'failed' || r.state === 'wrong') return { outcome: 'rejected', note: r.note };
  if (r.state !== 'ok') return { outcome: 'notfound', unreachable: true, note: 'Could not read the network answer. We will try again.' };
  const conf = Number(r.confirmations);
  if (!Number.isFinite(conf) || conf < 0) return { outcome: 'notfound', unreachable: true, note: 'Could not read the confirmations. We will try again.' };
  if (!amountMatches(payment.asset, r.amount, Number(payment.cryptoAmount))) {
    return { outcome: 'rejected', note: `The amount in this transaction (${formatAmount(payment.asset, r.amount)} ${a.coin}) is not the amount asked for (${formatAmount(payment.asset, Number(payment.cryptoAmount))} ${a.coin}). Contact support with this transaction ID.`, confirmations: conf };
  }
  // When was it mined? Only a transaction from THIS payment's own time window can pay it.
  if (r.time != null) {
    const t = Number(r.time), from = new Date(payment.createdAt).getTime(), until = new Date(payment.expiresAt).getTime();
    if (!Number.isFinite(t)) return { outcome: 'notfound', unreachable: true, note: 'Could not read the time of this transaction. We will try again.' };
    if (t < from - TX_EARLY_MS) return { outcome: 'rejected', note: 'This transaction was sent before this payment request was made, so it cannot pay it. Start a new payment and send the exact amount shown. If you did pay us, contact support with this transaction ID.', confirmations: conf };
    if (t > until + TX_LATE_MS[a.chain]) return { outcome: 'rejected', note: 'This transaction was sent after this payment request ran out of time. Contact support with this transaction ID.', confirmations: conf };
  }
  const need = Math.max(MIN_CONFIRMATIONS[a.chain], Number(confirmations[a.chain]) || DEFAULT_CONFIRMATIONS[a.chain]);
  if (!(conf >= need)) return { outcome: 'confirming', note: `Waiting for confirmations: ${conf} of ${need}.`, confirmations: conf };
  return { outcome: 'paid', note: 'Confirmed on the network.', confirmations: conf };
}

// A transaction ID as people paste it: trimmed, the right shape for the chain.
function cleanTxid(chain, raw) {
  const t = String(raw || '').trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(t)) return null;
  return chain === 'bsc' ? '0x' + t.toLowerCase() : t.toLowerCase();
}

module.exports = { MIN_CONFIRMATIONS, BTC_PRICE_RANGE, ASSETS, assetKey, DEFAULT_CONFIRMATIONS, QUOTE_MINUTES, TRANSFER_TOPIC, validAddress, tronAddressHex, isEvmAddress, isBtcAddress, uniqueAmount, formatAmount, amountMatches, toUnits, makeReaders, checkPayment, cleanTxid };
