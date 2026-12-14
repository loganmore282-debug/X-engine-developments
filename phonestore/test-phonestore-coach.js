'use strict';
// PHONE STORE: after a recharge is PAID, 2 seconds later the payment page darkens a little and only the round X stays lit, with a bubble "After deposit, tap here to go
// back and purchase" and an OK (owner's request). OK takes the dark away and leaves the X; a tap on the X goes back to the app (like the Paid button). Nothing shows
// before the 2 seconds, nothing shows for an unpaid or failed payment, and leaving the page cancels it. Luganda when the payment pages are in Luganda.
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('SKIP test-phonestore-coach: playwright is not installed'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-coach-')), API = 5700 + Math.floor(Math.random() * 90), WEB = API + 100, KEY = 'ps-admin-key-123456789012', ROOT = path.join(__dirname, 'user') + path.sep;
const base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(WEB);
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const su = await J('POST', '/auth/signup', { phone: '0771000001', password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token);
  const code = (await J('GET', '/account', undefined, su.j.token)).j.account.referralCode;
  await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountName: 'PHONE STORE LTD', accountNumber: '0770111222' }, null, true);
  await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Airtel', accountName: 'PHONE STORE LTD', accountNumber: '0750111222' }, null, true);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  for (const slot of ['paylogo', 'payhead', 'paymtn']) await J('POST', '/admin/phonestore-image/set', { slot, image: png }, null, true);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:' + WEB + '/?code=' + code, { waitUntil: 'load' });
  await p.fill('#r_ph', '772000002'); await p.fill('#r_pw', 'secret12'); await p.fill('#r_pw2', 'secret12'); await p.fill('#r_ic', code); await p.click('.au.reg .go'); await p.waitForSelector('.home', { timeout: 15000 });
  if (await p.locator('#wel').count()) { await p.waitForSelector('#wel.show'); await p.click('[data-a=welOk]'); await p.waitForSelector('#wel', { state: 'detached', timeout: 3000 }); }
  const fab = () => p.evaluate(() => { const e = document.getElementById('langFab'); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, pos: cs.position, disp: cs.display, z: +cs.zIndex, txt: [...e.querySelectorAll('text')].map(x => x.textContent) }; });
  const appText = () => p.evaluate(() => document.getElementById('app').innerText);
  const payText = id => p.evaluate(id => document.getElementById(id).innerText, id);
  const STOP = /\b(the|your|please|you|and|is|are|to|of|for|with|will|can|not|has|have|this|that|from|enter|select|copy)\b/i;
  const englishLeft = () => p.evaluate(stop => { const re = new RegExp(stop, 'i'), out = [], g = document.getElementById('gpRoot'), w = document.createTreeWalker(g, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const nd = w.currentNode, pe = nd.parentElement; if (!pe || /^(SCRIPT|STYLE|TEXTAREA)$/.test(pe.tagName) || pe.closest('[data-no-i18n]')) continue; const s = nd.nodeValue.trim().replace(/\s+/g, ' '); if (s.split(' ').length >= 3 && re.test(s) && /^[\x20-\x7e]+$/.test(s) && !/xxx/.test(s)) out.push(s); }
    return out; }, STOP.source);
  const openPay = async () => { await p.evaluate(() => { S.stack = []; S.tab = 'home'; go('recharge'); }); await p.waitForSelector('.mrow'); await p.waitForTimeout(400); await p.click('.chip'); await p.click('#rc_go'); await p.waitForSelector('#pcGpPick.show', { timeout: 8000 }); await p.waitForTimeout(700); };
  const coach = () => p.evaluate(() => { const c = document.getElementById('gpCoach'); if (!c) return null; const x = document.querySelector('#pcGpPay .gp-x'), r = x.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, ring = c.querySelector('.cr').getBoundingClientRect(), tip = c.querySelector('.ct').getBoundingClientRect(), top = document.elementFromPoint(cx, cy), far = document.elementFromPoint(40, 400);
    return { on: c.classList.contains('on'), ringHasX: ring.left <= r.left && ring.right >= r.right && ring.top <= r.top && ring.bottom >= r.bottom, tipBelowX: tip.top > r.bottom, tipInScreen: tip.left >= 0 && tip.right <= innerWidth, text: c.querySelector('p').innerText, ok: c.querySelector('.co').innerText, xGetsTheTap: !!top && !!top.closest('.gp-x'), topIs: top ? (top.id || top.className || top.tagName) + '|' + (top.parentElement && (top.parentElement.id || top.parentElement.className)) : null, xr: [Math.round(cx), Math.round(cy)], elsewhereBlocked: !!far && !!far.closest('#gpCoach'), z: +getComputedStyle(c).zIndex, shade: getComputedStyle(c.querySelector('.cr')).boxShadow }; });
  const paid = () => p.evaluate(() => { var o = { auto: true, depositId: 'd1', payerPhone: '0769968158', amount: 20000, network: 'MTN Mobile Money', expiresAt: Date.now() + 900000, label: 'MTN' }; gpOpenPay(o); }).then(() => p.waitForTimeout(1300));
  const pay = () => p.evaluate(() => { gpPaidUi(20000); });
  try {
    // an open, unpaid payment page shows no dark layer, however long it waits
    await openPay(); await paid(); await p.waitForTimeout(2600); ok(!(await coach()), 'an unpaid payment page never shows the dark X tutorial');
    // paid: nothing at first, then after about 2 seconds the page darkens and only the X is lit
    await pay(); await p.waitForTimeout(1500); ok(!(await coach()), 'nothing yet 1.5 seconds after the payment');
    await p.waitForTimeout(1100); const c1 = await coach();
    ok(c1 && c1.on, 'after about 2 seconds the dark tutorial is on', c1);
    ok(c1.ringHasX, 'the lit circle sits right on the round X', c1); ok(c1.shade && /rgba\(0, 0, 0, 0\.6\)/.test(c1.shade), 'the rest of the page is darkened a little (60%)', c1.shade);
    ok(c1.text === 'After deposit, tap here to go back and purchase' && c1.ok === 'OK', 'the bubble says: After deposit, tap here to go back and purchase, with an OK', c1);
    ok(c1.tipBelowX && c1.tipInScreen, 'the bubble is just under the X and inside the screen', c1); ok(c1.xGetsTheTap, 'a tap on the lit X reaches the X', c1); ok(c1.elsewhereBlocked, 'a tap anywhere else is blocked by the dark layer', c1); ok(c1.z >= 860, 'it sits above the language button and the pages', c1);
    await p.screenshot({ path: process.env.SHOT || '/tmp/ps-coach.png' });
    // OK takes the dark away, the page and the X stay
    await p.click('#gpCoach .co'); await p.waitForTimeout(500); ok(!(await coach()), 'OK takes the dark layer away'); ok(await p.evaluate(() => document.body.classList.contains('gp-open') && document.getElementById('pcGpPay').classList.contains('show')), 'the payment page is still there with its X');
    // then the X goes back to the app (the same as the Paid button)
    await p.click('#pcGpPay .gp-x'); await p.waitForTimeout(700); ok(await p.evaluate(() => !document.body.classList.contains('gp-open') && !document.getElementById('pcGpPay').classList.contains('show')), 'a tap on the X goes back to the app'); ok(await p.evaluate(() => !document.getElementById('gpCoach')), 'and no dark layer is left behind');
    // tapping the X straight through the dark layer (without OK) also goes back
    await openPay(); await paid(); await pay(); await p.waitForTimeout(2700); ok(!!(await coach()), 'it shows again on the next paid recharge');
    await p.click('#pcGpPay .gp-x'); await p.waitForTimeout(700); ok(await p.evaluate(() => !document.body.classList.contains('gp-open') && !document.getElementById('gpCoach')), 'the X, tapped straight through the dark layer, goes back and clears it');
    // leaving before the 2 seconds cancels it
    await openPay(); await paid(); await pay(); await p.waitForTimeout(500); await p.evaluate(() => gpFinish()); await p.waitForTimeout(2600); ok(!(await coach()), 'leaving the page within the 2 seconds cancels the tutorial');
    // a small phone, scrolled down: the page goes back to the top so the X is in view and lit
    await openPay(); await paid(); await p.evaluate(() => { document.getElementById('pcGpPay').scrollTop = 300; }); await pay(); await p.waitForTimeout(2700); const c2 = await coach(); ok(c2 && c2.ringHasX && c2.xGetsTheTap, 'with the page scrolled down, the X is brought back into view and lit', c2); await p.evaluate(() => gpLeave(false)); await p.waitForTimeout(300);
    // Luganda when the payment pages are in Luganda
    await openPay(); await p.click('#langFab'); await p.waitForTimeout(600); await paid(); await pay(); await p.waitForTimeout(2700); const c3 = await coach(); ok(c3 && /^Bw'omala okuteeka ssente/.test(c3.text), 'the bubble reads in Luganda when the payment pages are in Luganda', c3); await p.evaluate(() => gpLeave(false)); await p.waitForTimeout(300); await p.evaluate(() => setLang('en'));
    ok(errs.length === 0, 'no script error through all of it', errs);
    console.log('test-phonestore-coach: ' + n + ' checks passed');
  } catch (e) { console.error(e); console.error(out.slice(-500)); process.exitCode = 1; }
  await b.close(); child.kill(); web.close();
})().catch(e => { try { child.kill(); } catch (_) {} try { web.close(); } catch (_) {} console.error(e); console.error(out.slice(-600)); process.exit(1); });
