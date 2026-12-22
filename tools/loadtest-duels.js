// Load test: N players in live Tap Duel rounds against the REAL server, with the traffic a real phone makes (a sync about every 110 ms of "network", stamped taps ~9/s, the live stream open, joins, results, payouts).
//   node loadduels.js <players> <seconds> [sharedIpPlayers]
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const APP = require('path').resolve(__dirname, '..');
const mode = process.argv[2];
if (mode === 'worker') return worker();
const N = Number(process.argv[2]) || 200, SECS = Number(process.argv[3]) || 40, SHARED = Number(process.argv[4]) || 0, PORT = 5800 + Math.floor(Math.random() * 90);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-load-')), WORKERS = Math.min(3, Math.max(1, Math.ceil(N / 400)));
const seed = `const { connectMongo, db, closeDb } = require('./db.js'), sp = require('./session-policy.js'); (async () => { await connectMongo(); const out = [];
  for (let i = 0; i < ${N}; i++) { const uid = 'ld' + i, phone = '+2567' + String(20000000 + i); await db.collection('users').doc(uid).set({ phone, status: 'active', walletBalance: 50000000, totalDeposited: 50000000, registrationDone: true, publicId: String(100000 + i), referralCode: 'ld' + i });
    out.push((await sp.createMemberSession(db, uid, phone)).token); }
  require('fs').writeFileSync(${JSON.stringify(dir + '/tokens.json')}, JSON.stringify(out)); await closeDb(); })().catch(e => { console.error(e); process.exit(1); });`;
