/* CHRONOVA BEHIND NGINX (the VPS layout)
   Generates the real nginx file with deploy/make-nginx.js, starts the REAL nginx and the REAL server (VPS database) and proves, through nginx, what the
   VPS setup relies on: the member app is served from vps/ (and nothing else of the repository is reachable), the API answers under /k7x2/ with the
   prefix stripped, the admin panel lives under its secret path, the security headers and Firebase-compatible CSP are present, scanners and odd methods
   are refused, login attempts are rate limited, the signed GitHub webhook keeps its exact body through the proxy, and a large admin upload is not cut
   off by nginx. Skipped (exit 0) when nginx is not installed on this machine.

   Run:  node test-vps-nginx.js            (exits 0 = all green)   */
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), http = require('http');

if (process.argv[2] === 'server') {
  const Module = require('module');
  const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
  faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => ({ uid: String(t).replace('uid:', '') }), updateUser: async uid => ({ uid }), createCustomToken: async uid => 'ct:' + uid }) };
  faMod.loaded = true; require.cache[faPath] = faMod;
  require('./server.js'); return;
}
const NGINX = (spawnSync('sh', ['-c', 'command -v nginx']).stdout || '').toString().trim();
if (!NGINX) { console.log('SKIPPED: nginx is not installed on this machine (the real VPS has it).'); process.exit(0); }
for (const f of ['vps/index.html', 'vps-admin/index.html']) if (!fs.existsSync(path.join(__dirname, f))) { console.error('MISSING ' + f + ': run  node build-core.js --vps  and  node build-admin.js --vps'); process.exit(1); }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'chronova-nginx-'));
const API_PORT = 3991, WEB_PORT = 18132, ADMIN_PATH = 'Hq3m8vz5', SECRET = 'webhook-secret-for-the-test';
const BASE = 'http://127.0.0.1:' + WEB_PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 300) : '')); } }
// node's fetch: it forbids setting some headers (User-Agent is allowed), so raw http is used for the odd requests
function raw(method, p, { headers, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: WEB_PORT, method, path: p, headers: headers || {} }, res => {
      const chunks = []; res.on('data', d => chunks.push(d)); res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject); if (body) req.write(body); req.end();
  });
}
let server, nginx;
const stop = async () => { try { nginx && spawnSync(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-s', 'stop']); } catch (_) {} try { server && server.kill('SIGTERM'); } catch (_) {} await sleep(800); fs.rmSync(TMP, { recursive: true, force: true }); };

(async () => {
  // the real server, on a fresh VPS database
  process.env.CHRONOVA_DATA_DIR = path.join(TMP, 'data'); process.env.CHRONOVA_BACKUP_DIR = path.join(TMP, 'bak');
  require('./dbengine').initFresh('chronova', {});
  server = spawn(process.execPath, [__filename, 'server'], { cwd: __dirname, stdio: 'ignore', env: Object.assign({}, process.env, {
    ADMIN_KEY: 'test-admin-key', FIREBASE_API_KEY: 'test', FIREBASE_SERVICE_ACCOUNT: '{"project_id":"t","private_key":"k","client_email":"e"}', PORT: String(API_PORT), BIND_HOST: '127.0.0.1',
    DEPLOY_WEBHOOK_SECRET: SECRET, DEPLOY_GIT_DIR: path.join(TMP, 'nogit'), DEPLOY_APP_DIR: path.join(TMP, 'nogit') }) });
  // the real nginx file, from the real generator (IPv6 lines removed only because many sandboxes have no IPv6)
  const gen = spawnSync(process.execPath, [path.join(__dirname, 'deploy/make-nginx.js'), 'dev', ADMIN_PATH], { env: Object.assign({}, process.env, { CHRONOVA_ROOT: __dirname, CHRONOVA_API_PORT: String(API_PORT), CHRONOVA_DEV_PORT: String(WEB_PORT) }) });
  check('the nginx file is generated', gen.status === 0 && gen.stdout.length > 2000, gen.stderr.toString());
  fs.writeFileSync(path.join(TMP, 'site.conf'), gen.stdout.toString().replace(/^\s*listen \[::\][^\n]*\n/gm, ''));
  fs.writeFileSync(path.join(TMP, 'nginx.conf'), `user root;\nworker_processes 1;\npid ${TMP}/nginx.pid;\nerror_log ${TMP}/error.log;\nevents { worker_connections 256; }\nhttp {\n  include /etc/nginx/mime.types;\n  access_log off;\n  client_body_temp_path ${TMP}/body; proxy_temp_path ${TMP}/proxy; fastcgi_temp_path ${TMP}/fc; uwsgi_temp_path ${TMP}/uw; scgi_temp_path ${TMP}/sc;\n  include ${TMP}/site.conf;\n}\n`);
  const t = spawnSync(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-t']);
  check('nginx accepts the generated file', t.status === 0, (t.stderr || '').toString().slice(-300));
  if (t.status !== 0) { await stop(); process.exit(1); }
  nginx = spawn(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-g', 'daemon off;'], { stdio: 'ignore' });
  let up = false; for (let i = 0; i < 80 && !up; i++) { try { const r = await raw('GET', '/k7x2/health'); up = r.code === 200; } catch (_) {} if (!up) await sleep(250); }
  check('nginx and the server are both up', up);
  if (!up) { await stop(); process.exit(1); }

  console.log('\n── 1. The member app');
  let r = await raw('GET', '/');
  check('/ serves the member app', r.code === 200 && /data-nx-core/.test(r.body), r.code);
  check('no-cache on the page (a new version is picked up at once)', /no-cache/.test(r.headers['cache-control'] || ''), r.headers['cache-control']);
  check('clickjacking, sniffing and referrer headers are set', r.headers['x-frame-options'] === 'DENY' && r.headers['x-content-type-options'] === 'nosniff' && r.headers['referrer-policy'] === 'no-referrer', r.headers);
  const csp = r.headers['content-security-policy'] || '';
  check('the policy lets the page load Firebase (gstatic) and call Google sign-in', /script-src[^;]*https:\/\/www\.gstatic\.com/.test(csp) && /connect-src[^;]*https:\/\/\*\.googleapis\.com/.test(csp), csp);
  check('and still blocks framing and plugins', /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp), csp);
  check('this is the VPS build (not the EdgeOne page)', r.body === fs.readFileSync(path.join(__dirname, 'vps/index.html'), 'utf8') && r.body !== fs.readFileSync(path.join(__dirname, 'dist/index.html'), 'utf8'));
  r = await raw('GET', '/manifest.json'); check('manifest.json is served', r.code === 200 && /Chronova/i.test(r.body), r.code);
  r = await raw('GET', '/icon-192.png'); check('an icon is served', r.code === 200 && /png/.test(r.headers['content-type'] || ''), r.code);

  console.log('\n── 2. Nothing else of the repository is reachable');
  for (const f of ['/server.js', '/db.js', '/original_module.js', '/guard-src.js', '/CLAUDE.md', '/package.json', '/deploy/ecosystem.config.js', '/.env', '/.git/config', '/test-vps-db.js', '/admin.html', '/dist/index.html', '/mockups/chronova-01-login.png'])
    { r = await raw('GET', f); check('GET ' + f + ' is a 404', r.code === 404, r.code); }

  console.log('\n── 3. The API under /k7x2/ (prefix stripped)');
  r = await raw('GET', '/k7x2/health'); let j = {}; try { j = JSON.parse(r.body); } catch (_) {}
  check('/k7x2/health reaches the server', r.code === 200 && j.status === 'ok', r.body);
  check('and reports the database is up', j.db === true, j);
  r = await raw('GET', '/health'); check('/health (for monitors) answers too', r.code === 200, r.code);
  r = await raw('GET', '/k7x2/settings/public'); check('a public API route answers with JSON', r.code === 200 && /"status":"success"/.test(r.body), r.body.slice(0, 120));
  r = await raw('GET', '/settings/public'); check('the API is NOT reachable without the prefix (that address is the app)', !/"status":"success"/.test(r.body), r.body.slice(0, 80));
  r = await raw('GET', '/k7x2/products'); check('the product list is public JSON', r.code === 200 && /products/.test(r.body), r.code);

  console.log('\n── 4. The admin panel under its secret path');
  r = await raw('GET', '/' + ADMIN_PATH); check('without the slash it redirects to the slash', r.code === 301 && /\/Hq3m8vz5\/$/.test(r.headers.location || ''), [r.code, r.headers.location]);
  r = await raw('GET', '/' + ADMIN_PATH + '/'); check('the panel page loads', r.code === 200 && /Chronova Admin/.test(r.body), r.code);
  check('and is the VPS build', r.body === fs.readFileSync(path.join(__dirname, 'vps-admin/index.html'), 'utf8'));
  check('the panel is not indexed', /noindex/.test(r.headers['x-robots-tag'] || ''), r.headers['x-robots-tag']);
  check('the panel\'s manifest and worker are relative to its path', /register\('sw\.js'\)/.test(r.body) && /href="manifest\.json"/.test(r.body));
  r = await raw('GET', '/' + ADMIN_PATH + '/manifest.json'); check('the panel manifest is served from its own folder', r.code === 200 && /"start_url": "\.\/"/.test(r.body), r.body.slice(0, 80));
  r = await raw('GET', '/' + ADMIN_PATH + '/sw.js'); check('the panel worker is served from its own folder', r.code === 200 && /push/.test(r.body), r.code);
  r = await raw('GET', '/wrongpath1/'); check('a wrong secret path is a 404', r.code === 404, r.code);
  r = await raw('POST', '/k7x2/admin/check-key', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'test-admin-key' }) });
  check('the panel can sign in through nginx', r.code === 200 && /success|"ok"|true/.test(r.body), [r.code, r.body.slice(0, 100)]);

  console.log('\n── 5. Walls');
  let closed = false; try { await raw('GET', '/', { headers: { 'user-agent': 'sqlmap/1.7' } }); } catch (_) { closed = true; }
  check('a hacking tool in the User-Agent gets the connection closed (444)', closed);
  r = await raw('PUT', '/k7x2/products', { headers: { 'content-length': '0' } }); check('PUT is refused (405)', r.code === 405, r.code);
  r = await raw('DELETE', '/k7x2/products'); check('DELETE is refused (405)', r.code === 405, r.code);
  r = await raw('GET', '/phpmyadmin/index.php'); check('a php address is a 404', r.code === 404, r.code);
  const rl = []; for (let i = 0; i < 14; i++) rl.push(await raw('POST', '/k7x2/admin/check-key', { headers: { 'content-type': 'application/json' }, body: '{"key":"nope"}' }));
  check('rapid admin sign-in attempts are rate limited by nginx (an HTML 429 page appears)', rl.some(x => x.code === 429 && /<html/i.test(x.body)), rl.map(x => x.code));

  console.log('\n── 6. The signed GitHub webhook keeps its exact body through nginx');
  const payload = JSON.stringify({ ref: 'refs/heads/claude/chronova-build', commits: [{ message: 'unicode é — ok' }] });
  const sig = 'sha256=' + crypto.createHmac('sha256', SECRET).update(payload).digest('hex');
  r = await raw('POST', '/k7x2/deploy/webhook', { headers: { 'content-type': 'application/json', 'x-github-event': 'push', 'x-hub-signature-256': sig, 'content-length': Buffer.byteLength(payload) }, body: payload });
  check('a correctly signed push is accepted', r.code === 200 && /Deploy started/.test(r.body), [r.code, r.body]);
  r = await raw('POST', '/k7x2/deploy/webhook', { headers: { 'content-type': 'application/json', 'x-github-event': 'push', 'x-hub-signature-256': sig.replace(/.$/, c => c === '0' ? '1' : '0'), 'content-length': Buffer.byteLength(payload) }, body: payload });
  check('a tampered signature is refused', r.code === 401, r.code);

  console.log('\n── 7. A big admin upload is not cut off by nginx');
  const big = JSON.stringify({ adminKey: 'wrong', image: 'x'.repeat(6 * 1024 * 1024) });
  r = await raw('POST', '/k7x2/admin/products/save', { headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(big) }, body: big });
  check('a 6 MB body reaches the server (401 from the app, not 413 from nginx)', r.code === 401, r.code);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  await stop(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.error('SUITE CRASH:', e); await stop(); process.exit(1); });
