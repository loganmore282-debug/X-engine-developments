'use strict';
// EMAIL LOGIN on the real server and in a real browser.
//  A) sign-up and login with an email (any capitals, stray spaces), duplicates, bad addresses, wrong / unknown logins answer alike, an old phone login still works
//  B) the email is HIDDEN from other players: ranks, the team list and the live games show only "fa****@g***"; the member's own page and the admin see the real one
//  C) a live server (NODE_ENV=production) refuses a phone-number sign-up
//  D) in a browser: the email box keeps what is typed, a wrong address is told so, Register / Log in work, the Deposit number is NOT filled from the email, My page shows the email
//   node test-matatu-email.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const PORT = 5900 + Math.floor(Math.random() * 40), WEB = PORT + 50, PORT2 = PORT + 100, KEY = 'email-admin-key-123456789', ROOT = __dirname + '/user/';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-em-')), dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-em2-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const kids = [];
const boot = (port, d, env) => { const c = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(port), TAPDUEL_DATA_DIR: d, ADMIN_KEY: KEY, TAPDUEL_FAST: '1', TAPDUEL_BOTCHECK: '0' }, env) }); let o = ''; c.stdout.on('data', x => { o += x; }); c.stderr.on('data', x => { o += x; }); kids.push(c); return { c, out: () => o }; };
const mk = port => async (m, p, b, tok, adm) => { const r = await fetch('http://127.0.0.1:' + port + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined || m === 'GET' ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const up = async port => { for (let i = 0; i < 120; i++) { try { const h = await fetch('http://127.0.0.1:' + port + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); } throw new Error('server did not start'); };
const MASK = /^[a-z0-9]{1,2}\*{4}@[a-z0-9]\*{3}$/;

(async () => {
  const s1 = boot(PORT, dir, { NODE_ENV: 'development' }), J = mk(PORT);
  const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
    if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: PORT, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
    let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
  try {
    await up(PORT);
    await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 1, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 1, pairLimit: 50 }, null, true);

    // ===== A) sign-up and login =====
    const EM = 'secret.person@Example.com';
    let r = await J('POST', '/auth/signup', { email: '  ' + EM + ' ', password: 'secret12' }); eq(r.s, 200, 'an email with capitals and stray spaces signs up'); ok(r.j.token && r.j.uid, 'and gets a session');
    const A = { tok: r.j.token, uid: r.j.uid };
    r = await J('POST', '/register', { referralCode: '' }, A.tok); eq(r.s, 200, 'the member registers');
    r = await J('GET', '/account', undefined, A.tok); eq(r.j.account.phone, 'secret.person@example.com', 'the account holds the email in lower case');
    for (const dg of ['1.mike@example.com', '255ugandan@example.com', '44abc@example.com', '7@example.com']) { r = await J('POST', '/auth/signup', { email: dg, password: 'secret12' }); eq(r.s, 200, 'an email that starts with digits is not mistaken for a phone number from another country: ' + dg); }
    for (const dup of ['SECRET.PERSON@EXAMPLE.COM', ' secret.person@example.com']) { r = await J('POST', '/auth/signup', { email: dup, password: 'secret12' }); eq([r.s, r.j.code], [409, 'PHONE_IN_USE'], 'the same email again (' + dup.trim() + ') is refused'); ok(/email is already registered/i.test(r.j.message), 'in words', r.j.message); }
    for (const bad of ['abc', 'a@b', '@x.com', 'a b@x.com', 'a..b@x.com', '.a@x.com', 'a.@x.com', 'a@x..com', 'a@-x.com', 'a@x.com.', 'x'.repeat(65) + '@x.com', 'a@' + 'x'.repeat(120) + '.com', '', '   ', 'a@x.com;drop', 'a@@x.com', 'a@x', '0771234567', '+256771234567']) {
      r = await J('POST', '/auth/signup', { email: bad, password: 'secret12' }); eq([r.s, r.j.code], [400, 'INVALID_EMAIL'], 'a bad address is refused: ' + JSON.stringify(bad)); }
    for (const odd of [{ $gt: '' }, ['a@x.com'], 12345, true, null]) { r = await J('POST', '/auth/signup', { email: odd, password: 'secret12' }); ok(r.s === 400, 'an email that is not text is refused: ' + JSON.stringify(odd), r.s); }
    r = await J('POST', '/auth/login', { email: 'SECRET.person@example.COM', password: 'secret12' }); eq(r.s, 200, 'login ignores capitals'); eq(r.j.uid, A.uid, 'and finds the same member');
    r = await J('POST', '/auth/login', { email: EM, password: 'secret12', account: true }); ok(r.s === 200 && r.j.account && r.j.account.account && r.j.account.account.phone === 'secret.person@example.com', 'login can hand over the account in the same trip', r.j);
    const wrong = await J('POST', '/auth/login', { email: EM, password: 'nope12345' }), unknown = await J('POST', '/auth/login', { email: 'nobody.here@example.com', password: 'nope12345' });
    eq([wrong.s, wrong.j.code, wrong.j.message], [401, 'INVALID_CREDENTIAL', 'Incorrect email or password.'], 'a wrong password'); eq([unknown.s, unknown.j.code, unknown.j.message], [wrong.s, wrong.j.code, wrong.j.message], 'an unknown email answers exactly the same');
    r = await J('POST', '/auth/login', { email: 'not-an-email', password: 'secret12' }); eq([r.s, r.j.code], [401, 'INVALID_CREDENTIAL'], 'a login that is not an address is just "incorrect"');
    // the old way still works for accounts made with a phone number
    r = await J('POST', '/auth/signup', { phone: '0771234567', password: 'secret12' }); eq(r.s, 200, 'an old phone account can still be made outside a live server'); const OLD = r.j;
    await J('POST', '/register', { referralCode: '' }, OLD.token);
    r = await J('POST', '/auth/login', { phone: '+256771234567', password: 'secret12' }); eq(r.s, 200, 'and still signs in with the phone number'); eq(r.j.uid, OLD.uid, 'to the same member');
    // six wrong tries lock THAT email, not another
    const L = 'lock.me@example.com'; await J('POST', '/auth/signup', { email: L, password: 'secret12' });
    let last; for (let i = 0; i < 6; i++) last = await J('POST', '/auth/login', { email: L, password: 'wrong' + i + 'xxxx' });
    last = await J('POST', '/auth/login', { email: L, password: 'secret12' }); ok(last.s === 429 && last.j.code === 'TOO_MANY_ATTEMPTS', 'six wrong passwords lock that email', last.j);
    r = await J('POST', '/auth/login', { email: EM, password: 'secret12' }); eq(r.s, 200, 'another email is not locked');
    ok(!/lock\.me@example/.test(s1.out()) && !/secret\.person@/.test(s1.out()), 'the server log never carries a whole email');

    // ===== B) the email is hidden from other players =====
    const B = await (async () => { const su = await J('POST', '/auth/signup', { email: 'friend_of.secret@Gmail.com', password: 'secret12' }); const code = (await J('GET', '/account', undefined, A.tok)).j.account.referralCode; const rg = await J('POST', '/register', { referralCode: code }, su.j.token); eq(rg.s, 200, 'B registers with A\'s invitation code'); return { tok: su.j.token, uid: su.j.uid }; })();
    for (const m of [A, B]) { const d = await J('POST', '/admin/deposit', { userId: m.uid, amount: 100000, note: 'test' }, null, true); eq(d.s, 200, 'funded'); }
    const cfg = (await J('GET', '/duel/config', undefined, A.tok)).j;
    const ja = await J('POST', '/duel/join', { tier: 1, v: cfg.v }, A.tok); eq(ja.s, 200, 'A joins'); const jb = await J('POST', '/duel/join', { tier: 1, v: cfg.v }, B.tok); eq(jb.s, 200, 'B joins');
    const sync = (m, seat) => J('POST', '/duel/sync', { seat }, m.tok); let sa = null, sb = null;
    for (let i = 0; i < 100 && !(sa && sb); i++) { const va = await sync(A, ja.j.seat), vb = await sync(B, jb.j.seat); if (va.j && va.j.phase === 'playing') sa = va.j; if (vb.j && vb.j.phase === 'playing') sb = vb.j; await sleep(120); }
    ok(sa && sb, 'the two players are matched');
    for (let i = 0; i < 400; i++) {
      const vs = [await sync(A, ja.j.seat), await sync(B, jb.j.seat)]; if (vs[0].j.phase === 'done' && vs[1].j.phase === 'done') break;
      for (let k = 0; k < 2; k++) { const v = vs[k].j; if (v.phase !== 'playing' || !v.yourTurn) continue; const c = v.g.can; const m = c.cut ? { t: 'cut' } : c.play.length ? { t: 'play', c: c.play[0], suit: c.play[0].startsWith('A') ? 'S' : undefined } : c.draw ? { t: 'draw' } : { t: 'pass' }; await J('POST', '/duel/move', { seat: k === 0 ? ja.j.seat : jb.j.seat, m }, k === 0 ? A.tok : B.tok); }
      await sleep(15);
    }
    const seen = {};
    for (const [who, m] of [['A', A], ['B', B]]) {
      const rk = await J('GET', '/ranks', undefined, m.tok); eq(rk.s, 200, who + ' loads the ranks'); seen['ranks ' + who] = JSON.stringify(rk.j);
      ok(rk.j.rows.length === 2, 'both players are on the ranks', rk.j.rows.length);
      for (const row of rk.j.rows) ok(MASK.test(row.phone), 'a rank row shows the email only as "fa****@g***": ' + row.phone, row.phone);
      const live = await J('GET', '/duel/live', undefined, m.tok); seen['live ' + who] = JSON.stringify(live.j);
      const tm = await J('GET', '/team/members?level=1', undefined, m.tok); seen['team ' + who] = JSON.stringify(tm.j);
      seen['config ' + who] = JSON.stringify((await J('GET', '/duel/config', undefined, m.tok)).j);
    }
    const tmA = (await J('GET', '/team/members?level=1', undefined, A.tok)).j; ok(tmA.rows && tmA.rows.length === 1 || (tmA.members && tmA.members.length === 1) || JSON.stringify(tmA).indexOf('fr****@g***') >= 0, 'A sees B in the team, hidden', tmA);
    for (const [k, v] of Object.entries(seen)) ok(!/secret\.person|friend_of|example\.com|gmail\.com/i.test(v) && !/[a-z0-9]@[a-z0-9]{2}/i.test(v), 'no whole email, no domain in: ' + k, v.slice(0, 200));
    ok(JSON.stringify((await J('GET', '/ranks', undefined, A.tok)).j).indexOf('se****@e***') >= 0, 'A shows as se****@e***');
    const adm = await J('GET', '/admin/users', undefined, null, true); ok(JSON.stringify(adm.j).indexOf('secret.person@example.com') >= 0, 'the admin sees the real email');
    r = await J('GET', '/account', undefined, A.tok); eq(r.j.account.phone, 'secret.person@example.com', 'the member sees their own email');
    // a deposit asks for the mobile money number itself: nothing is taken from the email
    r = await J('POST', '/deposit/marzpay', { amount: 3000, network: 'MTN Mobile Money' }, A.tok); ok(r.s >= 400 && r.s !== 500, 'a deposit with no number typed is turned away (no provider here: 503), never started or crashed', r.s);

    // ===== C) a live server refuses a phone-number sign-up =====
    const s2 = boot(PORT2, dir2, { NODE_ENV: 'production', TAPDUEL_HUMAN_CHECK: '0', TAPDUEL_REFERRAL_OPTIONAL: '1' }), J2 = mk(PORT2); await up(PORT2);
    r = await J2('POST', '/auth/signup', { phone: '0771234567', password: 'secret12' }); eq([r.s, r.j.code], [400, 'INVALID_EMAIL'], 'a live server refuses a phone-number sign-up');
    r = await J2('POST', '/auth/signup', { phone: '+256771234567', password: 'secret12' }); eq(r.s, 400, 'in either shape');
    r = await J2('POST', '/auth/signup', { email: 'live.member@example.com', password: 'secret12' }); eq(r.s, 200, 'and takes an email');
    r = await J2('POST', '/auth/login', { email: 'LIVE.member@example.com', password: 'secret12' }); eq(r.s, 200, 'which logs in');

    // ===== D) in a browser =====
    const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
    try {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage();
      p.on('pageerror', e => errs.push(String(e.message))); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
      await p.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {} });
      await p.goto('http://127.0.0.1:' + WEB + '/reg', { waitUntil: 'load' }); await p.waitForSelector('#au_r:not(.hide)'); await sleep(800);
      eq(await p.evaluate(() => { const i = document.querySelector('#r_ph'); return [i.type, i.placeholder, i.getAttribute('inputmode'), !!document.querySelector('#au_r .pre')]; }), ['email', 'Email address', 'email', false], 'the Register box is an email box, with no +256 in front');
      await p.fill('#r_ph', 'Fa.Cheese+1@Mail.Example.com'); eq(await p.inputValue('#r_ph'), 'Fa.Cheese+1@Mail.Example.com', 'what is typed is kept, not stripped to digits');
      const toastText = async () => (await p.evaluate(() => document.body.innerText));
      await p.fill('#r_ph', '0771234567'); await p.fill('#r_pw', 'secret12'); await p.fill('#r_pw2', 'secret12'); await p.click('.au.reg .go'); await sleep(500);
      ok(/valid email address/i.test(await toastText()), 'a phone number on Register is told it is not an email');
      await p.fill('#r_ph', 'abc@x'); await p.click('.au.reg .go'); await sleep(500); ok(/valid email address/i.test(await toastText()), 'an address with no dot is told so');
      await p.fill('#r_ph', ''); await p.click('.au.reg .go'); await sleep(500); ok(/enter your email address/i.test(await toastText()), 'an empty box asks for the email');
      await p.fill('#r_ph', 'Browser.User@Example.com'); await p.fill('#r_pw', 'secret12'); await p.fill('#r_pw2', 'secret12'); await p.click('.au.reg .go');
      await p.waitForSelector('.home', { timeout: 30000 }); ok(true, 'a good email registers and lands on Home');
      // Deposit: the mobile money number is NOT taken from the email
      await p.evaluate(() => { const b = document.querySelector('.home .dp'); if (b) b.click(); }); await p.waitForSelector('#dp_ph', { timeout: 10000 });
      eq(await p.inputValue('#dp_ph'), '', 'the Deposit number box is empty (nothing from the email)');
      // My page shows the email, inside the screen
      await p.evaluate(() => { const b = document.querySelector('[data-a="back"],.bk,.hd .b'); if (b) b.click(); }); await sleep(400);
      await p.goto('http://127.0.0.1:' + WEB + '/account', { waitUntil: 'load' }).catch(() => {}); await sleep(1500);
      const shown = await p.evaluate(() => { const e = document.querySelector('.mn .ph'); return e ? { t: e.textContent, over: e.scrollWidth > e.clientWidth + 2, inside: e.getBoundingClientRect().right <= innerWidth } : null; });
      ok(shown && /browser\.user@example\.com/.test(shown.t) && shown.inside, 'My page shows the member\'s own email, inside the screen', shown);
      // log out (storage cleared) and log in again with different capitals
      const ctx2 = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }); const q = await ctx2.newPage();
      q.on('pageerror', e => errs.push(String(e.message)));
      await q.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {} });
      await q.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await q.waitForSelector('#l_ph');
      eq(await q.evaluate(() => { const i = document.querySelector('#l_ph'); return [i.type, i.placeholder, !!document.querySelector('#au_l .pre')]; }), ['email', 'Email address', false], 'the Log in box is an email box too');
      await q.fill('#l_ph', 'BROWSER.user@example.com'); await q.fill('#l_pw', 'wrongpass1'); await q.click('#au_l .go'); await sleep(1500);
      ok(/Incorrect email or password/.test(await q.evaluate(() => document.body.innerText)), 'a wrong password says "Incorrect email or password"');
      await q.fill('#l_pw', 'secret12'); await q.click('#au_l .go'); await q.waitForSelector('.home', { timeout: 25000 }); ok(true, 'the right password logs in (capitals do not matter)');
      // an old phone account still signs in on the Log in screen
      const ctx3 = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }); const t = await ctx3.newPage();
      await t.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {} });
      await t.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await t.waitForSelector('#l_ph'); await t.fill('#l_ph', '771234567'); await t.fill('#l_pw', 'secret12'); await t.click('#au_l .go');
      await t.waitForSelector('.home', { timeout: 25000 }); ok(true, 'an account made with a phone number still logs in with it');
      ok(errs.length === 0, 'no script errors in the browser', errs);
    } finally { await browser.close(); }
    console.log('PASS: email login (' + n + ' checks)');
  } finally { try { web.close(); } catch (_) {} kids.forEach(c => { try { c.kill(); } catch (_) {} }); }
})().then(() => process.exit(0), e => { console.error('FAIL', e && e.stack || e); process.exit(1); });
