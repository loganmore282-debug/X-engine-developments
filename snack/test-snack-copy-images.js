'use strict';
// deploy/copy-images.js: copies the admin-uploaded pictures from one Snack to another through their admin routes (Cameroon -> Uganda on the VPS).
// Two real servers on two ports; the script reads both admin passwords from two secrets files; checks: dry run writes nothing, empty slots are skipped, existing
// pictures are kept unless --overwrite, icons stay PNG, app icon copies both sizes, wrong password / dead server stop before anything is written, nothing is
// ever printed that looks like a password.
const { spawn, spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-copyimg-')), A = 6600 + Math.floor(Math.random() * 90), B = A + 100;
const KA = 'cameroon-admin-key-AAAA111', KB = 'uganda-admin-key-BBBB222', sleep = ms => new Promise(r => setTimeout(r, ms));
let out = ''; const kids = [];
function boot(port, key) { const c = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: key, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir + '-' + port, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '-' + port + '/bk', SNACK_SIGNUP_OTP: '0', SNACK_REQUIRE_INVITE: '0', PUBLIC_API_URL: 'http://127.0.0.1:' + port }) }); c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d); kids.push(c); return c; }
const waitUp = async b => { for (let i = 0; i < 100; i++) { try { if ((await fetch(b + '/health')).ok) return true; } catch (_) {} await sleep(250); } return false; };
const J = async (b, k, m, p, body) => { const r = await fetch(b + p, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
// A tiny valid PNG of a given size (the app icon must be exactly 512 and 192 square).
function png(w, h, rgb) { const crc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return b => { let c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(w).fill(rgb).flat())]); const raw = Buffer.concat(Array(h).fill(row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); }
const url = (b, mime) => 'data:' + (mime || 'image/png') + ';base64,' + b.toString('base64');
const FROMK = path.join(dir, 'from-secrets.js'), TOK = path.join(dir, 'to-secrets.js');
fs.writeFileSync(FROMK, 'module.exports.ADMIN_KEY = ' + JSON.stringify(KA) + ';\n'); fs.writeFileSync(TOK, 'module.exports.ADMIN_KEY = ' + JSON.stringify(KB) + ';\n');
const run = (args, env) => spawnSync(process.execPath, ['deploy/copy-images.js', ...args], { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { SNACK_FROM_URL: 'http://127.0.0.1:' + A, SNACK_TO_URL: 'http://127.0.0.1:' + B, SNACK_FROM_SECRETS: FROMK, SNACK_TO_SECRETS: TOK }, env || {}) });
(async () => {
  let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
  boot(A, KA); boot(B, KB);
  const a = 'http://127.0.0.1:' + A, b = 'http://127.0.0.1:' + B;
  try {
    ok(await waitUp(a) && await waitUp(b), 'both servers start');
    // ---- the source (Cameroon) has some pictures; the destination (Uganda) already has one of them
    const hero = url(png(8, 8, [255, 140, 0])), logo = url(png(6, 6, [10, 20, 30])), jpg = url(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64'), 'image/jpeg');
    const icon = url(png(32, 32, [1, 2, 3])), banner = url(png(10, 4, [200, 50, 50])), ann = url(png(5, 5, [9, 9, 9]));
    for (const [slot, image] of [['authhero', hero], ['logo', logo], ['mybanner', jpg], ['navhome', icon]]) { const r = await J(a, KA, 'POST', '/admin/snack-image/set', { slot, image }); ok(r.s === 200, 'source: set ' + slot + ' ' + JSON.stringify(r.j)); }
    ok((await J(a, KA, 'POST', '/admin/banner/set', { image: banner })).s === 200, 'source: home banner');
    ok((await J(a, KA, 'POST', '/admin/announcement-image/set', { image: ann })).s === 200, 'source: announcement picture');
    const i512 = png(512, 512, [11, 22, 33]), i192 = png(192, 192, [11, 22, 33]);
    let r = await J(a, KA, 'POST', '/admin/app-icon/set', { png512: url(i512), png192: url(i192) }); ok(r.s === 200, 'source: app icon ' + JSON.stringify(r.j));
    const own = url(png(7, 7, [77, 77, 77]));
    ok((await J(b, KB, 'POST', '/admin/snack-image/set', { slot: 'logo', image: own })).s === 200, 'destination: its own logo');

    // ---- a dry run writes nothing
    let p = run(['--dry']);
    ok(p.status === 0, 'dry run exits 0: ' + p.stdout.slice(-300) + p.stderr);
    ok(/dry run/i.test(p.stdout) && /would copy/.test(p.stdout), 'dry run says what it would copy');
    r = await J(b, KB, 'GET', '/admin/snack-images'); ok(!r.j.authhero && !r.j.mybanner && r.j.logo === own, 'dry run changed nothing on the destination');
    ok(!(await J(b, KB, 'GET', '/admin/banner')).j.image, 'dry run: no home banner written');

    // ---- the real run
    p = run([]); ok(p.status === 0, 'copy exits 0: ' + p.stdout.slice(-400) + p.stderr);
    r = await J(b, KB, 'GET', '/admin/snack-images');
    ok(r.j.authhero === hero, 'login hero copied byte for byte'); ok(r.j.mybanner === jpg, 'a JPEG banner copied'); ok(r.j.icons.navhome === icon, 'an icon copied (still PNG)');
    ok(r.j.logo === own, 'the destination\'s own logo was KEPT (not overwritten by default)');
    ok(!r.j.banner2 && !r.j.teambanner, 'slots empty on the source stay empty');
    ok((await J(b, KB, 'GET', '/admin/banner')).j.image === banner, 'home banner copied');
    ok((await J(b, KB, 'GET', '/admin/announcement-image')).j.image === ann, 'announcement picture copied');
    const bi = await J(b, KB, 'GET', '/admin/brand-assets'); ok(bi.j.appIconCustom === true, 'app icon copied (custom)');
    const g512 = Buffer.from(await (await fetch(b + '/public/app-icon-512.png')).arrayBuffer()), g192 = Buffer.from(await (await fetch(b + '/public/app-icon-192.png')).arrayBuffer());
    ok(g512.equals(i512) && g192.equals(i192), 'both app icon sizes are identical to the source');
    ok(/\[kept\]\s+logo/.test(p.stdout) && /\[copied\]\s+authhero/.test(p.stdout) && /[1-9]\d* copied/.test(p.stdout), 'the report names what was copied and kept');
    ok(!p.stdout.includes(KA) && !p.stdout.includes(KB) && !p.stderr.includes(KA) && !p.stderr.includes(KB), 'neither admin password is ever printed');
    // the source is untouched
    r = await J(a, KA, 'GET', '/admin/snack-images'); ok(r.j.authhero === hero && r.j.logo === logo, 'the source was not changed');

    // ---- --overwrite replaces the kept one; a second run is a clean no-op
    p = run(['--overwrite']); ok(p.status === 0, '--overwrite exits 0');
    r = await J(b, KB, 'GET', '/admin/snack-images'); ok(r.j.logo === logo, '--overwrite replaced the destination\'s logo with the source\'s');
    p = run([]); ok(p.status === 0 && /0 copied/.test(p.stdout), 'running it again copies nothing new');
    // --no-icon leaves the icon alone
    await J(b, KB, 'POST', '/admin/app-icon/clear', {}); p = run(['--no-icon']); ok(p.status === 0 && !/App icon/.test(p.stdout), '--no-icon skips the icon');
    ok((await J(b, KB, 'GET', '/admin/brand-assets')).j.appIconCustom === false, '--no-icon left the app icon alone');

    // ---- it stops BEFORE writing anything when a password is wrong or a server is down
    await J(b, KB, 'POST', '/admin/snack-image/clear', { slot: 'authhero' });
    fs.writeFileSync(TOK, 'module.exports.ADMIN_KEY = "not-the-right-key-12345";\n'); p = run([]); fs.writeFileSync(TOK, 'module.exports.ADMIN_KEY = ' + JSON.stringify(KB) + ';\n');
    ok(p.status === 1 && /did not accept its admin password/.test(p.stderr), 'a wrong destination password stops with a clear message: ' + p.stderr.slice(-200));
    ok(!(await J(b, KB, 'GET', '/admin/snack-images')).j.authhero, 'nothing was written after the password error');
    p = run([], { SNACK_TO_URL: 'http://127.0.0.1:1' }); ok(p.status === 1 && /Cannot reach the destination/.test(p.stderr), 'a stopped destination server stops with a clear message');
    p = run([], { SNACK_FROM_SECRETS: path.join(dir, 'missing.js') }); ok(p.status === 1 && /admin password of the source/.test(p.stderr), 'missing secrets file is explained');
    p = run([], { SNACK_TO_URL: 'http://127.0.0.1:' + A }); ok(p.status === 1 && /same server/.test(p.stderr), 'source = destination is refused');
    // the secrets can also be given directly
    p = run(['--dry'], { SNACK_FROM_SECRETS: path.join(dir, 'missing.js'), SNACK_FROM_KEY: KA }); ok(p.status === 0, 'SNACK_FROM_KEY works instead of a secrets file');
    // ---- product pictures (Admin > Assets): matched by key, only the picture moves
    const pa = (await J(a, KA, 'GET', '/admin/products')).j.products.filter(x => !x.deleted), pb0 = (await J(b, KB, 'GET', '/admin/products')).j.products.filter(x => !x.deleted);
    ok(pa.length >= 4 && pb0.length >= 4, 'both servers start with the starter products (' + pa.length + ', ' + pb0.length + ')');
    const pic = n => url(png(9 + n, 9, [n * 20, 90, 200])), k0 = pa[0].key, k1 = pa[1].key, k2 = pa[2].key;
    // the source gets prices of its own so a copy that also moved prices would show; pictures on the first three
    ok((await J(a, KA, 'POST', '/admin/products/save', { products: [{ ...pa[0], image: pic(1), price: pa[0].price + 111, oldKey: k0 }, { ...pa[1], image: pic(2), oldKey: k1 }, { ...pa[2], image: pic(3), oldKey: k2 }] })).s === 200, 'source: three product pictures');
    ok((await J(b, KB, 'POST', '/admin/products/save', { products: [{ ...pb0[1], image: pic(7), oldKey: pb0[1].key }] })).s === 200, 'destination: its own picture on the second product');
    const pbBefore = (await J(b, KB, 'GET', '/admin/products')).j.products.filter(x => !x.deleted);
    const strip = x => JSON.stringify({ ...x, image: '' });
    let q = run(['--dry', '--no-icon']); ok(q.status === 0 && /Product pictures/.test(q.stdout) && /would copy/.test(q.stdout), 'dry run lists product pictures: ' + q.stdout.slice(-300));
    ok(JSON.stringify((await J(b, KB, 'GET', '/admin/products')).j.products.filter(x => !x.deleted)) === JSON.stringify(pbBefore), 'dry run changed no product');
    q = run(['--no-icon']); ok(q.status === 0, 'copy with products exits 0: ' + q.stdout.slice(-300) + q.stderr);
    const pbAfter = (await J(b, KB, 'GET', '/admin/products')).j.products.filter(x => !x.deleted), by = k => pbAfter.find(x => x.key === k), byB = k => pbBefore.find(x => x.key === k);
    ok(by(k0).image === pic(1), 'first product: the source picture arrived'); ok(by(k1).image === pic(7), 'second product: the destination\'s own picture was KEPT'); ok(by(k2).image === pic(3), 'third product: the source picture arrived');
    ok(strip(by(k0)) === strip(byB(k0)) && strip(by(k2)) === strip(byB(k2)), 'only the picture changed: the destination keeps its own name, price, cycle and the rest');
    ok(by(k0).price !== pa[0].price + 111, 'the source\'s changed price did NOT travel');
    ok(pbAfter.length === pbBefore.length && pbAfter.every((x, i) => x.key === pbBefore[i].key), 'no product was added, removed or reordered');
    ok(/\[copied\]\s+product/.test(q.stdout) && /\[kept\]\s+product/.test(q.stdout), 'the report names copied and kept products');
    q = run(['--overwrite', '--no-icon']); ok((await J(b, KB, 'GET', '/admin/products')).j.products.find(x => x.key === k1).image === pic(2), '--overwrite replaces the destination\'s product picture');
    await J(b, KB, 'POST', '/admin/products/save', { products: [{ ...(await J(b, KB, 'GET', '/admin/products')).j.products.find(x => x.key === k0), image: '', oldKey: k0 }] });
    q = run(['--no-products', '--no-icon']); ok(q.status === 0 && !/Product pictures/.test(q.stdout) && !(await J(b, KB, 'GET', '/admin/products')).j.products.find(x => x.key === k0).image, '--no-products leaves product pictures alone');
    // a source product the destination does not have is reported (and by-position matches by place instead)
    ok((await J(a, KA, 'POST', '/admin/products/save', { products: [{ ...pa[3], key: 'only-here', oldKey: pa[3].key, image: pic(4) }] })).s === 200, 'source: a product the destination does not have');
    q = run(['--dry', '--no-icon']); ok(/only-here/.test(q.stdout) && /no product with this key/.test(q.stdout) && /--by-position/.test(q.stdout) && q.status === 2, 'a product with no match is reported with the hint and exits 2');
    q = run(['--dry', '--no-icon', '--by-position']); ok(/matched by position/.test(q.stdout) && /only-here/.test(q.stdout) && !/no product with this key/.test(q.stdout), '--by-position matches by place in the list');
    ok((await J(a, KA, 'POST', '/admin/products/delete', { key: 'only-here' })).s === 200, 'source: the extra product removed again');
  } catch (e) { fails++; console.log('ERROR', e.stack || e); }
  for (const c of kids) try { c.kill(); } catch (_) {}
  console.log(fails ? ('copy images: ' + fails + ' FAILED of ' + n + '\n' + out.split('\n').slice(-8).join('\n')) : ('copy images: all ' + n + ' checks pass'));
  process.exit(fails ? 1 : 0);
})();
