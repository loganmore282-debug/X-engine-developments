'use strict';
// Uganda: minimum withdrawal 5,000, minimum recharge 15,000, check-in 100. A saved document that still holds the OLD built-in figures is updated ONCE; the owner's own figures stay.
const { harness } = require('./test-choco-lib.js'); const h = harness('ugmin');
(async () => {
  await h.start({ TZ: 'UTC' });
  const get = async (r) => { const s = (await h.call('GET', '/public/settings?region=' + r)).j; const x = s.settings || s; return [x.minWithdraw, x.minDeposit, x.dailyCheckin]; };
  h.eq(await get('ug'), [5000, 15000, 100], 'a fresh Uganda has the owner\'s figures');
  const ci = await get('ci');
  await h.withDb(async st => {
    await st.collection('settings').updateOne({ _id: 'main-ug' }, { $set: { minWithdraw: 50000, minDeposit: 180000, dailyCheckin: 250 } }, { upsert: true });
    await st.collection('meta').deleteOne({ _id: 'ugMinimums20261225' });
  });
  await h.sleep(1000);
  h.eq(await get('ug'), [5000, 15000, 250], 'old built-in figures are updated, a figure the owner chose (250) stays');
  h.eq(await get('ci'), ci, 'Cote d\'Ivoire is untouched');
  const r = await h.admin('POST', '/admin/settings/update', { settings: { minWithdraw: 50000 } }, 'ug'); h.ok(r.s === 200, 'the owner sets 50,000 on purpose', r.j);
  await h.withDb(async () => {}); await h.sleep(1000);
  h.eq((await get('ug'))[0], 50000, 'after a restart it is still 50,000: the change runs only once');
  // the owner's edited fee table that ended at 7,000,000 now ends at 5,000,000, its fees untouched, once
  const own = [[5000, 7500, 2000], [7501, 4000000, 3000], [4000001, 7000000, 140000]].map(([min, max, fee]) => ({ min, max, fee })), T = async () => { const s = (await h.call('GET', '/public/settings?region=ug')).j; return (s.settings || s).withdrawFeeBands.map(x => [x.min, x.max, x.fee]); };
  await h.withDb(async st => { await st.collection('settings').updateOne({ _id: 'main-ug' }, { $set: { withdrawFeeBands: own } }); await st.collection('meta').deleteOne({ _id: 'ugWithdrawCap20261226' }); }); await h.sleep(1000);
  h.eq(await T(), [[5000, 7500, 2000], [7501, 4000000, 3000], [4000001, 5000000, 140000]], 'only the last row changes');
  h.ok((await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: own } }, 'ug')).s === 200, 'the owner types 7,000,000 again'); await h.withDb(async () => {}); await h.sleep(1000);
  h.eq((await T())[2][1], 7000000, 'and it stays after a restart');
  await h.finish('Uganda minimums');
})().catch(async e => { console.error(e); try { await h.stop(); } catch (_) {} process.exit(1); });
