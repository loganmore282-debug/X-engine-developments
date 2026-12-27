'use strict';
// USDT on BNB Smart Chain (BEP20) in Ship. Same exact-amount request as TRC20 (N micro-USDT = N * 10^12 on chain, the token has 18 decimals), verified by reading the
// transaction receipt over JSON-RPC: it must have succeeded, be a Transfer of the real BSC-USD contract to our wallet for exactly the amount, be mined AFTER the request and be
// 12 blocks deep. No TronGrid key is set here: BEP20 must verify by itself, while a TRC20 claim must still wait for the admin. A fake BNB node stands in for the real one.
const http = require('http'), harness = require('./test-helpers/harness');
const BEP = '0x1111111111111111111111111111111111111111', OTHER = '0x2222222222222222222222222222222222222222', TRON = 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7';
const CONTRACT = '0x55d398326f99059ff775485246999027b3197955', TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const receipts = new Map(), blocks = new Map(); let head = 1000;
const hex = n => '0x' + BigInt(n).toString(16);
const pad = a => '0x' + '0'.repeat(24) + a.slice(2);
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const q = JSON.parse(b || '{}'); res.setHeader('content-type', 'application/json'); let result = null;
    if (q.method === 'eth_getTransactionReceipt') result = receipts.get(q.params[0]) || null;
    else if (q.method === 'eth_blockNumber') result = hex(head);
    else if (q.method === 'eth_getBlockByNumber') result = { timestamp: hex(blocks.get(q.params[0]) || 0) };
    res.end(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }));
  });
});
const h64 = n => '0x' + n.toString(16).padStart(64, '0');
const weiOf = exact => { const [i, f] = exact.split('.'); return BigInt(i + f) * 10n ** 12n; };   // "10.000417" micro-USDT -> wei
function pay(txid, { to = BEP, wei, contract = CONTRACT, status = '0x1', block = 980, ts = Math.floor(Date.now() / 1000) + 5 } = {}) {
  receipts.set(txid, { status, blockNumber: hex(block), logs: [{ address: contract, topics: [TOPIC, pad(OTHER), pad(to)], data: '0x' + wei.toString(16).padStart(64, '0') }] });
  blocks.set(hex(block), ts);
}
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const h = await harness.start({ env: { BSC_RPC_URL: 'http://127.0.0.1:' + fake.address().port } });
  const JJ = async (...a) => (await h.J(...a)).j;
  let fail = 0; const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fail++; console.log('FAIL ' + m); } };
  const signup = async phone => { const cap = await JJ('GET', '/auth/captcha'); const su = await JJ('POST', '/auth/signup', { phone, password: 'secret12', captchaId: cap.id, captchaCode: '0000' }); await JJ('POST', '/register', {}, su.token || su.tok || su.sessionToken); return su.token || su.tok || su.sessionToken; };
  const bal = async t => (await JJ('GET', '/account', null, t)).account.walletBalance;
  const wait = ms => new Promise(x => setTimeout(x, ms));
  const pub = async () => (await (await fetch(h.base + '/public/settings')).json()).settings;
  try {
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, welcomeBonus: 0, signupCaptcha: false, wheelEnabled: false, usdtRate: 3700, usdtEnabled: true } });
    ok((await pub()).usdt.enabled === false, 'USDT stays hidden with no wallet at all');
    let u = await h.A('/admin/settings/update', { settings: { usdtWalletAddressBep20: '0x123' } });
    ok(u.status === 'error', 'a BEP20 wallet that is not 0x + 40 hex digits is refused: ' + (u.message || ''));
    u = await h.A('/admin/settings/update', { settings: { usdtWalletAddressBep20: '0x' + '0'.repeat(40) } });
    ok(u.status === 'error', 'the zero address is refused');
    u = await h.A('/admin/settings/update', { settings: { usdtWalletAddressBep20: BEP.toUpperCase().replace('0X', '0x') } });
    ok(u.status === 'success', 'a valid BEP20 wallet is saved');
    let ps = await pub();
    ok(ps.usdt.enabled === true && ps.usdt.networks.length === 1 && ps.usdt.networks[0].key === 'BEP20', 'a BEP20 wallet alone is enough to offer USDT, with that one network');
    ok(!JSON.stringify(ps).toLowerCase().includes(BEP.slice(2)), 'the BEP20 wallet is never in the public settings');
    const a = await signup('256771130001'), b = await signup('256771130002'), c = await signup('256771130003');
    let r = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 10, network: 'TRC20' }, a);
    ok(r.status === 'error', 'TRC20 is refused while only a BEP20 wallet is saved: ' + (r.message || ''));
    await wait(2100);
    r = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 10, network: 'SOL' }, a); ok(r.status === 'error', 'an unknown network is refused');
    await wait(2100);
    const i1 = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 10, network: 'BEP20' }, a);
    ok(i1.status === 'success' && i1.network === 'BEP20' && i1.walletAddress === BEP && /BEP20/.test(i1.chain) && i1.amount === 37000, 'a BEP20 request gives the BEP20 wallet, the network and the money value');
    await wait(2100);
    const i2 = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 10 }, b);
    ok(i2.status === 'success' && i2.network === 'BEP20', 'with one network and none named, that network is used');
    const wei1 = weiOf(i1.exactAmount), tx = n => h64(BigInt(n) + 0xabc0000n);
    // 1. not on chain yet: waits
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i1.intentId, txid: tx(1) }, a);
    ok(r.status === 'success' && r.state === 'awaiting_verification', 'a hash the chain does not know waits: ' + r.state);
    ok((await bal(a)) === 0, '... and credits nothing');
    // 2. mined but too shallow: waits
    pay(tx(1), { wei: wei1, block: 995 });
    let s = await JJ('POST', '/deposit/usdt/status', { depositId: r.depositId }, a);
    ok(s.state === 'awaiting_verification' && (await bal(a)) === 0, 'a payment only 6 blocks deep is not credited yet');
    // 3. deep enough: credited, once
    pay(tx(1), { wei: wei1, block: 980 });
    s = await JJ('POST', '/deposit/usdt/status', { depositId: r.depositId }, a);
    ok(s.state === 'matched' && (await bal(a)) === 37000, 'at 12 confirmations the claim is credited with the money value');
    await JJ('POST', '/deposit/usdt/status', { depositId: r.depositId }, a); await JJ('POST', '/deposit/usdt/submit', { intentId: i1.intentId, txid: tx(1) }, a);
    ok((await bal(a)) === 37000, 'polling and submitting again never credits twice');
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(1) }, b);
    ok(r.status === 'error' && (await bal(b)) === 0, 'another member cannot claim the same hash');
    // 4. wrong things are declined
    const bad = async (n, opt, why) => { await wait(7100); pay(tx(n), opt); const x = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(n) }, b); ok(x.state === 'rejected' && (await bal(b)) === 0, why + ' is declined' + (x.message ? ' (' + x.message.slice(0, 60) + ')' : '')); };
    const wei2 = weiOf(i2.exactAmount);
    await bad(2, { wei: wei2 - 10n ** 12n }, 'an amount one micro-USDT off');
    await bad(3, { wei: wei2, to: OTHER }, 'a payment to another wallet');
    await bad(4, { wei: wei2, contract: '0x3333333333333333333333333333333333333333' }, 'another token');
    await bad(5, { wei: wei2, status: '0x0' }, 'a transaction that failed on chain');
    await bad(6, { wei: wei2, ts: Math.floor(Date.now() / 1000) - 3 * 3600 }, 'a payment sent before the request was made');
    // 5. the proper payment, pasted without the 0x, still works
    await wait(7100); pay(tx(7), { wei: wei2 });
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(7).slice(2).toUpperCase() }, b);
    ok(r.state === 'matched' && (await bal(b)) === 37000, 'the right payment is credited after earlier declined tries, even pasted without 0x and in capitals');
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: 'not-a-hash' }, b);
    ok(r.status === 'error', 'a BEP20 hash that is not 64 hex digits is refused');
    // 6. both wallets: a chooser, and TRC20 still waits for the admin without a TronGrid key
    u = await h.A('/admin/settings/update', { settings: { usdtWalletAddress: TRON } });
    ok(u.status === 'success' && (await pub()).usdt.networks.map(n => n.key).join() === 'TRC20,BEP20', 'with both wallets saved the app is told about both networks');
    await wait(2100);
    const t1 = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 20, network: 'TRC20' }, c);
    ok(t1.status === 'success' && t1.network === 'TRC20' && t1.walletAddress === TRON, 'a TRC20 request gets the TRON wallet');
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: t1.intentId, txid: 'a'.repeat(64) }, c);
    ok(r.state === 'awaiting_verification', 'a TRC20 claim with no TronGrid key waits for the admin, as before');
    await new Promise(x => setTimeout(x, 100));
    const mine = await JJ('GET', '/deposit/usdt/mine', null, a);
    ok(mine.networks.length === 2 && mine.recent[0].network === 'BEP20', 'the member list says which network each recharge used');
    const list = await h.A('/admin/deposits/list', { status: 'matched' });
    ok(JSON.stringify(list).includes('BEP20'), 'the admin deposits list shows the network of a claim');
  } catch (e) { fail++; console.log('FAIL exception ' + (e && e.stack || e)); }
  await h.stop(); fake.close();
  console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
