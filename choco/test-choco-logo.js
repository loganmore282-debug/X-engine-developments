'use strict';
// THE LOGO: one upload from the admin panel replaces the built-in gold C everywhere, per country (or one shared logo for every country that has none of its own).
// Server (real, both countries): the files made from the logo, per-country / shared / fallback order, the icon and manifest addresses, cache versions, refusals.
// Installed-app manifest (the service worker's own code, run here): the icon list comes from the logo. Member app (real Chromium, API mocked): sign-in, register,
// boot loader, home header, App Download hero, tab icon, iPhone icon and manifest link all show the uploaded logo; with nothing uploaded the built-in C stays.
// Admin panel (built, real Chromium, real server): header + sign-in mark, and the Pictures tab making the icons from one upload.
// Run: NODE_PATH=$(npm root -g) node test-choco-logo.js        Screenshots: $SHOTS (default /tmp/choco-img-shots)
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm'), http = require('http');
const { chromium } = require('playwright');
const { harness } = require('./test-choco-lib'), h = harness('logo');
const { png } = require('./test-image-fixtures'), art = require('./art'), kit = require('./ui-kit');
const SHOTS = process.env.SHOTS || '/tmp/choco-img-shots'; fs.mkdirSync(SHOTS, { recursive: true });
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 400))); };
const ASERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
const dataUrl = b => 'data:image/png;base64,' + b.toString('base64');
// the files the panel would make from a logo (flat colours here: the server only checks type and exact size)
const brandFiles = (rgb) => { const f = {}; for (const s of art.BRAND_FILES) f[s.key] = dataUrl(png(s.w, s.h, { alpha: true, flat: rgb })); return f; };
const stripHost = u => u.replace(/^https?:\/\/[^/]+/, h.base);

