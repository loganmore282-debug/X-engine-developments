// Trading bot platform: Stage 1 backend. Accounts (name + phone + password), plans paid by mobile money (MarzPay),
// the subscription that payment buys, and an admin API. The bot runner itself is a later stage.
'use strict';
const express = require('express');
const crypto = require('crypto');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const { ObjectId } = require('mongodb');
const { connect, getDb } = require('./db');
const { parsePhone, findByPhone, displayPhone, normalizeEmail, isValidEmail } = require('./phone');
const authLib = require('./auth');
const { hashPassword, verifyPassword, needsRehash, dummyHash, tooLong, createSession, destroySession, forgetUser, bearerToken } = authLib;
const loginGuard = require('./login-guard');
const adminSession = require('./admin-session');
const audit = require('./audit');
const live = require('./live');
const billing = require('./billing');
const cryptoBilling = require('./crypto-billing');
const newsCalendar = require('./news-calendar');
const { createVault } = require('./vault');
const { createLink } = require('./broker-link');
const { createMetaApiConnector } = require('./metaapi-connector');
const { createRunner } = require('./runner'); const { modeOf, modesOn } = require('./modes');
const engineLib = require('../engine/strategyEngine');
const subSweep = require('./subscription-sweep');
const settingsLib = require('./settings');
const { createPreview } = require('./link-preview');
const { enabledSymbols, symbolList } = require('./symbols');

const PORT = process.env.PORT || 4100;
const HOST = process.env.HOST || '0.0.0.0';
const app = express();
app.disable('x-powered-by');
const TRUST_PROXY = process.env.TRUST_PROXY === undefined ? 1 : Number(process.env.TRUST_PROXY);
if (TRUST_PROXY > 0) app.set('trust proxy', TRUST_PROXY);
app.use(helmet());
app.use(compression({ threshold: 1024, filter: (req, res) => !/\/live$/.test(req.path) && compression.filter(req, res) }));
app.use(cors({ origin: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean) }));
// The link preview's picture is larger than anything else sent here: that one route reads its own body, after the admin check.
const smallBody = express.json({ limit: '128kb' });
app.use((req, res, next) => (req.path === '/admin/preview/save' ? next() : smallBody(req, res, next)));
app.use(mongoSanitize());
// An open chart asks for a price every second, and phones on one mobile network share an address: charts have their own, roomier limit (plus one per user in charts.js).
const isChart = (req) => req.path.startsWith('/charts/');
app.use(rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false, skip: isChart }));
app.use('/charts', rateLimit({ windowMs: 60 * 1000, max: 1500, standardHeaders: true, legacyHeaders: false }));

const ah = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(req.method, req.path, 'failed:', e.message);
  if (!res.headersSent) res.status(500).json({ status: 'error', message: 'Something went wrong on the server' });
});
const fail = (res, status, message) => res.status(status).json({ status: 'error', message });
const toId = (id) => { try { return new ObjectId(String(id)); } catch (_) { return null; } };
const cleanName = (v) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
// requireAuth is async: if the database hiccups while it looks a session up, the error must reach the error handler, not crash the process.
const requireAuth = (req, res, next) => Promise.resolve(authLib.requireAuth(req, res, next)).catch(next);

// Payments talk to MarzPay with the key the owner pasted in the admin panel (read fresh from settings every time).
const calendar = newsCalendar.createCalendar({ store: newsCalendar.mongoStore(getDb) });
let marz = billing.makeMarz({ getKey: async () => (await settingsLib.getSettings()).marzpayKey });
const setMarzForTests = (m) => { marz = m; };
let testReaders = null; // chain readers the tests replace with pretend ones
const setReadersForTests = (r) => { testReaders = r; };

function publicUser(u) {
  const until = billing.subscriptionUntil(u);
  return {
    id: String(u._id), name: u.name || '', phone: u.phone || null, phoneDisplay: displayPhone(u.phone), country: u.country || '', email: u.email || '', createdAt: u.createdAt || null,
    subscriptionUntil: until ? until.toISOString() : null, subscribed: billing.hasSubscription(u),
  };
}

// ── PUBLIC ──────────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ status: 'success', app: 'trading-bot', time: new Date().toISOString() }));
app.get('/config', ah(async (req, res) => { res.set('Cache-Control', 'public, no-cache'); res.json({ status: 'success', config: settingsLib.publicConfig(await settingsLib.getSettings()) }); }));
app.get('/plans', ah(async (req, res) => {
  const s = await settingsLib.getSettings();
  res.json({
    status: 'success', paymentsEnabled: settingsLib.publicConfig(s).paymentsEnabled, cryptoAssets: settingsLib.publicConfig(s).cryptoAssets,
    plans: billing.activePlans(s).map(({ id, name, price, usd, days }) => ({ id, name, price, usd: usd || 0, days })),
  });
}));
app.get('/symbols', ah(async (req, res) => res.json({ status: 'success', symbols: enabledSymbols(await settingsLib.getSettings()).map(({ name, label, kind }) => ({ name, label, kind })) })));

// ── ACCOUNTS ────────────────────────────────────────────────────────────────
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });

