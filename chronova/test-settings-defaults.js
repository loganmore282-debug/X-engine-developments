/* CHRONOVA — THE ADMIN "RATES & LIMITS" FORM SHOWS THE NUMBERS THE SERVER REALLY USES
   Bug (owner report): the form showed Min deposit 30,000, Welcome bonus 7,000, L1 35%, L2 2% when nothing was saved, while the app really used
   25,000 / 5,000 / 30% / 3%. Pressing Save would also have written the wrong numbers. /admin/settings now returns `defaults` (the server's own
   constants) and the panel shows those; its last-resort fallbacks match them too.
   Proves: the defaults equal what the member app is told, a saved value wins, the panel reads `defaults`, and its fallbacks equal the server's.
   Run:  node test-settings-defaults.js      (exits 0 = all green)                                                        */
process.env.MONGODB_URI = 'mongodb://mock';
process.env.ADMIN_KEY = 'super-secret-owner-key';
process.env.FIREBASE_API_KEY = 'test';
process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"t","private_key":"k","client_email":"e"}';
process.env.MARZPAY_KEY = 'dGVzdDp0ZXN0';
process.env.PORT = '3985';
const Module = require('module');
const mockdb = require('./test-mockdb.js');
const dbPath = require.resolve('./db.js'); const dbMod = new Module(dbPath); dbMod.exports = mockdb; dbMod.loaded = true; require.cache[dbPath] = dbMod;
const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => { if (String(t).startsWith('uid:')) return { uid: t.slice(4) }; throw new Error('bad'); }, updateUser: async () => ({}), createCustomToken: async uid => 'ct:' + uid }) };
faMod.loaded = true; require.cache[faPath] = faMod;
require('./server.js');

const BASE = 'http://127.0.0.1:3985';
async function call(p, { token, body, raw, method } = {}) {
  const headers = { 'Content-Type': 'application/json' }; if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, { method: method || 'POST', headers, body: raw !== undefined ? raw : (body ? JSON.stringify(body) : undefined) });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { code: r.status, body: j || {} };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 220) : '')); } }
const fs = require('fs');
const picture = null;
(async () => {
  await sleep(300);
  let r = await call('/admin/check-key', { body: { key: 'super-secret-owner-key' } });
  const owner = r.body.token; check('the owner signs in', !!owner, r.body);
  r = await call('/admin/settings', { token: owner });
  const d = r.body.defaults || {};
  check('/admin/settings returns the server defaults', r.code === 200 && d.minDeposit === 25000 && d.welcomeBonus === 5000 && d.commL1 === 0.3 && d.commL2 === 0.03 && d.commL3 === 0.01 && d.liquidityFee === 0.17 && d.minWithdrawal === 10000 && d.checkinBonus === 500 && d.maxWithdrawalsPerDay === 2, r.body);
  const pub = (await call('/settings/public', { method: 'GET' })).body;
  const p = pub.settings || pub;
  for (const k of ['minDeposit', 'minWithdrawal', 'welcomeBonus', 'checkinBonus', 'commL1', 'commL2', 'commL3']) check('the member app is told the same ' + k + ' (' + d[k] + ')', p[k] === d[k], [k, p[k], d[k]]);
  await call('/admin/settings/update', { token: owner, body: { minDeposit: 31000, welcomeBonus: 6000 } });
  r = await call('/admin/settings', { token: owner });
  check('a saved value is returned as saved, and the defaults stay the defaults', r.body.settings.minDeposit === 31000 && r.body.settings.welcomeBonus === 6000 && r.body.defaults.minDeposit === 25000, r.body);
  const html = fs.readFileSync('./admin.html', 'utf8');
  check('the panel prefers the server defaults to its own guess', /const dflt = r\.defaults\|\|\{\}/.test(html) && /dflt\[k\]!=null\? dflt\[k\]/.test(html));
  const fb = k => { const m = html.match(new RegExp("v\\('" + k + "',([0-9.]+)\\)")); return m ? Number(m[1]) : null; };
  for (const k of ['minDeposit', 'minWithdrawal', 'welcomeBonus', 'checkinBonus', 'commL1', 'commL2', 'commL3']) check('the panel\'s last-resort ' + k + ' equals the server\'s ' + d[k], fb(k) === d[k], [k, fb(k), d[k]]);
  check('the panel\'s last-resort fee and daily limit equal the server\'s', fb('liquidityFee') === d.liquidityFee && fb('maxWithdrawalsPerDay') === d.maxWithdrawalsPerDay, [fb('liquidityFee'), fb('maxWithdrawalsPerDay')]);
  console.log('\n' + (fail ? '❌ ' + fail + ' FAILED' : '✅ ALL ' + pass + ' CHECKS PASSED') + (fail ? '' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('❌ SUITE CRASH', e); process.exit(1); });
