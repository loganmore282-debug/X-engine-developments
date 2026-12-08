'use strict';
// The owner's table (Produit A to Produit L, 90 days) on the REAL server: every product's price, daily income and total income match the table,
// "Replace" hides every other product and is owner only.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-starter-')), PORT = 4300 + Math.floor(Math.random() * 90), KEY = 'starter-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const TABLE = [['Produit A', 3000, 1000, 90000], ['Produit B', 6000, 2060, 185400], ['Produit C', 10000, 3380, 304200], ['Produit D', 20000, 6700, 603000], ['Produit E', 50000, 17500, 1575000], ['Produit F', 80000, 28800, 2592000],
  ['Produit G', 150000, 57000, 5130000], ['Produit H', 300000, 120000, 10800000], ['Produit I', 500000, 225000, 20250000], ['Produit J', 900000, 350000, 31500000], ['Produit K', 1200000, 480000, 43200000], ['Produit L', 1500000, 600000, 54000000]];
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  let r = await J('POST', '/admin/products/add-starters', { replace: true });
  eq(r.s, 401, 'replace needs the owner');
  r = await J('POST', '/admin/products/save', { key: 'oldone', name: 'Old one', price: 5000, cycle: 8, multiplier: 3 }, true);
  r = await J('POST', '/admin/products/add-starters', { replace: true }, true); eq(r.s, 200, 'replace ok', r.j);
  const list = (await J('GET', '/public/products')).j.products.filter(p => p.price > 0);
  eq(list.map(p => p.name), TABLE.map(t => t[0]), 'only Produit A to L are in the shop, in order');
  for (const [i, t] of TABLE.entries()) {
    const p = list[i];
    eq([p.price, p.cycle, p.dailyPayout, p.dailyPayout * p.cycle], [t[1], 90, t[2], t[3]], t[0] + ': price, 90 days, daily income and total income match the table');
  }
  console.log(`PASS: starter products Produit A to L (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