const TERMS_VERSION = 1;   // raise this when the Terms or Privacy text (web/src/pages/Legal.tsx) changes in a way users should accept again
app.post('/auth/register', authLimiter, ah(async (req, res) => {
  const name = cleanName(req.body.name);
  const num = parsePhone(req.body.phone, req.body.country);
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  if (!name) return fail(res, 400, 'Name is required');
  if (!num) return fail(res, 400, 'Enter a valid phone number');
  if (email && !isValidEmail(email)) return fail(res, 400, 'Enter a valid email address');   // the sign-up form always asks for it; an app version from before that still works
  const phone = num.e164;
  if (password.length < 6) return fail(res, 400, 'Password must be at least 6 characters');
  if (tooLong(password)) return fail(res, 400, 'That password is too long. Use at most 72 characters.');
  const s = await settingsLib.getSettings();
  if (s.signupsOpen === false) return fail(res, 403, 'New sign-ups are closed for now. Please try again later or contact support.');
  // The Trading Risk Warning must be accepted (owner's rule); we keep WHEN and WHICH wording version.
  if (req.body.acceptRisk !== true) return fail(res, 400, 'Please read and accept the Trading Risk Warning to create an account.');
  const db = getDb();
  // The unique indexes on phone and email are the real guard (two sign-ups racing); these checks just answer the common case cheaply.
  if (await findByPhone(db.collection('users'), num)) return fail(res, 409, 'An account with that phone number already exists. Sign in instead.');
  if (email && await db.collection('users').findOne({ email })) return fail(res, 409, 'An account with that email address already exists. Sign in instead.');
  const doc = { name, phone, country: num.country, ...(email ? { email } : {}), passwordHash: await hashPassword(password), status: 'active', createdAt: new Date(), lastLoginAt: new Date(), subscriptionUntil: null, riskAcceptedAt: new Date(), ...(req.body.acceptTerms === true ? { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION } : {}), riskVersion: (s.riskWarning || settingsLib.DEFAULTS.riskWarning).version };
  let result;
  try { result = await db.collection('users').insertOne(doc); }
  catch (e) {
    if (e && e.code === 11000) return fail(res, 409, `An account with that ${/email/.test(JSON.stringify(e.keyPattern || '') + e.message) ? 'email address' : 'phone number'} already exists. Sign in instead.`);
    throw e;
  }
  let user = { ...doc, _id: result.insertedId };
  if (s.trialDays > 0) { try { await billing.grantDays(result.insertedId, s.trialDays); user = await db.collection('users').findOne({ _id: result.insertedId }); } catch (_) { /* the account is still made */ } }
  const { token } = await createSession(String(result.insertedId), { single: s.singleDevice !== false, device: req.headers['user-agent'], deviceLabel: security.parseDevice(req.headers['user-agent']), ipMasked: security.maskIp(req.ip) });
  await security.recordEvent(result.insertedId, { ok: true, kind: 'register', req });
  res.json({ status: 'success', token, user: publicUser(user) });
  live.publish('admin', 'signup', { id: String(result.insertedId), name, phone, email, at: new Date() });
}));

// Sign in with the phone number or with the email address. Wrong passwords are counted per ACCOUNT, so switching between the two gives no extra tries.
app.post('/auth/login', authLimiter, ah(async (req, res) => {
  const email = req.body.email ? normalizeEmail(req.body.email) : '';
  const num = email ? null : parsePhone(req.body.phone, req.body.country);
  const password = String(req.body.password || '');
  if ((!email && !num) || !password) return fail(res, 400, email || req.body.email !== undefined ? 'Enter your email address and password' : 'Enter your phone number and password');
  const db = getDb();
  const user = email ? (isValidEmail(email) ? await db.collection('users').findOne({ email }) : null) : await findByPhone(db.collection('users'), num);
  const phone = user ? user.phone : email || num.e164;   // the key the wrong tries are counted under
  if (loginGuard.isLocked(phone)) return fail(res, 429, `Too many wrong passwords. Try again in ${loginGuard.minutesLeft(phone)} minutes, or ask support to reset it.`);
  const ok = await verifyPassword(password, user ? user.passwordHash : await dummyHash()); // a missing account costs the same time as a wrong password
  if (!user || !ok) { loginGuard.recordFailure(phone); if (user) await security.recordEvent(user._id, { ok: false, kind: 'login', req }); return fail(res, 401, `Incorrect ${email ? 'email address' : 'phone number'} or password`); }
  // Two-factor accounts: the password alone does not sign in. The failure counter is NOT cleared here, so guessing codes still counts against the phone.
  if (user.status !== 'banned' && user.twoFactor && user.twoFactor.enabled) return res.json({ status: '2fa_required', challenge: security.startChallenge(user._id, phone) });
  loginGuard.clear(phone);
  if (user.status === 'banned') return fail(res, 403, 'This account has been suspended');
  await db.collection('users').updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  live.publish('admin', 'signin', { id: String(user._id), name: user.name || '', phone: user.phone || '', at: new Date() });
  if (needsRehash(user.passwordHash)) hashPassword(password).then((h) => db.collection('users').updateOne({ _id: user._id }, { $set: { passwordHash: h } })).catch(() => {});
  const { token, signedOut } = await createSession(String(user._id), { single: (await settingsLib.getSettings()).singleDevice !== false, device: req.headers['user-agent'], deviceLabel: security.parseDevice(req.headers['user-agent']), ipMasked: security.maskIp(req.ip) });
  await security.afterLogin(user, req, { signedOut });
  res.json({ status: 'success', token, user: publicUser(user) });
}));

