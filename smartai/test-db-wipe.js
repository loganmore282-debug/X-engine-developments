'use strict';
// Owner's "Delete database": db-wipe.js against an in-memory MongoDB-shaped database, and the REAL route source (owner only, admin key + words + groups,
// backup first, nothing deleted if the backup fails, system collections never touched, restart asked for, audit written).
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib'), assert = require('node:assert/strict');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
const wipe = require('./db-wipe');
function fakeDb(data) {
  const cols = new Map(Object.entries(data).map(([k, rows]) => [k, rows.map(r => ({ ...r }))]));
  return { cols,
    listCollections: () => ({ toArray: async () => [...cols.keys()].map(name => ({ name })) }),
    collection: name => ({
      countDocuments: async () => (cols.get(name) || []).length,
      find: () => ({ async *[Symbol.asyncIterator]() { for (const d of [...(cols.get(name) || [])]) yield d; } }),
      deleteMany: async () => { const k = (cols.get(name) || []).length; cols.set(name, []); return { deletedCount: k }; } }) };
}
const seed = () => ({
  users: [{ _id: 'u1', phone: '7701', balance: 5 }, { _id: 'u2', phone: '7702', balance: 9 }], transactions: [{ _id: 't1', userId: 'u1', amount: 5 }], pendingDeposits: [{ _id: 'd1' }], authAccounts: [{ _id: 'a1' }], publicIds: [{ _id: 'p1' }], brandNewThing: [{ _id: 'x1' }],
  settings: [{ _id: 'main', brandName: 'Smart AI' }], products: [{ _id: 'pr1', price: 10 }], adminUsers: [{ _id: 'staff1' }],
  meta: [{ _id: 'referralCode6' }], adminAuditLog: [{ _id: 'l1' }], adminSessions: [{ _id: 's1' }], securityEvents: [{ _id: 'e1' }] });
