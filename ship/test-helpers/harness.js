'use strict';
// Boots the REAL server (local database, captcha always 0000) and a static front for user/ and admin/, for browser tests and screenshots.
//   const h = await require('./test-helpers/harness').start(); ... await h.stop();   h = { base, front, key, J(method, path, body, token), A(path, body), root }
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
exports.start = async function (opts) {
  opts = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-h-')), BACK = 7100 + Math.floor(Math.random() * 90), FRONT = 7300 + Math.floor(Math.random() * 90), KEY = 'harness-admin-key-12345';
  const base = 'http://127.0.0.1:' + BACK, front = 'http://127.0.0.1:' + FRONT;
  const child = spawn(process.execPath, ['-r', './test-helpers/captcha-0000.js', 'server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SHIP_DATA_DIR: dir, SHIP_DB_FRESH: '1', SHIP_BACKUP_DIR: dir + '/bk', MONGODB_URI: '', PUBLIC_API_URL: base }, opts.env || {}), stdio: 'ignore' });
  const srv = http.createServer((req, res) => {
    if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
    const adm = req.url.startsWith('/admin/'); let f = req.url.split('?')[0].replace(/^\/admin/, ''); if (f === '/' || f === '') f = '/index.html';
    const fp = path.join(ROOT, adm ? 'admin' : 'user', f);
    if (!fp.startsWith(path.join(ROOT, adm ? 'admin' : 'user')) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp));
  });
  const J = async (m, p, b, t) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(b || {}) }).then(r => r.json());
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => srv.listen(FRONT, '127.0.0.1', r));
  return { base, front, key: KEY, J, A, root: ROOT, async stop() { srv.close(); child.kill(); } };
};
