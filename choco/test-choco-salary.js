'use strict';
// SALARY CLAIMS (weekly / monthly / annual), real server, both countries: admin rules per country, requirement reasons, one claim per period (also under
// parallel taps), the period boundaries in EACH country's own time zone (Kampala UTC+3 vs Abidjan UTC+0), percent-of-investment mode, history, ledger row.
const { harness } = require('./test-choco-lib'), h = harness('salary');
const FRENCH = /[àâçéèêëîïôùûœ]|\b(vous|votre|salaire)\b/i;
const per = (o) => ({ enabled: true, mode: 'fixed', amount: 10000, pct: 0, minActivePrice: 0, minTeam: 0, minVip: 0, ...o });
(async () => { try {
  await h.start();
  // Sunday 2027-03-14, 20:30Z = Sunday 23:30 in Kampala, Sunday 20:30 in Abidjan (ISO week 10 in both)
  await h.setNow('2027-03-14T20:30:00Z');
  const ug = await h.signup(h.UG(1), { fund: 3000000 }), ci = await h.signup(h.CI(1), { fund: 3000000 });
  const p1 = (await h.call('GET', '/public/products?region=ug')).j.products[0], c1 = (await h.call('GET', '/public/products?region=ci')).j.products[0];
  let r = await h.get(ug, '/salary/status'); h.ok(r.j.periods.weekly.enabled === false && r.j.periods.weekly.claimable === false && r.j.periods.monthly && r.j.periods.annual, 'off by default, three periods listed', r.j);
  r = await h.post(ug, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'SALARY_OFF', 'cannot claim while off', r.j);
  r = await h.post(ug, '/salary/claim', { period: 'daily' }); h.ok(r.s === 400 && r.j.code === 'INVALID_PERIOD', 'unknown period', r.j);
  // validation
  r = await h.admin('POST', '/admin/features/config', { section: 'salary', value: { weekly: per({ amount: -5 }) } }, 'ug'); h.eq(r.s, 400, 'negative amount refused');
  r = await h.admin('POST', '/admin/features/config', { section: 'salary', value: { weekly: per({ mode: 'percent', pct: 150 }) } }, 'ug'); h.eq(r.s, 400, 'percent over 100 refused');
  r = await h.admin('POST', '/admin/features/config', { section: 'salary', value: { annual: per({ opensOn: '13-45' }) } }, 'ug'); h.eq(r.s, 400, 'impossible date refused');

  // ── requirements ──
  await h.cfg(ug, 'ug', 'salary', { weekly: per({ amount: 10000, minActivePrice: p1.price, minTeam: 1, minVip: 1 }), monthly: per({ amount: 50000 }), annual: per({ amount: 200000 }) });
  r = await h.get(ug, '/salary/status?period=weekly'); const w = r.j.period;
  h.ok(w.claimable === false && w.eligible === false && w.requirements.length === 3 && w.requirements.filter(x => !x.met).length === 2 && w.requirements.find(x => x.key === 'activeProduct').text.includes(String(p1.price).replace(/\B(?=(\d{3})+$)/g, ',')), 'the unmet reasons are listed', w.requirements);
  r = await h.post(ug, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'NOT_ELIGIBLE' && r.j.requirements.length === 3, 'claim refused with the reason', r.j);
  await h.post(ug, '/invest/create', { tierKey: p1.key });
  r = await h.get(ug, '/salary/status?period=weekly'); h.eq(r.j.period.requirements.map(x => x.met), [true, false, true], 'product requirement now met, team not yet');
  const kid = await h.signup(h.UG(2), { ref: ug.refCode, fund: 100000 });
  const teamReq = async () => (await h.get(ug, '/salary/status?period=weekly')).j.period.requirements.find(x => x.key === 'team');
  h.ok((await teamReq()).met === false && /who bought a product \(you have 0\)/.test((await teamReq()).text), 'a team member who only signed up does not count', await teamReq());
  r = await h.admin('POST', '/admin/user/grant-asset', { userId: kid.uid, tierKey: p1.key, requestId: h.uniq() }, 'ug'); h.ok(r.s === 200, 'the admin gives the member a product', r.j);
  h.ok((await teamReq()).met === false, 'a product given by the admin does not count');
  const grand = await h.signup(h.UG(21), { ref: kid.refCode, fund: 100000 }); r = await h.post(grand, '/invest/create', { tierKey: p1.key }); h.ok(r.s === 200, 'level 2 buys', r.j);
  h.ok(/you have 1\)/.test((await teamReq()).text) && (await teamReq()).met, 'a level 2 member who bought counts', await teamReq());
  await h.post(grand, '/invest/create', { tierKey: p1.key }); await h.post(kid, '/invest/create', { tierKey: p1.key });
  h.ok(/you have 2\)/.test((await teamReq()).text), 'each buyer counts once, however many products', await teamReq());
  r = await h.get(ug, '/salary/status?period=weekly'); h.ok(r.j.period.claimable === true, 'all met: claimable', r.j.period);
  const wk = r.j.period; h.eq(wk.periodKey, '2027-W10', 'ISO week key'); h.eq(wk.periodStart, Date.parse('2027-03-07T21:00:00Z'), 'the Kampala week starts on Monday 00:00 local = Sunday 21:00Z');
  h.eq(wk.periodEnd, Date.parse('2027-03-14T21:00:00Z'), 'and ends exactly 7 days later');
  const b0 = await h.balance(ug);
  r = await h.post(ug, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 200 && r.j.amount === 10000 && r.j.balance === b0 + 10000 && r.j.periodKey === '2027-W10', 'weekly salary claimed', r.j);
  r = await h.post(ug, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'ALREADY_CLAIMED' && r.j.nextClaimAt === Date.parse('2027-03-14T21:00:00Z'), 'once per week; next claim is Monday 00:00 Kampala', r.j);
  r = await h.get(ug, '/salary/status?period=weekly'); h.ok(r.j.period.claimed && !r.j.period.claimable && r.j.period.secondsLeft === 1800 && r.j.period.lastAmount === 10000, 'status: claimed, 30 minutes to the next one', r.j.period);
  let tx = (await h.get(ug, '/transactions')).j.transactions; h.ok(tx.filter(t => t.type === 'salary').length === 1 && tx.find(t => t.type === 'salary').amount === 10000, 'one ledger row typed salary', tx.map(t => t.type));
  // wallet integrity: the balance equals the sum of rows
  h.eq(await h.balance(ug), b0 + 10000, 'wallet unchanged by the refused repeat');

  // ── parallel claims credit once ──
  const par = await h.signup(h.UG(3), {}); await h.post(par, '/invest/create', { tierKey: p1.key }).catch(() => {});
  await h.cfg(ug, 'ug', 'salary', { weekly: per({ amount: 10000 }), monthly: per({ amount: 50000 }), annual: per({ amount: 200000 }) });
  const wp = await h.balance(par), races = await Promise.all(Array.from({ length: 10 }, () => h.post(par, '/salary/claim', { period: 'monthly' })));
  h.eq(races.filter(x => x.s === 200).length, 1, 'ten parallel monthly claims: one succeeds'); h.ok(races.filter(x => x.s !== 200).every(x => x.j.code === 'ALREADY_CLAIMED'), 'the others say already claimed', races.map(x => x.j.code));
  h.eq(await h.balance(par), wp + 50000, 'paid once');
  tx = (await h.get(par, '/transactions')).j.transactions; h.eq(tx.filter(t => t.type === 'salary').length, 1, 'one ledger row');
  const all3 = await Promise.all([h.post(par, '/salary/claim', { period: 'weekly' }), h.post(par, '/salary/claim', { period: 'annual' })]); h.ok(all3.every(x => x.s === 200), 'different periods do not block each other', all3.map(x => x.j));

  // ── percent of active investment ──
  const pct = await h.signup(h.UG(4), { fund: 2000000 });
  await h.cfg(ug, 'ug', 'salary', { weekly: per({ mode: 'percent', pct: 2.5, amount: 0 }), monthly: per(), annual: per() });
  r = await h.post(pct, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'NOT_ELIGIBLE', 'percent mode needs an active product', r.j);
  await h.post(pct, '/invest/create', { tierKey: p1.key }); const bp = await h.balance(pct);
  r = await h.post(pct, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 200 && r.j.amount === Math.round(p1.price * 0.025) && (await h.balance(pct)) === bp + Math.round(p1.price * 0.025), '2.5% of the active investment', r.j);

  await h.cfg(ug, 'ug', 'salary', { weekly: per({ amount: 10000 }), monthly: per({ amount: 50000 }), annual: per({ amount: 200000 }) });
  // ── time zones: Monday 00:30 in Kampala is still Sunday 21:30 in Abidjan ──
  await h.cfg(ci, 'ci', 'salary', { weekly: per({ amount: 3000 }), monthly: per({ amount: 9000 }), annual: per({ amount: 30000 }) });
  r = await h.post(ci, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 200 && r.j.amount === 3000 && FRENCH.test(r.j.message) && /FCFA/.test(r.j.message), 'CI member claims: French message, FCFA', r.j);
  await h.setNow('2027-03-14T21:30:00Z');
  r = await h.get(ug, '/salary/status?period=weekly'); h.ok(r.j.period.periodKey === '2027-W11' && r.j.period.claimed === false && r.j.period.claimable === true, 'Kampala: a NEW week has started', r.j.period);
  r = await h.get(ci, '/salary/status?period=weekly'); h.ok(r.j.period.periodKey === '2027-W10' && r.j.period.claimed === true, 'Abidjan: still the old week, still claimed', r.j.period);
  r = await h.post(ci, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'ALREADY_CLAIMED' && FRENCH.test(r.j.message), 'Abidjan cannot claim twice in its week (French refusal)', r.j);
  const bu = await h.balance(ug); r = await h.post(ug, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 200 && (await h.balance(ug)) === bu + 10000, 'Kampala claims the new week', r.j);
  await h.setNow('2027-03-14T23:59:00Z');
  r = await h.post(ci, '/salary/claim', { period: 'weekly' }); h.eq(r.s, 400, 'Abidjan still in week 10 at 23:59');
  await h.setNow('2027-03-15T00:01:00Z');
  r = await h.post(ci, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 200, 'Abidjan: Monday 00:01 local opens its new week', r.j);
  r = await h.get(ci, '/salary/history'); h.ok(r.j.claims.length === 2 && r.j.claims.every(c => c.amount === 3000 && c.period === 'weekly'), 'claim history', r.j);

  // ── monthly + annual boundaries ──
  await h.setNow('2027-03-31T20:59:00Z');   // 23:59 Kampala, 20:59 Abidjan, March 31
  r = await h.get(par, '/salary/status?period=monthly'); h.eq(r.j.period.periodKey, '2027-03', 'still March in Kampala'); h.eq(r.j.period.claimed, true, 'already claimed this month');
  await h.setNow('2027-03-31T21:30:00Z');   // 00:30 April 1 Kampala; 21:30 March 31 Abidjan
  r = await h.get(par, '/salary/status?period=monthly'); h.ok(r.j.period.periodKey === '2027-04' && r.j.period.claimable, 'Kampala: April has begun', r.j.period);
  r = await h.get(ci, '/salary/status?period=monthly'); h.ok(r.j.period.periodKey === '2027-03' && r.j.period.claimable, 'Abidjan: still March', r.j.period);
  r = await h.post(ci, '/salary/claim', { period: 'monthly' }); h.ok(r.s === 200 && r.j.periodKey === '2027-03', 'Abidjan claims March', r.j);
  await h.setNow('2027-04-01T00:30:00Z');
  r = await h.post(ci, '/salary/claim', { period: 'monthly' }); h.ok(r.s === 200 && r.j.periodKey === '2027-04', 'then April, a minute after its midnight', r.j);
  await h.setNow('2027-12-31T21:30:00Z');   // new year in Kampala only
  r = await h.get(ug, '/salary/status?period=annual'); h.ok(r.j.period.periodKey === '2028' && r.j.period.claimable, 'Kampala is in 2028', r.j.period);
  r = await h.get(ci, '/salary/status?period=annual'); h.ok(r.j.period.periodKey === '2027' && r.j.period.claimable, 'Abidjan is still in 2027', r.j.period);
  const ba = await h.balance(ug); r = await h.post(ug, '/salary/claim', { period: 'annual' }); h.ok(r.s === 200 && r.j.amount === 200000 && (await h.balance(ug)) === ba + 200000, 'annual salary', r.j);
  r = await h.post(ug, '/salary/claim', { period: 'annual' }); h.eq(r.j.code, 'ALREADY_CLAIMED', 'annual once a year');

  // ── opening day ──
  await h.cfg(ug, 'ug', 'salary', { weekly: per({ opensOn: 5 }), monthly: per({ opensOn: 15 }), annual: per({ opensOn: '06-30' }) });
  await h.setNow('2028-01-05T10:00:00Z');   // a Wednesday
  const late = await h.signup(h.UG(5), {});
  r = await h.post(late, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'NOT_OPEN' && typeof r.j.opensAt === 'number', 'weekly opens on Friday: not yet on Wednesday', r.j);
  r = await h.post(late, '/salary/claim', { period: 'annual' }); h.ok(r.s === 400 && r.j.code === 'NOT_OPEN', 'annual opens on 30 June', r.j);
  await h.setNow('2028-01-07T10:00:00Z');   // Friday
  r = await h.post(late, '/salary/claim', { period: 'weekly' }); h.eq(r.s, 200, 'Friday: open');
  // ── a VIP rule: levels without the salary benefit cannot claim ──
  await h.cfg(ug, 'ug', 'vip', { metric: 'investment', levels: [{ name: 'Basic', threshold: 0, salaryEligible: false }, { name: 'Full', threshold: 999999999, salaryEligible: true }] });
  const vp = await h.signup(h.UG(6), {}); r = await h.post(vp, '/salary/claim', { period: 'weekly' }); h.ok(r.s === 400 && r.j.code === 'NOT_ELIGIBLE', 'a level without the salary benefit is refused', r.j);
  // ── reports and the other country is untouched ──
  r = await h.admin('GET', '/admin/features/reports', null, 'ug'); h.ok(r.j.salary.weekly.count >= 3 && r.j.salary.annual.amount >= 400000, 'dashboard salary totals', r.j.salary);
  r = await h.admin('GET', '/admin/features/reports', null, 'ci'); h.ok(r.j.salary.weekly.count === 2 && r.j.salary.weekly.amount === 6000, 'Cote d Ivoire totals are separate', r.j.salary);
  r = await h.get(ci, '/salary/status'); h.eq(r.j.periods.weekly.amount, 3000, "the CI member sees its own country's amount");
  await h.finish('salary');
} catch (e) { await h.fail(e); } })();
