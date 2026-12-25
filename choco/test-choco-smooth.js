'use strict';
// SMOOTH NAVIGATION: the real server.js and the real built app on a small phone (360 px). What is checked here:
//   the launch card counts down to a date still to come and turns into the "live since" counter by itself when the moment passes;
//   the page slide runs for a page change the member made and never for a refresh of the balance; it never fades anything;
//   quick random tapping always ends on the page tapped last, fully visible, with the matching history entry; Back restores the scroll position; no page scrolls sideways.
//   node test-choco-smooth.js          both countries      node test-choco-smooth.js ug | ci
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js');
const ROOT = path.join(__dirname, 'user'), API = 'https://api.choco.example.com', PW = 'Test-pass-77!';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
async function run(rk) {
  const h = harness('smooth' + rk), ug = rk === 'ug', phone = ug ? '771234567' : '0748319256'; let br, web, fails = 0, n = 0;
  const ok = (c, m, x) => { n++; if (!c) { fails++; console.log('FAIL ' + rk + ' ' + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); } };
  try {
    await h.start({ TZ: 'UTC' });
    const launch = ms => h.admin('POST', '/admin/features/config', { section: 'launch', value: { launchDate: new Date(ms + (ug ? 180 : 0) * 6e4).toISOString().slice(0, 19) } }, rk);   // the panel sends the country's own wall clock
    const far = Date.now() + 157 * 864e5 + 36e5; ok((await launch(far)).s === 200, 'the launch date is saved');
    const up = await h.call('POST', '/auth/signup', { phone: (ug ? '256' : '') + phone, password: PW }), tok = up.j.token, full = { phone: ug ? '0' + phone : phone };
    await h.call('POST', '/account/create-profile', full, tok); await h.call('POST', '/register', full, tok);
    await h.admin('POST', '/admin/deposit', { userId: up.j.uid, amount: 500000 }, rk);
    const key = (await h.call('GET', '/public/products?region=' + rk, null, tok)).j.products[0].key; await h.call('POST', '/invest/create', { tierKey: key }, tok);
    web = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(ROOT, u === '/' ? 'index.html' : decodeURIComponent(u)); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
    await new Promise(r => web.listen(0, '127.0.0.1', r)); br = await chromium.launch();
    const ctx = await br.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'no-preference', locale: ug ? 'en-GB' : 'fr-FR', timezoneId: ug ? 'Africa/Kampala' : 'Africa/Abidjan' });
    await ctx.addInitScript("try{localStorage.setItem('choco_region','" + rk + "')}catch(e){}"); const p = await ctx.newPage(), errs = []; let bump = 0;
    p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    await p.route(API + '/**', async r => { const q = r.request(), u = q.url().slice(API.length); try { const hd = { ...q.headers() }; delete hd.host; delete hd['content-length']; const x = await fetch(h.base + u, { method: q.method(), headers: hd, body: q.postData() || undefined }); let b = Buffer.from(await x.arrayBuffer());
      if (bump && u.startsWith('/account') && x.status === 200) { try { const j = JSON.parse(b); if (j.account && j.account.walletBalance != null) { j.account.walletBalance += bump; b = Buffer.from(JSON.stringify(j)); } } catch (_) {} }
      const o = {}; x.headers.forEach((v, k) => { if (!/encoding|length|transfer/.test(k)) o[k] = v; }); o['access-control-allow-origin'] = '*'; await r.fulfill({ status: x.status, headers: o, body: b }); } catch (_) { await r.abort().catch(() => {}); } });
    await p.goto('http://127.0.0.1:' + web.address().port + '/index.html'); await p.waitForFunction(() => getComputedStyle(document.getElementById('authScreen')).display !== 'none' && typeof showAuthTab === 'function', null, { timeout: 20000 }); await p.waitForTimeout(500);
    await p.fill('#loginPhone', phone); await p.fill('#loginPassword', PW); await p.click('#loginBtn'); await p.waitForFunction(() => STATE.user && STATE.page === 'home' && getComputedStyle(document.getElementById('app')).display !== 'none', null, { timeout: 15000 }); await p.waitForTimeout(1100);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await p.waitForTimeout(350);

    // ── the launch card ──
    const card = () => p.evaluate(() => { const c = document.querySelector('.live-card'); return c && { text: c.innerText.replace(/\s+/g, ' '), left: [...c.querySelectorAll('.cd .u b')].map(b => [...b.querySelectorAll('.fd')].map(d => d.querySelector('.t em').textContent).join('')).join(':'), live: !!c.querySelector('.pill-live') }; });
    const secs = s => s.split(':').reduce((a, v, i) => a + Number(v) * [86400, 3600, 60, 1][i], 0);
    const c1 = await card(); ok(c1 && !c1.live && (ug ? /Launching In.*Launch Date.*SOON/ : /Lancement dans.*Date de lancement.*BIENTÔT/).test(c1.text), 'a launch still to come: it says so, without a LIVE badge', c1);
    const want = (far - Date.now()) / 1000; ok(c1 && Math.abs(secs(c1.left) - want) < 4, 'it shows the time left', [c1, want]);
    await p.waitForTimeout(2100); const c2 = await card(); ok(secs(c2.left) < secs(c1.left) && secs(c1.left) - secs(c2.left) <= 4, 'it counts down', [c1.left, c2.left]);
    // the digits keep flipping: after the page wrote itself again, and on a phone in battery saver ("reduced motion")
    const flips = () => p.evaluate(() => new Promise(res => { let n = 0, dur = ''; const el = document.querySelector('.live-card'), mo = new MutationObserver(ms => ms.forEach(m => { if (m.target.classList.contains('flip') && !(m.oldValue || '').includes('flip')) { n++; dur = getComputedStyle(m.target.querySelector('.ft')).animationDuration; } })); mo.observe(el, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true }); setTimeout(() => { mo.disconnect(); res([n, dur]); }, 3300); }));
    await p.evaluate(() => { window.scrollTo(0, 0); uiRepaint(true); }); let fl = await flips(); ok(fl[0] >= 3 && fl[1] === '0.24s', 'the timer flips after the page is written again', fl);
    await p.emulateMedia({ reducedMotion: 'reduce' }); await p.evaluate(() => { UI_REDUCED = true; uiRepaint(true); }); fl = await flips(); ok(fl[0] >= 3 && fl[1] === '0.24s', 'and in battery saver', fl); await p.emulateMedia({ reducedMotion: 'no-preference' }); await p.evaluate(() => { UI_REDUCED = false; });
    // salary dates: open since the first of January => open now, last day 31 December, never the past day
    const per = { enabled: true, mode: 'fixed', amount: 300000, minActivePrice: 1000, minTeam: 0, minVip: 0 }; ok((await h.admin('POST', '/admin/features/config', { section: 'salary', value: { annual: Object.assign({ opensOn: '01-01' }, per) } }, rk)).s === 200, 'annual salary set');
    await p.evaluate(() => uiGo('salary', { period: 'annual' }, { fast: true })); await p.waitForSelector('#salLeft'); await p.waitForTimeout(500); const kv = await p.evaluate(() => document.querySelector('#salLeft').closest('.card').innerText.replace(/\s+/g, ' ')), yr = new Date(Date.now() + (ug ? 180 : 0) * 6e4).getUTCFullYear();
    ok(kv.includes(ug ? 'Open now' : 'Ouvert maintenant') && kv.includes((ug ? '31 Dec ' : '31 déc. ') + yr) && !/0?1 (Jan|janv)/.test(kv), 'an open salary shows the last day to claim, not an old date', kv);
    if (!ug) ok(!/Claim now|Claimed this|Opens soon/.test(await p.innerText('#pageHost')), 'the claim button is in French');
    // the picture of an empty team list stands in the middle
    await p.evaluate(() => uiGo('team', null, { fast: true })); await p.waitForTimeout(900); const mid = await p.evaluate(() => [...document.querySelectorAll('#pageHost img')].filter(i => i.style.width === '96px').map(i => { const a = i.getBoundingClientRect(), b = i.parentElement.getBoundingClientRect(); return Math.round(a.left + a.width / 2 - b.left - b.width / 2); })); ok(mid.length === 3 && mid.every(x => Math.abs(x) <= 1), 'the empty team picture is centred', mid);
    if (process.env.SHOTS) { await p.locator('#pageHost').screenshot({ path: process.env.SHOTS + '/team-' + rk + '.png' }); await p.evaluate(() => uiGo('salary', { period: 'annual' }, { fast: true })); await p.waitForTimeout(700); await p.locator('#pageHost').screenshot({ path: process.env.SHOTS + '/sal-' + rk + '.png' }); }
    await p.evaluate(() => uiGo('home', null, { fast: true })); await p.waitForTimeout(500);
    await launch(Date.now() + 5000); await p.evaluate(async () => { await loadSettings(0); uiRepaint(true); document.querySelector('.hero').dataset.m = '1'; }); const c3 = await card(); ok(!c3.live && secs(c3.left) <= 5, 'a few seconds to go', c3);
    await p.waitForFunction(() => document.querySelector('.live-card .pill-live'), null, { timeout: 9000 }).catch(() => {}); await p.waitForTimeout(1200); const c4 = await card();
    ok(c4.live && (ug ? /Platform Live Since.*Launched On.*LIVE/ : /Plateforme en ligne depuis.*Lancé le.*EN DIRECT/).test(c4.text), 'the moment passes: the card turns into the live counter by itself', c4); await p.waitForTimeout(2100); const c5 = await card(); ok(secs(c5.left) > secs(c4.left) && secs(c5.left) < 30, 'and counts up', [c4.left, c5.left]);
    ok(await p.evaluate(() => !!document.querySelector('.hero[data-m="1"]')), 'the rest of the page was left alone');

    // ── the slide: for a tap, never for a refresh ──
    await p.evaluate(() => { window.SL = 0; window.LOW = 1; const o = Element.prototype.animate; Element.prototype.animate = function (k, t) { if (t && t.id === 'uiSlide') { SL++; window.SLK = JSON.stringify(k); } return o.apply(this, arguments); };
      const f = () => { document.querySelectorAll('#pageHost .screen,#pageHost .screen>*,#pageHost').forEach(e => { window.LOW = Math.min(LOW, +getComputedStyle(e).opacity); }); requestAnimationFrame(f); }; f(); });
    const go = (a, b, ms) => p.evaluate(([x, y]) => { uiGo(x, y); }, [a, b || null]).then(() => p.waitForTimeout(ms || 450)), sl = () => p.evaluate(() => { const v = [SL, window.SLK]; SL = 0; return v; });
    await go('transactions'); const s1 = await sl(); ok(s1[0] >= 1 && /32px/.test(s1[1]) && !/opacity/.test(s1[1]), 'going deeper slides in from the right, without a fade', s1);
    await p.waitForTimeout(500); await sl(); const bal = await p.evaluate(() => STATE.account.walletBalance); bump = 1000; await p.waitForFunction(b => STATE.account.walletBalance === b + 1000, bal, { timeout: 8000 }); await p.waitForTimeout(300); await p.evaluate(() => { UI.html = ''; uiRepaint(true); }); ok((await sl())[0] === 0, 'new money and a repaint do not slide the page');
    await p.goBack(); await p.waitForTimeout(450); const s2 = await sl(); ok(s2[0] >= 1 && /-32px/.test(s2[1]), 'Back slides from the left', s2);
    await go('shop'); await go('profile'); ok((await sl())[0] === 0, 'the bottom-bar pages switch without a slide'); ok(await p.evaluate(() => LOW) > .95, 'nothing was faded on the way', await p.evaluate(() => LOW));

    // ── Back restores the scroll position ──
    await go('shop', null, 700); await p.evaluate(() => window.scrollTo(0, 420)); await p.waitForTimeout(150); await go('product', { key }, 600); ok(await p.evaluate(() => scrollY) === 0, 'a new page starts at its top'); await p.goBack(); await p.waitForTimeout(700);
    const at = await p.evaluate(() => [UI.cur, Math.round(scrollY)]); ok(at[0] === 'shop' && Math.abs(at[1] - 420) <= 2, 'Back returns to the same place in the list', at);

    // ── quick random tapping ──
    let seed = 7; const rnd = k => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k, names = ['home', 'shop', 'spin', 'rewards', 'profile', 'transactions', 'settings', 'withdraw', 'help'];
    for (let round = 0; round < 8; round++) {
      let last = ''; for (let i = 0; i < 9; i++) { const act = rnd(8); if (act === 0 && i < 8) await p.evaluate(() => uiBack()); else if (act === 1 && i < 8) await p.evaluate(() => uiSheet('<h3>x</h3>')); else { last = names[rnd(names.length)]; await p.evaluate(x => navigatePage(x), last); } if (rnd(2)) await p.waitForTimeout(rnd(70)); }
      await p.waitForTimeout(700); const r = await p.evaluate(() => ({ cur: UI.cur, st: history.state && history.state.ui, sheet: UI.sheets.length, op: Math.min(...[...document.querySelectorAll('#pageHost .screen>*')].map(e => +getComputedStyle(e).opacity)), h: document.querySelector('#pageHost .screen').getBoundingClientRect().height, x: document.querySelector('#pageHost .screen').getBoundingClientRect().left, skel: document.body.classList.contains('skel') }));
      ok(r.cur === last && r.st === last && !r.sheet && !r.skel && r.op > .95 && r.h > 100 && Math.abs(r.x) < 1, 'round ' + round + ': the page tapped last is open and whole (' + last + ')', r);
    }
    await go('home', null, 600); await go('settings', null, 500); await p.evaluate(() => { uiBack(); uiBack(); }); await p.waitForTimeout(500); ok(await p.evaluate(() => UI.cur) === 'home', 'a double tap on Back goes back once');

    // ── no page scrolls sideways at 360 px ──
    for (const nm of ['home', 'shop', 'product', 'orders', 'rewards', 'spin', 'team', 'profile', 'vip', 'salary', 'points', 'checkin', 'giftcode', 'redeem', 'deposit', 'withdraw', 'bank', 'transactions', 'notifications', 'profileedit', 'changepw', 'pinset', 'settings', 'help', 'about', 'rules', 'terms', 'privacy', 'appdownload']) {
      await go(nm, nm === 'product' ? { key } : null, 330); const w = await p.evaluate(() => { window.scrollTo(60, scrollY); const x = scrollX; window.scrollTo(0, scrollY); return [document.documentElement.scrollWidth, x]; }); ok(w[0] <= 361 && w[1] === 0, nm + ': no sideways scroll', w);
    }
    ok(!errs.length, 'no page errors', errs);
  } catch (e) { fails++; console.log('FAIL ' + rk, e && e.stack || e); } finally { if (br) await br.close().catch(() => {}); if (web) web.close(); await h.stop().catch(() => {}); }
  console.log(rk + ': ' + (n - fails) + ' of ' + n + ' checks'); return fails;
}
(async () => { const want = process.argv[2] ? [process.argv[2]] : ['ug', 'ci']; const r = await Promise.all(want.map(run)); const f = r.reduce((a, b) => a + b, 0); console.log(f ? 'FAIL: ' + f : 'PASS'); process.exit(f ? 1 : 0); })();