app.post('/auth/logout', requireAuth, ah(async (req, res) => { await destroySession(bearerToken(req)); res.json({ status: 'success' }); }));

app.get('/me', requireAuth, ah(async (req, res) => {
  const user = await getDb().collection('users').findOne({ _id: toId(req.userId) });
  if (!user || user.status === 'banned') return fail(res, 401, 'Please sign in again');
  res.json({ status: 'success', user: publicUser(user) });
}));

// Edit your own name and email. The email can be used to sign in, so changing it needs the password.
app.post('/me/update', requireAuth, rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false }), ah(async (req, res) => {
  const col = getDb().collection('users'); const user = await col.findOne({ _id: toId(req.userId) });
  if (!user || user.status === 'banned') return fail(res, 401, 'Please sign in again');
  const set = {};
  if (req.body.name !== undefined) { const name = cleanName(req.body.name); if (name.length < 2) return fail(res, 400, 'Enter your name'); if (name !== user.name) set.name = name; }
  if (req.body.email !== undefined) {
    const email = normalizeEmail(req.body.email);
    if (!isValidEmail(email)) return fail(res, 400, 'Enter a valid email address');
    if (email !== (user.email || '')) {
      if (loginGuard.isLocked(user.phone)) return fail(res, 429, `Too many wrong passwords. Try again in ${loginGuard.minutesLeft(user.phone)} minutes.`);
      if (!(await verifyPassword(String(req.body.password || ''), user.passwordHash))) { loginGuard.recordFailure(user.phone); return fail(res, 403, 'Your password is not correct'); }
      if (await col.findOne({ email })) return fail(res, 409, 'That email address is used by another account.');
      set.email = email;
    }
  }
  if (Object.keys(set).length) {
    try { await col.updateOne({ _id: user._id }, { $set: set }); } catch (e) { if (e && e.code === 11000) return fail(res, 409, 'That email address is used by another account.'); throw e; }
    if (set.email) await security.recordEvent(user._id, { ok: true, kind: 'email', req });
  }
  res.json({ status: 'success', user: publicUser(await col.findOne({ _id: user._id })) });
}));

