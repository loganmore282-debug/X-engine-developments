'use strict';
// VIP LEVELS (real server): levels from the member's investment total or team size (admin's choice), editable thresholds / names / benefits, progress to the next
// level, the extra referral commission and the extra withdrawal limit the level brings, per country.
const { harness } = require('./test-choco-lib'), h = harness('vip');
(async () => { try {
  await h.start();
  const ug = await h.signup(h.UG(1), { fund: 5000000 }), ci = await h.signup(h.CI(1), { fund: 5000000 });
  const prods = (await h.call('GET', '/public/products?region=ug')).j.products, p1 = prods[0];
  let r = await h.get(ug, '/vip/status');
  h.ok(r.s === 200 && r.j.level.level === 1 && r.j.level.name === 'Bronze' && r.j.next.level === 2 && r.j.metric === 'investment' && r.j.progress.current === 0, 'everyone starts at level 1', r.j);
  h.eq(r.j.levels.map(l => l.unlocked), [true, false, false, false, false], 'only level 1 is unlocked');
  const cr = await h.get(ci, '/vip/status'); h.eq(cr.j.next.threshold * 1, r.j.next.threshold / 6, 'Cote d Ivoire thresholds are its own (the Uganda ones are 6x)');
  h.eq(cr.j.level.name, 'Bronze', "default level names are French-capable (Bronze stays Bronze in French)");
  h.eq(cr.j.levels[1].name, 'Argent', 'Silver reads Argent in French');
  // custom levels, investment metric
  const cfg = { metric: 'investment', levels: [
    { name: 'Starter', threshold: 0, extraCommissionPct: 0, extraWithdrawLimit: 0, salaryEligible: true, perks: ['Basic support'] },
    { name: 'Plus', threshold: p1.price * 2, extraCommissionPct: 10, extraWithdrawLimit: 50000, salaryEligible: true, perks: ['Faster payouts', 'Gift'] },
    { name: 'Pro', threshold: p1.price * 4, extraCommissionPct: 20, extraWithdrawLimit: 90000, salaryEligible: false, perks: '' } ] };
  await h.cfg(ug, 'ug', 'vip', cfg);
  let bad = await h.admin('POST', '/admin/features/config', { section: 'vip', value: { metric: 'investment', levels: [{ name: 'a', threshold: 0 }, { name: 'b', threshold: 0 }] } }, 'ug'); h.ok(bad.s === 400 && /higher/.test(bad.j.message), 'thresholds must rise', bad.j);
  bad = await h.admin('POST', '/admin/features/config', { section: 'vip', value: { metric: 'investment', levels: [] } }, 'ug'); h.eq(bad.s, 400, 'needs at least one level');
  r = await h.get(ug, '/vip/status'); h.ok(r.j.level.name === 'Starter' && r.j.next.name === 'Plus' && r.j.progress.target === p1.price * 2 && r.j.progress.remaining === p1.price * 2, 'custom levels in force', r.j.progress);
  r = await h.post(ug, '/invest/create', { tierKey: p1.key }); h.ok(r.s === 200, 'buy one', r.j);
  r = await h.get(ug, '/vip/status'); h.ok(r.j.level.level === 1 && Math.abs(r.j.progress.pct - 0.5) < 1e-9 && r.j.progress.remaining === p1.price, 'half way to Plus', r.j.progress);
  await h.post(ug, '/invest/create', { tierKey: p1.key });
  r = await h.get(ug, '/vip/status'); h.ok(r.j.level.name === 'Plus' && r.j.level.extraCommissionPct === 10 && r.j.level.perks.length === 2 && r.j.next.name === 'Pro', 'two purchases reach Plus', r.j);
  h.eq((await h.account(ug)).vip, { level: 2, name: 'Plus', extraWithdrawLimit: 50000 }, '/account carries the level');
  await h.post(ug, '/invest/create', { tierKey: p1.key }); await h.post(ug, '/invest/create', { tierKey: p1.key });
  r = await h.get(ug, '/vip/status'); h.ok(r.j.level.name === 'Pro' && r.j.next === null && r.j.progress.pct === 1 && r.j.progress.remaining === 0, 'top level: no next, progress complete', r.j);

  // ── team metric ──
  await h.cfg(ug, 'ug', 'vip', { metric: 'team', levels: [{ name: 'L1', threshold: 0 }, { name: 'L2', threshold: 2, extraCommissionPct: 5 }, { name: 'L3', threshold: 4, extraCommissionPct: 10 }] });
  const lead = await h.signup(h.UG(2), {});
  r = await h.get(lead, '/vip/status'); h.ok(r.j.unit === 'members' && r.j.level.name === 'L1' && r.j.progress.target === 2, 'team metric', r.j);
  await h.signup(h.UG(3), { ref: lead.refCode }); await h.signup(h.UG(4), { ref: lead.refCode });
  r = await h.get(lead, '/vip/status'); h.ok(r.j.level.name === 'L2' && r.j.value === 2, 'two team members reach level 2', r.j);

  // ── extra commission: referrer at L2 (+5 points on the L1 rate) ──
  await h.admin('POST', '/admin/settings/update', { settings: { commL1: 10, commL2: 0, commL3: 0 } }, 'ug');
  const newbie = await h.signup(h.UG(5), { ref: lead.refCode });
  await h.withDb(st => h.addDeposit(st, 'depV1', newbie.uid, 'ug', 100000));
  const before = await h.balance(lead);
  r = await h.admin('POST', '/admin/deposit/force-credit', { depositId: 'depV1' }, 'ug'); h.ok(r.s === 200, 'recharge credited', r.j); await h.sleep(800);
  h.eq((await h.balance(lead)) - before, 15000, 'the inviter earned 10% + 5 VIP points = UGX 15,000 of 100,000');
  // a level-1 inviter earns only the base rate
  const small = await h.signup(h.UG(6), {}), kid = await h.signup(h.UG(7), { ref: small.refCode });
  await h.withDb(st => h.addDeposit(st, 'depV2', kid.uid, 'ug', 100000));
  const b2 = await h.balance(small); await h.admin('POST', '/admin/deposit/force-credit', { depositId: 'depV2' }, 'ug'); await h.sleep(800);
  h.eq((await h.balance(small)) - b2, 10000, 'a level 1 inviter earns the plain 10%');

  // ── extra withdrawal limit ──
  await h.cfg(ug, 'ug', 'vip', cfg);
  await h.admin('POST', '/admin/settings/update', { settings: { maxWithdraw: 60000, requireInvestToWithdraw: false, minWithdraw: 1000, withdrawMultiple: 0 } }, 'ug');
  r = await h.post(ug, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: ug.phone }); h.eq(r.s, 200, 'payout account');
  await h.fundAgain(ug, 1000000);
  // ug is at Pro (extra 90,000) => limit 150,000; a Starter member is limited to 60,000
  r = await h.post(ug, '/withdraw/request', { amount: 140000, network: 'MTN Mobile Money', phone: ug.phone }); h.ok(r.s === 200, 'Pro member may withdraw above the base maximum', r.j);
  const st = await h.signup(h.UG(8), { fund: 500000 }); await h.post(st, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: st.phone });
  r = await h.post(st, '/withdraw/request', { amount: 100000, network: 'MTN Mobile Money', phone: st.phone }); h.ok(r.s === 400 && /60,000/.test(r.j.message), 'a Starter member is held to the base maximum', r.j);
  // ── Cote d'Ivoire has its own levels and its own save ──
  r = await h.admin('POST', '/admin/features/config', { section: 'vip', value: { metric: 'team', levels: [{ name: 'Debut', threshold: 0 }, { name: 'Argent', threshold: 3 }] } }, 'ci'); h.eq(r.s, 200, 'CI levels saved');
  r = await h.get(ug, '/vip/status'); h.eq(r.j.levels.length, 3, 'the Uganda levels are unchanged'); r = await h.get(ci, '/vip/status'); h.eq(r.j.levels.map(l => l.name), ['Debut', 'Argent'], 'the CI levels are its own');
  r = await h.admin('POST', '/admin/features/config', { section: 'vip', value: cfg }, 'all'); h.ok(r.s >= 400, '"All countries" refuses a write');
  await h.finish('vip');
} catch (e) { await h.fail(e); } })();
