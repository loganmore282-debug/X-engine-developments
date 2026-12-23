// RED ICONS -> LIGHT GREEN in the BUILT admin panel, in a real browser against the real server (fake MongoDB). Needs NODE_PATH=$(npm root -g).
//  A. icons ALREADY stored (a red one, a blue one with no red, the red app icon, set before the owner signs in): the one-time migration turns the red ones green,
//     keeps the originals as backups, leaves the blue one byte-identical (no backup), sets iconsGreenV1, and shows the toast.
//  B. a second sign in / opening the Brand (Banners) tab changes nothing (idempotent).
//  C. a NEW upload through the real file input: stored green, still a transparent PNG.  D. switch OFF: stored as it is (red).
//  E. "Restore original red icons": the red bytes are back, the switch is off, the backups are gone, and the migration does not run again.
//  F. "Turn red icons green now" works again.  G. a new app icon upload is turned green and stays 512 x 512.  H. Airtel / MTN payment-number logos are not recoloured.
// SHOTS=<folder> also saves the Banners tab (icons card) at 1100x900 and 390x780.
const path = require('path'), Module = require('module'), http = require('http'), fs = require('fs'), os = require('os');
const D = process.env.APPDIR || __dirname; process.chdir(D);
const fm = require(path.join(D, 'test-helpers', 'fake-mongodb.js'));
const o = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { return r === 'mongodb' ? path.join(D, 'test-helpers', 'fake-mongodb.js') : o.call(this, r, ...a); };
const BACK = 7600 + Math.floor(Math.random() * 100), FRONT = 7750 + Math.floor(Math.random() * 40);
process.env.PORT = String(BACK); process.env.MONGODB_URI = 'mongodb://fake/app'; process.env.ADMIN_KEY = 'icon-recolor-key-1234567890'; process.env.NODE_ENV = 'development';
process.env.POTATO_SECRETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'potato-icrc-')); process.env.COOKIE_SECRETS_DIR = process.env.POTATO_SECRETS_DIR;
const SHOTS = process.env.SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const L = console.log; console.log = () => {}; console.warn = () => {}; console.error = () => {};
require(path.join(D, 'server.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms)), base = 'http://127.0.0.1:' + BACK;
const J = async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, { authorization: 'Bearer ' + process.env.ADMIN_KEY }), body: (b === undefined || m === 'GET') ? undefined : JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(D, 'admin', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, b) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(b); });
});
const results = []; const check = (name, ok, extra) => { results.push([ok, name]); L((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  -- ' + extra : '')); };

(async () => {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errs = [];
  const ctx = await br.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
  // ---- pictures drawn in the browser ----
  const mk = await ctx.newPage();
  const draw = async (kind, size, extra) => mk.evaluate(([kind, size, extra]) => {
    const c = document.createElement('canvas'); c.width = size; c.height = size; const x = c.getContext('2d'); const k = size / 128;
    const rr = (a, b, w, h, r) => { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); };
    if (extra && extra.white) { x.fillStyle = '#fff'; x.fillRect(0, 0, size, size); }
    x.fillStyle = kind === 'blue' ? '#1e5ac8' : kind === 'gold' ? '#ffb300' : '#e21b2a'; rr(14 * k, 14 * k, 100 * k, 100 * k, 26 * k); x.fill();
    if (kind !== 'blue') { x.fillStyle = '#fff'; x.fillRect(50 * k, 36 * k, 14 * k, 58 * k); x.beginPath(); x.arc(70 * k, 52 * k, 18 * k, -1.57, 1.57); x.lineWidth = 12 * k; x.strokeStyle = '#fff'; x.stroke(); }
    return c.toDataURL('image/png');
  }, [kind, size, extra]);
  const RED = await draw('red', 128), BLUE = await draw('blue', 128), RED512 = await draw('red', 512), RED192 = await draw('red', 192), REDWHITE = await draw('red', 300, { white: true });
  const redFile = path.join(os.tmpdir(), 'potato-red-on-white.png'); fs.writeFileSync(redFile, Buffer.from(REDWHITE.split(',')[1], 'base64'));
  // what is in a picture (hue of the visible pixels), measured in a page
  const scan = url => mk.evaluate(async src => {
    const img = new Image(); await new Promise((r, j) => { img.onload = r; img.onerror = j; img.src = src; });
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data;
    let red = 0, green = 0, vis = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 16) continue; vis++; const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), cc = mx - mn; if (!cc || cc / mx < 0.25 || mx < 0.25) continue; let h = mx === r ? ((g - b) / cc + 6) % 6 : mx === g ? (b - r) / cc + 2 : (r - g) / cc + 4; h *= 60; if (h >= 350 || h <= 12) red++; else if (h >= 120 && h <= 165) green++; }
    return { w: img.width, h: img.height, red, green, vis, corner: d[3] };
  }, url);
  const stored = async slot => (await (await fetch(base + '/public/potato-images')).json()).icons[slot];
  const backups = async () => (await J('GET', '/admin/icon-backups')).j.slots || [];
  const settings = async () => (await J('GET', '/admin/settings')).j.settings || {};
  const appIcon = async () => (await J('GET', '/admin/brand-assets')).j;
  const bannerDoc = id => (fm.__stores.banners.get(id) || {});

  // ---- A. seed icons the way an older panel stored them (red), BEFORE anyone opens the panel ----
  check('a fresh database: nothing converted yet', (await settings()).iconsGreenV1 === false && (await settings()).iconsRedToGreen === true);
  for (const [slot, img] of [['recharge', RED], ['navhome', RED], ['service', BLUE]]) { const r = await J('POST', '/admin/potato-image/set', { slot, image: img }); if (r.s !== 200) throw new Error('seed ' + slot + ' ' + JSON.stringify(r.j)); }
  const seedApp = await J('POST', '/admin/app-icon/set', { png512: RED512, png192: RED192 }); if (seedApp.s !== 200) throw new Error('seed app icon ' + JSON.stringify(seedApp.j));
  check('the seeded recharge icon is red', (await scan(await stored('recharge'))).red > 2000);
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(String(e.message))); page.on('dialog', d => d.accept());
  const openPanel = async pg => {   // sign in if the panel asks (a stored session may already be open)
    await pg.goto('http://127.0.0.1:' + FRONT + '/');
    await pg.waitForSelector('#keyInput:visible, [data-tab="banners"]:not(.hidden)', { timeout: 20000 });
    if (await pg.isVisible('#keyInput')) { await pg.fill('#keyInput', process.env.ADMIN_KEY); await pg.click('#loginBtn'); }
    await pg.waitForSelector('[data-tab="banners"]:not(.hidden)', { timeout: 20000 });
  };
  const showSwitch = pg => pg.evaluate(() => { const sw = document.getElementById('iconRedGreen').closest('.panel-card'); const bar = document.getElementById('bannersTab').parentElement.getBoundingClientRect().bottom; window.scrollBy(0, sw.getBoundingClientRect().top - bar - 24 - 40); });
  const login = () => openPanel(page);
  await login();
  const toasts = []; await page.exposeFunction('__toast', t => toasts.push(t));
  await page.evaluate(() => { new MutationObserver(() => { const t = document.getElementById('adToast'); if (t) window.__toast(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
  for (let i = 0; i < 80 && !(await settings()).iconsGreenV1; i++) await sleep(250);
  check('the migration finished by itself after sign in (iconsGreenV1 is set)', (await settings()).iconsGreenV1 === true);
  const g1 = await scan(await stored('recharge')), g2 = await scan(await stored('navhome'));
  check('the stored recharge icon is green now, no red left', g1.red === 0 && g1.green > 2000, JSON.stringify(g1));
  check('the stored Home tab icon is green now', g2.red === 0 && g2.green > 2000);
  check('still a transparent PNG of the same size', (await stored('recharge')).startsWith('data:image/png;base64,') && g1.corner === 0 && g1.w === 128 && g1.h === 128);
  const blueNow = await stored('service'); check('the blue icon is byte-identical (no red: not re-encoded)', blueNow === BLUE);
  check('backups: the two red icons and the app icon pair, not the blue one', JSON.stringify((await backups()).sort()) === JSON.stringify(['appicon192', 'appicon512', 'navhome', 'recharge']), JSON.stringify(await backups()));
  check('the backup holds the original red picture byte for byte', bannerDoc('potato-redbackup-recharge').image === RED && bannerDoc('potato-redbackup-appicon512').image === RED512);
  const ai = await appIcon(); const aiScan = await scan(ai.appIcon);
  check('the custom app icon (512) is green now and still exactly 512 x 512', aiScan.red === 0 && aiScan.green > 5000 && aiScan.w === 512 && aiScan.h === 512, JSON.stringify(aiScan));
  check('the 192 rendition is green too and 192 x 192', (await scan(ai.appIcon192)).red === 0 && (await scan(ai.appIcon192)).w === 192);
  const served = await fetch(base + '/public/app-icon-512.png'); const servedUrl = 'data:image/png;base64,' + Buffer.from(await served.arrayBuffer()).toString('base64');
  check('the file the phones download (/public/app-icon-512.png) is the green one, with a new ETag', (await scan(servedUrl)).red === 0 && /^"ba-app-icon-512-/.test(served.headers.get('etag') || ''));
  check('the toast said "Icons turned light green (3 changed)"', toasts.some(t => /^Icons turned light green \(3 changed\)$/.test(t)), JSON.stringify(toasts));
  check('the member app route /public/potato-images already serves the green picture', (await scan(await stored('navhome'))).red === 0);

  // ---- B. idempotent ----
  const snap = { recharge: await stored('recharge'), navhome: await stored('navhome'), svc: await stored('service'), app: (await appIcon()).appIcon, bk: bannerDoc('potato-redbackup-recharge').savedAt };
  toasts.length = 0; await page.close();
  const page2 = await ctx.newPage(); page2.on('pageerror', e => errs.push(String(e.message))); page2.on('dialog', d => d.accept());
  await openPanel(page2);
  await sleep(2600); await page2.click('[data-tab="banners"]'); await page2.waitForSelector('#iconRedGreen'); await sleep(1500);
  check('a second sign in and opening the tab changes no stored picture (byte-identical)', snap.recharge === await stored('recharge') && snap.navhome === await stored('navhome') && snap.svc === await stored('service') && snap.app === (await appIcon()).appIcon);
  check('and does not touch the backups', bannerDoc('potato-redbackup-recharge').savedAt === snap.bk && (await backups()).length === 4);
  check('the Icons box shows the switch, both buttons and the number of kept pictures (3: two icons and the app icon)', await page2.isChecked('#iconRedGreen') && await page2.isEnabled('#iconsRestore') && /Originals kept[^.]*: 3\./.test(await page2.textContent('#iconsBackupNote')) && /Turn red icons green now/.test(await page2.textContent('#iconsGreenNow')));
  if (SHOTS) { await showSwitch(page2); await page2.screenshot({ path: path.join(SHOTS, 'admin-brand-1100x900.png') }); }

  // ---- C. a new upload, switch ON ----
  await page2.setInputFiles('#iconFile_withdraw', redFile); for (let i = 0; i < 40 && !(await stored('withdraw')); i++) await sleep(250);
  const w1 = await scan(await stored('withdraw'));
  check('NEW upload (switch on): the stored picture is green, no red', w1.red === 0 && w1.green > 1500, JSON.stringify(w1));
  check('and is a transparent PNG with the white background gone', (await stored('withdraw')).startsWith('data:image/png;base64,') && w1.corner === 0);
  check('uploading did not create a backup (nothing was overwritten)', !(await backups()).includes('withdraw'));

  // ---- D. switch OFF ----
  await page2.waitForSelector('#iconRedGreen'); await page2.uncheck('#iconRedGreen'); for (let i = 0; i < 20 && (await settings()).iconsRedToGreen !== false; i++) await sleep(250);
  check('the switch saves through the settings route (iconsRedToGreen false)', (await settings()).iconsRedToGreen === false);
  await page2.setInputFiles('#iconFile_channel', redFile); for (let i = 0; i < 40 && !(await stored('channel')); i++) await sleep(250);
  const c1 = await scan(await stored('channel'));
  check('switch OFF: the upload stays red', c1.red > 1500 && c1.green === 0, JSON.stringify(c1));
  check('and is still a transparent PNG', (await stored('channel')).startsWith('data:image/png;base64,') && c1.corner === 0);
  const redChannel = await stored('channel');

  // ---- E. restore ----
  await page2.click('#iconsRestore'); for (let i = 0; i < 40 && (await backups()).length; i++) await sleep(250);
  check('Restore: the red originals are back byte for byte', (await stored('recharge')) === RED && (await stored('navhome')) === RED && (await appIcon()).appIcon === RED512 && (await appIcon()).appIcon192 === RED192);
  check('the backups are used up', (await backups()).length === 0);
  const st = await settings(); check('the switch is off and iconsGreenV1 stays set', st.iconsRedToGreen === false && st.iconsGreenV1 === true);
  check('the blue icon and the green withdraw icon were not touched by Restore', (await stored('service')) === BLUE && (await scan(await stored('withdraw'))).red === 0);
  await page2.waitForSelector('#iconRedGreen'); await sleep(800);
  check('the switch on the page is unticked and Restore is greyed out', !(await page2.isChecked('#iconRedGreen')) && !(await page2.isEnabled('#iconsRestore')));
  await page2.close(); const page3 = await ctx.newPage(); page3.on('pageerror', e => errs.push(String(e.message))); page3.on('dialog', d => d.accept());
  await openPanel(page3);
  await sleep(2600); await page3.click('[data-tab="banners"]'); await page3.waitForSelector('#iconRedGreen'); await sleep(1500);
  check('after Restore, signing in and opening the tab does NOT turn them green again', (await stored('recharge')) === RED && (await backups()).length === 0);

  // ---- F. manual button ----
  await page3.click('#iconsGreenNow'); for (let i = 0; i < 60 && (await backups()).length < 3; i++) await sleep(250); await sleep(500);
  check('"Turn red icons green now": recharge, home tab, channel and the app icon are green again', (await scan(await stored('recharge'))).red === 0 && (await scan(await stored('navhome'))).red === 0 && (await scan(await stored('channel'))).red === 0 && (await scan((await appIcon()).appIcon)).red === 0);
  check('new backups were made (the red channel picture among them)', (await backups()).includes('channel') && bannerDoc('potato-redbackup-channel').image === redChannel, JSON.stringify(await backups()));
  const again = await J('POST', '/admin/settings/update', { settings: { iconsRedToGreen: true } }); check('the setting can be switched back on', again.s === 200 && (await settings()).iconsRedToGreen === true);

  // ---- G. new app icon upload ----
  await openPanel(page3);
  await page3.click('[data-tab="banners"]'); await page3.waitForSelector('#appIconFile', { state: 'attached' }); await sleep(600);
  await J('POST', '/admin/app-icon/clear', {});
  const bigRed = path.join(os.tmpdir(), 'potato-red-app-1024.png'); fs.writeFileSync(bigRed, Buffer.from((await draw('red', 1024)).split(',')[1], 'base64'));
  await page3.setInputFiles('#appIconFile', bigRed); for (let i = 0; i < 40 && !(await appIcon()).appIconCustom; i++) await sleep(250);
  const na = await appIcon(), nas = await scan(na.appIcon);
  check('NEW app icon upload: both renditions are green and exactly sized', nas.red === 0 && nas.green > 5000 && nas.w === 512 && (await scan(na.appIcon192)).red === 0 && (await scan(na.appIcon192)).w === 192, JSON.stringify(nas));

  // ---- H. payment-number logos keep their colour ----
  const src = fs.readFileSync(path.join(D, 'admin-src', 'index.html'), 'utf8');
  check('payment-number logos (Airtel is red on purpose) do not go through the recolour', /_payLogo = await fileToCutoutPng\(f, 256\);/.test(src));
  if (SHOTS) { await page3.setViewportSize({ width: 390, height: 780 }); await openPanel(page3); await page3.click('[data-tab="banners"]'); await page3.waitForSelector('#iconRedGreen'); await sleep(1200); await showSwitch(page3); await sleep(300); await page3.screenshot({ path: path.join(SHOTS, 'admin-brand-390x780.png') }); }
  check('no script errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  await br.close(); const bad = results.filter(r => !r[0]); L(bad.length ? 'ICON RECOLOUR UI: ' + bad.length + ' FAILED' : 'ICON RECOLOUR UI: ALL PASSED (' + results.length + ' checks)'); process.exit(bad.length ? 1 : 0);
})().catch(e => { L('CRASH ' + (e.stack || e)); process.exit(2); });
