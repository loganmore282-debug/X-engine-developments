/* CHRONOVA ON THE VPS DATABASE
   Boots the REAL server.js with the REAL db.js on the VPS's own database (localstore.js, a journal on disk) in a child process, with Firebase
   auth stubbed, and proves what the move to the VPS depends on: every request the app makes works on that database; a purchase and a withdrawal
   keep their money right; the daily check-in pays once under parallel taps; data survives a clean stop AND a kill -9 (the journal is replayed);
   a backup file is written on demand; the GitHub deploy webhook only answers a correctly signed push to the deploy branch; and a server that has
   no ENGINE.json and no MONGODB_URI refuses to start (a new empty folder can never be mistaken for the real database).

   Run:  node test-vps-db.js            (exits 0 = all green)   */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');

// ── CHILD MODE: the server itself, with Firebase stubbed ──
if (process.argv[2] === 'server') { require('./server.js'); return; }   // the real server: sign-in is Chronova's own on the VPS database, no Firebase involved

const PORT = 3993, BASE = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'chronova-vps-'));
const DATA = path.join(TMP, 'data'), BAK = path.join(TMP, 'backups');
const SECRET = 'webhook-secret-for-the-test';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function baseEnv(extra) {
  const e = Object.assign({}, process.env, {
    ADMIN_KEY: 'test-admin-key',
    MARZPAY_KEY: 'dGVzdDp0ZXN0', PORT: String(PORT), BIND_HOST: '127.0.0.1', DEPLOY_WEBHOOK_SECRET: SECRET, DEPLOY_BRANCH: 'claude/chronova-build',
    CHRONOVA_DATA_DIR: DATA, CHRONOVA_BACKUP_DIR: BAK, DEPLOY_GIT_DIR: path.join(TMP, 'no-such-git-dir'), DEPLOY_APP_DIR: path.join(TMP, 'no-such-git-dir'),
  }, extra || {});
  delete e.MONGODB_URI; delete e.DB_ENGINE; delete e.CHRONOVA_DB_FRESH; delete e.FIREBASE_API_KEY; delete e.FIREBASE_SERVICE_ACCOUNT; delete e.AUTH_MODE;
  return Object.assign(e, extra || {});
}
let child = null, logs = '';
function start(extraEnv) {
  logs = '';
  child = spawn(process.execPath, [__filename, 'server'], { cwd: __dirname, env: baseEnv(extraEnv), stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', d => { logs += d; }); child.stderr.on('data', d => { logs += d; });
  return child;
}
// waits for the child to exit; a child that is still running after `ms` is reported as 'still running' (a server that was meant to refuse but kept going)
const exited = (c, ms = 15000) => new Promise(r => { if (c.exitCode !== null) return r(c.exitCode); const t = setTimeout(() => { try { c.kill('SIGKILL'); } catch (_) {} r('still running'); }, ms); c.once('exit', (code, sig) => { clearTimeout(t); r(code === null ? 'signal:' + sig : code); }); });
async function up() { for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/health'); if (r.ok) return true; } catch (_) {} await sleep(250); } return false; }
// members: label -> { phone, uid, token }  (created through the real /auth/register; the session survives restarts because it is in the VPS database)
const members = {};
async function join(label, phone) {
  const r = await (await fetch(BASE + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, password: 'secret12' }) })).json();
  members[label] = { phone, uid: r.uid, token: r.customToken }; return r;
}
async function call(method, p, { uid, body, headers } = {}) {
  const h = Object.assign({ 'Content-Type': 'application/json' }, headers || {}); if (uid) h.Authorization = 'Bearer ' + (members[uid] ? members[uid].token : 'no-such-member');
  const r = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { code: r.status, body: j || {} };
}
const AD = { adminKey: 'test-admin-key' };
const user = async uid => (await call('GET', '/account', { uid })).body;

