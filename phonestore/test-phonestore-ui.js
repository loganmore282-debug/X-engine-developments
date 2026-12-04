'use strict';
// PHONE STORE member app, in a real browser against the real server: register with an invitation code, the welcome dialog, every tab and page opens without a script
// error, the Task Center / Check in / Recharge / Withdraw / Bind bank / Redeem / Change password flows do their job, and the picture slots show what the admin uploaded.
// (Skipped with a note when Playwright is not installed.)
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { console.log('SKIP test-phonestore-ui: playwright is not installed'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-ui-')), API = 5600 + Math.floor(Math.random() * 90), WEB = API + 100, KEY = 'ps-admin-key-123456789012', ROOT = path.join(__dirname, 'user') + path.sep;
const base = 'http://127.0.0.1:' + API, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(WEB);
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  // the owner's setup: a first member (for the invitation code), payment methods, banks, a picture
  const su = await J('POST', '/auth/signup', { phone: '0771000001', password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token);
  const code = (await J('GET', '/account', undefined, su.j.token)).j.account.referralCode;
  ok((await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountName: 'PHONE STORE LTD', accountNumber: '0770111222' }, null, true)).s === 200, 'an MTN number'); ok((await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Airtel', accountName: 'PHONE STORE LTD', accountNumber: '0700333444' }, null, true)).s === 200, 'an Airtel number');
  ok((await J('POST', '/admin/banks/save', { banks: ['Opay', 'Kuda'] }, null, true)).s === 200, 'banks');
  await J('POST', '/admin/giftcodes/save', { code: 'UIGIFT', amount: 1000, maxUses: 5 }, null, true);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  ok((await J('POST', '/admin/phonestore-image/set', { slot: 'toplogo', image: png }, null, true)).s === 200, 'a picture');
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); const p = await ctx.newPage();
  const closeWel = async () => { if (await p.locator('#wel').count()) { await p.waitForSelector('#wel.show'); await p.click('[data-a=welOk]'); await p.waitForSelector('#wel', { state: 'detached', timeout: 3000 }); } };
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:' + WEB + '/?code=' + code, { waitUntil: 'load' });
  ok(await p.locator('#au_r:not(.hide)').count() === 1 && await p.locator('#au_l.hide').count() === 1, 'the invitation link opens Register (Login is ready behind it)');
  await p.click('#au_r [data-a=toLogin]'); ok(await p.locator('#au_l:not(.hide)').count() === 1, 'Go to login switches at once'); await p.click('#au_l [data-a=toReg]'); ok(await p.locator('#au_r:not(.hide)').count() === 1, 'and back to register'); ok(await p.inputValue('#r_ic') === code, 'with the code filled in');
  const toastOf = async () => (await p.locator('.toast').first().textContent()).trim();
  await p.fill('#r_ph', '0772000002'); await p.click('.au.reg .go'); ok(/cannot start with 0/.test(await toastOf()), 'phone cannot start with 0');
  await p.fill('#r_ph', '772000002'); await p.fill('#r_pw', 'secret12'); await p.fill('#r_pw2', 'other123'); await p.click('.au.reg .go'); ok(/do not match/.test(await toastOf()), 'passwords must match');
  await p.fill('#r_pw2', 'secret12'); await p.fill('#r_ic', ''); await p.click('.au.reg .go'); ok(/Invitation code is required/.test(await toastOf()), 'code required');
  await p.fill('#r_ic', code); await p.click('.au.reg .go'); await p.waitForSelector('.home', { timeout: 15000 });
  await p.waitForSelector('#wel.show', { timeout: 3000 }); ok(true, 'the welcome dialog opens on Home');
  { const mid = await p.evaluate(() => new Promise(r => setTimeout(() => r(parseFloat(getComputedStyle(document.querySelector('#wel')).opacity)), 120)));
    await p.waitForTimeout(700);
    const m = await p.evaluate(() => { const bg = document.querySelector('#welBg'), cs = getComputedStyle(bg), nav = document.querySelector('.nav').getBoundingClientRect(), r = bg.getBoundingClientRect(); return { col: cs.backgroundColor, op: cs.opacity, bgBottom: Math.round(r.bottom), navTop: Math.round(nav.top), dlg: getComputedStyle(document.querySelector('#wel')).opacity }; });
    ok(mid > 0 && mid < 1, 'the dialog fades in (it is part way at 0.12 s)', mid); ok(m.col === 'rgba(0, 0, 0, 0.7)' && m.op === '1', 'the page behind is dimmed to 70% black', m); ok(Math.abs(m.bgBottom - m.navTop) <= 1, 'the bottom bar stays bright (the dimming stops at its top edge)', m); ok(m.dlg === '1', 'and the dialog ends fully visible'); }
  await p.click('[data-a=welOk]'); await p.waitForSelector('#wel', { state: 'detached', timeout: 3000 }); ok(true, 'ok fades it away and removes it');
  /* the invitation link looks like https://<domain>/reg?code=<code> and opens Register with the code filled in */
  { ok(await p.evaluate(() => /\/reg\?code=zq7e2e$/.test(shareUrl('zq7e2e')) && !/share\.html/.test(shareUrl('zq7e2e'))), 'the shared link is <domain>/reg?code=<code>, not share.html');
    const ctx2 = await b.newContext({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true }), p2 = await ctx2.newPage(); await p2.goto('http://127.0.0.1:' + WEB + '/reg?code=zq7e2e', { waitUntil: 'load' }); await p2.waitForSelector('#au_r:not(.hide)', { timeout: 15000 }); ok(await p2.inputValue('#r_ic') === 'zq7e2e', 'opening /reg?code=... shows Register with the invitation code filled in'); ok(await p2.evaluate(() => { const i = document.querySelector('#au_r .hero img'); return !i || getComputedStyle(i).objectPosition === '50% 50%'; }), 'Register: the top picture is centred in its box (not stuck to the top)'); await ctx2.close(); }
  /* the app name set in Admin > Settings shows in the browser bar, the home top and the texts, also on the next visit before the network answers */
  { ok((await J('POST', '/admin/settings/update', { settings: { brandName: 'Acme Phones' } }, null, true)).s === 200, 'the owner renames the app');
    await p.evaluate(async () => { await loadPublic(); S.stack = []; tab('home'); }); await p.waitForTimeout(300);
    ok(await p.evaluate(() => document.title === 'Acme Phones' && brandNow() === 'Acme Phones' && localStorage.getItem('ps_brand') === 'Acme Phones'), 'the browser bar shows the new name', await p.evaluate(() => document.title));
    const ctx3 = await b.newContext({ viewport: { width: 360, height: 700 } }), p3 = await ctx3.newPage(); await p3.addInitScript(() => { try { localStorage.setItem('ps_brand', 'Acme Phones'); } catch (_) {} });
    await p3.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'commit' }); await p3.waitForSelector('#au_l', { state: 'attached', timeout: 15000 }); await p3.waitForTimeout(600); ok((await p3.title()) === 'Acme Phones', 'a signed-out visitor sees the new name in the browser bar too', await p3.title()); await ctx3.close();
    await J('POST', '/admin/settings/update', { settings: { brandName: 'Phone Store' } }, null, true); await p.evaluate(async () => { await loadPublic(); S.stack = []; tab('home'); }); }
  /* the quick amounts on Recharge are the prices of the products that can be bought now: a product marked Sold Out gives no amount */
  { const chips = async () => { await p.evaluate(async () => { await loadPublic(); S.stack = []; S.tab = 'home'; go('recharge'); }); await p.waitForSelector('.rc-a'); return p.evaluate(() => [...document.querySelectorAll('.rc-a .chip')].map(c => +c.dataset.v)); };
    const pub = (await J('GET', '/public/products')).j.products, min = await p.evaluate(() => Number(setting('minDeposit', 10000)));
    const want = pub.filter(x => x.isOpen !== false && !x.comingSoon && x.price >= min).map(x => x.price).sort((a, b) => a - b);
    let got = await chips(); ok(got.length >= 5 && JSON.stringify(got) === JSON.stringify([...new Set(want)]), 'Recharge offers the price of every product that can be bought', { got, want });
    const gone = pub.find(x => x.key === 'vip3'); ok((await J('POST', '/admin/products/save', { products: pub.map(x => x.key === 'vip3' ? Object.assign({}, x, { comingSoon: true }) : x) }, null, true)).s === 200, 'one product is marked sold out');
    got = await chips(); ok(!got.includes(gone.price) && got.length === want.length - 1, 'its price is gone from the quick amounts (the others stay)', { got, gone: gone.price });
    await p.evaluate(() => { document.querySelector('.rc-a .chip').click(); }); ok(await p.evaluate(() => document.querySelector('#rc_amt').value === document.querySelector('.rc-a .chip').dataset.v && document.querySelector('.rc-a .chip').classList.contains('on')), 'tapping an amount fills the box and marks it');
    ok(await p.evaluate(() => { var r = document.querySelector('.rc-a').getBoundingClientRect(), l = document.querySelector('.rc-a .in').getBoundingClientRect(), c = [...document.querySelectorAll('.rc-a .chip')].pop().getBoundingClientRect(); return c.bottom < document.querySelector('.rc-a .lb').getBoundingClientRect().top && l.bottom <= r.bottom + 1; }), 'the chips never run into the "Enter other amount" box (the card grows with the rows)');
    await p.evaluate(() => { S.stack = []; tab('home'); }); }
  /* the payment pages have a round X in the corner: part of the page (it scrolls away with it), one tap leaves */
  { await p.evaluate(() => { gpEnsure(); document.body.classList.add('gp-open'); var o = document.getElementById('pcGpPay'); o.classList.add('show'); o.querySelector('.gp-card2, .gp-wrap').style.minHeight = '2400px'; });
    const pos = () => p.evaluate(() => { var b = document.querySelector('#pcGpPay .gp-x'), r = b.getBoundingClientRect(), cs = getComputedStyle(b); return { disp: cs.display, w: Math.round(r.width), right: Math.round(innerWidth - r.right), top: Math.round(r.top), pos: cs.position, bg: cs.backgroundColor, round: cs.borderRadius }; });
    const a = await pos(); ok(a.disp === 'flex' && a.w === 30 && a.right === 15 && a.round === '50%' && a.bg === 'rgb(23, 32, 51)' && a.pos === 'absolute', 'the round dark X (30 px) is 15 px from the right corner and is part of the page, not fixed', a);
    await p.evaluate(() => { document.getElementById('pcGpPay').scrollTop = 300; }); const b2 = await pos(); ok(b2.top === a.top - 300, 'when the page scrolls the X scrolls with it (it does not float)', [a.top, b2.top]);
    await p.evaluate(() => { document.getElementById('pcGpPay').scrollTop = 0; document.getElementById('pcGpPay').classList.remove('show'); document.getElementById('pcGpPick').classList.add('show'); });
    ok(await p.evaluate(() => { var b = document.querySelector('#pcGpPick .gp-x'), r = b.getBoundingClientRect(); return Math.round(r.top) === 15 && Math.round(innerWidth - r.right) === 15; }), 'on page 1 it is in the top right corner');
    await p.evaluate(() => { document.querySelector('#pcGpPick .gp-x').click(); }); ok(await p.evaluate(() => !document.body.classList.contains('gp-open') && !document.getElementById('pcGpPick').classList.contains('show')), 'tapping the X closes the payment pages');
    await p.evaluate(() => { document.body.classList.remove('gp-open'); }); }
  /* Go to register / Go to login show at once: the hidden page's picture is decoded ahead of time (warmAuth), and the switch itself is only a class change */
  {
    ok(await p.evaluate(() => { var calls = 0; var im = document.createElement('img'); im.decode = function () { calls++; return Promise.resolve(); }; var host = document.createElement('div'); host.id = 'au_l'; host.innerHTML = '<div class="hero"></div>'; host.firstChild.appendChild(im); document.body.appendChild(host); warmAuth(); host.remove(); return calls === 1; }), 'warmAuth asks each picture to decode'); }
  /* every popup (notice, confirm dialog, buy dialog) fades + scales in and out like the welcome dialog */
  { const op = (sel) => p.evaluate((q) => { const e = document.querySelector(q); return e ? parseFloat(getComputedStyle(e).opacity) : -1; }, sel);
    await p.evaluate(() => toast('Check-in successful!')); await p.waitForTimeout(120); const t1 = await op('.toast'); await p.waitForTimeout(700); const t2 = await op('.toast');
    ok(t1 > 0 && t1 < 1 && t2 === 1, 'a notice fades in (part way at 0.12 s, full after 0.8 s)', [t1, t2]);
    await p.waitForTimeout(1500); const t3 = await op('.toast'); await p.waitForTimeout(900); ok(t3 > 0 && t3 < 1 && await p.locator('.toast').count() === 0, 'and fades out, then is removed', t3);
    await p.evaluate(() => dialog({ title: 'Log out', text: 'Are you sure?', ok: 'OK' })); await p.waitForTimeout(120); const d1 = await op('#dlg'), g1 = await op('#dlgBg'); await p.waitForTimeout(700); const d2 = await op('#dlg'), g2 = await op('#dlgBg');
    ok(d1 > 0 && d1 < 1 && g1 > 0 && g1 < 1 && d2 === 1 && g2 === 1, 'a confirm dialog and its dimmed page fade in', [d1, g1, d2, g2]);
    await p.click('[data-a=dlgNo]'); await p.waitForTimeout(150); const d3 = await op('#dlg'); ok(d3 === -1 && await p.locator('.dlg.out').count() === 1, 'Cancel starts the fade out (the dialog is already out of the way)'); await p.waitForTimeout(600); ok(await p.locator('.dlg').count() === 0 && await p.locator('.bg').count() === 0, 'and the dialog and dimmed page are then removed');
    await p.evaluate(() => { dialog({ title: 'A', text: 'a' }); dialog({ title: 'B', text: 'b' }); }); await p.waitForTimeout(700); ok(await p.locator('.dlg').count() === 1 && /B/.test(await p.locator('#dlg h4').textContent()), 'a second dialog replaces the first at once'); await p.evaluate(() => closeDialog(true)); }
  { const r = await p.evaluate(() => rich('Hi [s=44]BIG <img src=x onerror=alert(1)>[/s] and [b]bold[/b]'));
    ok(/font-size:calc\(var\(--u\)\*44\)/.test(r) && /<b>bold<\/b>/.test(r) && !/<img/.test(r) && /&lt;img/.test(r), 'sizes and bold in typed text work and nothing else gets through', r);
    ok(await p.evaluate(() => rich('[s=99]x[/s]').indexOf('*90)') > 0), 'a size is kept between 12 and 90'); }
  await p.waitForFunction(() => /^\*{6}\d{4} Recharge [\d,]+/.test((document.querySelector('.tick .run div') || {}).textContent || ''), null, { timeout: 5000 }); ok(true, 'the activity bar reads "******2024 Recharge 15,000"');
  { // endless: no empty stretch at any moment (sampled across a full loop), and the bar is two identical halves
    const info = await p.evaluate(() => { const d = document.querySelector('.tick .run div'), hs = d.querySelectorAll('.h'); return { halves: hs.length, same: hs.length === 2 && hs[0].textContent === hs[1].textContent, wide: hs[0].getBoundingClientRect().width >= d.parentNode.clientWidth, dur: parseFloat(d.style.animationDuration) }; });
    ok(info.halves === 2 && info.same && info.wide, 'Activity bar: two identical copies, each wider than the bar ' + JSON.stringify(info));
    let gaps = 0; for (let k = 0; k < 14; k++) { gaps += await p.evaluate(() => { const run = document.querySelector('.tick .run'), r = run.getBoundingClientRect(), hs = document.querySelectorAll('.tick .run .h'), rr = Array.prototype.map.call(hs, h => h.getBoundingClientRect()); return rr.some(b => b.left <= r.left + 1 && b.right >= r.right - 1) || (rr[0].right >= rr[1].left - 1 && rr[0].left <= r.left + 1 && rr[1].right >= r.right - 1) ? 0 : 1; }); await p.waitForTimeout(Math.max(150, Math.round(info.dur * 1000 / 14))); }
    ok(gaps === 0, 'Activity bar: always filled, never a breath (' + gaps + ' empty samples of 14)'); }
  ok(await p.evaluate(() => parseFloat(document.querySelector('.tick .run div').style.animationDuration) > 4), 'and scrolls at the speed set in the admin panel');
  ok(await p.locator('.home .top img').count() === 1, 'the uploaded logo shows in the top bar'); ok(await p.locator('.tile').count() === 6, 'six tiles');
  const uid = await p.evaluate(() => S.uid);
  // live: an admin credit and a changed text show up in the open app by themselves, with no reload and no manual refresh
  { const b0 = await p.evaluate(() => bal()); ok((await J('POST', '/admin/deposit', { userId: uid, amount: 100000, note: 't' }, null, true)).s === 200, 'funded');
    const t0 = Date.now(); await p.waitForFunction(b => bal() === b + 100000, b0, { timeout: 3000 }); ok(Date.now() - t0 < 2500, 'a credit from the admin reaches the open app by itself', Date.now() - t0);
    await J('POST', '/admin/settings/update', { settings: { annBody: 'Live text ' + Date.now() } }, null, true); await p.waitForFunction(() => /^Live text/.test(S.s.annBody || ''), null, { timeout: 3000 }); ok(true, 'a changed text reaches the open app by itself');
    ok(await p.evaluate(() => !!_rt.ctl), 'the live connection is open'); }
  // text sizes set in the admin panel change ALL the words of a page, and reach the open app by themselves
  { await J('POST', '/admin/settings/update', { settings: { rulesText: 'Size test', rulesSize: 40 } }, null, true);
    await p.evaluate(() => { S.stack = []; go('rules'); }); await p.waitForFunction(() => document.querySelector('#rg_t') && /Size test/.test(document.querySelector('#rg_t').textContent), null, { timeout: 3000 });
    const fs1 = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#rg_t')).fontSize));
    await J('POST', '/admin/settings/update', { settings: { rulesSize: 60 } }, null, true); await p.waitForFunction(a => parseFloat(getComputedStyle(document.querySelector('#rg_t')).fontSize) > a + 1, fs1, { timeout: 3000 });
    ok(true, 'a new Regulation size reaches the open page by itself and makes all its words bigger', fs1);
    ok((await J('POST', '/admin/settings/update', { settings: { aboutSize: 5 } }, null, true)).s === 400, 'a size outside 14 to 80 is refused');
    await J('POST', '/admin/settings/update', { settings: { rulesSize: 26, rulesText: '' } }, null, true); await p.evaluate(() => { S.stack = []; }); }
  // every tab and page opens
  for (const t of ['product', 'team', 'mine', 'home']) { await p.evaluate(t => tab(t), t); await p.waitForTimeout(300); ok(await p.locator('.nav button.on').count() === 1, 'tab ' + t); }
  await p.waitForSelector('#wel.show', { timeout: 3000 }); ok(true, 'the welcome dialog opens again when returning to Home from another tab'); await closeWel(); ok(await p.locator('#wel').count() === 0, 'ok closes it again');
  for (const pg of ['cs', 'recharge', 'rechargeRec', 'task', 'checkin', 'withdraw', 'bankList', 'bind', 'myProducts', 'teamRec', 'balance', 'chpw', 'redeem', 'about', 'rules', 'download']) { await p.evaluate(pg => { S.stack = []; go(pg); }, pg); await p.waitForTimeout(350); ok(await p.locator('.hd .tt').count() === 1, 'page ' + pg); }
  // every page has its own address in the browser bar
  { for (const [pg, url] of [['cs', '/customer-service'], ['recharge', '/deposit'], ['team', '/teams'], ['balance', '/balance-records'], ['withdrawRec', '/withdrawal-records'], ['rules', '/regulation']]) { await p.evaluate(pg => { S.stack = []; go(pg); }, pg); ok(await p.evaluate(() => location.pathname) === url, 'the address of ' + pg + ' is ' + url, await p.evaluate(() => location.pathname)); }
    await p.evaluate(() => tab('team')); ok(await p.evaluate(() => location.pathname) === '/teams', 'the Team tab is /teams'); await p.waitForTimeout(300); { const rf = await p.evaluate(() => { const r = document.querySelector('.sh .rf'), c = document.querySelector('.sh'); if (!r) return null; const st = getComputedStyle(r), cr = c.getBoundingClientRect(), rr = r.getBoundingClientRect(), u = cr.width / 478; return { blur: st.filter, flip: st.transform, top: (rr.top - cr.top) / u, w: rr.width / u }; }); ok(rf && /blur/.test(rf.blur) && /matrix\(1, 0, 0, -1/.test(rf.flip), 'Team card: a flipped, blurred copy of the picture sits under the sharp one'); }
    { await p.evaluate(() => { S.team = { commRates: { l1: 35, l2: 1, l3: 1 }, totalTeam: 51, teamCommission: 1447000, team: { l1: 6, l2: 14, l3: 31 }, levelCommission: { l1: 27000, l2: 170000, l3: 1250000 } }; draw(); }); await p.waitForTimeout(300);
      const fit = await p.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.lv .c div:last-child b, .st-p div:last-child b'), b => { const r = b.getBoundingClientRect(), box = b.closest('.lv, .st-p').getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(b); const tr = t.getBoundingClientRect(); return { right: tr.right <= box.right - 2, one: r.height < 80 }; }));
      ok(fit.length === 4 && fit.every(x => x.right && x.one), 'Team page: big reward amounts (27,000 / 170,000 / 1,250,000 / 1,447,000) stay on one line inside their boxes ' + JSON.stringify(fit)); }
    { await p.evaluate(() => { S.acct = Object.assign({}, S.acct, { walletBalance: 1234567890, totalEarned: 98765432 }); S.stack = []; tab('mine'); }); await p.waitForTimeout(300);
      const w = await p.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.mn .wl .a'), a => { const t = document.createRange(); t.selectNodeContents(a); const tr = t.getBoundingClientRect(), c = document.querySelector('.mn .wl').getBoundingClientRect(); return tr.left >= c.left + 2 && tr.right <= c.right - 2; }));
      ok(w.length === 2 && w.every(Boolean), 'Mine: wallet amounts of 10 and 8 digits stay inside the wallet card ' + JSON.stringify(w));
      await p.evaluate(() => { S.stack = []; tab('home'); }); await p.waitForTimeout(300); await closeWel();
      const h = await p.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.tile.b .amt'), a => { const t = document.createRange(); t.selectNodeContents(a); const tr = t.getBoundingClientRect(), c = a.parentElement.getBoundingClientRect(); return tr.left >= c.left + 2 && tr.right <= c.right - 2; }));
      ok(h.length === 2 && h.every(Boolean), 'Home: balance tile amounts of 10 and 8 digits stay inside their tiles ' + JSON.stringify(h)); }
    { await p.evaluate(() => { window.loadTx = window.loadWl = () => Promise.resolve(); S.tx = [{ type: 'admin_credit', amount: 700, status: 'success', date: '2026-12-04', time: '09:49:53', description: 'x' }]; S.wl = [{ ref: 'B2612040227270027', status: 'Processing', amount: 2540, received: 2030, date: '2026-12-04', time: '02:27:28' }]; S.stack = []; go('balance'); }); await p.waitForTimeout(300);
      ok(/Balance Adjustment/.test(await p.locator('.pg.w').innerText()), 'Income Records: a credit from the admin reads "Balance Adjustment"');
      await p.evaluate(() => { S.stack = []; go('withdrawRec'); }); await p.waitForTimeout(300);
      const pn = await p.locator('.wr .pn').first(); ok(/^Processing$/.test(await pn.innerText()) && await pn.evaluate(e => getComputedStyle(e).fontWeight >= 600), 'Withdrawal Records: an unpaid withdrawal reads "Processing" (bold, gold)'); } await p.evaluate(() => tab('home')); ok(await p.evaluate(() => location.pathname) === '/', 'Home is /'); await p.waitForTimeout(300); await closeWel();
    await p.evaluate(() => { S.stack = []; go('balance'); }); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('.hd .tt', { timeout: 8000 }); ok(await p.evaluate(() => cur().name === 'balance' && location.pathname === '/balance-records'), 'reloading on /balance-records opens the Balance Records page', await p.evaluate(() => location.pathname));
    await p.evaluate(() => history.back()); await p.waitForSelector('.home', { timeout: 5000 }); ok(await p.evaluate(() => location.pathname) === '/', 'and Back goes to Home'); await p.waitForTimeout(400); await closeWel();
    await p.evaluate(() => { S.stack = []; }); }
  // check in
  await p.evaluate(() => { S.stack = []; go('checkin'); }); await p.click('[data-a=doCheckin]'); await p.waitForTimeout(500); ok(/Check-in successful/.test(await toastOf()), 'check-in toast'); ok(/1 Days/.test(await p.locator('.ck-r .e').textContent()), 'Days count');
  // redeem
  await p.evaluate(() => { S.stack = []; go('redeem'); }); await p.fill('#rd_c', 'nope'); await p.click('[data-a=rdGo]'); await p.waitForTimeout(500); ok(/gift package does not exist/.test(await toastOf()), 'unknown gift code');
  await p.fill('#rd_c', 'uigift'); await p.click('[data-a=rdGo]'); await p.waitForTimeout(600); ok(/Redeemed/.test(await toastOf()), 'gift code paid');
  // buy a product
  await p.evaluate(() => { S.stack = []; tab('product'); }); await p.waitForSelector('.pc'); await p.click('.pc .bn >> nth=0'); await p.waitForSelector('#buy'); await p.click('[data-a=buyOk]'); await p.waitForTimeout(1200);
  const inv = (await J('GET', '/investments', undefined, (await p.evaluate(() => window.fbAuth.currentUser.getIdToken())))).j.investments; ok(inv.length === 1, 'bought one product', inv.length);
  // My Products shows the bought device like the original: picture, Price, Daily income, Total income, Income Received, Purchase Time and the Term pill
  await p.evaluate(() => { S.stack = []; go('myProducts'); }); await p.waitForSelector('.mpc', { timeout: 5000 });
  { const t = await p.locator('.mpc').first().textContent(); ok(/Price:/.test(t) && /Daily income:/.test(t) && /Total income:/.test(t) && /Income Received:/.test(t) && /Purchase Time:/.test(t) && /\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d/.test(t), 'My Products card rows', t); ok(/Term: \d+\/\d+ Days/.test(await p.locator('.mpc .tm').first().textContent()), 'and the Term pill'); }
  await p.evaluate(() => { S.stack = []; }); 
  // bind a bank, then withdraw
  await p.evaluate(() => { S.stack = []; go('bankList'); go('bind'); }); await p.click('[data-a=bindGo]'); ok(/select a bank/.test(await toastOf()), 'select a bank first');
  await p.click('[data-a=pickBankName]'); await p.waitForSelector('#sheet'); await p.click('[data-a=shOk]'); await p.fill('#bd_h', 'test holder'); await p.fill('#bd_n', '0771000009'); await p.click('[data-a=bindGo]'); await p.waitForTimeout(1200); await p.waitForSelector('.bk-c', { timeout: 8000 }); ok(await p.locator('.bk-c .n').first().textContent() === 'Opay', 'the bank is listed');
  await p.evaluate(() => { S.stack = []; go('withdraw'); }); await p.waitForTimeout(600); ok(!/Opay/.test(await p.locator('.wd-c .sel').textContent()), 'no card is chosen until the member taps the row'); await p.fill('#wd_amt', '30000'); await p.click('[data-a=pickBank]'); await p.waitForSelector('.bk-c[data-a=useBank]'); ok(await p.locator('#sheet').count() === 0, 'picking a card opens the list of cards, not a slide sheet'); await p.click('.bk-c[data-a=useBank]'); await p.waitForSelector('.wd-c'); await p.waitForTimeout(400); ok(await p.inputValue('#wd_amt') === '30000', 'one tap on a card and Withdraw is back, with the amount kept'); ok(/Opay - 0771000009/.test(await p.locator('.wd-c .sel').textContent()), 'the tapped account is selected');
  // adding a card from the list stays on the list (the member sees the new card); tapping a card then selects it and returns to Withdraw
  await p.click('[data-a=pickBank]'); await p.waitForSelector('[data-a=go][data-v=bind]'); await p.click('[data-a=go][data-v=bind]'); await p.waitForSelector('[data-a=bindGo]');
  await p.click('[data-a=pickBankName]'); await p.waitForSelector('#sheet'); await p.click('[data-a=shOk]'); await p.fill('#bd_h', 'second holder'); await p.fill('#bd_n', '0771000010'); await p.click('[data-a=bindGo]');
  await p.waitForSelector('.bk-c', { timeout: 8000 }); await p.waitForTimeout(500); ok(await p.locator('.bk-c').count() === 2 && await p.evaluate(() => cur().name === 'bankList'), 'after saving a card the member stays on the Bank Account List and sees it');
  await p.locator('.bk-c').nth(1).click(); await p.waitForSelector('.wd-c'); await p.waitForTimeout(400); ok(/Opay - 0771000010|0771000010/.test(await p.locator('.wd-c .sel').textContent()), 'a tap on a card selects it and returns to Withdraw');
  ok(await p.evaluate(() => cur().name === 'withdraw' && S.stack.length === 1), 'no leftover pages behind it');
  await p.fill('#wd_amt', '50000'); ok(/40,000/.test(await p.locator('#wd_rv').textContent()), 'received amount after the 20% fee');
  await p.fill('#wd_amt', '9999999'); await p.click('[data-a=wdGo]'); ok(/Insufficient balance/.test(await toastOf()), 'insufficient balance');
  await p.fill('#wd_amt', '50000'); await p.click('[data-a=wdGo]'); await p.waitForTimeout(800); ok(/submitted/.test(await toastOf()), 'withdrawal sent'); const a = (await J('GET', '/withdraw/list', undefined, (await p.evaluate(() => window.fbAuth.currentUser.getIdToken())))).j; ok(a.withdrawals.length === 1 && a.withdrawals[0].amount === 50000, 'it is in the records', a);
  for (const slot of ['paylogo', 'payhead', 'paymtn']) ok((await J('POST', '/admin/phonestore-image/set', { slot, image: png }, null, true)).s === 200, 'the admin uploads the ' + slot + ' picture'); await p.waitForTimeout(800);
  // recharge: Manual Pay (MTN and Airtel only), the two payment pages as in PersonalCare
  await p.evaluate(() => { S.stack = []; go('recharge'); }); await p.waitForSelector('.mrow'); ok(/Manual Pay/.test(await p.locator('.mrow').textContent()), 'one method: Manual Pay'); await p.click('.chip'); await p.click('#rc_go'); await p.waitForSelector('#procBox', { timeout: 2000 }); ok(/Processing\.\.\./.test(await p.locator('#rc_go').textContent()) && /Processing payment/.test(await p.locator('#procBox').textContent()), 'Confirm shows "Processing payment..." and the button says Processing...');
  await p.waitForSelector('#pcGpPick.show', { timeout: 8000 }); ok(await p.locator('#procBox').count() === 0, 'the box is gone once page 1 opens'); ok(await p.locator('#gpNumBox').isVisible(), 'the number box is there at the same time as the two methods'); ok(await p.locator('.gp-m').count() === 2 && /MTN/.test(await p.locator('.gp-m').nth(0).textContent()) && /Airtel/.test(await p.locator('.gp-m').nth(1).textContent()), 'page 1 offers MTN and Airtel');
  ok(!/USDT|TRC20|BEP20/i.test(await p.evaluate(() => document.body.innerText + document.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/data:[^"')]+/g, ''))), 'no USDT anywhere');
  await p.click('[data-a=gpConfirm]'); await p.waitForTimeout(400); ok(/select a payment method/.test(await p.locator('#gpToast').textContent()), 'a method must be chosen first');
  ok(/ps-img\/paymtn/.test(await p.getAttribute('.gp-m[data-name=MTN] img', 'src')) && /\/ps-img\/paylogo/.test(await p.getAttribute('#gpLogo1', 'src')), 'the MTN picture and the logo the admin uploaded show on page 1');
  await p.click('.gp-m[data-name=MTN]'); await p.fill('#gpPhone', '123'); await p.click('[data-a=gpConfirm]'); await p.waitForTimeout(400); ok(/format is incorrect/.test(await p.locator('#gpToast').textContent()), 'the number is checked');
  await p.fill('#gpPhone', '0769968158'); await p.click('[data-a=gpConfirm]'); await p.waitForSelector('#pcGpPay.show', { timeout: 8000 }); await p.waitForTimeout(900);
  ok(/0770111222/.test(await p.locator('#gpAcct').textContent()) && /PHONE STORE LTD/.test(await p.locator('#gpName').textContent()) && /0769968158/.test(await p.locator('#gpMine').textContent()), 'page 2 shows the number to pay, its name and the member\'s own number');
  ok(/20,000/.test(await p.locator('#gpAmt2').textContent()), 'and the amount (the first quick amount: the cheapest product that can be bought)'); ok(/\*165#/.test(await p.locator('#gpSteps').textContent()), 'with the MTN steps');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('#gpRefresh')).backgroundColor) !== 'rgb(0, 102, 255)', 'the pages keep their own gold colours (not the app blue)');
  ok(/\/public\/ps-img\/paylogo/.test(await p.getAttribute('#gpLogo2', 'src')) && /ps-img\/payhead/.test(await p.evaluate(() => document.querySelector('#pcGpPay .gp-head').style.backgroundImage)), 'the logo and the top picture the admin uploaded show on page 2');
  { const sz = await p.evaluate(() => [parseFloat(getComputedStyle(document.querySelector('#gpAcct')).fontSize), parseFloat(getComputedStyle(document.querySelector('#gpName')).fontSize)]); ok(sz[0] === sz[1], 'the number and the name are the same size', sz);
    const rb = await p.evaluate(() => { const b = document.querySelector('#gpRefresh'); return getComputedStyle(b).textAlign; }); ok(rb === 'center', 'the Refresh label is centred'); }
  await p.click('#gpRefresh'); await p.waitForTimeout(1200); ok(await p.locator('#gpFaster').isVisible(), 'Refresh slides in the payment SMS box');
  await p.fill('#gpSms', 'SENT UGX 10,000 to MUSA MUWANGA on 256793432985. Fee UGX 500 Bal UGX 45,382. TID 162716585260.'); ok(await p.inputValue('#gpId') === '162716585260', 'a message ending "TID 162716585260" gives that ID');
  await p.fill('#gpSms', 'You have sent UGX 30,000 to xxx. New balance: xxx. ID :30266557777'); ok(await p.inputValue('#gpId') === '30266557777' && await p.evaluate(() => document.querySelector('#gpId').readOnly), 'the transaction ID is read out of the SMS into a box that cannot be edited'); ok(await p.locator('#gpResults').isVisible(), 'and there is a Get results button');
  await p.click('[data-a=gpSend]'); await p.waitForTimeout(800); ok(await p.locator('#gpSentMsg').isVisible(), 'the transaction ID is submitted for the admin to approve');
  await p.evaluate(() => history.back()); await p.waitForSelector('#pcGpPay:not(.show)', { state: 'attached', timeout: 3000 }); ok(await p.evaluate(() => cur().name === 'recharge'), 'Back closes the payment pages and stays on Recharge'); await p.waitForSelector('#mwpResume', { timeout: 3000 }).catch(() => {});
  // Recharge Records: the order is listed as In Progress
  await p.evaluate(() => { S.stack = []; go('rechargeRec'); }); await p.waitForSelector('.rr', { timeout: 5000 }); ok(/In Progress/.test(await p.locator('.rr .s').first().textContent()) && /^T\d{16}$/.test((await p.locator('.rr .n').first().textContent()).trim()) && /\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d/.test(await p.locator('.rr .d').first().textContent()), 'Recharge Records lists the order: number, date, In Progress');
  await p.evaluate(() => { S.stack = []; });
  // log out and back in
  await p.evaluate(() => { history.replaceState(null, '', '/'); return window.fbSignOut(); }); await p.waitForSelector('#au_l:not(.hide)'); await p.fill('#l_ph', '772000002'); await p.fill('#l_pw', 'wrong'); await p.click('.au.log .go'); await p.waitForTimeout(600); ok(/Incorrect/.test(await toastOf()), 'wrong password');
  await p.fill('#l_pw', 'secret12'); await p.click('.au.log .go'); await p.waitForSelector('.home', { timeout: 15000 }); ok(true, 'logged in again');
  ok(errs.length === 0, 'no script errors', errs);
  await b.close(); console.log('test-phonestore-ui: ' + n + ' checks passed');
})().then(() => { child.kill(); web.close(); process.exit(0); }, e => { console.error(e); console.error(out.slice(-1500)); child.kill(); web.close(); process.exit(1); });
