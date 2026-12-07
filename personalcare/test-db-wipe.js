'use strict';
// RESET DATABASE (owner only) on the real server in a child process: preview, the guards (wrong key, wrong words, no choice, no login), a reset of members
// and money that leaves the setup, the markers and the admin log alone, a backup of the WHOLE database that can be read back, and the restart.
//   node test-db-wipe.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-wipe-')), bdir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-wipe-bk-')), PORT = 5200 + Math.floor(Math.random() * 90), KEY = 'wipe-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
let child = null, exited = false;
async function start() {
  exited = false;
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, PERSONALCARE_BACKUP_DIR: bdir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.on('exit', () => { exited = true; }); child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  await start();
  try {
    // some members, money and setup
    const A = await J('POST', '/auth/signup', { phone: '771110001', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, A.j.token);
    const B = await J('POST', '/auth/signup', { phone: '771110002', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, B.j.token);
    await J('POST', '/admin/deposit', { userId: A.j.uid, amount: 50000, note: 'wipe test' }, null, true);
    await J('POST', '/admin/settings/update', { settings: { minDeposit: 12345 } }, null, true);
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Wave', accountNumber: '77 100 01 11', accountName: 'PersonalCare Wave' }, null, true);

    // only the owner may look or delete
    eq((await J('GET', '/admin/database/preview')).s, 401, 'no login: no preview');
    eq((await J('GET', '/admin/database/preview', undefined, A.j.token)).s, 401, 'a member cannot look');
    const pv = await J('GET', '/admin/database/preview', undefined, null, true);
    ok(pv.s === 200 && pv.j.phrase === 'RESET DATABASE', 'the owner sees the preview and the words to type');
    const cols = pv.j.collections, by = n => cols.find(c => c.name === n) || { count: 0 };
    ok(by('users').group === 'members' && by('users').count >= 2, 'users are members and counted');
    ok(by('settings').group === 'setup' && by('payChannels').group === 'setup', 'settings and payment methods are setup');
    ok(cols.filter(c => c.group === 'system').every(c => ['meta', 'adminAuditLog', 'adminSessions', 'securityEvents'].includes(c.name)), 'the system group is only the protected collections');

    // the guards
    const go = (b, tok, adm) => J('POST', '/admin/database/delete', b, tok, adm);
    eq((await go({ key: KEY, phrase: 'RESET DATABASE', groups: ['members'] })).s, 401, 'no login: refused');
    eq((await go({ key: KEY, phrase: 'RESET DATABASE', groups: ['members'] }, A.j.token)).s, 401, 'a member is refused');
    eq((await go({ key: KEY, phrase: 'reset', groups: ['members'] }, null, true)).s, 400, 'the words must match exactly');
    eq((await go({ key: KEY, phrase: 'RESET DATABASE', groups: [] }, null, true)).s, 400, 'something must be chosen');
    eq((await go({ key: KEY, phrase: 'RESET DATABASE', groups: ['system'] }, null, true)).s, 400, 'the system group cannot be chosen');
    eq((await go({ key: 'wrong-key', phrase: 'RESET DATABASE', groups: ['members'] }, null, true)).s, 401, 'the admin key must be typed again, and right');
    eq((await J('GET', '/account', undefined, A.j.token)).s, 200, 'nothing was deleted by the refusals');

    // reset members and money only
    const r = await go({ key: KEY, phrase: 'RESET DATABASE', groups: ['members'] }, null, true);
    ok(r.s === 200 && r.j.status === 'success' && r.j.restarting === true, 'the reset is accepted', r);
    ok(r.j.deleted.users >= 2, 'the members are deleted');
    ok(!('settings' in r.j.deleted) && !('meta' in r.j.deleted) && !('adminAuditLog' in r.j.deleted), 'setup and system collections are not touched');
    // the backup: the WHOLE database, complete
    const files = fs.readdirSync(r.j.backupDir).filter(f => /^backup-.*\.jsonl\.gz$/.test(f));
    eq(files.length, 1, 'one backup file');
    const lines = zlib.gunzipSync(fs.readFileSync(path.join(r.j.backupDir, files[0]))).toString('utf8').split('\n').filter(Boolean);
    const last = JSON.parse(lines[lines.length - 1]);
    ok(last.end === true && last.n === lines.length - 1, 'the backup is complete (closing line matches the number of documents)');
    ok(lines.some(l => l.includes('"c":"users"')) && lines.some(l => l.includes('"c":"settings"')), 'the backup holds members AND setup (the whole database)');
    ok(fs.existsSync(path.join(r.j.backupDir, 'README.txt')), 'a README says how to put it back');
    // the process restarts itself (pm2 starts it again in production)
    for (let i = 0; i < 40 && !exited; i++) await sleep(250);
    ok(exited, 'the process restarts itself after the reset');
    await start();
    eq((await J('POST', '/auth/login', { phone: '771110001', password: 'secret12' })).s >= 400, true, 'the old member cannot sign in any more');
    const st = (await J('GET', '/admin/settings', undefined, null, true)).j.settings;
    eq(st.minDeposit, 12345, 'the settings the owner made are still there');
    const log = (await J('GET', '/admin/audit-log', undefined, null, true));
    ok(log.s === 200 && JSON.stringify(log.j).includes('database_reset'), 'the reset is written in the admin log', log.s);
    console.log(`PASS: reset database (${checks} checks)`);
  } finally { try { child.kill('SIGKILL'); } catch (_) {} try { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(bdir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.error(e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