execFileSync(process.execPath, ['-e', seed], { cwd: APP, env: Object.assign({}, process.env, { TAPDUEL_DATA_DIR: dir }) });
const child = spawn(process.execPath, ['server.js'], { cwd: APP, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: 'load-admin-key-123456789', NODE_ENV: 'development' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch('http://127.0.0.1:' + PORT + '/health')).ok) break; } catch (_) {} await sleep(200); }
  const cfg = await (await fetch('http://127.0.0.1:' + PORT + '/duel/config', { headers: { authorization: 'Bearer ' + JSON.parse(fs.readFileSync(dir + '/tokens.json'))[0] } })).json();
  const secs = cfg.lengths[0];
  const clk = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].split(/\s+/).slice(1).map(Number);
  const per = Math.ceil(N / WORKERS), procs = [], results = [];
  const t0 = Date.now();
  for (let w = 0; w < WORKERS; w++) {
    const a = w * per, c = Math.min(per, N - a); if (c <= 0) continue;
    const p = spawn(process.execPath, [__filename, 'worker', String(a), String(c), String(SECS), String(PORT), dir, cfg.v, String(secs), String(SHARED)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = ''; p.stdout.on('data', d => { buf += d; }); procs.push(new Promise(r => p.on('close', () => { try { results.push(JSON.parse(buf.trim().split('\n').pop())); } catch (_) {} r(); })));
  }
  // sample the server's CPU and memory every second while the workers run
  const samples = []; let lastT = 0, lastW = Date.now();
  const tick = setInterval(() => { try { const st = fs.readFileSync('/proc/' + child.pid + '/stat', 'utf8').split(' '), cpu = Number(st[13]) + Number(st[14]), now = Date.now();
    const rss = Number(fs.readFileSync('/proc/' + child.pid + '/statm', 'utf8').split(' ')[1]) * 4096 / 1048576; if (lastT) samples.push({ cpu: (cpu - lastT) / 100 / ((now - lastW) / 1000) * 100, rss }); lastT = cpu; lastW = now; } catch (_) {} }, 1000);
  await Promise.all(procs); clearInterval(tick);
  const lat = [].concat(...results.map(r => r.lat)).sort((a, b) => a - b), q = p => lat.length ? lat[Math.min(lat.length - 1, Math.floor(lat.length * p))] : 0;
  const tot = k => results.reduce((s, r) => s + (r[k] || 0), 0), cpus = samples.map(s => s.cpu).sort((a, b) => a - b);
  const live = results.reduce((s, r) => s + (r.liveMax || 0), 0);
  console.log(JSON.stringify({ mode: process.env.LOAD_MODE || 'http', players: N, duels_at_once: Math.floor(live / 2), seconds: SECS, shared_ip: SHARED, requests: lat.length, req_per_s: Math.round(lat.length / SECS), p50_ms: q(.5), p95_ms: q(.95), p99_ms: q(.99), max_ms: lat[lat.length - 1] || 0, errors_429: tot('e429'), errors_5xx: tot('e5xx'), errors_other: tot('eoth'), duels_finished: Math.floor(tot('done') / 2), server_cpu_avg_pct: Math.round(cpus.reduce((a, b) => a + b, 0) / Math.max(1, cpus.length)), server_cpu_p95_pct: Math.round(cpus[Math.floor(cpus.length * .95)] || 0), server_rss_mb: Math.round(Math.max(0, ...samples.map(s => s.rss))) }));
  // money check: stop the server cleanly, then add up every wallet and every duel from the database itself
  await sleep(2500); child.kill('SIGTERM'); await new Promise(r => child.on('close', r)); await sleep(300);
  const chk = `const { connectMongo, db, closeDb } = require('./db.js'); (async () => { await connectMongo(); const u = await db.collection('users').get(), d = await db.collection('tapDuels').get(), sx = await db.collection('tapSeats').get();
    let wallets = 0; u.docs.forEach(x => { wallets += Number(x.data().walletBalance) || 0; }); let fees = 0, done = 0, bad = 0; d.docs.forEach(x => { const o = x.data().outcome || {}; if (x.data().status === 'done') { done++; fees += Number(o.fee) || 0; } else bad++; });
    let held = 0; sx.docs.forEach(x => { const q = x.data(); if (q.status === 'waiting' || q.status === 'new' || q.status === 'closing') held += Number(q.stake) || 0; });
    console.log(JSON.stringify({ users: u.docs.length, wallets, fees, held, done, unfinished: bad })); await closeDb(); })().catch(e => { console.error(e); process.exit(1); });`;
  const r = JSON.parse(execFileSync(process.execPath, ['-e', chk], { cwd: APP, env: Object.assign({}, process.env, { TAPDUEL_DATA_DIR: dir }) }).toString().split('\n').filter(l => l.startsWith('{')).pop());
  const expected = N * 50000000, got = r.wallets + r.fees + r.held;
  console.log(JSON.stringify({ money_check: got === expected ? 'EXACT: every shilling accounted for' : 'MISMATCH', expected, wallets: r.wallets, house_fees: r.fees, held_in_open_seats: r.held, difference: expected - got, duels_done: r.done, duels_unfinished: r.unfinished }));
  const bad = out.split('\n').filter(l => /error|exception|MONEY-SAFETY|unhandled|refused/i.test(l) && !/WARNING|Auto-send/.test(l)); console.log('server log problems: ' + (bad.length ? bad.length + ' -> ' + bad.slice(0, 4).join(' | ').slice(0, 400) : 'none'));
  process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, out.slice(-800)); child.kill('SIGKILL'); process.exit(1); });

