'use strict';
// Lucky wheel in Ship: a spin is EARNED (one per successful recharge; optionally one per product bought and one free per day), each spin can be granted once and spent
// once, and the amount paid is always one of the ten sections the member sees on the wheel. The recharge used here is a USDT one confirmed by a fake TronGrid.
const http = require('http'), harness = require('./test-helpers/harness'), bankpay = require('./bankpay');
const BP_KEY = 'k-test-key-123', BP_MEM = '10001'; let bpOrders = [];
const fakeBp = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { const f = Object.fromEntries(new URLSearchParams(b)); res.setHeader('content-type', 'application/json'); if (req.url.startsWith('/Pay-payment.aspx')) { bpOrders.push(f); return res.end(JSON.stringify({ returncode: 200, payurl: 'https://pay.example/p/' + f.pay_orderid, transaction_id: 'T' + bpOrders.length })); } res.end(JSON.stringify({ returncode: '99' })); }); });
const WALLET = 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7', OTHER = 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL', CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const chain = new Map();
const fake = http.createServer((req, res) => { const m = req.url.match(/^\/v1\/transactions\/([a-f0-9]+)\/events/); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: m ? chain.get(m[1]) || [] : [] })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let txn = 100;
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); await new Promise(r => fakeBp.listen(0, '127.0.0.1', r));
  const h = await harness.start({ env: { BANKPAY_MEMBER_ID: BP_MEM, BANKPAY_KEY: BP_KEY, BANKPAY_BASE: 'http://127.0.0.1:' + fakeBp.address().port, TRONGRID_API_KEY: 'tg-test-key', TRONGRID_BASE: 'http://127.0.0.1:' + fake.address().port } });
  const JJ = async (...a) => (await h.J(...a)).j;
  let fail = 0; const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fail++; console.log('FAIL ' + m); } };
  const bal = async t => (await JJ('GET', '/account', null, t)).account.walletBalance;
  const status = t => JJ('GET', '/wheel/status', null, t);
  const signup = async (phone, ref) => { const cap = await JJ('GET', '/auth/captcha'); const su = await JJ('POST', '/auth/signup', { phone, password: 'secret12', captchaId: cap.id, captchaCode: '0000' }); let rg = null; for (let k = 0; k < 8; k++) { rg = await JJ('POST', '/register', ref ? { referralCode: ref } : {}, su.token); if (rg && rg.status === 'success') break; await sleep(400); } if (!rg || rg.status !== 'success') throw new Error('register failed: ' + JSON.stringify(rg)); return su.token; };
  // a recharge that really credits: ask for the exact amount, "pay" it on the fake chain, submit the hash
  const recharge = async t => {
    await sleep(2100); const i = await JJ('POST', '/deposit/usdt/intent', { amountUsdt: 5 }, t);
    const id = ++txn, tx = id.toString(16).padStart(64, '0');
    chain.set(tx, [{ event_name: 'Transfer', contract_address: CONTRACT, block_timestamp: Date.now() + 1000, result: { to: WALLET, from: '0x' + id.toString(16).padStart(40, '0') /* a different sender each time: one wallet sending for two accounts in a referral line is a link (test-ship-link-guard.js) */, value: String(Math.round(parseFloat(i.exactAmount) * 1e6)) } }]);
    await sleep(7100); const r = await JJ('POST', '/deposit/usdt/submit', { intentId: i.intentId, txid: tx }, t); return r;
  };
  try {
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, welcomeBonus: 0, signupCaptcha: false, usdtEnabled: true, usdtWalletAddress: WALLET, usdtRate: 3700, wheelPerDeposit: true } });
    const a = await signup('256771130001');
    let s = await status(a);
    ok(s.status === 'success' && s.enabled && s.totalSpins === 0 && s.slices.length === 10, 'a new member has no spins and sees ten sections');
    let r = await JJ('POST', '/wheel/spin', {}, a); ok(r.status === 'error' && (await bal(a)) === 0, 'spinning with no spin left is refused and pays nothing');
    ok((await fetch(h.base + '/wheel/status')).status === 401, 'the wheel needs a signed-in member');
    // a BankPay recharge whose signed notice arrives again and again (BankPay retries; so do our own order checks): still ONE spin
    const bp = await signup('256771130007');
    const od = await JJ('POST', '/deposit/bankpay', { amount: 50000 }, bp); ok(od.status === 'success', 'a BankPay order is made');
    const notice = () => { const nn = { memId: BP_MEM, orderNo: bpOrders[0].pay_orderid, transId: 'T1', payAmount: '50000.00', datetime: '2026-01-01 10:00:00', code: '1' }; nn.sign = bankpay.sign(nn, BP_KEY); return fetch(h.base + '/bankpay/notify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(nn).toString() }); };
    await notice(); await Promise.all([notice(), notice(), notice()]); await notice();
    ok((await bal(bp)) === 50000, 'the BankPay recharge is credited once');
    ok((await status(bp)).totalSpins === 1, 'five copies of the same notice grant exactly one spin');
    // one spin per successful recharge
    const dep = await recharge(a); ok(dep.state === 'matched', 'a recharge is credited');
    const after = await bal(a); s = await status(a);
    ok(s.totalSpins === 1, 'the recharge gave exactly one spin');
    await h.A('/admin/deposit/force-credit', { depositId: dep.depositId }); await JJ('POST', '/deposit/usdt/status', { depositId: dep.depositId }, a);
    ok((await status(a)).totalSpins === 1 && (await bal(a)) === after, 'a repeated credit (force-credit, poll) never grants a second spin or money');
    // the spin pays one of the ten shown amounts, once, and leaves a history row
    r = await JJ('POST', '/wheel/spin', {}, a);
    ok(r.status === 'success' && r.slices.length === 10 && r.slices[r.index] === r.reward, 'the wheel lands on one of its own sections: ' + r.reward);
    ok((await bal(a)) === after + r.reward && r.walletBalance === after + r.reward, '... and that exact amount is paid');
    ok(r.totalSpins === 0, '... the spin is used up');
    const hist = await JJ('GET', '/transactions', null, a); ok((hist.transactions || []).some(t => t.type === 'wheel' && t.amount === r.reward), 'the prize shows in the history');
    r = await JJ('POST', '/wheel/spin', {}, a); ok(r.status === 'error', 'a second spin on the same recharge is refused');
    // five taps at once on one spin
    const b = await signup('256771130002'); await recharge(b);
    const before = await bal(b);
    const taps = await Promise.all([1, 2, 3, 4, 5].map(() => JJ('POST', '/wheel/spin', {}, b)));
    const wins = taps.filter(x => x.status === 'success');
    ok(wins.length === 1, 'five taps at once spend the one spin once (' + wins.length + ')');
    ok((await bal(b)) === before + wins[0].reward, '... and pay once');
    // the owner's own ten sections: the draw uses the same figures
    let u = await h.A('/admin/settings/update', { settings: { wheelSlices: [{ reward: 1, weight: 1 }] } }); ok(u.status === 'error', 'a wheel that does not have ten sections is refused');
    u = await h.A('/admin/settings/update', { settings: { wheelSlices: Array.from({ length: 10 }, (_, i) => ({ reward: i === 4 ? 777 : 0, weight: i === 4 ? 1 : 0 })) } });
    ok(u.status === 'success', 'the admin saves ten own sections');
    const c = await signup('256771130003'); await recharge(c); const b3 = await bal(c);
    s = await status(c); ok(s.slices[4] === 777, 'the member sees the owner\'s sections');
    r = await JJ('POST', '/wheel/spin', {}, c); ok(r.reward === 777 && r.index === 4 && (await bal(c)) === b3 + 777, 'it lands on and pays the only section with a chance');
    const adm = await (await fetch(h.base + '/admin/wheel', { headers: { authorization: 'Bearer ' + h.key } })).json();
    ok(adm.status === 'success' && adm.custom === true && adm.slices.length === 10 && adm.defaults.length === 10, 'the admin sees the sections and the built-in ones');
    // a "try again" section pays nothing and still uses the spin
    await h.A('/admin/settings/update', { settings: { wheelSlices: Array.from({ length: 10 }, (_, i) => ({ reward: 0, weight: 1 })) } });
    const d = await signup('256771130004'); await recharge(d); const b4 = await bal(d);
    r = await JJ('POST', '/wheel/spin', {}, d); ok(r.status === 'success' && r.reward === 0 && (await bal(d)) === b4 && r.totalSpins === 0, 'a "try again" section pays nothing and uses the spin');
    await h.A('/admin/settings/update', { settings: { wheelSlices: null } });
    ok((await status(d)).slices.join() === '1,2,5,7,10,15,20,25,30,50', 'clearing the sections brings back the built-in ones');
    // the owner's two default ways to earn a spin: a FIRST package purchase, and a friend's FIRST recharge
    await h.A('/admin/settings/update', { settings: { wheelPerDeposit: false, wheelPerPurchase: false, wheelDailyFree: false, wheelFirstPurchase: true, wheelInviteRecharge: true, minDeposit: 10000 } });
    await h.A('/admin/products/save', { products: [{ key: 'p1', name: 'Box', price: 5000, cycle: 8, multiplier: 3, buyLimit: 5, order: 0 }] });
    const inviter = await signup('256771130010'); const code = (await JJ('GET', '/account', null, inviter)).account.referralCode;
    ok(!!code, 'the inviter has a member code');
    ok((await status(inviter)).totalSpins === 0, 'a plain recharge no longer gives a spin by default');
    await recharge(inviter); ok((await status(inviter)).totalSpins === 0, '... (own recharge, wheelPerDeposit off)');
    const buy1 = await JJ('POST', '/invest/create', { tierKey: 'p1', expectedPrice: 5000 }, inviter); ok(buy1.status === 'success', 'the inviter buys a package');
    ok((await status(inviter)).totalSpins === 1, 'the FIRST package purchase gives one spin');
    const buy2 = await JJ('POST', '/invest/create', { tierKey: 'p1', expectedPrice: 5000 }, inviter);
    ok(buy2.status === 'success' && (await status(inviter)).totalSpins === 1, 'a second purchase gives no more (per-purchase is off)');
    const friend = await signup('256771130011', code);
    ok((await status(inviter)).totalSpins === 1, 'a friend signing up gives no spin');
    await recharge(friend);
    ok((await status(inviter)).totalSpins === 2, 'the friend\'s first recharge gives the inviter one spin');
    ok((await status(friend)).totalSpins === 0, '... and the friend none');
    await recharge(friend);
    ok((await status(inviter)).totalSpins === 2, 'the friend recharging again gives the inviter nothing more');
    await h.A('/admin/settings/update', { settings: { wheelInviteRecharge: false } });
    const friend2 = await signup('256771130012', code); await recharge(friend2);
    ok((await status(inviter)).totalSpins === 2, 'with the friend-recharge spin switched off, a friend\'s first recharge gives the inviter nothing');
    await h.A('/admin/settings/update', { settings: { wheelInviteRecharge: true } });
    await h.A('/admin/settings/update', { settings: { wheelPerDeposit: true } });
    // a free spin every day, and a spin for every product bought
    const e = await signup('256771130005'); ok((await status(e)).totalSpins === 0, 'no free daily spin while it is off');
    await h.A('/admin/settings/update', { settings: { wheelDailyFree: true, wheelPerPurchase: true } });
    s = await status(e); ok(s.dailyAvailable === true && s.totalSpins === 1, 'with the daily spin on, the member has one');
    r = await JJ('POST', '/wheel/spin', {}, e); ok(r.status === 'success' && r.source === 'daily', 'the daily spin pays');
    r = await JJ('POST', '/wheel/spin', {}, e); ok(r.status === 'error', 'a second daily spin the same day is refused');
    const twice = await signup('256771130006'); const two = await Promise.all([1, 2, 3].map(() => JJ('POST', '/wheel/spin', {}, twice)));
    ok(two.filter(x => x.status === 'success').length === 1, 'three taps at once on the daily spin pay once');
    await h.A('/admin/products/save', { products: [{ key: 'p1', name: 'Box', price: 10000, cycle: 8, multiplier: 3, buyLimit: 3, order: 0 }] });
    await recharge(e); await JJ('POST', '/wheel/spin', {}, e);
    const inv = await JJ('POST', '/invest/create', { tierKey: 'p1', expectedPrice: 10000 }, e);
    ok(inv.status === 'success' && (await status(e)).totalSpins === 1, 'buying a product gives one spin when that is on: ' + (inv.message || ''));
    // banned members cannot spin; switching the wheel off hides it
    const users = await (await fetch(h.base + '/admin/users', { headers: { authorization: 'Bearer ' + h.key } })).json(); const row = (users.users || []).find(x => String(x.phone || '').endsWith('771130005'));
    ok(!!row, 'the member is found in the admin list');
    const bn = await h.A('/admin/ban', { userId: row.id, action: 'ban', reason: 'test' }); ok(bn.status === 'success', 'the admin bans the member: ' + (bn.message || ''));
    r = await JJ('POST', '/wheel/spin', {}, e); ok(r.status === 'error', 'a banned member cannot spin');
    await h.A('/admin/settings/update', { settings: { wheelEnabled: false } });
    const ps = (await (await fetch(h.base + '/public/settings')).json()).settings; ok(ps.wheel && ps.wheel.enabled === false, 'switching the wheel off tells the app to hide it');
    r = await JJ('POST', '/wheel/spin', {}, b); ok(r.status === 'error', 'and spins are refused while it is off');
  } catch (er) { fail++; console.log('FAIL exception ' + (er && er.stack || er)); }
  await h.stop(); fake.close(); fakeBp.close();
  console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
})();
