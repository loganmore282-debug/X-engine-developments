'use strict';
// The REAL server with a clock that can be moved forward (test-helpers/faketime.js): (1) a purchase pays the referral reward Level 1 / 2 / 3 up a three-level chain
// (35% / 1% / 1% of the price, set in Settings) and ONLY on the buyer's first purchase; (2) the products are numbered VIP1..VIP9 in order; (3) a product pays its daily
// income exactly 24 hours after it was bought (nothing at 23 h 59 m, one payment at 24 h, the next at 48 h ...), each product on its own purchase time.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-econ-')), API = 5700 + Math.floor(Math.random() * 90), KEY = 'ps-admin-key-123456789012', OFF = dir + '/offset'; fs.writeFileSync(OFF, '0');
const child = spawn(process.execPath, ['-r', path.join(__dirname, 'test-helpers', 'faketime.js'), 'server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', FAKE_OFFSET_FILE: OFF }) });
let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const B = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x) : '')); }; const eq = (a, b, m) => { n++; assert.deepEqual(a, b, m); };
const J = async (m, p, b, tok, adm) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let seq = 0;
const mem = async (ref) => { const phn = '77' + String(3000000 + seq++); const su = await J('POST', '/auth/signup', { phone: phn, password: 'secret12' }); await J('POST', '/register', { referralCode: ref || '' }, su.j.token); const a = (await J('GET', '/account', undefined, su.j.token)).j.account; return { tok: su.j.token, uid: su.j.uid, code: a.referralCode, phn }; };
const relog = async m => { const r = await J('POST', '/auth/login', { phone: m.phn, password: 'secret12' }); m.tok = r.j.token; };
const bal = async m => (await J('GET', '/account', undefined, m.tok)).j.account.walletBalance;
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  const sett = (await J('GET', '/public/settings')).j; const s = sett.settings || sett; const r1 = Number(s.commL1), r2 = Number(s.commL2), r3 = Number(s.commL3);
  const A = await mem(''), Bm = await mem(A.code), C = await mem(Bm.code), D = await mem(C.code);
  for (const m of [A, Bm, C, D]) ok((await J('POST', '/admin/deposit', { userId: m.uid, amount: 1000000, note: 'seed' }, null, true)).s === 200, 'funded');
  const prods = (await J('GET', '/public/products')).j.products;
  // numbering
  eq(prods.slice(0, 9).map(p => p.key), ['vip1', 'vip2', 'vip3', 'vip4', 'vip5', 'vip6', 'vip7', 'vip8', 'vip9'], 'the products come in the order VIP1 to VIP9');
  ok(prods.slice(0, 9).every((p, i) => p.name.startsWith('VIP' + (i + 1) + ' ') && p.vip === i + 1), 'each is named VIPn with its own number');
  ok(prods.slice(1, 9).every((p, i) => p.price > prods[i].price), 'and each costs more than the one before');
  const price = k => prods.find(p => p.key === k).price, daily = k => prods.find(p => p.key === k).dailyPayout;
  // commission up the chain
  const a0 = await bal(A), b0 = await bal(Bm), c0 = await bal(C);
  ok((await J('POST', '/invest/create', { tierKey: 'vip1' }, Bm.tok)).s === 200, 'B buys VIP1'); await sleep(1200);
  eq((await bal(A)) - a0, Math.round(price('vip1') * r1 / 100), 'B first purchase: A (Level 1) earns ' + r1 + '%');
  ok((await J('POST', '/invest/create', { tierKey: 'vip2' }, C.tok)).s === 200, 'C buys VIP2'); await sleep(1200);
  eq((await bal(Bm)) - b0, Math.round(price('vip2') * r1 / 100) - price('vip1'), 'C first purchase: B (Level 1) earns ' + r1 + '% (minus what B spent on VIP1)');
  const aAfterC = await bal(A); eq(aAfterC - a0, Math.round(price('vip1') * r1 / 100) + Math.round(price('vip2') * r2 / 100), 'and A (Level 2) earns ' + r2 + '%');
  ok((await J('POST', '/invest/create', { tierKey: 'vip3' }, D.tok)).s === 200, 'D buys VIP3'); await sleep(1200);
  eq((await bal(A)) - aAfterC, Math.round(price('vip3') * r3 / 100), 'D first purchase: A (Level 3) earns ' + r3 + '%');
  const aNow = await bal(A);
  ok((await J('POST', '/invest/create', { tierKey: 'vip2' }, Bm.tok)).s === 200, 'B buys a second product'); await sleep(1200);
  eq(await bal(A), aNow, 'a second purchase pays no further reward (the reward belongs to the first purchase)');
  const rows = (await J('GET', '/transactions', undefined, A.tok)).j.transactions.filter(t => t.type === 'commission'); eq(rows.map(t => t.description).sort(), ['Level 1 reward', 'Level 2 reward', 'Level 3 reward'], 'the three reward rows are in A\'s records');
  // exact 24 hours
  const setOff = h => fs.writeFileSync(OFF, String(Math.round(h * 3600 * 1000)));
  const start = await bal(Bm), both = daily('vip1') + daily('vip2');
  const at = async h => { setOff(h); await sleep(2200); await relog(Bm); await J('GET', '/account', undefined, Bm.tok); await sleep(600); return (await bal(Bm)) - start; };
  eq(await at(23.99), 0, 'at 23 h 59 m nothing is paid yet');
  eq(await at(24.002), both, 'at 24 h one daily income for each product');
  eq(await at(47.99), both, 'at 47 h 59 m still only one');
  eq(await at(48.002), both * 2, 'at 48 h the second');
  const inv = (await J('GET', '/investments', undefined, Bm.tok)).j.investments; ok(inv.every(i => i.payoutsMade === 2 && i.status === 'active'), 'two payments made on each, still running', inv.map(i => i.payoutsMade));
  console.log('PASS: purchase rewards, VIP numbering and exact 24-hour income (' + n + ' checks)');
  child.kill(); process.exit(0);
})().catch(e => { console.error(e, out.slice(-500)); child.kill(); process.exit(1); });
