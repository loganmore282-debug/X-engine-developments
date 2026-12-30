'use strict';
// THE HOUSE FEE ON 2x GAMES IS 25% (owner, Dec 2026).  On a database that already has settings, the first start of this version sets it to 25% ONCE; after that the owner's own changes in Admin > Games stay.
// A brand-new database is not touched.   node test-matatu-fee25.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-fee-')), PORT = 5500 + Math.floor(Math.random() * 90), KEY = 'matatu-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '', child = null;
function boot() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1' }) });
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
}
const J = async (m, p, b, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
async function up() { for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start\n' + out.slice(-1500)); }
const SAVE = { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 8, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 30 };
const fee = async () => (await J('GET', '/admin/tapduel', undefined, true)).j.feePct;
async function restart() { child.kill('SIGKILL'); await sleep(500); boot(); await up(); await sleep(800); }
(async () => {
  boot(); await up(); await sleep(800);
  ok(!/house fee on 2x games was set to 25%/.test(out), 'a brand-new database is not touched (no settings yet)');
  let r = await J('POST', '/admin/tapduel/save', SAVE, true); eq(r.s, 200, 'the owner saves Games with a fee of 0'); eq(await fee(), 0, 'the fee is 0 now (the old state of the owner\'s database: settings saved, fee 0)');
  await restart();
  eq(await fee(), 25, 'the first start of this version on a database with settings sets the 2x house fee to 25%');
  ok(/house fee on 2x games was set to 25%/.test(out), 'and says so in the log');
  const pub = await J('GET', '/admin/tapduel', undefined, true); eq(pub.j.feePct, 25, 'the Games page of the admin reads 25');
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { feePct: 10 }), true); eq(r.s, 200, 'the owner then changes it to 10 in the admin'); eq(await fee(), 10, 'it is 10');
  await restart();
  eq(await fee(), 10, 'a later start never puts 25 back over the owner\'s own change');
  r = await J('POST', '/admin/tapduel/save', Object.assign({}, SAVE, { feePct: 0 }), true); await restart(); eq(await fee(), 0, 'not even a deliberate 0 is overwritten again');
  console.log(`all ${n} checks pass`); child.kill(); process.exit(0);
})().catch(e => { console.error('FAILED:', e.message || e); console.error(out.slice(-1500)); try { child.kill(); } catch (_) {} process.exit(1); });
