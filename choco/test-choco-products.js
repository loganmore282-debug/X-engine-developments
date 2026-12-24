'use strict';
// PRODUCTS (new fields), SHOP filters, MY ORDERS, purchase perks: instant / delayed cashback to the buyer, invite bonus to the referrer, points, status
// (active / sold_out / coming_soon), validation, per-country values. The perks are paid ONCE even if the post-purchase step has to run again.
const { harness } = require('./test-choco-lib'), h = harness('products');
const FRENCH = /[àâçéèêëîïôùûœ]|\b(vous|produit|bientôt)\b/i;
const item = (o) => Object.assign({ name: 'Test ' + o.key, price: 100000, durationDays: 10, dailyProfit: 15000, image: '' }, o);
(async () => { try {
  await h.start();
  const ug = await h.signup(h.UG(1), { fund: 3000000 }), ci = await h.signup(h.CI(1), { fund: 3000000 });
  const save = (region, ps) => h.admin('POST', '/admin/products/save', { products: ps }, region);
  // ── validation ──
  let r = await save('ug', [item({ key: 'v1', cashback: -5 })]); h.ok(r.s === 400 && /Cashback/.test(r.j.message) && /Nothing was saved/.test(r.j.message), 'negative cashback refused', r.j);
  r = await save('ug', [item({ key: 'v2', status: 'maybe' })]); h.ok(r.s === 400 && /Status/.test(r.j.message), 'unknown status refused', r.j);
  r = await save('ug', [item({ key: 'v3', points: 'lots' })]); h.eq(r.s, 400, 'text as points refused');
  r = await save('ug', [item({ key: 'v4', inviteBonus: 1e15 })]); h.eq(r.s, 400, 'absurd invite bonus refused');
  r = await save('ug', [item({ key: 'v5', durationDays: 0 })]); h.eq(r.s, 400, 'zero duration refused');
  h.eq((await h.call('GET', '/public/products?region=ug')).j.products.filter(p => /^v\d$/.test(p.key)).length, 0, 'none of the refused products was stored');
  // ── fields ──
  r = await save('ug', [item({ key: 'plain', name: 'Plain', price: 100000, durationDays: 10, dailyProfit: 15000 }),
    item({ key: 'perk', name: 'Perk', price: 200000, durationDays: 20, totalReturn: 800000, cashback: 7000, cashbackDelayMinutes: 0, inviteBonus: 4000, points: 55, featured: true, status: 'active', image: '' }),
    item({ key: 'late', name: 'Late', price: 150000, cashback: 3000, cashbackDelayMinutes: 90, featured: true }),
    item({ key: 'soldout', name: 'Gone', status: 'sold_out', featured: true }), item({ key: 'soon', name: 'Soon', status: 'coming_soon' })]);
  h.ok(r.s === 200, 'saved', r.j);
  const pub = async (rk, q) => (await h.call('GET', '/public/products?region=' + rk + (q || ''))).j.products, by = (l, k) => l.find(p => p.key === k);
  let all = await pub('ug');
  const plain = by(all, 'plain'), perk = by(all, 'perk');
  h.ok(plain.totalReturn === 150000 && plain.dailyProfit === 15000 && plain.durationDays === 10 && plain.expectedReturn === 150000 && plain.cycle === 10, 'dailyProfit x durationDays gives the total return (old names kept)', plain);
  h.ok(perk.totalReturn === 800000 && perk.dailyProfit === 40000 && perk.durationDays === 20 && perk.cashback === 7000 && perk.inviteBonus === 4000 && perk.points === 55 && perk.featured === true && perk.status === 'active' && perk.isOpen === true, 'all new fields come back', perk);
  h.ok(by(all, 'soldout').status === 'sold_out' && by(all, 'soldout').isOpen === false && by(all, 'soon').status === 'coming_soon' && by(all, 'soon').isOpen === false, 'status and open flag', [by(all, 'soldout'), by(all, 'soon')]);
  h.eq(plain.points, 10, 'a product with no points of its own gets the country default (10)');
  // ── shop filters ──
  h.eq((await pub('ug', '&filter=featured')).map(p => p.key).sort(), ['late', 'perk', 'soldout'], 'featured filter (a sold out featured product is still listed)');
  const act = (await pub('ug', '&filter=active')).map(p => p.key); h.ok(act.includes('plain') && act.includes('perk') && !act.includes('soldout') && !act.includes('soon'), 'active filter hides sold out and coming soon', act);
  h.eq((await pub('ug', '&filter=all')).length, all.length, 'all');
  h.eq((await pub('ug', '&key=perk')).map(p => p.key), ['perk'], 'one product by key');
  h.eq((await pub('ci')).filter(p => ['perk', 'late', 'soon'].includes(p.key)).length, 0, "the other country's shop does not show these");
  // ── refusals ──
  r = await h.post(ug, '/invest/create', { tierKey: 'soldout' }); h.ok(r.s === 400 && r.j.code === 'SOLD_OUT' && /sold out/.test(r.j.message), 'sold out product cannot be bought', r.j);
  r = await h.post(ug, '/invest/create', { tierKey: 'soon' }); h.ok(r.s === 400 && r.j.code === 'COMING_SOON', 'coming soon product cannot be bought', r.j);
  r = await h.post(ug, '/invest/create', { tierKey: 'nonexistent' }); h.ok(r.s >= 400, 'unknown product');
  // ── instant cashback + invite bonus + points; the referrer also keeps the Petro commission ──
  await h.admin('POST', '/admin/settings/update', { settings: { commL1: 10, commL2: 0, commL3: 0 } }, 'ug');
  const boss = await h.signup(h.UG(2), {}), kid = await h.signup(h.UG(3), { fund: 1000000, ref: boss.refCode });
  const k0 = await h.balance(kid), b0 = await h.balance(boss);
  r = await h.post(kid, '/invest/create', { tierKey: 'perk' }); h.ok(r.s === 200, 'buy the perk product', r.j); await h.sleep(600);
  h.eq(await h.balance(kid), k0 - 200000 + 7000, 'the buyer got the instant cashback (UGX 7,000)');
  h.ok((await h.balance(boss)) - b0 >= 4000, 'the referrer got at least the invite bonus (UGX 4,000)', (await h.balance(boss)) - b0);
  let tx = (await h.get(kid, '/transactions')).j.transactions; h.eq(tx.filter(t => t.type === 'purchase_cashback').length, 1, 'one cashback row');
  tx = (await h.get(boss, '/transactions')).j.transactions; h.eq(tx.filter(t => t.type === 'invite_bonus').map(t => t.amount), [4000], 'one invite bonus row'); const commissionRows = tx.filter(t => t.type === 'commission');
  h.eq((await h.account(kid)).points, 55, 'buyer got the product points');
  let notes = (await h.get(boss, '/notifications')).j.notifications; h.ok(notes.some(n => /invite bonus/i.test(n.body)), 'the referrer was notified', notes.map(n => n.title));
  // an invite bonus on a product WITHOUT a bonus: none
  const bb = await h.balance(boss); await h.post(kid, '/invest/create', { tierKey: 'plain' }); await h.sleep(500);
  h.eq((await get2(boss)).filter(t => t.type === 'invite_bonus').length, 1, 'no second invite bonus for a product that has none');
  async function get2(m) { return (await h.get(m, '/transactions')).j.transactions; }

  // ── the post-purchase step runs again after a restart and pays nothing twice ──
  const kidBal = await h.balance(kid), bossBal = await h.balance(boss), kidPts = (await h.account(kid)).points;
  const invs = (await h.get(kid, '/orders')).j.orders; h.eq(invs.length, 2, 'two orders');
  await h.withDb(async st => { const rows = await st.collection('investments').find({ userId: kid.uid }).toArray(); for (const row of rows) await st.collection('investments').updateOne({ _id: row._id }, { $set: { postPending: true } }); });
  await h.sleep(17000);   // the recovery pass starts 15 s after boot
  h.eq(await h.balance(kid), kidBal, 'recovery did not pay the cashback again'); h.eq(await h.balance(boss), bossBal, 'nor the invite bonus again'); h.eq((await h.account(kid)).points, kidPts, 'nor the points');

  // ── delayed cashback (90 minutes) ──
  const lat = await h.signup(h.UG(4), { fund: 500000 }); const l0 = await h.balance(lat);
  r = await h.post(lat, '/invest/create', { tierKey: 'late' }); h.ok(r.s === 200, 'buy', r.j); await h.sleep(500);
  h.eq(await h.balance(lat), l0 - 150000, 'cashback not paid yet');
  r = await h.get(lat, '/orders'); h.ok(r.j.orders[0].cashback && r.j.orders[0].cashback.paid === false && r.j.orders[0].cashback.amount === 3000, 'the order shows a pending cashback', r.j.orders[0]);
  await h.setNow(new Date(Date.now() + 91 * 60000).toISOString());
  let paid = false; for (let i = 0; i < 40 && !paid; i++) { await h.sleep(1000); paid = (await h.balance(lat)) === l0 - 150000 + 3000; }
  h.ok(paid, 'the delayed cashback arrived after the delay');
  await h.sleep(32000); h.eq(await h.balance(lat), l0 - 150000 + 3000, 'and was paid only once');

  // ── my orders ──
  const mo = await h.signup(h.UG(5), { fund: 1000000 });
  await h.post(mo, '/invest/create', { tierKey: 'plain' });
  r = await h.get(mo, '/orders'); let o = r.j.orders[0];
  h.ok(r.j.counts.active === 1 && r.j.counts.finished === 0 && o.status === 'active' && o.price === 100000 && o.durationDays === 10 && o.dailyProfit === 15000 && o.totalReturn === 150000 && o.progress < 0.01 && o.daysLeft === 10 && o.nextPayoutAt > Date.now() && o.productName === 'Plain', 'a new active order', o);
  r = await h.get(mo, '/orders?filter=finished'); h.eq(r.j.orders.length, 0, 'no finished orders yet');
  r = await h.get(mo, '/orders/detail?id=' + o.id); h.ok(r.s === 200 && r.j.order.id === o.id && Array.isArray(r.j.payouts), 'detail', r.j);
  r = await h.get(ug, '/orders/detail?id=' + o.id); h.ok(r.s === 404 && r.j.code === 'NOT_FOUND', "another member's order is not found", r.j);
  await h.setNow(new Date(Date.now() + 5 * 86400000 + 91 * 60000).toISOString());   // ~5 days later
  r = await h.get(mo, '/orders'); o = r.j.orders[0]; h.ok(o.progress > 0.45 && o.progress < 0.6 && o.daysLeft === 5 && o.payoutsMade >= 4, 'half way through the cycle', o);
  await h.setNow(new Date(Date.now() + 14 * 86400000).toISOString());
  r = await h.get(mo, '/orders'); o = r.j.orders[0]; h.ok(o.status === 'finished' && o.progress === 1 && o.daysLeft === 0 && o.nextPayoutAt === null && r.j.counts.finished === 1, 'finished after the cycle', o);
  r = await h.get(mo, '/orders?filter=active'); h.eq(r.j.orders.length, 0, 'active filter empty');
  r = await h.get(mo, '/orders?filter=finished'); h.eq(r.j.orders.length, 1, 'finished filter has it');
  h.ok(r.j.totals.invested === 100000, 'totals', r.j.totals);

  // ── Cote d'Ivoire: its own values, French refusals ──
  r = await save('ci', [item({ key: 'cp', name: 'CI perk', price: 5000, durationDays: 10, dailyProfit: 750, cashback: 100, inviteBonus: 50, points: 5, status: 'sold_out' })]); h.eq(r.s, 200, 'CI product saved');
  r = await h.post(ci, '/invest/create', { tierKey: 'cp' }); h.ok(r.s === 400 && r.j.code === 'SOLD_OUT' && FRENCH.test(r.j.message) && /épuisé/.test(r.j.message), 'French sold out message', r.j);
  r = await save('ci', [item({ key: 'cp', price: 5000, status: 'coming_soon' })]); r = await h.post(ci, '/invest/create', { tierKey: 'cp' }); h.ok(r.j.code === 'COMING_SOON' && /bientôt/.test(r.j.message), 'French coming soon message', r.j);
  r = await save('ci', [item({ key: 'cp', price: 5000, status: 'active' })]); const cb = await h.balance(ci);
  r = await h.post(ci, '/invest/create', { tierKey: 'cp' }); h.eq(r.s, 200, 'CI buy'); await h.sleep(500); h.eq(await h.balance(ci), cb - 5000 + 100, 'CI cashback in its own money');
  r = await h.get(ci, '/orders'); h.ok(r.j.orders[0].price === 5000 && r.j.orders[0].productName, 'CI order', r.j.orders[0]);
  await h.finish('products');
} catch (e) { await h.fail(e); } })();
