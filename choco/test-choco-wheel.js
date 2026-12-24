'use strict';
// LUCKY DRAW (wheel with tokens), real server, both countries: token codes (bulk generate, once-only, valid on their draw day only), automatic tokens
// (purchase, referrals), the draw time per country, server-side crypto draw, cash and points prizes, daily winners cap, idempotency / parallel taps,
// masked winners list, French in Cote d'Ivoire.
const { harness } = require('./test-choco-lib'), h = harness('wheel');
const sections = (prize, pw) => Array.from({ length: 10 }, (_, i) => i === 0 ? { type: prize.type, amount: prize.amount, weight: pw } : { type: 'cash', amount: 0, weight: 0 });
const DAY = 86400000;
(async () => { try {
  await h.start();
  // move to a fixed day (forward only). 2027-03-10: Kampala is UTC+3 (draw 19:00 = 16:00Z), Abidjan UTC+0 (draw 19:00 = 19:00Z)
  await h.setNow('2027-03-10T05:00:00Z');
  const ug = await h.signup(h.UG(1), { fund: 3000000 }), ci = await h.signup(h.CI(1), { fund: 3000000 });
  let r = await h.get(ug, '/wheel/status'); h.ok(r.j.enabled && r.j.drawTime === '19:00' && r.j.drawOpen === false && r.j.tokens === 0 && r.j.sections.length === 10, 'default status', r.j);
  h.eq(r.j.drawAt, Date.parse('2027-03-10T16:00:00Z'), 'Kampala draw is 19:00 local = 16:00Z'); h.eq(r.j.secondsToDraw, 11 * 3600, 'countdown to the draw');
  r = await h.get(ci, '/wheel/status'); h.eq(r.j.drawAt, Date.parse('2027-03-10T19:00:00Z'), 'Abidjan draw is 19:00 = 19:00Z');
  h.ok(typeof r.j.guide === 'string' && /jetons?/i.test(r.j.guide), 'the default prize guide is French in Cote d Ivoire', r.j.guide);
  r = await h.get(ug, '/wheel/status'); h.ok(/token/.test(r.j.guide), 'and English in Uganda');

  // ── token codes ──
  r = await h.admin('POST', '/admin/wheel/codes/generate', { count: 5, validDate: '2027-03-10' }, 'ug'); h.ok(r.s === 200 && r.j.codes.length === 5 && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(r.j.codes[0]), 'five codes generated', r.j);
  const codes = r.j.codes;
  r = await h.admin('POST', '/admin/wheel/codes/generate', { count: 2, validDate: '2027-03-09' }, 'ug'); h.ok(r.s === 400, 'a code for a past day is refused', r.j);
  r = await h.admin('POST', '/admin/wheel/codes/generate', { count: 2, validDate: '2027-03-11' }, 'ug'); const tomorrowCodes = r.j.codes;
  r = await h.admin('POST', '/admin/wheel/codes/generate', { count: 1, validDate: '2027-03-10' }, 'ci'); const ciCode = r.j.codes[0];
  r = await h.post(ug, '/wheel/activate', { code: codes[0].toLowerCase().replace('-', ' ') }); h.ok(r.s === 200 && r.j.tokens === 1, 'a code works in lower case with a space', r.j);
  r = await h.post(ug, '/wheel/activate', { code: codes[0] }); h.ok(r.s === 400 && r.j.code === 'CODE_USED', 'a code works once', r.j);
  const other = await h.signup(h.UG(2), {});
  r = await h.post(other, '/wheel/activate', { code: codes[0] }); h.ok(r.s === 400 && r.j.code === 'CODE_USED', 'another member cannot use a used code', r.j);
  r = await h.post(ug, '/wheel/activate', { code: tomorrowCodes[0] }); h.ok(r.s === 400 && r.j.code === 'CODE_NOT_YET', "tomorrow's code is not valid yet", r.j);
  r = await h.post(ug, '/wheel/activate', { code: ciCode }); h.ok(r.s === 400 && r.j.code === 'INVALID_CODE', "the other country's code does not exist here", r.j);
  r = await h.post(ci, '/wheel/activate', { code: ciCode }); h.ok(r.s === 200 && r.j.tokens === 1 && /jeton/.test(r.j.message), 'the CI member can use the CI code (French message)', r.j);
  // 8 parallel activations of ONE code => exactly one token
  const other2 = await h.signup(h.UG(20), {});
  const racers = await Promise.all(Array.from({ length: 8 }, (_, i) => h.post(i % 2 ? other : other2, '/wheel/activate', { code: codes[1] })));
  h.eq(racers.filter(x => x.s === 200).length, 1, 'one winner of eight parallel activations');
  h.eq((await h.account(other)).wheelTokens + (await h.account(other2)).wheelTokens, 1, 'exactly one token was created by the race');
  r = await h.admin('GET', '/admin/wheel/codes?date=2027-03-10', null, 'ug'); h.ok(r.j.total === 5 && r.j.used === 2 && r.j.codes.filter(c => c.status === 'used').every(c => c.usedBy), 'admin sees used / unused with who used it', r.j);
  // wrong guesses are limited
  const guesser = await h.signup(h.UG(3), {}); let last;
  for (let i = 0; i < 11; i++) last = await h.post(guesser, '/wheel/activate', { code: 'ZZZZ-ZZZ' + (i % 9 + 1) });
  h.ok(last.s === 429 && last.j.code === 'TOO_MANY_TRIES', 'ten wrong codes lock guessing for a while', last.j);

  // ── draw time ──
  r = await h.post(ug, '/wheel/spin', { requestId: h.uniq() }); h.ok(r.s === 400 && r.j.code === 'DRAW_NOT_OPEN' && r.j.secondsToDraw === 11 * 3600, 'cannot spin before the draw time', r.j);
  r = await h.post(ug, '/wheel/spin', {}); h.ok(r.s === 400 && r.j.code === 'REQUEST_ID_REQUIRED', 'a spin needs a request id', r.j);
  await h.setNow('2027-03-10T16:00:05Z');   // Kampala 19:00:05 — open; Abidjan 16:00 — still closed
  r = await h.get(ug, '/wheel/status'); h.ok(r.j.drawOpen === true && r.j.secondsToDraw === 0 && r.j.nextDrawAt === Date.parse('2027-03-11T16:00:00Z') && r.j.tokensExpiringToday === 1, 'open after the draw time', r.j);
  r = await h.post(ci, '/wheel/spin', { requestId: h.uniq() }); h.ok(r.s === 400 && r.j.code === 'DRAW_NOT_OPEN' && /tirage/.test(r.j.message), 'Abidjan is still before its draw (and the refusal is French)', r.j);
  // 100 percent: 50 points
  await h.cfg(ug, 'ug', 'wheel', Object.assign((await h.fullConfig('ug')).wheel, { sections: sections({ type: 'points', amount: 50 }, 10) }));
  const tok0 = (await h.account(ug)).wheelTokens, pts0 = (await h.account(ug)).points;
  r = await h.post(ug, '/wheel/spin', { requestId: 'spin-request-0001' });
  h.ok(r.s === 200 && r.j.prize.type === 'points' && r.j.prize.amount === 50 && r.j.sectionIndex === 0 && r.j.tokens === tok0 - 1, 'a points prize is paid and a token consumed', r.j);
  h.eq(r.j.points, pts0 + 50 + 1, 'points = prize 50 + 1 point for spinning');
  const rep = await h.post(ug, '/wheel/spin', { requestId: 'spin-request-0001' }); h.ok(rep.s === 200 && rep.j.replay === true && rep.j.tokens === r.j.tokens && rep.j.points === r.j.points, 'the same tap again replays', rep.j);
  r = await h.post(ug, '/wheel/spin', { requestId: h.uniq() }); h.ok(r.s === 400 && r.j.code === 'NO_TOKEN' && /token/.test(r.j.message), 'no token left', r.j);
  // cash prize
  await h.cfg(ug, 'ug', 'wheel', Object.assign((await h.fullConfig('ug')).wheel, { sections: sections({ type: 'cash', amount: 7000 }, 10) }));
  await h.admin('POST', '/admin/wheel/grant-tokens', { userId: ug.uid, count: 4 }, 'ug'); const w0 = await h.balance(ug);
  r = await h.post(ug, '/wheel/spin', { requestId: h.uniq() }); h.ok(r.s === 200 && r.j.prize.amount === 7000 && r.j.balance === w0 + 7000, 'a cash prize is paid', r.j);
  let tx = (await h.get(ug, '/transactions')).j.transactions; h.ok(tx.some(t => t.type === 'wheel' && t.amount === 7000), 'with a ledger row', tx.map(t => t.type));
  // same request id in parallel => one spin, one token, one prize
  const rid = h.uniq(), par = await Promise.all(Array.from({ length: 6 }, () => h.post(ug, '/wheel/spin', { requestId: rid })));
  h.ok(par.every(x => x.s === 200), 'all parallel answers succeed', par.map(x => x.j)); h.eq(await h.balance(ug), w0 + 14000, 'ONE more prize for six identical taps'); h.eq((await h.account(ug)).wheelTokens, 2, 'ONE more token consumed');
  // parallel different ids, 2 tokens left
  const par2 = await Promise.all(Array.from({ length: 5 }, () => h.post(ug, '/wheel/spin', { requestId: h.uniq() })));
  h.eq(par2.filter(x => x.s === 200).length, 2, 'two tokens = exactly two successful spins of five'); h.ok(par2.filter(x => x.s !== 200).every(x => x.j.code === 'NO_TOKEN'), 'the others get NO_TOKEN');
  h.eq(await h.balance(ug), w0 + 28000, 'wallet = four prizes in total');
  // winners list: masked
  r = await h.get(ug, '/wheel/winners'); h.ok(r.j.winners.length >= 5 && r.j.winners.every(w => /\*\*\*/.test(w.name) && !w.name.includes('770100001')), 'winners are listed with masked names', r.j.winners.slice(0, 2));
  r = await h.get(ci, '/wheel/winners'); h.eq(r.j.winners.length, 0, "the other country's winners are not shown");
  r = await h.get(ug, '/wheel/history'); h.ok(r.j.spins.length >= 5, 'my own history');
  // daily winners cap
  await h.cfg(ug, 'ug', 'wheel', Object.assign((await h.fullConfig('ug')).wheel, { dailyWinnersCap: 2 }));
  const w2 = await h.balance(ug);
  await h.admin('POST', '/admin/wheel/grant-tokens', { userId: ug.uid, count: 3 }, 'ug');
  const capped = await Promise.all(Array.from({ length: 3 }, () => h.post(ug, '/wheel/spin', { requestId: h.uniq() })));
  h.ok(capped.filter(x => x.s === 200).length <= 2, 'the cap holds under parallel spins');
  r = await h.get(ug, '/wheel/status'); h.ok(r.j.drawFull === true && r.j.winnersToday >= 2, 'status says the draw is full', r.j);
  const left = r.j.tokens; r = await h.post(ug, '/wheel/spin', { requestId: h.uniq() }); h.ok(r.s === 400 && r.j.code === 'DRAW_FULL', 'refused once the winners are complete', r.j);
  h.eq((await h.get(ug, '/wheel/status')).j.tokens, left, 'and the token is NOT consumed');
  await h.cfg(ug, 'ug', 'wheel', Object.assign((await h.fullConfig('ug')).wheel, { dailyWinnersCap: 0 }));

  // ── crypto draw follows the chances ──
  const sec = Array.from({ length: 10 }, (_, i) => i < 2 ? { type: 'cash', amount: 100 * (i + 1), weight: i === 0 ? 75 : 25 } : { type: 'cash', amount: 0, weight: 0 });
  await h.cfg(ug, 'ug', 'wheel', Object.assign((await h.fullConfig('ug')).wheel, { sections: sec }));
  const dr = await h.signup(h.UG(4), {}); await h.admin('POST', '/admin/wheel/grant-tokens', { userId: dr.uid, count: 50 }, 'ug');
  await h.admin('POST', '/admin/wheel/grant-tokens', { userId: dr.uid, count: 50 }, 'ug'); await h.admin('POST', '/admin/wheel/grant-tokens', { userId: dr.uid, count: 50 }, 'ug').catch(() => {});
  const hits = [0, 0, 0]; let done = 0;
  for (let i = 0; i < 100; i++) { const x = await h.post(dr, '/wheel/spin', { requestId: h.uniq() }); if (x.s === 200) { done++; hits[x.j.sectionIndex <= 1 ? x.j.sectionIndex : 2]++; } }
  h.ok(done >= 90 && hits[2] === 0 && hits[0] > hits[1] * 1.5 && hits[1] > 5, 'the draw only lands on sections with a chance, about 75 / 25', { done, hits });

  // ── automatic tokens: purchase and referrals ──
  const prods = (await h.call('GET', '/public/products?region=ug')).j.products, big = prods[2], small = prods[0];
  await h.cfg(ug, 'ug', 'wheel', Object.assign((await h.fullConfig('ug')).wheel, { purchaseTokens: { minPrice: big.price, tokens: 2 }, referralTokens: { every: 2, tokens: 1 }, sections: sections({ type: 'cash', amount: 1 }, 1) }));
  const buyer = await h.signup(h.UG(5), { fund: 3000000 });
  r = await h.post(buyer, '/invest/create', { tierKey: small.key }); await h.sleep(500); h.eq((await h.account(buyer)).wheelTokens, 0, 'a product below the threshold gives no tokens');
  r = await h.post(buyer, '/invest/create', { tierKey: big.key }); h.ok(r.s === 200, 'buy the big one', r.j); await h.sleep(500); h.eq((await h.account(buyer)).wheelTokens, 2, 'a product at or above the threshold gives 2 tokens');
  const boss = await h.signup(h.UG(6), {}), f1 = await h.signup(h.UG(7), { fund: 400000, ref: boss.refCode }), f2 = await h.signup(h.UG(8), { fund: 400000, ref: boss.refCode });
  await h.post(f1, '/invest/create', { tierKey: small.key }); await h.sleep(500); h.eq((await h.account(boss)).wheelTokens, 0, 'one paying referral is not enough');
  await h.post(f2, '/invest/create', { tierKey: small.key }); await h.sleep(500); h.eq((await h.account(boss)).wheelTokens, 1, 'two paying referrals give one token');
  await h.post(f2, '/invest/create', { tierKey: small.key }); await h.sleep(500); h.eq((await h.account(boss)).wheelTokens, 1, 'a second purchase by the same referral does not repeat it');

  // ── a code only lives for its own draw day ──
  const late = await h.signup(h.UG(9), {}); r = await h.admin('POST', '/admin/wheel/codes/generate', { count: 2, validDate: '2027-03-10' }, 'ug'); const lateCodes = r.j.codes;
  r = await h.post(late, '/wheel/activate', { code: lateCodes[0] }); h.eq(r.s, 200, 'activated today');
  await h.setNow('2027-03-10T21:00:05Z');   // Kampala 00:00:05 on the 11th
  r = await h.get(late, '/wheel/status'); h.eq(r.j.tokens, 0, "yesterday's code token died at midnight (the country's midnight)");
  r = await h.post(late, '/wheel/activate', { code: lateCodes[1] }); h.ok(r.s === 400 && r.j.code === 'CODE_EXPIRED', 'an old code is expired', r.j);
  r = await h.get(ug, '/wheel/status'); h.ok(r.j.drawOpen === false && r.j.drawAt === Date.parse('2027-03-11T16:00:00Z'), 'a new day: the draw is closed again until 19:00', r.j);
  // staff view
  r = await h.admin('GET', '/admin/wheel/spins?wins=1', null, 'ug'); h.ok(r.j.spins.length > 5 && r.j.spins[0].phone, 'admin winners log', r.j.spins.length);
  r = await h.admin('GET', '/admin/features/reports', null, 'ug'); h.ok(r.j.tokens.issued > 100 && r.j.tokens.used > 50 && r.j.codes.used === 3 && r.j.wheel.wins > 5, 'dashboard report numbers', r.j);
  r = await h.admin('POST', '/admin/wheel/codes/delete', { validDate: '2027-03-11', all: true }, 'ug'); h.eq(r.j.deleted, 2, 'unused codes of a day can be deleted');
  await h.finish('lucky draw');
} catch (e) { await h.fail(e); } })();