// ── PAYMENTS ────────────────────────────────────────────────────────────────
// Counted PER SIGNED-IN USER (many customers share one mobile-network address, so an address-wide limit would block honest people),
// with a roomier limit per address on top for the many-accounts-one-computer case.
const payLimiter = [
  rateLimit({ windowMs: 10 * 60 * 1000, max: (Number(process.env.PAY_RATE_MAX) || 12) * 5, standardHeaders: true, legacyHeaders: false }),
  rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.PAY_RATE_MAX) || 12, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => 'u:' + (req.userId || req.ip) }),
];
const callbackLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
app.post('/payments/start', requireAuth, payLimiter, ah(async (req, res) => {
  const user = await getDb().collection('users').findOne({ _id: toId(req.userId) });
  if (!user) return fail(res, 401, 'Please sign in again');
  const settings = await settingsLib.getSettings();
  const origin = process.env.PUBLIC_URL ? String(process.env.PUBLIC_URL).replace(/\/+$/, '') : `${req.protocol}://${req.get('host')}`;
  const r = await billing.startPayment({ settings, user, planId: req.body.planId, phone: req.body.phone, marz, callbackUrl: `${origin}/payments/callback` });
  if (!r.ok) return fail(res, r.status || 400, r.message);
  res.json({ status: 'success', payment: billing.publicPayment(r.payment) });
}));
app.get('/payments/mine', requireAuth, ah(async (req, res) => res.json({ status: 'success', payments: await billing.userHistory(req.userId) })));
// Paying on the blockchain: start (locks our address and a unique amount), then paste the transaction ID.
app.post('/crypto/start', requireAuth, payLimiter, ah(async (req, res) => {
  const user = await getDb().collection('users').findOne({ _id: toId(req.userId) });
  if (!user) return fail(res, 401, 'Please sign in again');
  const r = await cryptoBilling.startCryptoPayment({ settings: await settingsLib.getSettings(), user, planId: req.body.planId, coin: req.body.coin, network: req.body.network, readers: testReaders });
  if (!r.ok) return fail(res, r.status || 400, r.message);
  res.json({ status: 'success', payment: billing.publicPayment(r.payment) });
}));
app.post('/crypto/:id/txid', requireAuth, payLimiter, ah(async (req, res) => {
  const who = await getDb().collection('users').findOne({ _id: toId(req.userId) });
  if (!who) return fail(res, 401, 'Please sign in again');
  if (who.status === 'banned') return fail(res, 403, 'This account is suspended.');
  const r = await cryptoBilling.submitTxid({ settings: await settingsLib.getSettings(), userId: req.userId, paymentId: req.params.id, txid: req.body.txid, readers: testReaders });
  if (!r.ok) return fail(res, r.status || 400, r.message);
  const user = await getDb().collection('users').findOne({ _id: toId(req.userId) });
  res.json({ status: 'success', payment: billing.publicPayment(r.payment), note: r.note || '', user: user ? publicUser(user) : null });
}));
app.get('/payments/:id/status', requireAuth, ah(async (req, res) => {
  const id = toId(req.params.id);
  const p = id ? await getDb().collection('payments').findOne({ _id: id, userId: String(req.userId) }) : null;
  if (!p) return fail(res, 404, 'Payment not found');
  const fresh = p.method === 'crypto'
    ? (await cryptoBilling.recheck({ settings: await settingsLib.getSettings(), paymentId: p._id, readers: testReaders })).payment
    : await billing.refreshPayment(p, marz);
  const user = await getDb().collection('users').findOne({ _id: toId(req.userId) });
  res.json({ status: 'success', payment: billing.publicPayment(fresh), user: user ? publicUser(user) : null });
}));
// MarzPay's webhook: a nudge only (billing.handleCallback asks MarzPay for the truth before granting anything).
// ── MT5 account link (broker-link.js). Live linking needs the MetaApi connector (demo-testing stage): until it is plugged in, connecting answers 503.
const vault = createVault();
const security = require('./security').create({ getDb, vault });   // sign-in history, two-factor (routes in routes-trading.js; its notifier is set when those routes are mounted)
let brokerConnector = null;   // tests plug a pretend connector in here
let metaCache = { key: '', conn: null };
// The real connector is built from the admin's settings (token never leaves the server) and rebuilt when they change. null = not set up yet.
// MT5 runs on our own server once deploy/mt5/setup-mt5.sh has been run there (it puts MT5_SOCKET in the server's settings); MetaApi is the other way.
const ownMt5 = process.env.MT5_SOCKET ? require('./mt5-own-connector').createOwnConnector({ socketPath: process.env.MT5_SOCKET }) : null;
async function currentConnector() {
  if (brokerConnector) return brokerConnector;
  const s = await settingsLib.getSettings();
  return require('./mt5-own-connector').pickConnector({ choice: s.mt5Connector, installed: !!ownMt5, own: ownMt5, meta: metaConnector(s) });
}
function metaConnector(s) {
  if (!s.metaApiToken) return null;
  const key = [s.metaApiToken, s.metaApiRegion, s.metaApiReliability].join('|');
  if (metaCache.key !== key) { try { metaCache = { key, conn: createMetaApiConnector({ token: s.metaApiToken, region: s.metaApiRegion || 'new-york', reliability: s.metaApiReliability || 'regular' }) }; } catch (e) { console.error('MetaApi connector not usable:', e.message); metaCache = { key, conn: null }; } }
  return metaCache.conn;
}
const connectorProxy = new Proxy({}, { get: (_, m) => async (...a) => { const c = await currentConnector(); if (!c) throw Object.assign(new Error('connector unavailable'), { code: 'connector_unavailable' }); return c[m](...a); } });
const link = createLink({ getDb, connector: connectorProxy, vault, getSettings: settingsLib.getSettings, symbolNames: async () => symbolList(await settingsLib.getSettings()) });
// The runner trades for every user whose bot is ON. It is OFF until the owner switches it on in admin > Settings, and it trades demo accounts only until real ones are allowed too.
// What past trades teach (study.js, once a night). The study reads long price histories, which only our own MT5 can give.
const learner = require('./learner').createLearner({ getDb, getSettings: settingsLib.getSettings, canStudy: () => !!ownMt5 && !brokerConnector });
const runner = createRunner({ getDb, connector: connectorProxy, engine: engineLib, calendar, link, getSettings: settingsLib.getSettings, learner, tickMs: 2000 });
link.beforeLeave = (userId) => runner.rapid.flush(String(userId));
const lookNow = (userId) => runner.visit(userId, { again: true }).catch((e) => console.error('look after a change failed:', e && e.message));   // nobody has to wait for the next round
// Wrong logins can lock a broker account, so connecting is slow on purpose: 6 attempts per 10 minutes per user.
const brokerLimiter = [rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.BROKER_RATE_MAX) || 6, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => 'b:' + (req.userId || req.ip) })];
const subscribed = async (userId) => billing.hasSubscription(await getDb().collection('users').findOne({ _id: toId(userId) }));
const botLimits = async () => { const st = await settingsLib.getSettings(); return { riskMax: st.riskMaxPercent == null ? 2 : st.riskMaxPercent, riskDefault: (st.riskDefaults || {}).riskPercent || 0.5, mode: modeOf(null, st), modes: modesOn(st), engineOn: !!st.runnerEnabled, realAllowed: !!st.runnerAllowReal, strategies: settingsLib.strategyList(st).filter((x) => x.on).map((x) => x.id) }; };
app.get('/broker/status', requireAuth, ah(async (req, res) => res.json({ status: 'success', account: await link.status(req.userId), linkAvailable: !!(await currentConnector()), subscribed: await subscribed(req.userId), limits: await botLimits() })));
app.post('/broker/connect', requireAuth, brokerLimiter, ah(async (req, res) => {
  if (!(await currentConnector())) return fail(res, 503, 'Linking your MT5 account opens after our demo testing.');
  if (!(await subscribed(req.userId))) return fail(res, 402, 'Activate your account first.');
  const r = await link.connect(req.userId, req.body || {});
  r.ok ? res.json({ status: 'success', account: r.account }) : res.status(r.status).json({ status: 'error', message: r.message, account: r.account });
}));
app.post('/broker/disconnect', requireAuth, ah(async (req, res) => { await link.disconnect(req.userId); res.json({ status: 'success' }); }));
app.post('/broker/bot/start', requireAuth, brokerLimiter, ah(async (req, res) => { const r = await link.startBot(req.userId, { subscribed: await subscribed(req.userId) }); if (r.ok) lookNow(req.userId); r.ok ? res.json({ status: 'success', account: r.account }) : fail(res, r.status, r.message); }));
app.post('/broker/bot/stop', requireAuth, ah(async (req, res) => { const r = await link.stopBot(req.userId, 'user'); res.json({ status: 'success', account: r.account }); }));
// What the user chose for their bot: risk per trade, strategy mode and which pairs.
app.post('/broker/bot/settings', requireAuth, ah(async (req, res) => {
  const st = await settingsLib.getSettings();
  const r = await link.setBotSettings(req.userId, req.body || {}, { maxRisk: st.riskMaxPercent == null ? 2 : st.riskMaxPercent, defaultRisk: (st.riskDefaults || {}).riskPercent || 0.5, defaultMode: modeOf(null, st), modes: modesOn(st), enabled: enabledSymbols(st).map((x) => x.name) });
  if (r.ok) lookNow(req.userId);
  r.ok ? res.json({ status: 'success', account: r.account }) : fail(res, r.status, r.message);
}));
// How strong the signal is right now, for every style and pair (0 to 100), and one tap to trade a pair at once.
app.get('/broker/signals', requireAuth, ah(async (req, res) => res.json({ status: 'success', ...(await runner.signals(req.userId)) })));
const tradeLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => 't:' + (req.userId || req.ip) });
app.post('/broker/trade-now', requireAuth, tradeLimiter, ah(async (req, res) => {
  const symbol = String((req.body || {}).symbol || '').toUpperCase(); if (!symbol) return fail(res, 400, 'Choose a pair first.');
  if (!(await subscribed(req.userId))) return fail(res, 402, 'Your activation has expired. Renew it to trade.');
  const r = await runner.visit(req.userId, { force: symbol });
  if (r.why === 'stopped') return fail(res, 409, 'Start the bot first.'); if (r.why === 'engine_off') return fail(res, 409, 'The trading engine is switched off at the moment.');
  if (r.skipped === 'real_off') return fail(res, 409, 'Trading on real accounts is not open yet.'); if (r.skipped === 'plan') return fail(res, 402, 'Your activation has expired. Renew it to trade.');
  if (r.why === 'rapid') return fail(res, 409, 'Scalping opens and closes its trades by itself.');
  res.json({ status: 'success', opened: r.orders, why: r.orders ? '' : r.why || 'no_answer' });
}));
const learningOf = async (userId) => { const s = await settingsLib.getSettings(); const a = await getDb().collection('brokerAccounts').findOne({ userId: String(userId) }); return learner.summary(modeOf(a && a.botSettings, s), s); };
// What the bot did and why (plain words), its trades, and its last decision per pair. Read-only.
app.get('/broker/activity', requireAuth, ah(async (req, res) => res.json({ status: 'success', activity: await runner.activityOf(req.userId, 40), trades: await runner.tradesOf(req.userId, 30), ...(await runner.decisionsOf(req.userId)), learning: await learningOf(req.userId) })));
// Every pair the user's broker offers, and which ones the bot watches.
app.get('/broker/pairs', requireAuth, ah(async (req, res) => res.json({ status: 'success', ...(await link.pairs(req.userId)) })));
app.post('/broker/symbol', requireAuth, ah(async (req, res) => { const r = await link.chooseSymbol(req.userId, String((req.body || {}).symbol || ''), String((req.body || {}).broker || '')); r.ok ? res.json({ status: 'success', account: r.account }) : fail(res, r.status, r.message); }));

