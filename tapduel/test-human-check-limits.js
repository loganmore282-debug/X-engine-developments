'use strict';
// THE HUMAN CHECK'S LIMITS on the real server: a puzzle runs out after its time, and puzzles are only handed out at a sensible rate per address (farming them is refused).
//   node test-human-check-limits.js
const { spawn } = require('child_process'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-hcl-')), API = 6500 + Math.floor(Math.random() * 40), base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: 'hc-admin-key-1234567890', NODE_ENV: 'development', TAPDUEL_HUMAN_CHECK: '1', TAPDUEL_REFERRAL_OPTIONAL: '1', TAPDUEL_HC_ISSUE_PER_MIN: '15', TAPDUEL_PUZZLE_TTL_MS: '1500' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const SAME = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };
const J = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: SAME, body: JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const zeros = buf => { let c = 0; for (const b of buf) { if (b === 0) { c += 8; continue; } c += Math.clz32(b) - 24; break; } return c; };
const solve = ch => { for (let i = 0; ; i++) if (zeros(crypto.createHash('sha256').update(ch.salt + ':' + i).digest()) >= ch.bits) return { id: ch.id, nonce: String(i) }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(150); }
  // 1) a puzzle runs out
  let r = await J('/auth/signup', { phone: ph(), password: 'secret12', ft: 3000 }); eq(r.s, 428, 'a puzzle is issued');
  const pow = solve(r.j.challenge); await sleep(1800);
  r = await J('/auth/signup', { phone: ph(), password: 'secret12', ft: 3000, pow }); eq(r.s, 428, 'a puzzle answered after its time ran out is refused');
  // 2) puzzles are handed out at a limited rate from one address (the cap is 15 a minute here; two are already used)
  let issued = 2, blocked = null;
  for (let i = 0; i < 30; i++) { r = await J('/auth/login', { phone: ph(), password: 'abcdefgh', ft: 3000 }); if (r.s === 429) { blocked = r; break; } eq(r.s, 428, 'puzzles keep being handed out below the cap'); issued++; }
  eq(!!blocked, true, 'after the cap a 429 is returned'); eq(blocked.j.code, 'TOO_MANY_REQUESTS', 'with the usual code'); eq(blocked.j.retryAfterSec > 0 && blocked.j.retryAfterSec <= 60, true, 'and the seconds to wait');
  eq(issued, 15, 'the cap is the one that was set');
  console.log('PASS: human check limits (' + n + ' checks)'); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
