'use strict';
// Admin push notifications, end to end where it can be done offline:
//   1. server.js: how alerts are sent (data-only, per-device owner secret),
//      how a device registers, and the quick-approve route's credential checks
//   2. admin/sw.js: what is shown, what a tap does
//   3. the admin page: foreground alerts, jumping to a tab, enabling, upgrading
// The real source is extracted/evaluated each time -- nothing is re-implemented
// here. Run with --built to test the built admin bundle for part 3.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const zlib = require('node:zlib');
const { JSDOM, VirtualConsole } = require('jsdom');
const built = process.argv.includes('--built');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
const ok = (c, m) => { checks++; assert.ok(c, m); };
// Compared by value: objects made inside the sandboxed service worker have a
// different Array/Object prototype, which a strict deep-equal would reject.
const plain = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
const eq = (a, b, m) => { checks++; assert.deepEqual(plain(a), plain(b), m); };
const trace = m => { if (process.env.PUSH_TEST_TRACE) console.error('· ' + m); };

// ───────────────────────── 1. server.js ─────────────────────────
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const slice = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); assert.ok(i > 0 && j > i, 'markers: ' + a.slice(0, 40)); return src.slice(i, j); };

function fakeDb(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, new Map(Object.entries(v))]));
  const col = n => { if (!store.has(n)) store.set(n, new Map()); return store.get(n); };
  const snap = (id, v) => ({ id, exists: v !== undefined, data: () => (v === undefined ? undefined : JSON.parse(JSON.stringify(v))) });
  return { store, collection: n => ({
    get: async () => ({ empty: col(n).size === 0, docs: [...col(n)].map(([id, v]) => snap(id, v)) }),
    doc: id => ({ get: async () => snap(id, col(n).get(id)), set: async v => { col(n).set(id, JSON.parse(JSON.stringify(v, (k, x) => (x && x.__sv ? 'SERVER_TS' : x)))); },
      delete: async () => { col(n).delete(id); } }),
  }) };
}
const FieldValue = { serverTimestamp: () => ({ __sv: 1 }) };