app.post('/payments/callback', callbackLimiter, ah(async (req, res) => { await billing.handleCallback(req.body, marz); res.json({ status: 'success' }); }));

// ── LIVE (Server-Sent Events) ───────────────────────────────────────────────
app.get('/live', requireAuth, (req, res) => {
  const keys = ['user:' + req.userId];
  if (req.sessionId) keys.push('session:' + req.sessionId);
  live.subscribe(req, res, keys, {});
});

// ── LINK PREVIEW (what WhatsApp, Telegram and others show for a shared link) ──
const linkPreview = createPreview({ getDb });
const publicApi = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
app.get('/share', ah(async (req, res) => {
  // nginx passes on the website's host name; anything that does not look like one is not written into the page
  const host = String(req.get('host') || ''); const site = /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? `${req.protocol}://${host}` : publicApi(req);
  res.set('Cache-Control', 'no-cache').type('html').send(await linkPreview.page({ site, api: publicApi(req) }));
}));
app.get('/share/image', ah(async (req, res) => {
  const img = await linkPreview.image(); if (!img) return fail(res, 404, 'No picture');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin').set('Cache-Control', 'public, max-age=86400').type(img.mime).send(img.data);
}));

// ── ADMIN ───────────────────────────────────────────────────────────────────
const adminKeyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
app.use('/admin', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!adminSession.ipAllowed(req.ip)) return fail(res, 403, 'The admin panel is not available from this address.');
  next();
});
app.use('/admin', rateLimit({ windowMs: 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false }));
app.use('/admin', rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true, requestWasSuccessful: (req, res) => res.statusCode !== 401 }));
app.use('/admin', (req, res, next) => {
  adminSession.authenticate(req).then((ok) => {
    req.isAdmin = ok;
    if (!ok && req.path !== '/login' && req.path !== '/check-key') return fail(res, 401, 'Unauthorized');
    next();
  }).catch((e) => { console.error('admin sign-in check failed:', e.message); fail(res, 500, 'Something went wrong on the server'); });
});
app.use('/admin', audit.middleware());

