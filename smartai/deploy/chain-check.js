#!/usr/bin/env node
'use strict';
// LIVE check of the two blockchain readers with YOUR keys, no payment needed. It takes a real, recent USDT transfer from each chain and runs the very code the
// server uses on it (checkUsdtTransfer), then prints PASS or FAIL for each step. Nothing is credited, nothing is written, no key is printed.
//   cd /srv/smartai-src/smartai && node deploy/chain-check.js
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const SECRETS = process.env.SMARTAI_SECRETS_FILE || '/srv/smartai-secrets/secrets.local.js';
try { const s = require(SECRETS); for (const k of ['TRONGRID_API_KEY', 'BSC_RPC_URL']) if (s[k] && !process.env[k]) process.env[k] = s[k]; } catch (e) { console.log('(no secrets file read: ' + SECRETS + ')'); }
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// ── USDT (TRC20 and BEP20)'), b = src.indexOf('// The QR picture of a wallet address');
if (a < 0 || b < a) { console.log('FAIL cannot find the USDT code in server.js'); process.exit(1); }
const H = vm.runInNewContext(src.slice(a, b) + '\n({ checkUsdtTransfer, tronHexToBase58, bscCall, tronHeaders, CRYPTO_NETWORKS })',
  { process, crypto, Buffer, BigInt, Number, String, Object, Array, JSON, Promise, Date, Math, console, setTimeout, AbortSignal, db: null, fetch: (u, o) => fetch(u, o) });
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const keyed = { trc: !!process.env.TRONGRID_API_KEY, bsc: !!process.env.BSC_RPC_URL };
console.log('Keys found: TronGrid ' + (keyed.trc ? 'yes' : 'NO (public, slow)') + ', BSC node ' + (keyed.bsc ? 'yes' : 'NO (public node)') + '\n');
(async () => {
  // ── TRC20 ──
  try {
    const r = await fetch('https://api.trongrid.io/v1/contracts/TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t/events?event_name=Transfer&only_confirmed=true&limit=10', { headers: H.tronHeaders() });
    ok(r.ok, 'TronGrid answers' + (r.ok ? '' : ' (HTTP ' + r.status + ' - is the key right?)'));
    const j = r.ok ? await r.json() : { data: [] };
    const ev = (j.data || []).find(e => e.result && e.result.to && Number(e.result.value) >= 1e6);
    ok(!!ev, 'a real recent USDT transfer was found on Tron');
    if (ev) {
      const rawTo = String(ev.result.to), to = /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(rawTo) ? rawTo : H.tronHexToBase58('41' + rawTo.replace(/^0x/i, '').toLowerCase().slice(-40)), want = Number(ev.result.value) / 1e6;
      const res = await H.checkUsdtTransfer({ network: 'USDT TRC20', txId: ev.transaction_id, toAddress: to, expected: want });
      ok(res.state === 'verified', 'TRC20: that real transfer reads as VERIFIED (got ' + res.state + ')');
      ok(Math.abs((res.amount || 0) - want) < 0.000001, 'TRC20: the amount read is exactly right ($' + res.amount + ' vs $' + want + ')');
      ok(res.at > 0 && Math.abs(Date.now() - res.at) < 7 * 864e5, 'TRC20: the block time is read (' + (res.at ? new Date(res.at).toISOString() : 'missing') + ')');
      const other = await H.checkUsdtTransfer({ network: 'USDT TRC20', txId: ev.transaction_id, toAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', expected: 1 });
      ok(other.state === 'other', 'TRC20: the same transfer checked against a DIFFERENT address is refused (got ' + other.state + ')');
      const big = await H.checkUsdtTransfer({ network: 'USDT TRC20', txId: ev.transaction_id, toAddress: to, expected: want + 5 });
      ok(big.state === 'short', 'TRC20: an order bigger than what arrived reads as SHORT (got ' + big.state + ')');
    }
    const nf = await H.checkUsdtTransfer({ network: 'USDT TRC20', txId: crypto.randomBytes(32).toString('hex'), toAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', expected: 1 });
    ok(nf.state === 'pending', 'TRC20: a hash that does not exist reads as pending (got ' + nf.state + ')');
  } catch (e) { ok(false, 'TRC20 check crashed: ' + e.message); }
  // ── BEP20 ──
  try {
    const head = await H.bscCall('eth_blockNumber', []);
    ok(!!(head && head.result), 'the BSC node answers' + (keyed.bsc ? ' (your keyed node, or the public fallback if yours failed)' : ''));
    if (keyed.bsc) {
      const direct = await fetch(process.env.BSC_RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) }).then(x => x.json()).catch(() => null);
      ok(!!(direct && direct.result), 'YOUR BSC address itself works (not just the fallback)');
    }
    const latest = Number(BigInt(head.result));
    // Free node plans only allow a few blocks per log search (Alchemy: 10), so look in small windows, newest first, starting 60 blocks back (deep enough to be confirmed).
    let lg = null, lastErr = '';
    for (let w = 0; w < 12 && !lg; w++) {
      const to = latest - 60 - w * 10, from = to - 9;
      const rsp = await H.bscCall('eth_getLogs', [{ fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), address: '0x55d398326f99059ff775485246999027b3197955', topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'] }]);
      if (rsp && rsp.error) lastErr = String(rsp.error.message || JSON.stringify(rsp.error)).slice(0, 120);
      lg = ((rsp && rsp.result) || []).find(l => l.topics && l.topics.length >= 3 && BigInt(l.data) >= 10n ** 18n) || null;
    }
    if (!lg && lastErr) console.log('      (the node said: ' + lastErr + ')');
    ok(!!lg, 'a real recent USDT transfer was found on BNB Smart Chain');
    if (lg) {
      const to = '0x' + lg.topics[2].slice(-40), want = Number(BigInt(lg.data) / 10n ** 12n) / 1e6;
      const res = await H.checkUsdtTransfer({ network: 'USDT BEP20', txId: lg.transactionHash, toAddress: to, expected: want });
      ok(res.state === 'verified', 'BEP20: that real transfer reads as VERIFIED (got ' + res.state + ', ' + res.confirmations + ' confirmations)');
      ok(Math.abs((res.amount || 0) - want) < 0.000001, 'BEP20: the amount read is exactly right ($' + res.amount + ' vs $' + want + ')');
      ok(res.at > 0 && Math.abs(Date.now() - res.at) < 36e5, 'BEP20: the block time is read (' + (res.at ? new Date(res.at).toISOString() : 'missing') + ')');
      const other = await H.checkUsdtTransfer({ network: 'USDT BEP20', txId: lg.transactionHash, toAddress: '0x000000000000000000000000000000000000dEaD', expected: 1 });
      ok(other.state === 'other', 'BEP20: the same transfer checked against a DIFFERENT address is refused (got ' + other.state + ')');
    }
    const nf = await H.checkUsdtTransfer({ network: 'USDT BEP20', txId: '0x' + crypto.randomBytes(32).toString('hex'), toAddress: '0x000000000000000000000000000000000000dEaD', expected: 1 });
    ok(nf.state === 'pending', 'BEP20: a hash that does not exist reads as pending (got ' + nf.state + ')');
  } catch (e) { ok(false, 'BEP20 check crashed: ' + e.message); }
  console.log('\n' + (bad ? bad + ' step(s) FAILED. Send me the FAIL lines above (they hold no keys).' : 'ALL PASS: both chains are read correctly with your keys.'));
  process.exit(bad ? 1 : 0);
})();