async function serverTests() {
  trace('server');
  // ── how alerts are sent ──
  const sendSrc = slice('const ADMIN_PUSH_HEADERS', 'function scryptHash(password) {');
  async function send(tokens, title, body, data, opts) {
    const db = fakeDb({ adminPushTokens: tokens }); const sent = []; const failWith = {};
    const admin = { messaging: () => ({ sendEach: async msgs => { sent.push(msgs);
      return { responses: msgs.map(m => failWith[m.token] ? { success: false, error: { code: failWith[m.token] } } : { success: true }) }; } }) };
    const fn = new Function('db', 'admin', 'console', 'tsMillis', sendSrc + '\nreturn sendAdminPush;')(db, admin, { warn() {} }, v => new Date(v).getTime());
    return { run: () => fn(title, body, data, opts), sent, db, failWith };
  }
  let t = await send({
    ownerA: { role: 'owner', username: 'boss' },
    ownerNoSecret: { role: 'owner' }, staff1: { role: 'staff', username: 'clerk' }, legacy: { token: 'legacy' },
    staffLeak: { role: 'staff', username: 'clerk2' },
  }, 'New withdrawal request', '$5 requested via USDT TRC20', { type: 'withdrawal', withdrawalId: 'W1' });
  await t.run();
  const byTok = Object.fromEntries(t.sent.flat().map(m => [m.token, m]));
  eq(Object.keys(byTok).sort(), ['legacy', 'ownerA', 'ownerNoSecret', 'staff1', 'staffLeak'], 'every device is addressed');
  for (const m of Object.values(byTok)) {
    ok(!('notification' in m), 'data-only: no notification block, so the SDK cannot show a second copy');
    eq(m.data.title, 'New withdrawal request'); eq(m.data.body, '$5 requested via USDT TRC20');
    eq(m.data.type, 'withdrawal'); eq(m.data.withdrawalId, 'W1');
    eq(m.webpush.headers, { Urgency: 'high', TTL: '7200' }, 'delivered promptly, expires if unseen');
    ok(Object.values(m.data).every(v => typeof v === 'string'), 'FCM data values are all strings');
  }
  for (const m of Object.values(byTok)) ok(!('secret' in m.data) && !('pushToken' in m.data) && !('quickApprove' in m.data), 'no alert carries an approval credential: nothing can be paid from a notification');
  // dead tokens are pruned, live ones kept, a failure never throws
  t = await send({ live: { role: 'staff' }, dead: { role: 'staff' }, bad: { role: 'staff' } }, 'T', 'B', {});
  t.failWith.dead = 'messaging/registration-token-not-registered'; t.failWith.bad = 'messaging/invalid-registration-token';
  await t.run(); eq([...t.db.store.get('adminPushTokens').keys()], ['live'], 'unregistered tokens are removed');
  t = await send({}, 'T', 'B', {}); await t.run(); eq(t.sent.length, 0, 'no devices, nothing sent');
  const boom = new Function('db', 'admin', 'console', sendSrc + '\nreturn sendAdminPush;')({ collection: () => ({ get: async () => { throw new Error('mongo'); } }) }, {}, { warn() {} });
  await boom('a', 'b'); ok(true, 'a failure to send never throws into a payment path');
  // more than 500 devices are chunked
  const many = {}; for (let i = 0; i < 1203; i++) many[`t${i}`] = { role: 'staff' };
  t = await send(many, 'T', 'B', {}); await t.run(); eq(t.sent.map(c => c.length), [500, 500, 203], 'sent in batches of 500');

  // ── registration ──
  const regSrc = slice("app.post('/admin/push/register'", "app.post('/admin/push/unregister'");
  async function register({ owner, token, username, db, body }) {
    const handlers = {}; const app = { post: (p, h) => { handlers[p] = h; } };
    const verifyAdmin = () => true, verifyOwner = () => owner;
    new Function('app', 'verifyAdmin', 'verifyOwner', 'db', 'FieldValue', 'crypto', regSrc)(app, verifyAdmin, verifyOwner, db, FieldValue, crypto);
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handlers['/admin/push/register']({ body: body || { token }, adminUser: username ? { username, role: owner ? 'owner' : 'staff' } : undefined }, res);
    return res;
  }
  let db = fakeDb(); let r = await register({ owner: true, token: 'devA', username: 'boss', db });
  eq(r.body, { status: 'success' }); let rec = db.store.get('adminPushTokens').get('devA');
  eq([rec.role, rec.username], ['owner', 'boss']); ok(!('quickApproveSecret' in rec), 'no device holds an approval secret');
  r = await register({ owner: false, token: 'devA', username: 'clerk', db });
  rec = db.store.get('adminPushTokens').get('devA'); eq(rec.role, 'staff', 'a device that becomes staff is recorded as staff');
  r = await register({ owner: true, token: 'devB', username: undefined, db }); eq(db.store.get('adminPushTokens').get('devB').username, 'owner-key', 'master-key owner recorded as owner-key');
  r = await register({ owner: true, token: '', db }); eq(r.code, 400); r = await register({ owner: true, token: 'x'.repeat(5000), db }); eq(r.code, 400);

  // retired tokens get no new alerts, expired retired ones are purged
  t = await send({ live: { role: 'owner' }, retiredNow: { role: 'owner', retiredAt: new Date().toISOString() },
    retiredOld: { role: 'owner', retiredAt: new Date(Date.now() - 60 * 3600 * 1000).toISOString() } }, 'New withdrawal request', 'x', { type: 'withdrawal', withdrawalId: 'W5' });
  await t.run();
  eq(t.sent.flat().map(m => m.token), ['live'], 'a rotated (retired) token gets no alert, so no duplicates');
  await sleep(10); eq([...t.db.store.get('adminPushTokens').keys()].sort(), ['live', 'retiredNow'], 'a retired token past its grace is purged');
  // the server cannot send yet: the device is still saved, and the page is told why
  {
    const handlers = {}; const app = { post: (p, h) => { handlers[p] = h; } }; const db2 = fakeDb();
    new Function('app', 'verifyAdmin', 'verifyOwner', 'db', 'FieldValue', 'crypto', 'pushAdminReady', 'pushAdminWhy', regSrc)(app, () => true, () => true, db2, FieldValue, crypto, false, 'no key');
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handlers['/admin/push/register']({ body: { token: 'devZ' }, adminUser: { username: 'boss' } }, res);
    eq([res.body.status, res.body.pushReady, res.body.pushWhy], ['success', false, 'no key'], 'register says the server cannot send yet');
    ok(db2.store.get('adminPushTokens').has('devZ'), 'the device is saved anyway');
  }
  // status + test alert routes
  {
    const tSrc = slice("app.get('/admin/push/status'", "app.post('/admin/push/register'");
    async function routes(ready, sendImpl, stored) {
      const handlers = {}; const app = { get: (p, h) => { handlers['GET ' + p] = h; }, post: (p, h) => { handlers[p] = h; } };
      const db3 = fakeDb(); for (const k of stored || []) await db3.collection('adminPushTokens').doc(k).set({ role: 'owner' });
      const sent = []; const adm = { messaging: () => ({ send: async m => { sent.push(m); if (sendImpl) await sendImpl(m); return 'id'; } }) };
      const pushErrorText = e => 'WHY:' + (e.code || e.message);
      new Function('app', 'verifyAdmin', 'db', 'admin', 'ADMIN_PUSH_HEADERS', 'pushAdminReady', 'pushAdminWhy', 'pushErrorText', 'console', tSrc)(app, () => true, db3, adm, { Urgency: 'high' }, ready, 'no key', pushErrorText, { warn() {} });
      const call = async (k, body) => { const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; await handlers[k]({ body: body || {} }, res); return res; };
      return { call, sent };
    }
    let R = await routes(false); eq((await R.call('GET /admin/push/status')).body, { status: 'success', ready: false, why: 'no key' });
    eq((await R.call('/admin/push/test', { token: 'devA' })).body, { status: 'error', message: 'no key' }, 'test alert explains a server without a key'); eq(R.sent.length, 0);
    R = await routes(true, null, ['devA']); eq((await R.call('/admin/push/test', { token: 'devA' })).body, { status: 'success' });
    eq([R.sent[0].token, R.sent[0].data.type, R.sent[0].data.title], ['devA', 'test', 'Test alert'], 'one test alert to this device only');
    R = await routes(true, null, []); eq((await R.call('/admin/push/test', { token: 'devQ' })).body.status, 'error', 'an unregistered device is not sent to'); eq(R.sent.length, 0);
    R = await routes(true, async () => { const e = new Error('SenderId mismatch'); e.code = 'messaging/mismatched-credential'; throw e; }, ['devA']);
    eq((await R.call('/admin/push/test', { token: 'devA' })).body, { status: 'error', message: 'WHY:messaging/mismatched-credential' }, 'a Google refusal is reported, not hidden');
    const errSrc = slice('function pushErrorText(err)', 'async function sendAdminPush(');
    const pet = new Function('PUSH_PROJECT', errSrc + '\nreturn pushErrorText;')('chnpetrol');
    ok(/different Firebase project/.test(pet({ code: 'messaging/mismatched-credential' })), 'wrong project explained');
    ok(/off, then on again/.test(pet({ code: 'messaging/registration-token-not-registered' })), 'expired device explained');
  }
  // unregister: rotation retires, switching off deletes
  const unregSrc = slice("app.post('/admin/push/unregister'", "app.get('/admin/settings'");
  async function unreg(body, seedTok) {
    const store = new Map([[seedTok, { role: 'owner' }]]); let handler; const app = { post: (p, h) => { if (p === '/admin/push/unregister') handler = h; } };
    const db = { collection: () => ({ doc: id => ({ get: async () => ({ exists: store.has(id) }), update: async d => { store.set(id, { ...store.get(id), ...d }); }, delete: async () => { store.delete(id); } }) }) };
    new Function('app', 'db', 'verifyAdmin', unregSrc)(app, db, () => true);
    const r = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; await handler({ body }, r); return { r, store };
  }
  let u = await unreg({ token: 'T1', rotated: true }, 'T1'); ok(u.store.has('T1') && u.store.get('T1').retiredAt, 'rotation keeps the record, retired');
  u = await unreg({ token: 'T1' }, 'T1'); ok(!u.store.has('T1'), 'switching notifications off deletes it at once');
}

