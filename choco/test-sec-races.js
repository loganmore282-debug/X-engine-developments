'use strict';
// MONEY RACES with REAL PARALLEL REQUESTS against the real server: the double tap, the scripted burst, and the replayed gateway reference. Each case
// asserts the WALLET LEDGER, not just the status codes: money in the wallet at the end = money at the start +/- exactly what one success moves.
//   purchase double tap  | withdrawal burst  | one gift code redeemed in parallel by one member and by many | daily check-in burst
//   a deposit credited in parallel by the admin and a replayed credit | the same login name signing up in parallel
const { harness } = require('./test-choco-lib');
const h = harness('sec-races');
const burst = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
(async () => { try {
  await h.start();
  for (const rk of ['ug']) await h.admin('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 1000, withdrawMultiple: 0, maxWithdraw: 1000000 } }, rk);
  const prods = (await h.call('GET', '/public/products?region=ug')).j.products; h.ok(prods.length > 0, 'products exist');
  const cheap = prods.filter(p => p.status === 'active' && p.price > 0).sort((a, b) => a.price - b.price)[0]; h.ok(cheap, 'an open product', prods.slice(0, 2));

  // ── 1. purchase double tap: wallet holds exactly ONE product's price (+ the welcome bonus the sign-up gives) ──
  const buyer = await h.signup(h.UG(1));
  const bal0 = await h.balance(buyer);
  await h.admin('POST', '/admin/deposit', { userId: buyer.uid, amount: Math.max(0, cheap.price - bal0) + 10 }, 'ug');
  const have = await h.balance(buyer); h.ok(have >= cheap.price && have < cheap.price * 2, 'wallet buys exactly one', [have, cheap.price]);
  const buys = await burst(10, () => h.post(buyer, '/invest/create', { tierKey: cheap.key }));
  h.eq(buys.filter(r => r.s === 200).length, 1, 'ten parallel purchases: exactly one succeeds (' + buys.map(r => r.s).join(',') + ')');
  h.eq(await h.balance(buyer), have - cheap.price, 'wallet debited once, never negative');
  h.eq((await h.get(buyer, '/investments')).j.investments.length, 1, 'one plan exists');

  // ── 2. withdrawal burst: balance for one withdrawal, ten at once ──
  const w = await h.signup(h.UG(2)); await h.admin('POST', '/admin/deposit', { userId: w.uid, amount: 50000 }, 'ug');
  await h.post(w, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: w.phone });
  const wBefore = await h.balance(w), amt = wBefore - 1500;   // leaves too little for a second one
  const wds = await burst(10, () => h.post(w, '/withdraw/request', { amount: amt, network: 'MTN Mobile Money', phone: w.phone }));
  const okW = wds.filter(r => r.s === 200);
  h.eq(okW.length, 1, 'ten parallel withdrawals: exactly one is accepted (' + wds.map(r => r.s + ':' + (r.j && r.j.code || '')).join(' ') + ')');
  const wAfter = await h.balance(w); h.ok(wAfter >= 0 && wAfter < wBefore && wBefore - wAfter <= amt + 1, 'wallet debited once (never below zero)', { wBefore, wAfter, amt });
  const wl = (await h.admin('POST', '/admin/withdrawals/list', {}, 'ug')).j.withdrawals.filter(x => x.userId === w.uid); h.eq(wl.length, 1, 'one withdrawal row');
  // the same request rejected twice in parallel refunds once
  const rejs = await burst(6, () => h.admin('POST', '/admin/withdraw/reject', { withdrawalId: wl[0].id, reason: 'test' }, 'ug'));
  h.eq(rejs.filter(r => r.s === 200 && r.j.status === 'success').length >= 1, true, 'a reject went through');
  h.eq(await h.balance(w), wBefore, 'rejected six times in parallel: refunded exactly once (back to the start balance)');

  // ── 3. gift code: one member x 8 parallel, and a 3-use code taken by 8 members ──
  const g = await h.signup(h.UG(3)); const gb = await h.balance(g);
  let r = await h.admin('POST', '/admin/promocodes/generate', { minReward: 1000, maxReward: 1000 }, 'ug'); h.ok(r.s === 200 && r.j.code, 'code made', r.j); const code1 = r.j.code;
  const red = await burst(8, () => h.post(g, '/redeem', { code: code1 }));
  h.eq(red.filter(x => x.s === 200).length, 1, 'one member, eight parallel redeems: paid once (' + red.map(x => x.s).join(',') + ')');
  h.eq(await h.balance(g), gb + 1000, 'wallet +1000 exactly once');
  r = await h.admin('POST', '/admin/promocodes/generate', { minReward: 500, maxReward: 500, maxUses: 3 }, 'ug'); const code3 = r.j.code;
  const crowd = []; for (let i = 0; i < 8; i++) crowd.push(await h.signup(h.UG(10 + i)));
  const bals = await Promise.all(crowd.map(m => h.balance(m)));
  const many = await Promise.all(crowd.map(m => h.post(m, '/redeem', { code: code3 })));
  h.eq(many.filter(x => x.s === 200).length, 3, 'a 3-use code taken by 8 members in parallel: exactly 3 are paid (' + many.map(x => x.s).join(',') + ')');
  const after = await Promise.all(crowd.map(m => h.balance(m)));
  h.eq(after.reduce((s, b, i) => s + (b - bals[i]), 0), 1500, 'total paid out is exactly 3 x 500');

  // ── 4. check-in burst ──
  const c = await h.signup(h.UG(30)); const cb = await h.balance(c);
  const ci = await burst(10, () => h.post(c, '/checkin', {}));
  h.eq(ci.filter(x => x.s === 200).length, 1, 'ten parallel check-ins: one pays (' + ci.map(x => x.s).join(',') + ')');
  const cAfter = await h.balance(c); h.ok(cAfter > cb && cAfter - cb <= 5000, 'one bonus only', [cb, cAfter]);

  // ── 5. a recharge credited in parallel by the admin screen and again after: wallet moves once ──
  const d = await h.signup(h.UG(31)); const db0 = await h.balance(d);
  await h.withDb(async st => { await h.addDeposit(st, 'dep-race-1', d.uid, 'ug', 20000); });
  const fc = await burst(8, () => h.admin('POST', '/admin/deposit/force-credit', { depositId: 'dep-race-1' }, 'ug'));
  h.ok(fc.every(x => x.s === 200 || x.s === 409), 'force-credit answers cleanly', fc.map(x => x.s));
  const dd = await h.balance(d); h.eq(dd - db0, 20000, 'eight parallel credits of one recharge: the wallet gets it once');
  await h.admin('POST', '/admin/deposit/force-credit', { depositId: 'dep-race-1' }, 'ug');
  h.eq((await h.balance(d)) - db0, 20000, 'a later replay credits nothing more');

  // ── 6. the same new number signing up 8 times at once: one account ──
  const su = await burst(8, () => h.call('POST', '/auth/signup', { phone: '256770555001', password: 'Same-number-pass-1' }));
  h.eq(su.filter(x => x.s === 200).length, 1, 'parallel sign-ups of one number: exactly one account (' + su.map(x => x.s).join(',') + ')');
  await h.finish('money races (real parallel requests)');
} catch (e) { await h.fail(e); } })();
