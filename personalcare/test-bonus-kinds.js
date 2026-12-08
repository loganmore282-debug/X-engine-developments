'use strict';
// Referral bonuses (N level 1 referrals) and Product bonuses (bought one of the picked products) on the REAL server (own database, child process): saved by the owner only,
// ids unique across the three lists, the same target / product set keeps its id, progress read live (banned and unregistered referrals left out, optional "bought a product"),
// a claim pays once even when fired five times at once, free grants do not count as a purchase, and the admin editor and the app screens are wired.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-bonuskinds-')), PORT = 4200 + Math.floor(Math.random() * 90), KEY = 'bonus-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
const ph = () => '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(ref) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); ok(su.s === 200 && su.j.token, 'sign-up', su);
  const reg = await J('POST', '/register', { referralCode: ref || '', pin: '123456' }, su.j.token); ok(reg.s === 200, 'registration', reg);
  const acct = (await J('GET', '/account', null, su.j.token)).j.account;
  return { tok: su.j.token, uid: su.j.uid, code: acct.referralCode };
}
const wallet = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const A = await member(''), B = await member(A.code), C = await member(A.code), D = await member(A.code), X = await member('');
  const prods = (await J('GET', '/public/products')).j.products.filter(p => p.price > 0).sort((a, b) => a.price - b.price);
  ok(prods.length >= 3, 'starter products exist', prods.length);
  const [p1, p2, p3] = prods;
  // owner only
  eq((await J('POST', '/admin/bonuses/save', { referralBonuses: [] }, X.tok)).s, 401, 'a member cannot save referral bonuses');
  let r = await J('GET', '/admin/bonuses', undefined, null, true);
  ok(Array.isArray(r.j.referralBonuses) && Array.isArray(r.j.productBonuses) && r.j.products.some(p => p.key === p1.key), 'the admin list has all three kinds and the product choices', r.j);
  // validation
  for (const bad of [[{ target: 0, reward: 5 }], [{ target: 2, reward: 0 }], [{ target: 1.5, reward: 5 }], [{ target: 2, reward: 5 }, { target: 2, reward: 6 }], 'nope', [{ target: 1e9, reward: 5 }], [{ target: '0x10', reward: 5 }]]) {
    r = await J('POST', '/admin/bonuses/save', { referralBonuses: bad }, null, true); ok(r.s === 400, 'referral refused: ' + JSON.stringify(bad).slice(0, 50) + ' got ' + r.s);
  }
  for (const bad of [[{ reward: 5, productKeys: [] }], [{ reward: 0, productKeys: [p1.key] }], [{ reward: 5 }], [{ reward: 5, productKeys: [p1.key] }, { reward: 6, productKeys: [p1.key] }], 'nope', [{ reward: 5, productKeys: [p1.key, p2.key] }, { reward: 6, productKeys: [p2.key, p1.key] }]]) {
    r = await J('POST', '/admin/bonuses/save', { productBonuses: bad }, null, true); ok(r.s === 400, 'product refused: ' + JSON.stringify(bad).slice(0, 60) + ' got ' + r.s);
  }
  r = await J('GET', '/admin/bonuses', undefined, null, true); eq([r.j.referralBonuses.length, r.j.productBonuses.length], [6, 6], 'refused saves changed nothing (the owner\'s table: 6 referral and 6 product bonuses)');
  // save all three kinds; a list left out stays as it is
  r = await J('POST', '/admin/bonuses/save', { bonuses: [{ target: 50000, reward: 1000 }] }, null, true); eq(r.s, 200, 'team saved');
  const teamId = r.j.bonuses[0].id;
  r = await J('POST', '/admin/bonuses/save', { referralBonuses: [{ target: 3, reward: 3000 }, { target: 1, reward: 500, needBought: true }], productBonuses: [{ reward: 2000, productKeys: [p2.key, p1.key] }, { reward: 700, productKeys: [p3.key] }] }, null, true);
  eq(r.s, 200, 'referral + product saved', r.j);
  eq(r.j.bonuses.map(b => b.id), [teamId], 'the team list was not touched');
  eq(r.j.referralBonuses.map(b => [b.target, b.reward, b.needBought]), [[1, 500, true], [3, 3000, false]], 'referral rows kept in order of target');
  const ids = [...r.j.bonuses, ...r.j.referralBonuses, ...r.j.productBonuses].map(b => b.id);
  eq(new Set(ids).size, ids.length, 'ids are unique across the three lists');
  const [ref1, ref3] = r.j.referralBonuses.map(b => b.id), [prodA, prodB] = r.j.productBonuses.map(b => b.id);
  eq(r.j.productBonuses[0].productKeys, [p1.key, p2.key].sort(), 'product keys stored sorted');
  ok(!/referralBonuses|productBonuses/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'public settings do not expose the rows');
  await J('POST', '/admin/settings/update', { settings: { referralBonuses: [{ id: 'evil', target: 1, reward: 99999 }], productBonuses: [{ id: 'evil2', reward: 99999, productKeys: [p1.key] }] } }, null, true);
  eq((await J('GET', '/admin/bonuses', undefined, null, true)).j.referralBonuses.map(b => b.id), [ref1, ref3], 'settings/update ignores the referral rows');
  // progress: B is a referral of A; C too (banned later); D never finished registering? (all registered here)
  let l = await J('GET', '/bonus/list', undefined, A.tok);
  eq(l.j.referralBonuses.map(b => [b.target, b.current, b.achieved, b.claimed]), [[1, 0, false, false], [3, 3, true, false]], 'referral progress: 1-with-purchase not reached, 3 reached');
  eq(l.j.productBonuses.map(b => [b.achieved, b.claimed, b.products.map(p => p.key)]), [[false, false, [p1.key, p2.key].sort()], [false, false, [p3.key]]], 'product bonuses not reached yet');
  ok(l.j.productBonuses[0].products.every(p => p.name && p.name !== p.key), 'products come with their names', l.j.productBonuses[0]);
  eq((await J('GET', '/bonus/list', undefined, X.tok)).j.referralBonuses.map(b => b.current), [0, 0], 'someone with no referrals has no progress');
  // claim before reaching
  r = await J('POST', '/bonus/claim', { id: ref1 }, A.tok); eq([r.s, r.j.code], [400, 'NOT_REACHED'], 'a referral bonus needing a buyer is not reached');
  r = await J('POST', '/bonus/claim', { id: prodA }, A.tok); eq([r.s, r.j.code], [400, 'NOT_REACHED'], 'a product bonus is not reached before buying');
  eq((await J('POST', '/bonus/claim', { id: ref3 }, X.tok)).j.code, 'NOT_REACHED', "another member cannot claim on A's referrals");
  // 3 referrals: claim ref3 five times at once, pays once
  const w0 = await wallet(A.tok);
  const many = await Promise.all([1, 2, 3, 4, 5].map(() => J('POST', '/bonus/claim', { id: ref3 }, A.tok)));
  eq(many.filter(x => x.s === 200).length, 1, 'five parallel claims: exactly one pays'); eq((await wallet(A.tok)) - w0, 3000, 'the wallet got the reward once');
  eq(many.filter(x => x.s === 409).length, 4, 'the others are told it is already claimed');
  // a referral who bought counts for the "bought a product" bonus; a free grant does not
  r = await J('POST', '/admin/deposit', { userId: B.uid, amount: p1.price * 2, note: 'bonus kinds' }, null, true); ok(r.s === 200, 'recharge B', r);
  r = await J('POST', '/invest/create', { tierKey: p1.key }, B.tok); ok(r.j && r.j.status === 'success', 'B buys a product', r);
  l = await J('GET', '/bonus/list', undefined, A.tok);
  eq(l.j.referralBonuses.map(b => [b.target, b.current, b.achieved, b.claimed]), [[1, 1, true, false], [3, 3, true, true]], 'a referral who bought now counts');
  r = await J('POST', '/bonus/claim', { id: ref1 }, A.tok); eq([r.s, r.j.amount], [200, 500], 'the buyer-referral bonus pays');
  // product bonus: A buys p2 (part of set A), claims set A once; set B (p3) stays unreached
  r = await J('POST', '/admin/deposit', { userId: A.uid, amount: p2.price + 10000, note: 'bonus kinds' }, null, true); ok(r.s === 200, 'recharge A', r);
  r = await J('POST', '/invest/create', { tierKey: p2.key }, A.tok); ok(r.j && r.j.status === 'success', 'A buys p2', r);
  l = await J('GET', '/bonus/list', undefined, A.tok);
  eq(l.j.productBonuses.map(b => [b.achieved, b.claimed]), [[true, false], [false, false]], 'buying one of the set reaches only that bonus');
  const w1 = await wallet(A.tok);
  const pm = await Promise.all([1, 2, 3, 4, 5].map(() => J('POST', '/bonus/claim', { id: prodA }, A.tok)));
  eq(pm.filter(x => x.s === 200).length, 1, 'five parallel product claims: exactly one pays'); eq((await wallet(A.tok)) - w1, 2000, 'the wallet got the product reward once');
  eq((await J('POST', '/bonus/claim', { id: prodB }, A.tok)).j.code, 'NOT_REACHED', 'the other product bonus is still not reached');
  // delete and type the same set again: same id, still claimed
  await J('POST', '/admin/bonuses/save', { productBonuses: [] }, null, true);
  r = await J('POST', '/admin/bonuses/save', { productBonuses: [{ reward: 9999, productKeys: [p1.key, p2.key] }] }, null, true);
  eq(r.j.productBonuses[0].id, prodA, 'the same product set gets the same id back');
  eq((await J('POST', '/bonus/claim', { id: prodA }, A.tok)).s, 409, 'so it cannot be claimed a second time');
  await J('POST', '/admin/bonuses/save', { referralBonuses: [] }, null, true);
  r = await J('POST', '/admin/bonuses/save', { referralBonuses: [{ target: 3, reward: 7777 }] }, null, true);
  eq(r.j.referralBonuses[0].id, ref3, 'the same referral number gets the same id back'); eq((await J('POST', '/bonus/claim', { id: ref3 }, A.tok)).s, 409, 'and cannot be claimed twice');
  eq((await J('POST', '/bonus/claim', { id: ref1 }, A.tok)).j.code, 'BONUS_GONE', 'a removed bonus cannot be claimed');
  // a banned referral is not counted
  await J('POST', '/admin/ban', { userId: C.uid, action: 'ban', reason: 't' }, null, true);
  r = await J('POST', '/admin/bonuses/save', { referralBonuses: [{ target: 3, reward: 7777 }, { target: 4, reward: 100 }] }, null, true);
  l = await J('GET', '/bonus/list', undefined, A.tok); eq(l.j.referralBonuses.map(b => b.current), [2, 2], 'a banned referral is not counted');
  // the ledger rows carry the right wording
  const hist = (await J('GET', '/transactions', undefined, A.tok)).j;
  ok(JSON.stringify(hist).includes('Referral Bonus') && JSON.stringify(hist).includes('Product Bonus'), 'the history shows the referral and product bonus rows');
  // wiring
  const mod = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8'), adm = fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8');
  ok(/referralBonuses/.test(mod) && /productBonuses/.test(mod) && /Referral bonuses/.test(mod) && /Product bonuses/.test(mod), 'the app draws the referral and product bonuses');
  ok(/id="refBonusRows"/.test(adm) && /id="prodBonusRows"/.test(adm) && /referralBonuses/.test(adm) && /productKeys/.test(adm), 'the admin has the referral and product editors');
  const rs = adm.indexOf('async function renderSettings(){'), nextFn = adm.indexOf('\nasync function ', rs + 10);
  for (const id of ['id="refBonusRows"', 'id="prodBonusRows"', "$('refBonusAdd')", "$('prodBonusAdd')"]) { const at = adm.indexOf(id); ok(rs > 0 && at > rs && (nextFn < 0 || at < nextFn), id + ' is inside the Settings tab'); }
  console.log(`PASS: referral + product bonuses (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
