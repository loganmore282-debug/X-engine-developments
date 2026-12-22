'use strict';
// pawaTips: a betting-tips site with NO accounts. A visitor picks a category, pays once by mobile money (MarzPay) and every tip in it unlocks; a copy is texted (MarzSMS)
// to the number that paid. A tip's text is NEVER sent to a browser until the server has seen the payment succeed. Money paths run under withLock() (one process, one writer).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
try { const s = require(process.env.TIPS_SECRETS_FILE || '/srv/kicktips-secrets/secrets.local.js'); for (const k of Object.keys(s)) if (process.env[k] === undefined) process.env[k] = String(s[k]); } catch (_) {}
const express = require('express');
const { open, withLock } = require('./store');
const marz = require('./marzpay')();
const { e164, SUCCESS, FAILED, FAILED_MSG, userMsg, failMsg } = require('./marzpay');
const sms = require('./marzsms');
const PUSH = require('./push');

const PORT = Number(process.env.PORT) || 3013;
const ADMIN_KEY = String(process.env.ADMIN_KEY || '');
const ADMIN_PATH = String(process.env.ADMIN_PATH || '').replace(/[^A-Za-z0-9_-]/g, '');
const UG_OFFSET_MS = 3 * 3600 * 1000;
const store = open(process.env.TIPS_DATA_DIR || '/srv/kicktips-data', process.env.TIPS_BACKUP_DIR || '/srv/kicktips-backups');
const BAN_DIR = path.join(process.env.TIPS_DATA_DIR || '/srv/kicktips-data', 'banners'); fs.mkdirSync(BAN_DIR, { recursive: true, mode: 0o700 });
const LINK_DIR = path.join(process.env.TIPS_DATA_DIR || '/srv/kicktips-data', 'link'); fs.mkdirSync(LINK_DIR, { recursive: true, mode: 0o700 });
const NEWS_DIR = path.join(process.env.TIPS_DATA_DIR || '/srv/kicktips-data', 'news'); fs.mkdirSync(NEWS_DIR, { recursive: true, mode: 0o700 });
const C = { news: store.col('news'), ban: store.col('banners'), cat: store.col('categories'), game: store.col('games'), order: store.col('orders'), rec: store.col('recoveries'), push: store.col('push'), set: store.col('settings'), sms: store.col('smsLog'), block: store.col('blocks') };
const ORDER_TTL = Number(process.env.KT_ORDER_TTL_MS) || 15 * 60000, LATE_GAP = Number(process.env.KT_LATE_GAP_MS) || 30000, LATE_WINDOW = 6 * 3600000;   // a payment that never confirmed is still re-checked for 6 hours, in case the money moved late
const DEFAULTS = { smsDailyCap: 600, footerNotice: true, promoOn: false, promoText: '', promoCat: '', pushWon: true, liveEveryMin: 5, liveMode: 'failover', helpTelegram: '', helpWhatsapp: '', helpEmail: '', maintOn: false, maintTitle: '', maintText: '', maintAt: 0 };
const settings = () => Object.assign({}, DEFAULTS, C.set.get('main') || {});
// ---------- link preview: the title, text and banner WhatsApp / Telegram / Facebook show when the link is shared ----------
const LINK_TITLE = 'pawaTips', LINK_TEXT = 'Football tips every day. Free tips for everyone, VIP tips unlocked with mobile money.';
const htmlEsc = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const linkInfo = () => { const s = settings(); return { title: s.linkTitle || LINK_TITLE, text: s.linkText || LINK_TEXT, hasImage: !!s.linkImgExt, imgAt: Number(s.linkImgAt) || 0 }; };
const uuid = () => crypto.randomUUID();

// ---- days (Uganda time) ----
const ugDay = (off = 0) => new Date(Date.now() + UG_OFFSET_MS + off * 86400000).toISOString().slice(0, 10);
const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dayLabel = d => { const t = new Date(d + 'T00:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.getUTCDay()] + ' ' + t.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getUTCMonth()]; };
const dayShort = d => { const t = new Date(d + 'T00:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.getUTCDay()]; };

// ---- small limiter (per key, sliding window) ----
const hits = new Map();
function hit(key, max, ms) { const now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); if (a.length >= max) { hits.set(key, a); return false; } a.push(now); hits.set(key, a); return true; }
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) { const f = a.filter(t => now - t < 3600000); if (f.length) hits.set(k, f); else hits.delete(k); } }, 60000).unref();

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  if (/^\/(api|.*\/api)\//.test(req.path)) res.setHeader('Cache-Control', 'no-store');
  next();
});
const jsonSmall = express.json({ limit: '32kb' }), jsonBanner = express.json({ limit: '1.3mb' });
app.use((req, res, next) => ((req.method === 'POST' || req.method === 'PUT') && req.get('x-admin-key') && /\/api\/(banners|news|link)(\/[a-f0-9-]{36})?$/.test(req.path) ? jsonBanner : jsonSmall)(req, res, next));
const ip = req => req.ip || (req.socket && req.socket.remoteAddress) || '?';
const pub = (req, res, next) => hit('pub:' + ip(req), 900, 60000) ? next() : res.status(429).json({ error: 'Too many requests. Please slow down.' });
// Maintenance mode (admin switch): members get the maintenance screen and every member request answers 503, except the status check, the live stream and a payment status check.
// The admin panel is on its own path and keeps working, and the background sweeps keep settling payments and sending texts, so nothing already paid is lost.
const MAINT_TITLE = "pawaTips is getting a tune-up", MAINT_TEXT = "We'll be back very soon. Any payment you already made is safe, and your tips will still be texted to you.";
const maintInfo = () => { const s = settings(); return { on: !!s.maintOn, title: s.maintTitle || MAINT_TITLE, text: s.maintText || MAINT_TEXT, since: Number(s.maintAt) || 0 }; };
app.use('/api', (req, res, next) => {
  const m = maintInfo(); if (!m.on) return next();
  const p = req.path; if (p === '/status' || p === '/stream' || (req.method === 'GET' && /^\/order\/[^/]+$/.test(p))) return next();
  res.status(503).json({ maintenance: true, title: m.title, text: m.text, error: m.title });
});
app.get('/api/status', pub, (req, res) => { const m = maintInfo(); res.json({ maint: m.on, title: m.title, text: m.text }); });
const device = (req, res, next) => { const d = String(req.get('x-device') || ''); if (!/^[a-f0-9]{32}$/.test(d)) return res.status(400).json({ error: 'Missing device.' }); req.device = d; next(); };

// ---- games, totals, results ----
const gamesOf = (catId, day) => C.game.all().filter(g => g.categoryId === catId && g.day === day).sort((a, b) => ((a.pos == null ? 1e9 : a.pos) - (b.pos == null ? 1e9 : b.pos)) || (a.time + a.id).localeCompare(b.time + b.id)); // admin can hold-and-drag games into any order (pos); new games go last
const totalOdds = gs => gs.length ? Math.round(gs.filter(g => g.result !== 'void').reduce((p, g) => p * Number(g.odds), 1) * 100) / 100 : 0;
const tally = gs => { const won = gs.filter(g => g.result === 'won').length, lost = gs.filter(g => g.result === 'lost').length; return { won, lost, total: won + lost }; };
function rate7() { let won = 0, tot = 0; for (let i = 1; i <= 7; i++) { const set = new Set(C.cat.all().map(c => c.id)); for (const g of C.game.all()) if (g.day === ugDay(-i) && set.has(g.categoryId)) { if (g.result === 'won') { won++; tot++; } else if (g.result === 'lost') tot++; } } return tot >= 5 ? Math.round(won * 100 / tot) : null; }
const catPub = c => ({ id: c.id, name: c.name, icon: c.icon, hot: !!c.hot, vip: !c.free, free: !!c.free, price: c.free ? 0 : c.price });
// Blocked people (Users tab in admin): a blocked phone number and every device it used cannot buy, restore history, get texts or read paid tips.
const BLOCK_MSG = 'This number or device can no longer buy tips. If you think this is a mistake, contact us from the Help page.';
const blockedPhone = n => !!(n && C.block.get('p' + n)), blockedDev = d => !!(d && C.block.get('d' + d));
const paidOrder = (dev, catId, day) => { const o = C.order.all().find(o => o.status === 'paid' && o.categoryId === catId && o.day === day && o.devices.includes(dev)) || null; return o && (blockedPhone(o.phone) || blockedDev(dev)) ? null : o; };
// A score that is "in play" but has not been confirmed for a while is never shown as live: a game that finished while the server could not ask (daily allowance used, service down) would otherwise sit at "12'" for hours.
const PLAYING = new Set(['1H', '2H', 'ET', 'P', 'LIVE', 'HT', 'BT', 'SUSP', 'INT']);
const liveSeen = new Map();   // game id -> when the scores service last confirmed it
const liveState = { gapMs: 0, lastOk: 0, lastErr: '', lastErrAt: 0 };
const liveStale = g => {
  const l = g.live; if (!l || !PLAYING.has(l.s)) return false; const now = Date.now(), t = startMs(g);
  if (Number.isFinite(t) && now - t > 4 * 3600000) return true;   // no match lasts this long
  const limit = Number(process.env.KT_LIVE_STALE_MS) || Math.max(10 * 60000, liveState.gapMs * 1.5 + 120000), s = liveSeen.get(g.id);
  if (s != null) return now - s > limit;
  // not confirmed since the server started: judge by when the score last changed (a half-time break is the longest it can stay the same) and by how long ago the game began
  if (Number.isFinite(t) && now - t > 150 * 60000) return true;
  return g.liveAt != null && now - g.liveAt > 25 * 60000;
};
const publicGame = g => Object.assign({ id: g.id, time: g.time, league: g.league, match: g.home + ' vs ' + g.away }, g.live && !liveStale(g) ? { live: { s: g.live.s, m: g.live.m, h: g.live.h, a: g.live.a } } : {});
const fullGame = g => Object.assign(publicGame(g), { odds: Number(g.odds), tip: g.tip, result: g.result || 'pending', score: g.score || '' });

