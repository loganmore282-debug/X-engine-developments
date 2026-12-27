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
  ck(symbols.DEFAULT_SYMBOLS.map((s) => s.name).join() === 'XAUUSD,EURUSD,GBPUSD,USDJPY,GBPJPY,US30,NAS100,BTCUSD', 'the default symbols are the owner\'s eight');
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
  const stored = await db.collection('users').findOne({ phone: '0772123456' });
  ck(stored && /^\$2[aby]\$12\$/.test(stored.passwordHash), 'the password is stored as bcrypt');
  ck((await post('/auth/login', { phone: '0772123456', password: 'wrong' })).status === 401, 'a wrong password is refused');
  const login = await j(await post('/auth/login', { phone: '+256772123456', password: 'secret1' }));
  ck(login.status === 'success' && login.token, 'signing in works with any form of the number');
  ck((await get('/me', reg.token)).status === 401, 'one device at a time: the first sign-in is signed out by the second');
  const me = await j(await get('/me', login.token));
  ck(me.user.phone === '0772123456', '/me answers for the signed-in user');
  ck((await get('/me')).status === 401, '/me without a token is refused');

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
  const user0 = await db.collection('users').findOne({ phone: '0772123456' });
  ck(!billing.hasSubscription(user0), 'no subscription before the money arrives');
  // A fake "paid" webhook must not grant anything: MarzPay itself still says pending.
  await post('/payments/callback', { transaction: { reference: marz.calls.collect[0].reference, status: 'completed' } });
  ck(!billing.hasSubscription(await db.collection('users').findOne({ phone: '0772123456' })), 'a webhook that SAYS paid grants nothing while MarzPay says pending');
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
  const user1 = await db.collection('users').findOne({ phone: '0772123456' });
  const days1 = (new Date(user1.subscriptionUntil).getTime() - Date.now()) / DAY;
  ck(days1 > 29.9 && days1 < 30.1, 'exactly 30 days were granted, once, even though three callers raced');

  // Paying again while subscribed adds days on top.
  marz.calls.collect.length = 0;
  const second = await j(await post('/payments/start', { planId: '3m', phone: '0772123456' }, T));
  marz.state[Object.keys(marz.state)[1]] = 'paid';
  await get('/payments/' + second.payment.id + '/status', T);
  const user2 = await db.collection('users').findOne({ phone: '0772123456' });
  const days2 = (new Date(user2.subscriptionUntil).getTime() - Date.now()) / DAY;
  ck(days2 > 119.9 && days2 < 120.1, 'paying again adds 90 days on top of the 30 left');
  const hist = await j(await get('/payments/mine', T));
  ck(hist.payments.length === 2 && hist.payments.every((p) => p.status === 'paid'), 'the payment history lists both payments');

  // A failed payment.
  marz.failNext();
  const bad1 = await post('/payments/start', { planId: '1m', phone: '0772123456' }, T);
  ck(bad1.status === 502, 'a refused collection says so');
  const rows = await db.collection('payments').find({}).toArray();
  ck(rows.some((p) => p.status === 'failed' && p.failureReason.includes('Insufficient funds')), 'and is saved as failed with MarzPay\'s reason');

  console.log('— admin —');
  const stats = await j(await apost('/admin/stats', {}));
  ck(stats.users === 1 && stats.subscribers === 1 && stats.payments.UGX.all === 185000, 'stats: users, subscribers and money received (50,000 + 135,000)');
  const list = await j(await apost('/admin/users/list', { q: '772123' }));
  ck(list.total === 1 && list.users[0].subscribed === true && !JSON.stringify(list).includes('passwordHash'), 'the user list finds by phone and never shows hashes');
  const uid = list.users[0].id;
  const give = await j(await apost('/admin/users/give-days', { id: uid, days: 7 }));
  ck(give.status === 'success', 'the admin can give free days');
  ck((await apost('/admin/users/give-days', { id: uid, days: 0 })).status === 400, 'zero days is refused');
  const pays = await j(await apost('/admin/payments/list', {}));
  ck(pays.payments.some((p) => p.manual && p.amount === 0), 'the free days are recorded as a payment of 0');
  ck((await apost('/admin/users/remove-sub', { id: uid })).status === 200 && !billing.hasSubscription(await db.collection('users').findOne({ phone: '0772123456' })), 'removing a subscription works');
  const reset = await j(await apost('/admin/users/reset-password', { id: uid }));
  ck(reset.password && reset.password.length >= 8, 'the admin can reset a password');
  ck((await get('/me', T)).status === 401, 'a reset signs the user out everywhere');
  ck((await post('/auth/login', { phone: '0772123456', password: reset.password })).status === 200, 'and the new password works');
  ck((await apost('/admin/users/status', { id: uid, status: 'banned' })).status === 200, 'the admin can suspend a user');
  ck((await post('/auth/login', { phone: '0772123456', password: reset.password })).status === 403, 'a suspended user cannot sign in');

  console.log('— symbols —');
  const sym = await j(await get('/symbols'));
  ck(sym.symbols.length === 8 && sym.symbols[0].name === 'XAUUSD', 'users see the eight enabled symbols');
  const newList = symbols.symbolList(await settingsLib.getSettings()).map((s) => (s.name === 'BTCUSD' ? { ...s, enabled: false } : s)).concat([{ name: 'AUDUSD', label: 'Aussie', kind: 'forex' }]);
  ck((await apost('/admin/settings/save', { symbols: newList })).status === 200, 'the admin edits the symbol list');
  settingsLib.invalidate();
  const sym2 = await j(await get('/symbols'));
  ck(sym2.symbols.length === 8 && !sym2.symbols.some((s) => s.name === 'BTCUSD') && sym2.symbols.some((s) => s.name === 'AUDUSD'), 'a disabled symbol disappears for users and a new one appears');
  ck((await apost('/admin/settings/save', { riskDefaults: { riskPercent: 50 } })).status === 200 && (await settingsLib.getSettings()).riskDefaults.riskPercent === 0.5, 'a silly risk setting is ignored, the safe value stays');

  const act = await j(await apost('/admin/activity', {}));
  ck(act.events.some((e) => e.action === 'Gave subscription days') && !JSON.stringify(act).includes('secret-key'), 'admin actions are logged and the key is not');

  server.close();
  console.log(bad ? `\n${bad} check(s) failed` : '\nall platform checks pass');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
