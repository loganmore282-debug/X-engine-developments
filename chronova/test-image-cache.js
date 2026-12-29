/* CHRONOVA — PICTURES ARE CACHED, NOT RE-DOWNLOADED
   Before: every product picture and home banner travelled inside /products and /settings/public as base64 text (100s of KB each), with the
   API-wide "no-store", and the app re-read the settings every few seconds. So the loader waited on megabytes and nothing was ever kept.
   Now, when the app asks with ?img=url, each picture is a short address /img/<kind>/<id>?v=<fingerprint> served with a one-year cache; the
   fingerprint changes when the admin uploads a new picture. An app that does not ask still gets the base64 text exactly as before.
   Boots the REAL server.js on an in-memory database.
   Run:  node test-image-cache.js      (exits 0 = all green)                                                          */
process.env.MONGODB_URI = 'mongodb://mock';
process.env.ADMIN_KEY = 'super-secret-owner-key';
process.env.FIREBASE_API_KEY = 'test';
process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"t","private_key":"k","client_email":"e"}';
process.env.MARZPAY_KEY = 'dGVzdDp0ZXN0';
process.env.PORT = '3996';
const fs = require('fs');
const http = require('http');
const Module = require('module');
const mockdb = require('./test-mockdb.js');
const dbPath = require.resolve('./db.js'); const dbMod = new Module(dbPath); dbMod.exports = mockdb; dbMod.loaded = true; require.cache[dbPath] = dbMod;
const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => { throw new Error('b'); }, updateUser: async () => ({}), createCustomToken: async uid => 'ct:' + uid }) };
faMod.loaded = true; require.cache[faPath] = faMod;
require('./server.js');

const BASE = 'http://127.0.0.1:3996';
async function call(p, { token, body, method, headers: h } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(h || {}) }; if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const buf = Buffer.from(await r.arrayBuffer());
  let j = null; try { j = JSON.parse(buf.toString('utf8')); } catch (_) {}
  return { code: r.status, body: j || {}, buf, headers: r.headers };
}
// A plain HTTP request: Node's fetch adds "Cache-Control: no-cache" whenever If-None-Match is set (a forced reload), which a phone's normal revalidation never does.
const rawGet = (p, headers) => new Promise((resolve, reject) => { http.get(BASE + p, { headers }, res => { const c = []; res.on('data', d => c.push(d)); res.on('end', () => resolve({ code: res.statusCode, buf: Buffer.concat(c), headers: res.headers })); }).on('error', reject); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 240) : '')); } }
// a picture of a chosen size whose bytes we can compare: PNG header + filler (the server never decodes it, only serves it)
const bytesOf = (kb, tag) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(tag + ':'), Buffer.alloc(kb * 1024, tag.charCodeAt(0))]);
const png = (kb, tag, type = 'image/png') => ({ data: 'data:' + type + ';base64,' + bytesOf(kb, tag).toString('base64'), bytes: bytesOf(kb, tag) });