// ───────────────────────── 2. admin/sw.js ─────────────────────────
async function swTests() {
  trace('sw');
  const code = fs.readFileSync(__dirname + '/admin/sw.js', 'utf8');
  function boot(fetchImpl) {
    const listeners = {}, shown = [], posted = [], opened = [], focused = []; let bg;
    const clientsList = { list: [] };
    const self = { addEventListener: (t, f) => { listeners[t] = f; }, skipWaiting() {}, clients: { claim() { return Promise.resolve(); }, matchAll: async () => clientsList.list,
        openWindow: async u => { opened.push(u); } },
      location: { origin: 'https://app.example', href: 'https://app.example/panel/sw.js' },
      registration: { scope: 'https://app.example/panel/', showNotification: async (title, o) => { shown.push({ title, ...o }); } } };
    const ctx = { self, importScripts() {}, URL, fetch: fetchImpl || (async () => { throw new Error('no network'); }), caches: { open: async () => ({ addAll: async () => {}, put: async () => {} }), keys: async () => [], match: async () => undefined }, console, Promise, JSON, Date,
      firebase: { initializeApp() {}, messaging: () => ({ onBackgroundMessage: f => { bg = f; } }) } };
    vm.runInNewContext(code, ctx);
    const mkClient = (url) => ({ url: url || 'https://app.example/panel/', postMessage: m => posted.push(m), focus: async () => { focused.push(1); return {}; } });
    return { listeners, shown, posted, opened, focused, clientsList, mkClient, push: p => bg(p),
      click: async (data, action) => { let closed = false, p; const e = { action, notification: { data, close() { closed = true; } }, waitUntil: x => { p = x; } }; listeners.notificationclick(e); await p; return closed; } };
  }
  let w = boot();
  const ownerPush = { data: { title: 'New withdrawal request', body: '$5 requested via USDT TRC20', type: 'withdrawal', withdrawalId: 'W1' } };
  await w.push(ownerPush);
  eq(w.shown.length, 1, 'exactly one notification');
  eq([w.shown[0].title, w.shown[0].body, w.shown[0].tag], ['New withdrawal request', '$5 requested via USDT TRC20', 'wd-W1']);
  ok(!w.shown[0].actions, 'no Approve button: a withdrawal is paid by hand in the panel'); ok(w.shown[0].icon === 'https://app.example/panel/icon-192.png', "the admin panel's own built-in icon (never the uploaded member-app icon)");
  w = boot(); await w.push({ data: { title: 'Deposit completed', body: 'b', type: 'deposit', depositId: 'D4' } });
  eq(w.shown[0].tag, 'dep-D4');
  w = boot(); await w.push({ notification: { title: 'Old style', body: 'b' }, data: {} });
  eq(w.shown.length, 0, 'a message with a notification block is left to the SDK: no duplicate');
  w = boot(); await w.push({ data: {} }); eq(w.shown[0].title, 'Smart AI Admin', 'a bare push still shows something (browsers require it)');

  // plain tap opens the right tab
  for (const [type, tab] of [['withdrawal', 'withdrawals'], ['deposit', 'deposits']]) {
    w = boot(); w.clientsList.list = [w.mkClient()]; await w.click({ type }, undefined);
    eq(w.posted, [{ type: 'smartai-admin-open', tab }], 'open panel told to show ' + tab); eq(w.focused.length, 1, 'and brought to the front'); eq(w.opened.length, 0);
    w = boot(); await w.click({ type }, undefined); eq(w.opened, ['https://app.example/panel/?tab=' + tab], 'no panel open: opens straight to ' + tab);
  }
  w = boot(); await w.click({}, undefined); eq(w.opened, ['https://app.example/panel/'], 'unknown alert opens the panel');
  // the member app shares the host: its windows are never focused or messaged in place of the panel
  w = boot(); w.clientsList.list = [w.mkClient('https://app.example/')]; await w.click({ type: 'withdrawal' }, undefined);
  eq([w.focused.length, w.posted.length, w.opened.length], [0, 0, 1], 'a member-app window is not mistaken for the admin panel');
}

