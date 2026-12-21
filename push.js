'use strict';
// Web Push for pawaTips: one VAPID key pair (made once, kept in the data folder), the check that a subscription points at a real browser push service, and the sender.
// Members subscribe from their own phone; the server then pushes news and won-ticket alerts. A dead subscription (404 / 410 from the push service) is dropped by the caller.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), https = require('https'), webpush = require('web-push');

const HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const b64u = s => /^[A-Za-z0-9_-]+={0,2}$/.test(String(s || ''));
const raw = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

// Only an https address on a known browser push service is accepted, so nobody can point the server at some other address. (Tests may allow their own local https listener.)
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
const idOf = ep => crypto.createHash('sha256').update(ep).digest('hex').slice(0, 32);

function init(dir, subject) {
  const f = path.join(dir, 'vapid.json'); let k = null;
  try { k = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {}
  if (!k || !k.publicKey || !k.privateKey) { k = webpush.generateVAPIDKeys(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(k), { mode: 0o600 }); }
  webpush.setVapidDetails(subject, k.publicKey, k.privateKey);
  return { publicKey: k.publicKey };
}
// Sends one message. Resolves 'ok', 'gone' (the browser dropped the subscription: remove it) or 'err' (try again next time).
const agent = process.env.KT_PUSH_INSECURE_TEST === '1' ? new https.Agent({ rejectUnauthorized: false }) : undefined;
async function send(sub, payload) {
  try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), { TTL: 86400, urgency: 'normal', timeout: 10000, agent }); return 'ok'; }
  catch (e) { return e && (e.statusCode === 404 || e.statusCode === 410) ? 'gone' : 'err'; }
}
module.exports = { init, send, cleanSub, okEndpoint, idOf };
