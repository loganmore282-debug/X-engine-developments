'use strict';
// PHOTO ART: the seven pictures the owner supplied (three Home slides, the Home promo banner, the Profile banner, the Gift Code picture, the empty-box picture)
// are the app's built-in artwork. This proves, file by file and then in a real phone-size browser against the real server and the real built app:
//   - each built-in file exists as a WebP of exactly the size its place recommends, the old vector sketch is gone, and the two cut-outs really have transparency;
//   - art.js, the client code, the build copy, the service worker list, the docs table and the server's content type all agree on the new names;
//   - the pictures actually LOAD on Home, Profile, Gift Code and an empty Orders page (a missing file, a wrong type or a bad copy shows as a broken image).
//   NODE_PATH=$(npm root -g) node test-choco-photo-art.js
const fs = require('fs'), path = require('path'), http = require('http');
const art = require('./art'); const { harness } = require('./test-choco-lib'), h = harness('photoart');
const R = f => fs.readFileSync(path.join(__dirname, f), 'utf8');

// size and alpha flag straight from the WebP header (VP8X, lossy VP8 or lossless VP8L)
function webp(file) {
  const b = fs.readFileSync(path.join(__dirname, file)); if (b.slice(0, 4).toString() !== 'RIFF' || b.slice(8, 12).toString() !== 'WEBP') return null;
  const kind = b.slice(12, 16).toString(); let w, ht, alpha = false;
  if (kind === 'VP8X') { alpha = !!(b[20] & 0x10); w = 1 + (b[24] | b[25] << 8 | b[26] << 16); ht = 1 + (b[27] | b[28] << 8 | b[29] << 16); }
  else if (kind === 'VP8 ') { w = b.readUInt16LE(26) & 0x3fff; ht = b.readUInt16LE(28) & 0x3fff; }
  else if (kind === 'VP8L') { const v = b.readUInt32LE(21); w = (v & 0x3fff) + 1; ht = ((v >> 14) & 0x3fff) + 1; alpha = !!((v >> 28) & 1); }
  return { w, h: ht, alpha, bytes: b.length };
}
const PLACES = { home: 'hero-1.webp', banner2: 'hero-2.webp', banner3: 'hero-3.webp', promo: 'promo-banner.webp', profilebanner: 'profile-banner.webp', giftcode: 'spot-gift.webp', emptybox: 'empty-box.webp', emptyteam: 'empty-team.webp',
  salaryweekly: 'salary-weekly.webp', salarymonthly: 'salary-monthly.webp', salaryannual: 'salary-annual.webp', salarypageweekly: 'salary-page-weekly.webp', salarypagemonthly: 'salary-page-monthly.webp', salarypageannual: 'salary-page-annual.webp' };
const OLD = ['hero-1', 'hero-2', 'hero-3', 'promo-banner', 'profile-banner', 'spot-gift', 'empty-box', 'salary-weekly', 'salary-monthly', 'salary-annual', 'empty-team'].map(n => n + '.svg');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' };

