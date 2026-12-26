'use strict';
// CHOCO MEMBER FEATURES (points, lucky draw tokens, VIP, salary, products, orders, PIN, notifications, check-in calendar, UI config).
// Installed by server.js (install(ctx)) after everything it needs is defined. Contract with the app: choco/CONTRACT.md.
//
// MONEY SAFETY (same rules as server.js, none weakened):
//  * every wallet / points change is ONE atomic conditional document update (updateIf) carrying an idempotency key in `creditedKeys`
//    (so a retry, a double tap, a restart or a parallel request can never credit twice), inside the in-process 'bal:<uid>' lock;
//  * the ledger rows (transactions, pointsLedger, notifications) have deterministic ids and are written AFTER the credit with createIfAbsent,
//    so they are repaired, never duplicated;
//  * multi-step operations (wheel spin, salary claim, exchange, redeem) write a 'pending' anchor first; a reconciler finishes an anchor whose
//    credit landed and cancels one whose credit never did, so the member is never charged for a request that did not complete.
const extraFr = require('./i18n-extra');

module.exports = function install(ctx) {
  const { app, db, FieldValue, crypto, verifyAuth, verifyAdmin, verifyOwner, getSettings, dropSettingsCache, currentRegion, currentRegionKey, REGIONS, REGION_KEYS,
    DEFAULT_REGION_KEY, withLock, withRegion, withUserRegion, inRowRegion, nowStr, tsMillis, newStatementId, logAdminAction, fmtMoney, round2, stripHtml, normRegionKey,
    rowRegion, adminRegionFilter, i18nServer, MAX_MONEY_AMOUNT, scryptHash, scryptVerify, normalizeTurntableSlices, rollConfiguredSlice, eatDayKey,
    computeCheckinStreak, getProducts, publicProductView, listBroadcastMessages, UG_SCALE, regionOfUser, productImageUrl } = ctx;
  const DAY = 86400000;
  const inc = n => FieldValue.increment(n);
  const rnd = () => crypto.randomUUID();

  // ───────────── language: every sentence the server sends a member goes through T() ─────────────
  // T('Have at least {0} members', 5): the template is translated for a Cote d'Ivoire member (table: i18n-extra.js, plus the main table
  // through i18n-server), then {n} are filled. Uganda keeps the English the code is written in.
  const isFr = () => i18nServer.langOf(currentRegion()) === 'fr';
  function T(tpl, ...args) {
    let s = tpl;
    if (isFr()) s = Object.prototype.hasOwnProperty.call(extraFr.exact, tpl) ? extraFr.exact[tpl] : i18nServer.toFrench(tpl);
    return String(s).replace(/\{(\d+)\}/g, (_, i) => (args[Number(i)] == null ? '' : String(args[Number(i)])));
  }
  function fail(res, http, code, message, extra) { return res.status(http).json(Object.assign({ status: 'error', code, message }, extra || {})); }
  const intIn = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && Math.floor(n) === n && n >= min && n <= max; };

  // ───────────── the member's clock (their country's time zone) ─────────────
  const offMs = () => (currentRegion().utcOffsetMin || 0) * 60000;
  const pad2 = n => String(n).padStart(2, '0');
  function lp(ms) { const d = new Date((ms == null ? Date.now() : ms) + offMs()); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: (d.getUTCDay() + 6) % 7 }; }
  const dayKey = ms => { const p = lp(ms); return p.y + '-' + pad2(p.m) + '-' + pad2(p.d); };
  const localMidnight = (y, m, d) => Date.UTC(y, m - 1, d) - offMs();          // the instant local y-m-d 00:00 happens
  const nextLocalMidnight = ms => { const p = lp(ms); return localMidnight(p.y, p.m, p.d + 1); };
  function hhmm(v, dflt) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '')); if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return dflt; return pad2(Number(m[1])) + ':' + m[2]; }
  function drawAtFor(ms, time) { const p = lp(ms), [h, mi] = time.split(':').map(Number); return localMidnight(p.y, p.m, p.d) + (h * 60 + mi) * 60000; }
  function stamp() { return nowStr(); }
  const isoWeek = ms => { // ISO-8601 week of the LOCAL date: { key:'2026-W37', startMs }
    const p = lp(ms), t = Date.UTC(p.y, p.m - 1, p.d), thu = new Date(t + (3 - p.dow) * DAY), y = thu.getUTCFullYear();
    const jan1 = Date.UTC(y, 0, 1), wk = Math.floor((thu.getTime() - jan1) / DAY / 7) + 1;
    return { key: y + '-W' + pad2(wk), startMs: t - p.dow * DAY - offMs() };
  };

  // ───────────── configuration: defaults per country, normalizers ─────────────
  const scale = () => (currentRegionKey() === 'ug' ? UG_SCALE : 1);
  const DEFAULT_GUIDE = 'Buy a token, collect a token code or earn tokens by buying products and inviting friends. Each token gives one spin after the daily draw time. The wheel can pay cash or points.';
  function defaultPoints() { return { enabled: true, perPurchase: 10, perCheckin: 2, perReferralPurchase: 5, perWheelSpin: 1, exchange: { enabled: true, pointsPer: 10, cashPer: currentRegionKey() === 'ug' ? 1000 : 150, minPoints: 10, dailyCapPoints: 5000 } }; }
  function defaultWheel() { return { enabled: true, drawTime: '19:00', dailyWinnersCap: 0, guide: DEFAULT_GUIDE, purchaseTokens: { minPrice: 0, tokens: 1 }, referralTokens: { every: 0, tokens: 1 } }; }
  function defaultVip() {
    const s = scale(), names = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond'], th = [0, 100000, 300000, 700000, 1500000], com = [0, 1, 2, 3, 5], wd = [0, 100000, 300000, 700000, 1500000];
    return { metric: 'investment', levels: names.map((name, i) => ({ level: i + 1, name, threshold: th[i] * s, extraCommissionPct: com[i], extraWithdrawLimit: wd[i] * s, salaryEligible: true, perks: [] })) };
  }
  function defaultSalary() {
    const s = scale(), one = (amount, opensOn) => ({ enabled: false, mode: 'fixed', amount: amount * s, pct: 0, minActivePrice: 0, minTeam: 0, minVip: 0, opensOn });
    return { weekly: one(5000, 1), monthly: one(20000, 1), annual: one(200000, '01-01') };
  }
  const defaultCheckin = () => ({ ladder: [] });
  const TILE_KEYS = ['shopping', 'redeem_points', 'app_download', 'team', 'lucky_draw', 'vip_level', 'gift_code', 'settings'];
  const QUICK_KEYS = ['deposit', 'withdraw', 'transactions', 'team', 'checkin', 'gift_code', 'orders', 'support', 'wheel', 'vip', 'points'];
  const ROUTE_KEYS = ['shop', 'orders', 'rewards', 'wheel', 'points', 'redeem', 'team', 'vip', 'giftcode', 'checkin', 'deposit', 'withdraw', 'transactions', 'notifications', 'settings', 'support', 'app_download', 'salary_weekly', 'salary_monthly', 'salary_annual', 'profile'];
  const BANNER_SLOTS = ['home', 'banner2', 'banner3', 'promo', 'checkinbanner'];
  function defaultUi() {
    return { fab: { enabled: true, target: 'support' }, tiles: TILE_KEYS.map(key => ({ key, enabled: true })), quickActions: ['deposit', 'withdraw', 'team', 'checkin', 'gift_code'].map(key => ({ key })),
      banners: { hero: [{ slot: 'home', link: '' }, { slot: 'banner2', link: '' }, { slot: 'banner3', link: '' }], promo: { slot: 'promo', link: '' }, checkin: { slot: 'checkinbanner', link: '' } },
      appDownload: { apkUrl: '', iosUrl: '', androidSteps: '', iosSteps: '', note: '' } };
  }
  const DEFAULT_LAUNCH = '2026-09-01T00:00:00';
  const FEATURE_KEYS = { pointsCfg: 'points', wheelCfg: 'wheel', vipCfg: 'vip', salaryCfg: 'salary', checkinCfg: 'checkin', uiCfg: 'ui', launchDate: 'launch', liveSinceText: 'launch' };
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const merge = (d, s) => { if (!isObj(s)) return d; const o = Array.isArray(d) ? d.slice() : Object.assign({}, d); for (const k of Object.keys(s)) o[k] = (isObj(d[k]) && isObj(s[k])) ? merge(d[k], s[k]) : s[k]; return o; };
  // The effective configuration of the CURRENT country: defaults, then what the owner saved for it.
  const cfgPoints = sett => merge(defaultPoints(), sett && sett.pointsCfg);
  const cfgWheel = sett => merge(defaultWheel(), sett && sett.wheelCfg);
  const cfgVip = sett => { const d = defaultVip(); const s = sett && sett.vipCfg; if (!s) return d; return { metric: s.metric === 'team' ? 'team' : 'investment', levels: Array.isArray(s.levels) && s.levels.length ? s.levels : d.levels }; };
  const cfgSalary = sett => { const d = defaultSalary(), s = (sett && sett.salaryCfg) || {}; return { weekly: merge(d.weekly, s.weekly), monthly: merge(d.monthly, s.monthly), annual: merge(d.annual, s.annual) }; };
  const cfgCheckin = sett => { const s = (sett && sett.checkinCfg) || {}; return { ladder: Array.isArray(s.ladder) ? s.ladder : [] }; };
  function cfgUi(sett) {
    const d = defaultUi(), s = (sett && sett.uiCfg) || {}, o = merge(d, s);
    if (Array.isArray(s.tiles)) o.tiles = s.tiles; if (Array.isArray(s.quickActions)) o.quickActions = s.quickActions;
    if (s.banners && Array.isArray(s.banners.hero)) o.banners.hero = s.banners.hero;
    return o;
  }
  const launchOf = sett => {
    const iso = (sett && typeof sett.launchDate === 'string' && sett.launchDate) || DEFAULT_LAUNCH;
    const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso);
    const base = hasZone ? Date.parse(iso) : Date.parse(iso + 'Z') - offMs();
    const at = Number.isFinite(base) ? base : Date.parse(DEFAULT_LAUNCH + 'Z') - offMs();
    const off = (currentRegion().utcOffsetMin || 0), sign = off < 0 ? '-' : '+', a = Math.abs(off);
    const d = new Date(at + offMs()), local = d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
    return { launchAt: at, launchDate: local + sign + pad2(Math.floor(a / 60)) + ':' + pad2(a % 60) };
  };

  // validation helpers for the admin: each throws {field, why}
  const bad = (field, why) => { const e = new Error(field + ' ' + why); e.userMsg = field + ' ' + why; throw e; };
  const wholeIn = (v, min, max, field) => { const n = Number(v); if (!Number.isFinite(n) || Math.floor(n) !== n || n < min || n > max) bad(field, `must be a whole number between ${min} and ${max}`); return n; };
  const boolOf = v => v === true || v === 'true';
  const str = (v, max, field) => { const s = stripHtml(String(v == null ? '' : v)).replace(/[<>]/g, '').slice(0, max); return s; };
  const safeLink = (v, field) => {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (ROUTE_KEYS.includes(s)) return s;
    try { const u = new URL(s); if (u.protocol === 'https:' || u.protocol === 'http:') return s.slice(0, 600); } catch (_) {}
    return bad(field, 'must be an app page (shop, orders, wheel ...) or a full https:// link');
  };
  function normPoints(v) {
    const o = isObj(v) ? v : {}, ex = isObj(o.exchange) ? o.exchange : {}, M = MAX_MONEY_AMOUNT;
    return { enabled: boolOf(o.enabled), perPurchase: wholeIn(o.perPurchase, 0, 1e6, 'Points per purchase'), perCheckin: wholeIn(o.perCheckin, 0, 1e6, 'Points per check-in'),
      perReferralPurchase: wholeIn(o.perReferralPurchase, 0, 1e6, 'Points per referral purchase'), perWheelSpin: wholeIn(o.perWheelSpin, 0, 1e6, 'Points per lucky draw spin'),
      exchange: { enabled: boolOf(ex.enabled), pointsPer: wholeIn(ex.pointsPer, 1, 1e6, 'Points per exchange step'), cashPer: wholeIn(ex.cashPer, 0, M, 'Cash per exchange step'),
        minPoints: wholeIn(ex.minPoints, 0, 1e8, 'Minimum points to exchange'), dailyCapPoints: wholeIn(ex.dailyCapPoints, 0, 1e9, 'Daily exchange cap (points)') } };
  }
  function normWheel(v) {
    const o = isObj(v) ? v : {}, pt = isObj(o.purchaseTokens) ? o.purchaseTokens : {}, rt = isObj(o.referralTokens) ? o.referralTokens : {};
    const dt = hhmm(o.drawTime, null); if (!dt) bad('Draw time', 'must be a time of day like 19:00');
    return { enabled: boolOf(o.enabled), drawTime: dt, dailyWinnersCap: wholeIn(o.dailyWinnersCap, 0, 100000, 'Daily winners cap'), guide: str(o.guide, 3000),
      purchaseTokens: { minPrice: wholeIn(pt.minPrice, 0, MAX_MONEY_AMOUNT, 'Token purchase threshold (price)'), tokens: wholeIn(pt.tokens, 0, 50, 'Tokens per qualifying purchase') },
      referralTokens: { every: wholeIn(rt.every, 0, 10000, 'Referrals per token batch'), tokens: wholeIn(rt.tokens, 0, 50, 'Tokens per referral batch') } };
  }
  function normVip(v) {
    const o = isObj(v) ? v : {}, metric = o.metric === 'team' ? 'team' : 'investment', list = Array.isArray(o.levels) ? o.levels : [];
    if (list.length < 1 || list.length > 20) bad('VIP levels', 'needs between 1 and 20 levels');
    const levels = list.map((l, i) => ({ level: i + 1, name: str(l.name, 40) || ('VIP ' + (i + 1)), threshold: i === 0 ? 0 : wholeIn(l.threshold, 0, MAX_MONEY_AMOUNT, 'Level ' + (i + 1) + ' threshold'),
      extraCommissionPct: wholeIn(l.extraCommissionPct || 0, 0, 100, 'Level ' + (i + 1) + ' extra commission'), extraWithdrawLimit: wholeIn(l.extraWithdrawLimit || 0, 0, MAX_MONEY_AMOUNT, 'Level ' + (i + 1) + ' extra withdrawal limit'),
      salaryEligible: boolOf(l.salaryEligible), perks: (Array.isArray(l.perks) ? l.perks : String(l.perks || '').split('\n')).map(p => str(p, 120)).filter(Boolean).slice(0, 10) }));
    for (let i = 1; i < levels.length; i++) if (levels[i].threshold <= levels[i - 1].threshold) bad('Level ' + (i + 1) + ' threshold', 'must be higher than the level before it');
    return { metric, levels };
  }
  function normSalary(v) {
    const o = isObj(v) ? v : {}, out = {};
    for (const p of ['weekly', 'monthly', 'annual']) {
      const s = isObj(o[p]) ? o[p] : {}, label = p[0].toUpperCase() + p.slice(1) + ' salary ';
      let opensOn = s.opensOn;
      if (p === 'weekly') opensOn = wholeIn(opensOn == null ? 1 : opensOn, 1, 7, label + 'opening weekday (1 Monday - 7 Sunday)');
      else if (p === 'monthly') opensOn = wholeIn(opensOn == null ? 1 : opensOn, 1, 28, label + 'opening day of the month (1-28)');
      else { opensOn = String(opensOn == null ? '01-01' : opensOn); const m = /^(\d{2})-(\d{2})$/.exec(opensOn); const dd = m ? Date.UTC(2025, Number(m[1]) - 1, Number(m[2])) : NaN; if (!m || new Date(dd).getUTCMonth() !== Number(m[1]) - 1 || new Date(dd).getUTCDate() !== Number(m[2])) bad(label + 'opening date', 'must be MM-DD like 01-01 (not 02-29)'); }
      const mode = s.mode === 'percent' ? 'percent' : 'fixed';
      out[p] = { enabled: boolOf(s.enabled), mode, amount: wholeIn(s.amount || 0, 0, MAX_MONEY_AMOUNT, label + 'amount'), pct: (() => { const n = Number(s.pct || 0); if (!Number.isFinite(n) || n < 0 || n > 100) bad(label + 'percent', 'must be between 0 and 100'); return Math.round(n * 100) / 100; })(),
        minActivePrice: wholeIn(s.minActivePrice || 0, 0, MAX_MONEY_AMOUNT, label + 'minimum active product price'), minTeam: wholeIn(s.minTeam || 0, 0, 1e7, label + 'minimum team members'), minVip: wholeIn(s.minVip || 0, 0, 20, label + 'minimum VIP level'), opensOn };
    }
    return out;
  }
  function normCheckin(v) {
    const list = Array.isArray(v && v.ladder) ? v.ladder : [], seen = new Set(), ladder = [];
    for (const r of list) { const day = wholeIn(r.day, 1, 3650, 'Streak day'), reward = wholeIn(r.reward, 0, MAX_MONEY_AMOUNT, 'Streak day ' + day + ' reward'); if (seen.has(day)) bad('Streak day ' + day, 'is listed twice'); seen.add(day); ladder.push({ day, reward }); }
    return { ladder: ladder.sort((a, b) => a.day - b.day).slice(0, 60) };
  }
  function normUi(v) {
    const o = isObj(v) ? v : {}, fab = isObj(o.fab) ? o.fab : {}, ab = isObj(o.appDownload) ? o.appDownload : {}, bn = isObj(o.banners) ? o.banners : {};
    const tiles = []; const seen = new Set();
    for (const t of (Array.isArray(o.tiles) ? o.tiles : [])) { if (!isObj(t) || !TILE_KEYS.includes(t.key) || seen.has(t.key)) bad('Home tiles', 'contain an unknown or repeated tile'); seen.add(t.key); tiles.push({ key: t.key, enabled: t.enabled !== false && t.enabled !== 'false' }); }
    for (const k of TILE_KEYS) if (!seen.has(k)) tiles.push({ key: k, enabled: false });
    const quick = []; for (const q of (Array.isArray(o.quickActions) ? o.quickActions : [])) { const key = isObj(q) ? q.key : q; if (!QUICK_KEYS.includes(key)) bad('Quick actions', 'contain an unknown action'); if (!quick.some(x => x.key === key)) quick.push({ key }); }
    if (quick.length > 8) bad('Quick actions', 'cannot be more than 8');
    const slot = (s, field) => { if (!BANNER_SLOTS.includes(s)) bad(field, 'has an unknown picture slot'); return s; };
    const hero = (Array.isArray(bn.hero) ? bn.hero : []).slice(0, 6).map(h => ({ slot: slot(h.slot, 'Hero banner'), link: safeLink(h.link, 'Hero banner link') }));
    const link = x => (x && x.link) || '';
    return { fab: { enabled: boolOf(fab.enabled), target: safeLink(fab.target, 'Floating button target') }, tiles, quickActions: quick,
      banners: { hero, promo: { slot: 'promo', link: safeLink(link(bn.promo), 'Promo banner link') }, checkin: { slot: 'checkinbanner', link: safeLink(link(bn.checkin), 'Check-in banner link') } },
      appDownload: { apkUrl: safeLink(ab.apkUrl, 'Android download link'), iosUrl: safeLink(ab.iosUrl, 'iPhone download link'), androidSteps: str(ab.androidSteps, 2000), iosSteps: str(ab.iosSteps, 2000), note: str(ab.note, 500) } };
  }
  function normLaunch(v) {
    const o = isObj(v) ? v : {}; let iso = String(o.launchDate || '').trim();
    if (!iso) iso = DEFAULT_LAUNCH;
    if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(iso)) bad('Launch date', 'must look like 2026-09-01T00:00:00 (the country\'s own time)');
    if (iso.length === 10) iso += 'T00:00:00'; if (iso.length === 16) iso += ':00';
    { const t = Date.parse(iso + 'Z'); if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 19) !== iso) bad('Launch date', 'is not a real date'); }
    return { launchDate: iso, liveSinceText: str(o.liveSinceText, 120) };
  }

  // ───────────── member loading ─────────────
  async function member(req, res) {
    const uid = await verifyAuth(req);
    if (!uid) { fail(res, 401, 'UNAUTHORIZED', 'Please sign in again'); return null; }
    const ref = db.collection('users').doc(uid), snap = await ref.get();
    if (!snap.exists) { fail(res, 404, 'NOT_FOUND', 'User not found'); return null; }
    const u = snap.data();
    if (u.status === 'banned') { fail(res, 403, 'BANNED', 'Account suspended. Contact customer service.'); return null; }
    if (u.registrationDone === false) { fail(res, 409, 'REGISTRATION_REQUIRED', 'Please finish signing up and verify your phone.'); return null; }
    return { uid, ref, u };
  }
  const wrap = h => async (req, res) => { try { await h(req, res); } catch (e) { console.error('Feature route error:', req.path, e && e.stack || e); if (!res.headersSent) fail(res, 500, 'SERVER_ERROR', T('Something went wrong. Please try again.')); } };

  // ───────────── the one safe way to change a balance ─────────────
  // cash -> walletBalance (+ totalEarned), points -> points. `key` is stored on the user in the SAME atomic update; if it is already there
  // nothing is applied. Returns 'applied' | 'duplicate' | 'missing' | 'banned'.
  async function creditOnce(uid, key, parts) {
    const ref = db.collection('users').doc(uid), upd = { creditedKeys: FieldValue.arrayUnion(key) };
    const cash = Math.round(Number(parts.cash) || 0), pts = Math.round(Number(parts.points) || 0);
    if (cash) { upd.walletBalance = inc(cash); if (parts.earned !== false) upd.totalEarned = inc(cash); }
    if (pts) upd.points = inc(pts);
    if (parts.teamCommission) upd.teamCommission = inc(Math.round(parts.teamCommission));
    const applied = await withLock('bal:' + uid, () => ref.updateIf({ creditedKeys: { $ne: key }, status: { $ne: 'banned' } }, upd));
    if (applied) return 'applied';
    const s = await ref.get();
    if (!s.exists) return 'missing';
    return (s.data().creditedKeys || []).includes(key) ? 'duplicate' : 'banned';
  }
  const TXN_TYPES_CASH = new Set(['salary', 'wheel', 'points_exchange', 'points_redeem', 'purchase_cashback', 'invite_bonus']);
  async function txRow(uid, type, rowKey, amount, description, extra) {
    const s = stamp();
    await db.collection('transactions').doc(type + ':' + rowKey).createIfAbsent(Object.assign({ userId: uid, statementId: newStatementId(), type, description, amount, status: 'success', date: s.date, time: s.time, createdAt: FieldValue.serverTimestamp() }, extra || {}));
  }
  const PTS_LABELS = { purchase: 'Points for a purchase', checkin: 'Points for checking in', referral_purchase: 'Points because a referral bought', wheel: 'Points from the lucky draw', exchange: 'Points exchanged for cash', redeem: 'Points redeemed for a reward', admin: 'Points added by Choco' };
  async function ptsRow(uid, key, delta, type, extra) {
    const s = stamp();
    await db.collection('pointsLedger').doc(uid + ':' + key).createIfAbsent(Object.assign({ userId: uid, delta, type, key, date: s.date, time: s.time, createdAt: FieldValue.serverTimestamp() }, extra || {}));
  }
  // A personal notification (deterministic id = no duplicates). Title and body are stored in English and translated when listed.
  async function notify(uid, key, category, title, body, args) {
    try { const s = stamp(); await db.collection('notifications').doc(uid + ':' + key).createIfAbsent({ userId: uid, category, title, body, args: args || [], date: s.date, time: s.time, createdAt: Date.now(), read: false, deleted: false }); } catch (e) { console.error('notify failed:', e.message); }
  }
  const vipOf = (u, sett) => {
    const cfg = cfgVip(sett), value = cfg.metric === 'team' ? (Number(u.teamL1Count) || 0) + (Number(u.teamL2Count) || 0) + (Number(u.teamL3Count) || 0) : (Number(u.totalInvested) || 0);
    let level = cfg.levels[0], idx = 0;
    cfg.levels.forEach((l, i) => { if (value >= Number(l.threshold || 0)) { level = l; idx = i; } });
    return { cfg, value, level, idx, next: cfg.levels[idx + 1] || null };
  };
  const vipExtraPct = (u, sett) => { try { return Number(vipOf(u, sett).level.extraCommissionPct) || 0; } catch (_) { return 0; } };
  const vipExtraWithdraw = (u, sett) => { try { return Number(vipOf(u, sett).level.extraWithdrawLimit) || 0; } catch (_) { return 0; } };
  const vipLevelView = l => l && ({ level: l.level, name: T(l.name), threshold: l.threshold, extraCommissionPct: l.extraCommissionPct || 0, extraWithdrawLimit: l.extraWithdrawLimit || 0, salaryEligible: !!l.salaryEligible, perks: (l.perks || []).map(p => T(p)) });

  // ───────────── wheel tokens ─────────────
  async function grantToken(uid, id, source, expiresDay) {
    return db.collection('wheelTokenBank').doc(id).createIfAbsent({ userId: uid, source, expiresDay: expiresDay || null, used: false, usedAt: null, spinId: null, createdAt: Date.now() });
  }
  async function usableTokens(uid) {
    const today = dayKey(Date.now());
    const snap = await db.collection('wheelTokenBank').where('userId', '==', uid).where('used', '==', false).limit(1000).get();
    const rows = snap.docs.map(d => ({ id: d.id, ref: d.ref, ...d.data() })).filter(t => !t.expiresDay || t.expiresDay >= today);
    rows.sort((a, b) => (a.expiresDay ? 0 : 1) - (b.expiresDay ? 0 : 1) || (a.createdAt || 0) - (b.createdAt || 0));
    return rows;
  }

  // ───────────── purchase hooks: points, cashback, invite bonus, wheel tokens ─────────────
  // The perks are SNAPSHOTTED onto the investment when it is bought (perks, postPending:true) so a recovery run after a crash pays exactly what the
  // buyer was promised, whatever the owner changed since. Every step has its own idempotency key built from the investment id.
  function perksOf(tier, sett) {
    const pc = cfgPoints(sett), wanted = Number(tier.points);
    const num = (v, max) => { const n = Math.round(Number(v) || 0); return n > 0 ? Math.min(n, max) : 0; };
    return { cashback: num(tier.cashback, MAX_MONEY_AMOUNT), cashbackDelayMinutes: num(tier.cashbackDelayMinutes, 525600), inviteBonus: num(tier.inviteBonus, MAX_MONEY_AMOUNT),
      points: pc.enabled ? (tier.points != null && tier.points !== '' && Number.isFinite(wanted) ? num(wanted, 1e7) : pc.perPurchase) : 0 };
  }
  async function afterPurchase(invId) {
    const invRef = db.collection('investments').doc(invId), invSnap = await invRef.get();
    if (!invSnap.exists) return;
    const inv = invSnap.data();
    if (inv.postPending !== true) return;
    return inRowRegion(inv, async () => {
      const sett = await getSettings(), uid = inv.userId, perks = inv.perks || {}, pc = cfgPoints(sett), wc = cfgWheel(sett);
      const uSnap = await db.collection('users').doc(uid).get();
      if (!uSnap.exists) return;
      // 1. the buyer's own points
      if (perks.points > 0) {
        const r = await creditOnce(uid, 'pts:buy:' + invId, { points: perks.points });
        if (r === 'applied' || r === 'duplicate') await ptsRow(uid, 'buy:' + invId, perks.points, 'purchase', { investmentId: invId });
      }
      // 2. cashback to the buyer (instant, or later: the reconciler pays it when due)
      if (perks.cashback > 0) {
        const dueAt = (tsMillis(inv.createdAt) || Date.now()) + perks.cashbackDelayMinutes * 60000;
        if (inv.cashbackPaid === undefined) await invRef.update({ cashbackAmount: perks.cashback, cashbackDueAt: dueAt, cashbackPaid: false });
        await payProductCashback(invId);
      }
      // 3. the inviter: bonus + points (every purchase of that product by someone they invited)
      const refId = uSnap.data().referredBy;
      if (refId && refId !== uid) {
        const rSnap = await db.collection('users').doc(refId).get();
        if (rSnap.exists && rowRegion(rSnap.data()) === currentRegionKey()) {
          if (perks.inviteBonus > 0) {
            const r = await creditOnce(refId, 'inv:' + invId, { cash: perks.inviteBonus, teamCommission: perks.inviteBonus });
            if (r === 'applied' || r === 'duplicate') {
              await txRow(refId, 'invite_bonus', invId, perks.inviteBonus, 'Invite bonus', { investmentId: invId });
              await notify(refId, 'inv:' + invId, 'money', 'Invite bonus', 'You received an invite bonus of {0} because someone you invited bought a product.', [{ m: perks.inviteBonus }]);
            }
          }
          if (pc.enabled && pc.perReferralPurchase > 0) {
            const r = await creditOnce(refId, 'pts:ref:' + invId, { points: pc.perReferralPurchase });
            if (r === 'applied' || r === 'duplicate') await ptsRow(refId, 'ref:' + invId, pc.perReferralPurchase, 'referral_purchase', { investmentId: invId });
          }
          // wheel tokens: every N paying referrals -> a batch of tokens (batch k has a fixed id: granted once, ever)
          if (wc.referralTokens.every > 0 && wc.referralTokens.tokens > 0 && inv.isFirstInvestment === true) {
            const paying = await db.collection('users').where('referredBy', '==', refId).where('firstInvestmentDone', '==', true).count();
            const batches = Math.floor(paying / wc.referralTokens.every);
            for (let k = 1; k <= batches; k++) for (let i = 0; i < wc.referralTokens.tokens; i++) await grantToken(refId, 'ref:' + refId + ':' + k + ':' + i, 'referral', null);
          }
        }
      }
      // 4. the buyer's tokens for buying a big enough product
      if (wc.enabled && wc.purchaseTokens.minPrice > 0 && wc.purchaseTokens.tokens > 0 && Number(inv.amount) >= wc.purchaseTokens.minPrice)
        for (let i = 0; i < wc.purchaseTokens.tokens; i++) await grantToken(uid, 'buy:' + invId + ':' + i, 'purchase', null);
      await invRef.update({ postPending: false });
    });
  }
  async function payProductCashback(invId) {
    const invRef = db.collection('investments').doc(invId), s = await invRef.get();
    if (!s.exists) return false;
    const inv = s.data();
    if (inv.cashbackPaid !== false || !(inv.cashbackAmount > 0) || Date.now() < Number(inv.cashbackDueAt || 0)) return false;
    return inRowRegion(inv, async () => {
      const r = await creditOnce(inv.userId, 'pcb:' + invId, { cash: inv.cashbackAmount });
      if (r === 'missing') return false;
      if (r === 'banned') return false; // stays unpaid, tried again once the member is unbanned
      await txRow(inv.userId, 'purchase_cashback', invId, inv.cashbackAmount, 'Purchase cashback', { investmentId: invId });
      await notify(inv.userId, 'pcb:' + invId, 'money', 'Purchase cashback', 'Your purchase cashback of {0} has been added to your balance.', [{ m: inv.cashbackAmount }]);
      await invRef.update({ cashbackPaid: true, cashbackPaidAt: Date.now() });
      return true;
    });
  }

  // ───────────── profile ─────────────
  function maskName(u) {
    const n = String(u.name || '').trim();
    if (n) { const c = Array.from(n); return c.length <= 2 ? c[0] + '***' : c[0] + '***' + c[c.length - 1]; }
    const ph = String(u.phone || '').replace(/\D/g, '');
    return ph.length >= 6 ? ph.slice(0, 3) + '***' + ph.slice(-3) : '***';
  }
  app.post('/account/profile', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const upd = {};
    if (req.body.name !== undefined) {
      const name = stripHtml(String(req.body.name)).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
      if (name && (Array.from(name).length < 2 || Array.from(name).length > 30)) return fail(res, 400, 'INVALID_NAME', T('Your name must be between 2 and 30 characters.'));
      upd.name = name;
    }
    if (req.body.avatar !== undefined) {
      const a = String(req.body.avatar);
      if (a && !/^preset:([1-9]|1[0-2])$/.test(a) && !(/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(a) && a.length <= 200000)) return fail(res, 400, 'INVALID_AVATAR', T('That picture cannot be used. Choose another one.'));
      upd.avatar = a;
    }
    if (Object.keys(upd).length) await m.ref.update(upd);
    res.json({ status: 'success', name: upd.name !== undefined ? upd.name : (m.u.name || ''), avatar: upd.avatar !== undefined ? upd.avatar : (m.u.avatar || '') });
  }));
  // the extra fields /account returns (called from server.js)
  async function accountExtras(uid, u) {
    const sett = await getSettings(), v = vipOf(u, sett);
    let tokens = 0; try { tokens = (await usableTokens(uid)).length; } catch (_) {}
    return { name: u.name || '', avatar: u.avatar || '', joinedAt: tsMillis(u.createdAt) || 0, points: Number(u.points) || 0, wheelTokens: tokens, vip: { level: v.level.level, name: T(v.level.name), extraWithdrawLimit: Number(v.level.extraWithdrawLimit) || 0 }, withdrawalPinSet: !!u.transactionPinHash };
  }

  // ───────────── points: status, ledger, exchange ─────────────
  const exchangedToday = u => (u.ptsExchDay === dayKey(Date.now()) ? Number(u.ptsExchPts) || 0 : 0);
  app.get('/points', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings(), pc = cfgPoints(sett), ex = pc.exchange, used = exchangedToday(m.u);
    res.json({ status: 'success', enabled: pc.enabled, points: Number(m.u.points) || 0,
      exchange: { enabled: pc.enabled && ex.enabled, pointsPer: ex.pointsPer, cashPer: ex.cashPer, minPoints: ex.minPoints, dailyCapPoints: ex.dailyCapPoints, exchangedToday: used, remainingToday: ex.dailyCapPoints > 0 ? Math.max(0, ex.dailyCapPoints - used) : null },
      earn: { purchase: pc.perPurchase, checkin: pc.perCheckin, referralPurchase: pc.perReferralPurchase, wheel: pc.perWheelSpin } });
  }));
  app.get('/points/ledger', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50)), before = Number(req.query.before) || 0;
    let q = db.collection('pointsLedger').where('userId', '==', m.uid);
    if (before) q = q.where('createdAt', '<', new Date(before));
    const snap = await q.orderBy('createdAt', 'desc').limit(limit).get();
    const entries = snap.docs.map(d => { const r = d.data(); return { id: d.id, delta: r.delta, type: r.type, label: T(PTS_LABELS[r.type] || 'Points'), createdAt: tsMillis(r.createdAt), date: r.date, time: r.time }; });
    res.json({ status: 'success', entries, nextBefore: entries.length === limit ? entries[entries.length - 1].createdAt : null });
  }));
  const reqId = v => { const s = v == null ? '' : String(v); return /^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : ''; };
  app.post('/points/exchange', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const uid = m.uid, sett = await getSettings(), pc = cfgPoints(sett), ex = pc.exchange;
    if (!pc.enabled || !ex.enabled) return fail(res, 400, 'POINTS_OFF', T('Exchanging points is not available right now.'));
    const rid = req.body.requestId == null || req.body.requestId === '' ? '' : reqId(req.body.requestId);
    if (req.body.requestId != null && req.body.requestId !== '' && !rid) return fail(res, 400, 'INVALID_REQUEST_ID', T('Invalid request. Please try again.'));
    const pts = Number(req.body.points);
    if (!intIn(pts, 1, 1e9)) return fail(res, 400, 'INVALID_AMOUNT', T('Enter the number of points to exchange.'));
    if (pts < ex.minPoints) return fail(res, 400, 'BELOW_MIN', T('The minimum to exchange is {0} points.', ex.minPoints));
    if (pts % ex.pointsPer !== 0) return fail(res, 400, 'NOT_MULTIPLE', T('Points must be exchanged in multiples of {0}.', ex.pointsPer));
    const cash = Math.floor(pts / ex.pointsPer) * ex.cashPer, opId = rid ? uid + ':' + rid : uid + ':' + rnd(), key = 'pexch:' + opId;
    const out = await withLock('pts:' + uid, async () => {
      const opRef = db.collection('pointsOps').doc('exch:' + opId), prev = await opRef.get();
      if (prev.exists && prev.data().status === 'done') return { replay: true, op: prev.data() };
      const fresh = (await m.ref.get()).data();
      if (!prev.exists || prev.data().status !== 'pending') {
        if ((Number(fresh.points) || 0) < pts) return { err: ['INSUFFICIENT_POINTS', T('You do not have enough points.')] };
        const used = exchangedToday(fresh);
        if (ex.dailyCapPoints > 0 && used + pts > ex.dailyCapPoints) return { err: ['DAILY_CAP', T('You can exchange {0} more points today.', Math.max(0, ex.dailyCapPoints - used))] };
      }
      const s = stamp();
      await opRef.createIfAbsent({ userId: uid, type: 'exchange', points: pts, cash, status: 'pending', key, createdAt: Date.now(), date: s.date, time: s.time });
      const op = (await opRef.get()).data(), dayNow = dayKey(Date.now());
      // ONE atomic update: points down, cash up, daily counter, idempotency key (with the points floor re-checked inside the update)
      const applied = await withLock('bal:' + uid, () => m.ref.updateIf({ creditedKeys: { $ne: key }, points: { $gte: op.points }, status: { $ne: 'banned' } },
        { points: inc(-op.points), walletBalance: inc(op.cash), totalEarned: inc(op.cash), creditedKeys: FieldValue.arrayUnion(key), ptsExchDay: dayNow, ptsExchPts: (fresh.ptsExchDay === dayNow ? Number(fresh.ptsExchPts) || 0 : 0) + op.points }));
      if (!applied) {
        const chk = (await m.ref.get()).data();
        if (!(chk.creditedKeys || []).includes(key)) { await opRef.delete().catch(() => {}); return { err: ['INSUFFICIENT_POINTS', T('You do not have enough points.')] }; }
      }
      await finishExchange(uid, opRef.id, op);
      return { op };
    });
    if (out.err) return fail(res, 400, out.err[0], out.err[1]);
    const after = (await m.ref.get()).data();
    res.json({ status: 'success', replay: !!out.replay, points: Number(after.points) || 0, cash: out.op.cash, balance: round2(after.walletBalance), message: T('{0} points exchanged for {1}.', out.op.points, fmtMoney(out.op.cash)) });
  }));
  async function finishExchange(uid, opDocId, op) {
    await txRow(uid, 'points_exchange', opDocId.replace(/^exch:/, ''), op.cash, 'Points exchanged for cash', { points: op.points });
    await ptsRow(uid, 'exch:' + opDocId.replace(/^exch:/, ''), -op.points, 'exchange');
    await db.collection('pointsOps').doc(opDocId).update({ status: 'done', doneAt: Date.now() });
  }

  // ───────────── redeem points: the catalogue ─────────────
  const redeemItemView = (id, it, mine, points) => {
    const stock = it.stock == null ? null : Number(it.stock), limit = Number(it.perMemberLimit) || 0;
    let reason = '';
    if (it.active === false) reason = T('Not available');
    else if (stock !== null && stock <= 0) reason = T('Sold out');
    else if (limit > 0 && mine >= limit) reason = T('You have reached the limit for this reward');
    else if (points < it.pointsCost) reason = T('You need {0} more points', it.pointsCost - points);
    return { id, name: it.name, description: it.description || '', image: it.image || '', pointsCost: it.pointsCost, kind: it.kind, cashReward: it.cashReward || 0, tokenReward: it.tokenReward || 0, stock, perMemberLimit: limit, redeemedByMe: mine, canRedeem: !reason, reason };
  };
  async function myRedeemCounts(uid) {
    const snap = await db.collection('redeemClaims').where('userId', '==', uid).limit(1000).get(), c = {};
    snap.docs.forEach(d => { const r = d.data(); if (r.status !== 'cancelled') c[r.itemId] = (c[r.itemId] || 0) + 1; });
    return { counts: c, rows: snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.status === 'done') };
  }
  app.get('/points/redeem/items', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const rk = currentRegionKey(), snap = await db.collection('redeemItems').where('regionKey', '==', rk).get(), { counts } = await myRedeemCounts(m.uid);
    const items = snap.docs.filter(d => d.data().deleted !== true && d.data().active !== false).sort((a, b) => (a.data().order || 0) - (b.data().order || 0) || a.data().pointsCost - b.data().pointsCost)
      .map(d => redeemItemView(d.id, d.data(), counts[d.id] || 0, Number(m.u.points) || 0));
    res.json({ status: 'success', points: Number(m.u.points) || 0, items });
  }));
  app.get('/points/redeem/history', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const { rows } = await myRedeemCounts(m.uid);
    rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json({ status: 'success', redemptions: rows.slice(0, 100).map(r => ({ id: r.id, itemId: r.itemId, name: r.name, pointsCost: r.pointsCost, kind: r.kind, cashReward: r.cashReward || 0, tokenReward: r.tokenReward || 0, createdAt: r.createdAt, date: r.date, time: r.time })) });
  }));
  app.post('/points/redeem', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const uid = m.uid, sett = await getSettings(), pc = cfgPoints(sett);
    if (!pc.enabled) return fail(res, 400, 'POINTS_OFF', T('Redeeming points is not available right now.'));
    const rid = req.body.requestId == null || req.body.requestId === '' ? '' : reqId(req.body.requestId);
    if (req.body.requestId != null && req.body.requestId !== '' && !rid) return fail(res, 400, 'INVALID_REQUEST_ID', T('Invalid request. Please try again.'));
    const itemId = String(req.body.itemId || '').slice(0, 80);
    const itemRef = db.collection('redeemItems').doc(itemId), itemSnap = itemId ? await itemRef.get() : null;
    if (!itemSnap || !itemSnap.exists || itemSnap.data().deleted === true || itemSnap.data().active === false || rowRegion(itemSnap.data()) !== currentRegionKey()) return fail(res, 404, 'NOT_FOUND', T('That reward does not exist.'));
    const out = await withLock('pts:' + uid, async () => {
      const claimId = rid ? uid + ':' + rid : null;
      if (claimId) { const prev = await db.collection('redeemClaims').doc('c:' + claimId).get(); if (prev.exists && prev.data().status === 'done') return { replay: true, claim: prev.data(), id: prev.id }; }
      const item = (await itemRef.get()).data(), limit = Number(item.perMemberLimit) || 0, cost = item.pointsCost, key = 'redeem:' + (claimId || uid + ':' + rnd());
      const fresh = (await m.ref.get()).data();
      if ((Number(fresh.points) || 0) < cost) return { err: ['INSUFFICIENT_POINTS', T('You do not have enough points.')] };
      // 1. the member's slot (per-member limit): slot k can be taken once, ever
      let slotRef = null;
      if (limit > 0) {
        for (let k = 1; k <= limit && !slotRef; k++) { const r = db.collection('redeemSlots').doc(uid + ':' + itemId + ':' + k); if (await r.createIfAbsent({ userId: uid, itemId, k, createdAt: Date.now() })) slotRef = r; }
        if (!slotRef) return { err: ['LIMIT_REACHED', T('You have reached the limit for this reward.')] };
      }
      // 2. one unit of stock
      if (item.stock != null) {
        const got = await itemRef.updateIf({ stock: { $gt: 0 } }, { stock: inc(-1) });
        if (!got) { if (slotRef) await slotRef.delete().catch(() => {}); return { err: ['SOLD_OUT', T('This reward is sold out.')] }; }
      }
      const s = stamp(), claimRef = db.collection('redeemClaims').doc(claimId ? 'c:' + claimId : 'c:' + key.slice(7));
      await claimRef.createIfAbsent({ userId: uid, itemId, name: item.name, pointsCost: cost, kind: item.kind, cashReward: item.kind === 'cash' ? item.cashReward || 0 : 0, tokenReward: item.kind === 'tokens' ? item.tokenReward || 0 : 0,
        slot: slotRef ? slotRef.id : null, hadStock: item.stock != null, status: 'pending', key, createdAt: Date.now(), date: s.date, time: s.time });
      const claim = (await claimRef.get()).data();
      // 3. ONE atomic update: points down, cash up (cash rewards), idempotency key
      const upd = { points: inc(-cost), creditedKeys: FieldValue.arrayUnion(key) };
      if (claim.cashReward > 0) { upd.walletBalance = inc(claim.cashReward); upd.totalEarned = inc(claim.cashReward); }
      const applied = await withLock('bal:' + uid, () => m.ref.updateIf({ creditedKeys: { $ne: key }, points: { $gte: cost }, status: { $ne: 'banned' } }, upd));
      if (!applied) {
        const chk = (await m.ref.get()).data();
        if (!(chk.creditedKeys || []).includes(key)) { await cancelRedeem(claimRef.id, claim); return { err: ['INSUFFICIENT_POINTS', T('You do not have enough points.')] }; }
      }
      await finishRedeem(uid, claimRef.id, claim);
      return { claim: (await claimRef.get()).data(), id: claimRef.id };
    });
    if (out.err) return fail(res, 400, out.err[0], out.err[1]);
    const after = (await m.ref.get()).data(), tokens = (await usableTokens(uid)).length;
    res.json({ status: 'success', replay: !!out.replay, item: out.claim.name, points: Number(after.points) || 0, balance: round2(after.walletBalance), wheelTokens: tokens, message: T('You redeemed {0}.', out.claim.name) });
  }));
  async function cancelRedeem(claimDocId, claim) {
    if (claim.hadStock) await db.collection('redeemItems').doc(claim.itemId).update({ stock: inc(1) }).catch(() => {});
    if (claim.slot) await db.collection('redeemSlots').doc(claim.slot).delete().catch(() => {});
    await db.collection('redeemClaims').doc(claimDocId).delete().catch(() => {});
  }
  async function finishRedeem(uid, claimDocId, claim) {
    const rk = claimDocId.replace(/^c:/, '');
    await ptsRow(uid, 'redeem:' + rk, -claim.pointsCost, 'redeem');
    if (claim.cashReward > 0) await txRow(uid, 'points_redeem', rk, claim.cashReward, 'Points redeemed for a reward', { points: claim.pointsCost });
    for (let i = 0; i < (claim.tokenReward || 0); i++) await grantToken(uid, 'redeem:' + rk + ':' + i, 'redeem', null);
    await db.collection('redeemClaims').doc(claimDocId).update({ status: 'done', doneAt: Date.now() });
    await notify(uid, 'redeem:' + rk, 'reward', 'Reward redeemed', 'You redeemed {0}.', [claim.name]);
  }

  // ───────────── lucky draw (wheel with tokens) ─────────────
  const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const genCode = () => { let s = ''; for (let i = 0; i < 8; i++) s += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)]; return s; };
  const fmtCode = c => c.slice(0, 4) + '-' + c.slice(4);
  function sectionsOf(sett) {
    const cfg = normalizeTurntableSlices(sett && sett.turntableSlices);
    return (cfg || normalizeTurntableSlices(Array.from({ length: 10 }, (_, i) => ({ reward: [200, 250, 300, 400, 500, 600, 700, 800, 900, 1000][i] * scale(), weight: [24, 20, 16, 12, 9, 7, 5, 3, 2.5, 1.5][i], type: 'cash' })))).map(x => ({ reward: x.reward, weight: x.weight, type: x.type === 'points' ? 'points' : 'cash' }));
  }
  const sectionView = (x, i) => ({ index: i, type: x.type, amount: x.reward, label: x.reward <= 0 ? T('Try again') : (x.type === 'points' ? T('{0} points', x.reward) : fmtMoney(x.reward)) });
  const drawState = (wc, now) => {
    const at = drawAtFor(now, wc.drawTime), open = now >= at, nextAt = open ? drawAtFor(now + DAY, wc.drawTime) : at;
    return { drawAt: at, drawOpen: open, secondsToDraw: open ? 0 : Math.ceil((at - now) / 1000), nextDrawAt: nextAt };
  };
  const winnersToday = async () => db.collection('wheelSpins').where('regionKey', '==', currentRegionKey()).where('day', '==', dayKey(Date.now())).where('win', '==', true).count();
  app.get('/wheel/status', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings(), wc = cfgWheel(sett), now = Date.now(), toks = await usableTokens(m.uid), today = dayKey(now), ds = drawState(wc, now);
    const wt = wc.dailyWinnersCap > 0 ? await winnersToday() : 0;
    const mine = await db.collection('wheelSpins').where('userId', '==', m.uid).where('day', '==', today).count();
    res.json({ status: 'success', enabled: wc.enabled, tokens: toks.length, tokensExpiringToday: toks.filter(t => t.expiresDay === today).length, drawTime: wc.drawTime, drawAt: ds.drawAt, drawOpen: ds.drawOpen, secondsToDraw: ds.secondsToDraw, nextDrawAt: ds.nextDrawAt,
      dailyWinnersCap: wc.dailyWinnersCap, winnersToday: wt, drawFull: wc.dailyWinnersCap > 0 && wt >= wc.dailyWinnersCap,
      sections: sectionsOf(sett).map(sectionView), guide: wc.guide === DEFAULT_GUIDE ? T(DEFAULT_GUIDE) : wc.guide,
      earn: { purchase: { minPrice: wc.purchaseTokens.minPrice, tokens: wc.purchaseTokens.tokens }, referral: { every: wc.referralTokens.every, tokens: wc.referralTokens.tokens }, codes: true }, mySpinsToday: mine });
  }));
  const _codeFails = new Map(); // uid -> [timestamps of wrong codes]
  app.post('/wheel/activate', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings(), wc = cfgWheel(sett);
    if (!wc.enabled) return fail(res, 400, 'WHEEL_OFF', T('The lucky draw is not available right now.'));
    const now = Date.now(), fails = (_codeFails.get(m.uid) || []).filter(t => now - t < 600000);
    if (fails.length >= 10) return fail(res, 429, 'TOO_MANY_TRIES', T('Too many wrong codes. Try again in a few minutes.'));
    const code = normCode(req.body.code);
    const wrong = () => { fails.push(now); _codeFails.set(m.uid, fails); };
    if (code.length < 6 || code.length > 24) { wrong(); return fail(res, 400, 'INVALID_CODE', T('That token code is not valid.')); }
    const out = await withLock('wheelcode:' + code, async () => {
      const ref = db.collection('wheelCodes').doc(code), snap = await ref.get();
      if (!snap.exists || rowRegion(snap.data()) !== currentRegionKey() || snap.data().deleted === true) return { wrong: true, err: ['INVALID_CODE', T('That token code is not valid.')] };
      const c = snap.data(), today = dayKey(now);
      if (c.status === 'used' && c.usedBy !== m.uid) return { err: ['CODE_USED', T('This token code has already been used.')] };
      const bankId = 'code:' + code, bank = await db.collection('wheelTokenBank').doc(bankId).get();
      if (c.status === 'used') { if (bank.exists) return { err: ['CODE_USED', T('This token code has already been used.')] }; /* claimed but the token was not written: finish it below */ }
      else {
        if (c.validDate < today) return { err: ['CODE_EXPIRED', T('This token code has expired. It was only valid for an earlier draw.')] };
        if (c.validDate > today) return { err: ['CODE_NOT_YET', T('This token code is not valid yet. It works on the day of its draw.')] };
        const claimed = await ref.updateIf({ status: 'unused' }, { status: 'used', usedBy: m.uid, usedAt: now });
        if (!claimed) return { err: ['CODE_USED', T('This token code has already been used.')] };
      }
      await grantToken(m.uid, bankId, 'code', c.validDate);
      return { ok: true };
    });
    if (out.err) { if (out.wrong) wrong(); return fail(res, 400, out.err[0], out.err[1]); }
    const n = (await usableTokens(m.uid)).length;
    res.json({ status: 'success', tokens: n, message: T('Token added. You now have {0} token(s).', n) });
  }));
  app.get('/wheel/winners', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const snap = await db.collection('wheelSpins').where('regionKey', '==', currentRegionKey()).where('win', '==', true).orderBy('createdAt', 'desc').limit(20).get();
    res.json({ status: 'success', winners: snap.docs.filter(d => d.data().status === 'done').map(d => { const r = d.data(); return { name: r.mask, type: r.prize.type, amount: r.prize.amount, at: tsMillis(r.createdAt), date: r.date, time: r.time }; }) });
  }));
  app.get('/wheel/history', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const snap = await db.collection('wheelSpins').where('userId', '==', m.uid).orderBy('createdAt', 'desc').limit(50).get();
    res.json({ status: 'success', spins: snap.docs.filter(d => d.data().status === 'done').map(d => { const r = d.data(); return { spinId: d.id, sectionIndex: r.sectionIndex, prize: r.prize, createdAt: tsMillis(r.createdAt), date: r.date, time: r.time }; }) });
  }));
  app.post('/wheel/spin', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const rid = reqId(req.body.requestId);
    if (!rid) return fail(res, 400, 'REQUEST_ID_REQUIRED', T('Invalid request. Please try again.'));
    const uid = m.uid, spinId = uid + ':' + rid;
    const out = await withLock('wheelrq:' + uid, async () => {
      const spinRef = db.collection('wheelSpins').doc(spinId), prev = await spinRef.get();
      if (prev.exists) { // the same tap again: answer with the first result (finishing it if the first attempt stopped half way)
        const r = prev.data();
        if (r.status === 'pending') await finishSpin(spinId);
        return { replay: true, spin: (await spinRef.get()).data() };
      }
      const sett = await getSettings(), wc = cfgWheel(sett), now = Date.now();
      if (!wc.enabled) return { err: [400, 'WHEEL_OFF', T('The lucky draw is not available right now.')] };
      const ds = drawState(wc, now);
      if (!ds.drawOpen) return { err: [400, 'DRAW_NOT_OPEN', T('The draw has not opened yet. Come back at {0}.', wc.drawTime), { secondsToDraw: ds.secondsToDraw, drawAt: ds.drawAt }] };
      return withLock('wheelcap:' + currentRegionKey(), async () => {
        const toks = await usableTokens(uid);
        if (!toks.length) return { err: [400, 'NO_TOKEN', T('You need a token to spin. Activate a token code or earn one first.')] };
        if (wc.dailyWinnersCap > 0 && (await winnersToday()) >= wc.dailyWinnersCap) return { err: [400, 'DRAW_FULL', T("Today's winners are complete. Come back tomorrow.")] };
        const sections = sectionsOf(sett), roll = rollConfiguredSlice(sections.map(x => ({ reward: x.reward, weight: x.weight }))), sec = sections[roll.index];
        const s = stamp(), win = sec.reward > 0;
        const created = await spinRef.createIfAbsent({ userId: uid, userMask: maskName(m.u), tokenId: toks[0].id, sectionIndex: roll.index, prize: { type: sec.type, amount: sec.reward }, win, day: dayKey(now), status: 'pending', mask: maskName(m.u), date: s.date, time: s.time, createdAt: FieldValue.serverTimestamp() });
        if (!created) return { replay: true, spin: (await spinRef.get()).data() };
        const burnt = await toks[0].ref.updateIf({ used: false }, { used: true, usedAt: now, spinId });
        if (!burnt) { await spinRef.delete().catch(() => {}); return { err: [400, 'NO_TOKEN', T('You need a token to spin. Activate a token code or earn one first.')] }; }
        await finishSpin(spinId);
        return { spin: (await spinRef.get()).data() };
      });
    });
    if (out.err) return fail(res, out.err[0], out.err[1], out.err[2], out.err[3]);
    const after = (await m.ref.get()).data(), n = (await usableTokens(uid)).length, pz = out.spin.prize;
    const msg = pz.amount <= 0 ? T('Not this time. Try again with another token.') : (pz.type === 'points' ? T('You won {0} points!', pz.amount) : T('You won {0}!', fmtMoney(pz.amount)));
    res.json({ status: 'success', replay: !!out.replay, spinId, sectionIndex: out.spin.sectionIndex, prize: pz, balance: round2(after.walletBalance), points: Number(after.points) || 0, tokens: n, message: msg });
  }));
  // Idempotent: credits the prize (and the points every spin earns) once, writes the rows, marks the spin done.
  async function finishSpin(spinId) {
    const ref = db.collection('wheelSpins').doc(spinId), s = await ref.get();
    if (!s.exists) return;
    const r = s.data();
    if (r.status === 'done') return;
    return inRowRegion(r, async () => {
      const sett = await getSettings(), pc = cfgPoints(sett), uid = r.userId;
      if (r.prize.amount > 0) {
        if (r.prize.type === 'cash') {
          const c = await creditOnce(uid, 'wheel:' + spinId, { cash: r.prize.amount });
          if (c === 'applied' || c === 'duplicate') await txRow(uid, 'wheel', spinId.replace(/:/g, '_'), r.prize.amount, 'Lucky draw prize', { spinId });
        } else {
          const c = await creditOnce(uid, 'wheel:' + spinId, { points: r.prize.amount });
          if (c === 'applied' || c === 'duplicate') await ptsRow(uid, 'wheel:' + spinId, r.prize.amount, 'wheel', { spinId });
        }
        await notify(uid, 'wheel:' + spinId, 'reward', 'Lucky draw prize', r.prize.type === 'points' ? 'You won {0} points in the lucky draw.' : 'You won {0} in the lucky draw.', [r.prize.type === 'points' ? r.prize.amount : { m: r.prize.amount }]);
      }
      if (pc.enabled && pc.perWheelSpin > 0) {
        const c = await creditOnce(uid, 'wheelpts:' + spinId, { points: pc.perWheelSpin });
        if (c === 'applied' || c === 'duplicate') await ptsRow(uid, 'wheelpts:' + spinId, pc.perWheelSpin, 'wheel', { spinId });
      }
      await ref.update({ status: 'done', doneAt: Date.now() });
    });
  }

  // ───────────── VIP ─────────────
  app.get('/vip/status', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings(), v = vipOf(m.u, sett), cur = Number(v.level.threshold) || 0, nxt = v.next ? Number(v.next.threshold) : null;
    res.json({ status: 'success', metric: v.cfg.metric, value: v.value, unit: v.cfg.metric === 'team' ? 'members' : 'money', level: vipLevelView(v.level), next: vipLevelView(v.next),
      progress: { current: v.value, target: nxt, remaining: nxt == null ? 0 : Math.max(0, nxt - v.value), pct: nxt == null ? 1 : Math.min(1, Math.max(0, (v.value - cur) / Math.max(1, nxt - cur))) },
      levels: v.cfg.levels.map((l, i) => Object.assign(vipLevelView(l), { unlocked: i <= v.idx })) });
  }));

  // ───────────── salary: weekly / monthly / annual ─────────────
  const PERIODS = ['weekly', 'monthly', 'annual'];
  function periodInfo(period, now, opensOn) {
    if (period === 'weekly') { const w = isoWeek(now); return { key: w.key, start: w.startMs, end: w.startMs + 7 * DAY, opensAt: w.startMs + (Number(opensOn) - 1) * DAY }; }
    const p = lp(now);
    if (period === 'monthly') { const start = localMidnight(p.y, p.m, 1); return { key: p.y + '-' + pad2(p.m), start, end: localMidnight(p.y, p.m + 1, 1), opensAt: start + (Number(opensOn) - 1) * DAY }; }
    const mm = Number(String(opensOn).slice(0, 2)), dd = Number(String(opensOn).slice(3, 5));
    return { key: String(p.y), start: localMidnight(p.y, 1, 1), end: localMidnight(p.y + 1, 1, 1), opensAt: localMidnight(p.y, mm, dd) };
  }
  async function activeInvestments(uid) {
    const snap = await db.collection('investments').where('userId', '==', uid).where('status', '==', 'active').limit(500).get();
    const rows = snap.docs.map(d => d.data());
    return { total: rows.reduce((a, r) => a + (Number(r.amount) || 0), 0), maxPrice: rows.reduce((a, r) => Math.max(a, Number(r.amount) || 0), 0) };
  }
  // Team members (levels 1 to 3) who BOUGHT a product themselves (owner's rule): a sign-up that never bought, a product given by the admin and a banned account do not count.
  async function teamBuyers(uid) {
    let parents = [uid], n = 0; const seen = new Set([uid]);
    for (let l = 1; l <= 3 && parents.length; l++) {
      const next = [], ids = [];
      (await db.collection('users').where('referredBy', 'in', parents).get()).forEach(d => { if (seen.has(d.id)) return; seen.add(d.id); next.push(d.id); if (d.data().status !== 'banned') ids.push(d.id); });
      if (ids.length) { const own = new Set(); (await db.collection('investments').where('userId', 'in', ids).get()).forEach(d => { const v = d.data(); if (!v.granted) own.add(v.userId); }); n += own.size; }
      parents = next;
    }
    return n;
  }
  async function salaryStatusOne(uid, u, sett, period, act) {
    const sc = cfgSalary(sett)[period], now = Date.now(), pi = periodInfo(period, now, sc.opensOn), v = vipOf(u, sett);
    const team = sc.minTeam > 0 ? (act.buyers == null ? (act.buyers = await teamBuyers(uid)) : act.buyers) : 0;   // act lives for one request: counted once for the three salaries
    const amount = sc.mode === 'percent' ? Math.round(act.total * sc.pct / 100) : sc.amount;
    const reqs = [];
    if (sc.minActivePrice > 0) reqs.push({ key: 'activeProduct', met: act.maxPrice >= sc.minActivePrice, text: T('Own an active product worth at least {0}', fmtMoney(sc.minActivePrice)) });
    else if (sc.mode === 'percent') reqs.push({ key: 'activeProduct', met: act.total > 0, text: T('Own at least one active product') });
    if (sc.minTeam > 0) reqs.push({ key: 'team', met: team >= sc.minTeam, text: T('Have at least {0} team members who bought a product (you have {1})', sc.minTeam, team) });
    if (sc.minVip > 0) reqs.push({ key: 'vip', met: v.level.level >= sc.minVip, text: T('Reach VIP level {0}', sc.minVip) });
    if (v.cfg.levels.some(l => !l.salaryEligible)) reqs.push({ key: 'vipSalary', met: !!v.level.salaryEligible, text: T('Your VIP level must include the salary benefit') });
    const claimDoc = await db.collection('salaryClaims').doc(uid + ':' + period + ':' + pi.key).get();
    const claimed = claimDoc.exists && claimDoc.data().status !== 'cancelled';
    const eligible = reqs.every(r => r.met) && amount > 0, open = now >= pi.opensAt;
    let nextClaimAt = pi.opensAt;
    if (claimed) nextClaimAt = periodInfo(period, pi.end + 1, sc.opensOn).opensAt;
    const last = await db.collection('salaryClaims').where('userId', '==', uid).where('period', '==', period).where('status', '==', 'done').orderBy('createdAt', 'desc').limit(1).get();
    const lc = last.empty ? null : last.docs[0].data();
    return { period, enabled: sc.enabled, amount, mode: sc.mode, pct: sc.pct, periodKey: pi.key, periodStart: pi.start, periodEnd: pi.end, requirements: reqs, eligible, claimed, opensAt: pi.opensAt, open,
      claimable: sc.enabled && eligible && open && !claimed, nextClaimAt, secondsLeft: Math.max(0, Math.ceil((nextClaimAt - now) / 1000)), lastClaimedAt: lc ? tsMillis(lc.createdAt) : null, lastAmount: lc ? lc.amount : 0 };
  }
  app.get('/salary/status', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings(), act = await activeInvestments(m.uid), want = String(req.query.period || '');
    if (want) { if (!PERIODS.includes(want)) return fail(res, 400, 'INVALID_PERIOD', T('Unknown salary period.')); return res.json({ status: 'success', period: await salaryStatusOne(m.uid, m.u, sett, want, act) }); }
    const periods = {}; for (const p of PERIODS) periods[p] = await salaryStatusOne(m.uid, m.u, sett, p, act);
    res.json({ status: 'success', periods });
  }));
  app.get('/salary/history', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const want = String(req.query.period || 'all');
    let q = db.collection('salaryClaims').where('userId', '==', m.uid);
    if (want !== 'all') { if (!PERIODS.includes(want)) return fail(res, 400, 'INVALID_PERIOD', T('Unknown salary period.')); q = q.where('period', '==', want); }
    const snap = await q.orderBy('createdAt', 'desc').limit(100).get();
    res.json({ status: 'success', claims: snap.docs.filter(d => d.data().status === 'done').map(d => { const r = d.data(); return { period: r.period, periodKey: r.periodKey, amount: r.amount, createdAt: tsMillis(r.createdAt), date: r.date, time: r.time }; }) });
  }));
  app.post('/salary/claim', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const period = String(req.body.period || '');
    if (!PERIODS.includes(period)) return fail(res, 400, 'INVALID_PERIOD', T('Unknown salary period.'));
    const uid = m.uid;
    const out = await withLock('salary:' + uid + ':' + period, async () => {
      const sett = await getSettings(), act = await activeInvestments(uid), S = await salaryStatusOne(uid, (await m.ref.get()).data(), sett, period, act);
      const id = uid + ':' + period + ':' + S.periodKey, ref = db.collection('salaryClaims').doc(id), prev = await ref.get();
      if (prev.exists && prev.data().status === 'done') return { err: [400, 'ALREADY_CLAIMED', T('You have already claimed this salary for this period.'), { nextClaimAt: S.nextClaimAt }] };
      let amount;
      if (prev.exists && prev.data().status === 'pending') amount = prev.data().amount; // the first attempt stopped half way: finish it with the same amount
      else {
        if (!S.enabled) return { err: [400, 'SALARY_OFF', T('This salary is not available right now.')] };
        if (!S.open) return { err: [400, 'NOT_OPEN', T('This salary opens later. Come back on the date shown.'), { opensAt: S.opensAt }] };
        if (!S.eligible) { const first = S.requirements.find(r => !r.met); return { err: [400, 'NOT_ELIGIBLE', first ? first.text : T('You are not eligible for this salary yet.'), { requirements: S.requirements }] }; }
        amount = S.amount;
        const s = stamp();
        await ref.createIfAbsent({ userId: uid, period, periodKey: S.periodKey, amount, status: 'pending', key: 'salary:' + period + ':' + S.periodKey, date: s.date, time: s.time, createdAt: FieldValue.serverTimestamp() });
      }
      const r = await creditOnce(uid, 'salary:' + period + ':' + S.periodKey, { cash: amount });
      if (r === 'missing' || r === 'banned') { await ref.delete().catch(() => {}); return { err: [403, 'BANNED', T('Account suspended. Contact customer service.')] }; }
      await finishSalary(id);
      return { amount, periodKey: S.periodKey };
    });
    if (out.err) return fail(res, out.err[0], out.err[1], out.err[2], out.err[3]);
    const after = (await m.ref.get()).data();
    res.json({ status: 'success', period, amount: out.amount, balance: round2(after.walletBalance), periodKey: out.periodKey, message: T('Salary of {0} added to your balance.', fmtMoney(out.amount)) });
  }));
  async function finishSalary(claimId) {
    const ref = db.collection('salaryClaims').doc(claimId), s = await ref.get();
    if (!s.exists || s.data().status === 'done') return;
    const c = s.data();
    return inRowRegion(c, async () => {
      await txRow(c.userId, 'salary', claimId.replace(/:/g, '_'), c.amount, c.period === 'weekly' ? 'Weekly salary' : c.period === 'monthly' ? 'Monthly salary' : 'Annual salary', { period: c.period, periodKey: c.periodKey });
      await notify(c.userId, 'salary:' + c.period + ':' + c.periodKey, 'money', 'Salary received', c.period === 'weekly' ? 'Your weekly salary of {0} has been added to your balance.' : c.period === 'monthly' ? 'Your monthly salary of {0} has been added to your balance.' : 'Your annual salary of {0} has been added to your balance.', [{ m: c.amount }]);
      await ref.update({ status: 'done', doneAt: Date.now() });
    });
  }

  // ───────────── check-in: calendar, streak, ladder ─────────────
  const checkinReward = (sett, streak) => { const hit = cfgCheckin(sett).ladder.find(r => r.day === streak); return hit ? hit.reward : (Number(sett.dailyCheckin) || 0); };
  const checkinPoints = sett => { const pc = cfgPoints(sett); return pc.enabled ? pc.perCheckin : 0; };
  app.get('/checkin/status', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings(), now = Date.now(), today = dayKey(now), yest = dayKey(now - DAY);
    let month = String(req.query.month || today.slice(0, 7));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail(res, 400, 'INVALID_MONTH', T('Invalid month.'));
    const snap = await db.collection('transactions').where('userId', '==', m.uid).where('type', '==', 'checkin').orderBy('createdAt', 'desc').limit(1000).get();
    const stamps = snap.docs.map(d => tsMillis(d.data().createdAt)).filter(Boolean), days = new Set(stamps.map(t => dayKey(t)));
    const real = computeCheckinStreak(stamps), lastKey = real.lastCheckinAt ? dayKey(real.lastCheckinAt) : null;
    const claimedToday = days.has(today) || m.u.lastCheckinClaimDay === today;
    const streak = claimedToday ? real.streak : (lastKey === yest ? real.streak : 0);
    const nextPos = claimedToday ? streak : streak + 1;
    const [yy, mo] = month.split('-').map(Number), first = new Date(Date.UTC(yy, mo - 1, 1)), dim = new Date(Date.UTC(yy, mo, 0)).getUTCDate();
    const claimedDays = []; for (let d = 1; d <= dim; d++) if (days.has(month + '-' + pad2(d))) claimedDays.push(d);
    res.json({ status: 'success', today, claimedToday, streak, month, daysInMonth: dim, firstWeekday: (first.getUTCDay() + 6) % 7, claimedDays, rewardToday: checkinReward(sett, nextPos), baseReward: Number(sett.dailyCheckin) || 0, points: checkinPoints(sett),
      ladder: cfgCheckin(sett).ladder, nextCheckinAt: nextLocalMidnight(now) });
  }));

  // ───────────── orders (my investments) ─────────────
  function orderView(id, inv, prod, now) {
    const cycle = Number(inv.cycle) || Number(inv.payoutsTotal) || 1, started = tsMillis(inv.createdAt) || now, finished = inv.status !== 'active', made = Number(inv.payoutsMade) || 0;
    const total = Number(inv.expectedReturn) || 0, paid = Number(inv.paidOut) || 0;
    return { id, productKey: inv.tierKey, productName: (prod && prod.name) || inv.tierLabel, image: (prod && productImageUrl) ? productImageUrl(prod) : '', price: inv.amount, status: finished ? 'finished' : 'active', dailyProfit: Number(inv.dailyPayout) || Math.round(total / cycle), totalReturn: total, paidOut: paid, remaining: Math.max(0, total - paid),
      durationDays: cycle, payoutsMade: made, payoutsTotal: Number(inv.payoutsTotal) || cycle, daysLeft: finished ? 0 : Math.max(0, Math.ceil((started + cycle * DAY - now) / DAY)), progress: finished ? 1 : Math.min(1, Math.max(0, (now - started) / (cycle * DAY))),
      startedAt: started, endsAt: started + cycle * DAY, nextPayoutAt: finished ? null : started + (made + 1) * DAY, date: inv.date, time: inv.time,
      cashback: inv.cashbackAmount > 0 ? { amount: inv.cashbackAmount, paid: inv.cashbackPaid === true, dueAt: inv.cashbackDueAt || null } : null };
  }
  app.get('/orders', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const filter = ['active', 'finished'].includes(String(req.query.filter)) ? String(req.query.filter) : 'all';
    await ctx.settleAllForUser(m.uid);
    const [snap, prods] = await Promise.all([db.collection('investments').where('userId', '==', m.uid).get(), getProducts()]);
    const byKey = new Map(prods.map(p => [p.key, p])), now = Date.now();
    const all = snap.docs.map(d => orderView(d.id, d.data(), byKey.get(d.data().tierKey), now)).sort((a, b) => b.startedAt - a.startedAt);
    const orders = filter === 'all' ? all : all.filter(o => o.status === filter);
    res.json({ status: 'success', counts: { all: all.length, active: all.filter(o => o.status === 'active').length, finished: all.filter(o => o.status === 'finished').length },
      totals: { invested: all.reduce((a, o) => a + o.price, 0), earned: all.reduce((a, o) => a + o.paidOut, 0), expectedRemaining: all.filter(o => o.status === 'active').reduce((a, o) => a + o.remaining, 0) }, orders });
  }));
  app.get('/orders/detail', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const id = String(req.query.id || ''), ref = db.collection('investments').doc(id), s = id ? await ref.get() : null;
    if (!s || !s.exists || s.data().userId !== m.uid) return fail(res, 404, 'NOT_FOUND', T('Order not found.'));
    await ctx.settleAllForUser(m.uid);
    const [fresh, prods, tx] = await Promise.all([ref.get(), getProducts(), db.collection('transactions').where('userId', '==', m.uid).where('investmentId', '==', id).where('type', '==', 'cashback').orderBy('createdAt', 'desc').limit(200).get()]);
    const prod = prods.find(p => p.key === fresh.data().tierKey);
    res.json({ status: 'success', order: orderView(id, fresh.data(), prod, Date.now()), payouts: tx.docs.map(d => { const r = d.data(); return { amount: r.amount, date: r.date, time: r.time, createdAt: tsMillis(r.createdAt) }; }) });
  }));

  // ───────────── notifications inbox ─────────────
  const _bcCache = new Map();
  async function broadcasts() {
    const k = currentRegionKey(), h = _bcCache.get(k);
    if (h && Date.now() - h.ts < 15000) return h.v;
    const v = await listBroadcastMessages(); _bcCache.set(k, { v, ts: Date.now() }); return v;
  }
  const notifArgs = (a) => (a || []).map(x => (isObj(x) && 'm' in x) ? fmtMoney(x.m) : x);
  async function inbox(uid) {
    const [bc, reads, mine] = await Promise.all([broadcasts(), db.collection('messageReads').where('userId', '==', uid).limit(500).get(), db.collection('notifications').where('userId', '==', uid).orderBy('createdAt', 'desc').limit(200).get()]);
    const rs = new Map(reads.docs.map(d => [d.data().messageId, d.data()]));
    const out = [];
    for (const b of bc) { const st = rs.get(b.id); if (st && st.hidden) continue; out.push({ id: 'b:' + b.id, kind: 'broadcast', category: 'announcement', title: b.title || '', body: b.body || '', date: b.date || '', time: b.time || '', createdAt: Number(b.createdAt) || 0, read: !!st }); }
    for (const d of mine.docs) { const n = d.data(); if (n.deleted) continue; out.push({ id: 'n:' + d.id.slice(uid.length + 1), kind: 'personal', category: n.category, title: T(n.title), body: T(n.body, ...notifArgs(n.args)), date: n.date, time: n.time, createdAt: n.createdAt, read: !!n.read }); }
    out.sort((a, b) => b.createdAt - a.createdAt);
    return out;
  }
  app.get('/notifications', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50)), all = await inbox(m.uid);
    res.json({ status: 'success', notifications: all.slice(0, limit), unread: all.filter(n => !n.read).length });
  }));
  app.get('/notifications/unread', wrap(async (req, res) => { const m = await member(req, res); if (!m) return; const un = (await inbox(m.uid)).filter(n => !n.read); res.json({ status: 'success', unread: un.length, latest: un.slice(0, 3).map(n => ({ id: n.id, category: n.category, title: n.title, body: String(n.body || '').slice(0, 160), createdAt: n.createdAt })) }); }));
  async function markNotif(uid, id, patch) {
    const sid = String(id || '');
    if (sid.startsWith('b:')) { const mid = sid.slice(2).slice(0, 120); if (!(await broadcasts()).some(b => b.id === mid)) return false; await db.collection('messageReads').doc(uid + '_' + mid).set(Object.assign({ userId: uid, messageId: mid, readAt: Date.now() }, patch.hidden ? { hidden: true } : {}), { merge: true }); return true; }
    if (sid.startsWith('n:')) { const ref = db.collection('notifications').doc(uid + ':' + sid.slice(2)), s = await ref.get(); if (!s.exists || s.data().userId !== uid) return false; await ref.update(patch.hidden ? { deleted: true, read: true } : { read: true }); return true; }
    return false;
  }
  app.get('/notifications/detail', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const id = String(req.query.id || ''), found = (await inbox(m.uid)).find(n => n.id === id);
    if (!found) return fail(res, 404, 'NOT_FOUND', T('Notification not found.'));
    await markNotif(m.uid, id, {}); found.read = true;
    res.json({ status: 'success', notification: found });
  }));
  app.post('/notifications/read', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    if (req.body.all === true) { for (const n of (await inbox(m.uid)).filter(n => !n.read)) await markNotif(m.uid, n.id, {}); }
    else if (!(await markNotif(m.uid, req.body.id, {}))) return fail(res, 404, 'NOT_FOUND', T('Notification not found.'));
    res.json({ status: 'success', unread: (await inbox(m.uid)).filter(n => !n.read).length });
  }));
  app.post('/notifications/delete', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    if (!(await markNotif(m.uid, req.body.id, { hidden: true }))) return fail(res, 404, 'NOT_FOUND', T('Notification not found.'));
    res.json({ status: 'success', unread: (await inbox(m.uid)).filter(n => !n.read).length });
  }));

  // ───────────── withdrawal PIN ─────────────
  const PIN_LOCK_MS = 15 * 60 * 1000, PIN_MAX_FAILS = 5;
  const weakPin = p => /^(\d)\1+$/.test(p);
  const pinState = u => { const lu = tsMillis(u.pinLockedUntil); return { set: !!u.transactionPinHash, locked: lu > Date.now(), lockedUntil: lu > Date.now() ? lu : null }; };
  // Checks a PIN for a withdrawal. Returns { ok:true } or { ok:false, code, message }. 5 wrong tries lock it for 15 minutes.
  async function checkWithdrawalPin(uid, pin, required = true) {
    return withLock('pin:' + uid, async () => {
      const ref = db.collection('users').doc(uid), snap = await ref.get();
      if (!snap.exists) return { ok: false, code: 'NOT_FOUND', message: T('Account not found') };
      const u = snap.data(), now = Date.now(), st = pinState(u);
      if (!u.transactionPinHash && !required) return { ok: true };
      if (!u.transactionPinHash) return { ok: false, code: 'PIN_NOT_SET', message: T('Set your withdrawal PIN first.') };
      if (st.locked) { const mins = Math.ceil((st.lockedUntil - now) / 60000); return { ok: false, code: 'LOCKED', message: T('Too many wrong PIN attempts. Try again in {0} minute(s).', mins), lockedUntil: st.lockedUntil }; }
      if (pin == null || pin === '') return { ok: false, code: 'PIN_REQUIRED', message: T('Enter your withdrawal PIN.') };
      if (!/^\d{4,6}$/.test(String(pin))) return { ok: false, code: 'WRONG_PIN', message: T('Incorrect PIN.') };
      if (!scryptVerify(String(pin), u.transactionPinHash)) {
        const fails = (Number(u.pinFailCount) || 0) + 1;
        if (fails >= PIN_MAX_FAILS) { const until = now + PIN_LOCK_MS; await ref.update({ pinFailCount: 0, pinLockedUntil: new Date(until) }); return { ok: false, code: 'LOCKED', message: T('Too many wrong PIN attempts. Try again in {0} minute(s).', PIN_LOCK_MS / 60000), lockedUntil: until }; }
        await ref.update({ pinFailCount: fails });
        return { ok: false, code: 'WRONG_PIN', message: T('Incorrect PIN.') };
      }
      if (u.pinFailCount) await ref.update({ pinFailCount: 0 });
      return { ok: true };
    });
  }
  app.get('/account/withdrawal-pin', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings();
    res.json(Object.assign({ status: 'success', required: sett.withdrawalPinRequired === true }, pinState(m.u)));
  }));
  app.post('/account/withdrawal-pin', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const pin = String(req.body.pin == null ? '' : req.body.pin);
    if (!/^\d{4}$/.test(pin)) return fail(res, 400, 'INVALID_PIN', T('The PIN must be 4 digits.'));
    if (weakPin(pin)) return fail(res, 400, 'WEAK_PIN', T('That PIN is too easy to guess. Do not use the same digit every time.'));
    if (m.u.transactionPinHash) {
      const chk = await checkWithdrawalPin(m.uid, req.body.oldPin);
      if (!chk.ok) return fail(res, 400, chk.code === 'PIN_REQUIRED' ? 'WRONG_PIN' : chk.code, chk.code === 'PIN_REQUIRED' ? T('Enter your current PIN.') : chk.message, chk.lockedUntil ? { lockedUntil: chk.lockedUntil } : undefined);
    }
    await withLock('pin:' + m.uid, () => m.ref.update({ transactionPinHash: scryptHash(pin), pinFailCount: 0, pinLockedUntil: null }));
    res.json({ status: 'success' });
  }));
  app.post('/account/withdrawal-pin/reset', wrap(async (req, res) => {
    const m = await member(req, res); if (!m) return;
    const sett = await getSettings();
    if (sett.otpVerificationEnabled === false) return fail(res, 503, 'OTP_DISABLED', T('Please contact Support to reset your PIN.'));
    const pin = String(req.body.pin == null ? '' : req.body.pin);
    if (!/^\d{4}$/.test(pin)) return fail(res, 400, 'INVALID_PIN', T('The PIN must be 4 digits.'));
    if (weakPin(pin)) return fail(res, 400, 'WEAK_PIN', T('That PIN is too easy to guess. Do not use the same digit every time.'));
    const ok = await ctx.consumeOtpTicket(String(req.body.ticket || ''), ctx.cleanPhone(m.u.phone || ''), 'pin');
    if (!ok) return fail(res, 400, 'OTP_REQUIRED', T('Please verify your phone number first.'));
    await withLock('pin:' + m.uid, () => m.ref.update({ transactionPinHash: scryptHash(pin), pinFailCount: 0, pinLockedUntil: null }));
    res.json({ status: 'success' });
  }));

  // ───────────── products: the new fields ─────────────
  const PRODUCT_STATUSES = ['active', 'sold_out', 'coming_soon'];
  const productStatus = p => PRODUCT_STATUSES.includes(p && p.status) ? p.status : (p && p.comingSoon === true ? 'coming_soon' : (p && p.active === false ? 'sold_out' : 'active'));
  // extra fields of the public product view (the old names stay: cycle, expectedReturn, dailyPayout)
  function productExtras(view, p, sett) {
    const perks = perksOf(p, sett), status = productStatus(p);
    return { durationDays: view.cycle, totalReturn: view.expectedReturn, dailyProfit: view.dailyPayout, cashback: perks.cashback, cashbackDelayMinutes: perks.cashbackDelayMinutes, inviteBonus: perks.inviteBonus, points: perks.points, featured: p.featured === true, status,
      isOpen: view.isOpen && status === 'active' };
  }
  // validates + normalizes the new product fields for /admin/products/save; returns { fields } or throws a user message
  // durationDays / totalReturn / dailyProfit are the new names of cycle / expectedReturn / (daily figure): fold them into the old fields
  function aliasProductInput(p) {
    const q = Object.assign({}, p), blank = v => v == null || v === '';
    if (blank(q.cycle) && !blank(q.durationDays)) q.cycle = q.durationDays;
    if (blank(q.expectedReturn) && !blank(q.totalReturn)) q.expectedReturn = q.totalReturn;
    if (blank(q.expectedReturn) && blank(q.multiplier) && !blank(q.dailyProfit) && !blank(q.cycle)) q.expectedReturn = Math.round(Number(q.dailyProfit) * Number(q.cycle));
    return q;
  }
  function productFieldsFromInput(p) {
    const out = {}, M = MAX_MONEY_AMOUNT;
    const n = (v, min, max, field) => { if (v == null || v === '') return null; return wholeIn(v, min, max, field); };
    const cb = n(p.cashback, 0, M, 'Cashback'); if (cb != null) out.cashback = cb;
    const cbd = n(p.cashbackDelayMinutes, 0, 525600, 'Cashback delay (minutes)'); if (cbd != null) out.cashbackDelayMinutes = cbd;
    const ib = n(p.inviteBonus, 0, M, 'Invite bonus'); if (ib != null) out.inviteBonus = ib;
    if (p.points === null || p.points === '') out.points = null; else { const pt = n(p.points, 0, 1e7, 'Points'); if (pt != null) out.points = pt; }
    if (p.featured !== undefined) out.featured = p.featured === true || p.featured === 'true';
    if (p.status !== undefined && p.status !== '') { if (!PRODUCT_STATUSES.includes(p.status)) bad('Status', 'must be active, sold_out or coming_soon'); out.status = p.status; out.comingSoon = p.status === 'coming_soon'; out.active = p.status !== 'sold_out'; }
    return out;
  }

  // ───────────── public settings extras ─────────────
  function publicExtras(sett) {
    const l = launchOf(sett), wc = cfgWheel(sett), pc = cfgPoints(sett);
    return { launchDate: l.launchDate, launchAt: l.launchAt, liveSince: String(sett.liveSinceText || ''), withdrawalPinRequired: sett.withdrawalPinRequired === true, pointsEnabled: pc.enabled, wheelEnabled: wc.enabled, wheelDrawTime: wc.drawTime, ui: cfgUi(sett) };
  }
  const privateKeys = Object.keys(FEATURE_KEYS);

  // ───────────── admin: configuration ─────────────
  const adminGate = (req, res, owner) => { if (!(owner ? verifyOwner(req) : verifyAdmin(req))) { fail(res, 401, 'UNAUTHORIZED', 'Unauthorized'); return false; } return true; };
  const oneRegion = (req, res) => { if (req.adminAllRegions) { fail(res, 400, 'CHOOSE_COUNTRY', "Choose Uganda or Côte d'Ivoire first: this belongs to one country."); return false; } return true; };
  const adminErr = (res, e) => { if (e && e.userMsg) return fail(res, 400, 'INVALID', e.userMsg); console.error('Admin features error:', e && e.stack || e); return fail(res, 500, 'SERVER_ERROR', 'Something went wrong'); };
  const adminWrap = (owner, writes, h) => async (req, res) => { try { if (!adminGate(req, res, owner)) return; if (writes && !oneRegion(req, res)) return; await h(req, res); } catch (e) { adminErr(res, e); } };
  async function saveSettingsKeys(keys) { await db.collection('settings').doc(ctx.settingsDocId(currentRegionKey())).set(keys, { merge: true }); dropSettingsCache(); }
  app.get('/admin/features/config', adminWrap(false, false, async (req, res) => {
    const sett = await getSettings(), l = launchOf(sett);
    const prods = (await getProducts()).map(p => ({ key: p.key, name: p.name, price: p.price }));
    res.json({ status: 'success', region: currentRegionKey(), currency: currentRegion().currency, timeZone: currentRegion().timeZone,
      points: cfgPoints(sett), wheel: Object.assign(cfgWheel(sett), { sections: sectionsOf(sett) }), vip: cfgVip(sett), salary: cfgSalary(sett), checkin: cfgCheckin(sett), ui: cfgUi(sett),
      launch: { launchDate: l.launchDate.slice(0, 19), liveSinceText: String(sett.liveSinceText || '') }, withdrawalPinRequired: sett.withdrawalPinRequired === true, products: prods,
      options: { tileKeys: TILE_KEYS, quickKeys: QUICK_KEYS, routeKeys: ROUTE_KEYS, bannerSlots: BANNER_SLOTS } });
  }));
  app.post('/admin/features/config', adminWrap(true, true, async (req, res) => {
    const section = String(req.body.section || ''), v = req.body.value;
    const map = { points: () => ({ pointsCfg: normPoints(v) }), vip: () => ({ vipCfg: normVip(v) }), salary: () => ({ salaryCfg: normSalary(v) }), checkin: () => ({ checkinCfg: normCheckin(v) }), ui: () => ({ uiCfg: normUi(v) }),
      launch: () => { const x = normLaunch(v); return { launchDate: x.launchDate, liveSinceText: x.liveSinceText }; },
      pin: () => ({ withdrawalPinRequired: boolOf(isObj(v) ? v.required : v) }),
      wheel: () => {
        const out = { wheelCfg: normWheel(v) };
        if (isObj(v) && Array.isArray(v.sections)) {
          const cfg = normalizeTurntableSlices(v.sections.map(s => ({ reward: s.amount != null ? s.amount : s.reward, weight: s.weight, type: s.type })));
          if (!cfg) bad('Wheel sections', 'need exactly 10 sections, each with an amount and a chance of 0 or more, and at least one chance above 0');
          out.turntableSlices = cfg;
        }
        return out;
      } };
    if (!map[section]) return fail(res, 400, 'INVALID', 'Unknown section.');
    await saveSettingsKeys(map[section]());
    logAdminAction(req, 'features_config_saved', { section });
    res.json({ status: 'success' });
  }));

  // admin: redeem catalogue
  app.get('/admin/redeem/list', adminWrap(false, false, async (req, res) => {
    const want = adminRegionFilter(req), snap = await db.collection('redeemItems').get();
    const items = snap.docs.filter(d => d.data().deleted !== true && (!want || rowRegion(d.data()) === want)).map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0) || a.pointsCost - b.pointsCost);
    res.json({ status: 'success', items });
  }));
  app.post('/admin/redeem/save', adminWrap(true, true, async (req, res) => {
    const b = req.body || {}, name = str(b.name, 80);
    if (!name) bad('Name', 'cannot be blank');
    const kind = b.kind === 'tokens' ? 'tokens' : 'cash';
    const item = { name, description: str(b.description, 300), image: typeof b.image === 'string' && /^(https:\/\/|data:image\/(png|jpe?g|webp);base64,)/.test(b.image) ? b.image.slice(0, 400000) : '', kind,
      pointsCost: wholeIn(b.pointsCost, 1, 1e9, 'Points cost'), cashReward: kind === 'cash' ? wholeIn(b.cashReward, 1, MAX_MONEY_AMOUNT, 'Cash reward') : 0, tokenReward: kind === 'tokens' ? wholeIn(b.tokenReward, 1, 50, 'Token reward') : 0,
      stock: b.stock === '' || b.stock == null ? null : wholeIn(b.stock, 0, 1e9, 'Stock'), perMemberLimit: wholeIn(b.perMemberLimit || 0, 0, 1000, 'Per-member limit'), order: wholeIn(b.order || 0, 0, 100000, 'Order'), active: b.active !== false && b.active !== 'false', deleted: false };
    const id = String(b.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || 'r' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    const ref = db.collection('redeemItems').doc(id), ex = await ref.get();
    if (ex.exists && rowRegion(ex.data()) !== currentRegionKey()) return fail(res, 400, 'INVALID', 'That reward belongs to the other country.');
    if (ex.exists) await ref.set(item, { merge: true }); else await ref.set(Object.assign({ regionKey: currentRegionKey(), createdAt: Date.now() }, item));
    logAdminAction(req, 'redeem_item_saved', { id, name });
    res.json({ status: 'success', id });
  }));
  app.post('/admin/redeem/delete', adminWrap(true, true, async (req, res) => {
    const id = String(req.body.id || ''), ref = db.collection('redeemItems').doc(id), s = await ref.get();
    if (!s.exists || rowRegion(s.data()) !== currentRegionKey()) return fail(res, 404, 'NOT_FOUND', 'Reward not found');
    await ref.update({ deleted: true, active: false });
    logAdminAction(req, 'redeem_item_deleted', { id });
    res.json({ status: 'success' });
  }));

  // admin: wheel token codes, grants, spin log
  app.post('/admin/wheel/codes/generate', adminWrap(true, true, async (req, res) => {
    const count = wholeIn(req.body.count, 1, 1000, 'Number of codes'), today = dayKey(Date.now());
    const validDate = String(req.body.validDate || today);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validDate) || !Number.isFinite(Date.parse(validDate + 'T00:00:00Z'))) bad('Valid date', 'must be a date like 2026-09-01');
    if (validDate < today) bad('Valid date', 'cannot be in the past');
    const batchId = 'b' + Date.now().toString(36), codes = [], s = stamp();
    while (codes.length < count) {
      const c = genCode();
      if (await db.collection('wheelCodes').doc(c).createIfAbsent({ code: c, validDate, status: 'unused', usedBy: null, usedAt: null, batchId, deleted: false, createdBy: (req.adminUser && req.adminUser.username) || 'owner', date: s.date, time: s.time, createdAt: Date.now() })) codes.push(fmtCode(c));
    }
    logAdminAction(req, 'wheel_codes_generated', { count, validDate, batchId });
    res.json({ status: 'success', batchId, validDate, count, codes });
  }));
  app.get('/admin/wheel/codes', adminWrap(false, false, async (req, res) => {
    const want = adminRegionFilter(req), snap = await db.collection('wheelCodes').get(), q = String(req.query.date || ''), st = String(req.query.status || '');
    let rows = snap.docs.map(d => d.data()).filter(c => c.deleted !== true && (!want || rowRegion(c) === want) && (!q || c.validDate === q) && (!st || c.status === st));
    rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const users = new Map();
    for (const c of rows.slice(0, 500)) if (c.usedBy && !users.has(c.usedBy)) { const u = await db.collection('users').doc(c.usedBy).get(); users.set(c.usedBy, u.exists ? (u.data().phone || '') : ''); }
    res.json({ status: 'success', total: rows.length, used: rows.filter(c => c.status === 'used').length, codes: rows.slice(0, 500).map(c => ({ code: fmtCode(c.code), validDate: c.validDate, status: c.status, usedBy: c.usedBy ? (users.get(c.usedBy) || c.usedBy) : null, usedAt: c.usedAt, batchId: c.batchId, regionKey: rowRegion(c), createdAt: c.createdAt })) });
  }));
  app.post('/admin/wheel/codes/delete', adminWrap(true, true, async (req, res) => {
    const b = req.body || {}; let n = 0;
    const snap = await db.collection('wheelCodes').get();
    for (const d of snap.docs) {
      const c = d.data();
      if (c.status !== 'unused' || c.deleted === true || rowRegion(c) !== currentRegionKey()) continue;
      if ((b.batchId && c.batchId === b.batchId) || (b.code && normCode(b.code) === c.code) || (b.validDate && c.validDate === b.validDate && b.all === true)) { if (await d.ref.updateIf({ status: 'unused' }, { deleted: true })) n++; }
    }
    logAdminAction(req, 'wheel_codes_deleted', { n });
    res.json({ status: 'success', deleted: n });
  }));
  app.post('/admin/wheel/grant-tokens', adminWrap(true, false, async (req, res) => {
    const userId = String(req.body.userId || ''), count = wholeIn(req.body.count, 1, 50, 'Tokens'), u = await db.collection('users').doc(userId).get();
    if (!u.exists) return fail(res, 404, 'NOT_FOUND', 'User not found');
    const batch = rnd();
    await withUserRegion(userId, async () => { for (let i = 0; i < count; i++) await grantToken(userId, 'admin:' + batch + ':' + i, 'admin', null); });
    logAdminAction(req, 'wheel_tokens_granted', { userId, count });
    res.json({ status: 'success', granted: count });
  }));
  app.get('/admin/wheel/spins', adminWrap(false, false, async (req, res) => {
    const want = adminRegionFilter(req), limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const snap = await db.collection('wheelSpins').orderBy('createdAt', 'desc').limit(2000).get();
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => (!want || rowRegion(r) === want) && (req.query.wins !== '1' || r.win)).slice(0, limit);
    const phones = new Map();
    for (const r of rows) if (!phones.has(r.userId)) { const u = await db.collection('users').doc(r.userId).get(); phones.set(r.userId, u.exists ? (u.data().phone || '') : ''); }
    res.json({ status: 'success', spins: rows.map(r => ({ id: r.id, userId: r.userId, phone: phones.get(r.userId), prize: r.prize, win: r.win, status: r.status, sectionIndex: r.sectionIndex, regionKey: rowRegion(r), date: r.date, time: r.time, createdAt: tsMillis(r.createdAt) })) });
  }));

  // admin: points adjustments, one member's feature data
  app.post('/admin/points/adjust', adminWrap(true, false, async (req, res) => {
    const userId = String(req.body.userId || ''), delta = Number(req.body.delta);
    if (!userId) return fail(res, 400, 'INVALID', 'userId required');
    if (!Number.isFinite(delta) || Math.floor(delta) !== delta || delta === 0 || Math.abs(delta) > 1e8) bad('Points', 'must be a whole number other than 0');
    const ref = db.collection('users').doc(userId), s = await ref.get();
    if (!s.exists) return fail(res, 404, 'NOT_FOUND', 'User not found');
    const key = 'padm:' + rnd();
    const ok = await withUserRegion(userId, () => withLock('bal:' + userId, () => ref.updateIf(delta < 0 ? { points: { $gte: -delta } } : {}, { points: inc(delta), creditedKeys: FieldValue.arrayUnion(key) })));
    if (!ok) return fail(res, 400, 'INSUFFICIENT_POINTS', 'The member does not have that many points.');
    await withUserRegion(userId, () => ptsRow(userId, key, delta, 'admin'));
    logAdminAction(req, 'points_adjusted', { userId, delta });
    res.json({ status: 'success' });
  }));
  app.post('/admin/user/clear-withdrawal-pin', adminWrap(true, false, async (req, res) => {
    const userId = String(req.body.userId || ''), ref = db.collection('users').doc(userId), s = await ref.get();
    if (!s.exists) return fail(res, 404, 'NOT_FOUND', 'User not found');
    await withLock('pin:' + userId, () => ref.update({ transactionPinHash: null, pinFailCount: 0, pinLockedUntil: null }));
    logAdminAction(req, 'user_pin_cleared', { userId });
    res.json({ status: 'success' });
  }));

  // admin: dashboard reports
  app.get('/admin/features/reports', adminWrap(false, false, async (req, res) => {
    const want = adminRegionFilter(req), sc = r => !want || rowRegion(r) === want;
    const [pl, bank, codes, claims, spins] = await Promise.all([db.collection('pointsLedger').get(), db.collection('wheelTokenBank').get(), db.collection('wheelCodes').get(), db.collection('salaryClaims').get(), db.collection('wheelSpins').get()]);
    let issued = 0, redeemed = 0, exchanged = 0;
    for (const d of pl.docs) { const r = d.data(); if (!sc(r)) continue; if (r.delta > 0) issued += r.delta; else if (r.type === 'exchange') exchanged += -r.delta; else if (r.type === 'redeem') redeemed += -r.delta; }
    const tok = { issued: 0, used: 0, bySource: {} };
    for (const d of bank.docs) { const r = d.data(); if (!sc(r)) continue; tok.issued++; if (r.used) tok.used++; tok.bySource[r.source] = (tok.bySource[r.source] || 0) + 1; }
    const cd = { generated: 0, used: 0 };
    for (const d of codes.docs) { const r = d.data(); if (!sc(r) || r.deleted === true) continue; cd.generated++; if (r.status === 'used') cd.used++; }
    const sal = { weekly: { count: 0, amount: 0 }, monthly: { count: 0, amount: 0 }, annual: { count: 0, amount: 0 } };
    for (const d of claims.docs) { const r = d.data(); if (!sc(r) || r.status !== 'done' || !sal[r.period]) continue; sal[r.period].count++; sal[r.period].amount += r.amount; }
    const wh = { spins: 0, wins: 0, cashPaid: 0, pointsPaid: 0 };
    for (const d of spins.docs) { const r = d.data(); if (!sc(r) || r.status !== 'done') continue; wh.spins++; if (r.win) { wh.wins++; if (r.prize.type === 'cash') wh.cashPaid += r.prize.amount; else wh.pointsPaid += r.prize.amount; } }
    res.json({ status: 'success', points: { issued, exchanged, redeemed }, tokens: tok, codes: cd, salary: sal, wheel: wh });
  }));

  // ───────────── recovery: finish what a crash left half done, pay delayed cashback ─────────────
  let _recRunning = false;
  async function reconcile() {
    if (_recRunning) return; _recRunning = true;
    const old = ms => Date.now() - ms;
    try {
      const pend = await db.collection('investments').where('postPending', '==', true).limit(100).get();
      for (const d of pend.docs) if (old(tsMillis(d.data().createdAt)) > 15000) await afterPurchase(d.id).catch(e => console.error('post-purchase recovery:', e.message));
      const due = await db.collection('investments').where('cashbackPaid', '==', false).limit(200).get();
      for (const d of due.docs) if (Date.now() >= Number(d.data().cashbackDueAt || 0)) await payProductCashback(d.id).catch(e => console.error('cashback:', e.message));
      const sp = await db.collection('wheelSpins').where('status', '==', 'pending').limit(100).get();
      for (const d of sp.docs) {
        const r = d.data(); if (old(tsMillis(r.createdAt)) < 30000) continue;
        const tok = await db.collection('wheelTokenBank').doc(r.tokenId).get();
        if (tok.exists && tok.data().used && tok.data().spinId === d.id) await finishSpin(d.id).catch(e => console.error('spin recovery:', e.message));
        else await d.ref.delete().catch(() => {}); // the token was never spent: nothing happened
      }
      const sl = await db.collection('salaryClaims').where('status', '==', 'pending').limit(100).get();
      for (const d of sl.docs) {
        const c = d.data(); if (old(tsMillis(c.createdAt)) < 60000) continue;
        const u = await db.collection('users').doc(c.userId).get();
        if (u.exists && (u.data().creditedKeys || []).includes(c.key)) await finishSalary(d.id).catch(e => console.error('salary recovery:', e.message));
        else await d.ref.delete().catch(() => {});
      }
      const ops = await db.collection('pointsOps').where('status', '==', 'pending').limit(100).get();
      for (const d of ops.docs) {
        const o = d.data(); if (old(o.createdAt) < 30000) continue;
        const u = await db.collection('users').doc(o.userId).get();
        if (u.exists && (u.data().creditedKeys || []).includes(o.key)) await inRowRegion(o, () => finishExchange(o.userId, d.id, o)).catch(e => console.error('exchange recovery:', e.message));
        else await d.ref.delete().catch(() => {});
      }
      const rc = await db.collection('redeemClaims').where('status', '==', 'pending').limit(100).get();
      for (const d of rc.docs) {
        const c = d.data(); if (old(c.createdAt) < 30000) continue;
        const u = await db.collection('users').doc(c.userId).get();
        if (u.exists && (u.data().creditedKeys || []).includes(c.key)) await inRowRegion(c, () => finishRedeem(c.userId, d.id, c)).catch(e => console.error('redeem recovery:', e.message));
        else await cancelRedeem(d.id, c);
      }
    } catch (e) { console.error('Feature reconcile error:', e.message); }
    finally { _recRunning = false; }
  }

  return { notify, accountExtras, afterPurchase, reconcile, checkWithdrawalPin, vipExtraPct, vipExtraWithdraw, checkinReward, checkinPoints, ptsRow, productStatus, productExtras, productFieldsFromInput, aliasProductInput,
    publicExtras, privateKeys, perksOf, cfgWheel, cfgPoints, T, DEFAULT_PRODUCT_STATUSES: PRODUCT_STATUSES };
};
