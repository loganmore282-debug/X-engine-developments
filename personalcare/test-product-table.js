'use strict';
// The owner's new product table (Product A to L) is applied ONCE to products that already exist: new price, daily figure and total (daily x 90), "Produit X" renamed
// "Product X"; pictures, buy limits and a name the owner chose stay; after that the owner's own edits are never overwritten. On the REAL server (child process).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-ptab-')), PORT = 4500 + Math.floor(Math.random() * 90), KEY = 'ptab-admin-key-123456', base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const boot = async () => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) }); child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/health')).ok) { await sleep(1200); return; } } catch (_) {} await sleep(250); } throw new Error('no start'); };
const down = async () => { child.kill('SIGTERM'); await sleep(1500); try { child.kill('SIGKILL'); } catch (_) {} await sleep(300); };
const prods = async () => Object.fromEntries(((await (await fetch(base + '/public/products')).json()).products || []).map(p => [p.key, p]));
const withStore = async f => { const { openStore } = require('./localstore'), st = openStore({ dir, log: { log() {}, error() {}, warn() {} } }); try { await f(st); } finally { await st.close(); } };
(async () => {
  await boot(); let p = await prods();
  eq([p.produita.name, p.produita.price, p.produita.expectedReturn, p.produitl.price, p.produitl.expectedReturn], ['Product A', 800, 18000, 400000, 14400000], 'a fresh server makes the new table');
  await down();
  // the owner's database from before: old prices and names, a picture, a buy limit, and one product renamed by the owner; the marker of the change is not there yet
  await withStore(async st => {
    const c = st.collection('products');
    await c.updateOne({ _id: 'produita' }, { $set: { name: 'Produit A', price: 3000, cycle: 90, expectedReturn: 90000, image: 'PIC-A', buyLimit: 5 } });
    await c.updateOne({ _id: 'produitb' }, { $set: { name: 'My Special', price: 6000, expectedReturn: 185400 } });
    await st.collection('meta').deleteOne({ _id: 'productTableEt2' });
  });
  await boot(); p = await prods();
  eq([p.produita.name, p.produita.price, p.produita.cycle, p.produita.expectedReturn], ['Product A', 800, 90, 18000], 'existing Produit A becomes Product A with the new price and total');
  eq([p.produita.image, p.produita.buyLimit], ['PIC-A', 5], 'its picture and buy limit stay');
  eq([p.produitb.name, p.produitb.price, p.produitb.expectedReturn], ['My Special', 1500, 36000], 'a name the owner chose stays, the figures follow the table');
  eq([p.produitc.price, p.produitj.expectedReturn, p.produitj.dailyPayout], [2500, 8388000, 93200], 'the other products follow the table (J: 93,200 a day, 8,388,000 in total)');
  await down();
  // after that the owner's own edits are left alone
  await withStore(async st => { await st.collection('products').updateOne({ _id: 'produitc' }, { $set: { price: 2600 } }); });
  await boot(); p = await prods(); eq(p.produitc.price, 2600, 'a later edit by the owner is never overwritten');
  console.log(`PASS: product table applied once (${n} checks)`); await down(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
