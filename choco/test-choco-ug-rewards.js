'use strict';
// The owner's Uganda points shop is put in ONCE at the first start: rate 100 points = UGX 1,000, five rewards, product points = price / 1,000. The too-generous earlier rewards are hidden; what the owner chose or edits later stays.
process.env.CHOCO_OWNER_SEED = '1';
const { harness } = require('./test-choco-lib.js'); const h = harness('ugrewards');
const list = async () => (await h.admin('GET', '/admin/redeem/list', null, 'ug')).j.items;
const short = l => l.filter(i => i.active).map(i => [i.name, i.kind, i.pointsCost, i.cashReward || i.tokenReward, i.stock, i.perMemberLimit].join('|'));
const WANT = ['Cash Voucher UGX 1,100|cash|100|1100|100|2', 'Cash Voucher UGX 6,000|cash|500|6000|50|2', 'Cash Voucher UGX 12,500|cash|1000|12500|10|1', '1 Lucky Draw Token|tokens|350|1|200|5', '3 Lucky Draw Tokens|tokens|1000|3|100|2'];
(async () => {
  await h.start({ TZ: 'UTC' }); await h.sleep(800);
  h.eq(short(await list()), WANT, 'the five rewards are in the shop');
  let c = await h.fullConfig('ug'); const P = x => (x.config || x).points || x.points; h.eq([P(c).exchange.pointsPer, P(c).exchange.cashPer, P(c).exchange.minPoints, P(c).exchange.dailyCapPoints, P(c).exchange.enabled, P(c).perPurchase], [100, 1000, 100, 1000, true, 10], 'the exchange rate and the daily cap');
  h.eq(P(await h.fullConfig('ci')).exchange.cashPer, 100, 'Cote d\'Ivoire has its own rate (FCFA 100)'); h.eq((await h.admin('GET', '/admin/redeem/list', null, 'ci')).j.items.map(i => i.cashReward).filter(Boolean).sort((a, b) => a - b), [110, 600, 1250], 'and its own rewards');
  const prods = (await h.call('GET', '/public/products?region=ug')).j.products; h.ok(prods.length === 12 && prods.every(p => p.points === p.price / 1000), 'every product gives 1 point per UGX 1,000', prods.map(p => [p.price, p.points]));
  // the VIP levels, and the maximum withdrawal they add to
  const V = async rk => { const x = await h.fullConfig(rk); return (x.config || x).vip || x.vip; }; h.eq((await V('ug')).levels.map(l => [l.name, l.threshold, l.extraCommissionPct, l.extraWithdrawLimit, l.salaryEligible]), [['Bronze', 0, 0, 0, true], ['Silver', 250000, 1, 200000, true], ['Gold', 700000, 2, 500000, true], ['Platinum', 1500000, 3, 1000000, true], ['Diamond', 4000000, 5, 2000000, true]], 'the five VIP levels');
  h.eq((await V('ci')).levels[1].threshold, 25000, 'the other country keeps its own');
  // a real member earns and redeems
  const m = await h.signup(h.UG(1), { fund: 2000000 }); let r = await h.post(m, '/invest/create', { tierKey: 'product-5' }); h.ok(r.s === 200, 'buys the 150,000 product', r.j); await h.sleep(500);
  let it = (await h.get(m, '/points/redeem/items')).j; h.ok(it.points === 150 && it.items.length === 5, 'has 150 points and sees five rewards', it.points);
  const b0 = await h.balance(m); r = await h.post(m, '/points/redeem', { itemId: it.items[0].id, requestId: h.uniq() }); h.ok(r.s === 200 && await h.balance(m) === b0 + 1100, '100 points become UGX 1,100', r.j);
  // a database where the owner had typed some of it already
  await h.withDb(async st => {
    await st.collection('meta').deleteOne({ _id: 'ugRewards20261225' });
    for (const i of [1, 2, 3, 4, 5]) await st.collection('redeemItems').deleteOne({ _id: 'ug-reward-' + i });
    const base = { regionKey: 'ug', kind: 'cash', active: true, deleted: false, order: 1, stock: 100, perMemberLimit: 2, tokenReward: 0, createdAt: 1 };
    await st.collection('redeemItems').insertOne({ ...base, _id: 'old', name: 'Cash Voucher', pointsCost: 50, cashReward: 5500 });
    await st.collection('redeemItems').insertOne({ ...base, _id: 'typed', name: 'My voucher', pointsCost: 500, cashReward: 6000 });
    await st.collection('products').insertOne({ _id: 'ug__product-1', key: 'product-1', regionKey: 'ug', name: 'A', price: 15000, cycle: 365, expectedReturn: 1095000, points: 10, order: 1 });
    await st.collection('products').insertOne({ _id: 'ug__product-2', key: 'product-2', regionKey: 'ug', name: 'B', price: 30000, cycle: 365, expectedReturn: 2190000, points: 77, order: 2 });
  });
  await h.sleep(1000); let l = await list();
  h.ok(l.find(i => i.id === 'old').active === false, 'the too-generous 50 point voucher is hidden, not deleted'); h.eq(l.filter(i => i.active && i.pointsCost === 500).map(i => i.id), ['typed'], 'one the owner already typed is not doubled'); h.eq(l.filter(i => i.active).length, 5, 'five on show');
  const p2 = (await h.call('GET', '/public/products?region=ug')).j.products; h.eq([p2.find(p => p.key === 'product-1').points, p2.find(p => p.key === 'product-2').points], [15, 77], 'a product on the old 10 points follows its price; the owner\'s own 77 stays');
  // later edits survive a restart
  r = await h.admin('POST', '/admin/redeem/delete', { id: 'typed' }, 'ug'); h.ok(r.s === 200, 'the owner deletes one'); await h.admin('POST', '/admin/features/config', { section: 'vip', value: { metric: 'investment', levels: [{ name: 'Mine', threshold: 0, salaryEligible: true }] } }, 'ug'); await h.withDb(async () => {}); await h.sleep(800); h.eq((await V('ug')).levels.map(l => l.name), ['Mine'], 'VIP levels edited later stay after a restart');
  h.ok(!(await list()).some(i => i.pointsCost === 500), 'it does not come back after a restart');
  // a live copy that got the lowered extras (0/0/1/1/2) has 0/1/2/3/5 back, once; a figure typed since stays
  const mk = (name, threshold, extraCommissionPct, perks) => ({ name, threshold, extraCommissionPct, extraWithdrawLimit: 0, salaryEligible: true, perks });
  await h.withDb(async st => { await st.collection('settings').updateOne({ _id: 'main-ug' }, { $set: { vipCfg: { metric: 'investment', levels: [mk('Bronze', 0, 0, ['Mine']), mk('Silver', 250000, 0, []), mk('Gold', 700000, 1, ['Extra 1% on team commission']), mk('Platinum', 1500000, 4, ['Four']), mk('Diamond', 4000000, 2, ['Extra 2% on team commission'])] } } }); await st.collection('meta').deleteOne({ _id: 'ugVipRates20261226' }); await st.collection('meta').deleteOne({ _id: 'ugVipLines20261226' }); }); await h.sleep(1000);
  h.eq((await V('ug')).levels.map(l => [l.extraCommissionPct, (l.perks || []).join()]), [[0, 'Mine'], [1, ''], [2, ''], [4, 'Four'], [5, '']], 'the earlier commission extras are back; the lines that only repeated them are gone, typed ones stay');
  await h.finish('Uganda points shop');
})().catch(h.fail);
