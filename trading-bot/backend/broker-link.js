// The link between a user's account here and their MT5 account at the broker: connect, remember (encrypted), reconnect by itself,
// tell the user in plain words what is wrong, and start/stop the bot.
//
// It talks to the broker only through a CONNECTOR object (the MetaApi adapter comes with the demo-testing stage; tests use a pretend one):
//   connector.connect({ login, password, server, platform, transactionId, onProgress, cancelled })  -> { accountId, info:{ balance, equity, freeMargin, currency, leverage, accountType('demo'|'real'), name, server }, symbols:[{symbol, contractSize?, tradeMode?}] }
//   connector.isConnected(accountId)                          -> boolean
//   connector.reconnect(accountId, creds?)                    -> same shape as connect() (creds are passed only if the connector lost the account and must be re-created)
//   connector.disconnect(accountId)  /  connector.remove(accountId)
// It NEVER calls anything that closes or edits an open trade: stop-loss and take-profit live at the broker, so a dropped link, an expired plan
// or a stopped bot leaves every open position protected exactly as it was.
//
// Stored in `brokerAccounts` (one per user): login, server, platform, passwordEnc (AES-256-GCM via vault.js, bound to the user id; never returned by
// any route and never logged), connectorAccountId, status, error, account info, symbol mapping, botRunning.
'use strict';
const { SMALL, FREE_SMALL, isSmall, smallOn, freeOn } = require('./small'); const { isRapid, canRapid } = require('./small'); const { readOwn, lossMax } = require('./own-size');
const { MODES, MOVED, NAMES, modesOn, nameOf } = require('./modes');
const crypto = require('crypto');
const { classify } = require('./broker-errors');
const { mapSymbols, mapOne } = require('./symbol-mapper'); const { identify, byRank } = require('./instruments'); const { MAX_ON } = require('./symbols');
const live = require('./live');

const WAITS = [2, 5, 15, 30, 60, 120, 300].map((s) => s * 1000);   // reconnect back-off
const SLOW_WAIT = 10 * 60 * 1000;                                   // after many failures: one try every 10 minutes, forever
const MANY_FAILS = 12;
const STATUS = { DISCONNECTED: 'disconnected', CONNECTING: 'connecting', CONNECTED: 'connected', RECONNECTING: 'reconnecting', ERROR: 'error' };

// The pairs this account's bot watches: the user's own choice, otherwise the ones that are on for a new bot. A pair the admin closed is not in the mapping.
function pairsOn(a) {
  const map = (a && a.mapping) || {}; const mine = a && a.botSettings && a.botSettings.symbols; const all = Object.keys(map); const def = all.some((k) => map[k].def) ? all.filter((k) => map[k].def) : all.slice(0, MAX_ON);
  return (mine && mine.length ? mine.filter((k) => map[k]) : def).slice(0, MAX_ON);
}

// Which MT5 account a stored equity figure came from. A short fingerprint, so no account number is kept after the account is unlinked.
const acctKey = (a) => crypto.createHash('sha256').update([a.userId, a.login, a.server].join('|')).digest('hex').slice(0, 16);
// Equity rows of the account that is linked now, oldest first. Someone who changes from one MT5 account to another must not see both joined into one line
// (a huge false drop or jump). Rows from before the fingerprint existed count from the moment this account was linked.
async function equityOf(db, userId, a, sinceMs) {
  // After a large deposit or withdrawal the line starts afresh: the jump is not a result (runner.js noticeFunds).
  const st = a ? await db.collection('botState').findOne({ userId: String(userId) }) : null; const fresh = (st && st.fund && st.fund.key === acctKey(a) && st.fund.at) || 0;
  const rows = await db.collection('equitySnapshots').find({ userId: String(userId), ...(sinceMs ? { t: { $gte: new Date(sinceMs) } } : {}) }, { projection: { t: 1, equity: 1, acct: 1 } }).sort({ t: -1 }).limit(20000).toArray();
  const key = a ? acctKey(a) : null; const from = a && a.createdAt ? new Date(a.createdAt).getTime() : 0;
  return rows.reverse().map((r) => ({ t: new Date(r.t).getTime(), equity: r.equity, acct: r.acct })).filter((r) => !key || (r.acct ? r.acct === key : r.t >= from)).filter((r) => r.t >= fresh).map(({ t, equity }) => ({ t, equity }));
}

