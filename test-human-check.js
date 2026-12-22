'use strict';
// THE HUMAN CHECK + LOGIN LOCK on the real server and in a real browser: sign-up always needs the little puzzle (a made-up, reused or wrong answer is refused), login needs it only after
// a few wrong passwords from the same address, 6 wrong passwords lock that number for 15 minutes (with the time left in the answer) and the owner can unlock it; in the browser the
// animated shield shows while the phone solves it, the phone's SHA-256 matches the server's, and the Log in button counts down.
//   node test-human-check.js
const { spawn } = require('child_process'), http = require('http'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-hc-')), API = 6400 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'hc-admin-key-1234567890', ROOT = __dirname + '/user/';
const base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_HUMAN_CHECK: '1', TAPDUEL_HC_ISSUE_PER_MIN: '5000', TAPDUEL_REFERRAL_OPTIONAL: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
const J = async (m, p, b, tok, adm, hdr) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, hdr || {}, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined || m === 'GET' ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const zeros = buf => { let c = 0; for (const b of buf) { if (b === 0) { c += 8; continue; } c += Math.clz32(b) - 24; break; } return c; };
const solve = ch => { for (let i = 0; ; i++) if (zeros(crypto.createHash('sha256').update(ch.salt + ':' + i).digest()) >= ch.bits) return { id: ch.id, nonce: String(i) }; };
const ph = () => '+256' + '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
// a request that solves the puzzle by itself when asked, like the app does
const SAME = { 'sec-fetch-site': 'same-origin' };   // what a real page's request carries; the form time (ft) and the headers lower the work
async function human(m, p, b) { b = Object.assign({ ft: 3000 }, b); let r = await J(m, p, b, null, false, SAME); if (r.s === 428) r = await J(m, p, Object.assign({}, b, { pow: solve(r.j.challenge) }), null, false, SAME); return r; }
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(150); }
  // ---- 1) sign-up needs the puzzle ----
  const phone = ph();
  let r = await J('POST', '/auth/signup', { phone, password: 'secret12' }); eq([r.s, r.j.code], [428, 'HUMAN_CHECK'], 'sign-up without the puzzle is asked for it');
  ok(r.j.challenge && r.j.challenge.id && r.j.challenge.salt && r.j.challenge.bits >= 15 && r.j.challenge.bits <= 20, 'the answer carries a puzzle (id, salt, bits)', r.j);
  const ch = r.j.challenge, pow = solve(ch);
  r = await J('POST', '/auth/signup', { phone, password: 'secret12', pow }); eq(r.s, 200, 'with the puzzle solved the account is made'); ok(r.j.token, 'and the member gets a session');
  r = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12', pow }); eq(r.s, 428, 'the same answer cannot be used a second time');
  r = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12', pow: { id: r.j.challenge.id, nonce: '1' } }); eq(r.s, 428, 'a wrong answer is refused (and a new puzzle is given)');
  r = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12', pow: { id: 'made-up', nonce: '5' } }); eq(r.s, 428, 'a made-up puzzle number is refused');
  r = await J('POST', '/auth/signup', { phone: ph(), password: 'secret12', pow: { id: { $ne: 1 }, nonce: { $gt: 0 } } }); eq(r.s, 428, 'operator tricks in the answer are refused');
  // ---- 2) login: every login is asked for the puzzle too ----
  r = await J('POST', '/auth/login', { phone, password: 'secret12' }); eq([r.s, r.j.code], [428, 'HUMAN_CHECK'], 'a login without the puzzle is asked for it');
  r = await human('POST', '/auth/login', { phone, password: 'wrong' }); eq(r.s, 401, 'with the puzzle solved a wrong password is still refused');
  r = await human('POST', '/auth/login', { phone, password: 'secret12' }); eq(r.s, 200, 'solved, the right password logs in');
  // the 'solve the puzzle' answer must not count as a failed attempt: a busy shared address (school, phone company address) logs many people in
  { let bad = 0; for (let i = 0; i < 70; i++) { const x = await human('POST', '/auth/login', { phone, password: 'secret12' }); if (x.s !== 200) bad++; } eq(bad, 0, 'seventy logins in a row from one address are all let in (the puzzle answer is not counted as a failed attempt)'); }
  // ---- 2b) the puzzle is signed and tied to what it was issued for ----
  { const sp = ph(), sb = { phone: sp, password: 'secret12', ft: 3000 };
    const lg = await J('POST', '/auth/login', { phone, password: 'secret12', ft: 3000 }, null, false, SAME); eq(lg.s, 428, 'a login puzzle is issued');
    const lp = solve(lg.j.challenge);
    let x = await J('POST', '/auth/signup', Object.assign({ pow: lp }, sb), null, false, SAME); eq(x.s, 428, 'a puzzle issued for a login cannot be used to sign up');
    const lg2 = await J('POST', '/auth/login', { phone, password: 'secret12', ft: 3000 }, null, false, SAME), lp2 = solve(lg2.j.challenge);
    x = await J('POST', '/auth/login', { phone: ph(), password: 'secret12', ft: 3000, pow: lp2 }, null, false, SAME); eq(x.s, 428, 'a puzzle issued for one phone number cannot be used for another');
    const su = await J('POST', '/auth/signup', sb, null, false, SAME); eq(su.s, 428, 'a sign-up puzzle is issued');
    const ch2 = su.j.challenge, parts = ch2.id.split('.');
    const bits2 = parts.slice(); bits2[1] = '1'; x = await J('POST', '/auth/signup', Object.assign({ pow: { id: bits2.join('.'), nonce: '1' } }, sb), null, false, SAME); eq(x.s, 428, 'a puzzle whose difficulty was edited is refused');
    const sig2 = parts.slice(); sig2[sig2.length - 1] = 'a'.repeat(32); x = await J('POST', '/auth/signup', Object.assign({ pow: { id: sig2.join('.'), nonce: '1' } }, sb), null, false, SAME); eq(x.s, 428, 'a puzzle with a forged signature is refused');
    const exp2 = parts.slice(); exp2[0] = String(Date.now() + 99999999); x = await J('POST', '/auth/signup', Object.assign({ pow: { id: exp2.join('.'), nonce: '1' } }, sb), null, false, SAME); eq(x.s, 428, 'a puzzle whose expiry was extended is refused');
    x = await J('POST', '/auth/signup', Object.assign({ pow: { id: ch2.id, nonce: '-1' } }, sb), null, false, SAME); eq(x.s, 428, 'a nonce that is not a plain number is refused');
    // a phone on mobile data can change its public address between two requests: the answer still counts (the puzzle is not tied to the address)
    { const lg3 = await J('POST', '/auth/login', { phone, password: 'secret12', ft: 3000 }, null, false, Object.assign({ 'x-forwarded-for': '41.210.1.1' }, SAME)); eq(lg3.s, 428, 'a puzzle is issued to one address');
      const x3 = await J('POST', '/auth/login', { phone, password: 'secret12', ft: 3000, pow: solve(lg3.j.challenge) }, null, false, Object.assign({ 'x-forwarded-for': '102.80.9.9' }, SAME)); eq(x3.s, 200, 'and its answer is accepted from another address (mobile data changes address between requests)'); }
    ok((await J('POST', '/auth/login', { phone: ph(), password: 'x12345678', ft: 3000 }, null, false, SAME)).j.challenge.bits <= 18, 'the first puzzle for a login is small (a slow phone solves it in a few seconds)');
    // hidden field, form time
    const good = solve(ch2);
    x = await J('POST', '/auth/signup', Object.assign({ pow: good, hp: 'http://spam' }, sb), null, false, SAME); eq([x.s, x.j.code], [403, 'HUMAN_REFUSED'], 'a filled hidden field is refused even with a correct puzzle');
    x = await J('POST', '/auth/signup', { phone: sp, password: 'secret12', ft: 120 }, null, false, SAME); eq([x.s, x.j.code], [403, 'HUMAN_REFUSED'], 'a form sent in 0.1 seconds is refused');
    x = await J('POST', '/auth/signup', { phone: sp, password: 'secret12', ft: 'abc' }, null, false, SAME); eq(x.s, 403, 'a made-up form time is refused');
    x = await J('POST', '/auth/signup', { phone: sp, password: 'secret12', ft: 3000 }, null, false, { origin: 'http://evil.example' }); eq(x.s, 403, 'a request that comes from another website is refused');
    x = await J('POST', '/auth/signup', { phone: sp, password: 'secret12', ft: 3000 }, null, false, { 'sec-fetch-site': 'cross-site' }); eq(x.s, 403, 'a cross-site browser request is refused');
    x = await J('POST', '/auth/signup', Object.assign({ pow: good }, sb), null, false, SAME); eq(x.s, 200, 'the honest answer (not used up by the refused tries) still works'); 
    x = await J('POST', '/auth/signup', Object.assign({ pow: good }, { phone: ph(), password: 'secret12', ft: 3000 }), null, false, SAME); eq(x.s, 428, 'and only once');
    // the work grows when the request says less about itself
    const w0 = (await J('POST', '/auth/login', { phone: ph(), password: 'x12345678', ft: 3000 }, null, false, SAME)).j.challenge.bits;
    const w1 = (await J('POST', '/auth/login', { phone: ph(), password: 'x12345678' })).j.challenge.bits;
    ok(w1 >= w0 + 4, 'a request with no form time and no browser headers must do more work', [w0, w1]);
    const w2 = (await J('POST', '/auth/login', { phone: ph(), password: 'x12345678', ft: 3000, wd: 1 }, null, false, SAME)).j.challenge.bits; ok(w2 >= w0 + 3, 'a browser that says it is automated does more work', [w0, w2]);
  }
  // ---- 3) six wrong passwords lock the number for 15 minutes, with the time left shown ----
  const victim = ph(); r = await human('POST', '/auth/signup', { phone: victim, password: 'secret12' }); const vuid = r.j.uid; eq(r.s, 200, 'a second account');
  let last; for (let i = 0; i < 6; i++) last = await human('POST', '/auth/login', { phone: victim, password: 'nope' + i });
  last = await human('POST', '/auth/login', { phone: victim, password: 'secret12' });
  eq([last.s, last.j.code, last.j.scope], [429, 'TOO_MANY_ATTEMPTS', 'phone'], 'after six wrong passwords the number is locked, even for the right password');
  ok(last.j.retryAfterSec > 14 * 60 && last.j.retryAfterSec <= 15 * 60, 'the answer says how long: about 15 minutes', last.j.retryAfterSec); ok(/15 minutes/.test(last.j.message), 'in words too', last.j.message);
  // ---- 4) the owner can let the member in at once ----
  r = await J('POST', '/admin/unlock-login', { userId: vuid }, null, true); eq(r.s, 200, 'the owner can unlock the login');
  r = await human('POST', '/auth/login', { phone: victim, password: 'secret12' }); eq(r.s, 200, 'and the member can log in again straight away');
  r = await J('POST', '/admin/unlock-login', { userId: vuid }); eq(r.s, 401, 'unlocking needs the owner key');
  // ---- 5) in a browser ----
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
    const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + WEB + '/reg', { waitUntil: 'load' }); await p.waitForSelector('#au_r:not(.hide)'); await sleep(700);   // a person needs more than a third of a second to fill a form
    const same = await p.evaluate(() => ['', 'abc', 'x'.repeat(40) + ':123456789'].map(s => window.tdPow.hash(s)));
    eq(same, ['', 'abc', 'x'.repeat(40) + ':123456789'].map(s => crypto.createHash('sha256').update(s).digest('hex')), 'the phone\'s SHA-256 gives the same answers as the server\'s');
    const bp = 'hc' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0') + '@example.com';
    await p.fill('#r_ph', bp); await p.fill('#r_pw', 'secret12'); await p.fill('#r_pw2', 'secret12'); await p.click('.au.reg .go');
    await p.waitForSelector('#hc.show', { timeout: 8000 }); ok(/Checking that you are human/.test(await p.locator('#hc').innerText()), 'the animated shield appears while the phone solves the puzzle');
    await p.screenshot({ path: '/tmp/hc-shield.png' });
    await p.waitForSelector('#hc.ok', { timeout: 30000 }); ok(/verified/i.test(await p.locator('#hc').innerText()), 'it turns green: you are verified');
    await p.waitForSelector('.home', { timeout: 60000 }); ok(true, 'and the member lands on Home');
    ok((await p.locator('#hc').count()) === 0 || !(await p.locator('#hc.show').count()), 'the shield goes away');
    // lock countdown on the Log in button
    const ctx2 = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true }); const q = await ctx2.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await q.waitForSelector('#au_l:not(.hide)'); await sleep(700);
    const tg = '7' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); await human('POST', '/auth/signup', { phone: '+256' + tg, password: 'secret12' });
    for (let i = 0; i < 6; i++) { await q.fill('#l_ph', tg); await q.fill('#l_pw', 'wrongpass' + i); await q.click('.au.log .go'); await q.waitForFunction(() => !document.querySelector('#au_l .go.ld') && !document.querySelector('#hc.show'), null, { timeout: 90000 }); await sleep(250); }
    await q.waitForFunction(() => /Try again in \d+:\d\d/.test((document.querySelector('#au_l .go') || {}).textContent || ''), null, { timeout: 8000 }); ok(true, 'the Log in button shows the time left as a countdown');
    ok(await q.evaluate(() => document.querySelector('#au_l .go').disabled), 'and cannot be pressed meanwhile');
    await q.fill('#l_ph', '7' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')); await sleep(1300); ok(!(await q.evaluate(() => document.querySelector('#au_l .go').disabled)), 'a different number is not held back');
    await q.fill('#l_ph', tg); await sleep(1300); ok(await q.evaluate(() => document.querySelector('#au_l .go').disabled), 'the locked number is');
    await q.reload({ waitUntil: 'load' }); await q.waitForSelector('#au_l:not(.hide)'); await q.fill('#l_ph', tg); await sleep(1500);
    ok(/Try again in/.test(await q.locator('#au_l .go').innerText()), 'the countdown is still there after the page is reloaded');
    ok(errs.length === 0, 'no script errors', errs.slice(0, 2));
  } finally { await browser.close(); }
  console.log('PASS: human check and login lock (' + n + ' checks)'); child.kill('SIGKILL'); web.close(); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server ---\n', out.slice(-1500)); child.kill('SIGKILL'); web.close(); process.exit(1); });
