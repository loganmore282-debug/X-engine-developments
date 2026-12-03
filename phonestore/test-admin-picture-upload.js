'use strict';
// Admin > Banners, in a real browser against the real server: a normal photo is read, shrunk and saved (the preview shows it); a picture that comes out all white is REFUSED
// with a clear message instead of being saved ("it shows saved but it is white"); the preview sits on a checkerboard and opens the picture full size when tapped.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('SKIP test-admin-picture-upload: playwright is not installed'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-pic-')), API = 5300 + Math.floor(Math.random() * 90), WEB = API + 100, KEY = 'ps-admin-key-123456789012', ROOT = path.join(__dirname, 'admin') + path.sep;
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch('http://127.0.0.1:' + API + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 400, height: 800 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('about:blank');
  const mk = (kind) => p.evaluate((kind) => { const c = document.createElement('canvas'); c.width = 1424; c.height = 745; const x = c.getContext('2d'); if (kind === 'white') { x.fillStyle = '#fff'; x.fillRect(0, 0, 1424, 745); } else { const g = x.createLinearGradient(0, 0, 1424, 745); g.addColorStop(0, '#2060c0'); g.addColorStop(1, '#e07030'); x.fillStyle = g; x.fillRect(0, 0, 1424, 745); x.fillStyle = '#fff'; x.beginPath(); x.arc(700, 380, 200, 0, 7); x.fill(); } return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, kind);
  fs.writeFileSync(dir + '/photo.jpg', Buffer.from(await mk('photo'), 'base64')); fs.writeFileSync(dir + '/white.jpg', Buffer.from(await mk('white'), 'base64'));
  await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await p.waitForTimeout(1200);
  await p.click('[data-tab="banners"]'); await p.waitForSelector('input[data-slot="teamshare"]', { state: 'attached' });
  const ver = async () => (await (await fetch('http://127.0.0.1:' + API + '/public/ps-images')).json()).v.teamshare;
  const toast = () => p.evaluate(() => (document.getElementById('adToast') || {}).textContent || '');
  ok((await ver()) === null, 'no picture yet');
  await p.setInputFiles('input[data-slot="teamshare"]', dir + '/white.jpg'); await p.waitForTimeout(1500);
  ok(/blank/.test(await toast()) && (await ver()) === null, 'an all-white picture is refused, nothing is saved', await toast());
  await p.setInputFiles('input[data-slot="teamshare"]', dir + '/photo.jpg'); await p.waitForTimeout(2500);
  const v = await ver(); ok(v && /saved/.test(await toast()), 'a normal picture is saved', v);
  const img = await (await fetch('http://127.0.0.1:' + API + '/public/ps-img/teamshare?v=' + v)).arrayBuffer(); ok(img.byteLength > 5000 && img.byteLength < 400000, 'and stored at a sensible size', img.byteLength);
  const t = await p.evaluate(() => { const i = document.querySelector('[data-slot="teamshare"]').closest('.panel-card').querySelector('img.img-thumb'); const a = i && i.closest('a'); return { loaded: !!i && i.complete && i.naturalWidth > 0 && i.naturalWidth <= 1000, chk: !!i && i.classList.contains('chk'), link: a ? a.getAttribute('href') : '', blank: a && a.target }; });
  ok(t.loaded && t.chk && /\/public\/ps-img\/teamshare\?v=/.test(t.link) && t.blank === '_blank', 'the preview shows it (on a checkerboard) and opens the full picture when tapped', t);
  ok(errs.length === 0, 'no script errors', errs);
  await b.close(); child.kill(); web.close();
  console.log('PASS: admin picture upload (' + n + ' checks)'); process.exit(0);
})().catch(e => { console.error(e); child.kill(); process.exit(1); });
