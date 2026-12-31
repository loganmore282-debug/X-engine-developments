// Push notifications: the same messages as the bell, delivered by the phone's own system even when the website is closed (Web Push, RFC 8030/8291/8292).
//
// Collection `pushSubs`: { userId, endpoint (unique), p256dh, auth, agent, createdAt, seenAt }. One row per browser that said yes, at most MAX_DEVICES per user.
// Collection `serverKeys`: { _id: 'vapid', publicKey, privateKey (encrypted by the vault) }: made once by the server itself, nobody has to set anything up.
// The message is encrypted for that one browser; the push service in between (Google, Mozilla, Apple, Microsoft) cannot read it.
// Sending is best effort and never disturbs the caller: a failed push must not break a trade.
'use strict';
const webpush = require('web-push');
const MAX_DEVICES = 5; const TIMEOUT = 10000; const PARALLEL = 20;
// The browser tells us where to send. Only the real push services are accepted, otherwise anybody could make this server call an address of their choice.
const HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
const B64 = /^[A-Za-z0-9_-]+={0,2}$/;
const TO = { trade: '#/history', bot: '#/bot', link: '#/mt5', security: '#/me/security', payment: '#/me/plan', subscription: '#/me/plan', support: '#/me/support' };

/** The parts we need, or null when it is not a subscription of a real push service. */
function readSub(s) {
  try {
    if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 1000) return null; const u = new URL(s.endpoint); const k = s.keys || {};
    if (u.protocol !== 'https:' || u.port || u.username || u.password || !HOSTS.some((h) => h.test(u.hostname))) return null;
    if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || !B64.test(k.p256dh) || !B64.test(k.auth) || Buffer.from(k.p256dh, 'base64url').length !== 65 || Buffer.from(k.auth, 'base64url').length !== 16) return null;
    return { endpoint: u.href, p256dh: k.p256dh.replace(/=+$/, ''), auth: k.auth.replace(/=+$/, '') };
  } catch (_) { return null; }
}
/** Where a tap leads: an opened trade to its pair on the chart, everything else to its page. */
const linkOf = (n) => { const d = n.data || {}; return n.type === 'trade' && /^Trade opened/.test(n.title) && /^[A-Z0-9._#+-]{1,20}$/.test(String(d.symbol || '')) ? '#/charts?pair=' + encodeURIComponent(d.symbol) : TO[n.type] || '#/notifications'; };

function createPush({ getDb, vault, subject = 'https://localhost', send = webpush.sendNotification, now = () => Date.now(), log = console }) {
  const col = () => getDb().collection('pushSubs'); let keys = null; let queue = []; let running = 0;
  async function vapid() {
    if (keys) return keys; const store = getDb().collection('serverKeys');
    const read = async () => { const r = await store.findOne({ _id: 'vapid' }); return r ? { publicKey: r.publicKey, privateKey: vault.decrypt(r.privateKey, 'vapid') } : null; };
    let k = await read();
    if (!k) { const made = webpush.generateVAPIDKeys(); try { await store.insertOne({ _id: 'vapid', publicKey: made.publicKey, privateKey: vault.encrypt(made.privateKey, 'vapid'), createdAt: new Date(now()) }); } catch (e) { if (!e || e.code !== 11000) throw e; } k = await read(); }   // two at once: the first one stored wins
    return (keys = k);
  }
  async function subscribe(userId, sub, agent = '') {
    const s = readSub(sub); if (!s) return { ok: false, status: 400, message: 'This browser could not be registered for push notifications.' }; const uid = String(userId); const at = new Date(now());
    // One browser belongs to whoever is signed in there now.
    await col().updateOne({ endpoint: s.endpoint }, { $set: { ...s, userId: uid, agent: String(agent).replace(/[^\x20-\x7e]/g, '').slice(0, 160), seenAt: at }, $setOnInsert: { createdAt: at } }, { upsert: true });
    const all = await col().find({ userId: uid }).sort({ seenAt: -1 }).toArray(); const old = all.slice(MAX_DEVICES); if (old.length) await col().deleteMany({ _id: { $in: old.map((x) => x._id) } });
    return { ok: true };
  }
  const unsubscribe = (userId, endpoint) => col().deleteMany({ userId: String(userId), endpoint: String(endpoint || '') });
  const forget = (userId) => col().deleteMany({ userId: String(userId) });

  async function deliver(uid, n) {
    const subs = await col().find({ userId: String(uid) }).limit(MAX_DEVICES).toArray(); if (!subs.length) return 0; const k = await vapid(); let sent = 0;
    const text = JSON.stringify({ id: n.id, title: n.title, body: String(n.body || '').slice(0, 240), url: '/' + linkOf(n) });
    await Promise.all(subs.map(async (s) => {
      try { await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, text, { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: n.type === 'trade' ? 3600 : 86400, urgency: ['trade', 'security', 'link'].includes(n.type) ? 'high' : 'normal', timeout: TIMEOUT }); sent += 1; }
      catch (e) { const c = e && e.statusCode; if (c === 404 || c === 410) await col().deleteMany({ endpoint: s.endpoint }); else log.warn(`[push] not delivered (${c || (e && e.code) || 'no answer'})`); }   // gone: the browser was uninstalled or said no
    }));
    return sent;
  }
  // A few at a time: an announcement to thousands of people must not keep trades waiting for memory or sockets.
  const next = () => { while (running < PARALLEL && queue.length) { const job = queue.shift(); running += 1; deliver(...job).catch((e) => { try { log.warn('[push] ' + (e && e.message)); } catch (_) { /* ignore */ } }).finally(() => { running -= 1; next(); }); } };
  const push = (uid, n) => { if (n.type === 'trade' || n.type === 'security') queue.unshift([uid, n]); else queue.push([uid, n]); next(); };
  const idle = async () => { while (running || queue.length) await new Promise((r) => setTimeout(r, 5)); };
  return { publicKey: async () => (await vapid()).publicKey, subscribe, unsubscribe, forget, deliver, push, idle };
}

function mount({ app, ah, fail, requireAuth, rateLimit, push }) {
  const slow = rateLimit({ windowMs: 60 * 1000, max: 20, keyGenerator: (req) => String(req.userId), standardHeaders: true, legacyHeaders: false, message: { status: 'error', message: 'Too many tries. Wait a minute and try again.' } });
  app.get('/push/key', requireAuth, ah(async (req, res) => res.json({ status: 'success', key: await push.publicKey() })));
  // hello: the person has just switched it on, so one message shows at once that it works
  app.post('/push/subscribe', requireAuth, slow, ah(async (req, res) => {
    const b = req.body || {}; const r = await push.subscribe(req.userId, b.subscription, req.get('user-agent')); if (!r.ok) return fail(res, r.status, r.message);
    if (b.hello === true) push.push(req.userId, { id: 'hello', type: 'hello', title: 'Push notifications are on', body: 'You will hear from Pip Pilot here, even when the website is closed.' }); return res.json({ status: 'success' });
  }));
  app.post('/push/unsubscribe', requireAuth, slow, ah(async (req, res) => { await push.unsubscribe(req.userId, (req.body || {}).endpoint); res.json({ status: 'success' }); }));
}
module.exports = { createPush, mount, readSub, linkOf };
