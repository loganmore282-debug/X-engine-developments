'use strict';
// Live updates. The database (localstore.js) calls onChange() every time a document is written. This module works out WHO that change matters to and
// pushes a tiny "something changed" note down the connection that member's app (or the admin panel) holds open. The app then asks for the fresh
// data it already knows how to fetch, so what a member sees is at most a fraction of a second behind the database and nobody has to poll.
//
//   g  = something everybody sees changed: settings, texts, banners and pictures, products, payment methods
//   u  = something of this member's own changed: balance, records, withdrawals, bank cards, purchases, team
//   a  = (admin panel) anything an admin looks at changed
//
// A note carries no data (the app fetches it the normal, authenticated way), so a stream can never leak anything.
const GLOBAL_COLLECTIONS = new Set(['settings', 'banners', 'products', 'payChannels', 'messages'])   // messages are broadcast to every member;
const USER_COLLECTIONS = new Set(['transactions', 'withdrawals', 'investments', 'bankAccounts', 'pendingDeposits', 'messageReads', 'promoRedemptions']);
const ADMIN_COLLECTIONS = new Set([...GLOBAL_COLLECTIONS, ...USER_COLLECTIONS, 'users', 'promoCodes', 'bankpayLog', 'adminUsers', 'adminAuditLog']);
const NOISE_FIELDS = new Set(['lastActiveAt', 'lastLoginAt', 'updatedAt', 'lastSeenAt']);   // written all the time, never worth a refresh
const FLUSH_MS = 15;            // changes made within this window go out as ONE note
const BEAT_MS = 15000;          // keeps proxies and phones from closing an idle connection
const PER_MEMBER = 4, PER_IP = 12, MAX_ALL = 20000;

const clients = new Set();
let store = null, pending = null, timer = null, beat = null, bust = null;

function same(a, b) { try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return false; } }
function meaningful(oldDoc, doc) {
  if (!oldDoc || !doc) return true;
  const keys = new Set([...Object.keys(oldDoc), ...Object.keys(doc)]);
  for (const k of keys) if (!NOISE_FIELDS.has(k) && !same(oldDoc[k], doc[k])) return true;
  return false;
}
function peekUser(id) { try { const c = store && store.cols && store.cols.get('users'); const d = c && c.docs.get(id); return d || null; } catch (_) { return null; } }

function onChange(c, id, doc, old) {
  if (!ADMIN_COLLECTIONS.has(c)) return;
  const base = doc || old || {};
  if (bust && GLOBAL_COLLECTIONS.has(c)) { try { bust(c, id); } catch (_) {} }   // the server's short-lived read caches must never answer with what was there before this write
  if (c === 'users' && !meaningful(old, doc)) return;
  if (!pending) pending = { g: false, a: false, users: new Set() };
  pending.a = true;
  if (GLOBAL_COLLECTIONS.has(c)) pending.g = true;
  if (c === 'users') {
    pending.users.add(id);
    // a new member or a change on a member also moves the numbers of the three levels above them (team count, team recharge)
    let up = base.referredBy, hops = 0;
    while (up && hops++ < 3 && !pending.users.has(up)) { pending.users.add(up); const u = peekUser(up); up = u && u.referredBy; }
  } else if (USER_COLLECTIONS.has(c) && base.userId) pending.users.add(String(base.userId));
  if (!timer) timer = setTimeout(flush, FLUSH_MS);
}
function send(cl, msg) { try { cl.res.write('data: ' + msg + '\n\n'); } catch (_) { drop(cl); } }
function flush() {
  timer = null; const p = pending; pending = null; if (!p) return;
  for (const cl of clients) {
    if (cl.admin) { if (p.a) send(cl, '{"a":1}'); continue; }
    const g = p.g, u = !!cl.uid && p.users.has(cl.uid);
    if (g || u) send(cl, '{' + [g ? '"g":1' : '', u ? '"u":1' : ''].filter(Boolean).join(',') + '}');
  }
}
function drop(cl) { clients.delete(cl); try { cl.res.end(); } catch (_) {} }

// Opens the held-open stream for a member (uid), an anonymous visitor (uid '') or the admin panel (admin true).
function open(req, res, { uid = '', admin = false } = {}) {
  const ip = String(req.ip || '');
  let mine = 0, sameIp = 0, oldest = null;
  for (const c of clients) { if (!admin && uid && c.uid === uid) { mine++; if (!oldest) oldest = c; } if (c.ip === ip && !c.admin) sameIp++; }
  if (clients.size >= MAX_ALL || (!uid && !admin && sameIp >= PER_IP)) { res.status(503).json({ status: 'error', message: 'Busy. Try again in a moment.' }); return; }
  if (oldest && mine >= PER_MEMBER) drop(oldest);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8'); res.setHeader('Cache-Control', 'no-cache, no-transform'); res.setHeader('Connection', 'keep-alive'); res.setHeader('X-Accel-Buffering', 'no');
  res.statusCode = 200; if (res.flushHeaders) res.flushHeaders();
  try { req.socket.setTimeout(0); req.socket.setNoDelay(true); req.socket.setKeepAlive(true); } catch (_) {}
  const cl = { res, uid, admin, ip };
  clients.add(cl);
  res.write('retry: 1000\n\ndata: {"hello":1}\n\n');
  req.on('close', () => clients.delete(cl));
  res.on('error', () => clients.delete(cl));
}
function start(theStore, bustCaches) {
  store = theStore; store.onChange = onChange; bust = bustCaches || null;
  if (!beat) { beat = setInterval(() => { for (const cl of clients) { try { cl.res.write(':\n\n'); } catch (_) { drop(cl); } } }, BEAT_MS); if (beat.unref) beat.unref(); }
}
function stop() { if (beat) { clearInterval(beat); beat = null; } if (timer) { clearTimeout(timer); timer = null; } for (const cl of [...clients]) drop(cl); if (store) store.onChange = null; }
function count() { return clients.size; }
module.exports = { start, stop, open, onChange, count };