const bannerList = () => C.ban.all().sort((a, b) => a.createdAt - b.createdAt).map(b => ({ id: b.id, v: b.createdAt }));
app.get('/b/:id', (req, res) => {
  const b = /^[a-f0-9-]{36}$/.test(req.params.id) ? C.ban.get(req.params.id) : null; if (!b) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=86400'); res.type(b.mime); res.sendFile(path.join(BAN_DIR, b.id + '.' + b.ext));
});
// ---------- news (articles the owner posts: picture + text) ----------
const stripText = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const newsRow = n => ({ id: n.id, title: n.title, excerpt: n.body.replace(/\s+/g, ' ').slice(0, 150), img: n.ext ? n.updatedAt : 0, at: n.createdAt });
const newsSorted = () => C.news.all().sort((a, b) => b.createdAt - a.createdAt);
// A picture sent as a data: URL: only real JPG / PNG / WebP, within the size limit.
function readImage(dataUrl, maxKb) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'Choose a JPG, PNG or WebP picture.' };
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > maxKb * 1024) return { error: 'That picture is too big. Use one under ' + maxKb + ' KB.' };
  const hex = buf.slice(0, 12).toString('hex'), okMagic = m[1] === 'image/jpeg' ? hex.startsWith('ffd8ff') : m[1] === 'image/png' ? hex.startsWith('89504e47') : (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP');
  if (!okMagic) return { error: 'That file is not a real picture.' };
  return { buf, mime: m[1], ext: m[1] === 'image/jpeg' ? 'jpg' : m[1] === 'image/png' ? 'png' : 'webp' };
}
app.get('/n/:id', (req, res) => {
  const n = /^[a-f0-9-]{36}$/.test(req.params.id) ? C.news.get(req.params.id) : null; if (!n || !n.ext) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=86400'); res.type(n.mime); res.sendFile(path.join(NEWS_DIR, n.id + '.' + n.ext));
});
app.get('/api/news/unread', pub, (req, res) => {
  const since = Number(req.query.since) || 0, all = C.news.all(); let latest = 0, n = 0; for (const a of all) { if (a.createdAt > latest) latest = a.createdAt; if (a.createdAt > since) n++; }
  res.json({ count: Math.min(n, 99), latest });
});
app.get('/api/news', pub, (req, res) => res.json({ news: newsSorted().slice(0, 60).map(newsRow) }));
app.get('/api/news/:id', pub, (req, res) => {
  const n = /^[a-f0-9-]{36}$/.test(req.params.id) ? C.news.get(req.params.id) : null; if (!n) return res.status(404).json({ error: 'That article is not available.' });
  res.json({ article: Object.assign(newsRow(n), { body: n.body }) });
});
// ---------- push notifications (news and won tickets) ----------
// A member's phone subscribes (Help page or the top banner); the server then sends a short message with a title, text and, for news, the article picture.
const PUSH_LOCAL = process.env.KT_PUSH_ALLOW_LOCAL === '1';
const pushKey = PUSH.init(process.env.TIPS_DATA_DIR || '/srv/kicktips-data', process.env.PUSH_SUBJECT || 'mailto:noreply@pawatips.app').publicKey;
app.get('/api/push/key', pub, (req, res) => res.json({ key: pushKey }));
app.post('/api/push/subscribe', pub, device, (req, res) => {
  if (!hit('pushsub:' + ip(req), 30, 60000)) return res.status(429).json({ error: 'Too many tries. Please wait a minute.' });
  const s = PUSH.cleanSub((req.body || {}).subscription, PUSH_LOCAL); if (!s) return res.status(400).json({ error: 'This browser sent a notification address we cannot use.' });
  const id = PUSH.idOf(s.endpoint), old = C.push.get(id);
  if (!old && C.push.all().length >= 100000) return res.status(503).json({ error: 'Notifications are full right now.' });
  const mine = C.push.all().filter(x => x.device === req.device && x.id !== id).sort((a, b) => a.createdAt - b.createdAt); while (mine.length >= 2) C.push.del(mine.shift().id);   // one phone keeps at most 3 addresses
  C.push.set(id, { id, endpoint: s.endpoint, keys: s.keys, device: req.device, createdAt: old ? old.createdAt : Date.now(), updatedAt: Date.now() });
  res.json({ ok: true });
});
app.post('/api/push/unsubscribe', pub, device, (req, res) => {
  const ep = String((req.body || {}).endpoint || ''), x = C.push.get(PUSH.idOf(ep)); if (x && x.device === req.device) C.push.del(x.id);
  res.json({ ok: true });
});
// Sends to every subscription the filter allows, a few at a time; an address the push service says is gone is removed.
async function pushTo(filter, payload) {
  const subs = C.push.all().filter(filter), out = { sent: 0, gone: 0, failed: 0 };
  for (let i = 0; i < subs.length; i += 20) await Promise.all(subs.slice(i, i + 20).map(async s => {
    const r = await PUSH.send(s, payload);
    if (r === 'ok') { out.sent++; } else if (r === 'gone') { out.gone++; C.push.del(s.id); } else out.failed++;
  }));
  return out;
}
const oneLine = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s; };
const pushNews = n => pushTo(() => true, { kind: 'news', title: oneLine(n.title, 90), body: oneLine(n.body, 140), image: n.ext ? '/n/' + n.id + '?v=' + n.updatedAt : '', url: '/#/n/' + n.id, tag: 'news-' + n.id }).catch(e => console.error('push news: ' + e.message));
// A won ticket: once every game of the category and day has a result and more than half of them won (the same rule the History page uses), each phone that bought it gets one alert.
let scanT = null, scanning = false;
async function scanWins() {
  if (scanning || settings().pushWon === false) return; scanning = true;   // decided tickets are noted even when nobody is subscribed, so a phone that subscribes later is not sent old results
  try {
    const since = ugDay(-2), orders = C.order.all().filter(o => o.status === 'paid' && !o.wonPushAt && o.day >= since);
    for (const o of orders) {
      const gs = gamesOf(o.categoryId, o.day); if (!gs.length || gs.some(g => (g.result || 'pending') === 'pending')) continue;
      const t = tally(gs); if (!t.total || t.won * 2 <= t.total) { C.order.update(o.id, { wonPushAt: -1 }); continue; }   // decided, but not a win: nothing to send, and never look at it again
      const c = C.cat.get(o.categoryId); C.order.update(o.id, { wonPushAt: Date.now() });
      const devs = new Set(o.devices); await pushTo(s => devs.has(s.device), { kind: 'win', title: 'Your tips won!', body: (c ? c.name + ': ' : '') + t.won + ' of ' + t.total + ' tips won. Tap to see the results.', image: '', url: '/#/o/' + o.id, tag: 'win-' + o.id }).catch(() => {});
    }
  } finally { scanning = false; }
}
store.onChange(c => { if (c === 'games' || c === 'settings') { clearTimeout(scanT); scanT = setTimeout(() => scanWins().catch(e => console.error('wins: ' + e.message)), Number(process.env.KT_WIN_SCAN_MS) || 4000); } });
setInterval(() => scanWins().catch(() => {}), 10 * 60000).unref(); setTimeout(() => scanWins().catch(() => {}), 20000).unref();
// Help page contacts. The admin may type a link, a @name or a phone number; we keep one clean, safe address (or '' for "not shown").
function cleanTelegram(v) {
  v = String(v == null ? '' : v).trim(); if (!v) return '';
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/(.+)$/i.exec(v), rest = (m ? m[1] : v.replace(/^@/, '')).replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(rest) || /^\+[A-Za-z0-9_-]{6,40}$/.test(rest) || /^joinchat\/[A-Za-z0-9_-]{6,40}$/.test(rest)) return 'https://t.me/' + rest;
  return null;
}
function cleanWhatsapp(v) {
  v = String(v == null ? '' : v).trim(); if (!v) return '';
  let m = /^(?:https?:\/\/)?(?:www\.)?wa\.me\/(\+?\d{7,15})(?:[/?#].*)?$/i.exec(v); if (m) return 'https://wa.me/' + m[1].replace('+', '');
  m = /^(?:https?:\/\/)?(?:api\.)?whatsapp\.com\/send\/?\?(?:.*&)?phone=(\+?\d{7,15})(?:&.*)?$/i.exec(v); if (m) return 'https://wa.me/' + m[1].replace('+', '');
  m = /^(?:https?:\/\/)?chat\.whatsapp\.com\/([A-Za-z0-9]{10,40})\/?(?:[?#].*)?$/i.exec(v); if (m) return 'https://chat.whatsapp.com/' + m[1];
  m = /^(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]{10,60})\/?(?:[?#].*)?$/i.exec(v); if (m) return 'https://whatsapp.com/channel/' + m[1];
  if (/^\+?[\d\s()-]{7,20}$/.test(v)) { let d = v.replace(/\D/g, ''); if (/^0\d{9}$/.test(d)) d = '256' + d.slice(1); else if (/^7\d{8}$/.test(d)) d = '256' + d; if (/^\d{7,15}$/.test(d)) return 'https://wa.me/' + d; }
  return null;
}
function cleanEmail(v) { v = String(v == null ? '' : v).trim(); if (!v) return ''; return v.length <= 120 && /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(v) ? v : null; }
app.get('/api/help', pub, (req, res) => { const s = settings(); res.json({ help: { telegram: s.helpTelegram || '', whatsapp: s.helpWhatsapp || '', email: s.helpEmail || '' } }); });
// The green promo bar above the bottom bar: text plus an optional category it opens when tapped.
app.get('/api/promo', pub, (req, res) => { const s = settings(), c = s.promoCat ? C.cat.get(s.promoCat) : null; res.json({ promo: s.promoOn && s.promoText ? { text: s.promoText, cat: c ? c.id : '' } : null }); });
app.get('/api/home', pub, (req, res) => {
  const today = ugDay(), cats = C.cat.all().sort((a, b) => (a.order - b.order) || a.createdAt - b.createdAt);
  let tipsToday = 0, free = null, freeCount = 0;
  const list = cats.map(c => {
    const gs = gamesOf(c.id, today), ys = tally(gamesOf(c.id, ugDay(-1)));
    tipsToday += gs.length;
    if (c.free) { freeCount += gs.length; if (!free && gs.length) free = Object.assign({ category: c.name }, fullGame(gs[0])); }
    return Object.assign(catPub(c), { games: gs.length, totalOdds: totalOdds(gs), yesterday: ys.total ? { won: ys.won, total: ys.total } : null });
  });
  res.json({ banners: bannerList(), today, tipsToday, freeCount, categoryCount: list.filter(c => !c.free).length, rate7: rate7(), free, categories: list, footerNotice: settings().footerNotice !== false });
});
app.get('/api/free', pub, (req, res) => {
  const today = ugDay(), out = [], groups = [];
  for (const c of C.cat.all().filter(c => c.free)) { const gs = gamesOf(c.id, today); if (!gs.length) continue; for (const g of gs) out.push(Object.assign({ category: c.name }, fullGame(g))); groups.push({ category: catPub(c), games: gs.map(fullGame), totalOdds: totalOdds(gs) }); }
  const fcs = C.cat.all().filter(c => c.free);
  res.json({ today, games: out, groups, categories: fcs.map(catPub), single: fcs.length === 1 ? catView(fcs[0], req.query.day, null) : null });   // one free category: its whole page, so the tab needs one request, not two
});
const realDay = q => { const t = Date.parse(q + 'T00:00:00Z'); return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === q; };   // '2024-13-45' and '2020-02-30' are not days
// Every earlier day this category has games on (newest first, at most 30), so a member can read the whole record and not only yesterday's.
function pastDays(catId, today) { const by = new Map(); for (const g of C.game.all()) if (g.categoryId === catId && typeof g.day === 'string' && g.day < today) { if (!by.has(g.day)) by.set(g.day, []); by.get(g.day).push(g); } return [...by.keys()].sort().reverse().slice(0, 30).map(d => { const t = tally(by.get(d)); return { day: d, won: t.won, total: t.total }; }); }
// What a category page needs (one place, so the Free tips tab can get the same answer in a single request). dev: the member's device, or null (free categories only).
function catView(c, dayQ, dev) {
  const today = ugDay(), q = String(dayQ || ''), asked = /^\d{4}-\d\d-\d\d$/.test(q) && q < today && realDay(q) ? q : '';   // only a real earlier date is accepted
  const yest = q === 'yesterday' || !!asked, day = asked || (yest ? ugDay(-1) : today), gs = gamesOf(c.id, day), days = pastDays(c.id, today), yday = ugDay(-1);
  if (yest) { const t = tally(gs); return { category: catPub(c), day, games: gs.map(fullGame), summary: t, totalOdds: totalOdds(gs), days, yday }; }
  const po = dev ? paidOrder(dev, c.id, day) : null, unlocked = !!c.free || !!po;
  return { category: catPub(c), day, unlocked, totalOdds: totalOdds(gs), games: gs.map(g => unlocked ? fullGame(g) : publicGame(g)), code: unlocked ? (c.code || '') : null, link: unlocked ? (c.link || '') : null, phone: po ? po.phone : null, orderId: po ? po.id : null, hasCode: !!c.code, firstKickoff: gs.length ? gs[0].time : null, days, yday };
}
app.get('/api/category/:id', pub, device, (req, res) => {
  const c = C.cat.get(req.params.id); if (!c) return res.status(404).json({ error: 'Category not found.' });
  res.json(catView(c, req.query.day, req.device));
});

// ---- paying ----
const maskPhone = n => '0' + n.slice(0, 3) + ' ***' + n.slice(-3);
function smsText(o) {
  const c = C.cat.get(o.categoryId) || {}, gs = gamesOf(o.categoryId, o.day);
  const lines = gs.map((g, i) => (i + 1) + '. ' + g.home + ' v ' + g.away + ': ' + g.tip + ' @' + Number(g.odds).toFixed(2));
  return ('pawaTips ' + (c.name || '') + ' ' + dayLabel(o.day) + '\n' + lines.join('\n') + '\nTotal odds ' + totalOdds(gs).toFixed(2) + (c.code ? '\nbetPawa code ' + c.code : '') + (c.link ? '\n' + c.link : '')).replace(/[^\x20-\x7E\n]/g, '');
}
async function takeBudget() {
  return withLock('smsbudget', async () => { const day = ugDay(), cap = Math.max(0, Math.floor(Number(settings().smsDailyCap) || 0)), cur = C.sms.get(day) || { count: 0 }; if (!(cur.count < cap)) return false; C.sms.set(day, { count: cur.count + 1, day }); return true; });
}
async function giveBackBudget() { return withLock('smsbudget', async () => { const day = ugDay(), cur = C.sms.get(day); if (cur && cur.count > 0) C.sms.set(day, { count: cur.count - 1, day }); }); }
async function sendSms(phone, text) {
  if (!sms.ready()) throw new Error('MarzSMS is not set up');
  if (!(await takeBudget())) { const e = new Error('The daily text limit is reached'); e.capped = true; throw e; }
  try { return await sms.send(phone, text); } catch (e) { await giveBackBudget(); throw e; }
}
// Sends the order's tips once. The "claimed" mark is written before sending, so two callers can never both send; a failed send puts it back for a later retry.
async function deliverSms(id) {
  return withLock('sms:' + id, async () => {
    const o = C.order.get(id); if (!o || o.status !== 'paid' || o.smsSentAt || (o.smsTries || 0) >= 4 || blockedPhone(o.phone)) return;
    if (Date.now() - (o.smsLastTry || 0) < 45000 && o.smsTries) return;
    C.order.update(id, { smsTries: (o.smsTries || 0) + 1, smsLastTry: Date.now() });
    try { await sendSms(o.phone, smsText(o)); C.order.update(id, { smsSentAt: Date.now(), smsError: null }); }
    catch (e) { C.order.update(id, { smsError: String(e.message).slice(0, 120) }); }
  });
}
// Looks the payment up at MarzPay and settles it. Only a "success" that names this order's own reference and amount makes it paid; the lock makes it happen once.
async function checkOrder(id, fast) {
  return withLock('order:' + id, async () => {
    let o = C.order.get(id); const late = o && o.status === 'failed' && o.timedOut && Date.now() - o.createdAt < LATE_WINDOW;
    if (!o || (o.status !== 'pending' && !late)) return o;
    if (Date.now() - (o.checkedAt || 0) < 1500) return o;
    C.order.update(id, { checkedAt: Date.now() });
    const tx = await marz.getCollect(o.marzUuid || o.ref, { fast: !!fast });   // MarzPay's own transaction id (saved when the prompt was sent); our reference is only the fallback
    o = C.order.get(id); if (!o || (o.status !== 'pending' && !(o.status === 'failed' && o.timedOut))) return o;
    const st = String(tx.status || '').toLowerCase();
    if (SUCCESS.has(st)) {
      if ((tx.reference && tx.reference !== o.ref) || (tx.amount && Math.round(tx.amount) !== o.amount)) return C.order.update(id, { status: 'hold', holdWhy: 'reference or amount did not match' });
      const dup = C.order.all().find(x => x.id !== id && x.status === 'paid' && x.categoryId === o.categoryId && x.day === o.day && x.devices.some(d => o.devices.includes(d)));
      if (dup) return C.order.update(id, { status: 'hold', holdWhy: 'second payment for the same category and day: refund this one' });
      const today = ugDay(), patch = { status: 'paid', paidAt: Date.now() };
      if (o.day !== today && gamesOf(o.categoryId, today).length) patch.day = today;   // paid after Uganda midnight: the buyer gets today's tips, not yesterday's finished ones
      o = C.order.update(id, patch); deliverSms(id).catch(() => {}); return o;
    }
    if (o.status === 'failed') return o;                                   // a late check that found nothing new
    if (FAILED.has(st)) return C.order.update(id, { status: 'failed', message: failMsg(tx.message, o.phone) });
    if (Date.now() - o.createdAt > ORDER_TTL) return C.order.update(id, { status: 'failed', timedOut: true, message: FAILED_MSG });
    return o;
  });
}
const NO_FUNDS_RE = /insufficient|not enough|low balance|no funds|balance is too low|exceeds.*balance/i;
const orderOut = o => ({ id: o.id, status: o.status === 'hold' ? 'pending' : o.status, message: o.message || null, smsSent: !!o.smsSentAt });

app.post('/api/pay', pub, (req, res, next) => { const d = String((req.body || {}).device || ''); if (!/^[a-f0-9]{32}$/.test(d)) return res.status(400).json({ error: 'Missing device.' }); req.device = d; next(); }, async (req, res) => {
  try {
    if (!hit('pay:' + ip(req), 40, 60000) || !hit('payd:' + req.device, 6, 60000)) return res.status(429).json({ error: 'Too many tries. Please wait a minute.' });
    const b = req.body || {}, c = C.cat.get(String(b.categoryId || '')); if (!c || c.free || !(c.price > 0)) return res.status(400).json({ error: 'This category cannot be bought.' });
    const phone = e164(b.phone); if (!phone) return res.status(400).json({ error: 'Enter a valid MTN or Airtel number.' });
    const national = phone.slice(4), day = ugDay();
    if (blockedPhone(national) || blockedDev(req.device)) return res.status(403).json({ error: BLOCK_MSG });
    if (!gamesOf(c.id, day).length) return res.status(409).json({ error: 'No tips have been added to this category yet today.' });
    if (!marz.configured()) return res.status(503).json({ error: 'Payments are not available right now.' });
    const made = await withLock('pay:' + req.device + ':' + c.id, async () => {
      const mine = C.order.all().filter(o => o.categoryId === c.id && o.day === day && o.devices.includes(req.device));
      const paid = mine.find(o => o.status === 'paid'); if (paid) return { o: paid };
      const live = mine.find(o => o.status === 'pending' && Date.now() - o.createdAt < 4 * 60000 && o.phone === national); if (live) return { o: live };
      const recent = C.order.all().filter(o => o.phone === national && Date.now() - o.createdAt < 3600000).length; if (recent >= 6) return { err: 'Too many payment requests for this number. Please try again in an hour.' };
      const id = uuid(), o = C.order.set(id, { id, devices: [req.device], phone: national, categoryId: c.id, day, amount: c.price, status: 'pending', ref: uuid(), createdAt: Date.now() });
      return { o, fresh: true };
    });
    if (made.err) return res.status(429).json({ error: made.err });
    let o = made.o;
    if (made.fresh) {
      const r = await marz.collect({ amount: o.amount, phone, reference: o.ref, description: 'pawaTips ' + c.name, callbackUrl: noticeUrl(req) });
      if (r.status === 'success' || r.status === 'sandbox') { const t = (r.data && (r.data.transaction || r.data.collection || r.data)) || {}; if (t.uuid) { o = C.order.update(o.id, { marzUuid: String(t.uuid) }) || o; } }
      if (r.status === 'error' && !r.providerDown) { const fm = NO_FUNDS_RE.test(String(r.message || '')) ? failMsg(r.message, o.phone) : userMsg(r); C.order.update(o.id, { status: 'failed', message: fm }); return res.status(502).json({ error: fm }); }
    }
    res.json({ orderId: o.id, status: orderOut(o).status });
  } catch (e) { console.error('pay: ' + e.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});
// MarzPay tells us a payment finished. The notice itself is never trusted: it only makes us ask MarzPay's API about that order right away (checkOrder still needs a "success" naming
// this order's own reference and amount). A transaction id from a notice is adopted only if the API says it belongs to this order's reference.
const noticeUrl = req => { const host = String(req.get('host') || '').toLowerCase(); return /^[a-z0-9.-]+(:\d{1,5})?$/.test(host) ? req.protocol + '://' + host + '/api/marzpay/notify' : undefined; };
function noticeFields(body) {
  const b = body && typeof body === 'object' ? body : {}, tx = (b.data && b.data.transaction) || b.transaction || b.data || {};
  return { reference: String(b.reference || tx.reference || (b.data && b.data.reference) || '').slice(0, 80), uuid: String(tx.uuid || (b.data && b.data.uuid) || '').slice(0, 80) };
}
app.post('/api/marzpay/notify', async (req, res) => {
  res.status(200).json({ status: 'ok' });
  try {
    if (!hit('mzn:' + ip(req), 240, 60000)) return;
    const f = noticeFields(req.body); if (!/^[a-f0-9-]{36}$/.test(f.reference)) return;
    const o = C.order.all().find(x => x.ref === f.reference); if (!o) return;
    if (!o.marzUuid && /^[A-Za-z0-9-]{8,80}$/.test(f.uuid)) { const cand = await marz.getCollect(f.uuid); if (cand.reference && cand.reference === o.ref) C.order.update(o.id, { marzUuid: f.uuid }); }
    await checkOrder(o.id, false);
  } catch (e) { console.error('marzpay notice: ' + e.message); }
});
app.get('/api/order/:id', pub, device, async (req, res) => {
  let o = C.order.get(req.params.id); if (!o || !o.devices.includes(req.device)) return res.status(404).json({ error: 'Not found.' });
  if (o.status === 'pending') o = (await checkOrder(o.id, true)) || o;
  res.json(orderOut(o));
});
app.get('/api/order/:id/tips', pub, device, (req, res) => {
  const o = C.order.get(req.params.id); if (!o || !o.devices.includes(req.device) || o.status !== 'paid' || blockedPhone(o.phone) || blockedDev(req.device)) return res.status(404).json({ error: 'Not found.' });
  const c = C.cat.get(o.categoryId) || { id: o.categoryId, name: 'Category', icon: 'ball', price: 0 }, gs = gamesOf(o.categoryId, o.day);
  res.json({ orderId: o.id, category: catPub(c), day: o.day, games: gs.map(fullGame), summary: tally(gs), totalOdds: totalOdds(gs), code: c.code || '', link: c.link || '', phone: o.phone, smsSent: !!o.smsSentAt });
});
app.post('/api/order/:id/resend', pub, device, async (req, res) => {
  const o = C.order.get(req.params.id); if (!o || !o.devices.includes(req.device) || o.status !== 'paid' || blockedPhone(o.phone) || blockedDev(req.device)) return res.status(404).json({ error: 'Not found.' });
  if (!hit('resend:' + o.id, 3, 3600000) || !hit('resend1:' + o.id, 1, 60000)) return res.status(429).json({ error: 'Please wait a minute before asking again.' });
  try { await sendSms(o.phone, smsText(o)); C.order.update(o.id, { smsSentAt: Date.now(), smsError: null }); res.json({ ok: true }); } catch (e) { res.status(502).json({ error: e.capped ? 'Texts are paused for today.' : 'The text could not be sent.' }); }
});
app.get('/api/history', pub, device, (req, res) => {
  const out = blockedDev(req.device) ? [] : C.order.all().filter(o => o.devices.includes(req.device) && !blockedPhone(o.phone) && (o.status === 'paid' || o.status === 'pending')).sort((a, b) => b.createdAt - a.createdAt).slice(0, 60).map(o => {
    const c = C.cat.get(o.categoryId) || { name: 'Category', icon: 'ball' }, gs = gamesOf(o.categoryId, o.day), t = tally(gs);
    return { id: o.id, status: o.status === 'hold' ? 'pending' : o.status, category: catPub(Object.assign({ id: o.categoryId, price: 0 }, c)), categoryId: o.categoryId, day: o.day, createdAt: o.createdAt, amount: o.amount, bar: gs.map(g => g.result === 'won' ? 'w' : g.result === 'lost' ? 'l' : 'p'), won: t.won, decided: t.total, games: gs.length, slip: o.status === 'paid' ? gs.map(fullGame) : [], totalOdds: totalOdds(gs) };
  });
  res.json({ orders: out });
});
app.post('/api/recover/request', pub, async (req, res) => {
  res.json({ ok: true });                                   // the same answer for every number, so it can't be used to find out who has bought
  try {
    const phone = e164((req.body || {}).phone); if (!phone || !hit('rr:' + ip(req), 30, 3600000)) return; const n = phone.slice(4);
    if (blockedPhone(n) || !C.order.all().some(o => o.phone === n && o.status === 'paid')) return;
    await withLock('rec:' + n, async () => {
      const cur = C.rec.get(n) || {}, now = Date.now(), recent = (cur.sends || []).filter(t => now - t < 3600000);
      if (now - (cur.sentAt || 0) < 60000 || recent.length >= 4) return;
      const code = String(crypto.randomInt(0, 10000)).padStart(4, '0'), salt = crypto.randomBytes(8).toString('hex');
      C.rec.set(n, { hash: crypto.createHmac('sha256', ADMIN_KEY || 'kicktips').update(salt + ':' + code).digest('hex'), salt, expiresAt: now + 10 * 60000, tries: 0, sentAt: now, sends: recent.concat(now) });
      try { await sendSms(n, 'pawaTips code: ' + code + '. It works for 10 minutes. Do not share it.'); } catch (_) { C.rec.del(n); }
    });
  } catch (e) { console.error('recover: ' + e.message); }
});
app.post('/api/recover/confirm', pub, async (req, res) => {
  const b = req.body || {}, phone = e164(b.phone), dev = String(b.device || ''), code = String(b.code || '');
  if (!phone || !/^[a-f0-9]{32}$/.test(dev) || !/^\d{4}$/.test(code)) return res.status(400).json({ error: 'Enter the 4-digit code.' });
  if (!hit('rc:' + ip(req), 60, 900000)) return res.status(429).json({ error: 'Too many tries. Please wait a while.' });
  const n = phone.slice(4);
  if (blockedPhone(n) || blockedDev(dev)) return res.status(400).json({ error: 'That code is not right or has expired.' });
  const r = await withLock('rec:' + n, async () => {
    const cur = C.rec.get(n); if (!cur || Date.now() > cur.expiresAt || cur.tries >= 5) return false;
    const h = crypto.createHmac('sha256', ADMIN_KEY || 'kicktips').update(cur.salt + ':' + code).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(h), Buffer.from(cur.hash))) { C.rec.update(n, { tries: cur.tries + 1 }); return false; }
    C.rec.del(n); let k = 0;
    for (const o of C.order.all()) if (o.phone === n && o.status === 'paid' && !o.devices.includes(dev) && o.devices.length < 6) { C.order.update(o.id, { devices: o.devices.concat(dev) }); k++; }
    return { k };
  });
  if (!r) return res.status(400).json({ error: 'That code is not right or has expired.' });
  res.json({ ok: true, restored: r.k });
});

// ---- admin (hidden path + key) ----
const keyOk = req => { const k = String(req.get('x-admin-key') || ''); const a = Buffer.from(k), b = Buffer.from(ADMIN_KEY); return !!ADMIN_KEY && a.length === b.length && crypto.timingSafeEqual(a, b); };
const adm = express.Router();
adm.use((req, res, next) => {
  if (!hit('adm:' + ip(req), 300, 60000)) return res.status(429).json({ error: 'Too many requests.' });
  if (!keyOk(req)) { if (!hit('admbad:' + ip(req), 8, 60000)) return res.status(429).json({ error: 'Too many wrong keys.' }); return res.status(401).json({ error: 'Wrong key.' }); }
  next();
});
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const ICONS = ['ball', 'goal', 'star', 'cal'];
adm.get('/api/check', (req, res) => res.json({ ok: true }));
adm.get('/api/categories', (req, res) => { const today = ugDay(); res.json({ categories: C.cat.all().sort((a, b) => (a.order - b.order) || a.createdAt - b.createdAt).map(c => Object.assign({}, c, { games: gamesOf(c.id, today).length, totalOdds: totalOdds(gamesOf(c.id, today)), yesterday: (t => t.total ? { won: t.won, total: t.total } : null)(tally(gamesOf(c.id, ugDay(-1)))) })) }); });
function catFields(b, base) {
  const name = str(b.name, 30); if (!name) return { error: 'Give the category a name.' };
  const free = !!b.free, price = Math.round(Number(b.price) || 0); if (!free && !(price >= 500 && price <= 1000000)) return { error: 'The price must be between 500 and 1,000,000.' };
  const link = str(b.link, 200); if (link && !/^https?:\/\/[^\s<>"']+$/i.test(link)) return { error: 'The link must start with http:// or https://.' };
  const code = str(b.code, 24); if (code && !/^[A-Za-z0-9-]+$/.test(code)) return { error: 'The booking code can only have letters, numbers and dashes.' };
  return { v: Object.assign({}, base, { name, icon: ICONS.includes(b.icon) ? b.icon : (base.icon || 'ball'), price: free ? 0 : price, free, hot: !!b.hot, live: !!b.live, code, link }) };
}
adm.post('/api/categories', (req, res) => { const r = catFields(req.body || {}, { createdAt: Date.now(), order: C.cat.all().length }); if (r.error) return res.status(400).json({ error: r.error }); const id = uuid(); res.json({ category: C.cat.set(id, Object.assign(r.v, { id })) }); });
adm.put('/api/categories/:id', (req, res) => { const cur = C.cat.get(req.params.id); if (!cur) return res.status(404).json({ error: 'Not found.' }); const r = catFields(req.body || {}, cur); if (r.error) return res.status(400).json({ error: r.error }); res.json({ category: C.cat.set(cur.id, r.v) }); });
adm.delete('/api/categories/:id', (req, res) => { for (const g of C.game.all()) if (g.categoryId === req.params.id) C.game.del(g.id); res.json({ ok: C.cat.del(req.params.id) }); });
adm.get('/api/games', (req, res) => { const day = dayOf(String(req.query.day || '')), gs = gamesOf(String(req.query.categoryId || ''), day); res.json({ day, today: ugDay(), games: gs.map(g => g.live ? Object.assign({}, g, { liveAge: liveSeen.has(g.id) ? Math.round((Date.now() - liveSeen.get(g.id)) / 1000) : null, liveStale: liveStale(g) }) : g), totalOdds: totalOdds(gs) }); });
// A game's day: 'yesterday', 'today', 'tomorrow' or a real date YYYY-MM-DD (from 60 days ago to 30 days ahead). Anything else is today.
const realDate = d => { if (!/^\d{4}-\d\d-\d\d$/.test(d)) return false; const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d && d >= ugDay(-60) && d <= ugDay(30); };
const dayOf = v => v === 'yesterday' ? ugDay(-1) : v === 'tomorrow' ? ugDay(1) : realDate(String(v || '')) ? String(v) : ugDay();
// the date written on a game (b.date) wins, then the page's day; a date that is not real is an error, not today
function dayFrom(b, fb) { const d = String(b.date || '').trim(); if (!d) return { day: dayOf(fb) }; return realDate(d) ? { day: d } : { error: 'The date ' + d.slice(0, 12) + ' is not valid. Use a day from the last 60 days to the next 30.' }; }
function gameFields(b) {
  const home = str(b.home, 30), away = str(b.away, 30), tip = str(b.tip, 60), league = str(b.league, 40), time = str(b.time, 5), odds = Math.round(Number(b.odds) * 100) / 100;
  if (!home || !away || !tip) return { error: 'Home, away and the tip are needed.' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: 'The kick-off time must look like 20:00.' };
  if (!(odds >= 1.01 && odds <= 1000)) return { error: 'The odds must be between 1.01 and 1000.' };
  return { v: { home, away, tip, league, time, odds } };
}
adm.post('/api/games', (req, res) => {
  const b = req.body || {}, c = C.cat.get(String(b.categoryId || '')); if (!c) return res.status(404).json({ error: 'Category not found.' });
  const r = gameFields(b); if (r.error) return res.status(400).json({ error: r.error }); const dd = dayFrom(b, b.day); if (dd.error) return res.status(400).json({ error: dd.error }); const id = uuid(), day = dd.day;
  res.json({ game: C.game.set(id, Object.assign(r.v, { id, categoryId: c.id, day, result: 'pending', score: '', createdAt: Date.now() })) });
});
adm.put('/api/games/:id', (req, res) => { const cur = C.game.get(req.params.id); if (!cur) return res.status(404).json({ error: 'Not found.' }); const r = gameFields(req.body || {}); if (r.error) return res.status(400).json({ error: r.error }); const dd = req.body && req.body.date ? dayFrom(req.body, '') : { day: cur.day }; if (dd.error) return res.status(400).json({ error: dd.error }); const moved = r.v.home !== cur.home || r.v.away !== cur.away || r.v.time !== cur.time || dd.day !== cur.day; res.json({ game: C.game.set(cur.id, Object.assign({}, cur, r.v, { day: dd.day }, moved ? { fxDate: '', fxTime: '', fx2: null, fx2Name: '', fx3: null, fx3Name: '', } : {}, moved ? { fx: null, fxName: '', fxNo: false, fxTried: 0, fxTeamAt: 0, fxNote: '', live: null } : {}, r.v.tip !== cur.tip && cur.resultBy === 'auto' ? { result: 'pending', resultBy: '', score: '' } : {})) }); });
adm.post('/api/games/bulk', (req, res) => {
  const b = req.body || {}, c = C.cat.get(String(b.categoryId || '')); if (!c) return res.status(404).json({ error: 'Category not found.' });
  const list = Array.isArray(b.games) ? b.games : []; if (!list.length) return res.status(400).json({ error: 'There are no games to add.' }); if (list.length > 60) return res.status(400).json({ error: 'Add up to 60 games at a time.' });
  const rows = []; for (let i = 0; i < list.length; i++) { const r = gameFields(list[i] || {}); if (r.error) return res.status(400).json({ error: 'Game ' + (i + 1) + ': ' + r.error }); const dd = dayFrom(list[i] || {}, b.day); if (dd.error) return res.status(400).json({ error: 'Game ' + (i + 1) + ': ' + dd.error }); rows.push(Object.assign(r.v, { _day: dd.day })); }
  const now = Date.now();
  rows.forEach((v, i) => { const id = uuid(), day = v._day; delete v._day; C.game.set(id, Object.assign(v, { id, categoryId: c.id, day, result: 'pending', score: '', createdAt: now + i })); });
  res.json({ added: rows.length });
});
adm.post('/api/games/:id/result', (req, res) => { const b = req.body || {}; if (!['won', 'lost', 'void', 'pending'].includes(b.result)) return res.status(400).json({ error: 'Pick won, lost or void.' }); const g = C.game.update(req.params.id, { result: b.result, score: str(b.score, 10), resultBy: b.result === 'pending' ? '' : 'admin' }); if (!g) return res.status(404).json({ error: 'Not found.' }); res.json({ game: g }); });
// Hold-and-drag ordering from the admin: the browser sends the whole list of ids in the new order.
const idList = v => Array.isArray(v) && v.length <= 500 && v.every(x => typeof x === 'string' && x.length < 80) ? v : null;
adm.post('/api/reorder/categories', (req, res) => {
  const ids = idList((req.body || {}).ids); if (!ids) return res.status(400).json({ error: 'Bad list.' });
  const have = new Set(C.cat.all().map(c => c.id)); let n = 0; for (const id of ids) if (have.delete(id)) C.cat.update(id, { order: n++ });
  for (const id of have) C.cat.update(id, { order: n++ }); // anything the browser did not know about keeps going after
  res.json({ ok: true });
});
adm.post('/api/reorder/games', (req, res) => {
  const b = req.body || {}, ids = idList(b.ids); if (!ids) return res.status(400).json({ error: 'Bad list.' });
  const day = dayOf(String(b.day || '')), mine = gamesOf(String(b.categoryId || ''), day), have = new Set(mine.map(g => g.id)); let n = 0;
  for (const id of ids) if (have.delete(id)) C.game.update(id, { pos: n++ });
  for (const g of mine) if (have.has(g.id)) C.game.update(g.id, { pos: n++ });
  res.json({ ok: true });
});
adm.delete('/api/games/:id', (req, res) => res.json({ ok: C.game.del(req.params.id) }));
// ---- users (a "user" is a phone number: there are no accounts) ----
const NATL = v => { let d = String(v == null ? '' : v).replace(/\D/g, ''); if (d.startsWith('256') && d.length > 9) d = d.slice(3); if (d.length === 9) d = '0' + d; const e = e164(d); return e ? e.slice(4) : null; };   // the same MTN / Airtel check the payment uses
function userMap() {
  const by = new Map(), blank = n => ({ phone: n, orders: 0, paid: 0, spent: 0, first: 0, last: 0, devices: new Set() });
  for (const o of C.order.all()) { if (!o.phone) continue; let u = by.get(o.phone); if (!u) by.set(o.phone, u = blank(o.phone)); u.orders++; if (o.status === 'paid') { u.paid++; u.spent += Number(o.amount) || 0; } u.last = Math.max(u.last, o.createdAt || 0); u.first = u.first ? Math.min(u.first, o.createdAt || u.first) : (o.createdAt || 0); for (const d of o.devices || []) u.devices.add(d); }
  const blocks = new Map(); for (const b of C.block.all()) if (b.kind === 'phone') { blocks.set(b.value, b); if (!by.has(b.value)) by.set(b.value, Object.assign(blank(b.value), { last: b.at || 0, first: b.at || 0 })); }
  return { by, blocks };
}
const userOut = (u, blocks) => { const b = blocks.get(u.phone); return { phone: u.phone, orders: u.orders, paid: u.paid, spent: u.spent, first: u.first, last: u.last, devices: u.devices.size, blocked: !!b, note: b ? b.note || '' : '', blockedAt: b ? b.at : 0 }; };
adm.get('/api/users', (req, res) => {
  const { by, blocks } = userMap(), q = String(req.query.q || '').replace(/\D/g, '').replace(/^256(?=\d{9})/, '').replace(/^0/, ''), f = String(req.query.filter || 'all');
  let rows = [...by.values()]; const total = rows.length, paying = rows.filter(u => u.paid > 0).length;
  if (q) rows = rows.filter(u => u.phone.includes(q));
  if (f === 'blocked') rows = rows.filter(u => blocks.has(u.phone)); else if (f === 'paid') rows = rows.filter(u => u.paid > 0);
  rows.sort((a, b) => b.last - a.last);
  res.json({ total, paying, blocked: blocks.size, count: rows.length, exact: q.length === 9 ? NATL(q) : null, users: rows.slice(0, 60).map(u => userOut(u, blocks)) });
});
function userDetail(n) {
  const { by, blocks } = userMap(), u = by.get(n) || { phone: n, orders: 0, paid: 0, spent: 0, first: 0, last: 0, devices: new Set() };
  const orders = C.order.all().filter(o => o.phone === n).sort((a, b) => b.createdAt - a.createdAt).slice(0, 40).map(o => { const c = C.cat.get(o.categoryId) || {}; return { id: o.id, category: c.name || 'Category', day: o.day, amount: o.amount, status: o.status === 'hold' ? 'held' : o.status, createdAt: o.createdAt, smsSent: !!o.smsSentAt }; });
  return Object.assign(userOut(u, blocks), { orderList: orders });
}
adm.get('/api/users/:phone', (req, res) => { const n = NATL(req.params.phone); if (!n) return res.status(400).json({ error: 'That is not a valid Ugandan mobile number.' }); res.json({ user: userDetail(n) }); });
adm.post('/api/orders/:id/paid', async (req, res) => {
  const o = /^[a-f0-9-]{36}$/.test(req.params.id) ? C.order.get(req.params.id) : null; if (!o) return res.status(404).json({ error: 'That purchase was not found.' });
  if (o.status === 'paid') return res.json({ ok: true, already: true });
  const today = ugDay(), patch = { status: 'paid', paidAt: Date.now(), paidBy: 'admin', message: null };
  if (o.day !== today && gamesOf(o.categoryId, today).length) patch.day = today;
  C.order.update(o.id, patch); deliverSms(o.id).catch(() => {}); res.json({ ok: true });
});
adm.post('/api/users/:phone/block', (req, res) => {
  const n = NATL(req.params.phone); if (!n) return res.status(400).json({ error: 'That is not a valid Ugandan mobile number.' });
  const note = str((req.body || {}).note, 120), now = Date.now();
  C.block.set('p' + n, { id: 'p' + n, kind: 'phone', value: n, note, at: now });
  for (const o of C.order.all()) if (o.phone === n) for (const d of o.devices || []) if (/^[a-f0-9]{32}$/.test(d)) C.block.set('d' + d, { id: 'd' + d, kind: 'device', value: d, phone: n, at: now });
  res.json({ user: userDetail(n) });
});
adm.post('/api/users/:phone/unblock', (req, res) => {
  const n = NATL(req.params.phone); if (!n) return res.status(400).json({ error: 'That is not a valid Ugandan mobile number.' });
  C.block.del('p' + n); for (const b of C.block.all()) if (b.kind === 'device' && b.phone === n) C.block.del(b.id);
  res.json({ user: userDetail(n) });
});
adm.get('/api/sales', (req, res) => {
  const today = ugDay(), startMs = Date.parse(today + 'T00:00:00Z') - UG_OFFSET_MS, orders = C.order.all(), paidToday = orders.filter(o => o.status === 'paid' && o.paidAt >= startMs);
  const s = settings(), used = (C.sms.get(today) || { count: 0 }).count;
  res.json({ salesToday: paidToday.reduce((a, o) => a + o.amount, 0), categoriesBought: paidToday.length, textsUsed: used, textsCap: Math.max(0, Math.floor(Number(s.smsDailyCap) || 0)), rate7: rate7(), footerNotice: s.footerNotice !== false,
    latest: orders.sort((a, b) => b.createdAt - a.createdAt).slice(0, 8).map(o => ({ phone: maskPhone(o.phone), amount: o.amount, status: o.status === 'paid' ? 'paid' : o.status === 'failed' ? 'failed' : 'waiting', smsSent: !!o.smsSentAt })) });
});
adm.get('/api/banners', (req, res) => res.json({ banners: bannerList() }));
adm.post('/api/banners', (req, res) => {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
  if (!m) return res.status(400).json({ error: 'Choose a JPG, PNG or WebP picture.' });
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > 900 * 1024) return res.status(400).json({ error: 'That picture is too big. Use one under 900 KB.' });
  const hex = buf.slice(0, 12).toString('hex'), okMagic = m[1] === 'image/jpeg' ? hex.startsWith('ffd8ff') : m[1] === 'image/png' ? hex.startsWith('89504e47') : (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP');
  if (!okMagic) return res.status(400).json({ error: 'That file is not a real picture.' });
  if (C.ban.all().length >= 8) return res.status(400).json({ error: 'You can have up to 8 banners. Delete one first.' });
  const id = uuid(), ext = m[1] === 'image/jpeg' ? 'jpg' : m[1] === 'image/png' ? 'png' : 'webp';
  fs.writeFileSync(path.join(BAN_DIR, id + '.' + ext), buf, { mode: 0o600 }); C.ban.set(id, { id, mime: m[1], ext, createdAt: Date.now() });
  res.json({ banners: bannerList() });
});
adm.delete('/api/banners/:id', (req, res) => { const b = C.ban.get(req.params.id); if (b) { try { fs.unlinkSync(path.join(BAN_DIR, b.id + '.' + b.ext)); } catch (_) {} C.ban.del(b.id); } res.json({ banners: bannerList() }); });
const dropPic = n => { if (n && n.ext) { try { fs.unlinkSync(path.join(NEWS_DIR, n.id + '.' + n.ext)); } catch (_) {} } };
adm.get('/api/news', (req, res) => res.json({ news: newsSorted().map(n => Object.assign(newsRow(n), { body: n.body })) }));
function saveNews(req, res, old) {
  const b = req.body || {}, title = stripText(b.title, 120), body = stripText(b.body, 8000);
  if (!title) return res.status(400).json({ error: 'Write a title.' }); if (!body) return res.status(400).json({ error: 'Write the article text.' });
  let pic = null; if (b.image) { pic = readImage(b.image, 900); if (pic.error) return res.status(400).json({ error: pic.error }); }
  if (!old && C.news.all().length >= 300) return res.status(400).json({ error: 'You have 300 articles. Delete an old one first.' });
  const id = old ? old.id : uuid(), now = Date.now(); let ext = old ? old.ext : '', mime = old ? old.mime : '';
  if (pic) { dropPic(old); fs.writeFileSync(path.join(NEWS_DIR, id + '.' + pic.ext), pic.buf, { mode: 0o600 }); ext = pic.ext; mime = pic.mime; }
  else if (old && b.removeImage) { dropPic(old); ext = ''; mime = ''; }
  const row = C.news.set(id, { id, title, body, ext, mime, createdAt: old ? old.createdAt : now, updatedAt: now });
  if (!old && b.notify !== false) pushNews(row);   // a new article is pushed to everyone who turned notifications on (never an edit)
  res.json({ news: newsSorted().map(n => Object.assign(newsRow(n), { body: n.body })), id });
}
adm.post('/api/news', (req, res) => saveNews(req, res, null));
adm.put('/api/news/:id', (req, res) => { const n = C.news.get(req.params.id); if (!n) return res.status(404).json({ error: 'That article was not found.' }); saveNews(req, res, n); });
adm.delete('/api/news/:id', (req, res) => { const n = C.news.get(req.params.id); if (n) { dropPic(n); C.news.del(n.id); } res.json({ news: newsSorted().map(x => Object.assign(newsRow(x), { body: x.body })) }); });
adm.get('/api/settings', (req, res) => { const s = settings(); res.json({ link: linkInfo(), maint: { on: !!s.maintOn, title: s.maintTitle || '', text: s.maintText || '', since: Number(s.maintAt) || 0, defaultTitle: MAINT_TITLE, defaultText: MAINT_TEXT }, smsDailyCap: s.smsDailyCap, footerNotice: s.footerNotice !== false, promoOn: !!s.promoOn, promoText: s.promoText || '', promoCat: s.promoCat || '', helpTelegram: s.helpTelegram || '', helpWhatsapp: s.helpWhatsapp || '', helpEmail: s.helpEmail || '', pushWon: s.pushWon !== false, pushSubs: C.push.all().length, marzpay: marz.configured(), marzsms: sms.ready(), liveEveryMin: Number(s.liveEveryMin) || 5, liveMode: s.liveMode === 'share' ? 'share' : 'failover', live: { providers: PROV.map(p => ({ id: p.id, name: p.name, keySet: !!p.api, unlimited: !!p.unlimited, remaining: p.quota().remaining, limit: p.quota().limit, used: p.quota().used, lastOk: p.state.lastOk, lastErr: p.state.lastErr, lastErrAt: p.state.lastErrAt })), keySet: !!liveApi, used: quotaNow().used, remaining: quotaNow().remaining, limit: quotaNow().limit, lastOk: liveState.lastOk, lastErr: liveState.lastErr, lastErrAt: liveState.lastErrAt, everyMin: liveState.gapMs ? Math.round(liveState.gapMs / 60000) : null } }); });
adm.put('/api/maintenance', (req, res) => {
  const b = req.body || {}, clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n), cur = settings(), on = !!b.on;
  C.set.set('main', Object.assign({}, C.set.get('main') || {}, { maintOn: on, maintTitle: clean(b.title, 60), maintText: clean(b.text, 220), maintAt: on ? (cur.maintOn && Number(cur.maintAt) ? Number(cur.maintAt) : Date.now()) : 0 }));
  res.json({ ok: true, maint: maintInfo() });
});
adm.put('/api/settings', (req, res) => { const b = req.body || {}, cap = Math.round(Number(b.smsDailyCap)); if (!(cap >= 0 && cap <= 100000)) return res.status(400).json({ error: 'The daily text limit must be 0 or more.' }); const pt = String(b.promoText == null ? '' : b.promoText).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim(); if (pt.length > 120) return res.status(400).json({ error: 'The promo text can be up to 120 characters.' });
  const pc = typeof b.promoCat === 'string' && C.cat.get(b.promoCat) ? b.promoCat : '';
  const every = b.liveEveryMin == null ? (Number(settings().liveEveryMin) || 5) : Math.round(Number(b.liveEveryMin)); if (!(every >= 2 && every <= 15)) return res.status(400).json({ error: 'Check live scores every 2 to 15 minutes.' });
  const mode = b.liveMode === undefined ? (settings().liveMode === 'share' ? 'share' : 'failover') : b.liveMode; if (mode !== 'failover' && mode !== 'share') return res.status(400).json({ error: 'Choose how to use the two scores services.' });
  const cur = settings(), tg = b.helpTelegram === undefined ? cur.helpTelegram : cleanTelegram(b.helpTelegram), wa = b.helpWhatsapp === undefined ? cur.helpWhatsapp : cleanWhatsapp(b.helpWhatsapp), em = b.helpEmail === undefined ? cur.helpEmail : cleanEmail(b.helpEmail);
  if (tg === null) return res.status(400).json({ error: 'The Telegram link is not valid. Use a link like https://t.me/yourname, or @yourname.' });
  if (wa === null) return res.status(400).json({ error: 'The WhatsApp link is not valid. Use a phone number like 0772000111, or a link that starts with https://wa.me/.' });
  if (em === null) return res.status(400).json({ error: 'The email address is not valid.' });
  C.set.set('main', { smsDailyCap: cap, footerNotice: !!b.footerNotice, promoOn: !!b.promoOn && !!pt, promoText: pt, promoCat: pc, liveEveryMin: every, liveMode: mode, pushWon: b.pushWon === undefined ? cur.pushWon !== false : !!b.pushWon, helpTelegram: tg, helpWhatsapp: wa, helpEmail: em, maintOn: !!cur.maintOn, maintTitle: cur.maintTitle || '', maintText: cur.maintText || '', maintAt: Number(cur.maintAt) || 0, linkTitle: cur.linkTitle || '', linkText: cur.linkText || '', linkImgExt: cur.linkImgExt || '', linkImgMime: cur.linkImgMime || '', linkImgAt: Number(cur.linkImgAt) || 0 }); res.json({ ok: true, helpTelegram: tg, helpWhatsapp: wa, helpEmail: em }); });
adm.put('/api/link', (req, res) => {
  const b = req.body || {}, cur = settings(), clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const title = clean(b.title, 70), text = clean(b.text, 200); let ext = cur.linkImgExt || '', mime = cur.linkImgMime || '', at = Number(cur.linkImgAt) || 0;
  if (b.image) {
    const pic = readImage(b.image, 400); if (pic.error) return res.status(400).json({ error: pic.error });
    for (const e of ['jpg', 'png', 'webp']) { try { fs.unlinkSync(path.join(LINK_DIR, 'preview.' + e)); } catch (_) {} }
    fs.writeFileSync(path.join(LINK_DIR, 'preview.' + pic.ext), pic.buf, { mode: 0o600 }); ext = pic.ext; mime = pic.mime; at = Date.now();
  } else if (b.removeImage) { for (const e of ['jpg', 'png', 'webp']) { try { fs.unlinkSync(path.join(LINK_DIR, 'preview.' + e)); } catch (_) {} } ext = ''; mime = ''; at = 0; }
  C.set.set('main', Object.assign({}, C.set.get('main') || {}, { linkTitle: title, linkText: text, linkImgExt: ext, linkImgMime: mime, linkImgAt: at }));
  res.json({ ok: true, link: linkInfo() });
});
if (ADMIN_PATH) {
  app.use('/' + ADMIN_PATH + '/api', (req, res, next) => { req.url = '/api' + req.url; adm(req, res, next); });
  app.get('/' + ADMIN_PATH + '/', (req, res) => res.sendFile(path.join(__dirname, 'adminui', 'admin.html')));
  app.get('/' + ADMIN_PATH, (req, res) => res.redirect('/' + ADMIN_PATH + '/'));
  app.use('/' + ADMIN_PATH, express.static(path.join(__dirname, 'adminui'), { index: false, setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));
}
const PUB = path.join(__dirname, 'public');
app.use(express.static(PUB, { index: false, maxAge: 0, setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));
app.get('/link-image', (req, res) => {
  const s = settings(); if (!s.linkImgExt || !/^(jpg|png|webp)$/.test(s.linkImgExt)) return res.status(404).end();
  const f = path.join(LINK_DIR, 'preview.' + s.linkImgExt); if (!fs.existsSync(f)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=300'); res.type(s.linkImgMime || 'image/jpeg'); res.sendFile(f);
});
let _indexRaw = null, _indexAt = 0;
function indexPage(req) {
  const f = path.join(PUB, 'index.html'), st = fs.statSync(f);
  if (!_indexRaw || st.mtimeMs !== _indexAt) { _indexRaw = fs.readFileSync(f, 'utf8'); _indexAt = st.mtimeMs; }
  const host = String(req.get('host') || '').toLowerCase(), okHost = /^[a-z0-9.-]+(:\d{1,5})?$/.test(host) ? host : '';
  const L = linkInfo(), base = okHost ? req.protocol + '://' + okHost : '', img = L.hasImage && base ? base + '/link-image?v=' + L.imgAt : '';
  const tags = ['<title>' + htmlEsc(L.title) + '</title>', '<meta name="description" content="' + htmlEsc(L.text) + '">', '<meta property="og:type" content="website">', '<meta property="og:site_name" content="' + htmlEsc(LINK_TITLE) + '">',
    '<meta property="og:title" content="' + htmlEsc(L.title) + '">', '<meta property="og:description" content="' + htmlEsc(L.text) + '">'];
  if (base) tags.push('<meta property="og:url" content="' + htmlEsc(base + '/') + '">');
  if (img) tags.push('<meta property="og:image" content="' + htmlEsc(img) + '">', '<meta name="twitter:image" content="' + htmlEsc(img) + '">');
  tags.push('<meta name="twitter:card" content="' + (img ? 'summary_large_image' : 'summary') + '">', '<meta name="twitter:title" content="' + htmlEsc(L.title) + '">', '<meta name="twitter:description" content="' + htmlEsc(L.text) + '">');
  return _indexRaw.replace('<title>pawaTips</title>', tags.join(''));
}
const sendIndex = (req, res, code) => { try { res.status(code || 200).set('Cache-Control', 'no-cache').type('html').send(indexPage(req)); } catch (_) { res.status(code || 200).sendFile(path.join(PUB, 'index.html')); } };
app.get('/', (req, res) => sendIndex(req, res));
app.get('/health', (req, res) => res.json({ ok: true }));
// Live updates (Server-Sent Events). Only the NAME of what changed is sent (never any data), so every phone and the admin then re-read what each is allowed to see.
const streams = new Set(), streamIp = new Map(); let streamPending = new Set(), streamTimer = null;
const STREAM_TOPICS = new Set(['news', 'banners', 'categories', 'games', 'orders', 'settings', 'blocks']);
store.onChange(c => {
  if (!STREAM_TOPICS.has(c)) return; streamPending.add(c);
  if (!streamTimer) streamTimer = setTimeout(() => {
    streamTimer = null; const t = [...streamPending]; streamPending = new Set(); const line = 'data: ' + JSON.stringify({ t }) + '\n\n';
    for (const r of streams) { try { r.write(line); } catch (_) {} }
  }, 250);
});
app.get('/api/stream', (req, res) => {
  const k = ip(req), n = streamIp.get(k) || 0; if (n >= 8 || streams.size >= 3000) return res.status(429).end();
  streamIp.set(k, n + 1);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n'); streams.add(res);
  const beat = setInterval(() => { try { res.write(': ' + Date.now() + '\n\n'); } catch (_) {} }, 15000);
  req.on('close', () => { clearInterval(beat); streams.delete(res); const m = (streamIp.get(k) || 1) - 1; if (m <= 0) streamIp.delete(k); else streamIp.set(k, m); });
});
app.use((req, res) => { if (/^\/(api|.*\/api)\//.test(req.path)) return res.status(404).json({ error: 'Not found.' }); sendIndex(req, res, 404); });
app.use((err, req, res, next) => { if (err && (err.status === 400 || err.statusCode === 400) && err.type !== 'entity.parse.failed' && err.type !== 'entity.too.large') return res.status(400).json({ error: 'Bad request.' }); if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'That is too big. Use a smaller picture.' }); if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Bad request.' }); console.error(err && err.message); res.status(500).json({ error: 'Something went wrong.' }); });

// ---------- live scores (API-Football) ----------
// The server reads each match's score and status from API-Football for the categories that have "Live scores" switched on. Members never call it, so they never use the daily allowance.
const LIVE = require('./apifootball');
const LIVE_RESERVE = 8;   // calls kept back for settling games that are over
const quota = { day: '', used: 0, remaining: null, limit: null };
function quotaNow() { if (quota.day !== ugDay()) { quota.day = ugDay(); quota.used = 0; quota.remaining = null; } const limit = quota.limit || 100; return { used: quota.used, remaining: quota.remaining != null ? quota.remaining : Math.max(0, limit - quota.used), limit }; }
const liveApi = process.env.API_FOOTBALL_KEY ? LIVE.client({ key: process.env.API_FOOTBALL_KEY, base: process.env.API_FOOTBALL_BASE, onQuota: q => { quota.remaining = q.remaining; if (q.limit) quota.limit = q.limit; } }) : null;
// The BACKUP service (Highlightly). It has its own daily allowance and its own match ids (a game's id there is kept as fx2).
const HL = require('./highlightly');
const hlQuota = { day: '', used: 0, remaining: null, limit: 100 };
function hlQuotaNow() { if (hlQuota.day !== ugDay()) { hlQuota.day = ugDay(); hlQuota.used = 0; hlQuota.remaining = null; } return { used: hlQuota.used, remaining: hlQuota.remaining != null ? hlQuota.remaining : Math.max(0, hlQuota.limit - hlQuota.used), limit: hlQuota.limit }; }
const hlApi = process.env.HIGHLIGHTLY_KEY ? HL.client({ key: process.env.HIGHLIGHTLY_KEY, base: process.env.HIGHLIGHTLY_BASE, onCall: () => { hlQuotaNow(); hlQuota.used++; if (hlQuota.remaining != null) hlQuota.remaining = Math.max(0, hlQuota.remaining - 1); }, onQuota: q => { hlQuota.remaining = q.remaining; if (q.limit) hlQuota.limit = q.limit; } }) : null;
const hlState = { lastOk: 0, lastErr: '', lastErrAt: 0 };
// The THIRD service (football-data.org): no daily allowance (10 requests a minute), so it is never counted in the daily budget; its match ids are kept as fx3.
const FD = require('./footballdata');
const fdQuota = { day: '', used: 0 };
function fdQuotaNow() { if (fdQuota.day !== ugDay()) { fdQuota.day = ugDay(); fdQuota.used = 0; } return { used: fdQuota.used, remaining: null, limit: null }; }
const fdApi = process.env.FOOTBALLDATA_KEY ? FD.client({ key: process.env.FOOTBALLDATA_KEY, base: process.env.FOOTBALLDATA_BASE, onCall: () => { fdQuotaNow(); fdQuota.used++; } }) : null;
const fdState = { lastOk: 0, lastErr: '', lastErrAt: 0 };
const liveCall = async fn => { quotaNow(); quota.used++; if (quota.remaining != null) quota.remaining = Math.max(0, quota.remaining - 1); return fn(); };
const liveDay = g => g.fxDate || g.day;   // the date the live-score service knows the match on (normally the game's own day; the day before or after when it was found there)
const startMs = g => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(liveDay(g) || ''), t = /^(\d\d):(\d\d)$/.exec((g.fxDate && g.fxTime) || g.time || ''); return m && t ? Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]) - UG_OFFSET_MS : NaN; };
const dayFixtures = new Map();   // date -> { at, list }: every match on that day (one request, kept for 3 hours)
async function fixturesOn(date, maxAgeMs) {
  const c = dayFixtures.get(date); if (c && Date.now() - c.at < (maxAgeMs == null ? 3 * 3600000 : maxAgeMs)) return c.list;
  const list = await liveCall(() => liveApi.fixturesByDate(date)); dayFixtures.set(date, { at: Date.now(), list }); return list;
}
// Not on the day's list: ask the service for the match by its teams. The service replies with the real date, so nothing is guessed from the day the game was put on.
// 2 requests per team name (kept for hours), at most 4 games per round, each game once every 3 hours, and only while the daily allowance has plenty left.
const teamIds = new Map(), teamNext = new Map();
async function nextOfTeam(name) {
  const k = LIVE.norm(name), now = Date.now(); if (!k) return [];
  let id = teamIds.get(k); if (id === undefined || (id === 0 && now - (teamIds.get(k + '#at') || 0) > 6 * 3600000)) { const ts = await liveCall(() => liveApi.teamsByName(name)); let best = null, bs = 0; for (const t of ts) { const s = LIVE.teamScore(name, t.name); if (s > bs) { best = t; bs = s; } } id = best && bs >= 0.74 ? best.id : 0; teamIds.set(k, id); teamIds.set(k + '#at', now); }
  if (!id) return [];
  const c = teamNext.get(id); if (c && now - c.at < 3 * 3600000) return c.list;
  const list = await liveCall(() => liveApi.nextByTeam(id, 6)); teamNext.set(id, { at: now, list }); return list;
}
async function findByTeams(g) {
  for (const name of [g.home, g.away]) {
    const hit = LIVE.pairMatch(g, await nextOfTeam(name)); if (hit) return hit;
  }
  return null;
}
const liveSnap = f => ({ s: f.s, m: f.m, h: f.h, a: f.a });
let lastLinkTry = 0, lastPoll = 0, liveBusy = false;
const PROV = [{ id: 'apifootball', name: 'API-Football', api: liveApi, quota: quotaNow, state: liveState, get: day => liveCall(() => liveApi.fixturesByDate(day)) }, { id: 'highlightly', name: 'Highlightly', api: hlApi, quota: hlQuotaNow, state: hlState, idKey: 'fx2', get: day => hlApi.fixturesByDate(day) }, { id: 'footballdata', name: 'football-data.org', api: fdApi, quota: fdQuotaNow, state: fdState, idKey: 'fx3', unlimited: true, get: day => fdApi.fixturesByDate(day) }];
async function liveTick() {
  if ((!liveApi && !hlApi && !fdApi) || liveBusy) return; liveBusy = true;
  try {
    const cats = new Set(C.cat.all().filter(c => c.live).map(c => c.id)); if (!cats.size) return;
    for (const g of C.game.all()) if (cats.has(g.categoryId) && g.live && (LIVE.FINAL.has(g.live.s) || LIVE.DEAD.has(g.live.s)) && !g.score && (g.result || 'pending') === 'pending') liveApply(g.id, g.live);   // no request needed
    const now = Date.now(), notDone = g => cats.has(g.categoryId) && !(g.live && (LIVE.FINAL.has(g.live.s) || LIVE.DEAD.has(g.live.s))), games = C.game.all().filter(g => notDone(g) && now > startMs(g) - 3 * 3600000 && now < startMs(g) + 4 * 3600000);
    // finding the match needs only the day's list (one request per day, shared by every game), so it starts as soon as the game exists; scores are read from 3 hours before kick-off
    const linkable = C.game.all().filter(g => notDone(g) && now > startMs(g) - 30 * 3600000 && now < startMs(g) + 4 * 3600000);
    // 1. find the match for games that are not linked yet (one request per day, then none for hours)
    const unlinked = linkable.filter(g => !g.fx && !g.fxNo && now - (g.fxTried || 0) > 10 * 60000);
    const q0 = quotaNow(), enough = !!liveApi && q0.remaining > LIVE_RESERVE + 4;
    // each waiting game says why it is still unlinked, so the admin chip never just sits at "Looking for the match..." with no reason
    const note = (g, t) => { if (g.fxNote !== t) C.game.update(g.id, { fxNote: t }); };
    if (liveApi && unlinked.length && !enough) for (const g of unlinked) note(g, 'Waiting: only ' + q0.remaining + ' of ' + q0.limit + ' live-score requests are left today.');
    if (unlinked.length && enough && now - lastLinkTry > 20000) {
      lastLinkTry = now; let teamBudget = 4;
      for (const date of [...new Set(unlinked.map(g => g.day))]) {
        let list; try { list = await fixturesOn(date); } catch (e) { console.error('live list: ' + e.message); for (const g of unlinked) if (g.day === date) C.game.update(g.id, { fxTried: now, fxNote: 'The scores service said: ' + String(e.message || 'no answer').slice(0, 200) }); continue; }
        for (const g of unlinked) if (g.day === date) {
          let r = LIVE.candidates(g, list), found = '', ft = '', tried = [date], viaTeams = false;
          // not on that date's list: ask for the match by its teams; the service gives the real date (at most 4 games a round, each game once every 3 hours)
          if (!r.auto && teamBudget > 0 && now - (g.fxTeamAt || 0) > 3 * 3600000 && quotaNow().remaining > LIVE_RESERVE + 20) {
            teamBudget--; let hit = null, refused = '';
            try { hit = await findByTeams(g); } catch (e) { refused = String(e.message || 'no answer').slice(0, 160); }
            C.game.update(g.id, { fxTeamAt: now });
            if (hit) { r = { auto: hit }; viaTeams = true; found = hit.date !== g.day ? hit.date : ''; ft = found ? hit.time : ''; }
            else if (refused) {   // the plan may not allow searching by team: fall back to the neighbouring dates' lists
              for (const d2 of [dayAdd(date, -1), dayAdd(date, 1)]) { let l2; try { l2 = await fixturesOn(d2); } catch (_) { continue; } tried.push(d2); const r2 = LIVE.candidates(g, l2); if (r2.auto) { r = r2; found = d2; ft = r2.auto.time; break; } }
              if (!r.auto) note(g, 'No match found for ' + g.home + ' - ' + g.away + '. Searching by team said: ' + refused);
            }
          }
          if (r.auto) C.game.update(g.id, { fx: r.auto.id, fxName: r.auto.home + ' vs ' + r.auto.away, fxDate: found, fxTime: ft, fxTried: now, fxNote: '', live: liveSnap(r.auto) });
          else C.game.update(g.id, { fxTried: now, fxNote: g.fxNote && /Searching by team said/.test(g.fxNote) ? g.fxNote : 'No match found among the ' + list.length + ' games listed for ' + dayLabel(date) + (tried.length > 1 ? ' (also asked ' + tried.slice(1).map(dayLabel).join(' and ') + ')' : '') + ', nor by its teams (tried again every 3 hours).' });
          if (r.auto) liveApply(g.id, r.auto);
        }
      }
    }
    // 2. read the score of linked games that are on now (or about to start)
    const due = games.filter(g => (g.fx || ((hlApi || fdApi) && !g.fxNo)) && now > startMs(g) - 10 * 60000), overdue = due.some(g => now > startMs(g) + 110 * 60000);
    const provs = PROV.filter(p => p.api), capped = provs.filter(p => !p.unlimited), q = { remaining: capped.length ? capped.reduce((n, p) => n + p.quota().remaining, 0) : Infinity }, want = Math.max(2, Math.min(15, Number(settings().liveEveryMin) || 5)) * 60000;
    // The daily allowance (100 on the free plan) must last until it resets at 00:00 UTC (03:00 Uganda): spread what is left over the half-hours that still have a match on, never faster than the admin's setting and never slower than every 20 minutes.
    let every = want;
    if (Number.isFinite(q.remaining)) {
      const spare = q.remaining - LIVE_RESERVE * capped.length, resetAt = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
      let slots = 0; for (let t = now; t < resetAt; t += 1800000) if (C.game.all().some(g => notDone(g) && t >= startMs(g) - 10 * 60000 && t <= startMs(g) + 150 * 60000)) slots++;
      every = spare > 0 ? Math.max(want, Math.min(20 * 60000, Math.ceil(Math.max(1, slots * 0.5) * 3600000 / spare))) : 10 * 60000;
    }
    liveState.gapMs = every;
    if (!due.length || now - lastPoll < (process.env.KT_LIVE_EVERY_MS ? Number(process.env.KT_LIVE_EVERY_MS) : every)) return;
    if (q.remaining <= LIVE_RESERVE * capped.length && !overdue) return;
    // One request per day returns EVERY match of that day with its current status, minute and score. (Asking for matches by id is refused on the free plan: "Free plans do not have access to the Ids parameter".)
    // Which service to ask: "failover" = the main one, and the backup only when the main one has no allowance left or fails; "share" = the one with the most unused allowance first, so both are used evenly.
    const share = settings().liveMode === 'share'; let order = provs.filter(p => p.unlimited || p.quota().remaining > LIVE_RESERVE || overdue);
    const unused = p => p.unlimited ? -1 : p.quota().remaining / p.quota().limit;   // football-data.org has no daily cap but covers only top leagues and answers late, so when sharing it stays the last in line; the capped services share evenly
    if (share && order.length > 1) order.sort((x, y) => unused(y) - unused(x));
    lastPoll = now;
    for (const day of [...new Set(due.map(liveDay))]) {
      for (const p of order) {   // the first service that answers is used; a failure moves on to the next
        let rows; try { rows = await p.get(day); } catch (e) { console.error('live scores (' + p.id + '): ' + e.message); p.state.lastErr = String(e.message || 'no answer').slice(0, 200); p.state.lastErrAt = Date.now(); continue; }
        p.state.lastOk = Date.now(); p.state.lastErr = '';
        if (p.id === 'apifootball') { dayFixtures.set(day, { at: Date.now(), list: rows }); const by = new Map(rows.map(f => [f.id, f])); for (const g of due) if (liveDay(g) === day && g.fx) { const f = by.get(g.fx); if (f) liveApply(g.id, f); } }
        else {   // a backup has its own ids: match each game by team names and kick-off once, then follow it by that id (fx2 = Highlightly, fx3 = football-data.org)
          const by = new Map(rows.map(f => [f.id, f])), k = p.idKey;
          for (const g of due) if (liveDay(g) === day) {
            let f = g[k] && by.get(g[k]);
            if (!f) { const r = LIVE.candidates(g, rows); if (r.auto) { f = r.auto; C.game.update(g.id, { [k]: f.id, [k + 'Name']: f.home + ' vs ' + f.away }); } }
            if (f) liveApply(g.id, f);
          }
        }
        break;
      }
    }
  } catch (e) { console.error('live: ' + e.message); } finally { liveBusy = false; }
}
function liveApply(id, f) {
  const g = C.game.get(id); if (!g) return; const patch = {}, snap = liveSnap(f), was = g.live || {}; liveSeen.set(id, Date.now());   // every score the service gives (matching, linking or polling) counts as just confirmed
  if (was.s !== snap.s || was.m !== snap.m || was.h !== snap.h || was.a !== snap.a) { patch.live = snap; patch.liveAt = Date.now(); }
  if (LIVE.FINAL.has(f.s) && Number.isInteger(f.h) && Number.isInteger(f.a)) {
    const score = f.h + '-' + f.a; if (g.score !== score && (g.resultBy !== 'admin' || !g.score)) patch.score = score;
    if ((g.result || 'pending') === 'pending') { const r = LIVE.tipResult(g.tip, g.home, g.away, f.h, f.a); if (r) { patch.result = r; patch.resultBy = 'auto'; } }
  } else if (LIVE.DEAD.has(f.s) && (g.result || 'pending') === 'pending') { patch.result = 'void'; patch.resultBy = 'auto'; }
  if (Object.keys(patch).length) C.game.update(id, patch);
}
const liveTimer = setInterval(liveTick, Number(process.env.KT_LIVE_TICK_MS) || 30000); liveTimer.unref();
// Admin: the best-fitting matches for a game, so a wrong or missing match can be fixed by hand.
adm.get('/api/live/candidates', async (req, res) => {
  if (!liveApi) return res.status(400).json({ error: 'The live-score key is not set on the server yet.' });
  const g = C.game.get(String(req.query.gameId || '')); if (!g) return res.status(404).json({ error: 'Game not found.' });
  try { const list = await fixturesOn(g.day, 20 * 60000), r = LIVE.candidates(g, list, String(req.query.q || '').slice(0, 40)); res.json({ matches: r.list.map(f => ({ id: f.id, time: f.time, league: f.league, home: f.home, away: f.away, s: f.s, h: f.h, a: f.a })), auto: r.auto ? r.auto.id : null }); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
adm.post('/api/games/:id/link', async (req, res) => {
  const g = C.game.get(req.params.id); if (!g) return res.status(404).json({ error: 'Not found.' }); const b = req.body || {};
  if (b.none) return res.json({ game: C.game.update(g.id, { fx: null, fxName: '', fxDate: '', fxTime: '', fx2: null, fx2Name: '', fx3: null, fx3Name: '', fxNo: true, live: null }) });
  if (b.fixtureId == null) return res.json({ game: C.game.update(g.id, { fx: null, fxName: '', fxDate: '', fxTime: '', fx2: null, fx2Name: '', fx3: null, fx3Name: '', fxNo: false, fxTried: 0, fxTeamAt: 0, fxNote: '', live: null }) });   // forget the link and look for it again
  const id = Math.round(Number(b.fixtureId)); if (!(id > 0 && id < 1e10)) return res.status(400).json({ error: 'Bad match.' });
  let f = null, fd = ''; for (const d of [g.day, dayAdd(g.day, -1), dayAdd(g.day, 1)]) { f = ((dayFixtures.get(d) || {}).list || []).find(x => x.id === id); if (f) { fd = d === g.day ? '' : d; break; } }
  const out = C.game.update(g.id, { fx: id, fxName: f ? f.home + ' vs ' + f.away : '', fxDate: fd, fxTime: fd && f ? f.time : '', fxNo: false, live: f ? liveSnap(f) : null });
  if (f) liveApply(g.id, f);   // a match that is already over is graded now
  res.json({ game: C.game.get(g.id) || out });
  setImmediate(() => { lastPoll = 0; liveTick(); });
});
// Admin: one real request to see that the key works and what the plan allows.
adm.post('/api/live/test', async (req, res) => {
  if (req.body && req.body.provider === 'highlightly') {
    if (!hlApi) return res.json({ ok: false, error: 'No backup key yet. On the server run: bash /srv/kicktips-src/deploy/set-secret.sh HIGHLIGHTLY_KEY' });
    try { const list = await hlApi.fixturesByDate(ugDay()), q = hlQuotaNow(); hlState.lastOk = Date.now(); hlState.lastErr = ''; res.json({ ok: true, matches: list.length, remaining: q.remaining, limit: q.limit, plan: hlApi.plan(), shape: hlApi.sample().slice(0, 40), sample: list[0] ? { match: list[0].home + ' vs ' + list[0].away, league: list[0].league, time: list[0].time, status: list[0].s, minute: list[0].m, score: list[0].h + '-' + list[0].a } : null }); }
    catch (e) { hlState.lastErr = String(e.message || '').slice(0, 200); hlState.lastErrAt = Date.now(); res.json({ ok: false, error: e.message }); }
    return;
  }
  if (req.body && req.body.provider === 'footballdata') {
    if (!fdApi) return res.json({ ok: false, error: 'No key yet. On the server run: bash /srv/kicktips-src/deploy/set-secret.sh FOOTBALLDATA_KEY' });
    try { const list = await fdApi.fixturesByDate(ugDay()); fdState.lastOk = Date.now(); fdState.lastErr = ''; res.json({ ok: true, matches: list.length, unlimited: true, competitions: fdApi.competitions(), perMinuteLeft: fdApi.perMinuteLeft(), shape: fdApi.sample().slice(0, 40), sample: list[0] ? { match: list[0].home + ' vs ' + list[0].away, league: list[0].league, time: list[0].time, status: list[0].s, minute: list[0].m, score: list[0].h + '-' + list[0].a } : null }); }
    catch (e) { fdState.lastErr = String(e.message || '').slice(0, 200); fdState.lastErrAt = Date.now(); res.json({ ok: false, error: e.message }); }
    return;
  }
  if (!liveApi) return res.json({ ok: false, error: 'No key yet. On the server run: bash /srv/kicktips-src/deploy/set-secret.sh API_FOOTBALL_KEY' });
  try { const list = await fixturesOn(ugDay(), 0), q = quotaNow(); res.json({ ok: true, matches: list.length, remaining: q.remaining, limit: q.limit }); }
  catch (e) { res.json({ ok: false, error: e.message }); }
});

// A payment is also checked in the background, so it still settles (and the text still goes out) if the visitor closes the page.
// A bug in one request must never take the whole site down: log it and keep serving.
process.on('unhandledRejection', e => console.error('unhandled: ' + (e && e.message))); process.on('uncaughtException', e => console.error('uncaught: ' + (e && e.message)));
const recon = setInterval(async () => {
  try {
    for (const o of C.order.all()) {
      if (o.status === 'pending' || o.status === 'hold') { if (o.status === 'pending' && (Date.now() - o.createdAt < 120000 || Date.now() - (o.checkedAt || 0) > 15000)) await checkOrder(o.id, false); }
      else if (o.status === 'failed' && o.timedOut && Date.now() - o.createdAt < LATE_WINDOW && Date.now() - (o.checkedAt || 0) > LATE_GAP) await checkOrder(o.id, false);
      else if (o.status === 'paid' && !o.smsSentAt && (o.smsTries || 0) < 4) await deliverSms(o.id);
    }
  } catch (e) { console.error('reconcile: ' + e.message); }
}, 5000); recon.unref();
const server = app.listen(PORT, () => console.log('pawaTips listening on ' + PORT));
const stop = () => { try { server.close(); store.close(); } catch (_) {} process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
