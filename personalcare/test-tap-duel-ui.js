'use strict';
// MORE WAYS TO PAY on the member pages: the deposit page lists the owner's methods next to the gateway one, a USDT method hides the Payment Number box, Pay opens
// the payment page, the SMS / transaction ID goes in after the first Refresh, and once the owner approves, Refresh turns to Paid. Real server.js (child process) +
// the built app in a phone-sized browser.
//   node test-more-ways-to-pay-ui.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-duelui-')), BACK = 3900 + Math.floor(Math.random() * 40), FRONT = 3950 + Math.floor(Math.random() * 40), KEY = 'duelui-admin-key-123456';
const base = 'http://127.0.0.1:' + BACK;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ok   - ' + m); } else { fail++; console.log('  FAIL - ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' (got ' + JSON.stringify(a) + ')'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(BACK), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_FAST: '1', TAPDUEL_COUNTDOWN_MS: '4000' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.jpg': 'image/jpeg' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) {
    const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return;
  }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  await start(); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  const shot = process.env.SHOTS || '/tmp/pc_duel_';
  try {
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 100000, note: 'test' }, null, true); return su.j; };
    const pa = '0771234567', pb = '0772345678';
    await mk(pa); await mk(pb);
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000, 20000], seconds: [5, 8], feePct: 10, maxTps: 12, needsPurchase: false }, null, true);
    await J('POST', '/admin/wheel/save', { enabled: true, slices: [500, 0, 1000, 200, 2000, 0, 5000, 300, 1500, 10000].map(r => ({ reward: r, weight: 1 })), perLocked: 1, perInvite: 1, perDay: 1 }, null, true);
    const open = async (phone) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
      const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
      await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('#loginPhone', { timeout: 15000 });
      await p.fill('#loginPhone', phone.replace(/^0/, '')); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
      await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 20000 }); await sleep(1500);
      await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} try { dismissNotify(); } catch (e) {} }); await sleep(600);
      if (process.env.DUEL_LANG) { await p.evaluate((l) => setLang(l, {}), process.env.DUEL_LANG); await sleep(500); }
      return p;
    };
    const A = await open(pa), B = await open(pb);
    // the icon: on Home, just above the Lucky Wheel icon
    await A.evaluate(() => { try { showPage('home'); } catch (e) {} }); await sleep(1800);
    const fab = await A.evaluate(() => { const d = document.getElementById('duelFab'), w = document.getElementById('wheelFab'); if (!d || !w) return null; const a = d.getBoundingClientRect(), b = w.getBoundingClientRect(); return { dShown: d.style.display !== 'none', wShown: w.style.display !== 'none', dBottom: a.bottom, wTop: b.top, dRight: a.right, wRight: b.right, dw: a.width }; });
    ok(fab && fab.dShown && fab.wShown && fab.dBottom <= fab.wTop + 1 && fab.wTop - fab.dBottom < 40, 'the Tap Duel icon is on Home, just above the Lucky Wheel icon', fab);
    await A.screenshot({ path: shot + '0_home.png' });
    await A.evaluate(() => document.getElementById('duelFab').click()); await sleep(900);
    ok(await A.evaluate(() => document.getElementById('tdRoot').classList.contains('show') && document.querySelectorAll('.td-stake').length === 3 && document.querySelectorAll('.td-len').length === 2), 'the icon opens the lobby with the owner\'s 3 stakes and 2 lengths');
    ok(!(await A.evaluate(() => document.getElementById('duelFab').offsetParent !== null)), 'the icons step aside while the page is open');
    await A.screenshot({ path: shot + '1_lobby.png' });
    await A.evaluate(() => { tdPickTier(0); tdPickLen(8); }); await sleep(200);
    await A.evaluate(() => tdJoin()); await sleep(1200);
    ok(await A.evaluate(() => _td.phase === 'searching' && !!document.getElementById('tdFindT')), 'Find opponent: the searching screen');
    await A.screenshot({ path: shot + '2_search.png' });
    await B.evaluate(() => { try { showPage('home'); } catch (e) {} }); await sleep(1200);
    await B.evaluate(() => document.getElementById('duelFab').click()); await sleep(900);
    await B.evaluate(() => { tdPickTier(0); tdPickLen(8); }); await sleep(150); await B.evaluate(() => tdJoin());
    // the 3-2-1
    await A.waitForFunction(() => _td.phase === 'countdown', null, { timeout: 8000 }); await sleep(900);
    await A.screenshot({ path: shot + '3_match.png' });
    await A.waitForFunction(() => _td.phase === 'live', null, { timeout: 8000 });
    // tap: A about 11 a second, B about 5 a second, for the whole round
    const tapper = (p, every) => p.evaluate((ms) => new Promise(done => { const pad = document.getElementById('tdPad'), r = pad.getBoundingClientRect(); const t0 = Date.now(); const iv = setInterval(() => { if (Date.now() - t0 > 8300) { clearInterval(iv); return done(_td.taps); } pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2 + (Math.random() - .5) * 90, clientY: r.top + r.height / 2 + (Math.random() - .5) * 90, pointerId: 1 })); }, ms); }), every);
    const ta = tapper(A, 88), tb = tapper(B, 200);
    await sleep(3200); await A.screenshot({ path: shot + '4_battle.png' }); await B.screenshot({ path: shot + '4_battle_b.png' });
    const mid = await A.evaluate(() => ({ my: document.getElementById('tdMyN').textContent, op: document.getElementById('tdOpN').textContent, secs: document.getElementById('tdSecs').textContent }));
    ok(Number(mid.my) > 10 && Number(mid.op) > 5 && Number(mid.my) > Number(mid.op), 'in the round: my count and the other player\'s both run (' + JSON.stringify(mid) + ')');
    await sleep(5400); const [na, nb] = await Promise.all([ta, tb]);
    await A.screenshot({ path: shot + '5_time.png' }).catch(() => {});
    await A.waitForFunction(() => _td.phase === 'done', null, { timeout: 8000 }); await B.waitForFunction(() => _td.phase === 'done', null, { timeout: 8000 }); await sleep(1400);
    const ra = await A.evaluate(() => ({ h: /\bw\b/.test(document.querySelector('.td-res').className) ? 'win' : 'other', amt: document.getElementById('tdAmt').textContent })), rb = await B.evaluate(() => ({ h: /\bl\b/.test(document.querySelector('.td-res').className) ? 'lose' : 'other', amt: document.getElementById('tdAmt').textContent }));
    eq([ra.h, rb.h], ['win', 'lose'], 'the faster tapper won and the slower lost (' + na + ' vs ' + nb + ' taps made)');
    eq([ra.amt, rb.amt], ['+2,250', '-2,500'], 'the winner nets the loser\'s stake less the 10% fee; the loser is down the stake');
    await A.screenshot({ path: shot + '6_win.png' }); await B.screenshot({ path: shot + '6_lose.png' });
    const wa = await A.evaluate(() => STATE.account.walletBalance), wb = await B.evaluate(() => STATE.account.walletBalance);
    ok(wa > wb && (wa - wb) === 4750, 'the wallets shown agree: ' + wa + ' vs ' + wb);
    await A.evaluate(() => tdLobby()); await sleep(600);
    ok(await A.evaluate(() => !!document.querySelector('.td-hist .td-h.w')), 'the lobby lists the win under recent duels'); await A.screenshot({ path: shot + '7_lobby_after.png' });
    // Back from the lobby closes the page
    await A.evaluate(() => history.back()); await sleep(600);
    ok(await A.evaluate(() => !document.getElementById('tdRoot').classList.contains('show')), 'Back closes the page and stays on Home');
    // searching, then Back: the stake is returned
    const before = await A.evaluate(() => STATE.account.walletBalance);
    await A.evaluate(() => document.getElementById('duelFab').click()); await sleep(900); await A.evaluate(() => { tdPickTier(1); tdPickLen(5); }); await A.evaluate(() => tdJoin()); await sleep(1300);
    ok((await A.evaluate(() => _td.phase)) === 'searching', 'searching again'); await A.evaluate(() => history.back()); await sleep(1500);
    eq(await A.evaluate(() => [_td.phase, STATE.account.walletBalance]), ['lobby', before], 'Back while waiting takes the member out of the queue and returns the stake');
    ok(!A.errs.length && !B.errs.length, 'no script errors' + (A.errs[0] || B.errs[0] || ''));
  } finally { try { child.kill('SIGKILL'); } catch (_) {} await browser.close(); front.close(); }
  console.log('\n' + (fail ? 'FAIL' : 'PASS') + ': Tap Duel in the member app (' + pass + ' ok)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