(async () => {
  await sleep(300);
  let r = await call('/admin/check-key', { body: { key: 'super-secret-owner-key' } });
  const owner = r.body.token; check('the owner signs in', !!owner, r.body);
  const A = png(300, 'A'), B = png(300, 'B');
  r = await call('/admin/products/save', { token: owner, body: { key: 'wa', label: 'Watch A', price: 30000, cycle: 8, image: A.data } });
  const idA = r.body.id; check('a product with a 300 kB picture is saved', r.body.status === 'success' && idA, r.body);
  await call('/admin/products/save', { token: owner, body: { key: 'wb', label: 'Watch B', price: 60000, cycle: 8, image: 'https://example.com/b.jpg' } });
  await call('/admin/products/save', { token: owner, body: { key: 'wc', label: 'Watch C (no picture)', price: 90000, cycle: 8, image: '' } });
  await call('/admin/banners/set', { token: owner, body: { key: 'bannerHero', url: png(300, 'H').data } });
  await call('/admin/banners/set', { token: owner, body: { key: 'bannerTeam', url: 'https://example.com/team.jpg' } });
  await call('/admin/settings/update', { token: owner, body: { announcementBg: png(200, 'N').data } });

  console.log('\n── 1. An app that does NOT ask still gets the pictures inside the reply (old phones keep working)');
  r = await call('/products');
  const oldA = (r.body.products || []).find(p => p.key === 'wa');
  check('/products carries the picture as base64 text', oldA && oldA.image === A.data, oldA && oldA.image.slice(0, 40));
  r = await call('/settings/public');
  check('/settings/public carries banners.hero as base64 text', r.body.banners.hero === png(300, 'H').data);
  check('and announcementBg too', r.body.announcementBg === png(200, 'N').data);

  console.log('\n── 2. An app that asks (?img=url) gets short addresses');
  r = await call('/products?img=url');
  const ps = r.body.products || []; const pa = ps.find(p => p.key === 'wa'), pb = ps.find(p => p.key === 'wb'), pc = ps.find(p => p.key === 'wc');
  check('the picture became /img/product/<id>?v=<fingerprint>', pa && new RegExp('^/img/product/' + idA + '\\?v=[0-9a-f]{12}$').test(pa.image), pa && pa.image);
  check('a web address is left alone', pb && pb.image === 'https://example.com/b.jpg', pb && pb.image);
  check('an empty picture stays empty', pc && pc.image === '', pc && pc.image);
  check('the whole /products reply is now small (under 3 kB, was over 400 kB)', JSON.stringify(r.body).length < 3000, JSON.stringify(r.body).length);
  check('every other product field is unchanged', pa.label === 'Watch A' && pa.price === 30000 && pa.cycle === 8 && pa.key === 'wa', pa);
  const sp = await call('/settings/public?img=url');
  check('banners.hero became /img/banner/bannerHero?v=…', /^\/img\/banner\/bannerHero\?v=[0-9a-f]{12}$/.test(sp.body.banners.hero), sp.body.banners.hero);
  check('a banner that is a web address is left alone', sp.body.banners.team === 'https://example.com/team.jpg', sp.body.banners.team);
  check('empty banner slots stay empty', sp.body.banners.gift === '' && sp.body.banners.checkin === '', sp.body.banners);
  check('announcementBg became /img/setting/announcementBg?v=…', /^\/img\/setting\/announcementBg\?v=[0-9a-f]{12}$/.test(sp.body.announcementBg), sp.body.announcementBg);
  check('all twelve banner slots are still there', Object.keys(sp.body.banners).sort().join() === 'balance,checkin,checkinBg,contact,cumulative,gift,hero,income,inviteCode,inviteLink,team,withdrawn', Object.keys(sp.body.banners));
  check('/settings/public stays small (under 6 kB, was over 600 kB)', JSON.stringify(sp.body).length < 6000, JSON.stringify(sp.body).length);
  check('the same picture gets the same address every time', (await call('/products?img=url')).body.products.find(p => p.key === 'wa').image === pa.image);

  console.log('\n── 3. The address serves the real picture, cached for a year');
  r = await call(pa.image);
  check('200 with exactly the uploaded bytes', r.code === 200 && r.buf.equals(A.bytes), [r.code, r.buf.length, A.bytes.length]);
  check('Content-Type is image/png', r.headers.get('content-type') === 'image/png', r.headers.get('content-type'));
  check('Cache-Control is public, one year, immutable (not the API-wide no-store)', r.headers.get('cache-control') === 'public, max-age=31536000, immutable', r.headers.get('cache-control'));
  const etag = r.headers.get('etag');
  check('it carries an ETag', /^"[0-9a-f]{12}"$/.test(etag || ''), etag);
  check('it cannot run scripts or be framed (sandboxed, nosniff)', /sandbox/.test(r.headers.get('content-security-policy') || '') && r.headers.get('x-content-type-options') === 'nosniff');
  r = await rawGet(pa.image, { 'If-None-Match': etag });
  check('asking again with the ETag gets 304 and no picture', r.code === 304 && r.buf.length === 0, [r.code, r.buf.length]);
  r = await rawGet(pa.image, { 'If-None-Match': '"000000000000"' });
  check('asking with a different ETag gets the picture again', r.code === 200 && r.buf.equals(A.bytes), [r.code, r.buf.length]);
  r = await call(sp.body.banners.hero);
  check('the banner serves its own bytes', r.code === 200 && r.buf.equals(png(300, 'H').bytes), [r.code, r.buf.length]);
  r = await call(sp.body.announcementBg);
  check('the announcement picture serves its own bytes', r.code === 200 && r.buf.equals(png(200, 'N').bytes), [r.code, r.buf.length]);

  console.log('\n── 4. A new upload changes the address, so phones fetch it at once');
  await call('/admin/products/save', { token: owner, body: { id: idA, key: 'wa', label: 'Watch A', price: 30000, cycle: 8, image: B.data } });
  await call('/admin/banners/set', { token: owner, body: { key: 'bannerHero', url: png(300, 'Z').data } });
  const pa2 = (await call('/products?img=url')).body.products.find(p => p.key === 'wa');
  check('the product address changed', pa2.image !== pa.image && pa2.image.startsWith('/img/product/' + idA + '?v='), [pa.image, pa2.image]);
  r = await call(pa2.image);
  check('and it serves the NEW bytes', r.buf.equals(B.bytes));
  await sleep(50);
  const sp2 = await call('/settings/public?img=url');
  check('the banner address changed after a new upload (the app sees it within the 5-minute settings cache; the save clears it at once)', sp2.body.banners.hero !== sp.body.banners.hero, [sp.body.banners.hero, sp2.body.banners.hero]);
  r = await call(sp2.body.banners.hero);
  check('and it serves the NEW banner bytes', r.buf.equals(png(300, 'Z').bytes));

  console.log('\n── 5. Anything else is refused, never served');
  for (const [name, p] of [['unknown kind', '/img/nothing/x'], ['unknown product', '/img/product/doesnotexist'], ['unknown banner', '/img/banner/bannerNope'], ['a product with no picture', '/img/product/' + (pc && pc.id)], ['a slot that holds a web address', '/img/banner/bannerTeam']]) {
    r = await call(p);
    if (name.includes('web address')) check(name + ': redirects to that address, serves no bytes', r.code === 302 && r.headers.get('location') === 'https://example.com/team.jpg', [r.code, r.headers.get('location')]);
    else check(name + ': refused with 404', r.code === 404, r.code);
  }
  r = await call('/admin/settings/update', { token: owner, body: { rulesText: png(5, 'R').data } });
  const rules = await call('/settings/public');
  check('(set-up) another setting really does hold a picture-shaped value', rules.body.rulesText === png(5, 'R').data, [r.code, String(rules.body.rulesText).slice(0, 30)]);
  r = await call('/img/setting/rulesText');
  check('but settings other than the announcement picture are never served as pictures', r.code === 404, r.code);
  await call('/admin/settings/update', { token: owner, body: { rulesText: '' } });
  await call('/admin/settings/update', { token: owner, body: { announcementBg: 'data:text/html;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') } });
  r = await call('/img/setting/announcementBg');
  check('a stored value that is not an image type (HTML) is refused, not served', r.code === 404, [r.code, r.headers.get('content-type')]);
  await call('/admin/settings/update', { token: owner, body: { announcementBg: png(5, 'S', 'image/svg+xml').data } });
  r = await call('/img/setting/announcementBg');
  check('an SVG is served, sandboxed', r.code === 200 && r.headers.get('content-type') === 'image/svg+xml' && /sandbox/.test(r.headers.get('content-security-policy')), [r.code, r.headers.get('content-type')]);

  console.log('\n── 6. Pictures are not counted against the per-minute request cap');
  let limited = 0; const codes = [];
  for (let i = 0; i < 80; i++) { const rr = await fetch(BASE + pa2.image); codes.push(rr.status); await rr.arrayBuffer(); }
  // the real cap is 400/minute: fire 450 small requests through a tiny picture
  await call('/admin/products/save', { token: owner, body: { key: 'wt', label: 'Tiny', price: 30000, cycle: 8, image: png(0, 'T').data } });
  const tiny = (await call('/products?img=url')).body.products.find(p => p.key === 'wt');
  await Promise.all(Array.from({ length: 450 }, () => fetch(BASE + tiny.image).then(async x => { if (x.status === 429) limited++; await x.arrayBuffer(); })));
  check('450 picture requests in a row: none refused with "Too many requests"', limited === 0, limited);
  r = await call('/products');
  check('and the rest of the API is still answering', r.code === 200, r.code);

  console.log('\n── 7. The app asks for addresses and builds full ones (source check)');
  const mod = fs.readFileSync('original_module.js', 'utf8');
  check("loadPublicSettings asks '/settings/public?img=url'", mod.includes("api('/settings/public?img=url')"));
  check("loadProducts asks '/products?img=url'", mod.includes("api('/products?img=url')"));
  check('an address starting /img/ gets the server address put in front (and base64 is left alone)', mod.includes("const imgAbs = u => (typeof u === 'string' && u.startsWith('/img/')) ? SERVER + u : u;"));
  check('banners, the announcement picture and every product picture go through it', mod.includes('[k, imgAbs(v)]') && mod.includes('r.announcementBg = imgAbs(r.announcementBg)') && mod.includes('image: imgAbs(p.image)'));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SUITE CRASH:', e); process.exit(1); });
