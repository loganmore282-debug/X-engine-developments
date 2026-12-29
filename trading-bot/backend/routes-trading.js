// Routes for trading data (overview, positions, history, performance, emergency stop), notifications and account security.
// Owned by the trading-data agent. The exact request/response shapes are in API-TRADING.md (keep both in step).
//
// Conventions (same as the rest of the server): every JSON answer has `status: 'success' | 'error'` (errors also have `message`). User routes use
// requireAuth and only ever read the signed-in user's own rows (never a user id from the request). /admin routes are already behind the admin gate.
'use strict';
const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const stats = require('./trade-stats');
const paging = require('./paging');
const subSweep = require('./subscription-sweep');
const { RETRY_WINDOW_MS } = require('./trade-results');
const { classify } = require('./broker-errors'); const { smallOn, isRapid } = require('./small'); const { equityOf, onAccount, acctKey } = require('./broker-link'); const { growthOf } = require('../engine/growth'); const { targetsOf } = require('../engine/tradeManagement');

const DAY = 86400000;
const LIVE_TTL_MS = 5000;          // broker figures are cached this long per user, so many tabs never hammer MetaApi
const LIVE_STALE_MS = 60000;       // if the broker cannot be reached, figures at most this old are still shown (with the time they are from)
const RANGES = { '7d': 7, '30d': 30, '90d': 90, all: null };
const FINAL_STATES = ['open', 'pending', 'closed'];   // 'failed' rows (refused orders) are never shown as trades