// ───────────────────────── 3. the admin page ─────────────────────────
async function pageTests() {
  trace('page');
  let html = fs.readFileSync(__dirname + (built ? '/admin/index.html' : '/admin-src/index.html'), 'utf8');
  if (built) html = html.replace(/<script data-nx-core>([\s\S]*?)<\/script>/, (_, loader) =>
    '<script>' + zlib.inflateSync(Buffer.from(loader.match(/atob\("([A-Za-z0-9+/=]+)"\)/)[1], 'base64')).toString() + '</script>');
  async function page({ url = 'https://smartai-platform.com/admin/', permission = 'default', stored = {}, token = 'tok1', role = 'owner', swReady, fastTimers } = {}) {
    const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
    const S = { calls: [], messageHandlers: {}, onMessage: null, perm: permission, registerReply: { status: 'success' } };
    const dom = new JSDOM(html, { url, runScripts: 'dangerously', virtualConsole: vc, beforeParse(w) {
      w.fetch = async (u, o = {}) => {
        const path = String(u).replace(/^https?:\/\/[^/]+/, '').replace(/^\/k7x2(?=\/)/, ''); const body = o.body ? JSON.parse(o.body) : null; S.calls.push([path, body]);
        const base = { status: 'success', token: 't', username: 'owner', role, settings: {}, users: [], products: [], withdrawals: [], deposits: [], transactions: [], stats: {}, pendingWithdrawals: 0 };
        return { status: 200, ok: true, json: async () => (path === '/admin/push/register' ? S.registerReply : path === '/admin/push/test' && S.testReply ? S.testReply : path === '/admin/push/status' && S.statusReply ? S.statusReply : base) };
      };
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
      w.Notification = { get permission() { return S.perm; }, requestPermission: async () => { S.asked = true; return S.perm === 'denied' ? 'denied' : (S.perm = 'granted'); } };
      if (fastTimers) { const st = w.setTimeout.bind(w); w.setTimeout = (f, ms, ...a) => st(f, ms >= 10000 ? 150 : ms, ...a); }
      Object.defineProperty(w.navigator, 'serviceWorker', { configurable: true, value: { ready: swReady || Promise.resolve({}), controller: null, register: async () => ({ update: async () => {} }),
        addEventListener: (t, f) => { S.messageHandlers[t] = f; } } });
      w.firebase = { apps: [], initializeApp() { this.apps.push(1); }, messaging: () => ({ getToken: async () => S.token || token, onMessage: f => { S.onMessage = f; } }) };
      for (const [k, v] of Object.entries(stored)) w.localStorage.setItem(k, v);
    } });
    S.dom = dom; S.w = dom.window; S.errors = errors; S.token = token;
    await sleep(250);
    S.login = async () => { dom.window.document.getElementById('keyInput').value = 'k'; dom.window.document.getElementById('loginBtn').click(); await sleep(250); };
    S.toast = () => (dom.window.document.getElementById('adToast') || {}).textContent || '';
    S.pathCalls = p => S.calls.filter(c => c[0] === p);
    // The tab the member of staff is looking at, read from the page itself (the built bundle renames internals).
    S.tab = () => { const el = dom.window.document.querySelector('.tab.active'); return el ? el.dataset.tab : null; };
    return S;
  }
  // enabling: owner is told notifications are on; token and version remembered
  let P = await page(); await P.login();
  P.w.document.getElementById('pushBtn').click(); await sleep(250);
  ok(/Notifications on/.test(P.toast()) && !/Approve/.test(P.toast()), 'owner told notifications are on, with no mention of an Approve button: ' + P.toast() + ' ERRORS=' + JSON.stringify(P.errors) + ' CALLS=' + JSON.stringify(P.calls.map(c => c[0])));
  eq(P.pathCalls('/admin/push/register').length, 1); eq(P.pathCalls('/admin/push/register')[0][1], { token: 'tok1' });
  eq([P.w.localStorage.getItem('snow_admin_push_token'), P.w.localStorage.getItem('smartai_admin_push_ver'), P.w.localStorage.getItem('smartai_admin_push_key_version')], ['tok1', '2', 'v2']);
  ok(/Notify: on/.test(P.w.document.getElementById('pushBtn').textContent), 'button shows on');
  eq(P.pathCalls('/admin/push/test').length, 1, 'a test alert is sent to this device'); eq(P.pathCalls('/admin/push/test')[0][1], { token: 'tok1' });
  ok(/test alert was sent/.test(P.toast()), 'owner told a test alert was sent');
  eq(P.errors, [], 'no page errors'); P.w.close();
  // the server has no push key: said plainly, and no test alert is attempted
  P = await page(); P.registerReply = { status: 'success', pushReady: false, pushWhy: 'FIREBASE_SERVICE_ACCOUNT is not set' }; await P.login();
  P.w.document.getElementById('pushBtn').click(); await sleep(250);
  ok(/cannot send alerts yet/.test(P.toast()) && /FIREBASE_SERVICE_ACCOUNT/.test(P.toast()), 'a server with no push key is reported: ' + P.toast());
  eq(P.pathCalls('/admin/push/test').length, 0); P.w.close();
  // the test alert is refused by Google: the reason is shown
  P = await page(); P.testReply = { status: 'error', message: 'different Firebase project' }; await P.login();
  P.w.document.getElementById('pushBtn').click(); await sleep(250);
  ok(/test alert failed: different Firebase project/.test(P.toast()), 'a failed test alert is reported: ' + P.toast()); P.w.close();
  // Notify already on, server cannot send: told when the panel opens
  P = await page({ permission: 'granted', stored: { snow_admin_push_token: 'tok1', smartai_admin_push_ver: '2', smartai_admin_push_key_version: 'v2' } }); P.statusReply = { status: 'success', ready: false, why: 'no push key on the server' }; await P.login(); await sleep(150);
  ok(/alerts cannot be sent/.test(P.toast()) && /no push key/.test(P.toast()), 'opening the panel reports a server that cannot send: ' + P.toast()); P.w.close();
  // the service worker never becomes ready: Notify must not look dead
  P = await page({ swReady: new Promise(() => {}), fastTimers: true }); await P.login();
  P.w.document.getElementById('pushBtn').click(); await sleep(60);
  ok(/Enabling/.test(P.w.document.getElementById('pushBtn').textContent) && P.w.document.getElementById('pushBtn').disabled, 'immediate feedback while working');
  await sleep(700);
  ok(/did not become ready/.test(P.toast()), 'a hung service worker is reported, not waited on forever: ' + P.toast());
  ok(!P.w.document.getElementById('pushBtn').disabled && /^Notify$/.test(P.w.document.getElementById('pushBtn').textContent), 'button usable again'); eq(P.pathCalls('/admin/push/register').length, 0); P.w.close();
  // staff: plain message
  P = await page({ role: 'staff' }); await P.login(); P.w.document.getElementById('pushBtn').click(); await sleep(250);
  ok(/Notifications on\. A test alert was sent/.test(P.toast()) && !/Approve/.test(P.toast()), 'staff are not promised a button: ' + P.toast()); P.w.close();
  // blocked
  P = await page({ permission: 'denied' }); await P.login(); P.w.document.getElementById('pushBtn').click(); await sleep(150);
  ok(/blocked/.test(P.toast()), 'blocked notifications are explained: ' + P.toast()); eq(P.pathCalls('/admin/push/register').length, 0); ok(!P.asked, 'no pointless permission request'); P.w.close();
  // unsupported
  P = await page(); P.w.firebase = undefined; await P.login(); P.w.document.getElementById('pushBtn').click(); await sleep(150);
  ok(/script did not load/.test(P.toast()), 'missing Google script is named: ' + P.toast()); P.w.close();
  // messaging() itself refusing (private mode / in-app browser) gets its own reason
  P = await page(); { const f = P.w.firebase; P.w.firebase = Object.assign({}, f, { messaging(){ const e = new Error('x'); e.code = 'messaging/unsupported-browser'; throw e; } }); }
  await P.login(); P.w.document.getElementById('pushBtn').click(); await sleep(150);
  ok(/cannot do push/.test(P.toast()), 'unsupported browser is named: ' + P.toast()); P.w.close();
  // a device registered before this version silently registers again, once
  P = await page({ permission: 'granted', stored: { snow_admin_push_token: 'tok1' } }); await P.login(); await sleep(150);
  eq(P.pathCalls('/admin/push/register').length, 1, 'old registration upgraded without a prompt'); eq(P.pathCalls('/admin/push/unregister').length, 0, 'same token is not unregistered');
  eq([P.w.localStorage.getItem('smartai_admin_push_ver'), P.w.localStorage.getItem('smartai_admin_push_key_version')], ['2', 'v2']); ok(!P.asked && P.toast() === '', 'silent'); P.w.close();
  P = await page({ permission: 'granted', stored: { snow_admin_push_token: 'tok1', smartai_admin_push_ver: '2' } }); await P.login(); await sleep(150);
  eq(P.pathCalls('/admin/push/register').length, 0, 'an up-to-date device is left alone'); P.w.close();
  // a rotated token replaces the old one
  P = await page({ permission: 'granted', token: 'tok2', stored: { snow_admin_push_token: 'tok1', smartai_admin_push_ver: '2' } }); await P.login(); await sleep(150);
  eq(P.pathCalls('/admin/push/unregister')[0][1], { token: 'tok1', rotated: true }); eq(P.pathCalls('/admin/push/register')[0][1], { token: 'tok2' }); P.w.close();
  // an alert while the panel is in front
  P = await page({ permission: 'granted', stored: { snow_admin_push_token: 'tok1', smartai_admin_push_ver: '2' } }); await P.login();
  ok(typeof P.onMessage === 'function' || typeof P.w.firebase.messaging().onMessage === 'function', 'foreground handler registered');
  P.calls.length = 0;
  await P.onMessage({ data: { title: 'New withdrawal request', body: 'UGX 5,000 requested via MTN', type: 'withdrawal' } }); await sleep(150);
  ok(/New withdrawal request: UGX 5,000 requested via MTN/.test(P.toast()), 'data-only alert shown: ' + P.toast());
  ok(P.pathCalls('/admin/badges').length >= 1, 'badges refreshed so the new request is counted');
  await P.onMessage({ notification: { title: 'Old', body: 'older server' } }); ok(/Old: older server/.test(P.toast()), 'older-format alert still readable');
  // taps routed from the service worker
  const msg = P.messageHandlers.message; ok(typeof msg === 'function', 'listening for service worker messages');
  msg({ data: { type: 'smartai-admin-open', tab: 'withdrawals' } }); await sleep(100); eq(P.tab(), 'withdrawals', 'jumps to the withdrawals tab');
  msg({ data: { type: 'smartai-admin-open', tab: 'deposits' } }); await sleep(100); eq(P.tab(), 'deposits');
  msg({ data: { type: 'smartai-admin-open', tab: 'not-a-tab' } }); await sleep(50); eq(P.tab(), 'deposits', 'an unknown tab is ignored');
  P.calls.length = 0; msg({ data: { type: 'smartai-admin-refresh' } }); await sleep(100); ok(P.pathCalls('/admin/badges').length >= 1, 'refresh message refreshes');
  eq(P.errors, [], 'no page errors'); P.w.close();
  // signed out: messages do nothing
  P = await page(); const before = P.calls.length; P.messageHandlers.message({ data: { type: 'smartai-admin-open', tab: 'withdrawals' } }); await sleep(100);
  eq(P.calls.length, before, 'signed-out panel ignores it'); P.w.close();
  // opened from a tapped notification: straight to the tab, once
  P = await page({ url: 'https://smartai-platform.com/admin/?tab=withdrawals' }); await P.login();
  eq(P.tab(), 'withdrawals', 'opens on the tab the alert was about'); eq(P.w.location.search, '', 'and does not repeat on reload'); P.w.close();
  P = await page({ url: 'https://smartai-platform.com/admin/?tab=bogus' }); await P.login(); eq(P.tab(), 'dashboard', 'a bad ?tab= is ignored'); P.w.close();
}

(async () => {
  await serverTests(); await swTests(); await pageTests();
  console.log('PASS: admin push (' + checks + ' checks' + (built ? ', built admin' : ', source') + ')');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