app.post('/admin/login', adminKeyLimiter, ah(async (req, res) => {
  const r = await adminSession.login({ key: req.body.key, code: req.body.code, ip: req.ip, userAgent: req.get('user-agent') });
  if (!r.ok) return res.status(r.status).json({ status: 'error', message: r.message, needCode: !!r.needCode });
  res.json({ status: 'success', token: r.token, expiresAt: r.expiresAt });
}));
app.post('/admin/check-key', (req, res) => (req.isAdmin ? res.json({ status: 'success' }) : fail(res, 401, 'Not signed in')));
app.post('/admin/logout', ah(async (req, res) => { await adminSession.logout(req); res.json({ status: 'success' }); }));

const adminUser = (u) => ({ id: String(u._id), name: u.name || '', phone: u.phone || '', phoneDisplay: displayPhone(u.phone), country: u.country || '', email: u.email || '', status: u.status === 'banned' ? 'banned' : 'active', createdAt: u.createdAt || null, lastLoginAt: u.lastLoginAt || null, subscriptionUntil: u.subscriptionUntil || null, subscribed: billing.hasSubscription(u) });

// Live stream for the admin panel (fetch + Authorization header). The gate above has already refused anyone who is not signed in.
app.get('/admin/live', (req, res) => { if (!req.isAdmin) return fail(res, 401, 'Unauthorized'); live.subscribe(req, res, ['admin'], {}); });

app.post('/admin/stats', ah(async (req, res) => {
  const users = getDb().collection('users');
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const [total, week, banned, subscribers] = await Promise.all([users.countDocuments({}), users.countDocuments({ createdAt: { $gte: weekAgo } }), users.countDocuments({ status: 'banned' }), users.countDocuments({ subscriptionUntil: { $gt: new Date() } })]);
  res.json({ status: 'success', ...(await require('./routes-support').counts()), users: total, joinedThisWeek: week, banned, subscribers, payments: await billing.paymentSummary(), online: live.onlineStudents(), ...(await require('./routes-trading').adminStatsExtras()) });
}));