/** Was this trade made on the MT5 account that is linked now? Trades from before the fingerprint existed count from the moment it was linked. */
const onAccount = (a) => { const key = acctKey(a); const from = a.createdAt ? new Date(a.createdAt).getTime() : 0; return (x) => (x.acct ? x.acct === key : new Date(x.openedAt || x.createdAt || 0).getTime() >= from); };

function createLink({ getDb, connector, vault, getSettings, symbolNames, now = () => Date.now(), publish = live.publish, log = console, notify = null, graceMs = 8000 }) {
  const col = () => getDb().collection('brokerAccounts');
  // Notifications (the bell): `notify(userId, { type, title, body, data, dedupeKey })`. Optional, and never allowed to break a connection: errors are swallowed.
  let notifier = notify;
  const setNotifier = (fn) => { notifier = fn; };
  const tell = async (uid, payload) => { if (!notifier) return; try { await notifier(String(uid), payload); } catch (_) { /* a failed bell must not break the link */ } };
  const bucket = (ms) => Math.floor(now() / ms);   // flapping links tell the user at most once per state per 10 minutes
  const TEN = 10 * 60 * 1000;
  // Equity history for the performance chart: at most one row per user per 15 minutes (plus one forced at bot start/stop). TTL 400 days (db.js).
  const lastSnap = new Map();
  async function snapshot(userId, account, { force = false } = {}) {
    try {
      const uid = String(userId); const info = account && account.info; const ok = (v) => typeof v === 'number' && Number.isFinite(v);
      if (!info || !ok(info.equity)) return false;
      const t = now(); const acct = acctKey(account); const slot = uid + acct; const snaps = getDb().collection('equitySnapshots');
      if (!force) {
        let last = lastSnap.get(slot);
        if (last == null) { const prev = await snaps.find({ userId: uid, acct }).sort({ t: -1 }).limit(1).toArray(); last = prev[0] ? new Date(prev[0].t).getTime() : 0; }
        if (t - last < 15 * 60 * 1000) { lastSnap.set(slot, last); return false; }
      }
      await snaps.insertOne({ userId: uid, acct, t: new Date(t), equity: info.equity, balance: ok(info.balance) ? info.balance : null });
      lastSnap.set(slot, t);
      return true;
    } catch (_) { return false; }
  }
  const locks = new Set();   // one connect/reconnect at a time per user
  const jobs = new Map();    // userId -> the first connection that is being made in the background: { cancelled }
  // Waits for a background job, but not longer than `ms` (a first connection can take minutes; nobody should hold a page or the tick for that).
  const settle = (job, ms) => { let timer; return Promise.race([job, new Promise((done) => { timer = setTimeout(done, ms); if (timer.unref) timer.unref(); })]).finally(() => clearTimeout(timer)); };
  // The admin's list: strings, or { name, enabled, label, kind }. On it and enabled = on for a new bot; on it and switched off = closed to everyone.
  const adminList = async () => ((typeof symbolNames === 'function' ? await symbolNames() : symbolNames) || []).map((x) => (typeof x === 'string' ? { name: x, enabled: true } : x));
  const namesNow = async () => (await adminList()).filter((x) => x.enabled !== false).map((x) => x.name);
  // Our name -> the broker's name, for every instrument on the broker's list that we recognise. `def` marks the pairs that are on for a new bot.
  const keyOf = (list) => 'v2:' + list.map((x) => x.name + (x.enabled === false ? '-' : '')).join();
  async function mapFor(symbols, choices) {
    const list = await adminList(); const names = list.filter((x) => x.enabled !== false).map((x) => x.name); const mapping = mapSymbols(names, symbols, choices);
    for (const x of list) if (mapping[x.name]) { const i = identify(x.name) || {}; Object.assign(mapping[x.name], { label: x.label || i.label || '', kind: x.kind || i.kind || 'other', def: true }); }
    const listed = new Set(list.flatMap((x) => [x.name, (identify(x.name) || {}).name])); const groups = {};
    for (const s of symbols) { const i = identify(typeof s === 'string' ? s : s.symbol); if (i && !listed.has(i.name)) (groups[i.name] = groups[i.name] || []).push(s); }
    for (const n of Object.keys(groups).sort(byRank)) { const m = mapOne(n, groups[n], choices && choices[n]); if (m.status !== 'missing') { const i = identify(n); mapping[n] = { ...m, label: i.label, kind: i.kind }; } }
    return { mapping, mapKey: keyOf(list) };
  }
  const clean = (v, n = 80) => String(v == null ? '' : v).trim().slice(0, n);

  // Scalping on a demo without limits runs without stop-losses (rapid.js): the texts must not promise one.
  const keeps = (a) => (isRapid(a) ? 'Open scalps have no stop-loss. They are closed as soon as the link is back.' : 'Trades you already have keep their stop-loss and take-profit.');
  // What the user may see: never the password, never the encrypted text.
  const publicView = (a) => !a ? { status: STATUS.DISCONNECTED, botRunning: false, hasAccount: false } : {
    hasAccount: true, status: a.status, login: a.login, server: a.server, platform: a.platform, accountType: (a.info || {}).accountType || null,
    account: a.info ? { balance: a.info.balance, equity: a.info.equity, freeMargin: a.info.freeMargin, currency: a.info.currency, leverage: a.info.leverage, name: a.info.name } : null,
    botRunning: !!a.botRunning, botStoppedReason: a.botStoppedReason || '', botNote: a.botNote || '', botSettings: a.botSettings || null, small: isSmall(a.info) ? { on: smallOn(a.botSettings, a.info, a.info.accountType || null), perTrade: freeOn(a.botSettings, null, a.info.accountType) ? FREE_SMALL : SMALL.perTrade, daily: SMALL.daily } : null, rapid: isRapid(a), rapidCan: canRapid(a), free: (a.info || {}).accountType === 'demo' ? freeOn(a.botSettings, null, 'demo') : null, lossMax: lossMax(freeOn(a.botSettings, null, (a.info || {}).accountType)),
    error: a.error ? { code: a.error.code, title: a.error.title, message: a.error.message, at: a.error.at, fixBy: a.error.fixBy, suggestions: a.error.suggestions || undefined } : null,
    lastTradeError: a.lastTradeError ? { code: a.lastTradeError.code, title: a.lastTradeError.title, message: a.lastTradeError.message, symbol: a.lastTradeError.symbol || null, at: a.lastTradeError.at } : null,
    connectedAt: a.connectedAt || null, stage: a.status === STATUS.CONNECTING ? a.stage || 'preparing' : null, startedAt: a.status === STATUS.CONNECTING ? a.startedAt || null : null,
    nextRetryAt: a.status === STATUS.RECONNECTING || a.status === STATUS.CONNECTING ? a.nextRetryAt || null : null, attempts: a.attempts || 0,
    // Only the pairs that are on, or are on for a new bot: this view goes out every few seconds and a broker may have hundreds. All of them: pairs().
    mapping: a.mapping ? ((on) => Object.fromEntries(Object.entries(a.mapping).filter(([k, v]) => on.has(k) || v.def).map(([k, v]) => [k, { status: v.status, broker: v.broker, candidates: v.status === 'ambiguous' ? v.candidates : undefined, reason: v.reason, label: v.label || '', kind: v.kind || '', on: on.has(k) }])))(new Set(pairsOn(a))) : null,
  };
  const emit = (userId, a) => { try { publish('user:' + userId, 'broker', publicView(a)); publish('admin', 'broker', { userId: String(userId), status: a.status, botRunning: !!a.botRunning, error: a.error ? a.error.title : '' }); } catch (_) { /* live is best effort */ } };

  async function save(userId, patch) { await col().updateOne({ userId: String(userId) }, { $set: { ...patch, updatedAt: new Date(now()) } }); const a = await col().findOne({ userId: String(userId) }); emit(userId, a); return a; }

  async function applySuccess(userId, a, res) {
    const prev = a.status;   // read before saving: the row object may be updated in place
    const mapped = await mapFor(res.symbols || [], a.symbolChoices || {});
    const s = (await getSettings()) || {};
    const patch = { status: STATUS.CONNECTED, connectorAccountId: res.accountId || a.connectorAccountId, info: res.info || a.info, symbols: (res.symbols || []).map((x) => (typeof x === 'string' ? { symbol: x } : { symbol: x.symbol, contractSize: x.contractSize || null })).slice(0, 3000), ...mapped, error: null, attempts: 0, nextRetryAt: null, connectedAt: new Date(now()) };
    // Owner's switch: with `storeBrokerPassword` off we erase our copy as soon as the connector has the account (the connector keeps it for itself).
    if (s.storeBrokerPassword === false) patch.passwordEnc = null;
    const saved = await save(userId, patch);
    if (prev !== STATUS.CONNECTED) await tell(userId, { type: 'link', title: prev === STATUS.RECONNECTING ? 'MT5 reconnected' : 'MT5 connected', body: prev === STATUS.RECONNECTING ? 'Your MT5 account is connected again.' : 'Your MT5 account is linked and the dashboard shows its live figures.', data: { state: 'connected' }, dedupeKey: `link:connected:${bucket(TEN)}` });
    return saved;
  }
  async function applyFailure(userId, a, err) {
    const prev = a.status;   // read before saving: the row object may be updated in place
    const c = classify(err);
    const attempts = (a.attempts || 0) + 1;
    // The real reason goes to the server log (already stripped of the token; never the password), so a problem can be diagnosed with journalctl.
    try { (log.warn || log.log).call(log, `[broker] user ${userId} link problem #${attempts}: ${c.code} | http=${err && err.status || '-'} ${err && err.stringCode || ''} | ${String((err && err.message) || err).replace(/\s+/g, ' ').slice(0, 240)}`); } catch (_) { /* logging must never break a reconnect */ }
    // `detail` is the service's own wording: shown to the owner in the admin panel only (publicView never returns it), so a problem can be understood without the server log.
    const detail = String((err && err.message) || '').replace(/\s+/g, ' ').slice(0, 240);
    const base = { error: { code: c.code, title: c.title, message: c.message, fixBy: c.fixBy, at: new Date(now()), detail, ...(err && err.suggestions && err.suggestions.length ? { suggestions: err.suggestions } : {}) }, attempts };
    const first = prev === STATUS.CONNECTING;   // never signed in with these details yet
    // An account that was never created at the connector is retried only a few times by itself: every try logs in to the broker with the saved password.
    const giveUp = c.retry === 'never' || ((first || !a.connectorAccountId) && attempts >= 3);
    if (giveUp) {
      // Giving up on a first connection: do not leave a cloud account running (it is billed) that has never worked.
      const left = first && ((err && err.accountId) || a.connectorAccountId);
      if (left) { try { await connector.remove(left); } catch (_) { /* best effort */ } base.connectorAccountId = null; }
      const stops = c.stopBot && a.botRunning;
      const saved = await save(userId, { ...base, status: STATUS.ERROR, nextRetryAt: null, botRunning: c.stopBot ? false : a.botRunning, botStoppedReason: c.stopBot ? c.code : a.botStoppedReason, ...(stops ? { botStoppedAt: new Date(now()) } : {}) });
      if (prev !== STATUS.ERROR) await tell(userId, { type: 'link', title: 'MT5 link problem: ' + c.title, body: c.message, data: { state: 'error', code: c.code }, dedupeKey: `link:error:${c.code}:${bucket(TEN)}` });
      if (stops) await tell(userId, { type: 'bot', title: 'Bot stopped: ' + c.title, body: 'The bot stopped opening new trades. ' + keeps(a), data: { running: false, reason: c.code } });
      return saved;
    }
    const wait = attempts >= MANY_FAILS ? SLOW_WAIT : WAITS[Math.min(attempts - 1, WAITS.length - 1)];
    const saved = await save(userId, { ...base, status: first ? STATUS.CONNECTING : STATUS.RECONNECTING, nextRetryAt: new Date(now() + wait) });
    if (prev === STATUS.CONNECTED) await tell(userId, { type: 'link', title: 'MT5 connection lost', body: 'We are trying to reconnect. ' + keeps(a), data: { state: 'reconnecting' }, dedupeKey: `link:lost:${bucket(TEN)}` });
    return saved;
  }

  // Makes the first connection. Saved step by step (stage, cloud account id, transaction id), so a server restart goes on where it was.
  // The caller holds the lock; it is released here, unless the user cancelled meanwhile (then it already was).
  async function firstLink(uid, creds) {
    const job = { cancelled: false }; jobs.set(uid, job); let known = null;
    const row = () => col().findOne({ userId: uid });
    const dropCloud = async (id) => { if (!id) return; const cur = await row(); if (cur && cur.connectorAccountId === id) return; try { await connector.remove(id); } catch (_) { /* best effort */ } };
    try {
      const a0 = await row();
      try {
        const res = await connector.connect({ ...creds, names: await namesNow(), transactionId: a0 && a0.linkTx, cancelled: () => job.cancelled,
          onProgress: async ({ stage, accountId }) => { if (accountId) known = accountId; if (!job.cancelled) await save(uid, { stage, ...(accountId ? { connectorAccountId: accountId } : {}) }); } });
        if (job.cancelled) { await dropCloud(res.accountId); return null; }
        return await applySuccess(uid, await row(), res);
      } catch (err) {
        if (job.cancelled) { await dropCloud(known); return null; }
        return await applyFailure(uid, await row(), err);
      }
    } finally { if (jobs.get(uid) === job) { jobs.delete(uid); locks.delete(uid); } }
  }

  // First connection (or a new password): the user gave login, password and the broker server.
  async function connect(userId, input) {
    const uid = String(userId);
    const login = clean(input.login, 20); const server = clean(input.server, 80); const password = String(input.password || '').trim();   /* phone keyboards like to add a space */ const platform = input.platform === 'mt4' ? 'mt4' : 'mt5';
    if (!/^\d{4,12}$/.test(login)) return { ok: false, status: 400, message: 'Enter your MT5 login number (digits only).' };
    if (!server) return { ok: false, status: 400, message: 'Enter your broker server name, exactly as shown in MT5.' };
    if (!password || password.length > 100) return { ok: false, status: 400, message: 'Enter your MT5 trading password.' };
    if (!vault.ready) return { ok: false, status: 503, message: 'Account linking is not available yet. Please try again later.' };
    if (locks.has(uid)) return { ok: false, status: 429, message: 'A connection is already being made. Please wait a moment.' };
    locks.add(uid);
    let job;
    try {
      const existing = await col().findOne({ userId: uid });
      const passwordEnc = vault.encrypt(password, 'broker:' + uid);
      if (existing && existing.connectorAccountId && existing.login !== login) { try { await connector.remove(existing.connectorAccountId); } catch (_) { /* best effort */ } await save(uid, { connectorAccountId: null }); }
      await col().updateOne({ userId: uid }, { $set: { userId: uid, login, server, platform, passwordEnc, status: STATUS.CONNECTING, stage: 'preparing', startedAt: new Date(now()), linkTx: crypto.randomBytes(16).toString('hex'), nextRetryAt: null, error: null, attempts: 0, updatedAt: new Date(now()) }, $setOnInsert: { botRunning: false, createdAt: new Date(now()) } }, { upsert: true });
      emit(uid, await col().findOne({ userId: uid }));
      job = firstLink(uid, { login, password, server, platform });
    } catch (e) { locks.delete(uid); throw e; }
    job.catch((e) => { log.error('[broker] first connection failed unexpectedly:', e && e.message); });
    // A wrong password is known within seconds, so wait a moment for a straight answer; a slow first start goes on in the background.
    await settle(job, graceMs);
    const a = await col().findOne({ userId: uid });
    if (!a) return { ok: false, status: 409, message: 'The connection was cancelled.' };
    if (a.status === STATUS.CONNECTED || a.status === STATUS.CONNECTING) return { ok: true, status: 200, account: publicView(a) };
    return { ok: false, status: 422, message: a.error ? a.error.title + '. ' + a.error.message : 'We could not connect that account.', account: publicView(a) };
  }

  const status = async (userId) => publicView(await col().findOne({ userId: String(userId) }));

  async function disconnect(userId) {
    const uid = String(userId); const a = await col().findOne({ userId: uid });
    if (!a) return { ok: true };
    const running = jobs.get(uid); if (running) { running.cancelled = true; jobs.delete(uid); locks.delete(uid); }   // still connecting: stop waiting and let the user start again
    // Scalps have no stop-loss, so they are closed before the account is let go (server.js sets `beforeLeave`).
    let left = 0; if (self.beforeLeave) { try { if (a.botRunning) await save(uid, { botRunning: false, botStoppedReason: 'user' }); left = await self.beforeLeave(uid); } catch (e) { log.error('[broker] scalps not closed before unlinking:', e && e.message); } }
    await col().deleteOne({ userId: uid });          // first, so that tick() does not see an account going down and bring it back while it is being removed
    try { if (a.connectorAccountId) await connector.remove(a.connectorAccountId); } catch (_) { /* the account is deleted on our side anyway */ }
    emit(uid, { status: STATUS.DISCONNECTED, botRunning: false });
    await tell(uid, { type: 'link', title: 'MT5 disconnected', body: 'Your MT5 account was unlinked' + (left ? `, but ${left} ${left === 1 ? 'scalp is' : 'scalps are'} still open without a stop-loss. Close them in your MT5 app now.` : a.botRunning ? ' and the bot stopped. ' + (isRapid(a) ? 'Its open scalps were closed.' : 'Trades you already have keep their stop-loss and take-profit.') : '.'), data: { state: 'disconnected' } });
    return { ok: true };
  }

  // Bot on/off. Starting needs an active plan and a healthy link; stopping never touches open trades.
  async function startBot(userId, { subscribed }) {
    const uid = String(userId); const a = await col().findOne({ userId: uid });
    if (!subscribed) return { ok: false, status: 402, message: 'Your activation has expired. Renew it to start the bot.' };
    if (!a) return { ok: false, status: 409, message: 'Connect your MT5 account first.' };
    if (a.status !== STATUS.CONNECTED) return { ok: false, status: 409, message: a.error ? a.error.title + '. ' + a.error.message : 'Your MT5 account is not connected right now.' };
    const mapping = a.mapping || {}; const ready = pairsOn(a).filter((n) => mapping[n] && mapping[n].status === 'mapped').length;
    if (!ready) return { ok: false, status: 409, message: 'None of the pairs that are on can be traded at your broker. Switch on another pair first.' };
    const wasRunning = !!a.botRunning;
    const next = await save(uid, { botRunning: true, botStoppedReason: '', botSince: wasRunning && a.botSince ? a.botSince : new Date(now()), error: a.error && a.error.fixBy === 'user' ? a.error : null });
    if (!wasRunning) { await snapshot(uid, next, { force: true }); await tell(uid, { type: 'bot', title: 'Bot started', body: 'The bot is running and will look for trades on your chosen pairs.', data: { running: true } }); }
    return { ok: true, status: 200, account: publicView(next) };
  }
  async function stopBot(userId, reason = 'user') {
    const uid = String(userId); const a = await col().findOne({ userId: uid });
    if (!a) return { ok: true };
    const was = !!a.botRunning;
    const next = await save(uid, { botRunning: false, botStoppedReason: reason, ...(was ? { botStoppedAt: new Date(now()) } : {}) });
    if (was) {
      await snapshot(uid, next, { force: true });
      const left = isRapid(a) ? 'Its open scalps are closed now.' : 'Trades you already have keep their stop-loss and take-profit.';
      const T = { user: ['Bot stopped', 'You stopped the bot. ' + left], loss_limit: ['Your loss limit was reached', 'The bot closed its trades and stopped. Start it again when you are ready.'], profit_limit: ['Your profit limit was reached', 'The bot closed its trades and stopped, to keep the profit. Start it again when you are ready.'], emergency_stop: ['Emergency stop', 'The bot was stopped at once. No new trades will open.'], subscription_expired: ['Bot stopped: your plan ended', 'Your activation has expired, so the bot stopped. ' + left] }[reason] || ['Bot stopped', 'The bot stopped opening new trades. ' + left];
      if (reason !== 'emergency_stop') await tell(uid, { type: 'bot', title: T[0], body: T[1], data: { running: false, reason } });
    }
    return { ok: true, status: 200, account: publicView(next) };
  }
  // Records a refused trade (no margin, market closed...) without dropping the connection. Fatal ones (trading not allowed) stop the bot.
  async function recordTradeError(userId, err, symbol) {
    const uid = String(userId); const a = await col().findOne({ userId: uid }); if (!a) return null;
    const c = classify(err);
    const patch = { lastTradeError: { code: c.code, title: c.title, message: c.message, symbol: symbol || null, at: new Date(now()) } };
    const stops = c.stopBot && a.botRunning;
    if (c.stopBot) { patch.botRunning = false; patch.botStoppedReason = c.code; patch.error = { code: c.code, title: c.title, message: c.message, fixBy: c.fixBy, at: new Date(now()) }; if (stops) patch.botStoppedAt = new Date(now()); }
    const saved = await save(uid, patch);
    if (stops) await tell(uid, { type: 'bot', title: 'Bot stopped: ' + c.title, body: c.message, data: { running: false, reason: c.code } });
    return { classified: c, account: publicView(saved) };
  }
  async function chooseSymbol(userId, canonical, brokerName) {
    const uid = String(userId); const a = await col().findOne({ userId: uid }); if (!a) return { ok: false, status: 409, message: 'Connect your MT5 account first.' };
    if (!(await namesNow()).includes(canonical) && !(a.mapping || {})[canonical]) return { ok: false, status: 400, message: 'Unknown symbol.' };
    if (!(a.symbols || []).some((s) => s.symbol === brokerName)) return { ok: false, status: 400, message: 'Your broker has no symbol with that name.' };
    const choices = { ...(a.symbolChoices || {}), [canonical]: brokerName };
    return { ok: true, status: 200, account: publicView(await save(uid, { symbolChoices: choices, ...(await mapFor(a.symbols || [], choices)) })) };
  }
  // Every pair this broker offers, for the Pairs screen: the ones that are on first, then the best known.
  async function pairs(userId) {
    const a = await col().findOne({ userId: String(userId) }); if (!a) return { pairs: [], max: MAX_ON };
    const on = new Set(pairsOn(a)); const row = ([name, m]) => ({ name, label: m.label || '', kind: m.kind || 'other', status: m.status, broker: m.broker, candidates: m.status === 'ambiguous' ? m.candidates : undefined, on: on.has(name), def: !!m.def });
    return { max: MAX_ON, pairs: Object.entries(a.mapping || {}).map(row).sort((x, y) => Number(y.on) - Number(x.on) || byRank(x.name, y.name)) };
  }
  // An account that connected before the list changed (or before this version) gets the new pairs without connecting again.
  const remapAt = new Map();
  async function refreshPairs(a) {
    const uid = a.userId; if (a.mapKey === keyOf(await adminList()) || now() - (remapAt.get(uid) || -Infinity) < 60000) return;
    remapAt.set(uid, now());
    try {
      const symbols = await connector.listSymbols(a.connectorAccountId, await namesNow()); if (!symbols || !symbols.length) return;
      const cur = await col().findOne({ userId: uid }); if (!cur || cur.connectorAccountId !== a.connectorAccountId) return;
      await save(uid, { symbols: symbols.map((x) => ({ symbol: x.symbol, contractSize: x.contractSize || null })).slice(0, 3000), ...(await mapFor(symbols, cur.symbolChoices || {})) });
    } catch (e) { log.warn('[broker] could not read the list of pairs again: ' + String((e && e.message) || e).slice(0, 120)); }
  }

  // Runs every few seconds: reconnect what dropped, and notice connections that died silently.
  async function tick() {
    const t = now(); let acted = 0;
    const rows = await col().find({ status: { $in: [STATUS.CONNECTED, STATUS.RECONNECTING, STATUS.CONNECTING] } }).toArray();
    for (const a of rows) {
      const uid = a.userId; if (locks.has(uid)) continue;
      if (a.status === STATUS.CONNECTED) {
        let alive = true; try { alive = a.connectorAccountId ? await connector.isConnected(a.connectorAccountId) : false; } catch (_) { alive = false; }
        if (alive) { await refreshPairs(a); continue; }
        if (!(await save(uid, { status: STATUS.RECONNECTING, error: { code: 'connection_lost', ...pick(classify({ code: 'connection_lost' })), at: new Date(t) }, nextRetryAt: new Date(t), attempts: 0 }))) continue;      // disconnected by the user meanwhile: nothing was lost
        await tell(uid, { type: 'link', title: 'MT5 connection lost', body: 'We are trying to reconnect. ' + keeps(a), data: { state: 'reconnecting' }, dedupeKey: `link:lost:${bucket(TEN)}` });
        continue;                                  // the retry happens on the next tick (no hammering within the same second)
      }
      if (a.nextRetryAt && new Date(a.nextRetryAt).getTime() > t) continue;
      if (a.status === STATUS.CONNECTING) {        // a first connection: the next try, or one that a server restart interrupted
        let creds = null;
        try { creds = a.passwordEnc ? { login: a.login, server: a.server, platform: a.platform, password: vault.decrypt(a.passwordEnc, 'broker:' + uid) } : null; } catch (e) { log.error('[broker] cannot read a stored credential:', e.code); }
        acted += 1;
        if (!creds) { await save(uid, { status: STATUS.ERROR, nextRetryAt: null, error: { code: 'connection_lost', title: 'Please connect again', message: 'The connection was interrupted. Enter your MT5 password again to connect.', fixBy: 'user', at: new Date(t) } }); continue; }
        locks.add(uid);
        const job = firstLink(uid, creds); job.catch((e) => { log.error('[broker] first connection failed unexpectedly:', e && e.message); });
        await settle(job, Math.min(graceMs, 1000));
        continue;
      }
      locks.add(uid); acted += 1;
      try {
        let creds = null;
        if (a.passwordEnc) { try { creds = { login: a.login, server: a.server, platform: a.platform, password: vault.decrypt(a.passwordEnc, 'broker:' + uid) }; } catch (e) { log.error('[broker] cannot read a stored credential:', e.code); } }
        if (!(await col().findOne({ userId: uid }))) continue;                                   // disconnected by the user meanwhile
        const res = await connector.reconnect(a.connectorAccountId, creds, { names: await namesNow() });
        if (!(await col().findOne({ userId: uid }))) { try { await connector.remove(res.accountId || a.connectorAccountId); } catch (_) { /* best effort */ } continue; }
        await applySuccess(uid, a, res);
      } catch (err) { if (await col().findOne({ userId: uid })) await applyFailure(uid, a, err); }
      finally { locks.delete(uid); }
    }
    return acted;
  }
  const pick = (c) => ({ title: c.title, message: c.message, fixBy: c.fixBy });
  // Fresh balance/equity from the runner (shown live on the dashboard). Only the figures change; nothing else about the link.
  async function updateInfo(userId, info) {
    const uid = String(userId); const a = await col().findOne({ userId: uid }); if (!a) return null;
    const next = await save(uid, { info: { ...(a.info || {}), balance: info.balance, equity: info.equity, margin: info.margin, freeMargin: info.freeMargin }, infoAt: new Date(now()) });
    await snapshot(uid, next);
    return next;
  }
  // A short sentence for the dashboard about why the bot is idle (for example "real accounts are not open yet"). '' clears it.
  async function setBotNote(userId, note) {
    const uid = String(userId); const a = await col().findOne({ userId: uid }); if (!a || (a.botNote || '') === (note || '')) return null;
    return save(uid, { botNote: note || '' });
  }
  // What the user chose for their bot: risk per trade, strategy mode, which pairs. Limits come from the admin; the engine caps risk at 2 percent anyway.
  async function setBotSettings(userId, input, { maxRisk = 1, defaultRisk = 0.5, defaultMode = 'day', enabled = [], modes = modesOn({}) } = {}) {
    const uid = String(userId); const a = await col().findOne({ userId: uid });
    if (!a) return { ok: false, status: 409, message: 'Connect your MT5 account first.' };
    const cur = a.botSettings || {}; const next = { riskPercent: cur.riskPercent == null ? defaultRisk : cur.riskPercent, mode: MOVED[cur.mode] || cur.mode || defaultMode, symbols: cur.symbols || null, ...(typeof cur.small === 'boolean' ? { small: cur.small } : {}), ...(typeof cur.free === 'boolean' ? { free: cur.free } : {}) };
    if (input.free !== undefined) { if (typeof input.free !== 'boolean') return { ok: false, status: 400, message: 'Choose on or off for no limits.' }; next.free = input.free; }
    if (input.small !== undefined) { if (typeof input.small !== 'boolean') return { ok: false, status: 400, message: 'Choose on or off for small account trades.' }; next.small = input.small; }
    const own = readOwn(input, cur, freeOn(next, null, (a.info || {}).accountType), MODES.some((m) => m.id === input.mode) ? input.mode : next.mode, now()); if (own.message) return { ok: false, status: 400, message: own.message }; Object.assign(next, own.set);
    if (input.riskPercent !== undefined) {
      const r = Number(input.riskPercent);
      if (!Number.isFinite(r) || r < 0.1) return { ok: false, status: 400, message: 'Risk per trade must be at least 0.1 percent.' };
      if (r > maxRisk + 1e-9) return { ok: false, status: 400, message: `The most you can risk per trade is ${maxRisk} percent.` };
      next.riskPercent = Math.round(r * 100) / 100;
    }
    if (input.mode !== undefined) { if (!MODES.some((m) => m.id === input.mode)) return { ok: false, status: 400, message: NAMES }; if (!modes.includes(input.mode)) return { ok: false, status: 400, message: `${nameOf(input.mode)} is switched off at the moment. Choose another one.` }; next.mode = input.mode; }
    if (input.symbols !== undefined) {
      if (!Array.isArray(input.symbols)) return { ok: false, status: 400, message: 'Choose which pairs to trade.' };
      const want = [...new Set(input.symbols.map((x) => String(x).toUpperCase()))]; const ok = new Set([...enabled.map((x) => String(x).toUpperCase()), ...Object.keys(a.mapping || {})]);
      if (want.some((x) => !ok.has(x))) return { ok: false, status: 400, message: 'One of those pairs is not available.' };
      if (want.length > MAX_ON) return { ok: false, status: 400, message: `A bot can watch ${MAX_ON} pairs at most. Switch one off first.` };
      next.symbols = want.length ? want : null;   // none chosen = the ones that are on for a new bot
    }
    return { ok: true, status: 200, account: publicView(await save(uid, { botSettings: next })) };
  }
  const self = { beforeLeave: null, connect, status, disconnect, startBot, stopBot, recordTradeError, chooseSymbol, pairs, tick, publicView, updateInfo, setBotNote, setBotSettings, setNotifier, snapshot, STATUS };
  return self;
}
module.exports = { pairsOn, acctKey, onAccount, equityOf, createLink, WAITS, SLOW_WAIT, MANY_FAILS, STATUS };
