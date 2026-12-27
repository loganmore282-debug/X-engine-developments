'use strict';
// PICTURES: every place in the member app that shows art can be replaced from the admin panel, per country, with no redeploy.
// Real server, both countries. Covers upload / replace / remove per slot, what is refused (SVG, wrong bytes, too big, too small, GIF, non-admin, no country),
// that private metadata (camera, GPS, comments) never reaches the public picture, the public list (tiny, no data: blobs), the cache headers
// (a year for an exact version, revalidate otherwise, 304 on ETag), French/English isolation, product pictures as addresses, and the slot table itself.
const { harness } = require('./test-choco-lib'), h = harness('images');
const art = require('./art');

// ── pictures made here (no files needed) ──
const { png } = require('./test-image-fixtures');
// 96 x 48 JPEG and WebP (made with an image library) that carry a camera name (EXIF) and, for the JPEG, a comment: both must be gone from the public copy
const JPEG_EXIF = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QA8RXhpZgAATU0AKgAAAAgAAgEPAAIAAAANAAAAJgESAAMAAAABAAEAAAAAAABTZWNyZXRDYW1lcmEAAP/+AA5wcml2YXRlIG5vdGX/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAwAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD87IdK9quw6V04rpYdK6cVdi0r/Zr+iZ4zzPlsNmHmc1FpX+zVyHSvaumh0r2q5DpX+zXDPGeZ9Xhsw8zmodK/2auxaV/s10sWlf7NXYdJ/wBmuGeM8z6rDZh5nNQ6T/s1ch0n/ZrpodJ/2auRaV/s1wTxnmfV4bMPM5qLSv8AZq7DpX+zXSw6V/s1dh0r2rhnjPM+rw2YeZzUOle1XItK9q6aLSvarkOldOK4J4zzPqsNmHmeSxaV/s1dh0r2rpYdK9quw6V/s16E8Z5n+cWGx/mc1DpX+zV2LSv9muli0r/Zq7DpP+zXBPGeZ9Xhsf5nMw6T/s1dh0n/AGa6WHSf9mrsWlf7NcM8Z5n1WGx/mc1FpX+zV2HSv9mulh0r/Zq7DpXtXDPGeZ9Xhsf5nMw6V7Vdi0r2rpYtK9quw6V04rhnjPM+rw2P8zmodK6cVdh0r2rpYdK9quxaV7VwTxnmfV4bH+Z5JDpX+zV2LSv9mumi0r/Zq5DpP+zXfPGeZ/nFhsftqc1DpP8As1dh0n/ZrpYdJ/2auxaV/s1wzxnmfV4bH7anMxaV/s1dh0r/AGa6aHSv9mrkOle1cE8Z5n1WGx+2pzUOle1XYtK/2a6WLSv9mrsOldOK4Z4zzPq8Nj9tTmodK6cVch0r2rpodK9quRaV7VwzxnmfV4bH7anNRaV7Vdh0rp8tdLDpXT5auw6V/s1wTxnmfVYbH7an/9k=', 'base64');
const WEBP_EXIF = Buffer.from('UklGRl4BAABXRUJQVlA4WAoAAAAIAAAAXwAALwAAVlA4IAQBAABQCACdASpgADAAPjEYikOiIaEopXVYARAGCUBkgHmA/QD+AO0C66S/a/yA5qCEkGAWn8Ay0G/estZ8T4rxAn/////TKxkF/////rAA/v+LjhuLaeBv/71qPcTN1Ia+0ZfubvOZh1qR6tXjk7tQhSSWPtBnkP/nbwx7RvQTK3dN/7UdGeIKjePJbVhR7YK9Rx5cTKrRBJY92/yfT0Kpm3AfOaEsPayezHsm2o4aTNGpcfGjXmAgUsvOz3pThjfGiMh1I2tQ+0IAdAGpGhHqycKwytPJ7f32sJq/VpeJ7C8REDTBsH3E0QEUCT79tWE6RbesBH1vBFSejodGPF5WMfBi3IAAAEVYSUY0AAAATU0AKgAAAAgAAgEPAAIAAAANAAAAJgESAAMAAAABAAEAAAAAAABTZWNyZXRDYW1lcmEAAA==', 'base64');
const SECRET = 'SecretCamera', NOTE = 'private note';

