'use strict';
// POINTS + REDEEM (real server, both countries): earning (purchase, check-in, referral purchase, wheel), the ledger, exchange to cash (rate, minimum, step, daily cap),
// the redeem catalogue (cash and token rewards, stock, per-member limit), and that parallel / repeated requests credit ONCE.
const { harness } = require('./test-choco-lib'), h = harness('points');
const FRENCH = /[àâçéèêëîïôùûœ]|\b(vous|votre|pour|les|des|pas|avez|points échangés)\b/i;
(async () => { try {
  await h.start();
  const ug = await h.signup(h.UG(1), { fund: 2000000 }), ci = await h.signup(h.CI(1), { fund: 2000000 });
  // ── earning ──
  let r = await h.post(ug, '/checkin'); h.ok(r.s === 200 && r.j.points === 2, 'check-in pays the admin-set points', r.j);
  let a = await h.account(ug); h.eq(a.points, 2, 'points balance after check-in');
  r = await h.get(ug, '/public/products?region=ug'.replace('/public', '/public')); // member may call it too
  const prods = (await h.call('GET', '/public/products?region=ug')).j.products, p1 = prods[0];
  h.ok(p1.points === 15 && p1.cashback === 0 && p1.inviteBonus === 0 && p1.status === 'active' && p1.featured === false, 'a product carries the new fields with defaults', p1);
  r = await h.post(ug, '/invest/create', { tierKey: p1.key }); h.ok(r.s === 200, 'buy', r.j);
  await h.sleep(400);
  a = await h.account(ug); h.eq(a.points, 17, 'the product points (15,000 = 15) and 2 for the check-in added');
  r = await h.get(ug, '/points/ledger'); h.eq(r.j.entries.map(e => [e.type, e.delta]).sort().join('|'), [['checkin', 2], ['purchase', 15]].sort().join('|'), 'ledger shows both');
  // a product with its OWN points and the referral points
  r = await h.admin('POST', '/admin/products/save', { products: [Object.assign({}, p1, { points: 40 })] }, 'ug'); h.ok(r.s === 200, 'product saved with points 40', r.j);
  const inv = await h.signup(h.UG(2), { fund: 2000000, ref: ug.refCode });
  r = await h.post(inv, '/invest/create', { tierKey: p1.key }); h.ok(r.s === 200, 'invited member buys', r.j);
  await h.sleep(500);
  h.eq((await h.account(inv)).points, 40, 'buyer gets the product points (40, not the built-in 15)');
  h.eq((await h.account(ug)).points, 17 + 5, 'the inviter gets the points-per-referral-purchase (5)');
  r = await h.post(inv, '/invest/create', { tierKey: p1.key }); await h.sleep(400);
  h.eq((await h.account(ug)).points, 17 + 5 + 5, 'every purchase of the referral pays the inviter points again');
  // points off => nothing earned
  await h.cfg(ug, 'ug', 'points', Object.assign((await h.fullConfig('ug')).points, { enabled: false }));
  const before = (await h.account(ug)).points; r = await h.post(ug, '/invest/create', { tierKey: p1.key }); await h.sleep(400);
  h.eq((await h.account(ug)).points, before, 'no points while the feature is off');
  r = await h.post(ug, '/points/exchange', { points: 100 }); h.ok(r.s === 400 && r.j.code === 'POINTS_OFF', 'exchange refused while off', r.j);
  await h.cfg(ug, 'ug', 'points', Object.assign((await h.fullConfig('ug')).points, { enabled: true }));

  // ── exchange ──
  const rich = await h.signup(h.UG(3), { fund: 100000 });
  await h.admin('POST', '/admin/points/adjust', { userId: rich.uid, delta: 5000 }, 'ug');
  h.eq((await h.account(rich)).points, 5000, 'admin added points');
  r = await h.get(rich, '/points'); h.eq([r.j.exchange.pointsPer, r.j.exchange.cashPer, r.j.exchange.minPoints, r.j.exchange.dailyCapPoints], [10, 1000, 10, 5000], 'default rate: 10 points = UGX 1,000');
  r = await h.post(rich, '/points/exchange', { points: 5 }); h.ok(r.s === 400 && r.j.code === 'BELOW_MIN', 'below the minimum', r.j);
  r = await h.post(rich, '/points/exchange', { points: 155 }); h.ok(r.s === 400 && r.j.code === 'NOT_MULTIPLE', 'not a multiple of the step', r.j);
  r = await h.post(rich, '/points/exchange', { points: 'abc' }); h.ok(r.s === 400 && r.j.code === 'INVALID_AMOUNT', 'garbage amount', r.j);
  r = await h.post(rich, '/points/exchange', { points: 9000 }); h.ok(r.s === 400 && r.j.code === 'INSUFFICIENT_POINTS', 'more than owned', r.j);
  const w0 = await h.balance(rich);
  r = await h.post(rich, '/points/exchange', { points: 300, requestId: 'exchange-req-0001' }); h.ok(r.s === 200 && r.j.cash === 30000 && r.j.points === 4700 && r.j.balance === w0 + 30000, 'exchange 300 points -> UGX 30,000', r.j);
  const again = await h.post(rich, '/points/exchange', { points: 300, requestId: 'exchange-req-0001' }); h.ok(again.s === 200 && again.j.replay === true && again.j.points === 4700, 'same request id replays, no second exchange', again.j);
  h.eq(await h.balance(rich), w0 + 30000, 'wallet credited once');
  // parallel: ten taps with DIFFERENT ids on points that cover only three of them
  const poor = await h.signup(h.UG(4), {}); await h.admin('POST', '/admin/points/adjust', { userId: poor.uid, delta: 300 }, 'ug'); const wp = await h.balance(poor);
  const res = await Promise.all(Array.from({ length: 10 }, () => h.post(poor, '/points/exchange', { points: 100 })));
  h.eq(res.filter(x => x.s === 200).length, 3, 'exactly three of ten parallel exchanges succeed'); h.eq((await h.account(poor)).points, 0, 'points never go negative');
  h.eq(await h.balance(poor), wp + 30000, 'cash credited exactly three times');
  // same request id in parallel: one credit
  const p5 = await h.signup(h.UG(5), {}); await h.admin('POST', '/admin/points/adjust', { userId: p5.uid, delta: 1000 }, 'ug'); const w5 = await h.balance(p5);
  const same = await Promise.all(Array.from({ length: 8 }, () => h.post(p5, '/points/exchange', { points: 200, requestId: 'same-tap-request-1' })));
  h.ok(same.every(x => x.s === 200), 'all eight answers are success (replays)'); h.eq(await h.balance(p5), w5 + 20000, 'ONE credit for eight identical requests'); h.eq((await h.account(p5)).points, 800, 'ONE debit');
  // daily cap: cap 5000 points a day. rich spent 300 above; 5000 more would pass the cap
  await h.admin('POST', '/admin/points/adjust', { userId: rich.uid, delta: 20000 }, 'ug');
  r = await h.post(rich, '/points/exchange', { points: 4700 }); h.ok(r.s === 200, 'up to the cap is fine', r.j);
  r = await h.post(rich, '/points/exchange', { points: 100 }); h.ok(r.s === 400 && r.j.code === 'DAILY_CAP', 'over the daily cap', r.j);
  r = await h.get(rich, '/points'); h.eq([r.j.exchange.exchangedToday, r.j.exchange.remainingToday], [5000, 0], 'cap counters');
  await h.setNow(new Date(Date.now() + 86400000 * 1).toISOString()); // tomorrow
  r = await h.post(rich, '/points/exchange', { points: 100 }); h.ok(r.s === 200, 'the cap resets at the next local midnight', r.j);

  // ── redeem catalogue ──
  r = await h.admin('POST', '/admin/redeem/save', { name: 'UGX 5,000 voucher', kind: 'cash', pointsCost: 500, cashReward: 5000, stock: 2, perMemberLimit: 1 }, 'ug'); h.ok(r.s === 200, 'cash reward saved', r.j); const cashId = r.j.id;
  r = await h.admin('POST', '/admin/redeem/save', { name: 'Two lucky draw tokens', kind: 'tokens', pointsCost: 200, tokenReward: 2, stock: '', perMemberLimit: 0 }, 'ug'); h.ok(r.s === 200, 'token reward saved', r.j); const tokId = r.j.id;
  r = await h.admin('POST', '/admin/redeem/save', { name: 'Only for Cote d Ivoire', kind: 'cash', pointsCost: 100, cashReward: 100 }, 'ci'); h.ok(r.s === 200, 'CI item saved', r.j);
  r = await h.admin('POST', '/admin/redeem/save', { name: 'bad', kind: 'cash', pointsCost: 0, cashReward: 5 }, 'ug'); h.ok(r.s === 400, 'cost 0 refused', r.j);
  r = await h.get(rich, '/points/redeem/items'); h.ok(r.j && r.j.items, 'rich items answer', [r.s, r.j]); h.eq(r.j.items.map(i => i.name).sort(), ['Two lucky draw tokens', 'UGX 5,000 voucher'], 'the Uganda member sees only Uganda items');
  r = await h.get(ci, '/points/redeem/items'); h.ok(r.j && r.j.items, 'ci items answer', [r.s, r.j]); h.eq(r.j.items.map(i => i.name), ['Only for Cote d Ivoire'], 'the Cote d Ivoire member sees only its own');
  const m1 = await h.signup(h.UG(6), {}), m2 = await h.signup(h.UG(7), {}), m3 = await h.signup(h.UG(8), {});
  for (const m of [m1, m2, m3]) await h.admin('POST', '/admin/points/adjust', { userId: m.uid, delta: 1000 }, 'ug');
  const wr = await h.balance(m1);
  r = await h.post(m1, '/points/redeem', { itemId: cashId, requestId: 'redeem-req-0001' }); h.ok(r.s === 200 && r.j.balance === wr + 5000 && r.j.points === 500, 'cash reward redeemed', r.j);
  r = await h.post(m1, '/points/redeem', { itemId: cashId, requestId: 'redeem-req-0001' }); h.ok(r.s === 200 && r.j.replay === true && r.j.points === 500, 'replay does not pay again', r.j);
  r = await h.post(m1, '/points/redeem', { itemId: cashId }); h.ok(r.s === 400 && r.j.code === 'LIMIT_REACHED', 'per-member limit 1', r.j);
  // stock 2: m1 took one; m2 and m3 race for the last unit
  const race = await Promise.all([h.post(m2, '/points/redeem', { itemId: cashId }), h.post(m3, '/points/redeem', { itemId: cashId })]);
  h.eq(race.filter(x => x.s === 200).length, 1, 'only one of two racing members gets the last unit'); h.ok(race.some(x => x.j.code === 'SOLD_OUT'), 'the other is told it is sold out', race.map(x => x.j));
  const items = (await h.get(m1, '/points/redeem/items')).j.items.find(i => i.id === cashId); h.eq([items.stock, items.canRedeem], [0, false], 'stock is now 0');
  // parallel redeem of an unlimited-stock item with limit 0 by one member with points for 3 of 6
  const t1 = await h.signup(h.UG(9), {}); await h.admin('POST', '/admin/points/adjust', { userId: t1.uid, delta: 600 }, 'ug');
  const tr = await Promise.all(Array.from({ length: 6 }, () => h.post(t1, '/points/redeem', { itemId: tokId })));
  h.eq(tr.filter(x => x.s === 200).length, 3, 'three of six parallel token redemptions succeed'); h.eq((await h.account(t1)).points, 0, 'points spent exactly');
  h.eq((await h.account(t1)).wheelTokens, 6, 'six tokens granted (3 redemptions x 2)');
  // per-member limit under parallel taps
  r = await h.admin('POST', '/admin/redeem/save', { name: 'Limit 2', kind: 'cash', pointsCost: 10, cashReward: 10, perMemberLimit: 2 }, 'ug'); const limId = r.j.id;
  const l1 = await h.signup(h.UG(10), {}); await h.admin('POST', '/admin/points/adjust', { userId: l1.uid, delta: 1000 }, 'ug');
  const lr = await Promise.all(Array.from({ length: 6 }, () => h.post(l1, '/points/redeem', { itemId: limId })));
  h.eq(lr.filter(x => x.s === 200).length, 2, 'per-member limit 2 holds under 6 parallel taps'); h.eq((await h.account(l1)).points, 980, 'only two paid');
  r = await h.get(l1, '/points/redeem/history'); h.eq(r.j.redemptions.length, 2, 'history lists them');
  r = await h.post(m1, '/points/redeem', { itemId: 'nope' }); h.ok(r.s === 404 && r.j.code === 'NOT_FOUND', 'unknown item', r.j);
  r = await h.post(m1, '/points/redeem', { itemId: ci && (await h.admin('GET', '/admin/redeem/list', null, 'ci')).j.items[0].id }); h.ok(r.s === 404, "another country's item is not found", r.j);
  // ledger rows add up to the points balance
  for (const m of [rich, poor, p5, m1, t1, l1]) { const led = (await h.get(m, '/points/ledger?limit=100')).j.entries.reduce((s, e) => s + e.delta, 0); h.eq(led, (await h.account(m)).points, 'ledger sum equals the balance for ' + m.uid); }
  // wallet integrity: wallet movements match the transaction rows
  const txs = (await h.get(rich, '/transactions')).j.transactions; h.ok(txs.some(t => t.type === 'points_exchange' && t.amount === 30000), 'exchange has a transaction row', txs.map(t => t.type));

  // ── French in Cote d'Ivoire ──
  await h.admin('POST', '/admin/points/adjust', { userId: ci.uid, delta: 500 }, 'ci');
  r = await h.post(ci, '/points/exchange', { points: 5 }); h.ok(r.s === 400 && /^Le minimum à échanger/.test(r.j.message), 'refusal in French for Cote d Ivoire', r.j.message);
  r = await h.post(ci, '/points/exchange', { points: 100 }); h.ok(r.s === 200 && /points/.test(r.j.message) && FRENCH.test(r.j.message), 'success message in French', r.j.message);
  h.eq(r.j.cash, 1500, "Cote d'Ivoire has its own rate (10 points = FCFA 150, so 100 points = FCFA 1,500)");
  r = await h.post(ug, '/points/exchange', { points: 5 }); h.ok(/minimum to exchange/.test(r.j.message), 'English in Uganda', r.j.message);
  await h.finish('points');
} catch (e) { await h.fail(e); } })();