app.post('/admin/users/list', ah(async (req, res) => {
  const size = Math.min(Math.max(parseInt(req.body.pageSize, 10) || 25, 1), 100);
  const current = Math.max(parseInt(req.body.page, 10) || 1, 1);
  const filter = {};
  const q = String(req.body.q || '').trim().slice(0, 40);
  if (q) {
    const digits = q.replace(/\D/g, '');
    const ors = [{ name: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }];
    ors.push({ email: { $regex: q.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') } });
    if (digits.length >= 4) ors.push({ phone: { $regex: digits.slice(-9) } });
    filter.$or = ors;
  }
  if (req.body.status === 'banned') filter.status = 'banned';
  if (req.body.subscribed === true) filter.subscriptionUntil = { $gt: new Date() };
  const col = getDb().collection('users');
  const total = await col.countDocuments(filter);
  const rows = await col.find(filter).sort({ createdAt: -1 }).skip((current - 1) * size).limit(size).toArray();
  res.json({ status: 'success', total, page: current, pageSize: size, users: rows.map(adminUser) });
}));
app.post('/admin/users/detail', ah(async (req, res) => {
  const id = toId(req.body.id);
  const u = id ? await getDb().collection('users').findOne({ _id: id }) : null;
  if (!u) return fail(res, 404, 'User not found');
  res.json({ status: 'success', user: adminUser(u), payments: await billing.userHistory(u._id), ...(await require('./routes-trading').adminUserExtras(u)) });
}));
app.post('/admin/users/status', ah(async (req, res) => {
  const id = toId(req.body.id);
  const status = req.body.status === 'banned' ? 'banned' : 'active';
  const r = id ? await getDb().collection('users').updateOne({ _id: id }, { $set: { status } }) : { matchedCount: 0 };
  if (!r.matchedCount) return fail(res, 404, 'User not found');
  if (status === 'banned') {
    await getDb().collection('sessions').deleteMany({ userId: String(id) }); await phone.forget(id);
    forgetUser(String(id));
    live.publishAndClose('user:' + String(id), 'signed_out', { code: 'suspended', message: 'This account has been suspended.' });
  }
  res.json({ status: 'success' });
}));
app.post('/admin/users/give-days', ah(async (req, res) => { const r = await billing.adminGiveDays(req.body.id, req.body.days); r.ok ? res.json({ status: 'success', subscriptionUntil: r.subscriptionUntil }) : fail(res, r.status, r.message); }));
app.post('/admin/users/remove-sub', ah(async (req, res) => { const r = await billing.adminRemoveSubscription(req.body.id); if (r.ok) { try { await subSweep.sweep({ getDb }); } catch (e) { console.error('sweep after plan removal failed:', e.message); } } r.ok ? res.json({ status: 'success' }) : fail(res, r.status, r.message); }));
app.post('/admin/users/reset-password', ah(async (req, res) => {
  const id = toId(req.body.id);
  const u = id ? await getDb().collection('users').findOne({ _id: id }) : null;
  if (!u) return fail(res, 404, 'User not found');
  const fresh = crypto.randomBytes(6).toString('base64').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 8) + '7';
  await getDb().collection('users').updateOne({ _id: id }, { $set: { passwordHash: await hashPassword(fresh) } });
  await getDb().collection('sessions').deleteMany({ userId: String(id) }); await phone.forget(id);
  forgetUser(String(id));
  live.publishAndClose('user:' + String(id), 'signed_out', { code: 'password_reset', message: 'Your password was reset. Sign in with the new one.' });
  loginGuard.clear(u.phone);
  res.json({ status: 'success', password: fresh }); // shown to the owner once, so they can pass it on
}));
app.post('/admin/users/delete', ah(async (req, res) => {
  const id = toId(req.body.id);
  if (!id) return fail(res, 400, 'Invalid id');
  await getDb().collection('sessions').deleteMany({ userId: String(id) }); await phone.forget(id);
  forgetUser(String(id));
  live.publishAndClose('user:' + String(id), 'signed_out', { code: 'account_removed', message: 'This account was removed.' });
  await getDb().collection('users').deleteOne({ _id: id }); // payment records are kept (they are the books)
  res.json({ status: 'success' });
}));

app.post('/admin/payments/list', ah(async (req, res) => res.json({ status: 'success', ...(await billing.listPayments(req.body || {})) })));
app.post('/admin/payments/approve', ah(async (req, res) => { const r = await cryptoBilling.adminDecide(req.body.id, true); r.ok ? res.json({ status: 'success' }) : fail(res, r.status, r.message); }));
app.post('/admin/payments/reject', ah(async (req, res) => { const r = await cryptoBilling.adminDecide(req.body.id, false); r.ok ? res.json({ status: 'success' }) : fail(res, r.status, r.message); }));
app.post('/admin/payments/recheck', ah(async (req, res) => {
  const id = toId(req.body.id);
  const p = id ? await getDb().collection('payments').findOne({ _id: id }) : null;
  if (p && p.method === 'crypto' && p.status === 'paid') { await billing.ensureGranted(p._id).catch(() => {}); return res.json({ status: 'success' }); } // a paid one only needs its days finished
  if (p && p.method === 'crypto') { await cryptoBilling.recheck({ settings: await settingsLib.getSettings(), paymentId: p._id, readers: testReaders, force: true }); return res.json({ status: 'success' }); }
  const r = await billing.adminRecheck(req.body.id, marz); r.ok ? res.json({ status: 'success' }) : fail(res, r.status, r.message);
}));

app.post('/admin/settings/get', ah(async (req, res) => {
  const s = await settingsLib.getSettings();
  res.json({ status: 'success', settings: { ...settingsLib.adminView({ ...s, plans: billing.planList(s), symbols: symbolList(s) }), strategies: settingsLib.strategyList(s), preview: await linkPreview.view() } });
}));
app.post('/admin/preview/save', express.json({ limit: '700kb' }), ah(async (req, res) => { const r = await linkPreview.save(req.body || {}); r.ok ? res.json({ status: 'success' }) : fail(res, 400, r.message); }));
app.post('/admin/settings/save', ah(async (req, res) => { const r = await settingsLib.saveSettings(req.body || {}); r.ok ? res.json({ status: 'success' }) : fail(res, 400, r.message); }));
// High-impact news calendar: what is coming, whether the feed is healthy, and a manual refresh.
app.post('/admin/news', ah(async (req, res) => {
  const s = await settingsLib.getSettings(); const cfg = s.news;
  if (req.body && req.body.refresh) { await calendar.refresh({ force: true }); }
  const st = calendar.status(cfg);
  const symbols = enabledSymbols(s).map((x) => x.name || x.symbol || x);
  const now = Date.now();
  res.json({ status: 'success', news: { ...st, config: cfg, upcoming: calendar.upcoming(168).map((e) => ({ id: e.id, title: e.title, currency: e.currency, time: e.time, forecast: e.forecast, previous: e.previous })),
    paused: symbols.map((sym) => ({ symbol: sym, ...calendar.check(sym, now, cfg) })).filter((r) => r.blocked).map((r) => ({ symbol: r.symbol, reason: r.reason, event: r.event || null, resumesAt: r.resumesAt || null })) } });
}));
// The runner's switches and health (admin).
app.post('/admin/runner', ah(async (req, res) => {
  const st = await settingsLib.getSettings(); const col = getDb().collection('brokerAccounts');
  const running = await col.countDocuments({ botRunning: true }); const connected = await col.countDocuments({ status: 'connected' });
  res.json({ status: 'success', runner: { ...runner.status(), switchedOn: !!st.runnerEnabled, realAllowed: !!st.runnerAllowReal, mode: st.engineMode, botsRunning: running, accountsConnected: connected } });
}));
// "Test the connector": proves the saved MetaApi token works (lists accounts, creates nothing).
app.post('/admin/connector/test', ah(async (req, res) => {
  const c = await currentConnector();
  if (!c) return res.json({ status: 'success', result: { ok: false, message: 'MT5 is not set up on this server yet, and no MetaApi token is saved.' } });
  try {
    const r = await c.ping();
    if (r.own) {
      const off = r.detail.some((a) => a.terminal && (!a.terminal.algo || a.terminal.apiOff));
      return res.json({ status: 'success', result: { ok: !off, accounts: r.accounts, message: `MT5 runs on your own server. ${r.accounts} of ${r.max} places used, ${r.freeMb} MB of memory free.${off ? ' Automated trading is switched off in a terminal, so its orders would be refused.' : ''}` } });
    }
    const about = !r.regions ? '' : r.using === r.region ? ` Region ${r.region} is available.` : ` Your plan does not have region ${r.region}, so ${r.using} is used.`;
    res.json({ status: 'success', result: { ok: true, accounts: r.accounts, region: r.region, message: `The token works. ${r.accounts} cloud account(s) exist.${about}` } });
  }
  catch (e) { res.json({ status: 'success', result: { ok: false, message: String(e.message || 'Failed').replace(/auth-token[^\s]*/gi, '').slice(0, 300) } }); }
}));
app.post('/admin/activity', ah(async (req, res) => res.json({ status: 'success', ...(await audit.list(req.body || {})) })));

// Anything that slipped through: a clean JSON answer, never a stack trace or an HTML page.
// Feature modules: each file adds its own routes (user routes need requireAuth; /admin routes are already behind the admin check above). See API-NEW.md.
const pushLib = require('./push'); const phone = pushLib.createPush({ getDb, vault, subject: /^https:/.test(process.env.PUBLIC_URL || '') ? process.env.PUBLIC_URL : undefined });
const notifier = require('./notifications').create({ getDb, live, phone });
pushLib.mount({ app, ah, fail, requireAuth, rateLimit, push: phone });
const featureCtx = { app, ah, fail, toId, requireAuth, getDb, live, audit, settingsLib, link, runner, calendar, vault, authLib, billing, rateLimit, subscribed, currentConnector, connectorProxy, notifier, cleanName, publicUser, security };
require('./routes-trading').mount(featureCtx);
// Charts tab: live market prices from the user's own broker (charts.js).
const chartsLib = require('./charts');
const charts = chartsLib.createCharts({ getDb, connector: connectorProxy, getSettings: settingsLib.getSettings, symbols: async () => enabledSymbols(await settingsLib.getSettings()) });
chartsLib.mount({ app, ah, fail, requireAuth, rateLimit, charts });
require('./routes-support').mount(featureCtx);
app.use((req, res) => fail(res, 404, 'Not found'));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (res.headersSent) return res.destroy();
  if (err && (err.type === 'entity.too.large' || err.status === 413)) return fail(res, 413, 'That request is too large');
  if (err && (err.type === 'entity.parse.failed' || err.status === 400)) return fail(res, 400, 'That request could not be read');
  console.error(req.method, req.path, 'failed:', err && err.message);
  fail(res, 500, 'Something went wrong on the server');
});
process.on('unhandledRejection', (e) => console.error('unhandled rejection:', e && e.message));

