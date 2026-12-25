'use strict';
// Money the owner adds from Admin (/admin/deposit) is a GIFT: it fills the wallet but is never a deposit. A real recharge still counts, and "Recalculate totals" repairs members credited before this rule.
const { harness } = require('./test-choco-lib.js'); const h = harness('admcredit');
(async () => {
  await h.start({ TZ: 'UTC' });
  const up = await h.signup(h.UG(1)), kid = await h.signup(h.UG(2), { ref: up.refCode }), ci = await h.signup(h.CI(1));
  const team = async () => { const r = await h.get(up, '/team/stats'); return r.j.teamDeposits; };
  const team0 = await team(); h.eq(team0, 0, 'the team starts with no deposits');
  for (const [m, rk] of [[kid, 'ug'], [ci, 'ci']]) {
    const a = await h.account(m); let r = await h.admin('POST', '/admin/deposit', { userId: m.uid, amount: 70000 }, rk); h.eq(r.s, 200, 'credit ' + rk, r.j);
    const b = await h.account(m); h.eq(b.walletBalance, a.walletBalance + 70000, rk + ': the wallet gets the money'); h.eq(b.totalDeposited, 0, rk + ': total deposits stay as they were');
  }
  h.eq(await team(), 0, "it is not in the inviter's team deposits");
  let r = await h.admin('GET', '/admin/integrity'); h.eq(r.j.mismatches.length, 0, 'the integrity audit agrees', r.j.mismatches);
  // a real recharge still counts, and the figure an older version left behind (credit counted as a deposit) is repaired
  await h.withDb(async st => { await h.addDeposit(st, 'depR1', kid.uid, 'ug', 200000); await st.collection('users').updateOne({ _id: ci.uid }, { $set: { totalDeposited: 70000 } }); });
  r = await h.admin('POST', '/admin/deposit/force-credit', { depositId: 'depR1' }, 'ug'); h.eq(r.s, 200, 'a real recharge', r.j); await h.sleep(600); h.eq((await h.account(kid)).totalDeposited, 200000, 'a real recharge counts as a deposit'); h.eq(await team(), 200000, 'and in the team deposits');
  r = await h.admin('GET', '/admin/integrity'); h.ok(r.j.mismatches.some(x => x.userId === ci.uid && x.field === 'totalDeposited'), 'an old credit is reported', r.j.mismatches);
  r = await h.admin('GET', '/admin/users/recount'); h.eq(r.s, 200, 'recalculate', r.j); h.eq((await h.account(ci)).totalDeposited, 0, 'and Recalculate totals removes it'); h.eq((await h.account(ci)).walletBalance, 75000, 'without touching the wallet');
  await h.finish('admin credit is a gift, not a deposit');
})().catch(async e => { console.error(e); try { await h.stop(); } catch (_) {} process.exit(1); });
