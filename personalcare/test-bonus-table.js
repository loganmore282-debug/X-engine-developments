'use strict';
// The owner's bonus tables (team deposit, referrals, products) are set ONCE on the real server; a target that already existed keeps its id (nobody claims twice),
// and after that the owner's own edits are never overwritten.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-btab-')), PORT = 4600 + Math.floor(Math.random() * 90), KEY = 'btab-admin-key-123456', base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const boot = async () => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) }); child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/health')).ok) { await sleep(1200); return; } } catch (_) {} await sleep(250); } throw new Error('no start'); };
const down = async () => { child.kill('SIGTERM'); await sleep(1500); try { child.kill('SIGKILL'); } catch (_) {} await sleep(300); };
const adm = async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
const lists = async () => { const r = await adm('GET', '/admin/bonuses'); return r.j; };
(async () => {
  await boot(); let j = await lists();
  eq(j.bonuses.map(b => [b.target, b.reward]), [[20000, 750], [50000, 750], [75000, 1000], [100000, 1000], [150000, 1500], [200000, 2000], [250000, 2500]], 'team deposit bonuses follow the owner\'s table');
  eq(j.referralBonuses.map(b => [b.target, b.reward, !!b.needBought]), [[5, 800, false], [15, 1500, false], [25, 2500, false], [50, 4500, false], [100, 7500, false], [200, 10000, false]], 'referral bonuses follow the table');
  eq(j.productBonuses.map(b => [b.productKeys.join(), b.reward]), [['produitd', 500], ['produite', 1000], ['produitf', 2000], ['produitg', 4000], ['produith', 8000], ['produiti', 15000]], 'product bonuses follow the table (Product D to Product I)');
  const ids = new Set([...j.bonuses, ...j.referralBonuses, ...j.productBonuses].map(b => b.id)); eq(ids.size, 19, 'every bonus has its own id');
  const id20 = j.bonuses.find(b => b.target === 20000).id;
  // the owner changes one by hand: a restart must keep it
  let r = await adm('POST', '/admin/bonuses/save', { bonuses: j.bonuses.map(b => b.target === 20000 ? { id: b.id, target: 20000, reward: 900 } : b) }); eq(r.s, 200, 'the owner edits a bonus');
  await down(); await boot(); j = await lists(); eq(j.bonuses.find(b => b.target === 20000).reward, 900, 'a later edit by the owner is kept after a restart');
  // a database from before the table: another reward for the same target, no marker: the table is applied, the id stays
  await down();
  { const { openStore } = require('./localstore'), st = openStore({ dir, log: { log() {}, error() {}, warn() {} } }); await st.collection('meta').deleteOne({ _id: 'bonusTableEt1' }); await st.close(); }
  await boot(); j = await lists(); eq([j.bonuses.find(b => b.target === 20000).reward, j.bonuses.find(b => b.target === 20000).id], [750, id20], 'the table is applied once more only when its marker is missing, and a target keeps its id (no second claim)');
  console.log(`PASS: bonus tables (${n} checks)`); await down(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
