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
const TOLERANCE = { stable: 0.0049, btc: 0 }; // the amount must match the locked amount (stablecoins to the cent, BTC to the satoshi)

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
const isBtcAddress = (a) => /^(bc1[a-z0-9]{20,80}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(String(a || ''));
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
// `taken` = the amounts (as numbers) of payments for the same asset that are still waiting.
function uniqueAmount({ asset, usd, btcPrice, taken, random = Math.random }) {
  const a = ASSETS[asset];
  const used = new Set((taken || []).map((x) => Number(x).toFixed(8)));
  if (a.chain === 'btc') {
    if (!(btcPrice > 0)) throw new Error('No Bitcoin price');
    const base = Math.round((usd / btcPrice) * 1e8);
    for (let i = 0; i < 400; i++) {
      const sats = base + 1 + Math.floor(random() * 999);
      const v = (sats / 1e8).toFixed(8);
      if (!used.has(Number(v).toFixed(8))) return Number(v);
    }
    throw new Error('Too many waiting payments');
  }
  for (let i = 0; i < 400; i++) {
    const cents = 1 + Math.floor(random() * 99);
    const v = Math.round(usd * 100 + cents) / 100;
    if (!used.has(Number(v).toFixed(8))) return v;
  }
  throw new Error('Too many waiting payments');
}
const formatAmount = (asset, n) => (ASSETS[asset].chain === 'btc' ? Number(n).toFixed(8) : Number(n).toFixed(2));
const amountMatches = (asset, got, expected) => {
  const tol = ASSETS[asset].chain === 'btc' ? TOLERANCE.btc : TOLERANCE.stable;
  const eps = ASSETS[asset].chain === 'btc' ? 5e-9 : 1e-9;
  return got >= expected - eps && got <= expected + tol + eps;
};

// ── reading the chains ──────────────────────────────────────────────────────
// Every reader returns { state: 'notfound' | 'failed' | 'wrong' | 'ok', confirmations, amount, note }.
//   notfound: the network does not know this transaction (yet).   failed: it was mined but reverted.
//   wrong: it exists but paid nothing to us in this token.        ok: it paid us `amount` (confirmations counted separately).
function makeReaders({ fetchImpl = fetch, tronBase = 'https://api.trongrid.io', tronKey = '', bscRpc = 'https://bsc-dataseed.binance.org/', btcBase = 'https://mempool.space/api', timeoutMs = 15000 } = {}) {
  const sig = () => AbortSignal.timeout(timeoutMs);

  async function tron({ txid, address, contract, decimals }) {
    const headers = { 'Content-Type': 'application/json', ...(tronKey ? { 'TRON-PRO-API-KEY': tronKey } : {}) };
    const post = async (path, body) => { const r = await fetchImpl(tronBase + path, { method: 'POST', headers, body: JSON.stringify(body || {}), signal: sig() }); return r.json(); };
    const info = await post('/wallet/gettransactioninfobyid', { value: txid });
    if (!info || !info.id) return { state: 'notfound', note: 'The TRON network does not know this transaction yet.' };
    if (info.receipt && info.receipt.result && info.receipt.result !== 'SUCCESS') return { state: 'failed', note: 'The transaction failed on the network (' + info.receipt.result + ').' };
    const want = tronAddressHex(address);
    const contractHex = tronAddressHex(contract);
    let total = 0n;
    for (const log of info.log || []) {
      const topics = (log.topics || []).map((t) => String(t).replace(/^0x/, '').toLowerCase());
      if (topics[0] !== TRANSFER_TOPIC || topics.length < 3) continue;
      if (String(log.address || '').replace(/^0x/, '').replace(/^41/, '').toLowerCase().slice(-40) !== contractHex) continue;
      if (topics[2].slice(-40) !== want) continue;
      total += BigInt('0x' + (String(log.data || '0').replace(/^0x/, '') || '0'));
    }
    if (total === 0n) return { state: 'wrong', note: 'This transaction did not send this token to our address.' };
    const now = await post('/wallet/getnowblock', {});
    const head = now && now.block_header && now.block_header.raw_data && now.block_header.raw_data.number;
    const confirmations = head && info.blockNumber ? Math.max(0, head - info.blockNumber + 1) : 0;
    return { state: 'ok', amount: toUnits(total, decimals), confirmations };
  }

  async function bsc({ txid, address, contract, decimals }) {
    const rpc = async (method, params) => { const r = await fetchImpl(bscRpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: sig() }); return (await r.json()).result; };
    const receipt = await rpc('eth_getTransactionReceipt', [txid]);
    if (!receipt) return { state: 'notfound', note: 'The BNB Smart Chain does not know this transaction yet.' };
    if (receipt.status !== '0x1') return { state: 'failed', note: 'The transaction failed on the network.' };
    const want = String(address).toLowerCase().replace(/^0x/, '');
    let total = 0n;
    for (const log of receipt.logs || []) {
      const topics = (log.topics || []).map((t) => String(t).replace(/^0x/, '').toLowerCase());
      if (topics[0] !== TRANSFER_TOPIC || topics.length < 3) continue;
      if (String(log.address || '').toLowerCase() !== String(contract).toLowerCase()) continue;
      if (topics[2].slice(-40) !== want) continue;
      total += BigInt(log.data && log.data !== '0x' ? log.data : '0x0');
    }
    if (total === 0n) return { state: 'wrong', note: 'This transaction did not send this token to our address.' };
    const head = parseInt(await rpc('eth_blockNumber', []), 16);
    const confirmations = Math.max(0, head - parseInt(receipt.blockNumber, 16) + 1);
    return { state: 'ok', amount: toUnits(total, decimals), confirmations };
  }

  async function btc({ txid, address }) {
    const r = await fetchImpl(`${btcBase}/tx/${encodeURIComponent(txid)}`, { signal: sig() });
    if (r.status === 404) return { state: 'notfound', note: 'The Bitcoin network does not know this transaction yet.' };
    const tx = await r.json().catch(() => null);
    if (!tx || !Array.isArray(tx.vout)) return { state: 'notfound', note: 'The Bitcoin explorer did not answer clearly. Try again in a minute.' };
    const sats = tx.vout.filter((o) => o.scriptpubkey_address === address).reduce((a, o) => a + Number(o.value || 0), 0);
    if (!sats) return { state: 'wrong', note: 'This transaction did not pay our Bitcoin address.' };
    let confirmations = 0;
    if (tx.status && tx.status.confirmed && tx.status.block_height) {
      const tip = Number(await (await fetchImpl(`${btcBase}/blocks/tip/height`, { signal: sig() })).text());
      confirmations = Math.max(0, tip - tx.status.block_height + 1);
    }
    return { state: 'ok', amount: sats / 1e8, confirmations };
  }

  // The Bitcoin price in US dollars (mempool.space, then Binance as a fallback).
  async function btcPrice() {
    try { const r = await fetchImpl(`${btcBase}/v1/prices`, { signal: sig() }); const d = await r.json(); if (d && d.USD > 0) return Number(d.USD); } catch (_) { /* try the next one */ }
    const r = await fetchImpl('https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT', { signal: sig() });
    const d = await r.json();
    return Number(d.price);
  }
  return { tron, bsc, btc, btcPrice };
}

