'use strict';
// The owner's table (Produit A to Produit L, 90 days) on the REAL server: every product's price, daily income and total income match the table,
// "Replace" hides every other product and is owner only.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-starter-')), bdir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-starter-bk-')), zlib = require('zlib'), PORT = 4300 + Math.floor(Math.random() * 90), KEY = 'starter-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, PERSONALCARE_BACKUP_DIR: bdir, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const TABLE = [['Produit A', 3000, 1000, 90000], ['Produit B', 6000, 2060, 185400], ['Produit C', 10000, 3380, 304200], ['Produit D', 20000, 6700, 603000], ['Produit E', 50000, 17500, 1575000], ['Produit F', 80000, 28800, 2592000],
  ['Produit G', 150000, 57000, 5130000], ['Produit H', 300000, 120000, 10800000], ['Produit I', 500000, 225000, 20250000], ['Produit J', 900000, 350000, 31500000], ['Produit K', 1200000, 480000, 43200000], ['Produit L', 1500000, 600000, 54000000]];
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  let r = await J('POST', '/admin/products/add-starters', { replace: true });
  eq(r.s, 401, 'replace needs the owner');
  const pic = t => 'data:image/png;base64,' + Buffer.from(t).toString('base64');
  r = await J('POST', '/admin/products/save', { products: [{ isNew: true, key: 'oldone', name: 'Old one', price: 5000, cycle: 8, multiplier: 3, image: pic('one'), order: 0 }] }, true); eq(r.s, 200, 'old product saved', r.j);
  r = await J('POST', '/admin/products/add-starters', { replace: true }, true); eq(r.s, 200, 'replace ok', r.j);
  let all = (await J('GET', '/public/products')).j.products;
  eq(all.find(p => p.name === 'Produit A').image, pic('one'), 'the old product picture went to Produit A (pictures are not lost by Replace)');
  eq(all.find(p => p.name === 'Produit B').image || '', '', 'Produit B has no old picture to take');
  const list = (await J('GET', '/public/products')).j.products.filter(p => p.price > 0);
  eq(list.map(p => p.name), TABLE.map(t => t[0]), 'only Produit A to L are in the shop, in order');
  for (const [i, t] of TABLE.entries()) {
    const p = list[i];
    eq([p.price, p.cycle, p.dailyPayout, p.dailyPayout * p.cycle, p.expectedReturn], [t[1], 90, t[2], t[3], t[3]], t[0] + ': price, 90 days, daily income and total income match the table');
  }
  // VIP is numbered automatically by price, and a new product renumbers the list
  eq(list.map(p => p.vip), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'VIP 1 to 12 by price, automatically');
  r = await J('POST', '/admin/products/save', { products: [{ isNew: true, key: 'mini', name: 'Mini', price: 2000, cycle: 90, expectedReturn: 500 * 90, order: 20 }] }, true); eq(r.s, 200, 'cheaper product added', r.j);
  all = (await J('GET', '/public/products')).j.products;
  eq([all.find(p => p.name === 'Mini').vip, all.find(p => p.name === 'Produit A').vip, all.find(p => p.name === 'Produit L').vip], [1, 2, 13], 'a new cheaper product takes VIP 1 and the others move up');
  r = await J('POST', '/admin/products/save', { products: [{ key: 'mini', name: 'Mini', price: 2000, cycle: 90, expectedReturn: 500 * 90, order: 20, vip: 5 }] }, true);
  eq((await J('GET', '/public/products')).j.products.find(p => p.name === 'Mini').vip, 5, 'a VIP number typed by the owner is kept');
  // pictures come back from the newest backup that has them
  const line = o => JSON.stringify(o);
  const lines = [line({ c: 'products', d: { _id: 'x1', key: 'x1', name: 'X1', price: 100, order: 0, image: pic('first') } }), line({ c: 'products', d: { _id: 'x2', key: 'x2', name: 'X2', price: 200, order: 1, image: pic('second') } }), line({ c: 'products', d: { _id: 'x3', key: 'x3', name: 'X3', price: 300, order: 2 } })];
  fs.writeFileSync(path.join(bdir, 'backup-20990101-030000.jsonl.gz'), zlib.gzipSync(lines.concat([line({ end: true, n: lines.length })]).join('\n') + '\n'));
  eq((await J('POST', '/admin/products/restore-images', {})).s, 401, 'restoring pictures needs the owner');
  r = await J('POST', '/admin/products/restore-images', {}, true); eq([r.s, r.j.restored], [200, 1], 'one picture restored (Produit A keeps its own, Produit B gets the second)', r.j);
  all = (await J('GET', '/public/products')).j.products;
  eq([all.find(p => p.name === 'Produit A').image, all.find(p => p.name === 'Produit B').image], [pic('one'), pic('second')], 'Produit A kept its picture, Produit B got the backup picture');
  console.log(`PASS: starter products Produit A to L (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