const iso = (v) => { if (v == null) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
let deps = null;   // set by mount(); the admin extras used by server.js read it

function apiTrade(r, now = Date.now()) {
  const closedMs = stats.closedMs(r);
  return {
    id: String(r._id), symbol: r.symbol, brokerSymbol: r.brokerSymbol || null, side: r.side, lots: num(r.lots), entry: num(r.entry), sl: num(r.sl), tp: num(r.tp),
    status: r.status, openedAt: iso(r.openedAt), closedAt: r.status === 'closed' ? iso(closedMs) : null, closePrice: num(r.closePrice), profit: num(r.profit), closeReason: r.status === 'closed' ? (r.closeReason || 'unknown') : null, closeCode: r.status === 'closed' ? r.closeCode || null : null,
    resultPending: r.status === 'closed' && num(r.profit) === null && !!r.positionId && closedMs != null && now - closedMs <= RETRY_WINDOW_MS,
    confluence: String(r.confluence || '').replace(/^(\d) of \d$/, '$1 of 4'),   // stored as agreed and needed (3 of 2); people read it as agreed out of the four there are
    steps: r.steps || 0, grade: r.grade || null, checks: r.checks || null, reasons: Array.isArray(r.reasons) ? r.reasons : [], strategy: r.strategy || '', mode: r.mode || '', riskAmount: num(r.riskAmount), riskPercent: num(r.riskPercent),
  };
}

const money2 = (list) => Math.round(list.reduce((n, v) => n + v, 0) * 100) / 100;

exports.mount = function mount(ctx) {
  const { app, ah, fail, requireAuth, getDb, live, audit, settingsLib, link, runner, authLib, rateLimit, notifier, security, connectorProxy, currentConnector, publicUser } = ctx;
  deps = ctx;
  const col = (n) => getDb().collection(n);
  const now = () => Date.now();
  const toOid = (id) => { try { return new ObjectId(String(id)); } catch (_) { return null; } };

  // The rest of the system tells the bell through ONE notifier (notifications.js). Set here so server.js stays untouched by it.
  if (notifier) {
    const f = (uid, payload) => notifier.notify(uid, payload);
    subSweep.setNotifier(f); ctx.billing.setNotifier(f);
    if (link && link.setNotifier) link.setNotifier(f);
    if (runner && runner.setNotifier) runner.setNotifier(f);
    if (security && security.setNotifier) security.setNotifier(f);
  }

  // ═══ 1. TRADING DATA ═══════════════════════════════════════════════════════
  const acctOf = (uid) => col('brokerAccounts').findOne({ userId: String(uid) });

  // Live figures from the broker, cached ~5 s per user and shared by simultaneous callers. Returns { info, positions, at } or null.
  const liveCache = new Map();   // uid -> { at, data, promise }
  const lastInfoPush = new Map();
  async function liveData(a, uid, { fresh = false } = {}) {
    if (!a || a.status !== 'connected' || !a.connectorAccountId) return null;
    const c = liveCache.get(uid); const t = now();
    if (c && c.data && !fresh && t - c.at < (isRapid(a) ? 1500 : LIVE_TTL_MS)) return c.data;
    if (c && c.promise) return c.promise;
    const entry = c || { at: 0, data: null, promise: null }; liveCache.set(uid, entry);
    entry.promise = (async () => {
      try {
        const [info, positions] = await Promise.all([connectorProxy.getAccountInfo(a.connectorAccountId), connectorProxy.getPositions(a.connectorAccountId)]);
        entry.data = { info, positions, at: now() }; entry.at = entry.data.at;
        // keep the stored dashboard figures (and the equity history) fresh, at most every 15 s
        if (now() - (lastInfoPush.get(uid) || 0) > 15000) { lastInfoPush.set(uid, now()); link.updateInfo(uid, info).catch(() => {}); if (lastInfoPush.size > 5000) lastInfoPush.delete(lastInfoPush.keys().next().value); }
        return entry.data;
      } catch (e) {
        if (entry.data && now() - entry.data.at <= LIVE_STALE_MS) return { ...entry.data, stale: true };
        return null;
      } finally { entry.promise = null; if (liveCache.size > 3000) liveCache.delete(liveCache.keys().next().value); }
    })();
    return entry.promise;
  }

  // brokerSymbol -> our symbol (from the account's saved mapping)
  const toOurSymbol = (a, brokerSym) => { for (const [k, m] of Object.entries((a && a.mapping) || {})) if (m && m.status === 'mapped' && m.broker === brokerSym) return k; return brokerSym; };

  async function userTrades(uid, filter = {}, projection) {
    return col('botTrades').find({ userId: String(uid), status: { $in: FINAL_STATES }, ...filter }, projection ? { projection } : undefined).toArray();
  }
  const TRADE_FIELDS = { symbol: 1, side: 1, status: 1, profit: 1, closedAt: 1, openedAt: 1, createdAt: 1, positionId: 1, acct: 1, folded: 1 };

  const snapshots = (uid, a, sinceMs) => equityOf(getDb(), uid, a, sinceMs);

  const linkSummary = (a) => !a ? { state: 'disconnected', hasAccount: false, accountType: null, botRunning: false, botStoppedReason: '', botNote: '', error: null, connectedAt: null }
    : { state: a.status, hasAccount: true, accountType: (a.info || {}).accountType || null, botRunning: !!a.botRunning, botStoppedReason: a.botStoppedReason || '', botNote: a.botNote || '',
      error: a.error ? { code: a.error.code, title: a.error.title, message: a.error.message } : null, connectedAt: iso(a.connectedAt) };

  async function overview(uid, { live: wantLive = true } = {}) {
    const a = await acctOf(uid); const t = now();
    const data = wantLive ? await liveData(a, String(uid)) : null;
    const info = (data && data.info) || (a && a.info) || null;
    const positions = data ? data.positions : null;
    const floating = positions ? Math.round(positions.reduce((n, p) => n + (num(p.profit) !== null ? p.profit : 0), 0) * 100) / 100 : null;
    const trades = await userTrades(uid, {}, TRADE_FIELDS);
    const closed = trades.filter((x) => x.status === 'closed'); const open = trades.filter((x) => x.status === 'open' || x.status === 'pending').length;
    const st = await col('botState').findOne({ userId: String(uid) });
    // After a large deposit or withdrawal Home counts from there, like the growth card and the equity line: results of a 200,000 balance say nothing about 20. History keeps everything.
    const fresh = (st && st.fund && a && st.fund.key === acctKey(a) && st.fund.at) || 0; const current = fresh ? closed.filter((x) => stats.closedMs(x) >= fresh) : closed;
    const totals = stats.totals(current, { snapshots: await snapshots(uid, a), open });
    const todayClosed = stats.closedSince(current, stats.startOfUtcDay(t));
    const decisionTimes = st && st.decisions ? Object.values(st.decisions).map((d) => d && d.at).filter((v) => typeof v === 'number') : [];
    const lastClosed = closed.filter((x) => stats.closedMs(x) != null).sort((x, y) => stats.closedMs(y) - stats.closedMs(x))[0];
    const running = !!(a && a.botRunning); const since = running && a.botSince ? iso(a.botSince) : null;
    // How the linked account has grown through the bot, and what that means for the size of the next trade.
    const plan = (await settingsLib.getSettings()).growthPlan !== false; const g = a && info && num(info.balance) !== null ? growthOf({ closed: current.filter(onAccount(a)).map((x) => ({ profit: x.profit, trades: x.folded || 1, closedAt: stats.closedMs(x) })), balance: info.balance, floating: floating || 0, now: t }) : null; const r2 = (v) => Math.round(v * 100) / 100;
    const growth = g && { trades: g.trades, start: r2(g.start), best: r2(g.start + g.best), gain: r2(g.gain), gainPercent: r2(g.gainPercent), fallPercent: r2(g.fallPercent), ...(smallOn(a.botSettings, info, info.accountType || (a.info || {}).accountType || null) ? { sizePercent: 100, state: 'small' } : { sizePercent: plan ? Math.round(100 * g.size) : 100, state: plan ? g.state : 'fixed' }) };
    const margin = info ? num(info.margin) : null; const equity = info ? num(info.equity) : null;
    return {
      linked: !!a,
      account: info ? { balance: num(info.balance), equity, margin, freeMargin: num(info.freeMargin), marginLevel: margin && margin > 0 && equity !== null ? Math.round(equity / margin * 10000) / 100 : null, currency: info.currency || null, leverage: num(info.leverage), type: info.accountType || null, broker: info.broker || null, server: (a && a.server) || info.server || null, login: (a && a.login) || info.login || null } : null,
      link: linkSummary(a),
      floating,
      today: { closed: todayClosed, floating, total: floating === null ? null : Math.round((todayClosed + floating) * 100) / 100 },
      totals, growth,
      bot: { running, since, runningSeconds: running ? (since ? Math.max(0, Math.floor((t - new Date(since).getTime()) / 1000)) : null) : 0,
        lastTrade: lastClosed ? { symbol: lastClosed.symbol, side: lastClosed.side, profit: num(lastClosed.profit), closedAt: iso(stats.closedMs(lastClosed)) } : null,
        lastDecisionAt: decisionTimes.length ? iso(Math.max(...decisionTimes)) : null },
      lastSyncAt: data ? iso(data.at) : (a && a.infoAt ? iso(a.infoAt) : null),
      stale: !!(data && data.stale),
    };
  }

  app.get('/broker/overview', requireAuth, ah(async (req, res) => res.json({ status: 'success', ...(await overview(req.userId)) })));

  app.get('/broker/positions', requireAuth, ah(async (req, res) => {
    const a = await acctOf(req.userId);
    if (!a) return res.json({ status: 'success', linked: false, positions: [], lastSyncAt: null, stale: false });
    const data = await liveData(a, String(req.userId));
    if (!data) return fail(res, a.status === 'connected' ? 502 : 409, a.status === 'connected' ? 'Could not read your open trades from the broker right now. Try again in a moment.' : 'Your MT5 account is not connected right now.');
    const mine = await col('botTrades').find({ userId: String(req.userId), status: { $in: ['open', 'pending'] } }).toArray();
    const ids = new Set(mine.map((x) => String(x.positionId || '')).filter(Boolean)); const clients = new Set(mine.map((x) => x.clientId).filter(Boolean));
    // What has been done for a trade of the bot: is the risk off (stop at entry or better), was a part banked, did the target move on, and how far is it in R.
    const careOf = (p) => {
      const tr = mine.find((x) => (x.positionId && String(x.positionId) === String(p.id)) || (x.clientId && x.clientId === p.clientId)); if (!tr) return null; const s = p.side === 'buy' ? 1 : -1; const first = tr.firstSl || tr.initialSl; const R = Math.abs(p.openPrice - first);   // own lots: the stop is further away than the chart's
      return { firstSl: num(first), r: R > 0 && num(p.currentPrice) !== null ? Math.round(100 * s * (p.currentPrice - p.openPrice) / R) / 100 : null, riskOff: p.stopLoss > 0 && s * (p.stopLoss - p.openPrice) >= 0, banked: num(tr.bankedLots), extended: tr.extended || 0, steps: tr.steps || 0, tps: targetsOf({ mode: tr.mode, side: p.side, entry: p.openPrice, initialSl: tr.initialSl }) };
    };
    const positions = data.positions.map((p) => ({
      care: careOf(p), id: String(p.id), symbol: toOurSymbol(a, p.symbol), brokerSymbol: p.symbol, side: p.side, lots: num(p.volume), entry: num(p.openPrice), current: num(p.currentPrice), sl: num(p.stopLoss), tp: num(p.takeProfit),
      profit: num(p.profit), swap: num(p.swap), openedAt: iso(p.time), source: ids.has(String(p.id)) || (p.clientId && (clients.has(p.clientId) || /^pp[0-9a-f]{22}$/.test(p.clientId))) ? 'bot' : 'other',
    }));
    res.json({ status: 'success', linked: true, positions, lastSyncAt: iso(data.at), stale: !!data.stale });
  }));

  app.get('/broker/trades', requireAuth, ah(async (req, res) => {
    const q = req.query || {}; const state = q.status === undefined ? 'all' : String(q.status);
    if (!['open', 'closed', 'all'].includes(state)) return fail(res, 400, 'status must be open, closed or all');
    const filter = { userId: String(req.userId), status: state === 'open' ? { $in: ['open', 'pending'] } : state === 'closed' ? 'closed' : { $in: FINAL_STATES } };
    if (q.symbol !== undefined && q.symbol !== '') { const sym = String(q.symbol).toUpperCase(); if (!/^[A-Z0-9._#+-]{1,20}$/.test(sym)) return fail(res, 400, 'That symbol is not valid'); filter.symbol = sym; }
    if (q.side !== undefined && q.side !== '') { if (!['buy', 'sell'].includes(String(q.side))) return fail(res, 400, 'side must be buy or sell'); filter.side = String(q.side); }
    // Closed trades are ordered (and filtered with from/to) by the time they CLOSED, like the History tab of MT5; the other lists by creation time.
    const byClose = state === 'closed'; const range = {};
    for (const [k, op] of [['from', '$gte'], ['to', '$lt']]) {
      if (q[k] === undefined || q[k] === '') continue;
      const ms = Number(q[k]); if (!byClose || !Number.isFinite(ms) || ms < 0) return fail(res, 400, 'from and to are times in milliseconds, for closed trades only');
      range[op] = ms;
    }
    if (Object.keys(range).length) filter.closedAt = range;
    const field = byClose ? 'closedAt' : 'createdAt';
    let where = filter;
    if (q.cursor) { const c = paging.decodeCursor(q.cursor); if (!c) return fail(res, 400, 'That page marker is not valid'); where = { ...filter, ...paging.afterCursor(c, field, byClose) }; }
    const n = paging.clampLimit(q.limit, 30, 100);
    const rows = await col('botTrades').find({ ...where, folded: { $exists: false } }).sort({ [field]: -1, _id: -1 }).limit(n + 1).toArray();
    const page = rows.slice(0, n);
    const out = { status: 'success', trades: page.map((r) => apiTrade(r)), nextCursor: rows.length > n ? paging.encodeCursor(page[page.length - 1], field) : null };
    // The totals of everything the filter matches (not only this page), asked for with the first page.
    if (byClose && String(q.summary) === '1' && !q.cursor) {
      const all = await col('botTrades').find(filter, { projection: { symbol: 1, status: 1, profit: 1, closedAt: 1, folded: 1 } }).toArray();
      const x = stats.totals(all); const known = all.filter((r) => num(r.profit) !== null).map((r) => r.profit); const single = all.filter((r) => !r.folded && num(r.profit) !== null).map((r) => r.profit);
      out.summary = { trades: x.closed, wins: x.wins, losses: x.losses, winRate: x.winRate, net: x.closedProfit, grossProfit: money2(known.filter((v) => v > 0)), grossLoss: money2(known.filter((v) => v < 0)), best: single.length ? Math.max(...single) : null, worst: single.length ? Math.min(...single) : null,
        ever: await col('botTrades').countDocuments({ userId: filter.userId, status: 'closed' }) };   // all closed trades of this account, whatever the filter: 0 = a brand new account
    }
    res.json(out);
  }));

  app.get('/broker/performance', requireAuth, ah(async (req, res) => {
    const range = req.query && req.query.range !== undefined ? String(req.query.range) : '30d';
    if (!(range in RANGES)) return fail(res, 400, 'range must be 7d, 30d, 90d or all');
    const t = now(); const since = RANGES[range] === null ? 0 : t - RANGES[range] * DAY;
    const uid = String(req.userId);
    const closed = (await col('botTrades').find({ userId: uid, status: 'closed', ...(since ? { closedAt: { $gte: since } } : {}) }, { projection: { symbol: 1, side: 1, status: 1, profit: 1, closedAt: 1, folded: 1 } }).toArray());
    const open = await col('botTrades').countDocuments({ userId: uid, status: { $in: ['open', 'pending'] } });
    const snaps = await snapshots(uid, await acctOf(uid), since);
    const dailyRows = stats.daily(closed);
    res.json({
      status: 'success', range, daily: dailyRows, cumulative: stats.cumulative(dailyRows),
      equity: stats.downsample(snaps, 200).map((s) => ({ t: iso(s.t), equity: s.equity })),
      byPair: stats.byPair(closed), byStrategy: stats.byStrategy(closed), weekly: stats.weekly(closed), monthly: stats.monthly(closed),
      summary: stats.totals(closed, { snapshots: snaps, open }),
    });
  }));

  // Stops the bot at once. Only with closeAll === true does it also close the positions THIS BOT opened (our botTrades, matched by position id or client id).
  // It never touches a position it did not open. Needs no active plan (an expired user must still be able to stop). Idempotent.
  const emergencyLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => 'e:' + (req.userId || req.ip) });
  app.post('/broker/emergency-stop', requireAuth, emergencyLimiter, ah(async (req, res) => {
    const body = req.body || {};
    if (body.confirm !== true) return fail(res, 400, 'Send {"confirm": true} to stop the bot.');
    const uid = String(req.userId); const a = await acctOf(uid);
    if (!a) return fail(res, 409, 'Connect your MT5 account first.');
    const was = !!a.botRunning;
    const stopped = await link.stopBot(uid, 'emergency_stop');
    const out = { status: 'success', stopped: true, wasRunning: was, closeAll: { requested: body.closeAll === true, closed: 0, failed: [], error: null }, account: stopped.account };
    if (body.closeAll === true) out.closeAll = { requested: true, ...(await closeOurPositions(uid, a)) };
    const cl = out.closeAll;
    const msg = body.closeAll === true
      ? `Emergency stop: the bot was stopped and ${cl.closed} trade${cl.closed === 1 ? '' : 's'} the bot opened ${cl.closed === 1 ? 'was' : 'were'} closed${cl.failed.length ? `; ${cl.failed.length} could not be closed` : ''}${cl.error ? '. ' + cl.error : ''}.`
      : isRapid(a) ? 'Emergency stop: the bot was stopped and closes its open scalps.' : 'Emergency stop: the bot was stopped. Trades you already have keep their stop-loss and take-profit.';
    try { await runner.logActivity(uid, 'warn', 'emergency_stop', null, msg, { dedupeMs: 0 }); } catch (_) { /* the feed is a convenience */ }
    if (notifier) await notifier.notify(uid, { type: 'bot', title: 'Emergency stop', body: msg.replace(/^Emergency stop: /, ''), data: { running: false, reason: 'emergency_stop', closed: cl.closed, failed: cl.failed.length } });
    res.json(out);
  }));

  async function closeOurPositions(uid, a) {
    const trades = await col('botTrades').find({ userId: uid, status: { $in: ['open', 'pending'] } }).toArray();
    const result = { closed: 0, failed: [], error: null };
    if (!trades.length) return result;
    let positions;
    try { positions = await connectorProxy.getPositions(a.connectorAccountId); }
    catch (e) { const c = classify(e); result.error = `${c.title}. Your open trades could not be read, so none were closed.`; result.failed = trades.map((x) => ({ id: String(x.positionId || ''), symbol: x.symbol, message: c.title })); return result; }
    for (const tr of trades) {
      const pos = positions.find((p) => (tr.positionId && String(p.id) === String(tr.positionId)) || (tr.clientId && p.clientId && p.clientId === tr.clientId));
      if (!pos) continue;   // already gone at the broker: the normal bookkeeping records how it ended
      try {
        await connectorProxy.closePosition(a.connectorAccountId, pos.id);
        await col('botTrades').updateOne({ _id: tr._id, status: { $in: ['open', 'pending'] } }, { $set: { status: 'closed', positionId: String(pos.id), closedAt: now(), closeReason: 'manual', closeNote: 'closed by the emergency stop', closePrice: null, profit: null } });
        result.closed += 1;
      } catch (e) { if (tr.rapid && Number(e.numericCode) === 10036) { result.closed += 1; continue; }   // the scalping loop was a moment faster
        result.failed.push({ id: String(pos.id), symbol: tr.symbol, message: classify(e).title }); }
    }
    try { await runner.settleResults(a, uid, now()); } catch (_) { /* the result is looked up again within the next minute */ }
    return result;
  }

  // ═══ 2. NOTIFICATIONS ═════════════════════════════════════════════════════
  app.get('/notifications', requireAuth, ah(async (req, res) => {
    const r = await notifier.list(req.userId, { cursor: req.query && req.query.cursor, limit: req.query && req.query.limit });
    r.ok ? res.json({ status: 'success', notifications: r.notifications, nextCursor: r.nextCursor, unread: r.unread }) : fail(res, r.status, r.message);
  }));
  app.get('/notifications/unread-count', requireAuth, ah(async (req, res) => res.json({ status: 'success', unread: await notifier.unreadCount(req.userId) })));
  app.post('/notifications/read', requireAuth, ah(async (req, res) => {
    const b = req.body || {};
    if (b.all !== true && !Array.isArray(b.ids)) return fail(res, 400, 'Send {"all": true} or {"ids": [...]}');
    res.json({ status: 'success', ...(await notifier.markRead(req.userId, { ids: b.ids, all: b.all === true })) });
  }));
  app.get('/notifications/prefs', requireAuth, ah(async (req, res) => res.json({ status: 'success', muted: await notifier.mutedOf(req.userId), mutable: notifier.MUTABLE, alwaysOn: notifier.ALWAYS_ON })));
  app.post('/notifications/prefs', requireAuth, ah(async (req, res) => {
    const r = await notifier.setMuted(req.userId, (req.body || {}).muted);
    r.ok ? res.json({ status: 'success', muted: r.muted, mutable: notifier.MUTABLE, alwaysOn: notifier.ALWAYS_ON }) : fail(res, r.status, r.message);
  }));

  // Admin: announcements and maintenance notices. One batch per call, at most 20 000 users; `afterId` + `announcementId` continue a bigger audience.
  const ANN_CAP = 20000;
  app.post('/admin/announcements', ah(async (req, res) => {
    const b = req.body || {};
    const title = String(b.title || '').trim(); const text = String(b.body || '').trim();
    if (!title || title.length > 120) return fail(res, 400, 'Give a title of up to 120 characters');
    if (text.length > 500) return fail(res, 400, 'The text can be at most 500 characters');
    const type = b.type === undefined ? 'announcement' : String(b.type);
    if (!['announcement', 'maintenance', 'marketing'].includes(type)) return fail(res, 400, 'type must be announcement, maintenance or marketing');
    let users; let nextAfterId = null;
    let annId = null; let ann = null;
    if (b.announcementId) { annId = toOid(b.announcementId); ann = annId ? await col('announcements').findOne({ _id: annId }) : null; if (!ann) return fail(res, 404, 'Announcement not found'); }
    if (b.userId !== undefined && b.userId !== null && b.userId !== '') {
      const id = toOid(b.userId); const u = id ? await col('users').findOne({ _id: id }) : null;
      if (!u) return fail(res, 404, 'User not found');
      users = [String(u._id)];
    } else {
      const filter = { status: { $ne: 'banned' } };
      if (b.afterId) { const a0 = toOid(b.afterId); if (!a0) return fail(res, 400, 'afterId is not valid'); filter._id = { $gt: a0 }; }
      const rows = await col('users').find(filter, { projection: { _id: 1 } }).sort({ _id: 1 }).limit(ANN_CAP + 1).toArray();
      if (rows.length > ANN_CAP) { nextAfterId = String(rows[ANN_CAP - 1]._id); rows.length = ANN_CAP; }
      users = rows.map((r) => String(r._id));
    }
    if (!ann) { const r = await col('announcements').insertOne({ title: title.slice(0, 120), body: text, type, userId: users.length === 1 && b.userId ? users[0] : null, createdAt: new Date(), recipients: 0 }); annId = r.insertedId; }
    const key = 'ann:' + String(annId);
    const sent = await notifier.notifyAll(users, { type, title, body: text, data: { announcementId: String(annId) }, dedupeKey: key });
    await col('announcements').updateOne({ _id: annId }, { $set: { recipients: ((ann && ann.recipients) || 0) + sent, lastBatchAt: new Date() } });
    await audit.record('Sent an announcement', { title: title.slice(0, 80), type, to: b.userId ? 'one user' : 'all users', sent }, req.ip).catch(() => {});
    res.json({ status: 'success', announcementId: String(annId), sent, capped: !!nextAfterId, nextAfterId });
  }));
  app.post('/admin/announcements/list', ah(async (req, res) => {
    const size = Math.min(Math.max(parseInt((req.body || {}).pageSize, 10) || 25, 1), 100); const page = Math.max(parseInt((req.body || {}).page, 10) || 1, 1);
    const total = await col('announcements').countDocuments({});
    const rows = await col('announcements').find({}).sort({ createdAt: -1 }).skip((page - 1) * size).limit(size).toArray();
    res.json({ status: 'success', total, page, pageSize: size, announcements: rows.map((r) => ({ id: String(r._id), title: r.title, body: r.body || '', type: r.type || 'announcement', userId: r.userId || null, recipients: r.recipients || 0, createdAt: iso(r.createdAt) })) });
  }));

  // ═══ 3. ACCOUNT SECURITY ══════════════════════════════════════════════════
  const secLimiter = (name) => rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => name + ':' + (req.userId || req.ip) });
  const pwLimiter = secLimiter('pw'); const tfaLimiter = secLimiter('2fa');
  const loginLike = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });   // per address, exactly like /auth/login
  const loginGuard = require('./login-guard');
  const { verifyPassword, hashPassword, tooLong, createSession, forgetUser, bearerToken } = authLib;
  const userOf = async (req) => { const u = await col('users').findOne({ _id: toOid(req.userId) }); return u && u.status !== 'banned' ? u : null; };
  const deviceOf = (req) => security.parseDevice(req.headers['user-agent']);

  // Ends every session of a user. `except` keeps one session id signed in (its live stream stays open).
  async function endSessions(userId, { except = null, code, message } = {}) {
    const rows = await col('sessions').find({ userId: String(userId) }).toArray();
    await col('sessions').deleteMany({ userId: String(userId) });
    forgetUser(String(userId));
    for (const s of rows) if (String(s._id) !== String(except)) live.publishAndClose('session:' + String(s._id), 'signed_out', { code, message });
    return rows.length;
  }

  app.post('/me/password', requireAuth, pwLimiter, ah(async (req, res) => {
    const user = await userOf(req); if (!user) return fail(res, 401, 'Please sign in again');
    const cur = String((req.body || {}).current || ''); const next = String((req.body || {}).next || '');
    if (!cur || !next) return fail(res, 400, 'Enter your current password and the new one');
    if (loginGuard.isLocked(user.phone)) return fail(res, 429, `Too many wrong passwords. Try again in ${loginGuard.minutesLeft(user.phone)} minutes, or ask support.`);
    if (!(await verifyPassword(cur, user.passwordHash))) { loginGuard.recordFailure(user.phone); await security.recordEvent(user._id, { ok: false, kind: 'password', req }); return fail(res, 401, 'Your current password is not correct'); }
    if (next.length < 6) return fail(res, 400, 'Password must be at least 6 characters');   // the same rules as sign-up
    if (tooLong(next)) return fail(res, 400, 'That password is too long. Use at most 72 characters.');
    if (next === cur) return fail(res, 400, 'Choose a password different from the current one');
    await col('users').updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(next), passwordChangedAt: new Date() } });
    loginGuard.clear(user.phone); security.dropChallengesOf(user._id);
    // Every device is signed out (this one gets a fresh token in the answer): a stolen session cannot survive a password change.
    await endSessions(user._id, { except: req.sessionId, code: 'password_changed', message: 'Your password was changed, so you were signed out. Sign in with the new one.' });
    const { token } = await createSession(String(user._id), { single: false, device: req.headers['user-agent'], deviceLabel: deviceOf(req), ipMasked: security.maskIp(req.ip) });
    await notifier.notify(user._id, { type: 'security', title: 'Password changed', body: `Your password was changed from ${deviceOf(req)}. All other devices were signed out. If this was not you, contact support at once.`, data: { device: deviceOf(req), ip: security.maskIp(req.ip) } });
    await audit.record('A user changed their password', { id: String(user._id), student: user.name || '' }, req.ip).catch(() => {});
    res.json({ status: 'success', token, user: publicUser(await col('users').findOne({ _id: user._id })) });
  }));

  app.post('/auth/logout-all', requireAuth, ah(async (req, res) => {
    await endSessions(req.userId, { code: 'logged_out_everywhere', message: 'You were signed out of every device.' });
    res.json({ status: 'success' });
  }));

  app.get('/me/security', requireAuth, ah(async (req, res) => {
    const user = await userOf(req); if (!user) return fail(res, 401, 'Please sign in again');
    res.json({ status: 'success', ...(await security.summary(user)) });
  }));

  app.post('/me/2fa/setup', requireAuth, tfaLimiter, ah(async (req, res) => {
    const user = await userOf(req); if (!user) return fail(res, 401, 'Please sign in again');
    const r = await security.beginSetup(user); if (!r.ok) return fail(res, r.status, r.message);
    const brand = ((await settingsLib.getSettings()).brandName) || 'Pip Pilot';
    res.json({ status: 'success', secret: r.secret, otpauthUrl: require('./totp').otpauthUri(r.secret, user.phone || String(user._id), brand) });
  }));
  app.post('/me/2fa/enable', requireAuth, tfaLimiter, ah(async (req, res) => {
    const user = await userOf(req); if (!user) return fail(res, 401, 'Please sign in again');
    const r = await security.finishSetup(user, (req.body || {}).code); r.ok ? res.json({ status: 'success', twoFactor: { enabled: true } }) : fail(res, r.status, r.message);
  }));
  app.post('/me/2fa/disable', requireAuth, tfaLimiter, ah(async (req, res) => {
    const user = await userOf(req); if (!user) return fail(res, 401, 'Please sign in again');
    if (loginGuard.isLocked(user.phone)) return fail(res, 429, `Too many wrong tries. Try again in ${loginGuard.minutesLeft(user.phone)} minutes.`);
    if (!(await verifyPassword(String((req.body || {}).password || ''), user.passwordHash))) { loginGuard.recordFailure(user.phone); return fail(res, 401, 'Your password is not correct'); }
    const r = await security.turnOff(user, (req.body || {}).code);
    if (!r.ok) { if (r.status === 400) loginGuard.recordFailure(user.phone); return fail(res, r.status, r.message); }
    await audit.record('A user turned off two-factor sign-in', { id: String(user._id), student: user.name || '' }, req.ip).catch(() => {});
    res.json({ status: 'success', twoFactor: { enabled: false } });
  }));

  // Second step of a sign-in that answered { status: '2fa_required', challenge }.
  app.post('/auth/login/2fa', loginLike, ah(async (req, res) => {
    const b = req.body || {};
    const r = await security.completeChallenge(b.challenge, b.code, req);
    if (!r.ok) { return res.status(r.status).json({ status: 'error', message: r.message, ...(r.triesLeft !== undefined ? { triesLeft: r.triesLeft } : {}) }); }
    const user = r.user;
    await col('users').updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    live.publish('admin', 'signin', { id: String(user._id), name: user.name || '', phone: user.phone || '', at: new Date() });
    const single = (await settingsLib.getSettings()).singleDevice !== false;
    const { token, signedOut } = await createSession(String(user._id), { single, device: req.headers['user-agent'], deviceLabel: deviceOf(req), ipMasked: security.maskIp(req.ip) });
    await security.afterLogin(user, req, { signedOut });
    res.json({ status: 'success', token, user: publicUser(user) });
  }));

  // Admin: help a person who lost their authenticator.
  app.post('/admin/users/2fa-reset', ah(async (req, res) => {
    const id = toOid((req.body || {}).id); const u = id ? await col('users').findOne({ _id: id }) : null;
    if (!u) return fail(res, 404, 'User not found');
    await security.adminReset(u._id);
    await audit.record('Turned off a user\'s two-factor sign-in', { id: String(u._id), student: u.name || '' }, req.ip).catch(() => {});
    res.json({ status: 'success' });
  }));

  // ═══ 4. ADMIN: trades list ════════════════════════════════════════════════
  app.post('/admin/trades/list', ah(async (req, res) => {
    const b = req.body || {}; const state = b.status === undefined ? 'all' : String(b.status);
    if (!['open', 'closed', 'all'].includes(state)) return fail(res, 400, 'status must be open, closed or all');
    const filter = { status: state === 'open' ? { $in: ['open', 'pending'] } : state === 'closed' ? 'closed' : { $in: FINAL_STATES } };
    filter.folded = { $exists: false }; if (b.userId) filter.userId = String(b.userId);
    if (b.cursor) { const c = paging.decodeCursor(b.cursor); if (!c) return fail(res, 400, 'That page marker is not valid'); Object.assign(filter, paging.afterCursor(c)); }
    const n = paging.clampLimit(b.limit, 50, 200);
    const rows = await col('botTrades').find(filter).sort({ createdAt: -1, _id: -1 }).limit(n + 1).toArray();
    const page = rows.slice(0, n);
    const ids = [...new Set(page.map((r) => r.userId))].map(toOid).filter(Boolean);
    const names = new Map((ids.length ? await col('users').find({ _id: { $in: ids } }).toArray() : []).map((u) => [String(u._id), u.name || '']));
    res.json({ status: 'success', trades: page.map((r) => ({ ...apiTrade(r), userId: r.userId, userName: names.get(r.userId) || '' })), nextCursor: rows.length > n ? paging.encodeCursor(page[page.length - 1]) : null });
  }));

  // Exposed for tests.
  exports._test = { liveCache, overview };
};

