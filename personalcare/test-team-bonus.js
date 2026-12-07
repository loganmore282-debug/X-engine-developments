process.env.PERSONALCARE_TEST_REGION = 'ug'; // these checks drive the Uganda payment gateways, which only the test switch serves; the shipped app is Senegal
'use strict';
// Team bonuses (Home > Bonus) on the REAL server (own database, child process): rows saved by the admin only, progress from the team's recharges (levels 1-3, banned left
// out), a claim pays once even when fired five times at once, a deleted bonus typed again cannot be claimed twice, bad rows are refused, and the rows are not public.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-bonus-')), PORT = 4100 + Math.floor(Math.random() * 90), KEY = 'bonus-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => {
  const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined });
  let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j };
};
const ph = () => '077' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
async function member(ref) {
  const su = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12' }); ok(su.s === 200 && su.j.token, 'sign-up', su);
  const reg = await J('POST', '/register', { referralCode: ref || '', pin: '123456' }, su.j.token); ok(reg.s === 200, 'registration', reg);
  const acct = (await J('GET', '/account', null, su.j.token)).j.account;
  return { tok: su.j.token, uid: su.j.uid, code: acct.referralCode };
}
const wallet = async tok => (await J('GET', '/account', null, tok)).j.account.walletBalance;
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const A = await member(''), B = await member(A.code), C = await member(B.code), D = await member(A.code), X = await member('');
  // rows are saved by the admin only
  let r = await J('POST', '/admin/bonuses/save', { bonuses: [{ target: 150000, reward: 3500 }, { target: 50000, reward: 1500 }] }, null, true);
  eq(r.s, 200, 'saved'); eq(r.j.bonuses.map(b => b.target), [50000, 150000], 'rows are kept in order of target');
  const ids = r.j.bonuses.map(b => b.id); ok(ids.every(i => /^b[0-9a-f]{8}$/.test(i)), 'each row got an id');
  for (const bad of [[{ target: 0, reward: 5 }], [{ target: 5, reward: 0 }], [{ target: 1.5, reward: 5 }], [{ target: 'x', reward: 5 }], [{ target: 5, reward: 5 }, { target: 5, reward: 6 }], 'nope', [{ target: 1e15, reward: 5 }]]) {
    r = await J('POST', '/admin/bonuses/save', { bonuses: bad }, null, true); ok(r.s === 400, 'refused: ' + JSON.stringify(bad).slice(0, 50) + ' got ' + r.s);
  }
  eq((await J('GET', '/admin/bonuses', undefined, null, true)).j.bonuses.length, 2, 'refused saves changed nothing');
  eq((await J('POST', '/admin/bonuses/save', { bonuses: [] }, X.tok)).s, 401, 'a member cannot save bonuses');
  eq((await J('GET', '/bonus/list')).s, 401, 'the list needs a login');
  await J('POST', '/admin/settings/update', { settings: { teamBonuses: [{ id: 'evil', target: 1, reward: 999999 }], bonusIdByTarget: { 1: 'evil' } } }, null, true);
  eq((await J('GET', '/admin/bonuses', undefined, null, true)).j.bonuses.map(b => b.id), ids, 'settings/update ignores teamBonuses');
  ok(!/teamBonuses|bonusIdByTarget/.test(JSON.stringify((await J('GET', '/public/settings')).j)), 'public settings do not expose the bonus rows');
  // progress: B (level 1) and C (level 2) recharged; X has no team
  r = await J('POST', '/admin/deposit', { userId: B.uid, amount: 30000, note: 'bonus test' }, null, true); ok(r.s === 200, 'admin recharge B', r);
  r = await J('POST', '/admin/deposit', { userId: C.uid, amount: 25000, note: 'bonus test' }, null, true); ok(r.s === 200, 'admin recharge C', r);
  let l = await J('GET', '/bonus/list', undefined, A.tok);
  ok(l.s === 200 && l.j.teamDeposits === 55000, 'team recharge = level 1 + level 2', l.j);
  eq(l.j.bonuses.map(b => [b.n, b.target, b.reward, b.current, b.achieved, b.claimed]), [[1, 50000, 1500, 50000, true, false], [2, 150000, 3500, 55000, false, false]], 'progress per bonus (current never above the target)');
  eq((await J('GET', '/bonus/list', undefined, X.tok)).j.teamDeposits, 0, 'someone with no team has no progress');
  // claims
  const [bonus1, bonus2] = ids;
  r = await J('POST', '/bonus/claim', { id: bonus2 }, A.tok); eq([r.s, r.j.code], [400, 'NOT_REACHED'], 'a bonus not reached cannot be claimed');
  ok(/UGX 55,000/.test(r.j.message) && /UGX 150,000/.test(r.j.message), 'the message says how far the team is: ' + r.j.message);
  eq((await J('POST', '/bonus/claim', { id: 'nope' }, A.tok)).s, 400, 'an unknown bonus is refused');
  eq((await J('POST', '/bonus/claim', {}, A.tok)).s, 400, 'no id is refused');
  eq((await J('POST', '/bonus/claim', { id: bonus1 }, X.tok)).j.code, 'NOT_REACHED', "another member cannot claim on A's team");
  const before = await wallet(A.tok);
  const many = await Promise.all([1, 2, 3, 4, 5].map(() => J('POST', '/bonus/claim', { id: bonus1 }, A.tok)));
  eq(many.filter(x => x.s === 200).length, 1, 'five parallel claims: exactly one pays'); eq((await wallet(A.tok)) - before, 1500, 'the wallet got the reward once');
  eq(many.filter(x => x.s === 409).length, 4, 'the others are told it is already claimed');
  l = await J('GET', '/bonus/list', undefined, A.tok); ok(l.j.bonuses[0].claimed && !l.j.bonuses[1].claimed, 'the list shows it claimed');
  // delete and type the same target again: same id, still claimed
  await J('POST', '/admin/bonuses/save', { bonuses: [{ target: 150000, reward: 3500 }] }, null, true);
  r = await J('POST', '/admin/bonuses/save', { bonuses: [{ target: 50000, reward: 9999 }, { target: 150000, reward: 3500 }] }, null, true);
  eq(r.j.bonuses[0].id, bonus1, 'the same target gets the same id back');
  eq((await J('POST', '/bonus/claim', { id: bonus1 }, A.tok)).s, 409, 'so it cannot be claimed a second time'); eq((await wallet(A.tok)) - before, 1500, 'and the wallet is unchanged');
  // the second target pays once the team reaches it
  r = await J('POST', '/admin/deposit', { userId: D.uid, amount: 100000, note: 'bonus test' }, null, true); ok(r.s === 200, 'more recharge', r);
  r = await J('POST', '/bonus/claim', { id: bonus2 }, A.tok); eq([r.s, r.j.amount], [200, 3500], 'the second bonus pays once the team reaches it');
  // a banned member cannot claim, and a banned team member is not counted
  await J('POST', '/admin/ban', { userId: B.uid, action: 'ban', reason: 't' }, null, true);
  l = await J('GET', '/bonus/list', undefined, A.tok); ok(l.j.teamDeposits === 125000, 'a banned member in the team is not counted (C 25000 + D 100000)', l.j.teamDeposits);
  // odd number formats are refused, digits typed as text are accepted
  for (const t of [[5], '0x10', '1e3', true]) { r = await J('POST', '/admin/bonuses/save', { bonuses: [{ target: t, reward: 1 }] }, null, true); eq(r.s, 400, 'a target written as ' + JSON.stringify(t) + ' is refused'); }
  r = await J('POST', '/admin/bonuses/save', { bonuses: [{ target: '70000', reward: '900' }] }, null, true); eq([r.s, r.j.bonuses[0].target, r.j.bonuses[0].reward], [200, 70000, 900], 'digits typed as text are still accepted');
  // the wiring in the app and the admin
  const mod = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8'), adm = fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8');
  const tile = mod.indexOf('onclick="openBonusSheet()"');
  ok(tile > 0 && mod.indexOf('onclick="openDepositSheet()"') < mod.indexOf('onclick="openWithdrawSheet()"') && mod.indexOf('onclick="openWithdrawSheet()"') < tile && tile < mod.indexOf('onclick="openServiceLink()"') && tile < mod.indexOf('onclick="openGroupLink()"'), 'the Bonus tile sits between Withdraw and Service on Home');
  ok(/title !== 'Bonus'/.test(mod) && /'ck-bonus-page'\);/.test(mod), 'the Bonus page cleans up when it closes');
  ok(/id="saveBonuses"/.test(adm) && /\/admin\/bonuses\/save/.test(adm), 'the admin has the Team bonuses editor');
  // the editor's script must run in the SAME tab that draws its card (it once sat in the Pictures tab, so "Loading..." never went away)
  const rs = adm.indexOf('async function renderSettings(){'), nextFn = adm.indexOf('\nasync function ', rs + 10), card = adm.indexOf('id="bonusRows"'), wire = adm.indexOf("api('/admin/bonuses')");
  ok(rs > 0 && card > rs && wire > card && (nextFn < 0 || (card < nextFn && wire < nextFn)), 'the Team bonuses card and its script are in the same tab (Settings)');
  console.log(`PASS: team bonuses (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
