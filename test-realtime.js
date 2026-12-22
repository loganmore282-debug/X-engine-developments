'use strict';
// LIVE UPDATES: the server pushes "something of yours changed" to the member's open stream within a fraction of a second of the database change (no waiting for a timer).
//   node test-realtime.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-rt-')), PORT = 5950 + Math.floor(Math.random() * 40), KEY = 'rt-admin-key-12345678901234';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const su = await J('POST', '/auth/signup', { phone: '+256771234567', password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token);
  const ctl = new AbortController(); const r = await fetch(base + '/events', { headers: { authorization: 'Bearer ' + su.j.token }, signal: ctl.signal });
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '', got = [], T0 = Date.now();
  (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); if (process.env.RTDBG) console.log('BLK', JSON.stringify(blk), Date.now() - T0); if (/"u":1/.test(blk)) got.push(Date.now()); } } } catch (_) {} })();
  await sleep(500); got = [];
  const lat = [];
  for (let k = 0; k < 5; k++) { got = []; const t0 = Date.now(); const dr = await J('POST', '/profile/photo', { photo: 'data:image/jpeg;base64,/9j/4AAQ' + 'A'.repeat(4 + k * 4) }, su.j.token); if (process.env.RTDBG) console.log('deposit reply', k, dr.s, JSON.stringify(dr.j).slice(0, 160)); const t1 = Date.now(); if (process.env.RTDBG) console.log('deposit', k, 'status', 'sent at', t1 - T0); for (let i = 0; i < 100 && !got.length; i++) await sleep(5); if (!got.length && process.env.RTDBG) console.log('iteration', k, 'no push; deposit status check');
    ok(got.length > 0, 'the push arrived (round ' + (k + 1) + ')'); lat.push(got[0] - t1); await sleep(600); }
  lat.sort((a, b) => a - b); ok(lat[2] <= 120, 'the median push arrives within 120 ms of the change (' + lat.join(', ') + ' ms)', lat);
  ctl.abort(); console.log('PASS: live updates (' + n + ' checks; push delays after the database change: ' + lat.join(', ') + ' ms)');
})().then(() => { child.kill('SIGKILL'); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1000)); child.kill('SIGKILL'); process.exit(1); });
