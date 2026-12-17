'use strict';
// Route sweep: every route of server.js hit as a visitor, with a bad token, as a member and as the admin, with empty / hostile bodies. Looks for 5xx, hangs, crashes.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = require('path').resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-sweep-')), PORT = 4300 + Math.floor(Math.random() * 90), KEY = 'sweep-admin-key-123456', base = 'http://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_REQUIRE_INVITE: '0', SNACK_SIGNUP_OTP: '1' }) });
let log = ''; child.stdout.on('data', d => log += d); child.stderr.on('data', d => log += d); let dead = false; child.on('exit', () => { dead = true; });
const src = fs.readFileSync(ROOT + '/server.js', 'utf8');
const routes = []; for (const m of src.matchAll(/^app\.(get|post|put|delete|patch)\('([^']+)'/gm)) routes.push([m[1].toUpperCase(), m[2]]);
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const call = async (method, p, body, tok) => { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000); try { const r = await fetch(base + p, { method, signal: ac.signal, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: method === 'GET' ? undefined : JSON.stringify(body) }); if (/\/events$/.test(p) && r.status === 200) { ac.abort(); return { s: r.status, t: 'stream' }; }   /* the live stream stays open on purpose: the status line is the answer */ const tx = await r.text(); return { s: r.status, t: tx.slice(0, 160) }; } catch (e) { return { s: e.name === 'AbortError' ? 'HANG' : 'ERR ' + e.message, t: '' }; } finally { clearTimeout(t); } };
  const ot = await (await fetch(base + '/auth/otp')).json();
  const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '611223344', password: 'secret12', otpId: ot.id, otp: ot.code }) })).json();
  await call('POST', '/register', { referralCode: '', pin: '123456', phone: '611223344' }, su.token);
  const tok = su.token;
  const bodies = [{}, { amount: 'x', id: {}, userId: [], phone: null, key: 1e999, __proto__: { admin: true } }, { amount: -5, userId: 'x', id: 'x', code: 'x'.repeat(5000) }];
  const bad = [], seen = {};
  for (const [m, rp] of routes) {
    if (/deploy\/webhook/.test(rp)) continue;
    const p = rp.replace(/:[A-Za-z]+/g, 'x');
    for (const [who, t] of [['visitor', ''], ['badtoken', 'not-a-token'], ['member', tok], ['admin', KEY]]) {
      for (const b of (m === 'GET' ? [{}] : bodies)) {
        if (dead) { bad.push(['SERVER DIED before', m, p, who]); break; }
        const r = await call(m, p, b, t);
        const k = m + ' ' + rp; seen[k] = (seen[k] || new Set()).add(who + ':' + r.s);
        if (typeof r.s !== 'number' || r.s >= 500) bad.push([r.s, m, p, who, r.t.replace(/\s+/g, ' ').slice(0, 120)]);
        if (who === 'visitor' && /^\/(admin|account|invest|withdraw|bank|deposit)/.test(p) && r.s === 200 && !/^\/(public)/.test(p)) bad.push(['OPEN TO VISITORS', m, p, who, r.t.slice(0, 80)]);
      }
    }
  }
  const h = await call('GET', '/health');
  console.log('routes:', routes.length, '| calls ok | server alive:', !dead, '| health', h.s);
  console.log('PROBLEMS:', bad.length); for (const x of bad.slice(0, 40)) console.log(JSON.stringify(x));
  if (/unhandled|TypeError|ReferenceError|Cannot read/i.test(log)) console.log('SERVER LOG ERRORS:\n' + log.split('\n').filter(l => /unhandled|TypeError|ReferenceError|Cannot read|at /i.test(l)).slice(0, 12).join('\n'));
  child.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0);
})().catch(e => { console.log('SWEEP ERROR', e.message); child.kill('SIGKILL'); process.exit(1); });
