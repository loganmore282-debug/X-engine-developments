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
  await h.finish('Uganda minimums');
})().catch(async e => { console.error(e); try { await h.stop(); } catch (_) {} process.exit(1); });
