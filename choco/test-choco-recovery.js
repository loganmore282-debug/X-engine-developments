'use strict';
// CRASH RECOVERY of the new money paths. The database has no real transactions, so each operation is: write a "pending" note, apply the money in ONE
// atomic update that also stores an idempotency key on the member, then write the ledger rows. If the server dies between the steps the recovery pass must
//   * finish the ledger rows when the money was applied (once, never paying again), and
//   * throw the note away when it was not, so the member can simply try again.
// This sets those half-finished states up directly in the database, restarts the server, and checks what the recovery pass does.
const { harness } = require('./test-choco-lib'), h = harness('recovery');
const per = o => ({ enabled: true, mode: 'fixed', amount: 7000, pct: 0, minActivePrice: 0, minTeam: 0, minVip: 0, ...o });
(async () => { try {
  await h.start();
  const a = await h.signup(h.UG(1), { fund: 10000 }), b = await h.signup(h.UG(2), {}), c = await h.signup(h.UG(3), {}), d = await h.signup(h.UG(4), {});
  await h.cfg(a, 'ug', 'salary', { weekly: per({}), monthly: per({ enabled: false }), annual: per({ enabled: false }) });
  const wk = (await h.get(c, '/salary/status?period=weekly')).j.period.periodKey;
  for (const m of [a, b, c, d]) await h.admin('POST', '/admin/points/adjust', { userId: m.uid, delta: 1000 }, 'ug');
  const bal = {}; for (const m of [a, b, c, d]) bal[m.uid] = await h.balance(m);
  const old = Date.now() - 5 * 60000;
  await h.withDb(async st => {
    const users = st.collection('users');
    // A: exchange of 300 points -> UGX 3,000: the atomic update happened, the rows did not
    const opA = a.uid + ':crashedexchangeA1';
    await st.collection('pointsOps').insertOne({ _id: 'exch:' + opA, userId: a.uid, type: 'exchange', points: 300, cash: 3000, status: 'pending', key: 'pexch:' + opA, createdAt: old, date: '01/01/2027', time: '10:00', regionKey: 'ug' });
    await users.updateOne({ _id: a.uid }, { $inc: { points: -300, walletBalance: 3000, totalEarned: 3000 }, $push: { creditedKeys: 'pexch:' + opA } });
    // B: exchange note written, nothing applied
    const opB = b.uid + ':crashedexchangeB1';
    await st.collection('pointsOps').insertOne({ _id: 'exch:' + opB, userId: b.uid, type: 'exchange', points: 300, cash: 3000, status: 'pending', key: 'pexch:' + opB, createdAt: old, date: '01/01/2027', time: '10:00', regionKey: 'ug' });
    // C: salary applied, rows missing.   D: salary note only
    await st.collection('salaryClaims').insertOne({ _id: c.uid + ':weekly:' + wk, userId: c.uid, period: 'weekly', periodKey: wk, amount: 7000, status: 'pending', key: 'salary:weekly:' + wk, date: '01/01/2027', time: '10:00', createdAt: new Date(old), regionKey: 'ug' });
    await users.updateOne({ _id: c.uid }, { $inc: { walletBalance: 7000, totalEarned: 7000 }, $push: { creditedKeys: 'salary:weekly:' + wk } });
    await st.collection('salaryClaims').insertOne({ _id: d.uid + ':weekly:' + wk, userId: d.uid, period: 'weekly', periodKey: wk, amount: 7000, status: 'pending', key: 'salary:weekly:' + wk, date: '01/01/2027', time: '10:00', createdAt: new Date(old), regionKey: 'ug' });
  });
  const rows = async (m, type) => (await h.get(m, '/transactions')).j.transactions.filter(t => t.type === type);
  h.eq(await h.balance(a), bal[a.uid] + 3000, 'A: the member sees the money (applied before the crash)'); h.eq((await h.account(a)).points, 700, 'A: points were taken');
  h.eq((await rows(a, 'points_exchange')).length, 0, 'A: but the ledger row is missing');
  let done = false; for (let i = 0; i < 60 && !done; i++) { await h.sleep(1000); done = (await rows(c, 'salary')).length === 1 && (await rows(a, 'points_exchange')).length === 1; }
  h.ok(done, 'the recovery pass wrote the missing ledger rows');
  h.eq((await rows(a, 'points_exchange')).map(t => t.amount), [3000], 'A: one exchange row of UGX 3,000'); h.eq(await h.balance(a), bal[a.uid] + 3000, 'A: the wallet was NOT credited again');
  h.eq((await h.account(a)).points, 700, 'A: points not taken again');
  h.eq((await h.get(a, '/points/ledger')).j.entries.filter(e => e.type === 'exchange').map(e => e.delta), [-300], 'A: one points ledger row');
  const again = await h.post(a, '/points/exchange', { points: 300, requestId: 'crashedexchangeA1' }); h.ok(again.s === 200 && again.j.replay === true, 'A: the app retrying the same tap is a replay', again.j);
  h.eq(await h.balance(a), bal[a.uid] + 3000, 'A: still credited once');
  // B
  h.eq((await h.account(b)).points, 1000, 'B: nothing was taken'); h.eq(await h.balance(b), bal[b.uid], 'B: nothing was paid');
  const retry = await h.post(b, '/points/exchange', { points: 300, requestId: 'crashedexchangeB1' }); h.ok(retry.s === 200 && retry.j.cash === 30000 && !retry.j.replay, 'B: the retry of the same tap works normally', retry.j);
  h.eq(await h.balance(b), bal[b.uid] + 30000, 'B: paid once'); h.eq((await h.account(b)).points, 700, 'B: points taken once');
  // C
  h.eq((await rows(c, 'salary')).map(t => t.amount), [7000], 'C: salary row written by recovery'); h.eq(await h.balance(c), bal[c.uid] + 7000, 'C: wallet unchanged by recovery');
  let r = await h.post(c, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'ALREADY_CLAIMED', 'C: cannot claim again this week', r.j); h.eq(await h.balance(c), bal[c.uid] + 7000, 'C: still paid once');
  r = await h.get(c, '/salary/history'); h.eq(r.j.claims.length, 1, 'C: one entry in the history');
  // D
  h.eq(await h.balance(d), bal[d.uid], 'D: nothing was paid before the crash'); r = await h.post(d, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 200 && r.j.amount === 7000, 'D: the claim works after the cleanup', r.j);
  h.eq(await h.balance(d), bal[d.uid] + 7000, 'D: paid once'); r = await h.post(d, '/salary/claim', { period: 'weekly' }); h.eq(r.j.code, 'ALREADY_CLAIMED', 'D: and not twice');
  // cross-check: wallet = sum of transaction rows for A..D
  for (const m of [a, b, c, d]) { const tx = (await h.get(m, '/transactions')).j.transactions; const sum = tx.reduce((s, t) => s + Number(t.amount || 0), 0); h.eq(sum, await h.balance(m), 'wallet equals the sum of ledger rows for ' + m.uid); }
  await h.finish('crash recovery');
} catch (e) { await h.fail(e); } })();
