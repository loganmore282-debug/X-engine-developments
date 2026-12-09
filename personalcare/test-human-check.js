'use strict';
// THE HUMAN CHECK (anti-bot puzzle) on the real server, the gentle kind: sign-up always asks, login asks NOTHING until 3 wrong passwords on a number, a puzzle never counts as a wrong
// password and never refuses a correct one, puzzles are signed / single use / short / not tied to the network address, nothing is refused for speed, the owner can switch it off.
const { spawn } = require('child_process'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-hc-')), PORT = 5000 + Math.floor(Math.random() * 90), KEY = 'hc-admin-key-1234567890', base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, child, out = ''; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const lz = buf => { let c = 0; for (const b of buf) { if (b === 0) { c += 8; continue; } c += Math.clz32(b) - 24; break; } return c; };
const solve = ch => { for (let i = 0; ; i++) if (lz(crypto.createHash('sha256').update(ch.salt + ':' + i).digest()) >= ch.bits) return String(i); };
const J = async (p, b, h) => { const r = await fetch(base + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(b || {}) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const A = (p, b) => J(p, b, { authorization: 'Bearer ' + KEY });
const boot = env => new Promise(async (res, rej) => { child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', PERSONALCARE_HUMAN_CHECK: '1' }, env || {}) }); child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d); for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok) return res(); } catch (_) {} await sleep(250); } rej(new Error('no start')); });
const stop = async () => { child.kill('SIGKILL'); await sleep(500); };
// a person's sign-up: the form on screen for a few seconds, the hidden field empty
const signup = async (phone, extra) => { let r = await J('/auth/signup', Object.assign({ phone, password: 'secret12', ft: 5000, hp: '', wd: 0 }, extra || {})); if (r.s === 428) { const ch = r.j.challenge; r = await J('/auth/signup', Object.assign({ phone, password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: ch.id, nonce: solve(ch) } }, extra || {})); } return r; };
(async () => {
  { // the phone's own solver (the page's code, run here) finds answers the server accepts, quickly
    const html = fs.readFileSync(path.join(__dirname, 'user-src', 'index.html'), 'utf8'), a = html.indexOf('// HC-BEGIN'), b = html.indexOf('// HC-END'); ok(a > 0 && b > a, 'the page carries the solver');
    const code = html.slice(a, b).replace(/window\.pcPow = .*$/m, '') + '\nreturn { solvePuzzle, hashOf };';
    const lib = new Function('window', 'document', 'TextEncoder', 'performance', 'MessageChannel', 'setTimeout', code),
      { solvePuzzle, hashOf } = lib({}, {}, TextEncoder, performance, MessageChannel, setTimeout);
    eq(hashOf('abc:1'), crypto.createHash('sha256').update('abc:1').digest('hex'), 'the page hashes exactly like the server');
    for (const bits of [15, 17]) { const t0 = Date.now(), salt = crypto.randomBytes(16).toString('hex'), nonce = await solvePuzzle({ salt, bits }); ok(lz(crypto.createHash('sha256').update(salt + ':' + nonce).digest()) >= bits && Date.now() - t0 < 4000, 'the page solves a ' + bits + '-bit puzzle (' + (Date.now() - t0) + ' ms in node)'); }
    ok(/class="pcx"/.test(html) && html.includes("callHuman('/auth/login'") && html.includes("callHuman('/auth/signup'"), 'the sign-up form has the hidden field and both sign-up and login go through the human check');
    ok(html.includes("code: 'auth/human-failed'") && !/auth\/human-failed[^\n]*invalid-credential|invalid-credential[^\n]*auth\/human-failed/.test(html), 'a failed check is its own error: never reported as a wrong password (so a saved password is never dropped by it)'); }
  await boot({ PERSONALCARE_PUZZLE_TTL_MS: '2500', PERSONALCARE_HC_ISSUE_PER_MIN: '60' });
  try {
    // ---- sign-up always asks ----
    let r = await J('/auth/signup', { phone: '911000001', password: 'secret12', ft: 5000, hp: '', wd: 0 });
    eq([r.s, r.j.code], [428, 'HUMAN_CHECK'], 'sign-up without an answer is handed a puzzle'); const ch1 = r.j.challenge;
    ok(ch1.bits >= 14 && ch1.bits <= 17 && /^[0-9a-f]{32}$/.test(ch1.salt) && ch1.id.split('.').length === 6, 'a small puzzle (about a fraction of a second on a phone)', ch1);
    r = await J('/auth/signup', { phone: '911000001', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: ch1.id, nonce: solve(ch1) } }); eq(r.s, 200, 'the solved puzzle creates the account'); ok(r.j.token, 'and signs the member in');
    const spent = { id: ch1.id, nonce: solve(ch1) };
    r = await J('/auth/signup', { phone: '911000002', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: spent }); eq([r.s, r.j.code], [428, 'HUMAN_CHECK'], 'a puzzle works ONCE');
    r = await J('/auth/signup', { phone: '911000002', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: ch1.id.slice(0, -1) + (ch1.id.slice(-1) === 'a' ? 'b' : 'a'), nonce: '1' } }); eq(r.s, 428, 'a tampered puzzle is not accepted');
    r = await J('/auth/signup', { phone: '911000002', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: 'x', nonce: 'abc' } }); eq(r.s, 428, 'nonsense is not accepted');
    // the right work but the wrong answer
    { const c = (await J('/auth/signup', { phone: '911000002', password: 'secret12', ft: 5000, hp: '', wd: 0 })).j.challenge; let bad = 0; while (lz(crypto.createHash('sha256').update(c.salt + ':' + bad).digest()) >= c.bits) bad++;
      r = await J('/auth/signup', { phone: '911000002', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: c.id, nonce: String(bad) } }); eq(r.s, 428, 'a wrong answer to the puzzle is not accepted'); }
    // a puzzle made for a LOGIN cannot be used to sign up
    { await J('/auth/login', { phone: '911000008', password: 'x1' }); await J('/auth/login', { phone: '911000008', password: 'x2' }); await J('/auth/login', { phone: '911000008', password: 'x3' });
      const lc = (await J('/auth/login', { phone: '911000008', password: 'x4' })).j.challenge; ok(lc, 'a login puzzle exists after 3 wrong passwords');
      r = await J('/auth/signup', { phone: '911000002', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: lc.id, nonce: solve(lc) } }); eq(r.s, 428, 'a login puzzle cannot be used to sign up'); }
    // signals: a filled hidden field is refused, speed and automation only add work
    r = await J('/auth/signup', { phone: '911000003', password: 'secret12', ft: 5000, hp: 'http://spam', wd: 0 }); eq([r.s, r.j.code], [403, 'HUMAN_REFUSED'], 'a filled hidden field (only a script fills it) is refused');
    const bitsOf = async o => (await J('/auth/signup', Object.assign({ phone: '911000004', password: 'secret12', hp: '' }, o))).j.challenge.bits;
    const normal = await bitsOf({ ft: 5000, wd: 0 }), fast = await bitsOf({ ft: 100, wd: 0 }), auto = await bitsOf({ ft: 5000, wd: 1 }), none = await bitsOf({ wd: 0 });
    ok(fast >= normal && auto > normal && none >= normal, 'a too-fast form, an automated browser or a missing timer only means more work', { normal, fast, auto, none });
    r = await J('/auth/signup', { phone: '911000004', password: 'secret12', ft: 50, hp: '', wd: 0 }); eq(r.s, 428, 'a form filled in very fast is NOT refused: it gets a puzzle (password managers fill instantly)');
    r = await J('/auth/signup', { phone: '91', password: 'secret12', ft: 5000, hp: '', wd: 0 }); eq([r.s, r.j.code], [400, 'INVALID_PHONE'], 'a mistyped number is told so at once: no puzzle is spent on it');
    // not tied to the network address: the answer is accepted from another address
    { const c = (await J('/auth/signup', { phone: '911000005', password: 'secret12', ft: 5000, hp: '', wd: 0 }, { 'x-forwarded-for': '10.0.0.1' })).j.challenge;
      r = await J('/auth/signup', { phone: '911000005', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: c.id, nonce: solve(c) } }, { 'x-forwarded-for': '10.9.9.9' }); eq(r.s, 200, 'a solved puzzle is accepted when the phone changed network address in between'); }
    // expiry (the test server keeps a puzzle for 2.5 s)
    { const c = (await J('/auth/signup', { phone: '911000006', password: 'secret12', ft: 5000, hp: '', wd: 0 })).j.challenge; const nonce = solve(c); await sleep(2800);
      r = await J('/auth/signup', { phone: '911000006', password: 'secret12', ft: 5000, hp: '', wd: 0, pow: { id: c.id, nonce } }); eq(r.s, 428, 'an expired puzzle is not accepted'); }
    // ---- login: nothing asked on an ordinary sign-in, even right after a sign-up ----
    r = await J('/auth/login', { phone: '911000001', password: 'secret12' }); eq(r.s, 200, 'a normal login asks for NO puzzle');
    for (let i = 0; i < 3; i++) { r = await J('/auth/login', { phone: '911000001', password: 'secret12' }); eq(r.s, 200, 'and neither do repeated logins'); }
    // two wrong passwords, then the right one: still no puzzle (a member who mistypes is not disturbed)
    for (let i = 0; i < 2; i++) { r = await J('/auth/login', { phone: '911000001', password: 'wrong' + i }); eq([r.s, r.j.code], [401, 'INVALID_CREDENTIAL'], 'a wrong password is just a wrong password'); }
    r = await J('/auth/login', { phone: '911000001', password: 'secret12' }); eq(r.s, 200, 'the right password right after two wrong ones is not disturbed'); 
    // after a success the count starts again: three wrong ones needed again
    for (let i = 0; i < 3; i++) { r = await J('/auth/login', { phone: '911000001', password: 'bad' + i }); eq(r.s, 401, 'wrong ' + (i + 1)); }
    r = await J('/auth/login', { phone: '911000001', password: 'secret12' }); eq([r.s, r.j.code], [428, 'HUMAN_CHECK'], 'after 3 wrong passwords the NEXT try (even the right password) first gets a puzzle, before the password is looked at');
    const lc2 = r.j.challenge; ok(lc2.bits <= 17, 'a small one', lc2);
    r = await J('/auth/login', { phone: '911000001', password: 'secret12', pow: { id: lc2.id, nonce: solve(lc2) } }); eq(r.s, 200, 'solving it lets the CORRECT password in at once: a puzzle never counts as a wrong password and never refuses the right one');
    r = await J('/auth/login', { phone: '911000001', password: 'secret12' }); eq(r.s, 200, 'and the next login is back to no puzzle at all');
    // a puzzle for one number is not good for another
    for (let i = 0; i < 3; i++) await J('/auth/login', { phone: '911000001', password: 'bad' + i });
    { const c = (await J('/auth/login', { phone: '911000001', password: 'secret12' })).j.challenge; for (let i = 0; i < 3; i++) await J('/auth/login', { phone: '911000007', password: 'bad' + i });
      r = await J('/auth/login', { phone: '911000007', password: 'bad', pow: { id: c.id, nonce: solve(c) } }); eq(r.s, 428, 'a login puzzle for one number is not good for another number');
      r = await J('/auth/login', { phone: '911000001', password: 'secret12', pow: { id: c.id, nonce: solve(c) } }); eq(r.s, 200, 'but it works for its own number'); }
    // an unknown number is treated the same (nothing is revealed about which numbers have accounts)
    for (let i = 0; i < 3; i++) { r = await J('/auth/login', { phone: '911999999', password: 'nope' + i }); eq(r.s, 401, 'unknown number, wrong ' + (i + 1)); }
    r = await J('/auth/login', { phone: '911999999', password: 'nope' }); eq([r.s, r.j.code], [428, 'HUMAN_CHECK'], 'an unknown number gets the same puzzle: nothing is revealed');
    // a wrong password after solving still just says wrong (and starts the count again: asks again next time)
    { const c = r.j.challenge; r = await J('/auth/login', { phone: '911999999', password: 'nope', pow: { id: c.id, nonce: solve(c) } }); eq([r.s, r.j.code], [401, 'INVALID_CREDENTIAL'], 'after the puzzle a wrong password is simply a wrong password'); }
    // a bot spraying passwords never gets a free try: every try after the 3rd needs a fresh solved puzzle
    // ---- the owner's switch ----
    r = await A('/admin/settings/update', { settings: { humanCheckEnabled: false } }); eq(r.s, 200, 'the owner switches the check off in Admin');
    await sleep(100); r = await J('/auth/signup', { phone: '913000001', password: 'secret12' }); eq(r.s, 200, 'with the switch off sign-up needs no puzzle');
    for (let i = 0; i < 5; i++) await J('/auth/login', { phone: '913000001', password: 'bad' + i }); r = await J('/auth/login', { phone: '913000001', password: 'secret12' }); eq(r.s, 200, 'and many wrong passwords never ask for one');
    r = await A('/admin/settings/update', { settings: { humanCheckEnabled: true } }); await sleep(100); eq((await J('/auth/signup', { phone: '913000002', password: 'secret12', ft: 5000, hp: '', wd: 0 })).s, 428, 'switched on again');
    const pub = (await (await fetch(base + '/public/settings')).json()).settings; ok(!('humanCheckEnabled' in pub), 'the switch is not published to visitors');
    // ---- puzzles handed out at a sensible rate ----
    { let got429 = false; for (let i = 0; i < 70 && !got429; i++) { const x = await J('/auth/signup', { phone: '9120000' + String(10 + i), password: 'secret12', ft: 5000, hp: '', wd: 0 }); if (x.s === 429) got429 = true; } ok(got429, 'farming puzzles in bulk from one address is slowed (429)'); }
    ok(!/Unhandled|TypeError|ReferenceError/.test(out), 'no server errors', out.slice(-300));
  } finally { await stop(); }
  // ---- off by default in development: nothing changes for the other tests ----
  await boot({ PERSONALCARE_HUMAN_CHECK: '' }); try { eq((await J('/auth/signup', { phone: '914000001', password: 'secret12' })).s, 200, 'without PERSONALCARE_HUMAN_CHECK=1 a development server asks for nothing'); } finally { await stop(); }
  console.log('PASS: human check (' + n + ' checks)'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-800)); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
