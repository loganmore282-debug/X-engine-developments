#!/usr/bin/env node
/** The five production essentials: symbol mapper, encrypted credentials, resilient link, subscription sweep, risk acceptance + rate limits. */
'use strict';
process.env.ADMIN_KEY = 'k'.repeat(40); process.env.MONGODB_URI = 'mongodb://unused/unused'; process.env.PAY_RATE_MAX = '1000';
process.env.CREDENTIAL_KEY = 'a1'.repeat(32); process.env.BROKER_RATE_MAX = '6';
const { makeDb, stubDb } = require('./fake-mongo.testlib');
const db = makeDb(); stubDb(db);
const http = require('http');
const { createVault, generateKey } = require('./vault');
const mapper = require('./symbol-mapper');
const { classify } = require('./broker-errors');
const { createLink, WAITS, SLOW_WAIT, MANY_FAILS } = require('./broker-link');
let bad = 0; const ck = (ok, l) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + l); };
const quiet = { info() {}, warn() {}, error() {} };

(async () => {
  console.log('— 1. symbol auto-mapper —');
  const one = (c, list) => mapper.mapOne(c, list);
  ck(one('XAUUSD', ['XAUUSDm', 'EURUSDm']).broker === 'XAUUSDm', 'XAUUSD -> XAUUSDm (Exness style ending)');
  ck(one('EURUSD', ['EURUSD.pro', 'GBPUSD.pro']).broker === 'EURUSD.pro', 'EURUSD -> EURUSD.pro');
  ck(one('US30', ['US30.cash', 'USTEC.cash']).broker === 'US30.cash', 'US30 -> US30.cash');
  ck(one('XAUUSD', ['GOLD', 'SILVER']).broker === 'GOLD', 'gold is found under its other name GOLD');
  ck(one('US30', ['DJ30']).broker === 'DJ30' && one('NAS100', ['USTEC']).broker === 'USTEC', 'Dow = DJ30, Nasdaq = USTEC');
  ck(one('GBPJPY', ['GBPJPY#']).broker === 'GBPJPY#' && one('EURUSD', ['EURUSD+']).broker === 'EURUSD+', 'marker endings (# and +) work');
  ck(one('BTCUSD', ['BTCUSDT', 'BTCUSDC']).status === 'missing', 'BTCUSDT (Tether) is NOT BTCUSD: refused, never traded by mistake');
  ck(one('XAUUSD', ['XAUUSDF']).status === 'missing' && one('EURUSD', ['EURUSD5']).status === 'missing', 'look-alikes (a futures contract, a numbered one) are refused');
  ck(one('EURUSD', ['EURUSD', 'EURUSDm']).status === 'ambiguous', 'standard and micro contracts are never guessed: the account must choose');
  ck(one('EURUSD', [{ symbol: 'EURUSD', contractSize: 100000 }, { symbol: 'EURUSD.r', contractSize: 100000 }]).broker === 'EURUSD', 'same contract size: the plain name wins');
  ck(one('EURUSD', [{ symbol: 'EURUSD', contractSize: 100000 }, { symbol: 'EURUSDm', contractSize: 1000 }]).status === 'ambiguous', 'different contract sizes are never guessed');
  ck(one('EURUSD', [{ symbol: 'EURUSD', tradeMode: 'SYMBOL_TRADE_MODE_DISABLED' }, 'EURUSDm']).broker === 'EURUSDm', 'a symbol the broker switched off is ignored');
  ck(one('EURUSD', ['eurusd']).broker === 'eurusd', 'case does not matter');
  const many = mapper.mapSymbols(['XAUUSD', 'EURUSD', 'US30'], ['XAUUSDm', 'EURUSDm', 'US30m', 'EURUSD']);
  ck(many.XAUUSD.broker === 'XAUUSDm' && many.EURUSD.status === 'ambiguous', 'a whole list is mapped at once');
  ck(mapper.mapSymbols(['EURUSD'], ['EURUSD', 'EURUSDm'], { EURUSD: 'EURUSDm' }).EURUSD.broker === 'EURUSDm', 'the account\'s own choice settles an ambiguity');
  let thrown = null; try { mapper.brokerNameFor(many, 'EURUSD'); } catch (e) { thrown = e; }
  ck(thrown && thrown.code === 'symbol_not_found', 'an order for an unmapped symbol throws instead of going out with a wrong name');
  ck(mapper.brokerNameFor(many, 'XAUUSD') === 'XAUUSDm', 'a mapped symbol gives the broker name for the order');

  console.log('— 2. credential vault (AES-256-GCM) —');
  const v = createVault({ CREDENTIAL_KEY: generateKey() });
  const tok = v.encrypt('MyTradingPw!9', 'broker:42');
  ck(v.ready && !tok.includes('MyTradingPw') && tok.startsWith('v1.'), 'the stored text does not contain the password');
  ck(v.decrypt(tok, 'broker:42') === 'MyTradingPw!9', 'it decrypts with the right user');
  ck(v.encrypt('MyTradingPw!9', 'broker:42') !== tok, 'a fresh random nonce each time: the same password never encrypts the same twice');
  let e1 = null; try { v.decrypt(tok, 'broker:43'); } catch (e) { e1 = e; } ck(e1 && e1.code === 'vault_tampered', 'moved to another user\'s record it will not decrypt');
  const parts = tok.split('.'); parts[4] = parts[4].slice(0, -2) + (parts[4].endsWith('AA') ? 'BB' : 'AA');
  let e2 = null; try { v.decrypt(parts.join('.'), 'broker:42'); } catch (e) { e2 = e; } ck(e2 && e2.code === 'vault_tampered', 'any change to the stored text is detected');
  ck(!createVault({}).ready && !createVault({ CREDENTIAL_KEY: 'short' }).ready, 'with no key (or a bad one) the vault is NOT ready: it never invents a key');
  let e3 = null; try { createVault({}).encrypt('x', 'y'); } catch (e) { e3 = e; } ck(e3 && e3.code === 'vault_not_ready', 'and it refuses to store anything (fails closed)');
  const k1 = generateKey(), k2 = generateKey();
  const old = createVault({ CREDENTIAL_KEY: k1 }).encrypt('pw', 'c');
  const rotated = createVault({ CREDENTIAL_KEY: k2, CREDENTIAL_KEY_PREVIOUS: k1 });
  ck(rotated.decrypt(old, 'c') === 'pw' && rotated.needsRotation(old) && !rotated.needsRotation(rotated.encrypt('pw', 'c')), 'key rotation: old values still read with the previous key and are flagged to re-encrypt');
  let e4 = null; try { createVault({ CREDENTIAL_KEY: k2 }).decrypt(old, 'c'); } catch (e) { e4 = e; } ck(e4 && e4.code === 'vault_key_missing', 'without the old key it says so plainly');

  console.log('— 3. error messages —');
  ck(classify({ message: 'Authentication failed: invalid account' }).title === 'Invalid MT5 password', '"Invalid MT5 password"');
  ck(classify({ retcode: 10019 }).title === 'Insufficient margin' && classify({ message: 'Not enough money' }).title === 'Insufficient margin', '"Insufficient margin" from the MT5 return code or the words');
  ck(classify({ message: 'investor password' }).code === 'investor_password', 'a view-only (investor) password is explained');
  ck(classify({ message: 'ECONNRESET' }).retry === 'backoff' && classify({ message: 'something odd' }).code === 'unknown', 'network drops retry; unknown errors get a safe generic message');
  ck(classify({ code: 'invalid_credentials' }).stopBot === true && classify({ retcode: 10018 }).stopBot === false, 'wrong password stops the bot; a closed market does not');

  console.log('— 3b. resilient link (pretend connector) —');
  let clock = Date.UTC(2026, 3, 1, 10, 0, 0); const events = [];
  const calls = []; let behaviour = 'ok'; const alive = new Set();
  const connector = {
    async connect(c) { calls.push('connect'); if (behaviour === 'badpw') throw new Error('Authentication failed: invalid account'); if (behaviour === 'down') throw new Error('ECONNRESET'); alive.add('acc1'); return { accountId: 'acc1', info: { balance: 1000, equity: 1000, freeMargin: 990, currency: 'USD', leverage: 500, accountType: 'demo', name: 'Demo', server: c.server }, symbols: [{ symbol: 'XAUUSDm', contractSize: 100 }, { symbol: 'EURUSDm', contractSize: 100000 }, { symbol: 'US30m' }] }; },
    async isConnected(id) { return alive.has(id); },
    async reconnect(id, creds) { calls.push('reconnect:' + (creds && creds.password ? 'withpw' : 'nopw')); if (behaviour === 'down') throw new Error('ECONNRESET'); if (behaviour === 'badpw') throw new Error('Authentication failed: invalid account'); alive.add(id); return { accountId: id, info: { balance: 1000, equity: 1000, freeMargin: 990, currency: 'USD', leverage: 500, accountType: 'demo', name: 'Demo' }, symbols: [{ symbol: 'XAUUSDm', contractSize: 100 }, { symbol: 'EURUSDm', contractSize: 100000 }] }; },
    async remove() { calls.push('remove'); }, async disconnect() { calls.push('disconnect'); },
    async closePosition() { calls.push('CLOSE'); }, async modifyPosition() { calls.push('MODIFY'); },
  };
  let settings = { storeBrokerPassword: true };
  const vault = createVault({ CREDENTIAL_KEY: generateKey() });
  const link = createLink({ getDb: () => db, connector, vault, getSettings: async () => settings, symbolNames: async () => ['XAUUSD', 'EURUSD', 'US30', 'BTCUSD'], now: () => clock, publish: (ch, ev, p) => events.push([ch, ev, p]), log: quiet });
  const U = '507f1f77bcf86cd799439011';
  ck((await link.connect(U, { login: 'abc', password: 'x', server: 's' })).status === 400 && (await link.connect(U, { login: '12345678', password: '', server: 's' })).status === 400, 'bad input is refused before the broker is contacted');
  const c1 = await link.connect(U, { login: '12345678', password: ' SecretPw#1 ', server: 'Exness-MT5Real8' });
  ck(c1.ok && c1.account.status === 'connected' && c1.account.account.balance === 1000 && c1.account.accountType === 'demo', 'connecting shows the real balance, equity and Demo/Real type');
  const row = await db.collection('brokerAccounts').findOne({ userId: U });
  ck(row.passwordEnc && !JSON.stringify(row).includes('SecretPw#1') && vault.decrypt(row.passwordEnc, 'broker:' + U) === 'SecretPw#1', 'the password is stored ENCRYPTED, never in plain text');
  ck(!JSON.stringify(c1).includes('SecretPw') && !JSON.stringify(c1).includes('passwordEnc') && !JSON.stringify(await link.status(U)).includes('v1.'), 'no route answer ever contains the password or its encrypted form');
  ck(c1.account.mapping.XAUUSD.broker === 'XAUUSDm' && c1.account.mapping.EURUSD.broker === 'EURUSDm' && c1.account.mapping.BTCUSD.status === 'missing', 'symbols are mapped on connect (BTCUSD is honestly missing at this broker)');
  const nobot = await link.startBot(U, { subscribed: false }); ck(nobot.status === 402, 'the bot will not start without an active plan');
  const bot = await link.startBot(U, { subscribed: true }); ck(bot.ok && bot.account.botRunning, 'the bot starts when the plan is active and the link is healthy');

  alive.delete('acc1'); behaviour = 'down'; calls.length = 0;
  await link.tick();
  let st = await link.status(U);
  ck(st.status === 'reconnecting' && st.error.title === 'Connection to your broker was lost' && st.botRunning === true, 'a dropped link is noticed, says so plainly, and the bot setting is kept');
  await link.tick(); st = await link.status(U);
  ck(calls.filter((x) => x.startsWith('reconnect')).length === 1 && st.attempts === 1 && st.nextRetryAt, 'it tries to reconnect (with the saved password) and schedules the next try');
  await link.tick(); ck(calls.filter((x) => x.startsWith('reconnect')).length === 1, 'it does not hammer: nothing happens before the next scheduled time');
  const waits = []; for (let i = 0; i < 4; i++) { clock += 400000; await link.tick(); const s2 = await link.status(U); waits.push(new Date(s2.nextRetryAt).getTime() - clock); }
  ck(waits[0] > 0 && waits[1] >= waits[0] && waits[3] >= waits[1], 'the waits between tries grow (back-off)');
  for (let i = 0; i < MANY_FAILS + 2; i++) { clock += 700000; await link.tick(); }
  const slow = await link.status(U); ck(new Date(slow.nextRetryAt).getTime() - clock === SLOW_WAIT, 'after many failures it keeps trying, slowly (every 10 minutes), and never gives up');
  behaviour = 'ok'; clock += SLOW_WAIT + 1000; await link.tick(); st = await link.status(U);
  ck(st.status === 'connected' && st.error === null && st.botRunning === true && calls.some((c) => c === 'reconnect:withpw'), 'when the broker is reachable again it reconnects by itself, clears the message, and the bot is still on');
  ck(!calls.includes('CLOSE') && !calls.includes('MODIFY'), 'during all of this no open trade was closed or edited (stop-loss and take-profit stay at the broker)');

  behaviour = 'badpw'; alive.delete('acc1'); await link.tick(); clock += 1000; await link.tick(); calls.length = 0;
  st = await link.status(U);
  ck(st.status === 'error' && st.error.title === 'Invalid MT5 password' && st.botRunning === false && st.nextRetryAt === null, 'a wrong password shows "Invalid MT5 password", stops the bot, and is NOT retried');
  clock += 3600000; await link.tick(); ck(!calls.some((c) => c.startsWith('reconnect')), 'and it is never retried by itself (repeated wrong logins can lock a broker account)');
  const bp = await link.connect(U, { login: '12345678', password: 'Wrong', server: 'Exness-MT5Real8' });
  ck(!bp.ok && bp.status === 422 && /Invalid MT5 password/.test(bp.message) && !bp.message.includes('Wrong'), 'connecting with a wrong password answers with the clear message');
  behaviour = 'ok'; await link.connect(U, { login: '12345678', password: 'SecretPw#1', server: 'Exness-MT5Real8' }); await link.startBot(U, { subscribed: true });
  const te = await link.recordTradeError(U, { retcode: 10019 }, 'XAUUSD'); st = await link.status(U);
  ck(te.classified.title === 'Insufficient margin' && st.lastTradeError.symbol === 'XAUUSD' && st.status === 'connected' && st.botRunning === true, '"Insufficient margin" is shown on the dashboard; the connection and the bot stay up');
  await link.recordTradeError(U, { message: 'Trading is not allowed on this account' }, 'EURUSD'); st = await link.status(U);
  ck(st.botRunning === false && st.error.code === 'no_trading_permission', 'a fatal refusal (trading not allowed) stops the bot and explains why');
  ck(events.some((e) => e[0] === 'user:' + U && e[1] === 'broker') && events.some((e) => e[0] === 'admin' && e[1] === 'broker'), 'every change is pushed live to the user\'s dashboard and the admin');
  const two = await Promise.all([link.connect(U, { login: '12345678', password: 'SecretPw#1', server: 's' }), link.connect(U, { login: '12345678', password: 'SecretPw#1', server: 's' })]);
  ck(two.filter((r) => r.status === 429).length === 1, 'two connects at once: only one goes through');
  await link.connect(U, { login: '12345678', password: 'SecretPw#1', server: 's' });
  const ch = await link.chooseSymbol(U, 'EURUSD', 'EURUSDm'); ck(ch.ok && ch.account.mapping.EURUSD.broker === 'EURUSDm', 'the user\'s choice for an ambiguous symbol is saved');
  ck((await link.chooseSymbol(U, 'EURUSD', 'NOPE')).status === 400, 'a choice must be a real symbol at their broker');
  settings = { storeBrokerPassword: false }; await link.connect(U, { login: '12345678', password: 'SecretPw#1', server: 's' });
  ck((await db.collection('brokerAccounts').findOne({ userId: U })).passwordEnc === null, 'with "keep my password" switched off in admin, our copy is erased once connected');
  const novault = createLink({ getDb: () => db, connector, vault: createVault({}), getSettings: async () => settings, symbolNames: async () => [], now: () => clock, publish() {}, log: quiet });
  ck((await novault.connect(U, { login: '12345678', password: 'x1y2z3', server: 's' })).status === 503, 'with no encryption key set up, linking is refused (nothing is stored in plain text)');
  {   // disconnecting takes a few seconds; the watchdog looks at the account in the middle of it, and once more while a retry is already on its way
    const V = '507f1f77bcf86cd799439012'; const up = new Set(); const log2 = []; let n = 0; const told = []; let during = null; let hold = null;
    const slow = { connect: async () => { const accountId = 'v' + (n += 1); up.add(accountId); return { accountId, info: { balance: 1, equity: 1 }, symbols: [] }; }, isConnected: async (id) => !/^v/.test(id) || up.has(id),
      reconnect: async (id) => { log2.push('reconnect'); if (hold) await hold(); up.add(id); return { accountId: id, info: { balance: 1, equity: 1 }, symbols: [] }; }, remove: async (id) => { up.delete(id); if (during) await during(); log2.push('remove'); up.delete(id); } };
    const L = createLink({ getDb: () => db, connector: slow, vault, getSettings: async () => ({}), symbolNames: async () => [], now: () => clock, publish() {}, notify: { notify: async (u, m) => { told.push(m.title); } }, log: quiet });
    const d = { login: '12345678', password: 'SecretPw#1', server: 's' };
    await L.connect(V, d); during = async () => { await L.tick(); await L.tick(); }; await L.disconnect(V); during = null; await L.tick();
    ck(up.size === 0 && !log2.includes('reconnect') && !told.includes('MT5 connection lost'), 'while an account is being disconnected, the watchdog does not bring it back or report a lost connection');
    await L.connect(V, d); up.clear(); await L.tick(); hold = async () => { hold = null; await L.disconnect(V); }; await L.tick();
    ck(log2.includes('reconnect') && up.size === 0 && (await L.status(V)).hasAccount === false, 'disconnecting during a retry leaves nothing running');
  }
  await link.disconnect(U); ck((await link.status(U)).hasAccount === false && calls.includes('remove'), 'disconnecting removes the account and the stored password');

  console.log('— 4. subscription sweep —');
  const sweepMod = require('./subscription-sweep');
  const mkUser = async (until) => (await db.collection('users').insertOne({ name: 'u', phone: String(Math.random()), subscriptionUntil: until ? new Date(until) : null })).insertedId;
  const uExp = String(await mkUser(clock - 60000)); const uOk = String(await mkUser(clock + 86400000)); const uNone = String(await mkUser(null));
  for (const id of [uExp, uOk, uNone]) await db.collection('brokerAccounts').insertOne({ userId: id, botRunning: true, status: 'connected' });
  const pub = []; calls.length = 0;
  const r1 = await sweepMod.sweep({ getDb: () => db, now: () => clock, publish: (c, e, p) => pub.push([c, e, p]) });
  const rows = Object.fromEntries((await db.collection('brokerAccounts').find({ userId: { $in: [uExp, uOk, uNone] } }).toArray()).map((x) => [x.userId, x]));
  ck(r1.stopped === 2 && rows[uExp].botRunning === false && rows[uNone].botRunning === false && rows[uOk].botRunning === true, 'overdue plans are switched off; active plans are left running');
  ck(rows[uExp].botStoppedReason === 'subscription_expired', 'the reason is recorded');
  ck(calls.length === 0, 'the sweep never calls the broker at all: open trades keep their stop-loss and take-profit');
  ck(pub.some((p) => p[0] === 'user:' + uExp && p[1] === 'bot' && /keep their stop-loss/.test(p[2].message)), 'the user is told live, with the reassurance about open trades');
  ck((await db.collection('users').findOne({ _id: require('mongodb').ObjectId.createFromHexString ? require('mongodb').ObjectId.createFromHexString(uExp) : new (require('mongodb').ObjectId)(uExp) })).subscriptionExpiredAt, 'the plan is marked as expired (for the admin and the dashboard)');
  ck((await sweepMod.sweep({ getDb: () => db, now: () => clock, publish() {} })).stopped === 0, 'running again does nothing more (no repeat messages)');
  await db.collection('brokerAccounts').updateOne({ userId: uExp }, { $set: { status: 'connected' } });
  const st2 = await createLink({ getDb: () => db, connector, vault, getSettings: async () => settings, symbolNames: async () => ['EURUSD'], now: () => clock, publish() {}, log: quiet }).startBot(uExp, { subscribed: false });
  ck(st2.status === 402, 'and the bot cannot be started again until the plan is renewed');

  console.log('— 5. risk acceptance, rate limits and the routes —');
  const { app, setConnectorForTests } = require('./server');
  const srv = app.listen(0); const port = srv.address().port;
  const call = (method, path, body, token) => new Promise((resolve) => { const d = body ? JSON.stringify(body) : ''; const r = http.request({ port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d), ...(token ? { authorization: 'Bearer ' + token } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(b || '{}'); } catch (_) { j = { message: b }; } resolve({ status: res.statusCode, json: j }); }); }); r.write(d); r.end(); });
  const reg = { name: 'Risk Tester', phone: '0703000111', password: 'secret1' };
  const noAcc = await call('POST', '/auth/register', reg); ck(noAcc.status === 400 && /Risk Warning/.test(noAcc.json.message), 'sign-up without accepting the Trading Risk Warning is refused');
  ck((await call('POST', '/auth/register', { ...reg, acceptRisk: 'yes' })).status === 400, 'only a real true counts as acceptance');
  const ok = await call('POST', '/auth/register', { ...reg, acceptRisk: true }); ck(ok.status === 200 && ok.json.token, 'with it, the account is created');
  const u = await db.collection('users').findOne({ phone: '0703000111' }) || await db.collection('users').findOne({ name: 'Risk Tester' });
  ck(u && u.riskAcceptedAt instanceof Date && u.riskVersion === 1, 'the moment and the wording version of the acceptance are saved');
  const cfg = await call('GET', '/config'); ck(cfg.json.config.riskWarning.version === 1 && cfg.json.config.riskWarning.text.length > 100 && /financial advice/i.test(cfg.json.config.riskWarning.text), 'the warning text is served to the website (it also fills the dashboard footer)');
  const userTok = ok.json.token;
  ck((await call('GET', '/broker/status')).status === 401, 'the broker routes need a signed-in user');
  const s0 = await call('GET', '/broker/status', null, userTok); ck(s0.json.account.status === 'disconnected' && s0.json.linkAvailable === false, 'before linking, status says disconnected and that linking is not open yet');
  const noLink = await call('POST', '/broker/connect', { login: '12345678', password: 'x1y2z3', server: 's' }, userTok); ck(noLink.status === 503 && /demo testing/.test(noLink.json.message), 'until the connector is plugged in, connecting answers honestly "opens after demo testing"');
  setConnectorForTests(connector);
  ck((await call('POST', '/broker/connect', { login: '12345678', password: 'x1y2z3', server: 's' }, userTok)).status === 402, 'connecting needs an activated account');
  const uid = String(u._id); await db.collection('users').updateOne({ _id: u._id }, { $set: { subscriptionUntil: new Date(Date.now() + 86400000) } });
  const lim = []; for (let i = 0; i < 8; i++) lim.push((await call('POST', '/broker/connect', { login: '12345678', password: 'x1y2z3', server: 's' }, userTok)).status);
  ck(lim.includes(429), 'connecting is rate-limited (6 per 10 minutes per user) so a broker account cannot be locked by repeated tries: ' + lim.join(','));
  const logins = []; for (let i = 0; i < 25; i++) logins.push((await call('POST', '/auth/login', { phone: '0703000222', password: 'wrong' + i })).status);
  ck(logins.includes(429), 'sign-in is rate-limited per address: ' + logins.filter((x) => x === 429).length + ' of 25 refused');
  setConnectorForTests(null); srv.close();
  console.log(bad ? `\n${bad} check(s) failed` : '\nall production-essentials checks pass'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
