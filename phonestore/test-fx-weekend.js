'use strict';
process.env.PHONESTORE_REFERRAL_OPTIONAL = '1';   // these tests sign members up without an invitation code
// The weekend withdrawal fee follows each country's own timezone: the admin Countries list shows, per country, its time now, whether it is the weekend there and the fee in force. A fake clock
// (a preloaded Date) is set to Friday 23:30 UTC and Sunday 23:30 UTC, the two moments where the countries disagree.
//   node test-fx-weekend.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-fxweek-')), PORT = 3050 + Math.floor(Math.random() * 90), KEY = 'fxweek-admin-key-123456';
const base = 'http://127.0.0.1:' + PORT;
let checks = 0; const ok = (c, m, x) => { checks++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start(offsetMs) {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { NODE_OPTIONS: '--require ' + path.join(dir, 'fake-time.js'), FAKE_OFFSET_MS: String(offsetMs || 0), PORT: String(PORT), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let phoneN = 0; const ph = () => '077' + String(1000000 + (++phoneN) * 37).padStart(7, '0');
async function member() { const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return { tok: su.j.token, uid: su.j.uid }; }
const bal = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;

async function stop() { if (!child) return; const c = child; child = null; c.kill('SIGTERM'); await new Promise(r => { c.on('exit', r); setTimeout(r, 6000); }); }
// A moment on the real calendar: offset the fake clock so that "now" is the given UTC instant.
const at = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - Date.now();
async function countries(offset) {
  fs.writeFileSync(path.join(dir, 'fake-time.js'), "const off = " + offset + ", RD = Date; global.Date = class extends RD { constructor(...a) { if (a.length === 0) super(RD.now() + off); else super(...a); } static now() { return RD.now() + off; } };");
  await start(offset);
  const r = await J('POST', '/admin/settings/update', { settings: { withdrawFeePct: 10, weekendFeePct: 25 } }, null, true);
  const c = (await J('GET', '/admin/countries', undefined, null, true)).j.countries; await stop();
  return Object.fromEntries(c.map(x => [x.key, [x.localTime, x.weekend, x.feePct]]));
}
(async () => {
  try {
    // Friday 23:30 UTC (2026-12-04): Togo is still on Friday; Nigeria (UTC+1) and Uganda (UTC+3) are already on Saturday
    let c = await countries(at(2026, 12, 4, 23, 30));
    eq([c.tg, c.ng, c.ug, c.za, c.ci], [['23:30', false, 10], ['00:30', true, 25], ['02:30', true, 25], ['01:30', true, 25], ['23:30', false, 10]], 'Friday 23:30 UTC: the weekend fee already applies in Nigeria, Uganda and South Africa, not yet in Togo or Cote d\'Ivoire');
    // Sunday 23:30 UTC (2026-12-06): Togo is still on Sunday; the others have reached Monday
    c = await countries(at(2026, 12, 6, 23, 30));
    eq([c.tg, c.ng, c.ug, c.cm, c.bf], [['23:30', true, 25], ['00:30', false, 10], ['02:30', false, 10], ['00:30', false, 10], ['23:30', true, 25]], 'Sunday 23:30 UTC: the weekend fee has ended in Uganda, Nigeria and Cameroon, and still applies in Togo and Burkina Faso');
    // Wednesday: nobody
    c = await countries(at(2026, 12, 2, 12, 0));
    ok(Object.values(c).every(v => v[1] === false && v[2] === 10), 'Wednesday: no country is on the weekend fee');
    console.log('PASS: the weekend fee follows each country\'s own midnight (' + checks + ' checks)');
  } finally { await stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
})().catch(e => { console.log('FAIL', e && e.stack || e); try { child && child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