(async () => { try {
  await h.start();
  const base = h.base, auth = { authorization: 'Bearer ' + h.KEY };
  const raw = (method, p, body, type, headers) => fetch(base + p, { method, headers: Object.assign({}, headers === null ? {} : (headers || auth), type ? { 'content-type': type } : {}), body });
  const up = async (slot, buf, region, type, headers) => { const r = await raw('POST', '/admin/art/' + slot + '?region=' + (region || 'ug'), buf, type || 'image/png', headers); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const pub = async region => (await h.call('GET', '/public/choco-images?region=' + region)).j;
  const get = async (url, headers) => fetch(url.replace(/^https?:\/\/[^/]+/, base), { headers });

  // ── the table: every place has what the panel and the docs need ──
  h.ok(art.SLOTS.length >= 30, 'at least 30 picture places', art.SLOTS.length);
  h.ok(art.SLOTS.every(s => s.key && s.label && s.where && s.w > 0 && s.h > 0 && s.rw >= s.w * 2.9 && s.rh >= s.h * 2.9 && s.max >= Math.max(s.rw, s.rh)), 'each place recommends about three times its on-screen size and accepts at least that');
  h.eq(new Set(art.SLOTS.map(s => s.key)).size, art.SLOTS.length, 'place names are unique');
  const missing = art.SLOTS.filter(s => s.builtin && !require('fs').existsSync(require('path').join(__dirname, 'design/art', s.builtin)));
  h.eq(missing.map(s => s.key), [], 'every built-in file named by a place exists in design/art');
  const docs = require('fs').readFileSync(require('path').join(__dirname, 'IMAGE-SLOTS.md'), 'utf8');
  h.eq(art.SLOTS.filter(s => !docs.includes('`' + s.key + '`')).map(s => s.key), [], 'IMAGE-SLOTS.md lists every place');

  // ── nothing uploaded yet ──
  let r = await h.admin('GET', '/admin/art', null, 'ug'); h.eq(r.s, 200, 'admin list');
  h.eq(r.j.slots.length, art.SLOTS.length, 'the list has every place'); h.ok(r.j.slots.every(s => !s.uploaded && s.url === null && (!s.builtin || /\/public\/art-default\//.test(s.builtinUrl))), 'all start on the built-in picture, with a preview address');
  let l = await pub('ug'); h.ok(l.status === 'success' && l.logo === null && l.promo === null && Object.keys(l.art).length === 0, 'the public list is empty at first', l);
  r = await get(r.j.slots.find(s => s.builtin).builtinUrl); h.ok(r.status === 200 && /svg/.test(r.headers.get('content-type')) && /sandbox/.test(r.headers.get('content-security-policy') || ''), 'a built-in preview is served as SVG, sandboxed');
  // the photographs and the 3D Salary pictures are built-in pictures too: each is served as a real WebP (never labelled SVG), the bytes are a WebP file, nothing may sniff them into something else
  const photoSlots = (await h.admin('GET', '/admin/art', null, 'ug')).j.slots.filter(x => /\.webp$/.test(x.builtin));
  h.eq(photoSlots.map(x => x.key).sort().join(','), 'announcement,banner2,banner3,emptybox,emptyteam,giftcode,home,profilebanner,promo,salaryannual,salarymonthly,salarypageannual,salarypagemonthly,salarypageweekly,salaryweekly', 'these places start on the photographs and 3D pictures');
  for (const sl of photoSlots) {
    const pr = await get(sl.builtinUrl), buf = Buffer.from(await pr.arrayBuffer());
    h.ok(pr.status === 200 && pr.headers.get('content-type') === 'image/webp' && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP' && pr.headers.get('x-content-type-options') === 'nosniff', 'the built-in ' + sl.key + ' (' + sl.builtin + ') is served as a real WebP with the right type', [pr.status, pr.headers.get('content-type')]);
  }
  // every SVG built-in is still served as SVG (the type follows the file, not a guess)
  for (const sl of (await h.admin('GET', '/admin/art', null, 'ug')).j.slots.filter(x => /\.svg$/.test(x.builtin)).slice(0, 4)) { const pr = await get(sl.builtinUrl); h.ok(pr.status === 200 && /svg/.test(pr.headers.get('content-type')), 'the built-in ' + sl.key + ' is still served as SVG'); }

  // ── upload per place ──
  const wk = png(351, 345, { alpha: true });   // salary icon: a transparent PNG at 3x
  r = await up('salaryweekly', wk); h.eq(r.s, 200, 'weekly salary icon uploaded', r.j); h.ok(r.j.slot.uploaded && r.j.slot.w === 351 && r.j.slot.h === 345 && /\/public\/art\/salaryweekly\.png\?region=ug&v=[0-9a-f]{12}$/.test(r.j.slot.url), 'answer carries the versioned address and the real size', r.j.slot);
  l = await pub('ug'); const a = l.art.salaryweekly; h.ok(a && a.w === 351 && a.h === 345 && a.url === r.j.slot.url, 'it is in the public list', l);
  h.ok(JSON.stringify(l).length < 2000 && !JSON.stringify(l).includes('data:'), 'the public list stays tiny and carries no data: pictures', JSON.stringify(l).length);
  h.ok(!l.art.salarymonthly && !l.art.salaryannual, 'only that one place changed');
  let g = await get(a.url);
  const served = Buffer.from(await g.arrayBuffer());
  h.ok(g.status === 200 && g.headers.get('content-type') === 'image/png', 'the picture is served as PNG');
  h.ok(served.equals(wk), 'byte for byte: nothing is re-encoded or blurred');
  h.ok(/immutable/.test(g.headers.get('cache-control')) && /max-age=31536000/.test(g.headers.get('cache-control')), 'exact version: cached for a year', g.headers.get('cache-control'));
  h.ok(g.headers.get('etag') && g.headers.get('x-content-type-options') === 'nosniff' && g.headers.get('cross-origin-resource-policy') === 'cross-origin', 'ETag, nosniff, usable from the app origin');
  h.ok(/sandbox/.test(g.headers.get('content-security-policy') || ''), 'sandboxed even if opened directly');
  g = await get(a.url, { 'if-none-match': g.headers.get('etag') }); h.eq(g.status, 304, 'a repeat visit costs a 304');
  g = await get(a.url.replace(/v=[0-9a-f]+/, 'v=000000000000')); h.ok(g.status === 200 && !/immutable/.test(g.headers.get('cache-control')) && /must-revalidate/.test(g.headers.get('cache-control')), 'a stale address still shows the current picture but is not cached for a year', g.headers.get('cache-control'));
  g = await get(a.url.replace('region=ug', 'region=ci')); h.eq(g.status, 404, 'the other country does not have it');

  // ── metadata never reaches the public copy ──
  const dirtyPng = png(200, 100, { text: 'GPS 0.31,32.58 ' + SECRET });
  r = await up('promo', dirtyPng); h.eq(r.s, 200, 'promo uploaded (PNG with a text note)', r.j);
  let body = Buffer.from(await (await get((await pub('ug')).art.promo.url)).arrayBuffer());
  h.ok(!body.includes(SECRET) && !body.includes('tEXt') && body.length < dirtyPng.length, 'PNG text note removed');
  h.ok(body.subarray(0, 8).equals(dirtyPng.subarray(0, 8)) && body.includes('IDAT'), 'and it is still the same picture (pixel data kept)');
  h.ok(JPEG_EXIF.includes(SECRET) && JPEG_EXIF.includes(NOTE) && WEBP_EXIF.includes(SECRET), 'the test pictures really carry the private notes');
  r = await up('home', JPEG_EXIF, 'ug', 'image/jpeg'); h.eq(r.s, 200, 'JPEG uploaded', r.j);
  body = Buffer.from(await (await get((await pub('ug')).art.home.url)).arrayBuffer());
  h.ok(body[0] === 0xff && body[1] === 0xd8 && !body.includes(SECRET) && !body.includes(NOTE) && !body.includes('Exif') && body.length < JPEG_EXIF.length, 'JPEG camera name, comment and EXIF removed', body.length);
  h.ok((await pub('ug')).art.home.w === 96 && (await pub('ug')).art.home.h === 48, 'size read from the JPEG itself');
  r = await up('banner3', WEBP_EXIF, 'ug', 'image/webp'); h.eq(r.s, 200, 'WebP uploaded', r.j);
  body = Buffer.from(await (await get((await pub('ug')).art.banner3.url)).arrayBuffer());
  h.ok(body.subarray(0, 4).toString() === 'RIFF' && body.subarray(8, 12).toString() === 'WEBP' && !body.includes(SECRET) && !body.includes('EXIF') && body.readUInt32LE(4) === body.length - 8, 'WebP EXIF removed, container still valid');

  // ── replace ──
  const v1 = (await pub('ug')).art.salaryweekly.v;
  r = await up('salaryweekly', png(300, 295, { alpha: true })); h.eq(r.s, 200, 'replaced');
  const v2 = (await pub('ug')).art.salaryweekly; h.ok(v2.v !== v1 && v2.w === 300, 'a new picture is a new address (shows at once, no stale cache)', [v1, v2.v]);
  h.eq((await get(v2.url)).status, 200, 'new address works');

  // ── per country ──
  r = await up('salaryweekly', png(351, 345, { alpha: true }), 'ci'); h.eq(r.s, 200, 'same place, other country');
  const lci = await pub('ci'), lug = await pub('ug');
  h.ok(lci.art.salaryweekly && lci.art.salaryweekly.url.includes('region=ci') && lci.art.salaryweekly.w === 351 && lug.art.salaryweekly.w === 300, 'each country keeps its own picture');
  h.ok(!lci.art.promo && lug.art.promo, 'a picture set for Uganda is not shown in Côte d\'Ivoire');
  h.ok(lug.promo && lug.promo.includes('/public/art/promo.png') && lci.promo === null, 'the older fields (promo) follow the same rule');

  // ── remove ──
  r = await raw('DELETE', '/admin/art/promo?region=ug'); h.eq(r.status, 200, 'removed');
  h.ok(!(await pub('ug')).art.promo && (await get(lug.promo)).status === 404, 'built-in shows again (listing empty, address gone)');
  r = await raw('POST', '/admin/art/salaryweekly/clear?region=ci', ''); h.eq(r.status, 200, 'POST .../clear also works');
  h.ok(!(await pub('ci')).art.salaryweekly && (await pub('ug')).art.salaryweekly, 'only Côte d\'Ivoire lost its picture');

  // ── refusals ──
  const bad = async (m, slot, buf, type, want, region) => { const x = await up(slot, buf, region || 'ug', type); h.ok(x.s === (want || 400) && x.j && x.j.status === 'error' && typeof x.j.message === 'string' && x.j.message.length > 8, m + ' (' + x.s + ': ' + (x.j && x.j.message) + ')'); return x; };
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><rect width="40" height="40"/></svg>');
  await bad('SVG refused (it is a program)', 'promo', svg, 'image/png');
  await bad('SVG refused even with an SVG type', 'promo', svg, 'image/svg+xml', 400);
  await bad('HTML refused', 'promo', Buffer.from('<!doctype html><html><body>x</body></html>' + ' '.repeat(100)), 'image/png');
  await bad('text pretending to be a PNG refused', 'promo', Buffer.from('this is not a picture at all, just words '.repeat(10)), 'image/png');
  await bad('a PNG header with nothing after it refused', 'promo', png(64, 64).subarray(0, 30), 'image/png');
  await bad('GIF refused', 'promo', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(64)]), 'image/png');
  await bad('a too-small picture refused', 'promo', png(8, 8), 'image/png');
  await bad('a one-pixel-high strip refused', 'promo', png(600, 40), 'image/png');
  await bad('more pixels than the place accepts refused', 'salaryweekly', png(1200, 1200, { alpha: true }), 'image/png');
  await bad('a huge file refused', 'promo', Buffer.concat([png(64, 64), Buffer.alloc(7 * 1048576)]), 'image/png', 413);
  r = await up('nosuchplace', png(64, 64)); h.eq(r.s, 400, 'unknown place refused');
  r = await up('promo', png(64, 64), 'all'); h.ok(r.s === 400 && /one country/i.test(r.j.message), 'no country chosen: refused with a plain message', r.j);
  r = await up('promo', png(64, 64), 'ug', 'image/png', null); h.eq(r.s, 401, 'no login: refused');
  r = await up('promo', png(64, 64), 'ug', 'image/png', { authorization: 'Bearer not-the-key' }); h.eq(r.s, 401, 'wrong key: refused');
  r = await raw('DELETE', '/admin/art/salaryweekly?region=ug', undefined, undefined, null); h.eq(r.status, 401, 'removing needs a login too');
  const member = await h.signup(h.UG(7)); r = await raw('POST', '/admin/art/promo?region=ug', png(64, 64), 'image/png', { authorization: 'Bearer ' + member.token }); h.eq(r.status, 401, 'a member cannot upload');
  r = await raw('GET', '/admin/art?region=ug', undefined, undefined, null); h.eq(r.status, 401, 'the admin list needs a login');
  h.ok((await pub('ug')).art.salaryweekly && !(await pub('ug')).art.promo, 'nothing refused changed anything');

  // ── the older admin routes (Banners tab) still work and feed the same store ──
  const dataUrl = 'data:image/png;base64,' + png(300, 120).toString('base64');
  r = await h.admin('POST', '/admin/choco-image/set', { slot: 'banner2', image: dataUrl }, 'ci'); h.eq(r.s, 200, 'old route: set');
  l = await pub('ci'); h.ok(l.banner2 && l.art.banner2 && l.art.banner2.w === 300 && !(await pub('ug')).art.banner2, 'it lands in the new store, in that country only', l);
  r = await h.admin('GET', '/admin/choco-images', null, 'ci'); h.ok(r.j.banner2 && r.j.banner2.startsWith('data:image/png'), 'old admin list still gives the picture');
  r = await h.admin('POST', '/admin/choco-image/set', { slot: 'banner2', image: 'data:image/svg+xml;base64,' + svg.toString('base64') }, 'ci'); h.eq(r.s, 400, 'old route refuses SVG too');
  r = await h.admin('POST', '/admin/choco-image/clear', { slot: 'banner2' }, 'ci'); h.eq(r.s, 200, 'old route: clear'); h.ok(!(await pub('ci')).art.banner2, 'gone');

  // ── product pictures are addresses, not blobs ──
  const pr = await h.admin('POST', '/admin/products/save', { products: [{ key: 'pic1', name: 'Pic', price: 100000, durationDays: 10, dailyProfit: 15000, image: 'data:image/png;base64,' + png(150, 150).toString('base64') }] }, 'ug');
  h.eq(pr.s, 200, 'product with a picture saved', pr.j);
  const prods = (await h.call('GET', '/public/products?region=ug')).j.products, p1 = prods.find(p => p.key === 'pic1');
  h.ok(p1 && /^https?:\/\/.+\/public\/product-image\/pic1\?region=ug&v=/.test(p1.image), 'the shop list carries an address', p1 && p1.image);
  const pg = await get(p1.image); h.ok(pg.status === 200 && pg.headers.get('content-type') === 'image/png' && /immutable/.test(pg.headers.get('cache-control')), 'the product picture is its own cached file');
  h.ok(JSON.stringify(prods).length < 6000, 'the product list is small', JSON.stringify(prods).length);
  const bad2 = await h.admin('POST', '/admin/products/save', { products: [{ key: 'pic2', name: 'Pic', price: 100000, durationDays: 10, dailyProfit: 15000, image: 'data:image/svg+xml;base64,' + svg.toString('base64') }] }, 'ug');
  h.eq(bad2.s, 400, 'a product cannot carry an SVG picture');
  h.eq((await h.call('GET', '/public/product-image/pic1?region=ci')).s, 404, 'another country does not see it');
  await h.finish('pictures (upload, replace, remove, validation, per-country, cache): ' + art.SLOTS.length + ' places');
} catch (e) { await h.fail(e); } })();
