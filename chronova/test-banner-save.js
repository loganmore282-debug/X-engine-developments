/* CHRONOVA — SAVING A HOME BANNER IN THE ADMIN PANEL
   The owner picks a picture, the panel shrinks it to 1280 px and sends it as one long text ("data:image/jpeg;base64,..."), often 200 to
   600 kB. Every admin route that takes a picture needs the bigger body limit; /admin/banners/set was missing from that list, so the server
   refused the body at 64 kB and the panel only said "Something went wrong. Please try again."
   Boots the REAL server.js on an in-memory database and proves: a normal banner picture saves and comes back (admin list + the app's public
   settings), clearing works, a picture past the 8 MB cap is refused with a plain message that names the size, a body that is not JSON is
   refused plainly, other routes still keep their small limit, a staff login still cannot touch banners, and a refusal never says
   "Something went wrong".
   Run:  node test-banner-save.js      (exits 0 = all green)                                                        */
process.env.MONGODB_URI = 'mongodb://mock';
process.env.ADMIN_KEY = 'super-secret-owner-key';
process.env.FIREBASE_API_KEY = 'test';
process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"t","private_key":"k","client_email":"e"}';
process.env.MARZPAY_KEY = 'dGVzdDp0ZXN0';
process.env.PORT = '3997';
const Module = require('module');
const mockdb = require('./test-mockdb.js');
const dbPath = require.resolve('./db.js'); const dbMod = new Module(dbPath); dbMod.exports = mockdb; dbMod.loaded = true; require.cache[dbPath] = dbMod;
const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => { if (String(t).startsWith('uid:')) return { uid: t.slice(4) }; throw new Error('bad'); }, updateUser: async () => ({}), createCustomToken: async uid => 'ct:' + uid }) };
faMod.loaded = true; require.cache[faPath] = faMod;
require('./server.js');

const BASE = 'http://127.0.0.1:3997';
async function call(p, { token, body, raw, method } = {}) {
  const headers = { 'Content-Type': 'application/json' }; if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, { method: method || 'POST', headers, body: raw !== undefined ? raw : (body ? JSON.stringify(body) : undefined) });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { code: r.status, body: j || {} };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 220) : '')); } }
const picture = kb => 'data:image/jpeg;base64,' + 'QUJD'.repeat(Math.ceil(kb * 1024 / 4)).slice(0, kb * 1024);

(async () => {
  await sleep(300);
  let r = await call('/admin/check-key', { body: { key: 'super-secret-owner-key' } });
  const owner = r.body.token; check('the owner signs in', !!owner, r.body);

  console.log('\n── 1. A normal banner picture saves');
  for (const kb of [30, 150, 400, 1500]) {
    r = await call('/admin/banners/set', { token: owner, body: { key: 'bannerHero', url: picture(kb) } });
    check('a ' + kb + ' kB picture is saved', r.code === 200 && r.body.status === 'success', [r.code, r.body]);
  }
  r = await call('/admin/banners', { token: owner, body: {} });
  check('the admin list returns the whole picture just saved (1500 kB)', r.body.banners && r.body.banners.bannerHero && r.body.banners.bannerHero.length === picture(1500).length, r.body.banners && Object.keys(r.body.banners));
  r = await call('/settings/public', { method: 'GET' });
  check('the app\'s public settings carry it in banners.hero', r.body && r.body.banners && r.body.banners.hero === picture(1500), r.body && r.body.banners && Object.keys(r.body.banners));
  r = await call('/admin/banners/set', { token: owner, body: { key: 'bannerTeam', url: 'https://example.com/team.jpg' } });
  check('a pasted web address saves too', r.body.status === 'success', r.body);
  r = await call('/admin/banners/set', { token: owner, body: { key: 'bannerHero', url: '' } });
  check('an empty value clears the slot', r.body.status === 'success', r.body);
  r = await call('/admin/banners', { token: owner, body: {} });
  check('and the slot is gone from the list, the other one stays', !r.body.banners.bannerHero && r.body.banners.bannerTeam === 'https://example.com/team.jpg', r.body.banners);

  console.log('\n── 1b. The other two places that take a picture still accept one');
  r = await call('/admin/products/save', { token: owner, body: { label: 'Pic test', price: 30000, image: picture(300) } });
  check('a product with a 300 kB picture is saved', r.code === 200 && r.body.status === 'success', [r.code, r.body]);
  r = await call('/admin/settings/update', { token: owner, body: { announcementBg: picture(300) } });
  check('the announcement picture (300 kB) is saved', r.code === 200 && r.body.status === 'success', [r.code, r.body]);
  r = await call('/settings/public', { method: 'GET' });
  check('and the app\'s public settings carry it', r.body && (r.body.announcementBg === picture(300) || (r.body.announcement && r.body.announcement.bg === picture(300)) || JSON.stringify(r.body).includes(picture(300).slice(0, 200))), Object.keys(r.body || {}));

  console.log('\n── 2. What is refused is refused in plain words');
  r = await call('/admin/banners/set', { token: owner, body: { key: 'bannerHero', url: picture(9 * 1024) } });
  check('a picture past 8 MB is refused with 413', r.code === 413, [r.code, r.body]);
  check('and the message says the picture is too big, not "Something went wrong"', r.body.status === 'error' && /too (big|large)/i.test(r.body.message || '') && !/something went wrong/i.test(r.body.message || ''), r.body);
  r = await call('/admin/banners/set', { token: owner, raw: '{"key": "bannerHero", "url": ' });
  check('a broken request is a 400 with a plain message', r.code === 400 && r.body.status === 'error' && !/something went wrong/i.test(r.body.message || ''), [r.code, r.body]);
  r = await call('/admin/banners/set', { token: owner, body: { key: 'notABanner', url: 'x' } });
  check('a bad slot name is refused', r.code === 400, [r.code, r.body]);
  r = await call('/admin/stats', { token: owner, body: { junk: 'x'.repeat(100 * 1024) } });
  check('other admin routes keep their small limit (100 kB body is refused)', r.code === 413 && r.body.status === 'error', [r.code, r.body]);
  check('and that refusal is also in plain words', /too (big|large)/i.test(r.body.message || '') && !/something went wrong/i.test(r.body.message || ''), r.body);

  console.log('\n── 3. Staff still cannot touch banners');
  r = await call('/admin/admins/create', { token: owner, body: { username: 'bea', password: 'correct horse battery' } });
  r = await call('/admin/login', { body: { username: 'bea', password: 'correct horse battery' } });
  const staff = r.body.token;
  r = await call('/admin/banners/set', { token: staff, body: { key: 'bannerHero', url: picture(150) } });
  check('a staff login is refused (owner only)', r.code === 401, [r.code, r.body]);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SUITE CRASH:', e); process.exit(1); });
