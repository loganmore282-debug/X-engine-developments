'use strict';
// LOCAL VPN: WireGuard (UDP) VPN with an admin panel and an app login. Members never get an account on the website; the Android app signs in, sends its OWN public key and gets a tunnel config back.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
let secrets = {}; try { secrets = require(process.env.VPN_SECRETS || '/srv/ugvpn-secrets/secrets.local.js'); } catch (_) {}
const ENV = k => process.env[k] || secrets[k] || '';
const express = require('express');
const keys = require('./lib/keys'), ipnet = require('./lib/ipnet'), geo = require('./lib/geo'), fw = require('./lib/firewall'), wg = require('./lib/wg'), store = require('./lib/store');

const PORT = +process.env.PORT || 3014, IFACE = process.env.VPN_IFACE || 'wg0';
const SUBNET = '10.66.0.0/22', SRV_IP = '10.66.0.1';
const ADMIN_KEY = ENV('ADMIN_KEY'), ADMIN_PATH = ENV('ADMIN_PATH') || 'admin';
const DAY = 86400000, MIN = 60000;
const st = store.open(process.env.VPN_DATA_DIR || '/srv/ugvpn-data', process.env.VPN_BACKUP_DIR || '/srv/ugvpn-backups');
const D = st.data;
D.settings = Object.assign({ appName: 'LOCAL VPN', endpoint: ENV('VPN_ENDPOINT'), port: 51820, dns: ['1.1.1.1', '8.8.8.8'], mtu: 1280, ugOnly: true, allow: [], notice: '' }, D.settings);
const S = D.settings;
const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// ---------- passwords and tokens
function hashPw(pw) { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); }
function checkPw(pw, h) { const [s, x] = String(h || '').split(':'); if (!s || !x) return false; try { return eq(crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 32).toString('hex'), x); } catch (_) { return false; } }
const PW_CHARS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genPw = () => Array.from(crypto.randomBytes(10), b => PW_CHARS[b % PW_CHARS.length]).join('');

// ---------- users
const active = u => !u.paused && u.expiresAt > now();
const statusOf = u => u.paused ? 'paused' : (u.expiresAt > now() ? 'active' : 'expired');
function allocIp() {
  const used = new Set(); for (const u of D.users) for (const d of u.devices) used.add(d.ip);
  const base = ipnet.parseCidr(SUBNET).base;
  for (let i = 2; i < 1022; i++) { const ip = ipnet.toIp(base + i); if (!used.has(ip)) return ip; }
  throw new Error('The VPN is full (no free tunnel addresses).');
}
const findUser = id => D.users.find(u => u.id === id);
const findName = n => D.users.find(u => u.name.toLowerCase() === String(n).toLowerCase());

// ---------- keep the real WireGuard peers equal to the list of active users
let syncing = Promise.resolve(), lastSyncErr = '';
function sync() {
  syncing = syncing.then(async () => {
    try {
      const have = new Map((await wg.dump(IFACE)).map(p => [p.pub, p]));
      const want = new Map(); for (const u of D.users) if (active(u)) for (const d of u.devices) want.set(d.pub, d);
      for (const pub of have.keys()) if (!want.has(pub)) await wg.removePeer(IFACE, pub);
      for (const [pub, d] of want) {
        const h = have.get(pub);
        if (!h || !String(h.allowed).split(',').map(x => x.trim()).includes(d.ip + '/32')) await wg.addPeer(IFACE, pub, d.ip, d.psk);
      }
      lastSyncErr = '';
    } catch (e) { lastSyncErr = e.message; console.error('sync:', e.message); }
  });
  return syncing;
}
async function applyFirewall() {
  try {
    const text = fw.ruleset({ iface: IFACE, port: S.port, subnet: SUBNET, ugOnly: ugActive(), ranges: D.geo.ranges, allow: S.allow });
    await wg.applyNft(text, RULES_FILE); fwErr = '';   // the file is also what wg-quick loads after a reboot, so Uganda-only is back before this server starts
  }
  catch (e) { fwErr = e.message; console.error('firewall:', e.message); }
}
let fwErr = '';
const RULES_FILE = process.env.VPN_RULES_FILE || path.join(process.env.VPN_DATA_DIR || '/srv/ugvpn-data', 'rules.nft');
// Uganda-only is only enforced once the Uganda list is really loaded (an empty list would lock everybody out)
const ugActive = () => !!S.ugOnly && D.geo.ranges.length >= 20;

// ---------- express
const app = express();
app.disable('x-powered-by'); if (ENV('TRUST_PROXY')) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" });
  next();
});
app.use(express.json({ limit: '20kb' }));
app.use((e, req, res, next) => { if (e) return res.status(400).json({ error: 'Bad request' }); next(); });