// Reads a transaction for one asset and decides what to do with a payment. `payment` has asset, address, cryptoAmount.
// Returns { outcome: 'paid' | 'confirming' | 'rejected' | 'notfound', note, confirmations }.
async function checkPayment({ payment, readers, confirmations = DEFAULT_CONFIRMATIONS }) {
  const a = ASSETS[payment.asset];
  if (!a) return { outcome: 'rejected', note: 'Unknown coin.' };
  const txid = a.chain === 'tron' ? String(payment.txid).replace(/^0x/, '') : String(payment.txid);
  let r;
  try { r = await readers[a.chain]({ txid, address: payment.address, contract: a.contract, decimals: a.decimals }); }
  catch (e) { return { outcome: 'notfound', note: 'Could not reach the network just now. We will try again.' }; }
  if (r.state === 'notfound') return { outcome: 'notfound', note: r.note };
  if (r.state === 'failed' || r.state === 'wrong') return { outcome: 'rejected', note: r.note };
  if (!amountMatches(payment.asset, r.amount, Number(payment.cryptoAmount))) {
    return { outcome: 'rejected', note: `The amount in this transaction (${formatAmount(payment.asset, r.amount)} ${a.coin}) is not the amount asked for (${formatAmount(payment.asset, Number(payment.cryptoAmount))} ${a.coin}). Contact support with this transaction ID.`, confirmations: r.confirmations };
  }
  const need = confirmations[a.chain] || DEFAULT_CONFIRMATIONS[a.chain];
  if (r.confirmations < need) return { outcome: 'confirming', note: `Waiting for confirmations: ${r.confirmations} of ${need}.`, confirmations: r.confirmations };
  return { outcome: 'paid', note: 'Confirmed on the network.', confirmations: r.confirmations };
}

// A transaction ID as people paste it: trimmed, the right shape for the chain.
function cleanTxid(chain, raw) {
  const t = String(raw || '').trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(t)) return null;
  return chain === 'bsc' ? '0x' + t.toLowerCase() : t.toLowerCase();
}

module.exports = { ASSETS, assetKey, DEFAULT_CONFIRMATIONS, QUOTE_MINUTES, TRANSFER_TOPIC, validAddress, tronAddressHex, isEvmAddress, isBtcAddress, uniqueAmount, formatAmount, amountMatches, toUnits, makeReaders, checkPayment, cleanTxid };
