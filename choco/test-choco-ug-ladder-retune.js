'use strict';
// Products the owner already saved for Uganda are brought to the new UGX table ONCE, keeping their pictures and names; after that the owner's own edits stay.
const { harness } = require('./test-choco-lib.js'); const h = harness('ugretune');
const prices = async () => ((await h.call('GET', '/public/products?region=ug')).j.products || []).map(p => p.price).sort((a, b) => a - b).join();
(async () => {
  await h.start({ TZ: 'UTC' });
  const NEW = '15000,30000,60000,90000,150000,250000,450000,550000,700000,850000,950000,1000000';
  // a saved Uganda product from before (old price, own picture and name), and the marker not yet written
  await h.withDb(async st => {
    await st.collection('products').insertOne({ _id: 'ug__product-1', key: 'product-1', regionKey: 'ug', name: 'Cocoa Starter', price: 1500, cycle: 90, expectedReturn: 4500, image: '/x.png', order: 1 });
    await st.collection('meta').deleteOne({ _id: 'ugLadder20261225' });
  });
  await h.sleep(800);
  const p1 = ((await h.call('GET', '/public/products?region=ug')).j.products || []).find(p => p.key === 'product-1');
  h.eq([p1.price, p1.cycle, p1.expectedReturn], [15000, 365, 1095000], 'the saved product now has the new price, 365 days and the 73 times return');
  h.eq([p1.name, p1.image], ['Cocoa Starter', '/x.png'], 'its own name and picture are kept');
  h.eq(await prices(), NEW, 'the whole Uganda list is the owner\'s table');
  // the owner edits a price afterwards: a restart must not undo it
  let r = await h.admin('POST', '/admin/products/save', { products: [{ key: 'product-1', name: 'Cocoa Starter', price: 20000, cycle: 365, expectedReturn: 1460000, image: '' }] }, 'ug');
  h.ok(r.s === 200, 'the owner edits the price', r.j);
  await h.withDb(async () => {}); await h.sleep(800);
  h.ok((await prices()).split(',').includes('20000') && !(await prices()).split(',').includes('15000'), 'after a restart the owner\'s edit is still there');
  await h.finish('Uganda product table is applied once');
})().catch(async e => { console.error(e); try { await h.stop(); } catch (_) {} process.exit(1); });