// simple in-memory rate limiter: key -> list of times
const hits = new Map();
function limited(key, max, ms) { const t = now(), a = (hits.get(key) || []).filter(x => t - x < ms); a.push(t); hits.set(key, a); return a.length > max; }
setInterval(() => { const t = now(); for (const [k, a] of hits) if (!a.some(x => t - x < 3600000)) hits.delete(k); }, 10 * MIN).unref();
const fails = new Map(); // username -> {n, until}

app.get('/health', (req, res) => res.json({ ok: true }));

// ===== admin
function adminAuth(req, res, next) {
  if (!ADMIN_KEY) return res.status(503).json({ error: 'Admin key not set on the server.' });
  if (limited('ak:' + req.ip, 8, MIN)) return res.status(429).json({ error: 'Too many tries. Wait a minute.' });
  const k = req.get('x-admin-key') || '';
  if (!eq(k, ADMIN_KEY)) return res.status(401).json({ error: 'Wrong admin key' });
  hits.delete('ak:' + req.ip); next();
}
const A = express.Router(); A.use(adminAuth);
app.use('/api/admin', A);

function pubUser(u, stats) {
  const devs = u.devices.map(d => { const s = stats.get(d.pub); return { id: d.id, name: d.name, ip: d.ip, addedAt: d.addedAt, handshake: s ? s.handshake : 0, rx: s ? s.rx : 0, tx: s ? s.tx : 0 }; });
  const hs = Math.max(0, ...devs.map(d => d.handshake));
  return { id: u.id, name: u.name, note: u.note, status: statusOf(u), expiresAt: u.expiresAt, createdAt: u.createdAt, paused: u.paused, deviceLimit: u.deviceLimit,
    devices: devs, online: hs > 0 && now() - hs < 3 * MIN, lastSeen: hs, rx: devs.reduce((a, d) => a + d.rx, 0), tx: devs.reduce((a, d) => a + d.tx, 0) };
}
async function statsMap() { try { return new Map((await wg.dump(IFACE)).map(p => [p.pub, p])); } catch (_) { return new Map(); } }

