'use strict';
// MATATU: the phone line and the Quit button, in a real browser against the real server (two phones, one a 390x780 and one a 320x640).
// The phone-side screens are checked with STUBBED views (oppWeak, finished results, /duel/quit answers) so every wording and size can be shown on demand;
// the real server is exercised end to end in test-matatu-linkflow.js. Offline, reconnect and the ring run for real here.
//   node test-matatu-conn.js [pictures-folder]
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-conn-')), API = 5700 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'ui-admin-key-123456789012', ROOT = __dirname + '/user/', SHOTS = process.argv[2] || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_PUSH_FAKE: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
web.on('upgrade', (req, socket, head) => { const up = require('net').connect(API, '127.0.0.1', () => { up.write(req.method + ' ' + req.url.replace(/^\/k7x2/, '') + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); up.write(head); socket.pipe(up); up.pipe(socket); }); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://127.0.0.1:' + API, J = async (m, p, b, tok, adm) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false, turnSecs: 20, maxTimeouts: 3, maxMinutes: 10, maxTurns: 60, cutLimit: 25, searchSecs: 30, pairLimit: 50 }, null, true);
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 50000, note: 'test' }, null, true); return su.j; };
    await mk('+256773000001'); await mk('+256774000002');
    const open = async (ph, vw, vh) => {
      const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const p = await ctx.newPage(); p._ctx = ctx; p._w = vw;
      p.on('pageerror', e => errs.push(String(e.message))); p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
      await p.addInitScript(() => {
        try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {}
        window.__sfx = []; const of = window.fetch; window.fetch = function (u, o) { const r = of.apply(this, arguments); const m = /\/sound\/([a-z_0-9]+)\.mp3/.exec(String(u)); return m ? r.then(x => { const oa = x.arrayBuffer.bind(x); x.arrayBuffer = () => oa().then(ab => { ab.__n = m[1]; return ab; }); return x; }) : r; };
        class AC { constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
          resume() { return Promise.resolve(); }
          decodeAudioData(ab, ok) { const b = { __n: ab.__n, duration: 1, length: 44100, sampleRate: 44100, numberOfChannels: 1 }; if (ok) ok(b); return Promise.resolve(b); }
          createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {} }; }
          createBufferSource() { const o = { buffer: null, connect() {}, stop() {}, start() { window.__sfx.push(o.buffer && o.buffer.__n); } }; return o; } }
        window.AudioContext = AC; window.webkitAudioContext = AC;
      });
      await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' });
      await p.waitForSelector('#l_ph', { timeout: 20000 });
      await p.fill('#l_ph', ph); await p.fill('#l_pw', 'secret12'); await p.click('#au_l .go'); await p.waitForSelector('.home .td-stake', { timeout: 25000 }); return p;
    };
    const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, p._w + '-' + name + '.png') }); };
    const A = await open('773000001', 390, 780), Bp = await open('774000002', 320, 640);
    // stand-ins for the server side that does not exist yet: every view the phone receives says graceMs (a page can lower it); the marker proves the page is never reloaded
    for (const p of [A, Bp]) await p.evaluate(() => {
      window.__marker = 'same page'; window.__grace = 10000; window.__cnAdds = 0; window.__quits = 0;
      const o = tdApply; window.tdApply = function (v, g) { if (v && v.phase === 'playing' && window.__grace) v.graceMs = window.__grace; return o.apply(this, arguments); };
      new MutationObserver(ms => { ms.forEach(m => m.addedNodes.forEach(x => { if (x.id === 'mtConn') window.__cnAdds++; })); }).observe(document.body, { childList: true, subtree: true });
    });
    await A.click('.td-stake >> nth=1'); await A.click('#tdGo'); await A.waitForSelector('.td-find', { timeout: 8000 });
    await Bp.click('.td-stake >> nth=1'); await Bp.click('#tdGo');
    await A.waitForSelector('#mtTable', { timeout: 10000 }); await Bp.waitForSelector('#mtTable', { timeout: 10000 }); await sleep(1500);
    const stash = async (p) => p.evaluate(() => { document.querySelectorAll('.td-toast').forEach(t => t.classList.remove('show')); });

    // ---------- the table has a Quit button and nothing else changed ----------
    for (const p of [A, Bp]) {
      const q = await p.locator('#mtQuit').boundingBox(), vis = await p.locator('#mtQuit').isVisible();
      ok(vis && /Quit/.test(await p.locator('#mtQuit').innerText()), 'the Quit button is on the live table (' + p._w + ')');
      ok(q.x >= 0 && q.y >= 0 && q.x + q.width <= p._w && q.height >= 44 && q.width >= 44, 'Quit is inside the screen and at least 44 x 44', q);
      const hit = await p.evaluate(() => { const r = document.getElementById('mtQuit').getBoundingClientRect(), x = r.left + r.width / 2, ys = [r.top + 2, r.top + r.height / 2, r.bottom - 2]; return ys.map(y => { const e = document.elementFromPoint(x, y); return !!e && (e.id === 'mtQuit' || !!e.closest('#mtQuit')) ? true : (e ? e.tagName + '.' + e.className + '#' + e.id : 'null') + ' @' + Math.round(y) + ' btn ' + Math.round(r.top) + '-' + Math.round(r.bottom); }); });
      eq(hit, [true, true, true], 'the Quit touch area is 44 px high (top edge, centre, bottom edge all hit it) on ' + p._w);
      ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'no sideways scroll at ' + p._w);
    }
    await shot(A, '01-table-with-quit'); await shot(Bp, '01-table-with-quit');

    // ---------- a glitch shorter than 2.5 s never shows the screen ----------
    await A._ctx.setOffline(true); await sleep(1000); await A._ctx.setOffline(false); await sleep(3500);
    eq(await A.evaluate(() => window.__cnAdds), 0, 'a 1 s dropout shows nothing (no flash)');
    ok(await A.evaluate(() => !document.getElementById('mtConn')), 'no connection screen after the glitch');

    // ---------- offline for real: the screen comes up after about 2.5 s, the ring runs, Quit stays tappable ----------
    console.log('info: WebSocket carrying the game on phone A before the dropout: ' + await A.evaluate(() => !!(_td.ws && _td.ws.ready)));
    const t0 = Date.now(); await A._ctx.setOffline(true);
    await A.waitForSelector('#mtConn.on', { timeout: 6000 }); const tShow = Date.now() - t0;
    ok(tShow >= 1800 && tShow <= 4600, 'the connection screen appears about 2.5 s after the line goes (' + tShow + ' ms)');
    // owner (Dec 2026): NO background, NO countdown ring or seconds; the words "Internet connection down" blink 10 times across the limit
    const c0 = await A.evaluate(() => { const e = document.getElementById('mtConn'), h = e.querySelector('h3'), cs = getComputedStyle(e), hs = getComputedStyle(h); return { ring: !!e.querySelector('.mt-cn-ring') || !!document.getElementById('mtCnSecs'), bg: cs.backgroundColor, pe: cs.pointerEvents, title: h.textContent, iter: hs.animationIterationCount, dur: hs.animationDuration, anim: hs.animationName, digits: /\d/.test(e.innerText) }; });
    ok(!c0.ring && !c0.digits, 'no countdown ring and no seconds are shown', c0);
    ok(c0.bg === 'rgba(0, 0, 0, 0)' && c0.pe === 'none', 'the screen has no background and lets touches through (the table stays visible)', c0);
    eq([c0.title, c0.iter, c0.anim], ['Internet connection down', '10', 'mtCnBlink'], 'the words blink 10 times'); ok(c0.dur === '1s', 'one blink a second across the 10 s limit', c0.dur);
    const cn = await A.evaluate(() => { const e = document.getElementById('mtConn'); return { role: e.getAttribute('role'), live: e.getAttribute('aria-live'), text: e.innerText, sign: getComputedStyle(e.querySelector('.mt-cn-sign')).animationName, arc: getComputedStyle(e.querySelector('.a1')).animationName, sw: document.documentElement.scrollWidth, iw: innerWidth }; });
    eq([cn.role, cn.live], ['alert', 'assertive'], 'the screen is a role=alert live region');
    ok(/Internet connection down/.test(cn.text) && !/seconds|longer than/.test(cn.text), 'title only, no promise of seconds', cn.text);
    eq([cn.sign, cn.arc], ['mtCnPulse', 'mtCnArc'], 'the sign pulses and the arcs search');
    ok(cn.sw <= cn.iw, 'no sideways scroll under the screen');
    const z = await A.evaluate(() => { const c = document.getElementById('mtConn'), q = document.getElementById('mtQuit'), r = q.getBoundingClientRect(), mid = document.elementFromPoint(195, 600), hand = document.elementFromPoint(150, 560);
      return { quitOnTop: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('#mtQuit') !== null, midIsScreen: !!(mid && mid.closest('#mtConn')), handIsScreen: !!(hand && hand.closest('#mtConn')) }; });
    eq(z, { quitOnTop: true, midIsScreen: false, handIsScreen: false }, 'Quit stays usable and the table and the hand are visible and reachable under the screen');
    await sleep(500); await shot(A, '02-connection-lost');
    console.log('info: WebSocket state while offline: ' + await A.evaluate(() => _td.ws ? ('present ready=' + _td.ws.ready) : 'dropped') + '; connection screen showed after ' + tShow + ' ms');
    // Quit works while the line is down: the sheet opens above the screen; Leave fails politely (no line) and the sheet stays; Stay closes it
    await A.click('#mtQuit'); await A.waitForSelector('#mtQuitSheet.on');
    await A.route('**/duel/quit', r => r.abort());
    await A.click('#mtQleave'); await A.waitForFunction(() => /No connection/.test(document.getElementById('mtQerr').textContent), null, { timeout: 5000 });
    ok(await A.evaluate(() => !document.getElementById('mtQleave').disabled), 'Leave is usable again after a failed try (nothing was sent twice)');
    await shot(A, '03-quit-while-offline');
    await A.unroute('**/duel/quit'); await A.click('#mtQstay'); await sleep(350);
    ok(await A.evaluate(() => !document.getElementById('mtQuitSheet')), 'Stay closes the sheet');
    ok(await A.evaluate(() => _td.phase === 'playing'), 'still in the game');
    // the line is back: the screen goes by itself, no reload, the game carries on
    const tb = Date.now(); await A._ctx.setOffline(false);
    await A.waitForFunction(() => !document.getElementById('mtConn'), null, { timeout: 5000 }); const tGone = Date.now() - tb;
    ok(tGone < 3500, 'the screen goes by itself soon after the line returns (' + tGone + ' ms)');
    eq(await A.evaluate(() => [window.__marker, _td.phase, !!document.getElementById('mtTable'), window.__cnAdds]), ['same page', 'playing', true, 1], 'no reload; the table is still there; the screen came up exactly once');
    await sleep(2800);
    eq(await A.evaluate(() => window.__cnAdds), 1, 'no flicker loop after the line returns');

    // ---------- the ring runs out: the phone does not claim a result, it says it is still trying ----------
    await A.evaluate(() => { window.__grace = 3000; }); await sleep(900);
    await A.emulateMedia({ reducedMotion: 'reduce' });
    await A._ctx.setOffline(true); await A.waitForSelector('#mtConn.on', { timeout: 6000 });
    await A.waitForFunction(() => /Still trying to reach the server/.test(document.getElementById('mtCnHint').textContent), null, { timeout: 8000 });
    const rm = await A.evaluate(() => { const e = document.getElementById('mtConn'); return { sign: getComputedStyle(e.querySelector('.mt-cn-sign')).animationName, arc: getComputedStyle(e.querySelector('.a2')).animationName, halo: getComputedStyle(e.querySelector('.halo')).animationName, text: e.innerText, phase: _td.phase, p: +e.style.getPropertyValue('--p') }; });
    eq([rm.sign, rm.arc, rm.halo], ['none', 'none', 'none'], 'reduced motion: the sign does not pulse or search');
    ok(rm.p === 0 && /\.\.\./.test(rm.text) && rm.phase === 'playing', 'at zero it says it is still trying and shows no result', rm);
    await shot(A, '04-ring-empty-reduced-motion');
    await A._ctx.setOffline(false); await A.waitForFunction(() => !document.getElementById('mtConn'), null, { timeout: 5000 });
    await A.emulateMedia({ reducedMotion: 'no-preference' }); await A.evaluate(() => { window.__grace = 10000; });

    // ---------- the small phone: 320 x 640 ----------
    await sleep(1200); await Bp._ctx.setOffline(true); await Bp.waitForSelector('#mtConn.on', { timeout: 6000 }); await sleep(800);
    const sm = await Bp.evaluate(() => { const rs = ['#mtConn h3', '#mtConn .mt-cn-sign', '#mtQuit'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [s, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; }); return { rs, sw: document.documentElement.scrollWidth, iw: innerWidth, ih: innerHeight, conn: (() => { const c = document.getElementById('mtConn'); return [c.scrollHeight, c.clientHeight]; })() }; });
    ok(sm.rs.every(r => r[1] >= 0 && r[3] <= 320 && r[2] >= 0 && r[4] <= 640), 'every part of the connection screen fits a 320x640 phone', sm.rs);
    ok(sm.sw <= sm.iw && sm.conn[0] <= sm.conn[1] + 1, 'no scrolling needed at 320 x 640', sm);
    const qrC = await Bp.evaluate(() => { const q = document.getElementById('mtQuit').getBoundingClientRect(), s = document.querySelector('#mtConn .mt-cn-sign').getBoundingClientRect(); return q.bottom <= s.top || q.right <= s.left || q.left >= s.right; });
    ok(qrC, 'Quit does not sit on the sign at 320 x 640');
    await shot(Bp, '02-connection-lost');
    await Bp._ctx.setOffline(false); await Bp.waitForFunction(() => !document.getElementById('mtConn'), null, { timeout: 5000 });

    // a server that does not send graceMs: the screen still shows, but promises nothing (no limit, no ring). Built straight from the page's own
    // function so the real server's live views (which carry graceMs) cannot undo the setting mid-test.
    const ng = await Bp.evaluate(() => {
      const keep = [_cn.hasGrace, _cn.grace]; _cn.hasGrace = false; _cn.grace = 0;
      if (_cn.el) { _cn.el.remove(); _cn.el = null; }
      connShow(); const el = document.getElementById('mtConn'), out = { t: el.innerText, ring: !!el.querySelector('.mt-cn-ring') };
      el.classList.add('on'); out.keep = keep; return out;
    });
    ok(/Internet connection down/.test(ng.t) && !/lose the game/.test(ng.t) && !ng.ring, 'without graceMs from the server the screen makes no promise about a limit', ng);
    await shot(Bp, '03-connection-lost-no-limit');
    await Bp.evaluate(k => { const el = document.getElementById('mtConn'); if (el) el.remove(); _cn.el = null; delete tdEl('tdRoot').dataset.conn; _cn.hasGrace = k[0]; _cn.grace = k[1]; }, ng.keep);
    await Bp.evaluate(() => { window.__grace = 10000; }); await sleep(900);

    // ---------- the other player's line (stubbed oppWeak) ----------
    const stub = (p, patch) => p.evaluate(patch => { window.__sn = (window.__sn || 0) + 1; const v = Object.assign({}, _td.view, patch, { serverNow: Date.now() + 1e8 + window.__sn }); tdApply(v, Date.now()); }, patch);
    for (const p of [A, Bp]) {
      await stub(p, { oppWeak: true }); await sleep(450);
      const w = await p.evaluate(() => { const e = document.getElementById('mtWeak'), r = e.getBoundingClientRect(), tag = _td.view.opp.tag; return { on: e.classList.contains('on'), text: e.innerText, tag, pe: getComputedStyle(e).pointerEvents, vis: getComputedStyle(e).visibility, l: r.left, r: r.right, h: r.height, handHit: !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) && !document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('#mtWeak') }; });
      ok(w.on && w.vis === 'visible' && w.text.trim() === 'Waiting for ' + w.tag + '\'s connection...', 'the banner names the other player (' + p._w + ')', w);
      ok(w.pe === 'none' && w.handHit && w.l >= 0 && w.r <= p._w, 'the banner never blocks a tap and fits the screen', w);
      await stash(p); await shot(p, '05-opponent-weak');
      await stub(p, { oppWeak: false }); await sleep(450);
      eq(await p.evaluate(() => [document.getElementById('mtWeak').classList.contains('on'), document.getElementById('mtWeakT').textContent, getComputedStyle(document.getElementById('mtWeak')).visibility]), [false, '', 'hidden'], 'the banner clears when oppWeak is false (' + p._w + ')');
    }

    // the leave sheet on the small phone
    await Bp.click('#mtQuit'); await Bp.waitForSelector('#mtQuitSheet.on'); await sleep(350);
    const sb = await Bp.evaluate(() => { const r = document.querySelector('#mtQuitSheet .mt-sheet-c').getBoundingClientRect(), b = [...document.querySelectorAll('#mtQuitSheet button')].map(x => { const q = x.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.right), Math.round(q.height)]; }); return { r: [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)], b, ih: innerHeight }; });
    ok(sb.r[0] >= 0 && sb.r[1] <= 320 && sb.r[3] <= sb.ih + 1 && sb.b.every(x => x[0] >= 0 && x[1] <= 320 && x[2] >= 44), 'the leave sheet fits 320 x 640 and its buttons are at least 44 px high', sb);
    await shot(Bp, '06-quit-sheet'); await Bp.click('#mtQstay'); await sleep(350);
    // ---------- Quit: the sheet, Stay, the Back button, a double tap on Leave ----------
    const finished = async (p, over) => p.evaluate(over => { const v = JSON.parse(JSON.stringify(_td.view)); return Object.assign(v, { phase: 'done', duelId: v.duelId, myTotal: 31, oppTotal: 12, myCards: 5, oppCards: 3, net: -5000, walletBalance: 40000, serverNow: Date.now() + 2e8 + (window.__sn = (window.__sn || 0) + 1) }, over); }, over);
    await A.click('#mtQuit'); await A.waitForSelector('#mtQuitSheet.on'); await sleep(350);
    const qs = await A.locator('#mtQuitSheet').innerText();
    ok(/Leave the game\?/.test(qs) && /You lose your entry fee and the other player takes the pot\./.test(qs) && /Stay/.test(qs) && /Leave/.test(qs), 'the leave sheet says what is lost', qs);
    await shot(A, '06-quit-sheet');
    let quitCalls = 0; await A.route('**/duel/quit', async r => { quitCalls++; await sleep(500); r.fulfill({ json: await finished(A, { status: 'success', result: 'lose', why: 'quit' }) }); });
    await A.click('#mtQstay'); await sleep(350);
    eq([await A.evaluate(() => !!document.getElementById('mtQuitSheet')), quitCalls, await A.evaluate(() => _td.phase)], [false, 0, 'playing'], 'Stay sends nothing and the game goes on');
    // the Back button during a live game opens the same sheet; Back again with the sheet open means Stay
    await A.goBack(); await A.waitForSelector('#mtQuitSheet.on', { timeout: 3000 });
    ok(await A.evaluate(() => _td.open && _td.phase === 'playing' && !!document.getElementById('mtTable')), 'Back did not leave the game, it asked');
    await A.goBack(); await sleep(450);
    eq([await A.evaluate(() => !!document.getElementById('mtQuitSheet')), await A.evaluate(() => _td.open)], [false, true], 'Back with the sheet open = Stay');
    await A.goBack(); await A.waitForSelector('#mtQuitSheet.on', { timeout: 3000 });
    // a double tap on Leave sends one request
    await A.evaluate(() => { const b = document.getElementById('mtQleave'); b.click(); b.click(); });
    await A.waitForSelector('.td-res', { timeout: 6000 }); await sleep(900);
    eq(quitCalls, 1, 'a double tap on Leave sends Quit once');
    const rl = await A.evaluate(() => ({ t: document.querySelector('.td-res h2').innerText, sub: document.querySelector('.td-res > p').innerText, why: (document.querySelector('.mt-why') || {}).innerText, cls: document.querySelector('.td-res').className, trophy: !!document.querySelector('.mt-trophy'), canv: document.querySelectorAll('body > canvas').length, sfx: window.__sfx.filter(x => x === 'mt_win').length, sheet: !!document.getElementById('mtQuitSheet'), quitVis: getComputedStyle(document.getElementById('mtQuit')).display }));
    eq([rl.t, rl.sub], ['You lost', 'You left the game.'], 'lose + quit: wording');
    ok(!rl.trophy && rl.canv === 0 && rl.sfx === 0 && !rl.sheet && rl.quitVis === 'none', 'the quitter sees no trophy, confetti or cheer, and no Quit button on the result', rl);
    await A.unroute('**/duel/quit'); await shot(A, '07-result-lose-quit');

    // ---------- the result wordings for every case (a finished view pushed to this phone) ----------
    const cases = [
      ['win-disconnected', { result: 'win', why: 'disconnected', net: 5000 }, 'You won!', 'Player disconnected.', true],
      ['lose-disconnected', { result: 'lose', why: 'disconnected', net: -5000 }, 'You lost', 'You were disconnected for more than 10 seconds.', false],
      ['win-quit', { result: 'win', why: 'quit', net: 5000 }, 'You won!', 'The other player left the game.', true],
      ['lose-quit', { result: 'lose', why: 'quit', net: -5000 }, 'You lost', 'You left the game.', false],
      ['abandoned', { result: 'draw', why: 'abandoned', net: 0 }, 'Game cancelled', 'Both phones lost connection. Both entry fees are back in your wallets.', false]
    ];
    for (const p of [A, Bp]) {
      let i = 0;
      for (const [name, over, title, line, winner] of cases) {
        if (p === Bp && !['win-disconnected', 'abandoned'].includes(name)) continue;
        i++; await p.evaluate(() => { try { if (window._mtShow) window._mtShow.stop(); } catch (e) {} window.__sfx.length = 0; });
        const v = await finished(p, Object.assign({ duelId: 'stub-' + name + p._w, graceMs: 10000 }, over)); await p.evaluate(v => { tdApply(v, Date.now()); }, v); await sleep(1000);
        const r = await p.evaluate(() => ({ t: document.querySelector('.td-res h2').innerText, sub: document.querySelector('.td-res > p').innerText, why: (document.querySelector('.mt-why') || {}).innerText || '', trophy: !!document.querySelector('.mt-trophy'), canv: document.querySelectorAll('body > canvas').length, win: window.__sfx.filter(x => x === 'mt_win').length, amt: document.getElementById('tdAmt').innerText, medal: !!document.querySelector('.td-medal svg') }));
        eq([r.t, r.sub], [title, line], name + ': title and line (' + p._w + ')');
        if (winner) ok(r.trophy && r.canv === 1 && r.win === 1, name + ': the winner gets the trophy, confetti and cheer', r); else ok(!r.trophy && r.canv === 0 && r.win === 0, name + ': no trophy, confetti or cheer', r);
        if (name === 'abandoned') ok(r.amt === '0' && r.why === '', 'abandoned: nothing won or lost, no extra reason line', r);
        if (name.startsWith('win-')) ok(/whole pot is in your wallet/.test(r.why), name + ': pot line', r); if (name.startsWith('lose-')) ok(/pot went to the other player/.test(r.why), name + ': pot line', r);
        await shot(p, '08-result-' + name);
      }
    }
    // the lists: Home > My Games and Account > Game history read sensibly for the new reasons
    await A.evaluate(async () => { try { if (window._mtShow) window._mtShow.stop(); } catch (e) {} await tdLobby(); });
    const hist = [
      { result: 'win', why: 'disconnected', net: 5000, tag: 'Player 1111', myTotal: 3, oppTotal: 20 }, { result: 'lose', why: 'disconnected', net: -5000, tag: 'Player 2222', myTotal: 9, oppTotal: 4 },
      { result: 'win', why: 'quit', net: 5000, tag: 'Player 3333', myTotal: 3, oppTotal: 20 }, { result: 'lose', why: 'quit', net: -5000, tag: 'Player 4444', myTotal: 9, oppTotal: 4 },
      { result: 'draw', why: 'abandoned', net: 0, tag: 'Player 5555', myTotal: 9, oppTotal: 4 }, { result: 'win', why: 'emptied', net: 5000, tag: 'Player 6666', myTotal: 0, oppTotal: 17 }];
    const lob = await A.evaluate(h => { _td.cfg.history = h; _td.homeTab = 'my'; tdRenderLobby(tdEl('tdLobbyBox')); const a = document.getElementById('tdHomeList').innerText; return { a }; }, hist);
    await sleep(300); await A.evaluate(() => { document.getElementById('tdHomeList').scrollIntoView({ block: 'start' }); }); await sleep(300); await shot(A, '09-history-lobby');
    lob.b = await A.evaluate(() => { window.loadDuelConfig = async () => _td.cfg; go('duels'); return document.querySelector('.pg').innerText; });
    for (const [k, txt] of [['a', lob.a], ['b', lob.b]]) {
      ok(/Other player disconnected/.test(txt) && /You were disconnected/.test(txt) && /Other player left the game/.test(txt) && /You left the game/.test(txt) && /Cancelled - both phones lost connection/.test(txt) && /Card total 0 to 17/.test(txt), 'history rows read sensibly (' + (k === 'a' ? 'Home > My Games' : 'Account > Game history') + ')', txt);
    }
    await sleep(900); await shot(A, '09-history-page');
    eq(errs.filter(e => !/WebSocket|net::|Failed to fetch/i.test(e)), [], 'no script errors on either phone');
    console.log(`all ${n} checks pass`);
  } catch (e) { console.error('FAIL', e.message); console.error(errs.slice(0, 6)); console.error(out.split('\n').slice(-14).join('\n')); process.exitCode = 1; }
  await browser.close(); child.kill(); web.close(); setTimeout(() => process.exit(process.exitCode || 0), 300);
})();