(async () => { try {
  // ── the files ──
  for (const [key, file] of Object.entries(PLACES)) {
    const s = art.SLOTS.find(x => x.key === key); h.ok(s && s.builtin === file, key + ' starts on ' + file, s && s.builtin);
    for (const dir of ['design/art/', 'user/art/']) {
      const w = webp(dir + file); h.ok(w, dir + file + ' is a WebP');
      if (!w) continue;
      h.ok(s.alpha ? (w.w >= s.w * 2.9 && w.h >= s.h * 2.9 * 0.99 && Math.abs(w.w / w.h - s.w / s.h) < 0.02 * (s.w / s.h) + 0.001 || (w.w === w.h && s.w === s.h && w.w >= s.w * 2.9)) : (w.w === s.rw && w.h === s.rh), dir + file + ' is ' + w.w + 'x' + w.h + ', the place recommends ' + s.rw + 'x' + s.rh + (s.alpha ? ' (a cut-out: at least 3 times its screen size, same shape)' : ''), w);
      h.ok(w.bytes > 8000 && w.bytes < 120000, dir + file + ' is a sensible size on the wire (' + Math.round(w.bytes / 1024) + ' KB)');
      h.eq(!!w.alpha, !!s.alpha, dir + file + (s.alpha ? ' has' : ' has no') + ' transparency, as its place expects');
    }
  }
  const gift = webp('design/art/spot-gift.webp'), box = webp('design/art/empty-box.webp'); h.ok(gift.w === gift.h, 'the gift picture is square'); h.ok(box.w / box.h > 1.1 && box.w / box.h < 1.25, 'the box picture keeps the 140x120 shape');
  for (const f of OLD) { h.ok(!fs.existsSync(path.join(__dirname, 'design/art', f)) && !fs.existsSync(path.join(__dirname, 'user/art', f)), 'the old vector ' + f + ' is gone'); }
  h.ok(R('design/tools/photos.py').includes('hero-1.webp') && R('design/tools/icons3d.py').includes('salary-page-%s.webp'), 'the photo and icon generators make the pictures');
  h.eq(fs.readdirSync(path.join(__dirname, 'design/art-src')).filter(f => /-source\.jpg$/.test(f)).length, 28, 'every original picture is kept in design/art-src');
  // the vector generator, run in a scratch copy, must not write the seven old sketches back (a rebuild of the drawings would otherwise bring them back beside the photos)
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'artgen-')); fs.mkdirSync(path.join(tmp, 'tools'));
  for (const f of ['art.js', 'textpaths.json']) fs.copyFileSync(path.join(__dirname, 'design/tools', f), path.join(tmp, 'tools', f));
  const gen = require('child_process').spawnSync(process.execPath, [path.join(tmp, 'tools/art.js')], { encoding: 'utf8' });
  h.ok(gen.status === 0, 'the vector generator still runs', gen.stderr);
  const made = fs.readdirSync(path.join(tmp, 'art')); h.ok(made.length > 30, 'it still draws the other pictures (' + made.length + ')');
  for (const f of OLD) h.ok(!made.includes(f), 'the vector generator does not write ' + f + ' again');
  fs.rmSync(tmp, { recursive: true, force: true });

  // ── the 3D icons: every file is a transparent WebP, every one is used, every name the code asks for exists ──
  const icFiles = fs.readdirSync(path.join(__dirname, 'design/art')).filter(f => /^ic-.*\.webp$/.test(f)), SRCS = ['00-core', '10-home', '20-shop', '30-rewards', '40-money', '50-more'].map(f => R('user-src/ui/' + f + '.js')).join('\n') + R('user-src/index.html');
  h.ok(icFiles.length >= 40, 'the 3D icon set is there (' + icFiles.length + ' files)');
  for (const f of icFiles) {
    const n = f.replace(/^ic-|\.webp$/g, ''), w = webp('design/art/' + f), base = n.replace(/-on$/, '');
    h.ok(w && w.alpha && Math.max(w.w, w.h) >= 40 && w.bytes < 20000, f + ' is a transparent WebP (' + (w && w.w) + 'x' + (w && w.h) + ')');
    h.ok(fs.existsSync(path.join(__dirname, 'user/art', f)), f + ' is in the built app');
    const used = SRCS.includes("'" + n + "'") || (/-rank\d$/.test(n) && SRCS.includes("'" + n.replace(/\d$/, '') + "' + ")) || SRCS.includes('ic-' + n + '.webp') || (/^s-/.test(n) && SRCS.includes("'" + n.slice(2) + "'")) || (/^n-/.test(n) && SRCS.includes('ic-' + base + '.webp'));
    h.ok(used, f + ' is used by the app');
    const gen = R('design/tools/icons3d.py');
    h.ok(gen.includes("'" + n + "'") || gen.includes("'" + base.replace(/^[a-z]+-/, '') + "'") || gen.includes('ic-' + n + '.webp'), f + ' is made by design/tools/icons3d.py');
  }
  for (const m of SRCS.matchAll(/ic3(?:Tile|Glyph|Img|Pic)\('([a-z0-9-]*[a-z0-9])'/g)) h.ok(icFiles.includes('ic-' + m[1] + '.webp'), 'the app asks for ic-' + m[1] + '.webp and it exists');
  h.ok(/\.n3\.act\{display:none/.test(R('design/design-system.css')) && /\.bnav a\.on \.n3\.off\{display:none\}/.test(R('design/design-system.css')), 'the bottom bar shows the red glyph only on the active item');
  h.ok(/\.btn-red\{background:linear-gradient\(180deg,#ef3a4a[^}]*-3\.5px 0 rgba\(96,0,14/.test(R('design/design-system.css')) && /\.btn-red:active\{transform:translateY\(2px\)/.test(R('design/design-system.css')), 'buttons are 3D: a lit top edge, a dark lip, and they sink when pressed');

  // ── every place that names a file ──
  const code = ['10-home', '20-shop', '30-rewards', '50-more'].map(f => R('user-src/ui/' + f + '.js')).join('\n');
  for (const f of ['hero-1.webp', 'hero-2.webp', 'hero-3.webp', 'promo-banner.webp', 'profile-banner.webp', 'spot-gift.webp']) h.ok(code.includes('art/' + f) || code.includes("'" + f + "'"), 'the app shows ' + f);
  h.ok(/img === 'empty-box' \? '\.webp' : '\.svg'/.test(R('user-src/ui/20-shop.js')), 'the empty-state picture picks .webp for the box and .svg for the others');
  for (const per of ['weekly', 'monthly', 'annual']) h.ok(R('user-src/ui/50-more.js').includes(per + ": { art: 'salary-page-" + per + "'") && R('user-src/ui/50-more.js').includes("cfg.art + '.webp'"), 'the ' + per + ' Salary page shows salary-page-' + per + '.webp');
  for (const f of OLD) h.ok(!R('user-src/ui/10-home.js').includes(f) && !R('user-src/ui/30-rewards.js').includes(f) && !R('user-src/ui/50-more.js').includes(f), 'the app no longer asks for ' + f);
  h.ok(/\\\.\(svg\|webp\)\$/.test(R('build-core.js')) || R('build-core.js').includes('(svg|webp)'), 'the build copies .webp art as well as .svg');
  const sw = R('user/sw.js'); for (const f of Object.values(PLACES).concat(icFiles)) h.ok(sw.includes('/art/' + f), 'the offline list has ' + f);
  const doc = R('IMAGE-SLOTS.md'); for (const f of Object.values(PLACES)) h.ok(doc.includes('design/art/' + f), 'IMAGE-SLOTS.md lists ' + f);
  h.ok(R('design/design-system.css').includes('art/profile-banner.webp') && R('user/share.html').includes('profile-banner.webp'), 'the announcement and the share page use the new banner');
  h.ok(/image\/webp/.test(R('server.js')), 'the server sends .webp built-ins as image/webp');

  // ── in a browser: the pictures really load ──
  const { chromium } = require('playwright'); await h.start({ TZ: 'UTC' });
  // Uganda recharges are by Uganda Pay only, and the Deposit page is "paused" until a Merchant ID is saved: save one so its pictures are drawn.
  await h.admin('POST', '/admin/ugpay/save', { kind: 'mtn', accountName: 'TEST ACCOUNT', merchantCode: '52654001' }, 'ug');
  const ROOT = path.join(__dirname, 'user'), API = 'https://api.choco.example.com';
  const web = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0] === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f)); });
  await new Promise(r => web.listen(0, '127.0.0.1', r)); const br = await chromium.launch();
  try {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'UTC' });
    await ctx.addInitScript("try{localStorage.setItem('choco_region','ug')}catch(e){}");
    const p = await ctx.newPage(), errs = [], failed = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.status() >= 400 && /\/art\//.test(r.url())) failed.push(r.status() + ' ' + r.url()); });
    await p.route(API + '/**', async r => { const q = r.request(), u = q.url().slice(API.length); try { const hd = { ...q.headers() }; delete hd.host; delete hd['content-length']; const x = await fetch(h.base + u, { method: q.method(), headers: hd, body: ['GET', 'HEAD'].includes(q.method()) ? undefined : q.postDataBuffer() }); const b = Buffer.from(await x.arrayBuffer()); const o = {}; x.headers.forEach((v, k) => { if (!/encoding|length|transfer/.test(k)) o[k] = v; }); o['access-control-allow-origin'] = '*'; await r.fulfill({ status: x.status, headers: o, body: b }); } catch (e) { await r.abort(); } });
    await p.route(/fonts\.g/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await p.goto('http://127.0.0.1:' + web.address().port + '/index.html'); await p.waitForFunction(() => typeof showAuthTab === 'function' && getComputedStyle(document.getElementById('authScreen')).display !== 'none', null, { timeout: 20000 });
    await p.evaluate(() => showAuthTab('register')); await p.fill('#regUsername', 'user' + Math.random().toString(36).slice(2, 8)); await p.fill('#regPhone', '771234567'); await p.fill('#regPassword', 'Test-pass-77!');
    const c = await p.$('#regConfirm, #regPassword2, #regConfirmPassword'); if (c) await c.fill('Test-pass-77!');
    await p.click('#regBtn'); await p.waitForFunction(() => STATE.user && STATE.page === 'home' && getComputedStyle(document.getElementById('app')).display !== 'none', null, { timeout: 20000 }); await p.waitForTimeout(1500);
    const loaded = () => p.evaluate(() => [...document.querySelectorAll('img')].filter(i => /\/art\/|art-default/.test(i.currentSrc || i.src)).map(i => ({ f: (i.currentSrc || i.src).split('/').pop().split('?')[0], ok: i.complete && i.naturalWidth > 0, w: i.naturalWidth, shown: i.getBoundingClientRect().width })));
    const go = async nm => { await p.evaluate(nm => { try { closeAnnouncement(); } catch (_) {} return uiGo(nm, null, { fast: true }); }, nm); await p.waitForTimeout(1200); };
    await p.waitForTimeout(800); let L = await loaded(), has = f => L.some(x => x.f === f && x.ok && x.w >= 800);
    for (const f of ['hero-1.webp', 'hero-2.webp', 'hero-3.webp', 'promo-banner.webp']) h.ok(has(f), 'Home shows ' + f + ' (loaded, full resolution)', L.filter(x => x.f === f));
    const q3 = L.filter(x => /^ic-/.test(x.f)); h.ok(q3.length > 0 && q3.every(x => x.ok), 'every 3D icon on Home loaded', q3.filter(x => !x.ok));
    const names = L.map(x => x.f); for (const f of ['ic-deposit.webp', 'ic-withdraw.webp', 'ic-invite.webp', 'ic-checkin.webp', 'ic-gift-red.webp', 'ic-shopping.webp', 'ic-redeem.webp', 'ic-download.webp', 'ic-team.webp', 'ic-lucky.webp', 'ic-vip.webp', 'ic-gift.webp', 'ic-settings.webp', 'ic-h-gear.webp', 'ic-h-bell.webp', 'ic-n-home.webp', 'ic-n-home-on.webp', 'ic-n-shop.webp', 'ic-n-rewards.webp', 'ic-n-profile.webp', 'ic-n-profile-on.webp', 'salary-weekly.webp', 'salary-monthly.webp', 'salary-annual.webp']) h.ok(names.includes(f), 'Home shows ' + f, names.filter(n => /ic-|salary/.test(n)));
    h.eq(await p.evaluate(() => document.querySelectorAll('.qa-home .circ').length), 0, 'the five quick actions are 3D pictures, not drawn circles');
    h.eq(await p.evaluate(() => document.querySelectorAll('.qa-home .q3 img.i3').length), 5, 'five quick-action tiles');
    h.eq(await p.evaluate(() => getComputedStyle(document.querySelector('.bnav a.on .n3.act')).display + '/' + getComputedStyle(document.querySelector('.bnav a.on .n3.off')).display), 'block/none', 'the active bottom-bar item shows its red glyph');
    h.eq(await p.evaluate(() => getComputedStyle(document.querySelector('.bnav a:not(.on) .n3.act')).display), 'none', 'the others show the resting glyph only');
    await p.evaluate(() => document.querySelector('.fab').click()); await p.waitForTimeout(400); L = await loaded();
    h.ok(['ic-m-headset.webp', 'ic-m-gear.webp', 'ic-m-gift.webp'].every(f => L.some(x => x.f === f && x.ok)), 'the quick menu shows its three 3D glyphs');
    await p.evaluate(() => document.querySelector('.fab').click());
    await go('profile'); L = await loaded(); h.ok(has('profile-banner.webp'), 'Profile shows profile-banner.webp', L);
    for (const f of ['ic-q-team.webp', 'ic-q-orders.webp', 'ic-q-vip.webp', 'ic-q-transactions.webp', 'ic-q-gift.webp', 'ic-s-earnings.webp', 'ic-s-deposit.webp', 'ic-s-withdrawal.webp', 'ic-s-team.webp', 'ic-l-payout.webp', 'ic-l-settings.webp', 'ic-l-help.webp', 'ic-l-logout.webp', 'ic-bolt.webp']) h.ok(L.some(x => x.f === f && x.ok), 'Profile shows ' + f);
    // the second set of 3D icons: each page shows its own pictures (loaded, at full resolution) and none of the drawn tiles they replace
    const seen = async (nm, files, label) => { await go(nm); const L2 = await loaded(); for (const f of files) h.ok(L2.some(x => x.f === f && x.ok && x.w >= 40), label + ' shows ' + f, L2.map(x => x.f)); return L2; };
    await seen('profile', ['ic-p-headset.webp', 'ic-p-bell.webp', 'ic-crown-w.webp'], 'the Profile header');
    h.eq(await p.evaluate(() => document.querySelectorAll('.topbar .icon-btn.pic').length), 2, 'the two red Profile header buttons are pictures');
    h.eq(await p.evaluate(() => { const c = getComputedStyle(document.querySelector('.topbar .icon-btn.pic')); return c.backgroundImage + '|' + c.backgroundColor; }), 'none|rgba(0, 0, 0, 0)', 'the picture is the button (no drawn red button behind it)');
    await seen('team', ['ic-t-users.webp', 'empty-team.webp'], 'Team');
    await seen('vip', ['ic-v-trend.webp', 'ic-v-up.webp', 'ic-v-calendar.webp', 'ic-v-crown.webp', 'ic-v-crown-red.webp', 'ic-v-crown-cream.webp'], 'VIP Level');
    await seen('orders', ['ic-h-bag.webp'], 'My Orders');
    await seen('points', ['ic-h-gift.webp'], 'Exchange Points');
    await seen('spin', ['ic-h-archive-w.webp', 'ic-h-bell-w.webp', 'ic-w-tokens.webp', 'ic-w-clock.webp', 'ic-w-ticket.webp', 'ic-w-people.webp', 'ic-w-rank1.webp', 'ic-w-rank2.webp', 'ic-w-rank3.webp', 'ic-w-gift.webp'], 'the Lucky Draw');
    await seen('deposit', ['ic-d-wallet.webp', 'ic-h-history.webp'], 'Deposit');
    await seen('withdraw', ['ic-d-wallet.webp', 'ic-h-history.webp'], 'Withdraw');
    await go('giftcode'); L = await loaded(); h.ok(L.some(x => x.f === 'spot-gift.webp' && x.ok && x.w >= 400), 'Gift Code shows spot-gift.webp', L);
    await go('orders'); L = await loaded(); h.ok(L.some(x => x.f === 'empty-box.webp' && x.ok && x.w >= 400), 'an empty Orders page shows empty-box.webp', L);
    h.eq(failed.join(' | '), '', 'no picture request failed'); h.eq(errs.join(' | '), '', 'no page error');
    // the two cut-outs sit on the page colour (a cream rectangle around them would show as an opaque corner)
    const corner = await p.evaluate(async () => { const i = [...document.querySelectorAll('img')].find(x => /empty-box\.webp/.test(x.currentSrc || x.src)); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(2, 2, 1, 1).data; return d[3]; });
    h.eq(corner, 0, 'the box picture has a see-through corner (no cream rectangle)');
  } finally { await br.close(); web.close(); }
  await h.finish('photo art (files, names, build, server type, real pages)');
} catch (e) { await h.fail(e); } })();
