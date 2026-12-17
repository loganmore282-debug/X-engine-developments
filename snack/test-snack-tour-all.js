'use strict';
// Every tutorial, checked for ACCURACY on several phone sizes (and in French): each step's lit box sits exactly on its element (centre and edges), the words never cover the lit thing or the buttons,
// nothing is cut off by the screen's edge, every tour that has something to show runs, and the page is put back where it was. The real server + the built app in a phone-sized browser.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-ui-')), BACK = 3900 + Math.floor(Math.random() * 90), FRONT = 3990 + Math.floor(Math.random() * 50), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const env = Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '1' });
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env }); let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, checks = 0;
const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x ? JSON.stringify(x).slice(0, 200) : ''); } };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); await ctx.addInitScript(() => { try { localStorage.setItem('snTourForce', '1'); localStorage.setItem('snTour_auth_otp', '1'); } catch (_) {} });
    // a sampler: when did the tutorial layer, the welcome dialog and its closing first show up? (the tour must come AFTER the dialog was shown and closed)
    await ctx.addInitScript(() => { window.__tl = { tour: 0, annUp: 0, annGone: 0 }; setInterval(() => { const n = Date.now(), a = document.getElementById('annBg'), up = !!(a && a.classList.contains('show')); if (up && !window.__tl.annUp) window.__tl.annUp = n; if (!up && window.__tl.annUp && !window.__tl.annGone) window.__tl.annGone = n; if (document.getElementById('snTour') && !window.__tl.tour) window.__tl.tour = n; }, 25); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const text = () => p.evaluate(() => document.body.innerText);
    const has = async (re, m) => { const t = await text(); ok(re.test(t), m, t.slice(0, 160)); };
    const go = async fn => { await p.evaluate(fn => { (0, eval)(fn); }, fn); await sleep(1100); await p.evaluate(() => { try { if (document.getElementById('annBg').classList.contains('show')) closeAnnouncement(); } catch (e) {} }); };   // the welcome dialog now opens on every return to Home: close it so it never covers what the next check clicks
    // an admin sets up the catalogue: vip-1 open, vip-2 coming soon
    const A = (pth, bd) => fetch(base + pth, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(bd || {}) }).then(r => r.json()).catch(() => ({}));
    await A('/admin/products/save', { products: [{ key: 'vip1', name: 'vip-1', price: 780, cycle: 30, multiplier: 5.384615384615385, buyLimit: 3, order: 0, vip: 1 }, { key: 'vip2', name: 'vip-2', price: 1980, cycle: 40, multiplier: 3, buyLimit: 3, order: 1, vip: 2, comingSoon: true }] });
    await A('/admin/settings/update', { settings: { telegramGroup: 'https://t.me/snackgroup' } });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500);
    await has(/Login/i, 'the login page shows');
    // Create Account: the OTP button fills the box and the right code lets the account be made
    await p.evaluate(() => showAuthTab('register')); await sleep(400);
    await has(/Create Account/, 'Create Account page'); ok(await p.$('#regOtp') && await p.$('#regOtpBtn'), 'an OTP box and an OTP button');
    await p.fill('#regPhone', '611223344'); await p.fill('#regPassword', 'secret12'); await p.fill('#regPassword2', 'secret12'); await p.fill('#regReferral', 'ABCDEF');
    const otpResp = p.waitForResponse(r => /\/auth\/otp/.test(r.url())); await p.click('#regOtpBtn'); const otpJ = await (await otpResp).json(); await sleep(900);
    const otp = otpJ.code; ok(/^\d{5}$/.test(otp), 'the server issued a 5-digit code', otp);
    ok((await p.inputValue('#regOtp')) === '', 'tapping OTP does NOT fill the box (the member types it)');
    ok(await p.$('#regOtpBtn img'), 'the OTP button shows the code as a small picture');
    await p.fill('#regOtp', otp === '00000' ? '11111' : '00000'); await p.click('#regBtn');
    ok(await p.waitForFunction(() => /Incorrect OTP/.test((document.getElementById('snToast') || {}).textContent || ''), null, { timeout: 6000 }).then(() => true, () => false), 'a wrong OTP says Incorrect OTP, please retry');
    // sign up a member directly for the rest (a fresh OTP), then log in through the page
    const ot = await (await fetch(base + '/auth/otp')).json();
    const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '669968158', password: 'secret12', otpId: ot.id, otp: ot.code }) })).json();
    await fetch(base + '/register', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + su.token }, body: JSON.stringify({ referralCode: '', pin: '123456', phone: '669968158' }) });
    await p.evaluate(() => showAuthTab('login')); await p.fill('#loginPhone', '669968158'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500);
    const KEYS = { admin: KEY };
    // seed: the member has money, a product that is running, a message, a withdrawal account and a record
    const A2 = (pth, bd) => fetch(base + pth, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(bd || {}) }).then(r => r.json()).catch(e => ({ err: String(e) }));
    const users = ((await (await fetch(base + '/admin/users', { headers: { authorization: 'Bearer ' + KEY } })).json()).users) || []; const me = users.find(u => /669968158/.test(u.phone || '')) || users[0];
    ok(me && me.id, 'the member is in the admin list');
    ok((await A2('/admin/deposit', { userId: me.id, amount: 90000 })).status === 'success', 'money credited');
    await A2('/admin/messages/save', { title: 'Hello', body: 'Welcome to the app' });
    const bought = await p.evaluate(async () => post('/invest/create', { tierKey: 'vip1' })); ok(bought && bought.status === 'success', 'a product was bought', bought);
    const saved = await p.evaluate(async () => post('/bank/save', { holder: 'AMINA BELLO', network: 'MTN Money', phone: '611223344' })); ok(saved && saved.status === 'success', 'a withdrawal account was saved', saved);
    const state = await ctx.storageState();
    await ctx.close();

    const OPEN = { 'Recharge': 'openDepositFormSheet()', 'Withdraw': 'openWithdrawSheet()', 'All': "openBalanceRecordSheet('all')", 'Bind Bank Address': 'openWalletSheet()', 'Messages': 'openMessagesSheet()', 'Treasure Chest': 'openChestSheet()', 'Change Login Password': 'openChangeLoginPasswordSheet()', 'Download APP': 'openDownloadPage()' };
    const PAGES = ['home', 'assets', 'promo', 'network', 'account'];
    const SIZES = process.env.SIZE ? [process.env.SIZE.split('x').map(Number)] : [[360, 640], [360, 780], [390, 844], [412, 915]];
    let toursRun = 0, stepsChecked = 0;
    const runSize = async (W, H, lang) => {
      const cx = await b.newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true, serviceWorkers: 'block', storageState: state });
      await cx.addInitScript(l => { try { localStorage.setItem('snTourForce', '1'); if (l) localStorage.setItem('snack_lang', l); } catch (_) {} }, lang || '');
      const q = await cx.newPage(); const perrs = []; q.on('pageerror', e => perrs.push(e.message));
      await q.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' });
      await q.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 30000 }); await sleep(3200);
      const quiet = () => q.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
      await quiet(); await sleep(1500);
      const tag = W + 'x' + H + (lang ? ' ' + lang : '');
      const walk = async (label, openJs, seenKey) => {
        await q.evaluate(([js, key]) => { Object.keys(localStorage).filter(k => /^snTour_/.test(k)).forEach(k => localStorage.removeItem(k)); localStorage.setItem('snTourForce', '1'); (0, eval)(js); }, [openJs, seenKey]);
        let t = null; for (let i = 0; i < 60; i++) { await sleep(250); await quiet(); t = await q.evaluate(() => !!document.getElementById('snTour')); if (t) break; }
        const defs = await q.evaluate(k => { const d = snTour.defs; const arr = k.indexOf('page_') === 0 ? d.pages[k.slice(5)] : d.sheets[k.slice(6)]; return (arr || []).map(s => s.title); }, seenKey);
        if (!t) { ok(false, tag + ' ' + label + ': the tour did not start'); return; }
        toursRun++;
        const startScroll = await q.evaluate(() => { const se = document.scrollingElement; const sb = document.getElementById('sheetBg'); return [se.scrollTop, sb ? sb.scrollTop : 0]; });
        const seenTitles = [];
        for (let n = 0; n < 40; n++) {
          await sleep(800);
          const sample = () => q.evaluate(([k]) => {
            const L = document.getElementById('snTour'); if (!L) return null;
            const r = e => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
            const title = L.querySelector('.tr-ti').textContent, d = snTour.defs, arr = k.indexOf('page_') === 0 ? d.pages[k.slice(5)] : d.sheets[k.slice(6)];
            const st = (arr || [])[Number(L.getAttribute('data-step'))];
            let e = null; if (st) { try { e = typeof st.sel === 'function' ? st.sel() : document.querySelector(st.sel); } catch (_) {} }
            const nx = L.querySelector('.tr-nx'), sk = L.querySelector('.tr-sk');
            return { title, hole: r(L.querySelector('.tr-h')), words: r(L.querySelector('.tr-t')), nx: r(nx), nxText: nx.textContent, sk: sk.style.display === 'none' ? null : r(sk), el: e ? r(e) : null, pad: st && st.pad != null ? st.pad : 6, W: innerWidth, H: innerHeight, wordsOpacity: getComputedStyle(L.querySelector('.tr-t')).opacity };
          }, [seenKey]);
          // the page may still be settling (fonts, orders arriving): the lit box follows its element, so give it up to ~2 s to land on it before judging
          const landed = x => !x || !x.el || (Math.abs((x.hole.l + x.hole.w / 2) - (x.el.l + x.el.w / 2)) <= 2.5 && Math.abs((x.hole.t + x.hole.h / 2) - (x.el.t + x.el.h / 2)) <= 2.5) || x.hole.l <= 0.5 || x.hole.t <= 0.5 || x.hole.r >= x.W - 0.5 || x.hole.b >= x.H - 0.5;
          let m = await sample(); for (let r = 0; r < 6 && m && !landed(m); r++) { await sleep(350); m = await sample(); }
          if (!m) break;
          seenTitles.push(m.title); stepsChecked++;
          if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '-' + W + 'x' + H + '-' + label.replace(/\W+/g, '_') + '-' + seenTitles.length + '.png' });
          const at = tag + ' ' + label + ' / "' + m.title + '"';
          ok(m.el, at + ': the step points at a real element', m);
          if (m.el) {
            const cxh = m.hole.l + m.hole.w / 2, cyh = m.hole.t + m.hole.h / 2, cxe = m.el.l + m.el.w / 2, cye = m.el.t + m.el.h / 2;
            const clampedX = m.el.l - m.pad < 0 || m.el.r + m.pad > m.W, clampedY = m.el.t - m.pad < 0 || m.el.b + m.pad > m.H;
            ok(clampedX || Math.abs(cxh - cxe) <= 2.5, at + ': the lit box is centred on its element (across)', { hole: m.hole, el: m.el });
            ok(clampedY || Math.abs(cyh - cye) <= 2.5, at + ': the lit box is centred on its element (down)', { hole: m.hole, el: m.el });
            ok(m.hole.l <= m.el.l + 1 && m.hole.t <= m.el.t + 1 && m.hole.r >= m.el.r - 1 && m.hole.b >= m.el.b - 1, at + ': the lit box covers the whole element', { hole: m.hole, el: m.el });
            ok(m.hole.w <= m.el.w + 2 * m.pad + 4 && m.hole.h <= m.el.h + 2 * m.pad + 4, at + ': the lit box is not bigger than the element plus its padding', { hole: m.hole, el: m.el });
            ok(m.el.t >= -1 && m.el.b <= m.H + 1, at + ': the element is on the screen', m.el);
          }
          const ov = (a, b2) => !(a.r <= b2.l + 0.5 || a.l >= b2.r - 0.5 || a.b <= b2.t + 0.5 || a.t >= b2.b - 0.5);
          ok(m.words.l >= 0 && m.words.r <= m.W && m.words.t >= 0 && m.words.b <= m.H, at + ': the words are inside the screen', m.words);
          ok(!ov(m.words, m.hole), at + ': the words do not cover the lit box', { words: m.words, hole: m.hole });
          ok(!ov(m.words, m.nx), at + ': the words do not cover the buttons', { words: m.words, nx: m.nx });
          ok(m.nx.l >= 0 && m.nx.r <= m.W && m.nx.t >= 0 && m.nx.b <= m.H, at + ': the buttons are inside the screen', m.nx);
          ok(m.wordsOpacity > 0.9, at + ': the words are visible', m.wordsOpacity);
          if (m.hole.b > m.nx.t + 1 && ov(m.hole, m.nx)) ok(false, at + ': the lit box sits under the buttons', { hole: m.hole, nx: m.nx });
          if (process.env.TIMELINE) { for (let z = 0; z < 6; z++) { console.log('  tl', m.title, z * 300, JSON.stringify(await q.evaluate(() => { const L = document.getElementById('snTour'); if (!L) return null; const h = L.querySelector('.tr-h').getBoundingClientRect(), t = L.querySelector('.tr-ti').textContent, st = (snTour.defs.pages.assets || []).find(s => s.title === t), e = st && (typeof st.sel === 'function' ? st.sel() : document.querySelector(st.sel)), b = e && e.getBoundingClientRect(); return { hole: [Math.round(h.top), Math.round(h.height)], el: b && [Math.round(b.top), Math.round(b.height)], scroll: document.scrollingElement.scrollTop }; }))); await sleep(300); } }
          await q.click('#snTour .tr-nx');
        }
        await sleep(1200);
        ok(await q.evaluate(() => !document.getElementById('snTour')), tag + ' ' + label + ': the tour ended');
        const want = defs.length;
        ok(seenTitles.length >= 1, tag + ' ' + label + ': at least one step ran', seenTitles);
        await sleep(900);
        const endScroll = await q.evaluate(() => { const se = document.scrollingElement; const sb = document.getElementById('sheetBg'); return [se.scrollTop, sb ? sb.scrollTop : 0]; });
        ok(Math.abs(endScroll[0] - startScroll[0]) <= 3 && Math.abs(endScroll[1] - startScroll[1]) <= 3, tag + ' ' + label + ': the page is put back where it was', { startScroll, endScroll });
        if (process.env.LIST) console.log(tag, label, '->', seenTitles.join(' | '), '(of ' + want + ')');
      };
      for (const n of PAGES.filter(x => !process.env.ONLY || process.env.ONLY === x)) { await q.evaluate(nm => { showPage(nm); }, n); await sleep(1500); await quiet(); await walk('page ' + n, "snTour.page('" + n + "')", 'page_' + n); }
      for (const n of Object.keys(OPEN).filter(x => !process.env.ONLY || process.env.ONLY === x)) { await q.evaluate(() => { try { closeSheet(); } catch (_) {} }); await sleep(700); await q.evaluate(() => showPage('account')); await sleep(900); await walk('sheet ' + n, OPEN[n], 'sheet_' + n); }
      ok(!perrs.length, tag + ': no page errors', perrs.slice(0, 3));
      await cx.close();
    };
    await Promise.all(SIZES.map(([W, H]) => runSize(W, H)).concat(process.env.SIZE ? [] : [runSize(360, 640, 'fr')]));   // the phone sizes (and French) side by side
    const runs = SIZES.length + (process.env.SIZE ? 0 : 1), per = process.env.ONLY ? 1 : 13;
    ok(toursRun >= per * runs, 'every tour ran on every phone size (' + toursRun + ' of ' + per * runs + ' tours, ' + stepsChecked + ' steps checked)');
    console.log('tours run:', toursRun, 'steps checked:', stepsChecked);
  } finally { await b.close(); front.close(); child.kill(); }
  console.log('snack tour accuracy: ' + checks + ' checks' + (fails ? ', ' + fails + ' FAILED' : ' passed')); process.exit(fails ? 1 : 0);
})();
