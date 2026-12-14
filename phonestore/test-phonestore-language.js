'use strict';
// PHONE STORE member app, language for the PAYMENT PAGES ONLY (owner: "Luganda is only for the payment page, starting with selecting network, then the final page"):
// the floating EN / LU button exists only while those two pages are open (tap switches the language, drag moves it and it settles against a side, the place is remembered),
// Luganda shows on both pages and their notices with no English sentence left, the rest of the app stays English even in Luganda mode, switching back restores the English
// word for word, and the payment-page logo size and curve (measured on the owner's 720 px pictures: page 1 94 x 94 with a 15 radius, page 2 75 x 75 with a 15 radius,
// in design pixels, so they scale with the phone).
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('SKIP test-phonestore-language: playwright is not installed'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-lg-')), API = 5700 + Math.floor(Math.random() * 90), WEB = API + 100, KEY = 'ps-admin-key-123456789012', ROOT = path.join(__dirname, 'user') + path.sep;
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
  const closePay = async () => { await p.evaluate(() => { gpLeave(true); }); await p.waitForTimeout(450); };
  const english = await appText(); ok(/Task Center/.test(english), 'the app starts in English');
  /* ---- the button exists only on the payment pages */
  { const f = await fab(); ok(f && f.disp === 'none', 'on Home there is no language button', f);
    for (const nm of ['product', 'team', 'mine', 'withdraw', 'recharge', 'checkin']) { await p.evaluate(nm => { S.stack = []; S.tab = 'home'; go(nm); }, nm); await p.waitForTimeout(250); ok((await fab()).disp === 'none', 'and none on the ' + nm + ' page'); }
    await openPay(); const g = await fab(); ok(g.disp === 'block' && g.pos === 'fixed', 'it floats on the first payment page (select network)', g);
    ok(Math.abs(g.w - 390 / 720 * 112) < 1.5 && Math.abs(g.h - g.w) < 1, 'it is 112 design pixels across (a round button that scales with the phone)', g.w);
    ok(g.vw - g.r < 14 && g.vw - g.r >= 0, 'it sits against the right side of the screen, not in the page', g); ok(g.t > 40 && g.b < g.vh - 40, 'and inside the screen vertically', g);
    ok(JSON.stringify(g.txt) === JSON.stringify(['LU', 'EN']), 'English is in front (blue), Luganda behind (grey): EN in front, LU drawn behind', g.txt); ok(g.z > 421 && g.z < 900, 'it is above the payment pages but below the dialogs', g.z); }
  /* ---- tap: Luganda on the payment page */
  const pickEn = await payText('pcGpPick');
  await p.click('#langFab'); await p.waitForTimeout(600);
  ok(await p.evaluate(() => LANG === 'lg' && document.documentElement.lang === 'lg' && localStorage.getItem('ps_lang') === 'lg'), 'one tap switches to Luganda (and remembers it)');
  { const t = await payText('pcGpPick'); ok(/Londa engeri y'okusasula/.test(t) && !/Select Payment Method|Payment Amount/.test(t), 'page 1 reads in Luganda', t.slice(0, 200)); ok(JSON.stringify((await fab()).txt) === JSON.stringify(['EN', 'LU']), 'the button now shows LU in front and EN behind');
    const left = await englishLeft(); ok(!left.length, 'no English sentence is left on page 1', left); }
  /* the rest of the app stays English even now */
  { await closePay(); const h = await p.evaluate(() => { S.stack = []; S.tab = 'home'; tab('home'); return 1; }); await p.waitForTimeout(600); const t = await appText(); ok(/Task Center/.test(t) && !/Ekifo/.test(t), 'Home is still English while the language is Luganda', t.slice(0, 120));
    for (const nm of ['product', 'team', 'mine', 'withdraw', 'checkin', 'bankList', 'redeem']) { await p.evaluate(nm => { S.stack = []; S.tab = 'home'; go(nm); }, nm); await p.waitForTimeout(350); const tt = await appText(); ok(/[A-Za-z]{4,}/.test(tt) && !/Ekifo|Ssente|Ebiwandiiko|Kopp|Londa|Wandiika/.test(tt), nm + ' is English too', tt.slice(0, 80)); }
    await p.evaluate(() => toast('Copy failed')); await p.waitForTimeout(300); ok(/Copy failed/.test(await p.locator('.toast').last().textContent()), 'and a notice outside the payment pages stays English'); }
  /* ---- both payment pages in Luganda; the pages open straight in Luganda next time */
  await openPay(); ok(/Londa engeri y'okusasula/.test(await payText('pcGpPick')), 'the next time page 1 opens it is already in Luganda');
  await p.click('[data-a=gpConfirm]'); await p.waitForTimeout(500); { const tt = await p.locator('#gpToast').textContent(); ok(/Sooka olonde engeri y'okusasula/.test(tt) && !/Please select/.test(tt), 'a notice on it is Luganda', tt); }
  { const l1 = await p.evaluate(() => { const e = document.getElementById('gpLogo1'), r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { w: r.width, h: r.height, rad: parseFloat(cs.borderTopLeftRadius), top: r.top - e.closest('.gp-card1').getBoundingClientRect().top }; });
    const u = 390 / 720; ok(Math.abs(l1.w - 94 * u) < 1 && Math.abs(l1.h - 94 * u) < 1, 'page 1 logo is 94 design pixels square', l1); ok(Math.abs(l1.rad - 15 * u) < 0.6, 'with a 15 design pixel curve on every corner', l1); ok(Math.abs(l1.top - 56 * u) < 1.5, 'and sits 56 design pixels below the top of the white card', l1);
    await p.click('.gp-m[data-name=MTN]'); await p.fill('#gpPhone', '0769968158'); await p.click('[data-a=gpConfirm]'); await p.waitForSelector('#pcGpPay.show', { timeout: 8000 }); await p.waitForTimeout(1100);
    ok((await fab()).disp === 'block', 'the button is still there on the final page');
    const l2 = await p.evaluate(() => { const e = document.getElementById('gpLogo2'), r = e.getBoundingClientRect(), cs = getComputedStyle(e), h = e.closest('.gp-head').getBoundingClientRect(); return { w: r.width, h: r.height, rad: parseFloat(cs.borderTopLeftRadius), left: r.left - h.left, top: r.top - h.top }; });
    ok(Math.abs(l2.w - 75 * u) < 1 && Math.abs(l2.h - 75 * u) < 1, 'page 2 logo is 75 design pixels square', l2); ok(Math.abs(l2.rad - 15 * u) < 0.6, 'with the same 15 design pixel curve', l2); ok(Math.abs(l2.left - 42 * u) < 1.5 && Math.abs(l2.top - 24 * u) < 1.5, 'placed 42 from the left and 24 from the top of the header, level with the ribbon', l2);
    const t2 = await payText('pcGpPay'); ok(/Koppa akawunti eno/.test(t2) && /Ekijjukizo ky'okusasula/.test(t2) && !/Copy this|Total:|Account Name/.test(t2), 'the final page reads in Luganda', t2.slice(0, 200));
    const left = await englishLeft(); ok(!left.length, 'no English sentence is left on the final page', left);
    await p.click('#gpRefresh'); await p.waitForTimeout(900); ok(!(await englishLeft()).length, 'nor after Refresh');
    await closePay();
    await p.evaluate(() => { var o = { auto: true, depositId: 'd1', payerPhone: '0769968158', amount: 20000, network: 'MTN Mobile Money', expiresAt: Date.now() + 900000, label: 'MTN' }; gpOpenPay(o); }); await p.waitForTimeout(1300);
    const ta = await payText('pcGpPay'); ok(/Kakasa okusasula ku ssimu yo/.test(ta), 'the "Approve payment on your phone" page reads in Luganda', ta.slice(0, 160)); const la = await englishLeft(); ok(!la.length, 'with no English sentence left', la); await closePay(); }
  /* the logo scales with the phone: a 360 px wide phone gets a smaller logo than a 390 one, and a tablet stops at the 540 px column */
  for (const [w, uw] of [[360, 360], [700, 540]]) { const c2 = await b.newContext({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true }), q = await c2.newPage(); await q.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' });
    const px = await q.evaluate(() => { const e = document.createElement('div'); e.style.cssText = 'width:calc(var(--u)*94)'; document.body.appendChild(e); const x = e.getBoundingClientRect().width; e.remove(); return x; }); ok(Math.abs(px - 94 * uw / 720) < 0.6, 'at ' + w + ' px wide the 94 unit logo is ' + (94 * uw / 720).toFixed(1) + ' px', px); await c2.close(); }
  /* ---- back to English: word for word as it was */
  await openPay(); await p.click('#langFab'); await p.waitForTimeout(600); ok(await p.evaluate(() => LANG === 'en' && document.documentElement.lang === 'en'), 'a second tap switches back to English');
  { const back = await payText('pcGpPick'); ok(/Select Payment Method|Payment Amount/.test(back) && !/Londa/.test(back), 'page 1 reads in English again', back.slice(0, 160)); ok(back.replace(/\s+/g, ' ') === pickEn.replace(/\s+/g, ' '), 'and it is the very same text as before the first switch', JSON.stringify([back.replace(/\s+/g, ' '), pickEn.replace(/\s+/g, ' ')])); }
  /* ---- drag: it follows the finger and settles against a side */
  { const f0 = await fab(); const cx = f0.l + f0.w / 2, cy = f0.t + f0.h / 2;
    await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx - 60, cy + 40, { steps: 4 }); await p.mouse.move(120, 330, { steps: 6 });
    const mid = await fab(); ok(Math.abs(mid.l + mid.w / 2 - 120) < 12 && Math.abs(mid.t + mid.h / 2 - 330) < 12, 'while dragged it follows the finger anywhere', mid);
    await p.mouse.up(); await p.waitForTimeout(500);
    const f1 = await fab(); ok(f1.l < 14 && f1.l >= 0, 'let go on the left half: it settles against the LEFT side', f1); ok(Math.abs(f1.t + f1.h / 2 - 330) < 20, 'at the height where it was let go', f1);
    ok(await p.evaluate(() => LANG === 'en'), 'a drag never switches the language');
    await closePay(); await openPay(); const f2 = await fab(); ok(f2.l < 14 && Math.abs(f2.t - f1.t) < 6, 'the place is remembered when the pages are opened again', { f1, f2 });
    await p.mouse.move(f2.l + f2.w / 2, f2.t + f2.h / 2); await p.mouse.down(); await p.mouse.move(300, 600, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(500);
    const f3 = await fab(); ok(f3.vw - f3.r < 14 && f3.vw - f3.r >= 0, 'dragged to the right half it settles against the RIGHT side', f3); ok(f3.b <= f3.vh, 'and stays on the screen', f3);
    await p.mouse.move(f3.l + f3.w / 2, f3.t + f3.h / 2); await p.mouse.down(); await p.mouse.move(200, 20, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(500); const f4 = await fab(); ok(f4.t >= 0 && f4.t < 60, 'dragged off the top it stays inside the screen', f4);
    await p.mouse.move(f4.l + f4.w / 2, f4.t + f4.h / 2); await p.mouse.down(); await p.mouse.move(f4.l + f4.w / 2, 790, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(500); const f5 = await fab(); ok(f5.b <= f5.vh && f5.b > f5.vh - 120, 'and off the bottom too', f5);
    await p.reload({ waitUntil: 'load' }); await p.waitForFunction(() => typeof go === 'function' && typeof S === 'object' && document.body.innerText.length > 40, null, { timeout: 15000 }); await p.waitForTimeout(800); await openPay(); const f6 = await fab(); ok(Math.abs(f6.t - f5.t) < 6 && f6.vw - f6.r < 14, 'and the place survives a full reload', { f5, f6 }); await closePay(); }
  ok(errs.length === 0, 'no script error through all of it', errs); await b.close(); child.kill(); web.close();
  console.log('test-phonestore-language: ' + n + ' checks passed');
})().catch(e => { try { child.kill(); } catch (_) {} try { web.close(); } catch (_) {} console.error(e); console.error(out.slice(-600)); process.exit(1); });