async function worker() {
  const [, , , A, C, SECS, PORT, dir, V, ROUND, SHARED] = process.argv, a = Number(A), c = Number(C), deadline = Date.now() + Number(SECS) * 1000;
  const tokens = JSON.parse(fs.readFileSync(dir + '/tokens.json')), base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
  const lat = []; let e429 = 0, e5xx = 0, eoth = 0, done = 0, live = 0, liveMax = 0;
  async function call(tok, ip, p, body, track) {
    const t = Date.now();
    try {
      const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok, 'x-forwarded-for': ip }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({})); if (track) lat.push(Date.now() - t);
      if (r.status === 429) e429++; else if (r.status >= 500) e5xx++; else if (!r.ok && !(j && j.code)) eoth++;
      return j;
    } catch (_) { eoth++; return {}; }
  }
  const WSMODE = process.env.LOAD_MODE === 'ws', WS = WSMODE ? require(APP + '/node_modules/ws') : null;
  function openWs(tok) {
    return new Promise(res => {
      const ws = new WS('ws://127.0.0.1:' + PORT + '/duel/ws'), o = { ws, pend: new Map(), k: 0, ready: false };
      ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', token: tok })));
      ws.on('message', raw => { let m; try { m = JSON.parse(raw); } catch (_) { return; } if (m.t === 'hi') { o.ready = true; res(o); } else if ((m.t === 'view' || m.t === 'gone') && o.pend.has(m.n)) { const f = o.pend.get(m.n); o.pend.delete(m.n); f(m); } });
      ws.on('close', () => res(o)); ws.on('error', () => {});
    });
  }
  async function wsCall(o, body) { const t = Date.now(); const m = await new Promise(r => { const id = ++o.k; o.pend.set(id, r); try { o.ws.send(JSON.stringify(Object.assign({ t: 'sync', n: id }, body))); } catch (_) { return r({}); } setTimeout(() => { if (o.pend.delete(id)) r({ timeout: true }); }, 8000); }); lat.push(Date.now() - t); if (m.timeout) eoth++; return m.t === 'gone' ? { status: 'error', code: 'GONE' } : m; }
  async function player(i) {
    const tok = tokens[a + i], ip = SHARED > 0 && a + i < SHARED ? '41.210.0.1' : '10.' + ((a + i) >> 16 & 255) + '.' + ((a + i) >> 8 & 255) + '.' + ((a + i) & 255);
    await sleep(Math.random() * 3000);
    while (Date.now() < deadline) {
      let j = await call(tok, ip, '/duel/join', { tier: 0, seconds: Number(ROUND), v: V }); if (j.status !== 'success') { if (j.code === 'ACTIVE' && j.seat) j = { seat: j.seat }; else { await sleep(1500); continue; } }
      const seat = j.seat; const ac = new AbortController(); let wso = null;
      if (WSMODE) { wso = await openWs(tok); } else fetch(base + '/duel/stream?seat=' + seat, { headers: { authorization: 'Bearer ' + tok, 'x-forwarded-for': ip }, signal: ac.signal }).then(async r => { const rd = r.body.getReader(); for (;;) { const x = await rd.read(); if (x.done) break; } }).catch(() => {});
      let off = 0, stamps = [], pos = [], acked = 0, nextTap = 0, counted = false, v = {};
      for (let n = 0; n < 4000 && Date.now() < deadline + 25000; n++) {
        await sleep(n % 3 === 0 ? 120 : 100);   // the phone's network round trip + its own timers
        const now = Date.now() + off;
        if (v.phase === 'live') {
          if (!nextTap) nextTap = now;
          while (nextTap <= now && nextTap < v.endAt) { stamps.push(Math.round(nextTap)); pos.push(150 + Math.round(Math.random() * 60), 150 + Math.round(Math.random() * 60)); nextTap += 85 + Math.random() * 60; }
        }
        const over = v.endAt && now > v.endAt;
        const sbody = { seat, taps: stamps.length, stamps: stamps.slice(acked, acked + 240), from: acked, total: stamps.length, fin: !!over, pos: pos.slice(acked * 2, (acked + 240) * 2), meta: { tr: 1, pt: 'touch' } };
        v = wso && wso.ready ? await wsCall(wso, sbody) : await call(tok, ip, '/duel/sync', sbody, true);
        if (typeof v.serverNow === 'number') off = v.serverNow - Date.now() + 40;
        if (typeof v.ack === 'number') acked = Math.min(v.ack, stamps.length);
        if (v.phase === 'live' && !counted) { counted = true; live++; liveMax = Math.max(liveMax, live); }
        if (v.phase === 'done' || v.phase === 'cancelled' || v.code === 'GONE') { if (v.phase === 'done') done++; break; }
      }
      if (counted) live--; ac.abort(); if (wso) try { wso.ws.close(); } catch (_) {} await sleep(500 + Math.random() * 1500);
    }
  }
  await Promise.all(Array.from({ length: c }, (_, i) => player(i)));
  console.log(JSON.stringify({ lat, e429, e5xx, eoth, done, liveMax }));
}
