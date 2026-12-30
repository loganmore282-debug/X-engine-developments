#!/usr/bin/env node
/**
 * Runs the real platform code (accounts, plans, MarzPay payments, subscription, admin, settings, symbols) against an
 * in-memory database and a pretend MarzPay, through the real HTTP routes.
 */
'use strict';
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb();
stubDb(db);

const { app, setMarzForTests } = require('./server');
const billing = require('./billing');
const settingsLib = require('./settings');
const symbols = require('./symbols');

let bad = 0;
const ck = (ok, label) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + label); };
const DAY = 86400000;

function fakeMarz() {
  const calls = { collect: [], status: [] };
  const state = {};
  let n = 0; let failNext = false;
  return {
    calls, state, failNext: () => { failNext = true; },
    async configured() { return true; },
    async collect(args) { calls.collect.push(args); if (failNext) { failNext = false; return { ok: false, message: 'Insufficient funds' }; } const uuid = 'uuid-' + (++n); state[uuid] = 'pending'; return { ok: true, uuid, message: '' }; },
    async status(uuid) { calls.status.push(uuid); return state[uuid] || ''; },
  };
}

(async () => {
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (url, body, token, extra = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...extra }, body: JSON.stringify(body || {}) });
  const get = (url, token) => fetch(base + url, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  const j = async (r) => r.json();
  const marz = fakeMarz();
  setMarzForTests(marz);

  console.log('— plans, symbols, phone numbers —');
  ck(billing.cleanPlans(billing.DEFAULT_PLANS).ok, 'the starting plans are valid');
  ck(!billing.cleanPlans([{ id: 'a', name: 'x', price: 10, days: 30 }]).ok, 'a price under 500 is refused');
  ck(!billing.cleanPlans([{ id: 'a', name: 'x', price: 1000, days: 0 }]).ok, 'a plan of 0 days is refused');
  ck(!billing.cleanPlans([{ id: 'a', name: 'x', price: 1000, days: 30 }, { id: 'a', name: 'y', price: 1000, days: 30 }]).ok, 'two plans with the same code are refused');
  ck(billing.mobileMoneyPhone('0772 123 456').intl === '+256772123456', 'a local MTN number becomes +256…');
  ck(!billing.mobileMoneyPhone('0112345678').ok, 'a landline is refused');
  ck(symbols.DEFAULT_SYMBOLS.map((s) => s.name).join() === 'XAUUSD,EURUSD,GBPUSD,USDJPY,USDCHF,AUDUSD,USDCAD,NZDUSD,US30,NAS100', 'ten pairs: the seven majors, gold and two indices');
  { const eight = 'XAUUSD,EURUSD,GBPUSD,USDJPY,GBPJPY,US30,NAS100,BTCUSD'.split(',').map((name) => ({ name, enabled: true })); const n = (s) => symbols.symbolList(s).length;
    ck(n({ symbols: eight }) === 10 && n({ symbols: eight, symbolsSet: true }) === 10 && n({ symbols: eight, symbolsSet: symbols.LIST }) === 8, 'a list saved before the change to major pairs gives way to it, one saved since then stays'); }
  ck(!symbols.cleanSymbols([{ name: 'EUR USD' }]).ok, 'a symbol name with a space is refused');
  ck(!symbols.cleanSymbols([{ name: 'EURUSD' }, { name: 'eurusd' }]).ok, 'the same symbol twice is refused');
  ck(!symbols.cleanSymbols([{ name: 'EURUSD', enabled: false }]).ok, 'every symbol switched off is refused');

  console.log('— accounts —');
  ck((await get('/health')).status === 200, 'health answers');
  const bads = await post('/auth/register', { name: 'Amina', phone: '12', password: 'secret1', acceptRisk: true });
  ck(bads.status === 400, 'a bad phone number is refused');
  const reg = await j(await post('/auth/register', { name: 'Amina Nakato', phone: '0772 123 456', password: 'secret1', acceptRisk: true }));
  ck(reg.status === 'success' && reg.token && reg.user.name === 'Amina Nakato' && reg.user.subscribed === false, 'registering works and starts with no subscription');
  ck(!JSON.stringify(reg).includes('passwordHash'), 'the password hash is never sent');
  ck((await post('/auth/register', { name: 'Again', phone: '+256772123456', password: 'secret1', acceptRisk: true })).status === 409, 'the same number in another format is the same account');
  const stored = await db.collection('users').findOne({ phone: '+256772123456' });
  ck(stored && stored.country === 'UG' && /^\$2[aby]\$12\$/.test(stored.passwordHash), 'the password is stored as bcrypt');
  ck((await post('/auth/login', { phone: '0772123456', password: 'wrong' })).status === 401, 'a wrong password is refused');
  const login = await j(await post('/auth/login', { phone: '+256772123456', password: 'secret1' }));
  ck(login.status === 'success' && login.token, 'signing in works with any form of the number');
  ck((await get('/me', reg.token)).status === 401, 'one device at a time: the first sign-in is signed out by the second');
  const me = await j(await get('/me', login.token));
  ck(me.user.phone === '+256772123456' && me.user.phoneDisplay === '+256 772 123456', '/me answers for the signed-in user');
  ck((await get('/me')).status === 401, '/me without a token is refused');

  console.log('— numbers from every country, and email —');
  const loginGuardLib = require('./login-guard'); let hop = 0; const xpost = (u, b, t) => post(u, b, t, { 'X-Forwarded-For': '10.9.8.' + (++hop) });   // every call from its own address, so the per-address limit stays out of the way
  const reg2 = async (b) => { const r = await xpost('/auth/register', { name: 'World Tester', password: 'secret1', acceptRisk: true, ...b }); return { s: r.status, ...(await j(r)) }; };
  const uk = await reg2({ phone: '07911 123456', country: 'GB', email: ' World@Example.COM ' });
  ck(uk.s === 200 && uk.user.phone === '+447911123456' && uk.user.country === 'GB' && uk.user.email === 'world@example.com', 'a UK number typed locally with the UK chosen is stored internationally, and the email is tidied');
  ck((await reg2({ phone: '0712345678', country: 'KE' })).user.phone === '+254712345678', 'a Kenyan number');
  ck((await reg2({ phone: '0712345678', country: 'UG' })).user.phone === '+256712345678', 'the same local digits in Uganda are a different person');
  ck((await reg2({ phone: '+447911123456' })).s === 409, 'the same number again is refused');
  const dupMail = await reg2({ phone: '0772999888', email: 'WORLD@example.com' }); ck(dupMail.s === 409 && /email/.test(dupMail.message), 'the same email again is refused, whatever its capitals');
  ck((await reg2({ phone: '0772999888', email: 'not-an-email' })).s === 400, 'a wrong email is refused');
  ck((await j(await xpost('/auth/login', { email: 'World@example.com', password: 'secret1' }))).user.phone === '+447911123456', 'signing in with the email works');
  ck((await xpost('/auth/login', { email: 'nobody@example.com', password: 'secret1' })).status === 401, 'an unknown email is refused');
  // accounts from before: the number is stored the local way
  const oldId = (await db.collection('users').insertOne({ name: 'Old Friend', phone: '0701222333', passwordHash: stored.passwordHash, status: 'active', createdAt: new Date() })).insertedId;
  const olds = []; for (const b of [{ phone: '0701222333' }, { phone: '0701222333', country: 'UG' }, { phone: '+256701222333' }, { phone: '701222333', country: 'UG' }]) { const r = await j(await xpost('/auth/login', { ...b, password: 'secret1' })); olds.push(r.user && r.user.id === String(oldId) ? r : null); }
  ck(olds.every(Boolean), 'an account from before still signs in, however the number is typed');
  ck((await reg2({ phone: '0701222333' })).s === 409, 'and nobody can register its number again');
  const oldTok = olds[3].token;
  ck((await xpost('/me/update', { name: 'Older Friend' }, oldTok)).status === 200, 'you can change your name');
  ck((await xpost('/me/update', { email: 'old@example.com' }, oldTok)).status === 403 && (await xpost('/me/update', { email: 'old@example.com', password: 'nope99' }, oldTok)).status === 403, 'adding an email needs the right password');
  ck((await j(await xpost('/me/update', { email: 'world@example.com', password: 'secret1' }, oldTok))).message.includes('another account'), 'an email of another account is refused');
  const upd = await j(await xpost('/me/update', { email: 'old@example.com', password: 'secret1' }, oldTok)); ck(upd.user.email === 'old@example.com' && upd.user.name === 'Older Friend', 'the email is saved');
  ck((await xpost('/me/update', { name: 'x' })).status === 401, 'only when signed in');
  // wrong tries are counted per account: email and phone share one counter
  for (let i = 0; i < 10; i++) loginGuardLib.recordFailure('0701222333');
  ck((await xpost('/auth/login', { email: 'old@example.com', password: 'secret1' })).status === 429, 'a locked account is locked for the email too'); loginGuardLib.clear('0701222333');
  await db.collection('users').deleteMany({ name: { $in: ['World Tester', 'Older Friend'] } });

  console.log('— plans and paying —');
  const T = login.token;
  const plans = await j(await get('/plans'));
  ck(plans.plans.length === 1 && plans.plans[0].id === 'year' && plans.plans[0].days === 365 && plans.plans[0].usd === 120 && plans.paymentsEnabled === false, 'the starting plan is the annual activation (365 days), payments are off until the owner opens them');
  ck((await post('/payments/start', { planId: '1m', phone: '0772123456' }, T)).status === 400, 'paying is refused while payments are off');

  // The admin signs in and opens payments.
  const adminLogin = await j(await post('/admin/login', { key: process.env.ADMIN_KEY }));
  const A = { Authorization: 'Bearer ' + adminLogin.token };
  const apost = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...A }, body: JSON.stringify(body || {}) });
  ck(adminLogin.status === 'success' && adminLogin.token, 'the admin signs in with the key');
  ck((await post('/admin/users/list', {})).status === 401, 'admin routes refuse a request with no admin token');
  ck((await post('/admin/users/list', {}, T)).status === 401, 'a normal user token is not an admin token');
  const noKey = await apost('/admin/settings/save', { paymentsEnabled: true });
  ck(noKey.status === 400, 'payments cannot be switched on without a MarzPay key');
  const save = await apost('/admin/settings/save', { paymentsEnabled: true, marzpayKey: 'user:secret-key', brandName: 'Pip Pilot', supportPhone: '0700000000',
    plans: [{ id: '1m', name: '1 month', price: 50000, usd: 15, days: 30 }, { id: '3m', name: '3 months', price: 135000, usd: 40, days: 90 }] });
  ck(save.status === 200, 'the admin saves payments on with a key');
  const got = await j(await apost('/admin/settings/get', {}));
  ck(got.settings.marzpayKeySet === true && !JSON.stringify(got).includes('secret-key'), 'the MarzPay key is never sent back to the panel');
  const pub = await j(await get('/config'));
  ck(pub.config.brandName === 'Pip Pilot' && pub.config.paymentsEnabled === true && !JSON.stringify(pub).includes('secret-key'), 'the public config shows the brand name and no secrets');
  ck((await apost('/admin/settings/save', { plans: [{ id: 'x', name: 'Bad', price: 5, days: 30 }] })).status === 400, 'a bad plan list is refused');

  ck((await post('/payments/start', { planId: 'nope', phone: '0772123456' }, T)).status === 400, 'an unknown plan is refused');
  ck((await post('/payments/start', { planId: '1m', phone: '0112345678' }, T)).status === 400, 'a non mobile money number is refused');
  const start = await j(await post('/payments/start', { planId: '1m', phone: '0772123456', amount: 1 }, T));
  ck(start.status === 'success' && start.payment.status === 'pending' && start.payment.days === 30, 'a payment starts pending for the plan\'s days');
  ck(marz.calls.collect.length === 1 && marz.calls.collect[0].amount === 50000, 'the server charged the PLAN price, not anything the browser sent');
  const again = await j(await post('/payments/start', { planId: '1m', phone: '0772123456' }, T));
  ck(again.payment.id === start.payment.id && marz.calls.collect.length === 1, 'a double tap resumes the waiting payment instead of charging twice');

  ck((await j(await get('/payments/' + start.payment.id + '/status', T))).payment.status === 'pending', 'still pending before the phone approves');
  const uuid = Object.keys(marz.state)[0];
  const user0 = await db.collection('users').findOne({ phone: '+256772123456' });
  ck(!billing.hasSubscription(user0), 'no subscription before the money arrives');
  // A fake "paid" webhook must not grant anything: MarzPay itself still says pending.
  await post('/payments/callback', { transaction: { reference: marz.calls.collect[0].reference, status: 'completed' } });
  ck(!billing.hasSubscription(await db.collection('users').findOne({ phone: '+256772123456' })), 'a webhook that SAYS paid grants nothing while MarzPay says pending');
  // The money arrives; the webhook and the status check race.
  marz.state[uuid] = 'paid';
  const [r1, r2, r3] = await Promise.all([
    post('/payments/callback', { transaction: { reference: marz.calls.collect[0].reference } }),
    get('/payments/' + start.payment.id + '/status', T),
    get('/payments/' + start.payment.id + '/status', T),
  ]);
  ck(r1.status === 200 && r2.status === 200 && r3.status === 200, 'the webhook and two status checks all answer');
  const paid = await j(await get('/payments/' + start.payment.id + '/status', T));
  ck(paid.payment.status === 'paid' && paid.user.subscribed === true, 'the payment is paid and the user is subscribed');
  const user1 = await db.collection('users').findOne({ phone: '+256772123456' });
  const days1 = (new Date(user1.subscriptionUntil).getTime() - Date.now()) / DAY;
  ck(days1 > 29.9 && days1 < 30.1, 'exactly 30 days were granted, once, even though three callers raced');

  // Paying again while subscribed adds days on top.
  marz.calls.collect.length = 0;
  const second = await j(await post('/payments/start', { planId: '3m', phone: '0772123456' }, T));
  marz.state[Object.keys(marz.state)[1]] = 'paid';
  await get('/payments/' + second.payment.id + '/status', T);
  const user2 = await db.collection('users').findOne({ phone: '+256772123456' });
  const days2 = (new Date(user2.subscriptionUntil).getTime() - Date.now()) / DAY;
  ck(days2 > 119.9 && days2 < 120.1, 'paying again adds 90 days on top of the 30 left');
  const hist = await j(await get('/payments/mine', T));
  ck(hist.payments.length === 2 && hist.payments.every((p) => p.status === 'paid'), 'the payment history lists both payments');

  // Approved after the page was closed and no webhook came: the server itself finds out.
  const third = await j(await post('/payments/start', { planId: '1m', phone: '0772123456' }, T));
  const keys = Object.keys(marz.state); marz.state[keys[keys.length - 1]] = 'pending';
  ck((await billing.sweepMobile(marz)) >= 1 && (await db.collection('payments').findOne({ status: 'pending' })), 'the sweep asks, and pending stays pending');
  ck((await billing.sweepMobile(marz)) === 0, 'and does not ask again within 14 seconds');
  const other = await j(await post('/payments/start', { planId: '1m', phone: '0752123456' }, T));
  ck(other.payment.id !== third.payment.id, 'a corrected number gets its own request');
  marz.state[Object.keys(marz.state).pop()] = 'failed'; await billing.sweepMobile(marz, Date.now() + 15000);
  marz.state[keys[keys.length - 1]] = 'paid'; await billing.sweepMobile(marz, Date.now() + 40000);
  const st3 = await j(await get('/payments/' + third.payment.id + '/status', T));
  ck(st3.payment.status === 'paid' && st3.payment.phone === '0772123456', 'a late approval is found without a webhook');
  const okey = (await get('/config').then(j)).config; ck(okey.paymentsEnabled === true, 'open with a key');
  await apost('/admin/settings/save', { paymentsEnabled: false, clear: ['marzpayKey'] }); await db.collection('settings').updateOne({}, { $set: { paymentsEnabled: true } }); require('./settings').invalidate();
  ck((await get('/config').then(j)).config.paymentsEnabled === false && (await get('/plans').then(j)).paymentsEnabled === false, 'switched on without a key: the website is told it is closed');
  await apost('/admin/settings/save', { paymentsEnabled: true, marzpayKey: 'user:secret-key' });

  // A failed payment.
  marz.failNext();
  const bad1 = await post('/payments/start', { planId: '1m', phone: '0772123456' }, T);
  ck(bad1.status === 502, 'a refused collection says so');
  const rows = await db.collection('payments').find({}).toArray();
  ck(rows.some((p) => p.status === 'failed' && p.failureReason.includes('Insufficient funds')), 'and is saved as failed with MarzPay\'s reason');

  console.log('— admin —');
  const stats = await j(await apost('/admin/stats', {}));
  ck(stats.users === 1 && stats.subscribers === 1 && stats.payments.UGX.all === 235000, 'stats: users, subscribers and money received (50,000 + 135,000 + 50,000)');
  const list = await j(await apost('/admin/users/list', { q: '772123' }));
  ck(list.total === 1 && list.users[0].subscribed === true && !JSON.stringify(list).includes('passwordHash'), 'the user list finds by phone and never shows hashes');
  const uid = list.users[0].id;
  const give = await j(await apost('/admin/users/give-days', { id: uid, days: 7 }));
  ck(give.status === 'success', 'the admin can give free days');
  ck((await apost('/admin/users/give-days', { id: uid, days: 0 })).status === 400, 'zero days is refused');
  const pays = await j(await apost('/admin/payments/list', {}));
  ck(pays.payments.some((p) => p.manual && p.amount === 0), 'the free days are recorded as a payment of 0');
  ck((await apost('/admin/users/remove-sub', { id: uid })).status === 200 && !billing.hasSubscription(await db.collection('users').findOne({ phone: '+256772123456' })), 'removing a subscription works');
  const reset = await j(await apost('/admin/users/reset-password', { id: uid }));
  ck(reset.password && reset.password.length >= 8, 'the admin can reset a password');
  ck((await get('/me', T)).status === 401, 'a reset signs the user out everywhere');
  ck((await post('/auth/login', { phone: '0772123456', password: reset.password })).status === 200, 'and the new password works');
  ck((await apost('/admin/users/status', { id: uid, status: 'banned' })).status === 200, 'the admin can suspend a user');
  ck((await post('/auth/login', { phone: '0772123456', password: reset.password })).status === 403, 'a suspended user cannot sign in');

  console.log('— symbols —');
  const sym = await j(await get('/symbols'));
  ck(sym.symbols.length === 10 && sym.symbols[0].name === 'XAUUSD', 'users see the enabled symbols');
  const newList = symbols.symbolList(await settingsLib.getSettings()).map((s) => (s.name === 'US30' ? { ...s, enabled: false } : s)).concat([{ name: 'EURGBP', label: 'Euro / Pound', kind: 'forex' }]);
  ck((await apost('/admin/settings/save', { symbols: newList })).status === 200, 'the admin edits the symbol list');
  settingsLib.invalidate();
  const sym2 = await j(await get('/symbols'));
  ck(sym2.symbols.length === 10 && !sym2.symbols.some((s) => s.name === 'US30') && sym2.symbols.some((s) => s.name === 'EURGBP'), 'a disabled symbol disappears for users and a new one appears');
  await apost('/admin/settings/save', { legal: { operator: 'Pilot Ltd', country: 'Uganda', about: 'We trade too.\r\n<b>So</b> we built this.' } });
  ck((await settingsLib.getSettings()).legal.about === 'We trade too.\n b So /b  we built this.', 'the About us story keeps its line breaks and loses its tags');
  await apost('/admin/settings/save', { legal: { country: 'Kenya' } }); { const l = (await settingsLib.getSettings()).legal; ck(l.about.startsWith('We trade') && l.operator === 'Pilot Ltd' && l.country === 'Kenya', 'saving one legal field keeps the others'); }
  ck((await apost('/admin/settings/save', { legal: { about: 'x'.repeat(1501) } })).status === 400, 'a story that is too long is refused');
  ck((await apost('/admin/settings/save', { riskDefaults: { riskPercent: 50 } })).status === 200 && (await settingsLib.getSettings()).riskDefaults.riskPercent === 0.5, 'a silly risk setting is ignored, the safe value stays');

  const act = await j(await apost('/admin/activity', {}));
  ck(act.events.some((e) => e.action === 'Gave subscription days') && !JSON.stringify(act).includes('secret-key'), 'admin actions are logged and the key is not');

  server.close();
  console.log(bad ? `\n${bad} check(s) failed` : '\nall platform checks pass');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