(async () => {
  eq(wipe.groupOf('users'), 'members', 'users are members'); eq(wipe.groupOf('brandNewThing'), 'members', 'an unknown collection counts as members (and is named in the preview)');
  eq(wipe.groupOf('settings'), 'setup', 'settings are setup'); eq(wipe.groupOf('meta'), 'system', 'meta is system'); eq(wipe.groupOf('adminAuditLog'), 'system', 'the admin log is system');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wipe-'));
  // preview
  let db = fakeDb(seed()); const pv = await wipe.preview(db); eq(pv.find(r => r.name === 'users'), { name: 'users', group: 'members', count: 2 }, 'preview counts'); ok(pv.find(r => r.name === 'brandNewThing').group === 'members', 'unknown listed');
  // members only
  let out = await wipe.backupAndDelete(db, ['members'], base, 'T1');
  eq(db.cols.get('users'), [], 'users emptied'); eq(db.cols.get('transactions'), [], 'transactions emptied'); eq(db.cols.get('brandNewThing'), [], 'unknown collection emptied');
  eq(db.cols.get('settings').length, 1, 'settings kept'); eq(db.cols.get('products').length, 1, 'products kept'); eq(db.cols.get('adminUsers').length, 1, 'staff kept');
  for (const k of ['meta', 'adminAuditLog', 'adminSessions', 'securityEvents']) eq(db.cols.get(k).length, 1, k + ' is never deleted');
  const saved = zlib.gunzipSync(fs.readFileSync(path.join(base, 'T1', 'users.ndjson.gz'))).toString().trim().split('\n').map(l => JSON.parse(l));
  eq(saved.map(d => d._id), ['u1', 'u2'], 'the backup holds every deleted member, one per line'); ok(fs.existsSync(path.join(base, 'T1', 'README.txt')), 'readme'); ok(!fs.existsSync(path.join(base, 'T1', 'settings.ndjson.gz')), 'kept collections are not copied');
  eq(out.deleted.users, 2, 'deleted counts reported');
  // setup only, and both
  db = fakeDb(seed()); await wipe.backupAndDelete(db, ['setup'], base, 'T2'); eq(db.cols.get('users').length, 2, 'setup only: members stay'); eq(db.cols.get('settings'), [], 'setup only: settings emptied'); eq(db.cols.get('meta').length, 1, 'meta stays');
  db = fakeDb(seed()); await wipe.backupAndDelete(db, ['members', 'setup'], base, 'T3'); eq([...db.cols.entries()].filter(([k, v]) => v.length && !wipe.SYSTEM.includes(k)).length, 0, 'both: everything but system is empty');
  // a backup that cannot be written deletes nothing
  db = fakeDb(seed()); const blocker = path.join(base, 'file'); fs.writeFileSync(blocker, 'x');
  await assert.rejects(() => wipe.backupAndDelete(db, ['members'], blocker, 'T4')); n++; eq(db.cols.get('users').length, 2, 'no backup folder: nothing deleted');

  // the route
  const src = fs.readFileSync(__dirname + '/server.js', 'utf8'), a = src.indexOf("app.get('/admin/database/preview'"), b = src.indexOf("app.post('/admin/user/delete'", a); ok(a > 0 && b > a, 'markers');
  const routeSrc = src.slice(a, b);
  const build = (opts = {}) => {
    const mdb = fakeDb(seed()); const routes = {}; const app = { get: (p, h) => routes['GET ' + p] = h, post: (p, h) => routes['POST ' + p] = h };
    const audit = []; let restarts = 0, fails = 0, cleared = 0, running = false;
    const guard = { locked: () => opts.locked || false, fail: () => fails++, clear: () => cleared++ };
    const db = { collection: () => ({ add: async d => { audit.push(d); } }) };
    const factory = new Function('app', 'db', 'verifyOwner', 'dbWipe', 'dbHandle', 'ADMIN_KEY', 'ADMIN_TOTP_SECRET', 'totp', 'safeEqual', 'ownerKeyGuard', 'ownerKeyGlobalGuard', 'FieldValue', 'dbWipeRestart', 'process',
      'let _lastTotpStep = -1; let _dbWipeRunning = false;\n' + routeSrc + '\nreturn { running: () => _dbWipeRunning };');
    const st = factory(app, db, req => req.__owner === true, wipe, () => mdb, 'KEY123', opts.totpSecret || '', { verify: (s, c) => ({ ok: c === '111111', step: 5 }) }, (x, y) => x === y, guard, guard, { serverTimestamp: () => 'ts' }, () => restarts++, { env: { SMARTAI_BACKUP_DIR: opts.dir || path.join(base, 'route') } });
    const call = async (method, p, body, owner = true) => { const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(x) { this.body = x; return this; } }; await routes[method + ' ' + p]({ body, __owner: owner, ip: '1.1.1.1', adminUser: { username: 'owner' } }, res); return res; };
    return { mdb, call, audit, st, get restarts() { return restarts; }, get fails() { return fails; } };
  };
  const good = { key: 'KEY123', phrase: 'DELETE DATABASE', groups: ['members'] };
  let t = build(), r;
  r = await t.call('GET', '/admin/database/preview', null, false); eq(r.code, 401, 'staff cannot even preview');
  r = await t.call('GET', '/admin/database/preview'); eq(r.code, 200, 'owner previews'); ok(r.body.collections.some(c => c.name === 'users' && c.count === 2) && r.body.phrase === 'DELETE DATABASE' && r.body.needsCode === false, 'preview body');
  r = await t.call('POST', '/admin/database/delete', good, false); eq(r.code, 401, 'staff cannot delete'); eq(t.mdb.cols.get('users').length, 2, 'nothing deleted');
  r = await t.call('POST', '/admin/database/delete', { ...good, phrase: 'delete database' }); eq(r.code, 400, 'the words must be exact (capitals)');
  r = await t.call('POST', '/admin/database/delete', { ...good, groups: [] }); eq(r.code, 400, 'choose something'); r = await t.call('POST', '/admin/database/delete', { ...good, groups: ['meta', 'system'] }); eq(r.code, 400, 'system cannot be chosen: only members / setup are accepted');
  r = await t.call('POST', '/admin/database/delete', { ...good, key: 'wrong' }); eq(r.code, 401, 'wrong key refused'); eq(t.fails, 2, 'and counted against both lock-outs (this address, and everyone)'); eq(t.mdb.cols.get('users').length, 2, 'nothing deleted');
  t = build({ locked: true }); r = await t.call('POST', '/admin/database/delete', good); eq(r.code, 429, 'a locked address is refused'); eq(t.mdb.cols.get('users').length, 2, 'nothing deleted');
  t = build({ totpSecret: 'SECRET' }); r = await t.call('POST', '/admin/database/delete', good); eq(r.code, 401, 'authenticator code required when configured'); eq(r.body.code, 'TOTP_REQUIRED', 'says so'); eq(t.mdb.cols.get('users').length, 2, 'nothing deleted');
  r = await t.call('POST', '/admin/database/delete', { ...good, totp: '111111' }); eq(r.code, 200, 'right code goes through');
  t = build(); r = await t.call('POST', '/admin/database/delete', good);
  eq(r.code, 200, 'delete works'); ok(r.body.restarting && /route/.test(r.body.backupDir), 'reports the backup folder and the restart'); eq(t.restarts, 1, 'the restart was asked for once'); eq(t.mdb.cols.get('users'), [], 'members gone'); eq(t.mdb.cols.get('settings').length, 1, 'setup kept');
  eq(t.audit.length, 1, 'audit written'); eq(t.audit[0].action, 'database_deleted', 'as database_deleted'); ok(fs.existsSync(path.join(r.body.backupDir, 'users.ndjson.gz')), 'the backup file exists');
  r = await t.call('POST', '/admin/database/delete', good); eq(r.code, 409, 'a second click while it runs (before the restart) is refused'); eq(t.restarts, 1, 'no second restart');
  t = build({ dir: blocker }); r = await t.call('POST', '/admin/database/delete', good); eq(r.code, 500, 'backup impossible -> refused'); ok(/Nothing was deleted/.test(r.body.message), 'says nothing was deleted'); eq(t.mdb.cols.get('users').length, 2, 'members still there'); eq(t.restarts, 0, 'no restart'); eq(t.audit[0].action, 'database_delete_failed', 'failure logged'); eq(t.st.running(), false, 'and the system is open again');
  // wiring
  ok(/dbHandle/.test(fs.readFileSync(__dirname + '/db.js', 'utf8')), 'db.js hands out the handle'); ok(/_dbWipeRunning && req\.path !== '\/health' && !req\.path\.startsWith\('\/admin\/'\)/.test(src), 'members are told to wait while it runs');
  const adm = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8'); ok(/id="dbWipeOpen"/.test(adm) && /SESSION_ROLE==='owner'\?`<h2 class="sec" style="color:var\(--danger\)">Delete database/.test(adm), 'the panel shows it to the owner only'); ok(/\/admin\/database\/delete/.test(adm) && /dwPhrase/.test(adm), 'and asks for the words');
  console.log('test-db-wipe: ' + n + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
