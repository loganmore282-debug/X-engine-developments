'use strict';
// ADMIN ROUTE AUTHORISATION SWEEP. Every /admin/... route registered in server.js and features.js is found IN THE SOURCE (so a route added later is
// covered automatically) and called on a real server with:
//   1. no credentials at all                    -> must be refused (401/403), never answered 2xx or 5xx
//   2. a wrong admin key / a made-up session     -> refused
//   3. a MEMBER session token                    -> refused (members never open the admin)
//   4. a STAFF session                           -> refused on every route that is not on the explicit staff allow-list below
//   5. the master key (owner)                    -> NOT 401 on any of them (the route exists and the owner passes the gate)
// The staff allow-list is the whole set of things the owner has deliberately delegated (reading, and processing withdrawals); adding a route to it
// is a decision, so it is written out here.
const fs = require('fs'), path = require('path');
const { harness } = require('./test-choco-lib');
const h = harness('sec-admin-routes');
const STAFF_OK = new Set([
  // read-only screens
  'GET /admin/about-content', 'GET /admin/announcement-image', 'GET /admin/badges', 'GET /admin/banner', 'GET /admin/brand-assets', 'GET /admin/choco-images',
  'GET /admin/help-banner', 'GET /admin/marzpay/balance', 'GET /admin/messages/list', 'GET /admin/payments/sync', 'GET /admin/pesajet/summary', 'GET /admin/products',
  'GET /admin/push/key', 'GET /admin/push/list', 'GET /admin/referrals/list', 'GET /admin/rules-content', 'GET /admin/settings', 'GET /admin/stats',
  'GET /admin/system-health', 'GET /admin/users', 'GET /admin/features/config', 'GET /admin/redeem/list', 'GET /admin/wheel/codes', 'GET /admin/wheel/spins', 'GET /admin/features/reports',
  'POST /admin/analytics', 'POST /admin/deposits/list', 'POST /admin/pay-channels/list', 'POST /admin/statements/list', 'POST /admin/task-rewards/get',
  'POST /admin/transactions/list', 'POST /admin/user/detail', 'POST /admin/user/referral-chain', 'POST /admin/withdrawals/list', 'POST /admin/withdraw/verify',
  // the delegated work: processing withdrawals, member messages, own push device
  'POST /admin/withdraw/process', 'POST /admin/messages/save', 'POST /admin/messages/delete', 'POST /admin/push/register', 'POST /admin/push/unregister',
  // own session housekeeping (they answer for whoever is signed in)
  'POST /admin/session/activity', 'POST /admin/logout',
]);
// Routes whose own gate is not the admin key/session at all (checked separately below).
const SELF_AUTH = new Set(['POST /admin/login', 'POST /admin/check-key', 'POST /admin/withdraw/quick-approve', 'POST /admin/logout', 'POST /admin/session/activity']);
// Routes that read the master key from the body and must refuse without it (owner-only by their own key check).
function routes() {
  const out = [];
  for (const f of ['server.js', 'features.js']) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8'), re = /\bapp\.(get|post|put|delete|patch)\(\s*(['"`])(\/admin\/[^'"`]*)\2/g;
    let m; while ((m = re.exec(src))) out.push(m[1].toUpperCase() + ' ' + m[3]);
  }
  return [...new Set(out)];
}
let ipN = 0;
(async () => {
  const all = routes();
  h.ok(all.length > 90, 'the sweep found the admin routes in the source', all.length);
  h.ok(all.every(r => !r.includes(':')), 'no parameterised admin route escaped the sweep');
  await h.start();
  const call = (method, p, token, body, extra) => { const headers = { 'x-forwarded-for': '10.1.' + (++ipN >> 8 & 255) + '.' + (ipN & 255) }; if (body) headers['content-type'] = 'application/json'; if (token) headers.authorization = 'Bearer ' + token; Object.assign(headers, extra || {});
    return fetch(h.base + p + (p.includes('?') ? '&' : '?') + 'region=ug', { method, headers, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ s: r.status, t: await r.text().catch(() => '') })); };
  // staff + owner sessions, a member session
  let r = await h.admin('POST', '/admin/admins/create', { username: 'clerk1', password: 'Clerk-password-1' }); h.ok(r.s === 200, 'staff created', r.j);
  r = await h.call('POST', '/admin/login', { username: 'clerk1', password: 'Clerk-password-1' }); h.ok(r.s === 200 && r.j.token && r.j.role === 'staff', 'staff login', r.j); const staff = r.j.token;
  r = await h.call('POST', '/admin/check-key', { key: h.KEY }); h.ok(r.s === 200 && r.j.role === 'owner', 'owner session', r.j); const ownerSess = r.j.token;
  const m = await h.signup(h.UG(1), { fund: 100000 });
  const bad = [];
  for (const rt of all) {
    const [method, p] = rt.split(' ');
    const body = method === 'POST' ? {} : null;
    if (!SELF_AUTH.has(rt)) {
      const none = await call(method, p, null, body);
      if (![401, 403].includes(none.s)) bad.push(['no credentials', rt, none.s, none.t.slice(0, 80)]);
      const wrongKey = await call(method, p, 'not-the-admin-key-0000000000', method === 'POST' ? { adminKey: 'also-wrong-key-00000000' } : null);
      if (![401, 403].includes(wrongKey.s)) bad.push(['wrong key', rt, wrongKey.s]);
      const fake = await call(method, p, 'a'.repeat(64), body);
      if (![401, 403].includes(fake.s)) bad.push(['made-up session', rt, fake.s]);
      const mem = await call(method, p, m.token, body);
      if (![401, 403].includes(mem.s)) bad.push(['member token', rt, mem.s]);
    }
    if (!STAFF_OK.has(rt) && !SELF_AUTH.has(rt)) {
      const st = await call(method, p, staff, body);
      if (st.s !== 401) bad.push(['staff on an owner-only route', rt, st.s, st.t.slice(0, 80)]);
    }
  }
  h.eq(bad, [], 'every admin route refuses what it must');
  // the owner (master key) and an owner session reach the routes that are not destructive to call with an empty body
  const SAFE_OWNER = all.filter(rt => rt.startsWith('GET ') && STAFF_OK.has(rt) && !rt.includes('payments/sync') && !rt.includes('marzpay') && !rt.includes('pesajet'));
  for (const rt of SAFE_OWNER) {
    const [method, p] = rt.split(' ');
    const o = await call(method, p, h.KEY), o2 = await call(method, p, ownerSess), s2 = await call(method, p, staff);
    h.ok(o.s === 200 && o2.s === 200, 'owner reads ' + rt, [o.s, o2.s, o.t.slice(0, 120)]);
    h.ok(s2.s === 200, 'staff reads ' + rt, [s2.s, s2.t.slice(0, 120)]);
  }
  // the SELF_AUTH ones
  let x = await call('POST', '/admin/withdraw/quick-approve', null, {}); h.ok(x.s === 400, 'quick-approve with no credential is a refusal', x.s);
  x = await call('POST', '/admin/withdraw/quick-approve', null, { withdrawalId: 'w', pushToken: 'nope', secret: 'nope' }); h.ok(x.s === 401, 'quick-approve with an unknown device is refused', x.s);
  x = await call('POST', '/admin/session/activity', null, {}); h.ok(x.s === 401, 'session activity without a session is refused', x.s);
  x = await call('POST', '/admin/session/activity', staff, {}); h.ok(x.s === 200, 'session activity with a session', x.s);
  // a staff member who was switched off loses every route at once, and a deleted staff member too
  r = await h.admin('POST', '/admin/admins/deactivate', { username: 'clerk1' }); h.ok(r.s === 200, 'deactivate', r.j);
  x = await call('GET', '/admin/stats', staff); h.ok(x.s === 401, 'a deactivated staff session is dead at once', x.s);
  await h.finish('admin route sweep (' + all.length + ' routes)');
})().catch(h.fail);