// ── used by server.js for /admin/users/detail and /admin/stats (server.js keeps the routes; the content lives here) ──
exports.adminUserExtras = async function adminUserExtras(user) {
  if (!deps) return {};
  const { getDb, link, security } = deps; const uid = String(user._id);
  const a = await getDb().collection('brokerAccounts').findOne({ userId: uid });
  const closed = await getDb().collection('botTrades').find({ userId: uid, status: 'closed' }, { projection: { symbol: 1, status: 1, profit: 1, closedAt: 1, folded: 1 } }).toArray();
  const open = await getDb().collection('botTrades').countDocuments({ userId: uid, status: { $in: ['open', 'pending'] } });
  const snaps = await equityOf(getDb(), uid, a);
  const view = a ? link.publicView(a) : null;
  return {
    broker: view ? { hasAccount: true, state: view.status, accountType: view.accountType, login: view.login, server: view.server, botRunning: view.botRunning, botStoppedReason: view.botStoppedReason, error: view.error ? { detail: (a.error && a.error.detail) || '', code: view.error.code, title: view.error.title } : null, lastTradeError: view.lastTradeError ? { code: view.lastTradeError.code, title: view.lastTradeError.title, at: iso(view.lastTradeError.at) } : null, connectedAt: iso(view.connectedAt), balance: view.account ? view.account.balance : null, equity: view.account ? view.account.equity : null, currency: view.account ? view.account.currency : null, botSince: a.botRunning && a.botSince ? iso(a.botSince) : null }
      : { hasAccount: false, state: 'disconnected', accountType: null, login: null, server: null, botRunning: false, botStoppedReason: '', error: null, lastTradeError: null, connectedAt: null, balance: null, equity: null, currency: null, botSince: null },
    stats: stats.totals(closed, { snapshots: snaps, open }),
    lastLogins: await security.events(user._id, 5),
    twoFactor: { enabled: !!(user.twoFactor && user.twoFactor.enabled) },
  };
};
exports.adminStatsExtras = async function adminStatsExtras() {
  if (!deps) return {};
  const db = deps.getDb(); const startOfDay = new Date(stats.startOfUtcDay(Date.now()));
  const [botsRunning, linkedAccounts, tradesToday, tradesOpen] = await Promise.all([
    db.collection('brokerAccounts').countDocuments({ botRunning: true }), db.collection('brokerAccounts').countDocuments({}),
    db.collection('botTrades').countDocuments({ createdAt: { $gte: startOfDay }, status: { $in: FINAL_STATES } }), db.collection('botTrades').countDocuments({ status: { $in: ['open', 'pending'] } }),
  ]);
  return { botsRunning, linkedAccounts, tradesToday, tradesOpen };
};
