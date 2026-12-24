'use strict';
// Latency / payload / memory measurement of the hot routes on the database made by test-perf-seed.js (a COPY of it is used; the seed is not changed).
//   node test-perf-bench.js <seeded-dir> [label] [runs=20]
// Prints p50 / p95 latency (ms, server on this machine, no network), response bytes (plain and gzip as a phone would receive it), plus start-up time,
// memory (RSS) before and after, and how long /health waits while a big admin list is being built (the event loop being blocked shows up there).
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), { spawn } = require('child_process');
const seed = process.argv[2], label = process.argv[3] || 'run', RUNS = Number(process.argv[4]) || 20;
if (!seed) { console.error('usage: node test-perf-bench.js <seeded-dir> [label] [runs]'); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'choco-perf-')); for (const f of fs.readdirSync(seed)) fs.copyFileSync(path.join(seed, f), path.join(dir, f)); fs.chmodSync(dir, 0o700);
const tokens = JSON.parse(fs.readFileSync(path.join(dir, 'perf-tokens.json'), 'utf8')), KEY = 'perf-admin-key-1234567890';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rss = pid => { try { return Math.round(Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8'))[1]) / 1024); } catch (_) { return 0; } };
let ipN = 0; const ip = () => '10.9.' + (++ipN >> 8 & 255) + '.' + (ipN & 255);
(async () => {
  const port = await new Promise(r => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const base = 'http://127.0.0.1:' + port, t0 = Date.now(); let log = '';
  const child = spawn(process.execPath, ['server.js'], { cwd: process.env.BENCH_APP || __dirname, env: Object.assign({}, process.env, { PORT: String(port), CHOCO_DATA_DIR: dir, DB_ENGINE: 'local', CHOCO_DB_FRESH: '1', ADMIN_KEY: KEY, NODE_ENV: 'production' }) });
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  let up = 0; for (let i = 0; i < 600; i++) { try { const r = await fetch(base + '/health'); if (r.ok && (await r.json()).db === true) { up = Date.now() - t0; break; } } catch (_) {} await sleep(50); }
  if (!up) { console.error('server did not start', log.slice(-800)); process.exit(1); }
  await sleep(4000); const rssStart = rss(child.pid);
  const call = async (method, p, who, body, gz) => {
    const headers = { 'x-forwarded-for': ip() }; if (who === 'admin') headers.authorization = 'Bearer ' + KEY; else if (who) headers.authorization = 'Bearer ' + tokens[who].token; if (body) headers['content-type'] = 'application/json'; headers['accept-encoding'] = gz ? 'gzip' : 'identity';
    const t = process.hrtime.bigint(); const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined }); const buf = Buffer.from(await r.arrayBuffer()); const ms = Number(process.hrtime.bigint() - t) / 1e6;
    return { s: r.status, ms, bytes: buf.length, gz: zlib.gzipSync(buf, { level: 6 }).length, enc: r.headers.get('content-encoding') || '' };
  };
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const cases = [
    ['GET /account (typical)', 'GET', '/account', 'typical'], ['GET /account (heavy)', 'GET', '/account', 'heavy'], ['GET /account (leader)', 'GET', '/account', 'leader'],
    ['GET /public/settings', 'GET', '/public/settings?region=ug', null], ['GET /public/products', 'GET', '/public/products?region=ug', null],
    ['GET /transactions (typical)', 'GET', '/transactions', 'typical'], ['GET /transactions (heavy)', 'GET', '/transactions', 'heavy'],
    ['GET /team/stats (leader)', 'GET', '/team/stats', 'leader'], ['GET /team/members?level=1 (leader)', 'GET', '/team/members?level=1', 'leader'], ['GET /team/members?level=3 (leader)', 'GET', '/team/members?level=3', 'leader'],
    ['GET /investments (heavy)', 'GET', '/investments', 'heavy'], ['GET /orders (heavy)', 'GET', '/orders', 'heavy'], ['GET /withdrawals (heavy)', 'GET', '/withdrawals', 'heavy'], ['GET /deposits (heavy)', 'GET', '/deposits', 'heavy'],
    ['GET /points/ledger (heavy)', 'GET', '/points/ledger', 'heavy'], ['GET /messages', 'GET', '/messages', 'typical'], ['GET /notifications', 'GET', '/notifications', 'heavy'],
    ['POST /auth/login', 'POST', '/auth/login', null, () => ({ phone: tokens.typical.login, password: tokens.typical.password })],
    ['GET /admin/stats', 'GET', '/admin/stats?region=ug', 'admin'], ['GET /admin/users', 'GET', '/admin/users?region=ug', 'admin'], ['POST /admin/deposits/list', 'POST', '/admin/deposits/list?region=ug', 'admin', () => ({})],
    ['POST /admin/withdrawals/list', 'POST', '/admin/withdrawals/list?region=ug', 'admin', () => ({})], ['POST /admin/transactions/list', 'POST', '/admin/transactions/list?region=ug', 'admin', () => ({})],
    ['POST /admin/analytics', 'POST', '/admin/analytics?region=ug', 'admin', () => ({})], ['GET /admin/referrals/list', 'GET', '/admin/referrals/list?region=ug', 'admin'],
  ];
  const out = [];
  for (const [name, method, p, who, bodyFn] of cases) {
    const lat = []; let last = null, plain = 0, gzb = 0;
    const n = name.startsWith('POST /auth/login') ? Math.min(RUNS, 10) : RUNS;
    let cold = 0; for (let i = 0; i < n + 2; i++) { const r = await call(method, p, who, bodyFn && bodyFn(), false); if (i === 0) cold = r.ms; if (i >= 2) lat.push(r.ms); last = r; }
    plain = last.bytes; const g = await call(method, p, who, bodyFn && bodyFn(), true); gzb = last.bytes >= 1024 && g.enc !== 'gzip' ? -1 : last.gz;   // -1 = a big answer that was NOT compressed on the wire
    out.push({ name, status: last.s, cold: +cold.toFixed(1), p50: +q(lat, 0.5).toFixed(1), p95: +q(lat, 0.95).toFixed(1), bytes: plain, gzip: gzb });
  }
  // event loop: /health latency while a big admin list is built (the concurrent request makes the server work; /health waits behind any blocking)
  const hl = []; const heavyCalls = Array.from({ length: 6 }, () => call('POST', '/admin/withdrawals/list?region=ug', 'admin', {}, false));
  for (let i = 0; i < 20; i++) { const r = await call('GET', '/health'); hl.push(r.ms); await sleep(5); } await Promise.all(heavyCalls);
  const rssEnd = rss(child.pid);
  console.log('\n=== ' + label + ' ===');
  console.log('start-up to /health ok: ' + up + ' ms   RSS after start ' + rssStart + ' MB   RSS after the run ' + rssEnd + ' MB');
  console.log('/health while 6 admin lists run: p50 ' + q(hl, 0.5).toFixed(0) + ' ms  max ' + Math.max(...hl).toFixed(0) + ' ms');
  console.log('route'.padEnd(40) + 'HTTP  cold ms  p50 ms  p95 ms   bytes    gzip');
  for (const o of out) console.log(o.name.padEnd(40) + String(o.status).padEnd(6) + String(o.cold).padStart(7) + String(o.p50).padStart(7) + String(o.p95).padStart(8) + String(o.bytes).padStart(9) + String(o.gzip).padStart(8));
  fs.writeFileSync(path.join(os.tmpdir(), 'perf-' + label + '.json'), JSON.stringify({ up, rssStart, rssEnd, out, health: hl }));
  child.kill('SIGTERM'); await sleep(500); fs.rmSync(dir, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
