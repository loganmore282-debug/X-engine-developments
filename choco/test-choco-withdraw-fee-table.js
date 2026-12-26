'use strict';
// Uganda charges its withdrawal fee from a table of amount bands (the owner's table), not a percentage;
// Côte d'Ivoire keeps its percentage until a table is saved for it. The owner edits the table in admin.
const { harness } = require('./test-choco-lib.js'); const h = harness('feetable');
const UG_TABLE = [[5000,7500,2000],[7501,15000,4000],[15001,30000,5250],[30001,45000,7000],[45001,60000,9000],[60001,125000,13000],[125001,250000,22500],[250001,500000,42500],[500001,1000000,75000],[1000001,2000000,95000],[2000001,4000000,115000],[4000001,5000000,140000]];
(async () => {
  await h.start({ TZ: 'UTC' });
  const clearW = async (m, rk) => { const l = (await h.admin('POST', '/admin/withdrawals/list', {}, rk)).j.withdrawals.filter(w => w.userId === m.uid && w.status === 'pending'); for (const w of l) await h.admin('POST', '/admin/withdraw/reject', { withdrawalId: w.id, reason: 'test' }, rk); };
  const ug = await h.signup(h.UG(1), { fund: 20000000 }), ci = await h.signup(h.CI(1), { fund: 2000000 });
  await h.admin('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 5000, withdrawMultiple: 0, maxWithdraw: 0, maxWithdrawalsPerDay: 0, withdrawWindowEnabled: false } }, 'ug');
  await h.admin('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 1000, withdrawMultiple: 0, maxWithdraw: 0, maxWithdrawalsPerDay: 0, withdrawWindowEnabled: false } }, 'ci');
  await h.post(ug, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: ug.phone });
  await h.post(ci, '/bank/save', { holder: 'T H', network: 'Wave', phone: ci.phone });

  // the public settings carry the table, in the owner's twelve rows
  let r = await h.get(ug, '/public/settings'); const bands = (r.j.settings || r.j).withdrawFeeBands;
  h.eq((bands || []).map(b => [b.min, b.max, b.fee]), UG_TABLE, 'Uganda publishes the owner\'s twelve-row fee table');
  r = await h.get(ci, '/public/settings'); h.ok(!((r.j.settings || r.j).withdrawFeeBands || []).length, "Côte d'Ivoire has no table");

  // every band charges its own fee, at both edges
  const wit = async (m, amount, net = 'MTN Mobile Money') => h.post(m, '/withdraw/request', { amount, network: net, phone: m.phone });
  for (const [min, max, fee] of UG_TABLE) {
    for (const amt of [min, max]) {
      r = await wit(ug, amt); h.eq(r.s, 200, 'withdraw ' + amt, r.j);
      h.eq([amt - r.j.net, r.j.net], [fee, amt - fee], amt + ' falls in the ' + min + ' to ' + max + ' row: fee ' + fee);
      // a request waits until the previous one is paid or refunded, so clear it
      await clearW(ug, 'ug');
    }
  }
  // an amount outside every row is refused with the table's own limits
  r = await wit(ug, 4000); h.ok(r.s === 400 && /5,000/.test(r.j.message), 'below the first row is refused', r.j);
  r = await wit(ug, 5000001); h.ok(r.s === 400 && /5,000,000/.test(r.j.message), 'above the last row is refused', r.j);
  h.eq(((await h.admin('POST', '/admin/withdrawals/list', {}, 'ug')).j.withdrawals || []).filter(w => w.userId === ug.uid && (w.amount === 4000 || w.amount === 5000001)).length, 0, 'and nothing was recorded for them');

  // Côte d'Ivoire still charges its percentage
  await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeePct: 20 } }, 'ci');
  r = await wit(ci, 10000, 'Wave'); h.eq([r.s, 10000 - r.j.net, r.j.net], [200, 2000, 8000], "Côte d'Ivoire charges its percentage");

  // the owner edits Uganda's table in admin: bad tables are refused, good ones take effect, an empty one is refused for Uganda
  r = await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: [{ min: 1000, max: 5000, fee: 100 }, { min: 4000, max: 9000, fee: 200 }] } }, 'ug'); h.eq(r.s, 400, 'overlapping rows are refused', r.j);
  r = await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: [{ min: 1000, max: 5000, fee: 5000 }] } }, 'ug'); h.eq(r.s, 400, 'a fee as large as the row start is refused', r.j);
  r = await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: [] } }, 'ug'); h.eq(r.s, 400, 'Uganda cannot be left without a table', r.j);
  r = await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: [{ min: 5000, max: 20000, fee: 500 }, { min: 20001, max: 50000, fee: 1500 }] } }, 'ug'); h.eq(r.s, 200, 'a good table is saved', r.j);
  await clearW(ug, 'ug');
  r = await wit(ug, 30000); h.eq([r.s, 30000 - r.j.net], [200, 1500], 'the new table is what is charged');
  r = await h.get(ug, '/public/settings'); h.eq(((r.j.settings || r.j).withdrawFeeBands || []).length, 2, 'and what members see');

  // the owner can give Côte d'Ivoire a table too, and empty it again to go back to the percentage
  r = await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: [{ min: 1000, max: 100000, fee: 700 }] } }, 'ci'); h.eq(r.s, 200, "a table for Côte d'Ivoire", r.j);
  await clearW(ci, 'ci');
  r = await wit(ci, 10000, 'Wave'); h.eq([r.s, 10000 - r.j.net], [200, 700], "Côte d'Ivoire now charges the table row");
  r = await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: [] } }, 'ci'); h.eq(r.s, 200, "Côte d'Ivoire may go back to the percentage", r.j);
  await clearW(ci, 'ci');
  r = await wit(ci, 10000, 'Wave'); h.eq(10000 - r.j.net, 2000, "and its percentage is charged again");
  await h.finish('Uganda withdrawal fee table');
})().catch(async e => { console.error(e); try { await h.stop(); } catch (_) {} process.exit(1); });