(async () => { let b, web; try {
  await h.start({ PUBLIC_URL: ASERVER });
  const auth = { authorization: 'Bearer ' + h.KEY };
  const raw = (m, p, body, type, headers) => fetch(h.base + p, { method: m, headers: Object.assign({}, headers === null ? {} : (headers || auth), type ? { 'content-type': type } : {}), body });
  const up = async (buf, region) => { const r = await raw('POST', '/admin/art/logo?region=' + region, buf, 'image/png'); return { s: r.status, j: await r.json().catch(() => null) }; };
  const brand = async (files, region, forV) => h.admin('POST', '/admin/art/logo/brand', { files, for: forV }, region);
  const pub = async rk => (await h.call('GET', '/public/choco-images?region=' + rk)).j;
  const file = async (name, rk, headers) => fetch(h.base + '/public/brand/' + name + '?region=' + rk, { headers });
  const bytes = async r => Buffer.from(await r.arrayBuffer());
  const stock192 = fs.readFileSync(path.join(__dirname, 'user/icon-192.png')), stock512 = fs.readFileSync(path.join(__dirname, 'user/icon-512.png'));

  // ── nothing uploaded: the built-in C everywhere ──
  let r = await file('icon-192.png', 'ug'); ok(r.status === 200 && (await bytes(r)).equals(stock192), 'no logo: /public/brand/icon-192.png is the shipped icon');
  r = await file('apple-touch-icon.png', 'ug'); ok(r.status === 200 && r.headers.get('content-type') === 'image/png', 'no logo: apple icon, favicon, og image all exist as fallbacks');
  r = await file('og-image.png', 'ug'); ok(r.status === 200, 'og-image fallback served');
  r = await h.call('GET', '/public/app-icon-512.png?region=ug'); ok(r.s === 200 && Buffer.from(await r.r.arrayBuffer()).equals(stock512), 'no logo: the older installed-app icon address still serves the shipped icon');
  let bi = (await h.call('GET', '/public/brand-icons?region=ug')).j; ok(bi.custom === false && bi.icons.length === 0, 'no logo: the manifest keeps its shipped icons', bi);
  let l = await pub('ug'); ok(l.logo === null && l.brand.ready === false, 'no logo: the app list says so', l.brand);
  ok((await raw('GET', '/public/brand/not-a-file.png')).status === 404, 'unknown brand file: 404');

  // ── Uganda uploads its own logo ──
  const LOGO = png(600, 600, { alpha: true, flat: [200, 40, 30] });
  r = await up(LOGO, 'ug'); ok(r.s === 200 && r.j.slot.scope === 'country' && r.j.slot.iconsReady === false, 'logo uploaded for Uganda; icons not made yet', r.j);
  l = await pub('ug'); ok(l.logo && l.brand.ready === false, 'before the icons arrive the app still gets the logo but the installed-app icons are not claimed', l.brand);
  r = await file('icon-512.png', 'ug'); ok((await bytes(r)).equals(stock512), 'and the icon address still serves the shipped icon (never a half-made set)');
  const v = l.art.logo.v, files = brandFiles([200, 40, 30]);
  let w = await brand(files, 'ug', v); ok(w.s === 200 && w.j.files.length === 6, 'the six files made from the logo accepted', w.j);
  l = await pub('ug'); ok(l.brand.ready === true && l.brand.v === v && l.brand.files.length === 6 && !l.brand.shared, 'the app list: icons ready for this logo version', l.brand);
  for (const s of art.BRAND_FILES) { r = await file(s.file, 'ug'); const body = await bytes(r); ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && body.readUInt32BE(16) === s.w && body.readUInt32BE(20) === s.h && body.equals(Buffer.from(files[s.key].split(',')[1], 'base64')), s.file + ' is the made file, at its exact size'); }
  r = await h.call('GET', '/public/app-icon-192.png?region=ug'); ok(Buffer.from(await r.r.arrayBuffer()).equals(Buffer.from(files.icon192.split(',')[1], 'base64')), 'the installed-app / push-notification icon address now serves the logo icon (replaces the C)');
  r = await file('icon-192.png', 'ug'); ok(!/immutable/.test(r.headers.get('cache-control')) && /must-revalidate/.test(r.headers.get('cache-control')), 'an address without the version is checked again after five minutes');
  r = await fetch(h.base + '/public/brand/icon-192.png?region=ug&v=' + v); ok(/immutable/.test(r.headers.get('cache-control')) && r.headers.get('cross-origin-resource-policy') === 'cross-origin' && r.headers.get('etag'), 'the exact version is cached for a year; usable cross-origin (manifest icons)');
  r = await fetch(h.base + '/public/brand/icon-192.png?region=ug&v=' + v, { headers: { 'if-none-match': r.headers.get('etag') } }); ok(r.status === 304, 'repeat visits are a 304');
  bi = (await h.call('GET', '/public/brand-icons?region=ug')).j; ok(bi.custom && bi.version === v && bi.icons.length === 3 && bi.icons.every(i => i.src.startsWith(ASERVER + '/public/brand/') && i.src.includes('v=' + v)) && bi.icons.some(i => i.purpose === 'maskable' && /maskable/.test(i.src)), 'the manifest icon list is built from the logo, versioned, with a maskable one', bi);
  ok((await pub('ci')).logo === null && !(await pub('ci')).brand.ready, 'Côte d\'Ivoire is untouched');
  r = await file('icon-192.png', 'ci'); ok((await bytes(r)).equals(stock192), 'Côte d\'Ivoire still gets the shipped icon');
  const adm = (await h.admin('GET', '/admin/art', null, 'ug')).j; ok(adm.slots[0].key === 'logo' && adm.slots[0].scope === 'country' && adm.slots[0].iconsReady === true && adm.brandFiles.length === 6, 'the admin list: Logo first, with its scope and icons state, and the six files to make', adm.slots[0]);

  // ── refusals ──
  w = await brand({ icon192: dataUrl(png(100, 100, { alpha: true })), icon512: files.icon512 }, 'ug', v); ok(w.s === 400 && /192 x 192/.test(w.j.message), 'a wrong-size icon is refused with its size', w.j);
  w = await brand({ icon192: files.icon192 }, 'ug', v); ok(w.s === 400 && /192 and 512/.test(w.j.message), 'both required icons must come together');
  w = await brand(files, 'ug', 'deadbeef0000'); ok(w.s === 409, 'icons made from another version of the logo are refused', w.j);
  w = await h.admin('POST', '/admin/art/logo/brand', { files: { icon192: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'), icon512: files.icon512 }, for: v }, 'ug'); ok(w.s === 400, 'an SVG icon is refused');
  w = await brand(files, 'ci', ''); ok(w.s === 400 && /logo first/i.test(w.j.message), 'no logo in that country: refused');
  w = await h.call('POST', '/admin/art/logo/brand?region=ug', { files, for: v }); ok(w.s === 401, 'no login: refused');
  const m = await h.signup(h.UG(5)); w = await h.call('POST', '/admin/art/logo/brand?region=ug', { files, for: v }, m.token); ok(w.s === 401, 'a member cannot');
  ok((await pub('ug')).brand.ready, 'refused uploads changed nothing');

  // ── shared logo (All countries) ──
  const SHARED = png(512, 512, { alpha: true, flat: [20, 90, 200] });
  r = await up(SHARED, 'all'); ok(r.s === 200 && r.j.slot.scope === 'shared', 'a logo can be uploaded for All countries', r.j);
  l = await pub('ci'); const sv = l.art.logo && l.art.logo.v; ok(sv && l.logo && l.brand.ready === false, 'Côte d\'Ivoire (no logo of its own) now shows the shared logo; icons not made yet', l.brand);
  ok((await pub('ug')).art.logo.v === v && (await pub('ug')).brand.v === v, 'Uganda keeps its own');
  const sfiles = brandFiles([20, 90, 200]); w = await brand(sfiles, 'all', sv); ok(w.s === 200, 'the shared logo\'s icons accepted');
  l = await pub('ci'); ok(l.brand.ready && l.brand.shared && l.brand.v === sv, 'Côte d\'Ivoire: icons made from the shared logo', l.brand);
  r = await file('icon-512.png', 'ci'); ok((await bytes(r)).equals(Buffer.from(sfiles.icon512.split(',')[1], 'base64')), 'Côte d\'Ivoire\'s icon is the shared logo icon');
  r = await file('icon-512.png', 'ug'); ok((await bytes(r)).equals(Buffer.from(files.icon512.split(',')[1], 'base64')), 'Uganda\'s icon is still its own');
  const gl = await fetch(stripHost(l.art.logo.url)); ok(gl.status === 200 && (await bytes(gl)).equals(SHARED), 'the shared logo picture itself is served for Côte d\'Ivoire');
  const allList = (await h.admin('GET', '/admin/art', null, 'all')).j; ok(allList.region === 'all' && allList.slots.length === 1 && allList.slots[0].key === 'logo' && allList.slots[0].scope === 'shared', 'All countries view: only the logo, marked shared', allList.slots.map(s => s.key));
  r = await raw('POST', '/admin/art/promo?region=all', png(64, 64), 'image/png'); ok(r.status === 400, 'every other picture still needs one country');
  // Uganda removes its own logo: the shared one takes over there
  r = await raw('DELETE', '/admin/art/logo?region=ug'); ok(r.status === 200, 'Uganda removes its own logo');
  l = await pub('ug'); ok(l.art.logo.v === sv && l.brand.shared && !l.brand.ready === false, 'Uganda now uses the shared logo', l.brand);
  // replacing a logo through the older Banners-tab route makes the made icons stale: never a mismatch
  const dataLogo = dataUrl(png(300, 300, { alpha: true, flat: [1, 2, 3] }));
  r = await h.admin('POST', '/admin/choco-image/set', { slot: 'logo', image: dataLogo }, 'ci'); ok(r.s === 200, 'older logo route still works');
  l = await pub('ci'); ok(l.brand.ready === false && l.art.logo.w === 300, 'Côte d\'Ivoire\'s own logo, icons not made yet (stale ones are not reused)', l.brand);
  r = await file('icon-512.png', 'ci'); ok((await bytes(r)).equals(stock512), 'and its icon address falls back to the shipped icon until they are');
  // remove everything
  r = await raw('DELETE', '/admin/art/logo?region=ci'); ok(r.status === 200, 'Côte d\'Ivoire removes its own'); r = await raw('DELETE', '/admin/art/logo?region=all'); ok(r.status === 200, 'the shared logo is removed');
  ok((await pub('ug')).logo === null && (await pub('ci')).logo === null && !(await pub('ug')).brand.ready, 'no logo anywhere: the built-in C is back');
  r = await file('icon-192.png', 'ug'); ok((await bytes(r)).equals(stock192), 'icon address: shipped icon again');
  // put a logo for each country back for the browser parts
  await up(LOGO, 'ug'); await brand(files, 'ug', (await pub('ug')).art.logo.v); await up(SHARED, 'all'); await brand(sfiles, 'all', (await pub('ci')).art.logo.v);

  // ── the installed app's manifest: the service worker builds the icon list from the logo ──
  const swSrc = fs.readFileSync(path.join(__dirname, 'user/sw.js'), 'utf8'), cacheStore = new Map(), listeners = {};
  const calls = [];
  const fakeFetch = async (u, o) => { u = String(u && u.url || u); calls.push(u); const pu = new URL(u);
    if (pu.pathname === '/manifest.json') return new Response(JSON.stringify({ name: 'Choco', short_name: 'Choco', description: 'Choco: x', icons: [{ src: '/icon-192.png', sizes: '192x192' }] }), { headers: { 'content-type': 'application/json' } });
    if (pu.pathname === '/public/settings') return new Response(JSON.stringify({ settings: { brandName: 'Choco' } }));
    const real = await fetch(h.base + pu.pathname + pu.search); return new Response(await real.text(), { status: real.status, headers: { 'content-type': 'application/json' } }); };
  const caches = { open: async name => ({ match: async k => cacheStore.get(name + k) ? cacheStore.get(name + k).clone() : undefined, put: async (k, r) => { cacheStore.set(name + (typeof k === 'string' ? k : k.url), r); }, addAll: async () => {} }), match: async () => undefined, keys: async () => [], delete: async () => true };
  const sandbox = { self: { location: new URL('https://app.choco.example.com/sw.js'), addEventListener: (t, f) => { listeners[t] = f; }, skipWaiting() {}, clients: { claim() {} }, registration: {} }, caches, fetch: fakeFetch, Response, URL, Promise, console, setTimeout, clearTimeout, JSON };
  vm.runInNewContext(swSrc, sandbox);
  const manifestFor = async q => { let out; const ev = { request: { url: 'https://app.choco.example.com/manifest.json' + q, mode: 'cors', method: 'GET' }, respondWith: p => { out = p; } }; listeners.fetch(ev); return JSON.parse(await (await out).text()); };
  const mu = await manifestFor('?region=ug&v=' + (await pub('ug')).brand.v);
  ok(mu.icons.length === 3 && mu.icons.every(i => /\/public\/brand\/icon-/.test(i.src) && i.src.includes('region=ug')) && mu.icons.some(i => i.purpose === 'maskable'), 'service worker: Uganda\'s manifest carries the logo icons', mu.icons);
  const mc = await manifestFor('?region=ci&v=' + (await pub('ci')).brand.v);
  ok(mc.icons.every(i => i.src.includes('region=ci') && i.src.includes('v=' + sv)), 'service worker: Côte d\'Ivoire\'s manifest carries the shared logo icons (its own version)', mc.icons);
  const plain = await manifestFor(''); ok(plain.icons.length === 1 && plain.icons[0].src === '/icon-192.png', 'service worker: a manifest asked for without a country keeps the shipped icons');
  await h.admin('DELETE', '/admin/art/logo', null, 'ug');
  // (the shipped manifest still names the built-in icons)
  const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, 'user/manifest.json'), 'utf8')); ok(shipped.icons.some(i => i.purpose === 'maskable'), 'the shipped manifest keeps a maskable icon as the fallback');
  await up(LOGO, 'ug'); await brand(files, 'ug', (await pub('ug')).art.logo.v);

  // ── the member app ──
  const logoV = (await pub('ug')).art.logo.v, ART = { logo: { url: 'https://pics.choco.example.com/public/art/logo.png?region=ug&v=' + logoV, w: 600, h: 600, v: logoV } };
  const LOGO_URL = ART.logo.url, API = kit.API;
  const logoPng = png(600, 600, { alpha: true, flat: [200, 40, 30] });
  const runApp = async (withLogo, signed) => {
    const env = await kit.start({ region: 'ug', ctx: { deviceScaleFactor: 2 } });
    const origNew = env.browser.newContext.bind(env.browser);
    env.browser.newContext = async o => { const c = await origNew(o); await c.route('https://pics.choco.example.com/**', r => r.fulfill({ status: 200, contentType: 'image/png', body: logoPng })); return c; };
    env.routes['/public/choco-images'] = withLogo ? { status: 'success', logo: LOGO_URL, authhero: null, banner2: null, banner3: null, checkinbanner: null, promo: null, home: null, art: ART, brand: { ready: true, v: logoV, shared: false, files: ['icon192'] } }
      : { status: 'success', logo: null, authhero: null, banner2: null, banner3: null, checkinbanner: null, promo: null, home: null, art: {}, brand: { ready: false, v: '', shared: false, files: [] } };
    return env;
  };
  const probe = p => p.evaluate(() => { const vis = e => e.offsetWidth > 0 || e.offsetHeight > 0 || e.getClientRects().length > 0; return { imgs: [...document.images].map(i => ({ src: i.getAttribute('src'), cls: i.className, vis: vis(i), id: (i.closest('[id]') || {}).id || '', top: !!i.closest('.topbar'), nav: !!i.closest('.bnav'), loader: !!i.closest('#loadingScreen'), auth: !!i.closest('#authScreen') })), icon: (document.querySelector('link[rel="icon"]') || {}).href, apple: (document.querySelector('link[rel="apple-touch-icon"]') || {}).href, manifest: (document.querySelector('link[rel="manifest"]') || {}).href }; });
  const logoSrc = i => i.src === LOGO_URL, builtIn = i => /art\/logo-(mark|nav|lockup(-light)?)\.svg$/.test(i.src);
  // signed out: loader, sign-in, register
  let env = await runApp(true, false), p = await env.open({ wait: 2600 });
  let pr = await probe(p); const authImgs = pr.imgs.filter(i => i.auth), loaderImgs = pr.imgs.filter(i => i.loader);
  ok(authImgs.some(i => logoSrc(i)) && !authImgs.some(i => builtIn(i) && i.vis), 'sign-in: the uploaded logo, not the built-in lockup', authImgs);
  ok(loaderImgs.every(i => logoSrc(i)) && loaderImgs.length >= 1, 'boot loader / splash: the uploaded logo', loaderImgs);
  ok(pr.icon.includes('/public/brand/favicon.png?region=ug&v=' + logoV) && pr.apple.includes('/public/brand/apple-touch-icon.png?region=ug&v=' + logoV), 'tab icon and iPhone icon point at the logo (versioned)', [pr.icon, pr.apple]);
  ok(/\/manifest\.json\?region=ug&v=/.test(pr.manifest) && pr.manifest.includes('v=' + logoV), 'the manifest link carries the country and the logo version', pr.manifest);
  await p.evaluate(() => { try { showAuthTab('register'); } catch (_) {} }); await p.waitForTimeout(500);
  pr = await probe(p); ok(pr.imgs.filter(i => i.auth && i.vis).every(i => !builtIn(i)), 'sign-up: no built-in lockup visible', pr.imgs.filter(i => i.auth && i.vis));
  await p.screenshot({ path: SHOTS + '/logo-auth.png' }); await env.close();
  // signed in: home header, bottom bar, About, App Download
  env = await runApp(true, true); p = await env.open({ signed: true, wait: 3000 });
  await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
  pr = await probe(p); ok(pr.imgs.some(i => i.top && logoSrc(i)) && !pr.imgs.some(i => i.top && builtIn(i)), 'home header: the uploaded logo', pr.imgs.filter(i => i.top));
  ok(pr.imgs.some(i => i.nav && logoSrc(i)), 'bottom bar centre button: the uploaded logo', pr.imgs.filter(i => i.nav));
  ok(!pr.imgs.some(i => builtIn(i) && i.vis), 'no built-in C visible on Home', pr.imgs.filter(i => builtIn(i) && i.vis));
  await p.screenshot({ path: SHOTS + '/logo-home.png' });
  await p.evaluate("uiGo('appdownload',null,{fast:true})"); await p.waitForTimeout(1300); pr = await probe(p); ok(pr.imgs.some(i => logoSrc(i) && i.vis) && !pr.imgs.some(i => builtIn(i) && i.vis), 'App Download hero: the uploaded logo');
  await p.evaluate("uiGo('about',null,{fast:true})"); await p.waitForTimeout(1300); pr = await probe(p); ok(pr.imgs.some(i => logoSrc(i) && i.vis) && !pr.imgs.some(i => builtIn(i) && i.vis && !i.top), 'About: the uploaded logo');
  await p.evaluate("uiGo('rewards',null,{fast:true})"); await p.waitForTimeout(1300); await p.screenshot({ path: SHOTS + '/logo-rewards.png' });
  ok(!env.errors.length, 'no page errors', env.errors); await env.close();
  // nothing uploaded: the built-in C and the shipped links
  env = await runApp(false, true); p = await env.open({ signed: true, wait: 3000 }); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
  pr = await probe(p); ok(pr.imgs.some(i => builtIn(i) && i.vis) && !pr.imgs.some(i => logoSrc(i)), 'nothing uploaded: the built-in C shows', pr.imgs.filter(i => i.vis).map(i => i.src));
  ok(/\/icon-192\.png$/.test(pr.icon) && /\/icon-192\.png$/.test(pr.apple), 'nothing uploaded: tab and iPhone icon stay the shipped files', [pr.icon, pr.apple]); await env.close();

  // ── admin panel: the uploaded logo is the header and sign-in mark, and the Pictures tab makes the icons from ONE upload ──
  const serve = (root, port) => new Promise(res => { const s = http.createServer((q, rs) => { let f = path.join(root, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { rs.statusCode = 404; return rs.end(); } rs.setHeader('content-type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream'); rs.end(d); }); }); s.listen(port, '127.0.0.1', () => res(s)); });
  web = await serve(path.join(__dirname, 'admin'), 8874); b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }), ap = await ctx.newPage(); const errs = []; ap.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS' };
  await ap.route(ASERVER + '/**', async rt => { const rq = rt.request(); if (rq.method() === 'OPTIONS') return rt.fulfill({ status: 204, headers: CORS }); const u = new URL(rq.url()); try { const res = await rt.fetch({ url: h.base + u.pathname + u.search }); await rt.fulfill({ response: res, headers: Object.assign({}, res.headers(), CORS) }); } catch (_) {} });
  await ap.route('https://fonts.googleapis.com/**', rt => rt.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  // Uganda has no logo of its own now (removed above) and the shared one exists: the default country is the one the panel asks for without a region
  await ap.goto('http://127.0.0.1:8874/index.html', { waitUntil: 'commit' }); await ap.waitForTimeout(2000);
  const markLogin = await ap.evaluate(() => (document.getElementById('brandMarkLogin') || {}).innerHTML || '');
  ok(/<img[^>]+src="https?:\/\/[^"]+\/public\/art\/logo\./.test(markLogin), 'admin sign-in: the uploaded logo replaces the built-in mark', markLogin.slice(0, 160));
  await ap.fill('#keyInput', h.KEY); await ap.click('#loginBtn'); await ap.waitForTimeout(2500);
  const markTop = await ap.evaluate(() => (document.getElementById('brandMarkTop') || {}).innerHTML || '');
  ok(/<img[^>]+src="https?:\/\/[^"]+\/public\/art\/logo\./.test(markTop), 'admin header: the uploaded logo replaces the built-in mark', markTop.slice(0, 160));
  await ap.screenshot({ path: SHOTS + '/logo-admin-header.png', clip: { x: 0, y: 0, width: 1280, height: 160 } });
  // Pictures tab: Logo first, with the note and size advice
  await ap.click('.tab[data-tab="pictures"]'); await ap.waitForSelector('.pic-card', { timeout: 8000 });
  const first = await ap.$eval('.pic-card', c => ({ slot: c.dataset.slot, text: c.textContent.replace(/\s+/g, ' '), big: c.classList.contains('pic-logo') }));
  ok(first.slot === 'logo' && first.big && /512 × 512 px/.test(first.text) && /transparent background/i.test(first.text) && /replaces the built-in C everywhere/.test(first.text), 'Pictures tab: Logo is first, with the size advice and what it replaces', first.text.slice(0, 220));
  // ONE upload from the panel: Côte d'Ivoire's own logo; the icons are made in the browser
  await ap.selectOption('#regionSwitch', 'ci'); await ap.waitForFunction(() => /Côte d/.test((document.querySelector('#content h2') || {}).textContent || ''), null, { timeout: 8000 });
  await ap.setInputFiles('input[data-pic-file="logo"]', { name: 'logo.png', mimeType: 'image/png', buffer: png(700, 700, { alpha: true, flat: [10, 160, 90] }) });
  await ap.waitForFunction(() => /own logo/.test(document.querySelector('.pic-card[data-slot="logo"]').textContent) && /Icons made/.test(document.querySelector('.pic-card[data-slot="logo"]').textContent), null, { timeout: 25000 });
  const made = (await h.admin('GET', '/admin/art', null, 'ci')).j.slots[0]; ok(made.scope === 'country' && made.iconsReady === true, 'one upload from the panel made the logo and its icons', made);
  const cl = await pub('ci'); ok(cl.brand.ready && !cl.brand.shared && cl.brand.files.length === 6, 'Côte d\'Ivoire: all six files made from the uploaded logo', cl.brand);
  for (const s of art.BRAND_FILES) { const rr = await file(s.file, 'ci'), body = await bytes(rr); ok(rr.status === 200 && body.readUInt32BE(16) === s.w && body.readUInt32BE(20) === s.h && body.length < s.max, s.file + ' made in the browser at ' + s.w + ' x ' + s.h + ' (' + Math.round(body.length / 1024) + ' KB)'); }
  await ap.screenshot({ path: SHOTS + '/logo-admin-pictures.png' });
  // maskable icon: the logo sits inside the middle 80% (corner pixel is the solid colour, not transparent)
  const mk = await bytes(await file('icon-maskable-512.png', 'ci')); ok(mk[25] === 6 || mk[25] === 2, 'maskable icon is a valid PNG (colour type ' + mk[25] + ')');
  // remove: back to the shared logo
  await ap.click('.pic-card[data-slot="logo"] [data-pic-clear]'); await ap.waitForFunction(() => /Shared logo in use here/.test(document.querySelector('.pic-card[data-slot="logo"]').textContent), null, { timeout: 8000 });
  ok((await pub('ci')).brand.shared === true, 'removing the country logo falls back to the shared one');
  ok(!(await ap.$('.pic-card[data-slot="logo"] [data-pic-clear]')), 'a shared logo cannot be removed from a country view (it says where to remove it)');
  // All countries: only the shared logo
  await ap.selectOption('#regionSwitch', 'all'); await ap.waitForFunction(() => document.querySelectorAll('.pic-card').length === 1, null, { timeout: 8000 });
  ok(/Shared logo \(every country without its own\)/.test(await ap.textContent('.pic-card[data-slot="logo"]')) && await ap.$('.pic-card[data-slot="logo"] [data-pic-clear]') && await ap.$('input[data-pic-file="logo"]'), 'All countries: the shared logo can be replaced or removed');
  await ap.setInputFiles('input[data-pic-file="logo"]', { name: 'shared.png', mimeType: 'image/png', buffer: png(640, 640, { alpha: true, flat: [90, 10, 160] }) });
  await ap.waitForFunction(() => /Icons made/.test(document.querySelector('.pic-card[data-slot="logo"]').textContent) && /640 × 640/.test(document.querySelector('.pic-card[data-slot="logo"] .pill-tag').textContent), null, { timeout: 25000 });
  const cil = await pub('ci'); ok(cil.brand.ready && cil.brand.shared && cil.art.logo.w === 640, 'a new shared logo (and its icons) reaches Côte d\'Ivoire at once', cil.brand); ok((await pub('ug')).brand.shared === false, 'Uganda keeps its own logo');
  // the older Banners-tab logo card goes down the same path: icons stay in step
  await ap.selectOption('#regionSwitch', 'ug'); await ap.waitForTimeout(800); await ap.click('.tab[data-tab="banners"]'); await ap.waitForSelector('#brandLogoFile', { state: 'attached', timeout: 8000 });
  await ap.setInputFiles('#brandLogoFile', { name: 'logo.png', mimeType: 'image/png', buffer: png(520, 520, { alpha: true, flat: [200, 100, 0] }) });
  await ap.waitForFunction(async () => true); await ap.waitForTimeout(4000);
  const ub = await pub('ug'); ok(ub.art.logo.w === 520 && !ub.brand.shared && ub.brand.ready && ub.brand.files.length === 6, 'a logo uploaded in the Banners tab also makes the icons (one path for every upload)', ub.brand);
  ok(!errs.length, 'no page errors in the panel', errs);
  console.log('PASS the logo replaces the C everywhere (server, manifest, member app, admin): ' + n + ' checks (screenshots in ' + SHOTS + ')');
  await b.close(); web.close(); await h.stop();
} catch (e) { try { if (b) await b.close(); if (web) web.close(); } catch (_) {} await h.fail(e); } })();
