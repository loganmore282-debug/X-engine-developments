const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = require('path').resolve(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-pub-')), BACK = 4800 + Math.floor(Math.random() * 90), FRONT = 4900 + Math.floor(Math.random() * 90), KEY = 'pub-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0' }) });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html'; fs.readFile(path.join(ROOT, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); }); });
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  for (const u of ['/health', '/public/app-icon-192.png', '/public/app-icon-512.png', '/public/loader-image', '/public/settings', '/public/products', '/public/region', '/public/online-count', '/public/activity-feed', '/public/link-preview-page', '/auth/otp']) { const r = await fetch(base + u); console.log(r.status, u, r.headers.get('content-type'), (await r.arrayBuffer()).byteLength + 'b'); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 380, height: 760 } }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(5000);
  const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const keys = await caches.keys(); const c = keys.length ? await (await caches.open(keys[0])).keys() : []; return { reg: !!r, active: !!(r && r.active), caches: keys, cached: c.map(x => new URL(x.url).pathname) }; });
  console.log('service worker:', JSON.stringify(sw));
  await ctx.setOffline(true); await p.reload({ waitUntil: 'domcontentloaded' }).catch(e => console.log('offline reload failed', e.message.slice(0, 60))); await sleep(3000);
  console.log('offline reload shows login:', await p.evaluate(() => !!document.getElementById('loginPhone')), '| errors:', JSON.stringify(errs.slice(0, 4)));
  await b.close(); child.kill('SIGKILL'); front.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0);
})();