(async () => {
  console.log('\n── 1. A server with no ENGINE.json and no MONGODB_URI refuses to start');
  let c = start({});
  const code0 = await exited(c);
  check('it exits with an error instead of creating an empty database', typeof code0 === 'number' && code0 !== 0 && /MONGODB_URI env var not set/.test(logs), { code0, logs: logs.slice(-200) });
  check('and no data folder was created', !fs.existsSync(path.join(DATA, 'ENGINE.json')));

  console.log('\n── 2. A new database on the VPS: boot, and the money flows');
  // What deploy/first-setup.sh does on a new VPS: writes ENGINE.json, but only into an empty folder.
  process.env.CHRONOVA_DATA_DIR = DATA; process.env.CHRONOVA_BACKUP_DIR = BAK;
  const dbengine = require('./dbengine');
  const ini = dbengine.initFresh('chronova', { note: 'test' });
  check('a new database is created in an empty folder', ini.ok && ini.created && fs.existsSync(path.join(DATA, 'ENGINE.json')), ini);
  const ini2 = dbengine.initFresh('chronova', {});
  check('asking again changes nothing (already there)', ini2.ok && ini2.already === true, ini2);
  c = start({});
  check('the server comes up on the VPS database with no other setting', await up(), logs.slice(-300));
  check('the log says it is using the VPS', /Database: the VPS/.test(logs), logs.slice(0, 300));
  const H = await call('GET', '/health'); check('/health is ok', H.code === 200 && H.body.status === 'ok', H);

  await call('POST', '/admin/settings/update', { body: { ...AD, welcomeBonus: 5000 } });
  await call('POST', '/admin/products/save', { body: { ...AD, label: 'Casio', key: 'casio', price: 25000, expectedReturn: 750000, cycle: 120 } });
  const j1 = await join('u1', '771000001'), j2 = await join('u2', '771000002');
  check('two members sign up with Chronova\'s own sign-in (no Firebase on this server)', j1.status === 'success' && j2.status === 'success' && /^lt_/.test(j1.customToken || ''), [j1, j2]);
  let r = await call('POST', '/account/create-profile', { uid: 'u1', body: { username: 'alice', phone: '0771000001' } });
  check('a profile can be created', r.body.status === 'success', r.body);
  r = await call('POST', '/register', { uid: 'u1', body: { referralCode: '' } });
  check('registration pays the welcome bonus', r.body.welcomeBonus === 5000, r.body);
  await call('POST', '/account/create-profile', { uid: 'u2', body: { username: 'bob', phone: '0771000002' } });
  const acc1 = (await user('u1')).account || {};
  r = await call('POST', '/register', { uid: 'u2', body: { referralCode: acc1.referralCode } });
  check('a referral links bob under alice', r.body.referrerId === members.u1.uid, r.body);
  await call('POST', '/admin/deposit', { body: { ...AD, userId: members.u2.uid, amount: 100000, note: 'seed' } });
  r = await call('POST', '/invest/create', { uid: 'u2', body: { tierKey: 'casio' } });
  check('bob buys a watch', r.body.status === 'success', r.body);
  await sleep(600);
  const a1 = (await user('u1')).account || {};
  check('alice has her 5,000 bonus plus the 30% level-1 commission on bob\'s 100,000 recharge (30,000)', a1.walletBalance === 35000, a1.walletBalance);
  const b1 = (await user('u2')).account || {};
  check('bob paid 25,000 from 105,000', b1.walletBalance === 80000, b1.walletBalance);

  console.log('\n── 3. The daily check-in is paid once, even with 10 parallel taps');
  const taps = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/checkin', { uid: 'u1' })));
  check('exactly one tap is paid', taps.filter(x => x.body.status === 'success').length === 1, taps.map(x => x.code));
  const a2 = (await user('u1')).account || {};
  check('alice got 500 once', a2.walletBalance === 35500, a2.walletBalance);

  console.log('\n── 4. A withdrawal request');
  await call('POST', '/account/add-bank', { uid: 'u2', body: { phone: '771000002', holderName: 'Bob Test', network: 'MTN' } });
  r = await call('POST', '/withdraw/request', { uid: 'u2', body: { amount: 20000, phone: '771000002' } });
  check('it is accepted and held', r.body.status === 'success', r.body);
  const b2 = (await user('u2')).account || {};
  check('bob\'s balance dropped by 20,000', b2.walletBalance === 60000, b2.walletBalance);
  const stats = await call('POST', '/admin/stats', { body: AD });
  check('the admin dashboard reads the whole database', stats.body.status === 'success', stats.body);

  console.log('\n── 5. A backup on demand');
  c.kill('SIGUSR2'); await sleep(1500);
  const bfiles = fs.existsSync(BAK) ? fs.readdirSync(BAK).filter(f => /\.jsonl(\.gz)?$/.test(f)) : [];
  check('a backup file was written', bfiles.length >= 1 && /Backup written/.test(logs), { bfiles, logs: logs.slice(-200) });

  console.log('\n── 6. A clean stop keeps everything');
  c.kill('SIGTERM'); const codeStop = await exited(c);
  check('the server stops by itself (graceful)', codeStop === 0, codeStop);
  c = start({}); // no overrides: the folder alone must be enough now
  const upAgain = await up();
  check('it starts again on the same folder with no extra settings', upAgain, logs.slice(-300));
  const a3 = (await user('u1')).account || {}, b3 = (await user('u2')).account || {};
  check('alice\'s balance is the same after the restart', a3.walletBalance === 35500, a3.walletBalance);
  check('bob\'s balance is the same after the restart', b3.walletBalance === 60000, b3.walletBalance);
  const again = await call('POST', '/checkin', { uid: 'u1' });
  check('today\'s check-in is still remembered', again.body.alreadyDone === true, again.body);

  console.log('\n── 7. kill -9 right after a write: the journal brings it back');
  await call('POST', '/admin/deposit', { body: { ...AD, userId: members.u2.uid, amount: 7000, note: 'before the crash' } });
  c.kill('SIGKILL'); await exited(c);
  c = start({});
  check('it starts again after a hard kill', await up(), logs.slice(-300));
  const b4 = (await user('u2')).account || {};
  check('the deposit made just before the kill is still there (67,000)', b4.walletBalance === 67000, b4.walletBalance);

  console.log('\n── 8. The GitHub deploy webhook');
  const payload = JSON.stringify({ ref: 'refs/heads/claude/chronova-build', commits: [] });
  const sign = (b, s) => 'sha256=' + crypto.createHmac('sha256', s || SECRET).update(b).digest('hex');
  r = await call('POST', '/deploy/webhook', { body: payload, headers: { 'x-github-event': 'push' } });
  check('no signature: refused', r.code === 401, r);
  r = await call('POST', '/deploy/webhook', { body: payload, headers: { 'x-github-event': 'push', 'x-hub-signature-256': sign(payload, 'wrong') } });
  check('wrong signature: refused', r.code === 401, r);
  const ping = JSON.stringify({ zen: 'x' });
  r = await call('POST', '/deploy/webhook', { body: ping, headers: { 'x-github-event': 'ping', 'x-hub-signature-256': sign(ping) } });
  check('a signed ping gets pong', r.body.message === 'pong', r);
  const other = JSON.stringify({ ref: 'refs/heads/main' });
  r = await call('POST', '/deploy/webhook', { body: other, headers: { 'x-github-event': 'push', 'x-hub-signature-256': sign(other) } });
  check('a push to another branch is ignored', r.body.status === 'ignored', r.body);
  r = await call('POST', '/deploy/webhook', { body: payload, headers: { 'x-github-event': 'push', 'x-hub-signature-256': sign(payload) } });
  check('a signed push to the deploy branch starts a deploy', r.body.status === 'success' && /Deploy started/.test(r.body.message), r.body);
  await sleep(1200);
  check('the deploy ran its commands (and failed harmlessly here: no git folder)', /Auto-deploy: pulling claude\/chronova-build/.test(logs), logs.slice(-300));
  const big = JSON.stringify({ ref: 'refs/heads/claude/chronova-build', pad: 'x'.repeat(200000) });
  r = await call('POST', '/deploy/webhook', { body: big, headers: { 'x-github-event': 'push', 'x-hub-signature-256': sign(big) } });
  check('a large push payload (200 kB) is accepted when signed', r.body.status === 'success', r.code);

  console.log('\n── 9. The app talks to the server only on the loopback address when BIND_HOST is set');
  let reachableFromOutside = false;
  const ext = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
  if (ext) { try { await fetch('http://' + ext.address + ':' + PORT + '/health', { signal: AbortSignal.timeout(1500) }); reachableFromOutside = true; } catch (_) {} }
  check('the server does not answer on the outside address', !reachableFromOutside);

  c.kill('SIGTERM'); await exited(c);
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SUITE CRASH:', e); try { child && child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
