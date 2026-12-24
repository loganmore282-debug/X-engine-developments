'use strict';
// Standard Web Push (RFC 8030 / 8291 / 8292) for the admin alerts. No Firebase project, no Google account and no key from anyone:
//   - ONE VAPID key pair is made on the first start and kept in the data folder (vapid.json, owner-only), next to the database;
//   - an admin device subscribes from the admin panel; the browser hands over an https address on ITS OWN push service plus two keys;
//   - the server encrypts each alert for that one device and posts it to that address. (Chrome's push service is run by Google, Firefox's by
//     Mozilla, Safari's by Apple: that is the browser's own relay, it needs no setup here.)
// The check below accepts only an https address on a known browser push service, so nobody can point this server at some other address.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), https = require('https');
let webpush = null;
try { webpush = require('web-push'); } catch (_) { /* the package is installed by npm install; without it admin push is simply off */ }

const HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const b64u = s => /^[A-Za-z0-9_-]+={0,2}$/.test(String(s || ''));
const raw = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

// `allowLocal` is for tests only: a local https listener standing in for the push service.
function okEndpoint(ep, allowLocal) {
  if (typeof ep !== 'string' || ep.length > 700) return false;
  let u; try { u = new URL(ep); } catch (_) { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  if (allowLocal && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
  return (!u.port || u.port === '443') && HOSTS.some(r => r.test(u.hostname));
}
// A browser subscription: its endpoint plus the two keys used to encrypt for it (p256dh is a 65-byte P-256 point, auth 16 bytes).
function cleanSub(s, allowLocal) {
  if (!s || typeof s !== 'object' || !okEndpoint(s.endpoint, allowLocal) || !s.keys || typeof s.keys !== 'object') return null;
  const { p256dh, auth } = s.keys; if (!b64u(p256dh) || !b64u(auth)) return null;
  const pk = raw(p256dh), au = raw(auth); if (pk.length !== 65 || pk[0] !== 4 || au.length !== 16) return null;
  return { endpoint: s.endpoint, keys: { p256dh: String(p256dh).replace(/=+$/, ''), auth: String(auth).replace(/=+$/, '') } };
}
const idOf = ep => crypto.createHash('sha256').update(String(ep)).digest('hex').slice(0, 32);

// Reads the key pair from <dir>/vapid.json, or makes and saves it (mode 600) on the first start. Returns { publicKey } or null when the
// package or the folder is not usable (the server then runs without admin push; nothing else depends on it).
function init(dir, subject) {
  if (!webpush) return null;
  try {
    const f = path.join(dir, 'vapid.json'); let k = null;
    try { k = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {}
    if (!k || !k.publicKey || !k.privateKey) {
      k = webpush.generateVAPIDKeys();
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(k), { mode: 0o600 }); fs.renameSync(tmp, f);
    }
    webpush.setVapidDetails(subject, k.publicKey, k.privateKey);
    return { publicKey: k.publicKey };
  } catch (e) { console.warn('Admin push is off: ' + e.message); return null; }
}
// Sends one message. Resolves 'ok', 'gone' (the browser dropped the subscription: remove it) or 'err' (try again next time).
const agent = process.env.CHOCO_PUSH_INSECURE_TEST === '1' ? new https.Agent({ rejectUnauthorized: false }) : undefined;
async function send(sub, payload, opts = {}) {
  if (!webpush) return 'err';
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload),
      { TTL: opts.ttl || 7200, urgency: opts.urgency || 'high', timeout: 10000, agent });
    return 'ok';
  } catch (e) { return e && (e.statusCode === 404 || e.statusCode === 410) ? 'gone' : 'err'; }
}
module.exports = { init, send, cleanSub, okEndpoint, idOf };