A.get('/users', async (req, res) => {
  const stats = await statsMap(); const list = D.users.map(u => pubUser(u, stats));
  res.json({ users: list, totals: { all: list.length, active: list.filter(u => u.status === 'active').length, expired: list.filter(u => u.status === 'expired').length, paused: list.filter(u => u.status === 'paused').length, online: list.filter(u => u.online).length, rx: list.reduce((a, u) => a + u.rx, 0), tx: list.reduce((a, u) => a + u.tx, 0) }, syncError: lastSyncErr, firewallError: fwErr });
});
A.post('/users', async (req, res) => {
  const name = clip(req.body.name, 40).replace(/\s+/g, ' ');
  if (name.length < 2) return res.status(400).json({ error: 'Type a name (at least 2 characters).' });
  if (findName(name)) return res.status(409).json({ error: 'That name is already used.' });
  const days = Math.max(1, Math.min(3650, Math.floor(+req.body.days || 30))), limit = Math.max(1, Math.min(5, Math.floor(+req.body.deviceLimit || 1)));
  const pw = genPw();
  const u = { id: crypto.randomBytes(6).toString('hex'), name, note: clip(req.body.note, 120), passHash: hashPw(pw), createdAt: now(), expiresAt: now() + days * DAY, paused: false, deviceLimit: limit, devices: [], tokens: [] };
  D.users.push(u); st.save(); res.json({ ok: true, user: pubUser(u, new Map()), password: pw });
});
A.put('/users/:id', async (req, res) => {
  const u = findUser(req.params.id); if (!u) return res.status(404).json({ error: 'No such user' });
  const b = req.body || {};
  if (b.name !== undefined) { const n = clip(b.name, 40).replace(/\s+/g, ' '); if (n.length < 2) return res.status(400).json({ error: 'Name too short' }); const o = findName(n); if (o && o !== u) return res.status(409).json({ error: 'That name is already used.' }); u.name = n; }
  if (b.note !== undefined) u.note = clip(b.note, 120);
  if (b.paused !== undefined) u.paused = !!b.paused;
  if (b.addDays !== undefined) { const n = Math.floor(+b.addDays); if (!(n >= -3650 && n <= 3650)) return res.status(400).json({ error: 'Days must be between -3650 and 3650' }); u.expiresAt = Math.max(u.expiresAt, n > 0 ? now() : 0) + n * DAY; }
  if (b.expiresAt !== undefined) { const t = +b.expiresAt; if (!(t > 0)) return res.status(400).json({ error: 'Bad date' }); u.expiresAt = t; }
  if (b.deviceLimit !== undefined) { u.deviceLimit = Math.max(1, Math.min(5, Math.floor(+b.deviceLimit) || 1)); }
  st.save(); await sync(); res.json({ ok: true, user: pubUser(u, await statsMap()) });
});
A.post('/users/:id/reset-password', (req, res) => {
  const u = findUser(req.params.id); if (!u) return res.status(404).json({ error: 'No such user' });
  const pw = genPw(); u.passHash = hashPw(pw); u.tokens = []; st.save(); res.json({ ok: true, password: pw });
});
A.delete('/users/:id', async (req, res) => {
  const i = D.users.findIndex(u => u.id === req.params.id); if (i < 0) return res.status(404).json({ error: 'No such user' });
  D.users.splice(i, 1); st.save(); await sync(); res.json({ ok: true });
});
A.delete('/users/:id/devices/:did', async (req, res) => {
  const u = findUser(req.params.id); if (!u) return res.status(404).json({ error: 'No such user' });
  const i = u.devices.findIndex(d => d.id === req.params.did); if (i < 0) return res.status(404).json({ error: 'No such device' });
  u.devices.splice(i, 1); st.save(); await sync(); res.json({ ok: true });
});
A.get('/settings', async (req, res) => {
  let spk = ''; try { spk = await wg.serverPublicKey(IFACE); } catch (_) {}
  res.json({ settings: S, subnet: SUBNET, serverPublicKey: spk, geo: { count: D.geo.ranges.length, at: D.geo.at, source: D.geo.source, enforced: ugActive() }, firewallError: fwErr, syncError: lastSyncErr });
});
A.put('/settings', async (req, res) => {
  const b = req.body || {};
  if (b.appName !== undefined) S.appName = clip(b.appName, 30) || 'LOCAL VPN';
  if (b.notice !== undefined) S.notice = clip(b.notice, 200);
  if (b.endpoint !== undefined) { const e = clip(b.endpoint, 100); if (e && !/^[A-Za-z0-9.-]+$/.test(e)) return res.status(400).json({ error: 'Server address: letters, numbers, dots and dashes only.' }); S.endpoint = e; }
  if (b.port !== undefined) { const p = Math.floor(+b.port); if (!(p >= 1024 && p <= 65535)) return res.status(400).json({ error: 'Port must be between 1024 and 65535.' }); S.port = p; }
  if (b.mtu !== undefined) { const m = Math.floor(+b.mtu); if (!(m >= 1200 && m <= 1420)) return res.status(400).json({ error: 'MTU must be between 1200 and 1420.' }); S.mtu = m; }
  if (b.dns !== undefined) { const l = String(Array.isArray(b.dns) ? b.dns.join(',') : b.dns).split(/[,\s]+/).filter(Boolean); if (!l.length || l.length > 3 || l.some(x => isNaN(ipnet.toInt(x)))) return res.status(400).json({ error: 'DNS: one to three IPv4 addresses.' }); S.dns = l; }
  if (b.allow !== undefined) { const l = String(Array.isArray(b.allow) ? b.allow.join(',') : b.allow).split(/[,\s]+/).filter(Boolean); if (l.length > 50 || l.some(x => !ipnet.parseCidr(x))) return res.status(400).json({ error: 'Always-allowed list: IPv4 addresses or ranges like 41.75.0.0/16.' }); S.allow = l; }
  if (b.ugOnly !== undefined) {
    if (b.ugOnly && D.geo.ranges.length < 20) return res.status(400).json({ error: 'The Uganda list is empty. Tap "Refresh Uganda list" first.' });
    S.ugOnly = !!b.ugOnly;
  }
  st.save(); await applyFirewall(); res.json({ ok: true, firewallError: fwErr });
});
A.post('/geo/refresh', async (req, res) => {
  try { const r = await refreshGeo(); res.json({ ok: true, count: r.ranges.length, source: r.source }); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
async function refreshGeo(f) { const r = await geo.fetchUganda(f); D.geo = { ranges: r.ranges, at: now(), source: r.source }; st.save(); await applyFirewall(); return r; }

// ===== the Android app
function addDevice(u, pub, name) {
  if (!keys.validPub(pub)) { const e = new Error('Bad key'); e.status = 400; throw e; }
  for (const o of D.users) if (o.devices.some(d => d.pub === pub)) { if (o !== u) { const e = new Error('That key is already in use.'); e.status = 409; throw e; } }
  let d = u.devices.find(x => x.pub === pub);
  if (!d) {
    if (u.devices.length >= u.deviceLimit) { const e = new Error('Device limit reached (' + u.deviceLimit + ').'); e.status = 409; e.limit = true; throw e; }
    d = { id: crypto.randomBytes(4).toString('hex'), name: clip(name, 30) || 'Phone', pub, psk: keys.genPsk(), ip: allocIp(), addedAt: now() }; u.devices.push(d);
  } else if (name) d.name = clip(name, 30) || d.name;
  return d;
}
async function tunnelInfo(d) {
  const spk = await wg.serverPublicKey(IFACE);
  return { address: d.ip + '/32', dns: S.dns, mtu: S.mtu, serverPublicKey: spk, presharedKey: d.psk, endpoint: S.endpoint + ':' + S.port, allowedIps: ['0.0.0.0/0', '::/0'], keepalive: 25 };
}
const tokenUser = req => {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') || ''); if (!m) return null; const h = sha(m[1]);
  for (const u of D.users) { const t = u.tokens.find(x => x.h === h && x.exp > now()); if (t) return u; } return null;
};
app.get('/api/app/info', (req, res) => res.json({ appName: S.appName, notice: S.notice }));
app.post('/api/app/login', (req, res) => {
  const name = clip(req.body.username, 40), pw = String(req.body.password || '').slice(0, 100);
  if (limited('lg:' + req.ip, 12, MIN)) return res.status(429).json({ error: 'Too many tries. Wait a minute.' });
  const f = fails.get(name.toLowerCase()); if (f && f.until > now()) return res.status(429).json({ error: 'Too many wrong passwords. Try again in a few minutes.' });
  const u = name && findName(name);
  // always do the slow hash so a wrong name and a wrong password take the same time
  const ok = u ? checkPw(pw, u.passHash) : (checkPw(pw, '00:00'), false);
  if (!ok) { const n = ((f && f.n) || 0) + 1; fails.set(name.toLowerCase(), { n, until: n >= 5 ? now() + 10 * MIN : 0 }); return res.status(401).json({ error: 'Wrong name or password.' }); }
  fails.delete(name.toLowerCase());
  const tok = crypto.randomBytes(32).toString('hex'); u.tokens = u.tokens.filter(t => t.exp > now()).slice(-6); u.tokens.push({ h: sha(tok), exp: now() + 60 * DAY }); st.save();
  res.json({ ok: true, token: tok, name: u.name });
});
function me(u) { return { name: u.name, status: statusOf(u), expiresAt: u.expiresAt, daysLeft: Math.max(0, Math.ceil((u.expiresAt - now()) / DAY)), deviceLimit: u.deviceLimit, devices: u.devices.length, appName: S.appName, notice: S.notice }; }
app.get('/api/app/me', (req, res) => { const u = tokenUser(req); if (!u) return res.status(401).json({ error: 'Sign in again.' }); res.json(me(u)); });
app.post('/api/app/connect', async (req, res) => {
  const u = tokenUser(req); if (!u) return res.status(401).json({ error: 'Sign in again.' });
  if (limited('cn:' + u.id, 20, 10 * MIN)) return res.status(429).json({ error: 'Too many tries. Wait a few minutes.' });
  if (!active(u)) return res.status(403).json({ error: u.paused ? 'Your account is paused. Contact support.' : 'Your VPN time has ended. Contact support to renew.', status: statusOf(u) });
  if (!S.endpoint) return res.status(503).json({ error: 'The VPN is not ready yet. Try again later.' });
  try {
    if (req.body.replaceOldest && u.devices.length >= u.deviceLimit && !u.devices.some(d => d.pub === req.body.publicKey)) u.devices.sort((a, b) => a.addedAt - b.addedAt).shift();
    const d = addDevice(u, req.body.publicKey, req.body.deviceName); st.save(); await sync();
    res.json({ ok: true, tunnel: await tunnelInfo(d), me: me(u) });
  } catch (e) { res.status(e.status || 500).json({ error: e.message, deviceLimit: !!e.limit }); }
});
app.post('/api/app/logout', (req, res) => {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') || ''); const u = tokenUser(req);
  if (u && m) { u.tokens = u.tokens.filter(t => t.h !== sha(m[1])); st.save(); } res.json({ ok: true });
});

// ===== admin page
const ADMIN_DIR = path.join(__dirname, 'admin');
app.use('/' + ADMIN_PATH, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, express.static(ADMIN_DIR, { index: 'index.html' }));
app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// ===== background jobs
async function boot() {
  await sync(); await applyFirewall();
  setInterval(sync, MIN).unref();
  if (process.env.VPN_NO_BOOT_GEO) return;
  const age = now() - (D.geo.at || 0);
  if (!D.geo.ranges.length || age > 7 * DAY) refreshGeo().catch(e => console.error('geo:', e.message));
  setInterval(() => { if (now() - D.geo.at > 7 * DAY) refreshGeo().catch(e => console.error('geo:', e.message)); }, 6 * 3600000).unref();
}
if (require.main === module) {
  const srv = app.listen(PORT, '127.0.0.1', () => { console.log('ugvpn on', PORT); boot().catch(e => console.error('boot:', e.message)); });
  const stop = () => { st.flush(); srv.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = { app, D, S, sync, applyFirewall, refreshGeo, boot, statusOf };
