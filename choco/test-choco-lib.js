'use strict';
// Shared harness for the Choco FEATURE tests (points, lucky draw, VIP, salary, products, PIN, ...): the REAL server.js on a fresh local database, a stand-in for
// Firebase Auth (a token is "<uid>:<login email>"), and a controllable CLOCK (the child process's Date is shifted by the number in a file, so a test can
// move to "Sunday 23:59 in Abidjan" or "the draw time" without waiting).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function freePort() { return new Promise((res, rej) => { const s = require('net').createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
function harness(name, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'choco-' + name + '-')), KEY = 'feature-admin-key-123456';
  let PORT = 0, base = '';   // a free port is asked for from the system at start() (other test runs may be using the machine at the same time)
  const CLOCK = path.join(dir, 'clock.txt'); fs.writeFileSync(CLOCK, '0');
  const SA = (() => { const { privateKey } = require('crypto').generateKeyPairSync('rsa', { modulusLength: 2048 }); return JSON.stringify({ type: 'service_account', project_id: 'fixture-project', private_key_id: 'x', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), client_email: 'fixture@fixture-project.iam.gserviceaccount.com', client_id: '1' }); })();
  const STUB = path.join(dir, 'fake-firebase.js');
  fs.writeFileSync(STUB, `
const fs = require('fs'), Module = require('module'); const orig = Module._load;
// controllable clock: Date.now() / new Date() = real time + the milliseconds in the file
const RealDate = Date; let off = 0, last = 0;
const offset = () => { const n = RealDate.now(); if (n - last > 20) { last = n; try { off = Number(fs.readFileSync(${JSON.stringify(CLOCK)}, 'utf8')) || 0; } catch (_) { off = 0; } } return off; };
class FakeDate extends RealDate { constructor(...a) { if (a.length === 0) super(RealDate.now() + offset()); else super(...a); } static now() { return RealDate.now() + offset(); } }
global.Date = FakeDate;
const fake = {
  initializeApp() {}, credential: { cert: x => x }, apps: [],
  auth: () => ({
    verifyIdToken: async t => { const i = String(t).indexOf(':'); if (i < 1) { const e = new Error('bad token'); e.code = 'auth/argument-error'; throw e; }
      const now = Math.floor(FakeDate.now() / 1000); return { uid: t.slice(0, i), email: t.slice(i + 1), auth_time: now, iat: now, exp: now + 3600 }; },
    getUser: async uid => ({ uid, email: '' }), updateUser: async () => ({}), deleteUser: async () => ({}), listUsers: async () => ({ users: [] }), deleteUsers: async () => ({}),
  }),
  messaging: () => ({ sendEach: async () => ({ responses: [], successCount: 0, failureCount: 0 }) }),
};
Module._load = function (req, ...a) { return req === 'firebase-admin' ? fake : orig.call(this, req, ...a); };
`);
  let child = null, out = '', checks = 0;
  const h = { dir, get base() { return base; }, KEY, checks: () => checks, out: () => out };
  h.ok = (c, m, x) => { checks++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 500))); };
  h.eq = (a, b, m) => { checks++; try { assert.deepEqual(a, b); } catch (e) { throw new Error(m + ' -- got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b)); } };
  h.sleep = sleep;
  // NOTE: move the clock FORWARD only. The server caches a verified token (with its auth_time) and the member session policy rejects an auth_time that is in the future.
  h.setClock = ms => fs.writeFileSync(CLOCK, String(Math.round(ms)));            // shift the server's clock by ms
  h.setNow = iso => { const t = typeof iso === 'number' ? iso : Date.parse(iso); h.setClock(t - Date.now()); return sleep(60); };   // make the server believe it is `iso` (an absolute instant, e.g. 2026-09-13T20:59:50Z)
  h.start = async (env, keepDb) => {
    out = '';
    PORT = await freePort(); base = 'http://127.0.0.1:' + PORT;
    child = spawn(process.execPath, ['-r', STUB, 'server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), CHOCO_DATA_DIR: dir, DB_ENGINE: 'local', CHOCO_DB_FRESH: '1', MONGODB_URI: '', ADMIN_KEY: KEY, FIREBASE_SERVICE_ACCOUNT: SA, CHOCO_PDF_PLAIN: '1' }, env || {}) });
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    for (let i = 0; i < 160; i++) { try { const r = await fetch(base + '/health'); if (r.ok && (await r.json()).db === true) { await sleep(150); if (!opts.keep && !keepDb) for (const rk of ['ug', 'ci']) await h.admin('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, rk); return; } } catch (_) {} await sleep(250); }
    throw new Error('server did not start: ' + out.slice(-800));
  };
  // stop the server, change the database directly, start it again on the same data (the gateways cannot be reached from a test, so a recharge is written by hand)
  h.withDb = async fn => {
    await h.stop();
    const { openStore } = require('./localstore'), st = openStore({ dir, log: { log() {}, warn() {}, error() {} } });
    await fn(st); if (st.close) await st.close();
    await h.start({}, true);
  };
  h.addDeposit = (st, id, uid, rk, amt) => st.collection('pendingDeposits').insertOne({ _id: id, userId: uid, phone: '+x', network: null, amount: amt, ref: 'S' + id, marzReference: 'm-' + id, status: 'pending', provider: 'marzpay', commissionBasis: 'deposit', commissionPending: true, commissionPaidLevels: [], regionKey: rk, date: '01/01/2026', time: '10:00', createdAt: new Date() });
  h.stop = () => new Promise(r => { if (!child) return r(); child.once('exit', () => r()); child.kill('SIGTERM'); });
  h.call = async (method, p, body, token) => {
    const headers = {}; if (body) headers['content-type'] = 'application/json'; if (token) headers.authorization = 'Bearer ' + token;
    const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '', j = ct.includes('json') ? await r.json().catch(() => null) : null;
    return { s: r.status, j, r };
  };
  h.admin = (m, p, b, region) => h.call(m, p + (p.includes('?') ? '&' : '?') + 'region=' + (region || 'ug'), b, KEY);
  // members: UG(n) logs in as 2567700000nn, CI(n) as 07070000nn; tok() is the stand-in Firebase token
  h.UG = n => ({ uid: 'ug' + n, region: 'ug', email: '256770' + String(100000 + n) + '@choco-platform.com', phone: '0770' + String(100000 + n).slice(-6) });
  h.CI = n => ({ uid: 'ci' + n, region: 'ci', email: '0707' + String(100000 + n).slice(-6) + '@choco-platform.com', phone: '0707' + String(100000 + n).slice(-6) });
  h.tok = m => m.uid + ':' + m.email;
  h.get = (m, p) => h.call('GET', p, null, h.tok(m));
  h.post = (m, p, b) => h.call('POST', p, b || {}, h.tok(m));
  // sign a member up (profile + registration) and optionally credit the wallet; returns the member with .id and .refCode
  h.signup = async (m, opts2 = {}) => {
    let r = await h.call('POST', '/account/create-profile', { phone: m.phone }, h.tok(m)); h.ok(r.s === 200, 'create-profile ' + m.uid, r.j);
    r = await h.call('POST', '/register', { phone: m.phone, referralCode: opts2.ref || undefined }, h.tok(m)); h.ok(r.s === 200, 'register ' + m.uid, r.j);
    if (opts2.fund) { r = await h.admin('POST', '/admin/deposit', { userId: m.uid, amount: opts2.fund }, m.region); h.ok(r.s === 200, 'fund ' + m.uid, r.j); }
    const a = (await h.get(m, '/account')).j.account; m.refCode = a.referralCode; return m;
  };
  h.balance = async m => (await h.get(m, '/account')).j.account.walletBalance;
  h.account = async m => (await h.get(m, '/account')).j.account;
  // skip a gap in the admin's own 10 second credit debounce when the same member must be funded twice
  h.fundAgain = async (m, amount) => { await sleep(10100); const r = await h.admin('POST', '/admin/deposit', { userId: m.uid, amount }, m.region); h.ok(r.s === 200, 'fund again', r.j); };
  h.cfg = async (m, region, section, value) => { const r = await h.admin('POST', '/admin/features/config', { section, value }, region); h.ok(r.s === 200, 'save ' + section + ' config', r.j); return r; };
  h.fullConfig = async region => (await h.admin('GET', '/admin/features/config', null, region)).j;
  h.uniq = () => 'rq' + require('crypto').randomBytes(8).toString('hex');
  h.finish = async (title) => { await h.stop(); console.log('PASS ' + title + ': ' + checks + ' checks'); };
  h.fail = async (e) => { console.error('FAIL', e && e.stack || e); console.error('--- server log tail ---\n' + out.slice(-1500)); await h.stop(); process.exit(1); };
  return h;
}
module.exports = { harness, sleep };
