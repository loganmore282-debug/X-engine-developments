'use strict';
// The start-up loader's whole-screen background picture: uploaded in the admin (slot loaderwall), served as a real image, painted on the loading screen from the phone's kept copy, and removed again when the admin clears it.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = require('path').resolve(__dirname), LANGX = process.env.LANGX || 'en';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-mk-')), BACK = 5000 + Math.floor(Math.random() * 90), FRONT = 5100 + Math.floor(Math.random() * 90), KEY = 'monkey-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '1' }) });
let slog = ''; child.stdout.on('data', d => slog += d); child.stderr.on('data', d => slog += d);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(ROOT, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({}));
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const DATA = 'data:image/png;base64,' + PNG.toString('base64');
  let r = await fetch(base + '/public/loader-wall'); ok(r.status === 404, 'no picture yet: the route answers 404 (' + r.status + ')');
  const bad1 = await A('/admin/snack-image/set', { slot: 'loaderwall', image: 'data:text/html;base64,PGI+' }); ok(bad1.status === 'error', 'a non-image is refused');
  const set = await A('/admin/snack-image/set', { slot: 'loaderwall', image: DATA }); ok(set.status === 'success', 'the admin can save the loader background: ' + JSON.stringify(set));
  r = await fetch(base + '/public/loader-wall'); const buf = Buffer.from(await r.arrayBuffer());
  ok(r.status === 200 && /image\/png/.test(r.headers.get('content-type')) && buf.equals(PNG), 'the route serves the saved picture as a real image');
  const tag = r.headers.get('etag'); ok(!!tag, 'it has an ETag');
  r = await fetch(base + '/public/loader-wall', { headers: { 'if-none-match': tag } }); ok(r.status === 304, 'an unchanged picture answers 304');
  r = await fetch(base + '/public/loader-image'); ok(r.status === 404, 'the other loader picture (the round logo) is untouched');
  const list = await fetch(base + '/admin/snack-images', { headers: { authorization: 'Bearer ' + KEY } }).then(x => x.json()); ok(list.loaderwall === DATA, 'the admin list returns it, so the card shows its thumbnail');
  const { chromium } = require('playwright'); const b = await chromium.launch();
  try {
    await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); const p = await ctx.newPage();
    const probe = () => p.evaluate(() => { const ls = document.getElementById('loadingScreen'); return { img: ls ? ls.style.backgroundImage : '', cls: ls ? ls.className : '', kept: (() => { try { return localStorage.getItem('snack_loader_wall') || ''; } catch (e) { return ''; } })() }; });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(1500);
    let s = await probe(); ok(/^data:image\/png/.test(s.kept), 'the first visit keeps a copy on the phone for the next launch');
    ok(/data:image\/png/.test(s.img) && /has-wall/.test(s.cls), 'the first visit paints it on the loading screen once it arrives');
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'commit' }); await sleep(10);
    await p.waitForFunction(() => !!document.getElementById('loadingScreen'), null, { timeout: 5000 }); s = await probe();
    ok(/data:image\/png/.test(s.img) && /has-wall/.test(s.cls), 'the next launch paints the kept copy at once, before any network answer');
    const css = await p.evaluate(() => { const ls = document.getElementById('loadingScreen'), c = getComputedStyle(ls), pc = getComputedStyle(document.getElementById('ldPct')); return { size: c.backgroundSize, pos: c.backgroundPosition, pct: pc.color }; });
    ok(css.size === 'cover', 'the picture covers the screen (background-size ' + css.size + ')'); ok(/255, 255, 255/.test(css.pct), 'the percentage turns white over a picture (' + css.pct + ')');
    // removing it in the admin clears the phone's copy on the next launch
    const clr = await A('/admin/snack-image/clear', { slot: 'loaderwall' }); ok(clr.status === 'success', 'the admin can remove it');
    r = await fetch(base + '/public/loader-wall'); ok(r.status === 404, 'a removed picture answers 404 again');
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(1800); s = await probe();
    ok(s.kept === '' && !/has-wall/.test(s.cls) && !s.img, 'after the removal the phone drops its copy and the loading screen is plain again: ' + JSON.stringify({ kept: s.kept.length, cls: s.cls, img: s.img.slice(0, 20) }));
  } finally { await b.close(); child.kill('SIGKILL'); front.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(bad ? 'FAILED loader wall: ' + bad + ' of ' + n : 'snack-loader-wall OK (' + n + ' checks)'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERROR', e); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
