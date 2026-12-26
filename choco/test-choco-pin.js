'use strict';
// WITHDRAWAL PIN (real server): an admin switch per country, 4-6 digits hashed with scrypt, required on a withdrawal when on, lockout after 5 wrong tries for
// 15 minutes (also under parallel guesses), change needs the old PIN, reset by the admin (OTP reset is unavailable while the SMS check is switched off).
const { harness } = require('./test-choco-lib'), h = harness('pin');
const FRENCH = /[àâçéèêëîïôùûœ]|\b(vous|votre|code)\b/i;
(async () => { try {
  await h.start();
  const ug = await h.signup(h.UG(1), { fund: 2000000 }), ci = await h.signup(h.CI(1), { fund: 2000000 });
  await h.admin('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 1000, withdrawMultiple: 0, maxWithdraw: 1000000 } }, 'ug');
  await h.admin('POST', '/admin/settings/update', { settings: { requireInvestToWithdraw: false, minWithdraw: 1000, withdrawMultiple: 0, maxWithdraw: 1000000 } }, 'ci');
  await h.post(ug, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: ug.phone }); await h.post(ci, '/bank/save', { holder: 'T H', network: 'Wave', phone: ci.phone });
  const wd = (m, extra) => h.post(m, '/withdraw/request', Object.assign({ amount: 10000, network: m.region === 'ug' ? 'MTN Mobile Money' : 'Wave', phone: m.phone }, extra || {}));
  // one withdrawal may wait at a time: the admin rejects (refunds) the waiting ones between steps
  const clearW = async m => { const l = (await h.admin('POST', '/admin/withdrawals/list', {}, m.region)).j.withdrawals.filter(w => w.userId === m.uid && w.status === 'pending'); for (const w of l) await h.admin('POST', '/admin/withdraw/reject', { withdrawalId: w.id, reason: 'test' }, m.region); return l.length; };
  // switch off: withdrawals need no PIN
  let r = await h.get(ug, '/account/withdrawal-pin'); h.ok(r.j.required === false && r.j.set === false && r.j.locked === false, 'off and not set by default', r.j);
  r = await wd(ug); h.ok(r.s === 200, 'withdrawal without a PIN while the switch is off', r.j); h.eq(await clearW(ug), 1, 'rejected for the next steps');
  // switch on for Uganda only
  r = await h.admin('POST', '/admin/features/config', { section: 'pin', value: { required: true } }, 'ug'); h.eq(r.s, 200, 'switch on for Uganda');
  r = await h.get(ug, '/account/withdrawal-pin'); h.eq(r.j.required, true, 'Uganda requires it'); r = await h.get(ci, '/account/withdrawal-pin'); h.eq(r.j.required, false, 'Cote d Ivoire does not');
  h.eq((await h.call('GET', '/public/settings?region=ug')).j.settings.withdrawalPinRequired, true, 'public settings carry the switch');
  r = await h.admin('POST', '/admin/settings/update', { settings: { withdrawalPinRequired: false } }, 'ug'); h.ok(r.s >= 400, 'the plain settings route cannot flip it');
  r = await wd(ug); h.ok(r.s === 400 && r.j.code === 'PIN_NOT_SET' && /Set your withdrawal PIN/.test(r.j.message), 'a member without a PIN is told to set one', r.j);
  r = await wd(ci); h.ok(r.s === 200, 'Cote d Ivoire is unaffected', r.j); await clearW(ci);
  // setting
  for (const [pin, code] of [['123', 'INVALID_PIN'], ['1234567', 'INVALID_PIN'], ['123456', 'INVALID_PIN'], ['12345', 'INVALID_PIN'], ['12ab', 'INVALID_PIN'], ['', 'INVALID_PIN'], ['1111', 'WEAK_PIN'], ['0000', 'WEAK_PIN']]) { r = await h.post(ug, '/account/withdrawal-pin', { pin }); h.ok(r.s === 400 && r.j.code === code, 'refuse PIN "' + pin + '"', r.j); }
  r = await h.post(ug, '/account/withdrawal-pin', { pin: '4821' }); h.eq(r.s, 200, 'set 4821');
  r = await h.get(ug, '/account/withdrawal-pin'); h.eq(r.j.set, true, 'now set'); h.eq((await h.account(ug)).withdrawalPinSet, true, '/account says so');
  const doc = await (async () => { let out; await h.withDb(async st => { out = await st.collection('users').findOne({ _id: ug.uid }); }); return out; })();
  h.ok(doc.transactionPinHash && !String(doc.transactionPinHash).includes('4821') && /scrypt|\$|:/.test(String(doc.transactionPinHash)), 'stored hashed, not in clear', String(doc.transactionPinHash).slice(0, 12));
  h.ok(!JSON.stringify((await h.get(ug, '/account')).j).includes(String(doc.transactionPinHash)), 'the hash never reaches the app');
  // withdraw
  r = await wd(ug); h.ok(r.s === 400 && r.j.code === 'PIN_REQUIRED', 'a withdrawal without the PIN is refused', r.j);
  r = await wd(ug, { pin: '9999' }); h.ok(r.s === 400 && r.j.code === 'WRONG_PIN', 'a wrong PIN is refused', r.j);
  const before = await h.balance(ug);
  r = await wd(ug, { pin: '4821' }); h.ok(r.s === 200, 'the right PIN works', r.j); h.ok((await h.balance(ug)) < before, 'and the wallet is debited'); await clearW(ug);
  // change
  r = await h.post(ug, '/account/withdrawal-pin', { pin: '5555' }); h.ok(r.s === 400, 'changing it needs the old PIN', r.j);
  r = await h.post(ug, '/account/withdrawal-pin', { pin: '5532', oldPin: '0000' }); h.ok(r.s === 400 && r.j.code === 'WRONG_PIN', 'wrong old PIN', r.j);
  r = await h.post(ug, '/account/withdrawal-pin', { pin: '5532', oldPin: '4821' }); h.eq(r.s, 200, 'changed');
  r = await wd(ug, { pin: '4821' }); h.eq(r.j.code, 'WRONG_PIN', 'the old one no longer works');
  // lockout: the change reset the counter: 4821 was wrong try 1, so three more are wrong tries 2-4 and the next is the fifth.
  for (let i = 0; i < 3; i++) { r = await wd(ug, { pin: '1357' }); h.eq(r.j.code, 'WRONG_PIN', 'wrong try ' + (i + 2)); }
  r = await wd(ug, { pin: '1357' }); h.ok(r.s === 400 && r.j.code === 'LOCKED' && /15 minute|14 minute/.test(r.j.message) && r.j.lockedUntil > Date.now(), 'the fifth wrong try locks for 15 minutes', r.j);
  r = await wd(ug, { pin: '5532' }); h.eq(r.j.code, 'LOCKED', 'even the right PIN is refused while locked');
  r = await h.get(ug, '/account/withdrawal-pin'); h.ok(r.j.locked === true && r.j.lockedUntil > Date.now(), 'the status shows the lock', r.j);
  await h.setNow(new Date(Date.now() + 16 * 60000).toISOString());
  r = await h.get(ug, '/account/withdrawal-pin'); h.eq(r.j.locked, false, 'the lock ends after 15 minutes');
  r = await wd(ug, { pin: '5532' }); h.eq(r.s, 200, 'and the member can withdraw again');
  // parallel guesses: no more than 5 are ever "wrong"; the rest are LOCKED, or turned away (429) while another withdrawal of the same member is being handled
  const par = await h.signup(h.UG(2), { fund: 100000 }); await h.post(par, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: par.phone }); await h.post(par, '/account/withdrawal-pin', { pin: '2468' });
  const guesses = await Promise.all(Array.from({ length: 12 }, (_, i) => wd(par, { pin: String(1000 + i * 7) })));
  h.ok(guesses.filter(g => g.j.code === 'WRONG_PIN').length <= 5 && (guesses.filter(g => g.j.code === 'LOCKED').length >= 1 || guesses.filter(g => g.j.code === 'WRONG_PIN').length < 5) && guesses.every(g => g.s !== 200), 'parallel guesses cannot exceed 5 tries', guesses.map(g => g.j.code));
  const pb = await h.balance(par); h.eq(pb, 100000 + 30000, 'no withdrawal went through (balance = deposit + welcome bonus)');
  // admin reset
  r = await h.admin('POST', '/admin/user/clear-withdrawal-pin', { userId: par.uid }, 'ug'); h.eq(r.s, 200, 'admin clears the PIN');
  r = await h.get(par, '/account/withdrawal-pin'); h.ok(r.j.set === false && r.j.locked === false, 'cleared and unlocked', r.j);
  r = await h.post(par, '/account/withdrawal-pin', { pin: '8642' }); h.eq(r.s, 200, 'the member sets a new one without the old');
  // the switch off again: a member who has a PIN is still asked for it, one without is not
  r = await h.admin('POST', '/admin/features/config', { section: 'pin', value: { required: false } }, 'ug'); h.eq(r.s, 200, 'switch off again');
  r = await wd(par); h.ok(r.s === 400 && r.j.code === 'PIN_REQUIRED', 'switch off: a member who set a PIN is still asked for it', r.j);
  r = await wd(par, { pin: '8642' }); h.eq(r.s, 200, 'and it works with the PIN'); await clearW(par);
  // SMS reset is closed while the SMS check is off in this build
  r = await h.post(par, '/account/withdrawal-pin/reset', { pin: '8642', ticket: 'x' }); h.ok(r.s === 503 && r.j.code === 'OTP_DISABLED', 'OTP reset is unavailable while SMS verification is off', r.j);
  // French
  await h.admin('POST', '/admin/features/config', { section: 'pin', value: { required: true } }, 'ci');
  r = await wd(ci); h.ok(r.s === 400 && r.j.code === 'PIN_NOT_SET' && /code PIN/.test(r.j.message) && FRENCH.test(r.j.message), 'French in Cote d Ivoire', r.j);
  r = await h.post(ci, '/account/withdrawal-pin', { pin: '12' }); h.ok(/^Le code PIN doit comporter/.test(r.j.message), 'French validation message', r.j);
  await h.post(ci, '/account/withdrawal-pin', { pin: '9753' }); r = await wd(ci, { pin: '1111' }); h.ok(r.j.code === 'WRONG_PIN' && /incorrect/i.test(r.j.message) && FRENCH.test(r.j.message) === true || /Code PIN incorrect/.test(r.j.message), 'French wrong PIN', r.j);
  await h.finish('withdrawal PIN');
} catch (e) { await h.fail(e); } })();
