process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Senegal
'use strict';
// One free Lucky Wheel spin every day, handed over the first time the app asks after 00:00 on the region's clock (Uganda time). A fake clock (a preloaded Date) puts the server at 23:58, then at 00:02.
//   node test-daily-wheel-spin.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-dailyspin-')), PORT = 3200 + Math.floor(Math.random() * 90), KEY = 'dailyspin-admin-key-12345';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start(offsetMs) {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { NODE_OPTIONS: '--require ' + path.join(dir, 'fake-time.js'), FAKE_OFFSET_MS: String(offsetMs || 0), PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let phoneN = 0; const ph = () => '077' + String(1000000 + (++phoneN) * 37).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; }
const bal = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;

async function stop() { if (!child) return; const c = child; child = null; c.kill('SIGTERM'); await new Promise(r => { c.on('exit', r); setTimeout(r, 6000); }); }
(async () => {
  fs.writeFileSync(path.join(dir, 'fake-time.js'), "const off = Number(process.env.FAKE_OFFSET_MS || 0), RD = Date; global.Date = class extends RD { constructor(...a) { if (a.length === 0) super(RD.now() + off); else super(...a); } static now() { return RD.now() + off; } };");
  // the clock starts at 23:58 on the region's clock (Uganda, UTC+3): the day is about to end
  const EAT = 3 * 3600000, intoDay = (Date.now() + EAT) % 86400000, off1 = (86400000 - 120000) - intoDay;
  await start(off1);
  try {
    let r = await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000 } }, null, true);
    const A = await member(), B = await member();
    r = await J('POST', '/admin/wheel/save', { enabled: true, slices: [500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000].map((x, i) => ({ reward: x, weight: [18, 16, 10, 22, 5, 12, 2, 10, 4, 1][i] })), perLocked: 1, perInvite: 1, perDay: 1 }, null, true); eq(r.s, 200, 'the owner turns on 1 free spin a day: ' + JSON.stringify(r.j).slice(0, 100));
    eq((await J('GET', '/admin/wheel', undefined, null, true)).j.perDay, 1, 'and reads it back');
    r = await J('GET', '/wheel/status', undefined, A.tok); eq([r.j.spins, r.j.perDay], [1, 1], 'a member opens the app: today\'s free spin is there');
    r = await J('GET', '/wheel/status', undefined, A.tok); eq(r.j.spins, 1, 'asking again the same day gives no second one');
    r = await J('POST', '/wheel/spin', {}, A.tok); eq([r.s, r.j.status], [200, 'success'], 'the member spins it');
    r = await J('GET', '/wheel/status', undefined, A.tok); eq(r.j.spins, 0, 'and today has no more');
    r = await J('POST', '/wheel/spin', {}, A.tok); eq([r.s, r.j.code], [400, 'NO_SPINS'], 'a second spin today is refused');
    ok(/00:00/.test(r.j.message), 'and says the next one comes at 00:00', r.j.message);
    r = await J('POST', '/admin/wheel/save', { enabled: true, slices: [500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000].map((x, i) => ({ reward: x, weight: [18, 16, 10, 22, 5, 12, 2, 10, 4, 1][i] })), perLocked: 1, perInvite: 1, perDay: 0 }, null, true);
    r = await J('GET', '/wheel/status', undefined, B.tok); eq(r.j.spins, 0, 'with the number set to 0 nobody is given one');
    await J('POST', '/admin/wheel/save', { enabled: true, slices: [500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000].map((x, i) => ({ reward: x, weight: [18, 16, 10, 22, 5, 12, 2, 10, 4, 1][i] })), perLocked: 1, perInvite: 1, perDay: 1, dailyNeedsPurchase: true }, null, true);
    r = await J('GET', '/wheel/status', undefined, B.tok); eq(r.j.spins, 0, 'with "only members who bought a product" a member with no purchase gets none');
    r = await J('POST', '/admin/wheel/save', { enabled: true, slices: [], perLocked: 1, perInvite: 1, perDay: 99 }, null, true); eq(r.s, 400, 'a bad slices list is refused as before');
    r = await J('POST', '/admin/wheel/save', { enabled: true, slices: [500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000].map((x, i) => ({ reward: x, weight: [18, 16, 10, 22, 5, 12, 2, 10, 4, 1][i] })), perLocked: 1, perInvite: 1, perDay: 99 }, null, true); eq(r.s, 400, 'more than 20 free spins a day is refused');
    await J('POST', '/admin/wheel/save', { enabled: true, slices: [500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000].map((x, i) => ({ reward: x, weight: [18, 16, 10, 22, 5, 12, 2, 10, 4, 1][i] })), perLocked: 1, perInvite: 1, perDay: 1, dailyNeedsPurchase: false }, null, true);
    const tokA = A.tok; await stop();
    // four minutes later it is past midnight: a new day
    await start(off1 + 240000);
    r = await J('GET', '/wheel/status', undefined, tokA); eq(r.j.spins, 1, 'after 00:00 the member is given the next day\'s free spin');
    r = await J('GET', '/wheel/status', undefined, tokA); eq(r.j.spins, 1, 'once');
    r = await J('GET', '/wheel/status', undefined, B.tok); eq(r.j.spins, 1, 'and a member who skipped the day gets today\'s (nothing is stored up for days they were away)');
    console.log('PASS: one free Lucky Wheel spin a day, given at 00:00 (' + checks + ' checks)');
  } finally { await stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child && child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
