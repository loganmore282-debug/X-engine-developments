'use strict';
// Uganda Pay (the manual MTN / Airtel merchant-code recharge): the owner types a Merchant ID per network in the admin; a member picks a network, types the phone
// they pay from, is shown the Merchant ID, the account name and a dial code, pays on their own phone and taps "I have paid". That tap files the claim to the admin
// Recharges tab; ONLY the owner's Force-credit moves money. Until then the answer is "Payment not received yet".
const harness = require('./test-helpers/harness');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const h = await harness.start();
  const JJ = async (...a) => (await h.J(...a)).j;
  let fail = 0; const ok = (c, m) => { if (c) console.log('PASS ' + m); else { fail++; console.log('FAIL ' + m); } };
  try {
    await h.A('/admin/settings/update', { settings: { minDeposit: 10000, maxDeposit: 5000000, welcomeBonus: 0 } });
    const settings = async () => (await (await fetch(h.base + '/public/settings')).json()).settings;
    ok((await settings()).ugandaPay === false, 'no Merchant ID typed yet: Uganda Pay is not offered');
    // ── the admin saves the merchant codes ──
    const save = b => h.A('/admin/pay-channels/save', b);
    let r = await save({ kind: 'mtn', accountName: 'JULIET NABIFO', merchantCode: '52AB' });
    ok(r.status === 'error' && /3 to 12 digits/.test(r.message), 'a Merchant ID with letters is refused');
    r = await save({ kind: 'mtn', accountName: 'JULIET NABIFO', merchantCode: '52654001', ussd: '*165*3*abc#' });
    ok(r.status === 'error' && /digits/.test(r.message), 'a dial code with letters is refused');
    r = await save({ kind: 'mtn', accountName: 'JULIET NABIFO', merchantCode: '52654001', ussd: 'tel:*165#' });
    ok(r.status === 'error', 'a dial code that is not *...# is refused');
    r = await save({ kind: 'mtn', accountName: '', merchantCode: '52654001' });
    ok(r.status === 'error', 'the account name is required');
    r = await save({ kind: 'mtn', accountName: 'JULIET NABIFO' });
    ok(r.status === 'error', 'a row with neither a number nor a Merchant ID is refused');
    r = await save({ kind: 'mtn', accountName: 'JULIET NABIFO', merchantCode: ' 5265 4001 ' });
    ok(r.status === 'success', 'MTN Merchant ID saved (spaces are dropped): ' + (r.message || ''));
    r = await save({ kind: 'airtel', accountName: 'JOHN OKELLO', merchantCode: '6012345', active: false });
    ok(r.status === 'success', 'Airtel row saved (switched off)');
    let s = await settings();
    ok(s.ugandaPay === true && JSON.stringify(s.ugandaPayKinds) === '["mtn"]', 'only a network with an ON row and a Merchant ID is offered: ' + JSON.stringify(s.ugandaPayKinds));
    ok(!JSON.stringify(s).includes('52654001'), 'the Merchant ID is never sent in the public settings');
    const list = await h.A('/admin/pay-channels/list', {});
    const air = (list.channels || []).find(c => c.kind === 'airtel');
    r = await save({ id: air.id, kind: 'airtel', accountName: 'JOHN OKELLO', merchantCode: '6012345', active: true });
    ok(r.status === 'success', 'Airtel switched on');
    s = await settings(); ok(JSON.stringify(s.ugandaPayKinds) === '["mtn","airtel"]', 'both networks are offered');
    // ── a member orders ──
    const cap = await JJ('GET', '/auth/captcha'); const su = await JJ('POST', '/auth/signup', { phone: '256771110001', password: 'secret12', captchaId: cap.id, captchaCode: '0000' });
    const tok = su.token; ok(!!tok, 'member signed up'); await JJ('POST', '/register', {}, tok);
    const cap2 = await JJ('GET', '/auth/captcha'); const su2 = await JJ('POST', '/auth/signup', { phone: '256771110002', password: 'secret12', captchaId: cap2.id, captchaCode: '0000' });
    const tok2 = su2.token; await JJ('POST', '/register', {}, tok2);
    const bal = async t => (await JJ('GET', '/account', null, t)).account.walletBalance;
    const b0 = await bal(tok);
    const order = (body, t) => JJ('POST', '/deposit/ugpay/order', body, t || tok);
    ok((await JJ('POST', '/deposit/ugpay/order', { amount: 10000, kind: 'mtn', payer: '0769968158' })).status === 'error', 'an order needs a signed-in member');
    r = await order({ amount: 500, kind: 'mtn', payer: '0769968158' }); ok(r.status === 'error' && /Minimum/.test(r.message), 'below the minimum is refused: ' + r.message);
    r = await order({ amount: 10000.5, kind: 'mtn', payer: '0769968158' }); ok(r.status === 'error', 'an amount with cents is refused');
    await sleep(3100);
    r = await order({ amount: 10000, kind: 'visa', payer: '0769968158' }); ok(r.status === 'error', 'an unknown network is refused');
    await sleep(3100);
    r = await order({ amount: 10000, kind: 'mtn', payer: '12345' }); ok(r.status === 'error' && r.code === 'BAD_PHONE', 'a wrong phone number is refused');
    await sleep(3100);
    r = await order({ amount: 10000, kind: 'mtn', payer: '+256 769 968 158' });
    ok(r.status === 'success' && r.order, 'an MTN order is made: ' + (r.message || ''));
    const o1 = r.order;
    ok(o1.merchantCode === '52654001' && o1.accountName === 'JULIET NABIFO' && o1.network === 'MTN Mobile Money', 'the order shows the Merchant ID, the account name and the network');
    ok(o1.payer === '0769968158' && o1.amount === 10000, 'the number is kept the way it is typed to pay (0 + nine digits)');
    ok(o1.dial === '*165*3*52654001*10000*1#', 'the MTN dial code carries the Merchant ID and the amount: ' + o1.dial);
    ok(o1.expiresAt - Date.now() > 29 * 60000 && o1.expiresAt - Date.now() <= 30 * 60000 + 1000, 'the order lasts 30 minutes');
    ok(await bal(tok) === b0, 'ordering credits nothing');
    // ── looking without claiming ──
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: o1.depositId }, tok);
    ok(r.status === 'success' && r.state === 'open' && r.order && r.order.dial === o1.dial, 'opening the page again finds the same order, not yet claimed');
    ok((await JJ('POST', '/deposit/ugpay/check', { depositId: o1.depositId }, tok2)).status === 'error', 'another member cannot read the order');
    ok((await JJ('POST', '/deposit/ugpay/check', { depositId: 'nope' }, tok)).status === 'error', 'an unknown order is refused');
    let dl = (await h.A('/admin/deposits/list', {})).deposits || [];
    ok(dl.find(d => d.id === o1.depositId).status === 'pending', 'an order nobody claimed stays quietly pending');
    // ── "I have paid" ──
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: o1.depositId, claim: true }, tok);
    ok(r.status === 'success' && r.state === 'waiting' && r.message === 'Payment not received yet. Please try again later.', 'I have paid: "Payment not received yet" until the owner approves: ' + JSON.stringify(r));
    ok(await bal(tok) === b0, '... and the wallet is still untouched');
    dl = (await h.A('/admin/deposits/list', {})).deposits || [];
    const row = dl.find(d => d.id === o1.depositId);
    ok(row && row.status === 'review' && row.method === 'manual' && row.assignedNumber === '52654001' && row.senderPhone === '0769968158' && /52654001/.test(row.reviewReason) && /0769968158/.test(row.reviewReason), 'the admin Recharges tab holds the claim with the Merchant ID and the number it was paid from');
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: o1.depositId, claim: true }, tok);
    ok(r.state === 'wait', 'tapping again at once is told to wait');
    await sleep(4200);
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: o1.depositId, claim: true }, tok);
    ok(r.state === 'waiting' && r.message === 'Payment not received yet. Please try again later.', 'tapping later still says not received');
    const tx = (await JJ('GET', '/transactions', null, tok)).transactions || [];
    ok(tx.filter(t => t.depositId === o1.depositId).length === 1, 'one "Processing" row in the member\'s records, however often they tap');
    // ── the owner approves: the only thing that credits ──
    const fc = await h.A('/admin/deposit/force-credit', { depositId: o1.depositId });
    ok(fc.status === 'success', 'the owner force-credits: ' + (fc.message || ''));
    ok(await bal(tok) === b0 + 10000, 'the wallet got the amount');
    await Promise.all([1, 2, 3].map(() => h.A('/admin/deposit/force-credit', { depositId: o1.depositId })));
    ok(await bal(tok) === b0 + 10000, 'repeated approvals never credit twice');
    await sleep(4200);
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: o1.depositId, claim: true }, tok);
    ok(r.state === 'credited' && r.amount === 10000, 'the page now says credited');
    ok(await bal(tok) === b0 + 10000, 'checking after the credit credits nothing more');
    // ── Airtel: the default dial code is the Airtel menu; a template with holes fills them ──
    await sleep(3100);
    r = await order({ amount: 20000, kind: 'airtel', payer: '0742730382' });
    ok(r.status === 'success' && r.order.dial === '*185*9#' && r.order.merchantCode === '6012345', 'Airtel: the default dial code is the Airtel menu *185*9#');
    const o2 = r.order;
    r = await save({ id: air.id, kind: 'airtel', accountName: 'JOHN OKELLO', merchantCode: '6012345', ussd: '*185*9*{merchant}*{amount}#', active: true });
    ok(r.status === 'success', 'the owner sets a dial code with holes');
    await sleep(3100);
    r = await order({ amount: 20000, kind: 'airtel', payer: '0742730382' });
    ok(r.status === 'success' && r.order.dial === '*185*9*6012345*20000#', 'the holes are filled: ' + r.order.dial);
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: o2.depositId }, tok);
    ok(r.state === 'expired', 'a new order closes the member\'s earlier unclaimed one');
    // ── a rejected claim ──
    await sleep(3100);
    r = await order({ amount: 30000, kind: 'mtn', payer: '0769968158' }); const o4 = r.order;
    await JJ('POST', '/deposit/ugpay/check', { depositId: o4.depositId, claim: true }, tok);
    const rj = await h.A('/admin/deposit/reject', { depositId: o4.depositId, reason: 'No such payment' });
    ok(rj.status === 'success', 'the owner rejects a claim');
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: o4.depositId }, tok);
    ok(r.state === 'closed' && /customer service/.test(r.message), 'the member is told to contact customer service: ' + r.message);
    ok(await bal(tok) === b0 + 10000, 'a rejected claim credited nothing');
    // ── the member may not bury the owner's list ──
    const ids = [];
    for (let i = 0; i < 6; i++) { await sleep(3100); const x = await order({ amount: 10000 + i * 1000, kind: 'mtn', payer: '0769968158' }, tok2); ids.push(x.order && x.order.depositId); if (i < 5) { await sleep(4200 - 3100 > 0 ? 1200 : 0); const c = await JJ('POST', '/deposit/ugpay/check', { depositId: ids[i], claim: true }, tok2); if (c.state !== 'waiting') { ok(false, 'claim ' + i + ': ' + JSON.stringify(c)); } } }
    r = await JJ('POST', '/deposit/ugpay/check', { depositId: ids[5], claim: true }, tok2);
    ok(r.status === 'error' && /waiting to be checked/.test(r.message), 'a sixth claim waiting at once is refused: ' + (r.message || r.state));
    // ── a banned member cannot order ──
    const ban = await h.A('/admin/ban', { userId: su2.uid, action: 'ban', reason: 'test' });
    ok(ban.status === 'success', 'the owner suspends the member: ' + (ban.message || ''));
    await sleep(3100);
    r = await order({ amount: 10000, kind: 'mtn', payer: '0769968158' }, tok2); ok(r.status === 'error', 'a suspended member cannot start a payment: ' + (r.message || ''));
  } catch (e) { fail++; console.log('FAIL exception', e && e.stack || e); }
  await h.stop();
  console.log(fail ? fail + ' FAILED' : 'ALL PASSED'); process.exit(fail ? 1 : 0);
})();