async function start() {
  await connect();
  if ((process.env.ADMIN_KEY || '').length < 20) console.warn('WARNING: ADMIN_KEY is shorter than 20 characters. Put a long random key in the server .env.');
  const server = app.listen(PORT, HOST, () => console.log(`Trading bot platform listening on ${HOST}:${PORT}`));
  server.keepAliveTimeout = 65 * 1000;
  server.headersTimeout = 66 * 1000;
  // Economic calendar: load the saved copy, refresh when older than 6 hours (the module throttles itself and backs off on errors).
  calendar.init().then(() => calendar.refresh()).catch((e) => console.error('news calendar start failed:', e.message));
  calendar.startAutoRefresh(10 * 60 * 1000);
  // Every minute: close plans that ran out and switch their bots off (open trades keep their stop-loss and take-profit: this never touches the broker).
  setInterval(async () => { try { await subSweep.sweep({ getDb }); } catch (e) { console.error('subscription sweep failed:', e.message); } }, 60 * 1000).unref();
  learner.begin();
  runner.start();   // does nothing at all until the owner switches the runner on
  // Every 5 seconds: rebuild MT5 links that dropped (back-off is inside; permanent errors such as a wrong password are NOT retried).
  setInterval(async () => { try { await link.tick(); } catch (e) { console.error('broker link tick failed:', e.message); } }, 5 * 1000).unref();
  // Every 15 seconds (so confirmations count up on the screen as they happen): finish crypto payments that are waiting for confirmations, and let unpaid requests lapse.
  setInterval(async () => { try { await cryptoBilling.sweep({ settings: await settingsLib.getSettings(), readers: testReaders, minGapMs: 10000 }); } catch (e) { console.error('crypto sweep failed:', e.message); } }, 15 * 1000).unref();
  // Mobile money that was approved after the person closed the page still switches the account on, even when MarzPay's webhook never comes.
  setInterval(async () => { try { await billing.sweepMobile(marz); } catch (e) { console.error('mobile money sweep failed:', e.message); } }, 10 * 1000).unref();
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: finishing the requests in progress, then stopping`);
    server.close(async () => { try { await require('./db').client.close(); } catch (_) { /* already closed */ } process.exit(0); });
    live.closeAll();
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}
if (require.main === module) start().catch((e) => { console.error('Could not start:', e); process.exit(1); });
module.exports = { calendar, link, runner, vault, subSweep, setConnectorForTests: (c) => { brokerConnector = c; }, app, setMarzForTests, setReadersForTests };
