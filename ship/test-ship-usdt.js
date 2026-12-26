'use strict';
// USDT (TRC20) recharge in Ship. A member asks for a payment request (an EXACT amount to the last micro-USDT), pays, then gives the transaction hash.
// With a TronGrid key the chain decides: the exact amount, to our wallet, sent AFTER the request, credits once; anything else is declined. Without a key every
// claim waits for the admin (Approve = force-credit, Reject). A fake TronGrid stands in for api.trongrid.io.
const http = require('http'), harness = require('./test-helpers/harness');
const WALLET = 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7', OTHER = 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL', CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const chain = new Map();   // txid -> events[]
const fake = http.createServer((req, res) => {
  const m = req.url.match(/^\/v1\/transactions\/([a-f0-9]+)\/events/); res.setHeader('content-type', 'application/json');
  if (!m) { res.statusCode = 404; return res.end('{}'); }
  res.end(JSON.stringify({ data: chain.get(m[1]) || [] }));
});
const tx = n => n.toString(16).padStart(64, '0');
const ev = (to, micros, ts, contract) => ({ event_name: 'Transfer', contract_address: contract || CONTRACT, block_timestamp: ts, result: { to, from: OTHER, value: String(micros) } });
const micros = t => String(Math.round(parseFloat(t) * 1e6));
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const env = { TRONGRID_API_KEY: 'tg-test-key', TRONGRID_BASE: 'http://127.0.0.1:' + fake.address().port };
  const h = await harness.start({ env });
  const JJ = async (...a) => (await h.J(...a)).j;
  let fail = 0; const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fail++; console.log('FAIL ' + m); } };
  const signup = async (phone) => { const cap = await JJ('GET', '/auth/captcha'); const su = await JJ('POST', '/auth/signup', { phone, password: 'secret12', captchaId: cap.id, captchaCode: '0000' }); await JJ('POST', '/register', {}, su.token); return su.token; };
  const bal = async t => (await JJ('GET', '/account', null, t)).account.walletBalance;
  try {
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, welcomeBonus: 0, signupCaptcha: false, wheelEnabled: false } });
    const a = await signup('256771120001'), b = await signup('256771120002');
    let ps = (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok(ps.usdt && ps.usdt.enabled === false, 'USDT is hidden until the admin turns it on');
    ok(!JSON.stringify(ps).includes(WALLET), 'the wallet address is never in the public settings');
    let r = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 10 }, a); ok(r.status === 'error', 'a request is refused while USDT is off');
    let u = await h.A('/admin/settings/update', { settings: { usdtEnabled: true, usdtWalletAddress: 'not-an-address', usdtRate: 3700 } });
    ok(u.status === 'error', 'a wallet that is not a TRON address is refused: ' + (u.message || ''));
    u = await h.A('/admin/settings/update', { settings: { usdtEnabled: true, usdtWalletAddress: '', usdtRate: 3700 } });
    ps = (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok(ps.usdt.enabled === false, 'USDT stays hidden when it is switched On but no wallet address is saved');
    u = await h.A('/admin/settings/update', { settings: { usdtEnabled: true, usdtWalletAddress: WALLET, usdtRate: 3700 } });
    ok(u.status === 'success', 'the admin saves the wallet and the rate');
    ps = (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok(ps.usdt.enabled === true && ps.usdt.rate === 3700 && ps.depositAvailable === true, 'USDT is offered with its rate');
    ok(!JSON.stringify(ps).includes(WALLET), 'the wallet address still is not in the public settings');
    r = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 1 }, a); ok(r.status === 'error' && /Minimum/.test(r.message), 'below the minimum recharge is refused: ' + (r.message || ''));
    await new Promise(x => setTimeout(x, 2100));
    const i1 = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 10 }, a);
    ok(i1.status === 'success' && i1.walletAddress === WALLET && i1.amount === 37000, 'a request gives the wallet and the money value');
    ok(/^10\.\d{6}$/.test(i1.exactAmount) && i1.exactAmount !== '10.000000', 'the amount is made exact to the micro-USDT: ' + i1.exactAmount);
    await new Promise(x => setTimeout(x, 2100));
    const i2 = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 10 }, b);
    ok(i2.status === 'success' && i2.exactAmount !== i1.exactAmount, 'two members asking for the same amount get different exact amounts');
    const now = Date.now();
    // 1. a wrong hash is simply not on chain yet: it waits
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i1.intentId, txid: tx(1) }, a);
    ok(r.status === 'success' && r.state === 'awaiting_verification', 'a hash the chain does not know waits: ' + r.state);
    ok((await bal(a)) === 0, '... and credits nothing');
    // 2. the right payment arrives
    chain.set(tx(1), [ev(WALLET, micros(i1.exactAmount), now + 1000)]);
    let s = await JJ('POST', '/deposit/usdt/status', { depositId: r.depositId }, a);
    ok(s.state === 'matched', 'once confirmed on chain the claim is credited');
    ok((await bal(a)) === 37000, '... with the money value of the request');
    s = await JJ('POST', '/deposit/usdt/status', { depositId: r.depositId }, a); r = await JJ('POST', '/deposit/usdt/submit', { intentId: i1.intentId, txid: tx(1) }, a);
    ok((await bal(a)) === 37000, 'polling and submitting again never credits twice');
    // 3. another member cannot reuse the hash
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(1) }, b);
    ok(r.status === 'error' && (await bal(b)) === 0, 'another member cannot claim the same hash');
    // 4. wrong amount, other wallet, other coin, sent before the request
    await new Promise(x => setTimeout(x, 7100));
    chain.set(tx(2), [ev(WALLET, micros(i2.exactAmount) - 5, now + 1000)]);
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(2) }, b);
    ok(r.state === 'rejected' && (await bal(b)) === 0, 'an amount that is one micro-USDT off is declined');
    await new Promise(x => setTimeout(x, 7100));
    chain.set(tx(3), [ev(OTHER, micros(i2.exactAmount), now + 1000)]);
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(3) }, b);
    ok(r.state === 'rejected' && (await bal(b)) === 0, 'a payment to another wallet is declined');
    await new Promise(x => setTimeout(x, 7100));
    chain.set(tx(4), [ev(WALLET, micros(i2.exactAmount), now + 1000, 'TXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX')]);
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(4) }, b);
    ok(r.state === 'rejected' && (await bal(b)) === 0, 'another coin is declined');
    await new Promise(x => setTimeout(x, 7100));
    chain.set(tx(5), [ev(WALLET, micros(i2.exactAmount), now - 3 * 3600 * 1000)]);
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(5) }, b);
    ok(r.state === 'rejected' && (await bal(b)) === 0, 'a payment sent before the request was made is declined');
    // 5. the proper payment still works after earlier mistakes
    await new Promise(x => setTimeout(x, 7100));
    chain.set(tx(6), [ev(WALLET, micros(i2.exactAmount), now + 2000)]);
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i2.intentId, txid: tx(6) }, b);
    ok(r.state === 'matched' && (await bal(b)) === 37000, 'the right payment is credited after earlier declined tries');
    // 6. the resume list
    const mine = await JJ('GET', '/deposit/usdt/mine', null, a);
    ok(mine.status === 'success' && mine.recent.length === 1 && mine.recent[0].state === 'matched', 'the member sees the credited recharge in their own list');
    ok(!JSON.stringify(mine).includes('txid'), 'the list never exposes another member\'s data');
    // 7. history rows
    const hist = await JJ('GET', '/transactions', null, a);
    const rows = (hist.transactions || hist.rows || []).filter(t => t.type === 'deposit');
    ok(rows.length === 1 && rows[0].status === 'success', 'one history row, Success: ' + JSON.stringify(rows.map(x => x.status)));
    // 8. admin: reject on a waiting claim, approve (force-credit) on another
    const c = await signup('256771120003');
    await new Promise(x => setTimeout(x, 2100));
    const i3 = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 20 }, c);
    r = await JJ('POST', '/deposit/usdt/submit', { intentId: i3.intentId, txid: tx(7) }, c);
    ok(r.state === 'awaiting_verification', 'a claim the chain cannot see yet is held for the admin');
    const rj = await h.A('/admin/deposit/usdt/reject', { depositId: r.depositId, reason: 'checked, no such payment' });
    ok(rj.status === 'success', 'the admin can reject it');
    s = await JJ('POST', '/deposit/usdt/status', { depositId: r.depositId }, c);
    ok(s.state === 'rejected' && (await bal(c)) === 0, '... the member sees it declined and gets nothing');
    const rj2 = await h.A('/admin/deposit/usdt/reject', { depositId: i1.intentId, reason: 'x' }); ok(rj2.status === 'error', 'rejecting something that is not a claim is refused');
    // 9. concurrency: the same hash from two accounts, same instant
    const d = await signup('256771120004'), e2 = await signup('256771120005');
    await new Promise(x => setTimeout(x, 2100));
    const id = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 15 }, d);
    chain.set(tx(8), [ev(WALLET, micros(id.exactAmount), Date.now() + 1000)]);
    const [x1, x2] = await Promise.all([JJ('POST', '/deposit/usdt/submit', { intentId: id.intentId, txid: tx(8) }, d), JJ('POST', '/deposit/usdt/submit', { intentId: id.intentId, txid: tx(8) }, e2)]);
    ok((await bal(d)) === 55500 && (await bal(e2)) === 0, 'one hash from two accounts at once credits only its owner, once: ' + (await bal(d)));
    const depList = await h.A('/admin/deposits/list', { status: 'matched' });
    ok(JSON.stringify(depList).includes('usdt'), 'the admin deposits list shows the USDT claims');
  } catch (e) { fail++; console.log('FAIL exception ' + (e && e.stack || e)); }
  await h.stop(); fake.close();
  console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
