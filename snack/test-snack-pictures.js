const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-s-')), BACK = 5400 + Math.floor(Math.random() * 90), FRONT = 5500 + Math.floor(Math.random() * 90), KEY = 'slot-admin-key-123456', base = 'http://127.0.0.1:' + BACK; const sleep = ms => new Promise(r => setTimeout(r, ms));
const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(BACK), ADMIN_KEY: KEY, NODE_ENV: 'development', DB_ENGINE: 'local', SNACK_DATA_DIR: dir, SNACK_DB_FRESH: '1', SNACK_BACKUP_DIR: dir + '/bk', SNACK_SIGNUP_OTP: '0' }) });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const front = http.createServer((req, res) => { if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; } let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html'; fs.readFile(path.join(ROOT, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); }); });
// 1x1 PNG in a different colour per slot
const PNGS = { home: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==' };
for (const k of ['home','s2','s3','share','team','my','dl','ann','prof','logo','hero','lg','pl','ph','pm','pa']) fs.writeFileSync(require('path').join(require('os').tmpdir(), 'snack-pic-' + k + '.png'), Buffer.from(PNGS.home, 'base64'));
const du = k => 'data:image/png;base64,' + fs.readFileSync('' + require('path').join(require('os').tmpdir(), 'snack-pic-' + k + '.png')).toString('base64');
(async () => {
  let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const A = (p, b) => fetch(base + p, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  ok((await A('/admin/banner/set', { image: du('home') })).status === 'success', 'home banner saved');
  for (const [slot, k] of [['authhero', 'hero'], ['authlogo', 'lg'], ['banner2', 's2'], ['banner3', 's3'], ['promobanner', 'share'], ['teambanner', 'team'], ['mybanner', 'my'], ['downloadbg', 'dl'], ['profilelogo', 'prof']]) ok((await A('/admin/snack-image/set', { slot, image: du(k) })).status === 'success', slot + ' saved');
  // the four pictures of the payment pages (Admin > Banners > Payment pages)
  for (const [slot, k] of [['paylogo', 'pl'], ['payhead', 'ph'], ['paymtn', 'pm'], ['payairtel', 'pa']]) ok((await A('/admin/snack-image/set', { slot, image: du(k) })).status === 'success', slot + ' saved');
  { const pb = await (await fetch(base + '/public/snack-images')).json(), ad = await (await fetch(base + '/admin/snack-images', { headers: { authorization: 'Bearer ' + KEY } })).json();
    ok(pb.pay && pb.pay.paylogo && pb.pay.payhead && pb.pay.paymtn && pb.pay.payairtel, 'the app is given the four payment-page pictures'); ok(ad.pay && ad.pay.payhead && ad.pay.paymtn, 'the admin lists them');
    ok((await A('/admin/snack-image/clear', { slot: 'payhead' })).status === 'success', 'a payment picture can be removed'); const pb2 = await (await fetch(base + '/public/snack-images')).json(); ok(pb2.pay && !pb2.pay.payhead && pb2.pay.paymtn, 'only the removed one is gone'); }
  ok((await A('/admin/announcement-image/set', { image: du('ann') })).status === 'success', 'welcome picture saved');
  const pub = await (await fetch(base + '/public/snack-images')).json(); const adm = await (await fetch(base + '/admin/snack-images', { headers: { authorization: 'Bearer ' + KEY } })).json();
  for (const k of ['authhero', 'authlogo', 'banner2', 'banner3', 'promobanner', 'teambanner', 'mybanner', 'downloadbg', 'profilelogo']) { ok(!!pub[k], 'the app is given ' + k); ok(!!adm[k], 'the admin panel lists ' + k); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  try {
    await p.goto('http://127.0.0.1:' + FRONT + '/'); await sleep(3500);
    const st = async () => p.evaluate(() => ({ bg: getComputedStyle(document.getElementById('authHeroBg')).display + '|' + getComputedStyle(document.getElementById('authHeroBg')).backgroundImage.slice(0, 12), logo: getComputedStyle(document.getElementById('authLogoImg')).backgroundImage.slice(0, 12) }));
    let s = await st(); ok(/^block\|url/.test(s.bg), 'Login: the uploaded banner shows (' + s.bg + ')'); ok(/^url/.test(s.logo), 'Login: the uploaded circle logo shows');
    await p.evaluate(() => showAuthTab('register')); await sleep(600); s = await st(); ok(/^block\|url/.test(s.bg), 'Create Account: the uploaded banner shows');
    // the password eye is drawn (filled, with size) on Login and on Create Account, and open when tapped
    const eyes = async () => p.evaluate(() => [...document.querySelectorAll('.pa-eye')].filter(e => e.getBoundingClientRect().width > 0).map(e => { const r = e.getBoundingClientRect(), pa = [...e.querySelectorAll('svg')].find(x => getComputedStyle(x).display !== 'none').querySelector('path'); return r.width > 10 && r.height > 10 && getComputedStyle(pa).fill !== 'none' && /158/.test(getComputedStyle(pa).fill); }));
    let ey = await eyes(); ok(ey.length === 2 && ey.every(Boolean), 'Create Account: both password eyes are drawn (' + JSON.stringify(ey) + ')');
    await p.evaluate(() => showAuthTab('login')); await sleep(400); ey = await eyes(); ok(ey.length === 1 && ey[0], 'Login: the password eye is drawn');
    await p.click('.pa-pw .pa-eye'); ok(await p.evaluate(() => document.getElementById('loginPassword').type === 'text' && !!document.querySelector('.pa-pw .pa-eye.shown')), 'tapping the eye shows the password'); await p.click('.pa-pw .pa-eye');
    // the language card hangs under the EN pill, above the login screen, and the choice sticks
    await p.click('#langBtn'); await sleep(300);
    ok(await p.evaluate(() => { const m = document.getElementById('snLangMenu'); if (!m) return false; const r = m.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height - 12); return m.contains(e) && /English/.test(m.textContent) && /Français/.test(m.textContent); }), 'Login: the language card is open and on top');
    await p.click('#snLangMenu button:nth-child(2)'); await sleep(1500);
    ok(await p.evaluate(() => localStorage.getItem('snack_lang') === 'fr' && document.querySelector('#langBtn b').textContent === 'FR' && !document.getElementById('snLangMenu') && /Connexion/.test(document.querySelector('.pa-title').textContent)), 'Login: choosing Français switches the page and closes the card');
    await p.click('#langBtn'); await sleep(300); await p.click('#snLangMenu button:nth-child(1)'); await sleep(1200);
    ok(await p.evaluate(() => localStorage.getItem('snack_lang') === 'en' && /Login/.test(document.querySelector('.pa-title').textContent)), 'Login: choosing English switches back');
    await p.evaluate(() => showAuthTab('login'));
    // Create Account: while it works the Register button reads "Signing up..." (not Processing...)
    await p.evaluate(() => { window.__rt = []; const bt = document.getElementById('regBtn'); new MutationObserver(() => window.__rt.push(bt.textContent.trim())).observe(bt, { childList: true, characterData: true, subtree: true }); setBtnLoading('regBtn', true, 'Register', 'Signing up...'); });
    ok(await p.evaluate(() => /Signing up\.\.\./.test(document.getElementById('regBtn').textContent) && document.getElementById('regBtn').disabled), 'Register reads "Signing up..." while busy'); await p.evaluate(() => setBtnLoading('regBtn', false, 'Register'));
    { const m = fs.readFileSync(ROOT + '/user-src/original_module.js', 'utf8'); const uses = m.match(/setBtnLoading\('regBtn', true, 'Register', '([^']+)'\)/g) || []; ok(uses.length >= 2 && uses.every(u => /Signing up\.\.\./.test(u)), 'every busy state of the Register button reads Signing up...', uses); }
    await p.evaluate(() => showAuthTab('login'));
    const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '611223344', password: 'secret12' }) })).json();
    await fetch(base + '/register', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + su.token }, body: JSON.stringify({ referralCode: '', pin: '123456', phone: '611223344' }) });
    await p.fill('#loginPhone', '611223344'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn'); await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500);
    ok(await p.evaluate(() => !!document.querySelector('.sn-pop-img') && document.querySelector('.sn-pop-img').src.indexOf('data:image/png') === 0), 'the welcome popup shows the uploaded picture'); await p.evaluate(() => closeAnnouncement()); await sleep(500);
    ok(await p.evaluate(() => document.querySelectorAll('#mgTrack > *').length) === 3, 'Home carousel has the banner and slides 2 and 3');
    // the floating treasure chest answers a real tap (it sits over the product cards; a tap that falls through to a card does nothing)
    ok(await p.evaluate(() => { const c = document.querySelector('.sn-chest'); if (!c) return false; const r = c.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === c || c.contains(e)); }), 'the floating chest is the topmost thing under its own centre (taps reach it)');
    await p.tap('.sn-chest'); await sleep(800);
    ok(await p.evaluate(() => document.getElementById('sheetBg').classList.contains('show') && !!document.getElementById('chestKey')), 'tapping the floating chest opens the Treasure Chest page');
    await p.evaluate(() => closeSheet()); await sleep(400);
    // layout: exactly five tab buttons, all inside the bar; the chest is pinned to the bar (same gap above it on any screen height)
    ok(await p.evaluate(() => document.querySelectorAll('.navitem').length === 5 && [...document.querySelectorAll('.navitem')].every(b => b.closest('.bottom-nav'))), 'the bar has exactly five tabs, none stray outside it');
    const gapAt = async h => { await p.setViewportSize({ width: 360, height: h }); await sleep(300); return p.evaluate(() => { const c = document.querySelector('.sn-chest').getBoundingClientRect(), n = document.querySelector('.bottom-nav').getBoundingClientRect(); return Math.round(n.top - c.bottom); }); };
    const g1 = await gapAt(700), g2 = await gapAt(900); await p.setViewportSize({ width: 360, height: 700 }); await sleep(300);
    ok(g1 === g2 && g1 > 100, 'the chest keeps the same distance above the bar on any screen height (' + g1 + ' and ' + g2 + ')');
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('pageHost')).paddingBottom === '0px' && getComputedStyle(document.querySelector('.wrap')).paddingBottom === '0px'), 'pages pad themselves once (no doubled gap under a page)');
    await p.evaluate(() => navigatePage('promo')); await sleep(80);
    ok(await p.evaluate(() => { const c = document.getElementById('snCover'); return c.classList.contains('show') && Math.round(c.getBoundingClientRect().bottom) === innerHeight; }), 'the page-change cover reaches the screen bottom, so no old page peeks above the bar'); await sleep(900);
    await p.evaluate(() => window.scrollTo(0, 99999)); await sleep(300);
    ok(await p.evaluate(() => { const x = document.querySelector('.sn-shr'), n = document.querySelector('.bottom-nav').getBoundingClientRect(); return !!x && Math.round(x.getBoundingClientRect().bottom) >= Math.round(n.top); }), 'the orange Share page runs down to the bar (no cream strip)');
    await p.evaluate(() => window.scrollTo(0, 0));
    // Back from a My page shows the loader again (the arrow, and the phone's own Back button)
    const coverOn = () => p.evaluate(() => { const c = document.getElementById('snCover'); return c.classList.contains('show'); });
    await p.evaluate(() => navigatePage('account')); await sleep(1200);
    for (const [name, fn] of [['Messages', 'openMessagesSheet()'], ['Wallet', 'openWalletSheet()'], ['Balance Record', 'openBalanceRecordSheet()'], ['Change Login Password', 'openChangeLoginPasswordSheet()']]) {
      await p.evaluate(f => (0, eval)(f), fn); await sleep(1000);
      await p.evaluate(() => { const c = document.getElementById('snCover'); if (c) c.classList.remove('show'); });
      await p.evaluate(() => { const b = document.querySelector('#sheetBg .back, #sheetBg .sn-back, #sheetBg [aria-label="Back"]'); if (b) b.click(); else closeSheet(); }); await sleep(80);
      ok(await coverOn(), 'back from ' + name + ' with the arrow shows the loader'); await sleep(900);
      await p.evaluate(f => (0, eval)(f), fn); await sleep(1000);
      await p.evaluate(() => { const c = document.getElementById('snCover'); if (c) c.classList.remove('show'); });
      await p.evaluate(() => history.back()); await sleep(120);
      ok(await coverOn(), 'back from ' + name + ' with the phone Back button shows the loader'); await sleep(900);
    }
    // back from ONE message to the Messages list shows the loader (a real message made through the admin, so the list keeps it)
    ok((await A('/admin/messages/save', { title: 'First message', body: 'Hello from the admin' })).status === 'success', 'admin message saved');
    await p.evaluate(() => navigatePage('account')); await sleep(1300);
    for (const way of ['arrow', 'phone']) {
      await p.evaluate(() => openMessagesSheet()); await sleep(1500);
      await p.evaluate(() => document.querySelector('.sn-msgs article').click()); await sleep(800);
      ok(await p.evaluate(() => document.getElementById('msgDetailBg').classList.contains('show')), 'a message opens (' + way + ' run)');
      await p.evaluate(() => { const c = document.getElementById('snCover'); if (c) c.classList.remove('show'); });
      if (way === 'arrow') await p.evaluate(() => document.querySelector('#msgDetail .sn-mh button').click()); else await p.evaluate(() => history.back());
      await sleep(90);
      ok(await p.evaluate(() => document.getElementById('snCover').classList.contains('show') && !document.getElementById('msgDetailBg').classList.contains('show') && document.getElementById('sheetBg').classList.contains('show')), 'back from one message (' + way + ') shows the loader and lands on the Messages list');
      await sleep(900); await p.evaluate(() => closeSheet({ fromAction: true })); await sleep(500);
    }
    // bottom bar: every icon sits exactly over the middle of its word
    ok(await p.evaluate(() => [...document.querySelectorAll('.navitem')].every(n => { const i = n.querySelector('.nav-ic svg').getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(n.querySelector('.lbl')); const t = r.getBoundingClientRect(); return Math.abs((i.left + i.width / 2) - (t.left + t.width / 2)) < 0.6; })), 'each bar icon is centred exactly over its word');
    // welcome dialog: the loader first, then the dialog, every time the member comes back to Home
    await p.evaluate(() => navigatePage('home')); await sleep(300);
    ok(await p.evaluate(() => document.getElementById('snCover').classList.contains('show') && !document.getElementById('annBg').classList.contains('show')), 'back on Home the loader shows first');
    await sleep(900);
    ok(await p.evaluate(() => document.getElementById('annBg').classList.contains('show')), 'then the welcome dialog opens');
    await p.evaluate(() => closeAnnouncement()); await sleep(300);
    await p.evaluate(() => navigatePage('assets')); await sleep(1300); await p.evaluate(() => navigatePage('home')); await sleep(1300);
    ok(await p.evaluate(() => document.getElementById('annBg').classList.contains('show')), 'and it opens again on the next return to Home (every time)');
    await p.evaluate(() => closeAnnouncement()); await sleep(300);
    // These Income checks cover the DAILY (maturity) mode, so the admin switch 'earnings every hour' is off here; the default (hourly) mode is covered by test-snack-ui.js
    await p.evaluate(() => { STATE.settings = Object.assign({}, STATE.settings, { earningsHourly: false }); const o = api; api = function(path, opts){ return Promise.resolve(o(path, opts)).then(r => { if (r && r.settings) r.settings.earningsHourly = false; if (path === '/public/settings' && r) r.earningsHourly = false; return r; }); }; });
    // Income: the bar starts empty and rises to the current point
    // (a running order bought 6 hours ago: the clock counts down to 24 h after the purchase, so the bar must rise to 25%)
    await p.evaluate(() => { const o = api; api = function(path, opts){ return Promise.resolve(o(path, opts)).then(r => { if (path === '/investments' && r && r.status === 'success') r.investments = [{ id: 't1', status: 'active', tierKey: 'vip1', createdAt: new Date(ptServerNow() - 6 * 3600000).toISOString(), payoutsMade: 0, payoutsTotal: 8, amount: 3000, expectedReturn: 9000, dailyPayout: 1125 }]; return r; }); }; });
    await p.evaluate(() => navigatePage('assets')); await sleep(900);
    const early = await p.evaluate(() => parseFloat(document.getElementById('snPfill').style.width) || 0); await sleep(1500);
    const late = await p.evaluate(() => parseFloat(document.getElementById('snPfill').style.width) || 0);
    ok(late > 0 && early < late, 'the Income bar rises from empty to the current point (' + early.toFixed(1) + ' then ' + late.toFixed(1) + ')');
    // Team: a subordinate card with the My-page picture
    await p.evaluate(() => { STATE.teamMembers = { 1: [{ id: 'x1', phoneMasked: '098****2216', createdAt: Date.now(), invested: 780, deposited: 780 }, { id: 'x2', phoneMasked: '093****9104', createdAt: Date.now(), invested: 0, deposited: 0 }] }; navigatePage('network'); }); await sleep(1500);
    await p.evaluate(() => { STATE.teamMembers = { 1: [{ id: 'x1', phoneMasked: '098****2216', createdAt: Date.now(), invested: 780, deposited: 780 }, { id: 'x2', phoneMasked: '093****9104', createdAt: Date.now(), invested: 0, deposited: 0 }] }; paintTeam(); }); await sleep(300);
    ok(await p.evaluate(() => { const c = document.querySelectorAll('.sn-mc2'); if (c.length !== 2) return false; const a = c[0].querySelector('.sn-mav img'), cs = getComputedStyle(c[0]); return cs.display === 'flex' && a && a.getAttribute('src') === (STATE.profileLogo || STATE.logo) && /Active/.test(c[0].textContent) && /Inactive/.test(c[1].textContent) && /Deposit:/.test(c[0].textContent) && /Purchase:/.test(c[0].textContent) && /098\*\*\*\*2216/.test(c[0].textContent) && Math.round(c[0].querySelector('.sn-mav').getBoundingClientRect().width) === 62; }), 'a subordinate card: round My-page picture, name, Active pill, Deposit / Purchase, joined, number');
    // Messages badge on My
    await p.evaluate(() => navigatePage('account')); await sleep(1500);
    await p.evaluate(() => { STATE.messages = [1, 2, 3, 4, 5].map(i => ({ id: 'm' + i, title: 't', text: 'x', read: false })); updateMessageBadge(); });
    ok(await p.evaluate(() => { const b = document.getElementById('msgBadge'); return b && getComputedStyle(b).display !== 'none' && b.textContent === '5' && getComputedStyle(b).backgroundColor === 'rgb(225, 29, 29)'; }), 'the Messages row shows the red unread number (5)');
    // Treasure win card: petals fall behind the card; red X and Collect
    await p.evaluate(() => navigatePage('home')); await sleep(1500); await p.evaluate(() => closeAnnouncement()); await sleep(300);
    await p.evaluate(() => ptWinDialog(800, 1268)); await sleep(700);
    ok(await p.evaluate(() => { const w = document.getElementById('ptWinBg'); return !!w && w.querySelectorAll('.pt-win-fx i').length >= 12 && /Congratulations!/.test(w.textContent) && /You won/.test(w.textContent) && /New Balance/.test(w.textContent) && !!w.querySelector('.sn-winx') && /Collect/.test(w.querySelector('.sn-winok').textContent) && !/🎁/.test(w.textContent); }), 'the win card: Congratulations!, You won, the amount, New Balance, Collect, red X, falling petals, no emoji');
    const y1 = await p.evaluate(() => document.querySelector('#ptWinBg .pt-win-fx i').getBoundingClientRect().top); await sleep(500);
    const y2 = await p.evaluate(() => document.querySelector('#ptWinBg .pt-win-fx i').getBoundingClientRect().top);
    ok(y1 !== y2, 'the petals move');
    await p.evaluate(() => closeWinDialog()); await sleep(400);
    // the floating chest is the size of the owner's (about 49 px of chest inside a 65 px box)
    ok(await p.evaluate(() => { const r = document.querySelector('.sn-chest').getBoundingClientRect(); return Math.round(r.width) === 65 && Math.round(r.height) === 65; }), 'the floating chest box is 65 px');
    await p.evaluate(() => showPage('promo')); await sleep(1500); ok(await p.evaluate(() => /data:image\/png/.test(document.getElementById('pageHost').innerHTML)), 'Share shows its banner');
    await p.evaluate(() => showPage('network')); await sleep(1500); ok(await p.evaluate(() => /data:image\/png/.test(document.getElementById('pageHost').innerHTML)), 'Team shows its banner');
    await p.evaluate(() => showPage('account')); await sleep(1500); ok(await p.evaluate(() => /background-image[^"]*data:image\/png/.test(document.querySelector('.sn-myh').getAttribute('style') || '')), 'My shows its banner'); ok(await p.evaluate(() => !!document.querySelector('.sn-av img')), 'My shows the profile picture');
    await p.evaluate(() => openDownloadPage()); await sleep(1500); ok(await p.evaluate(() => !!document.querySelector('.sn-dl img')), 'Download APP shows its picture');
    // the Home envelope is a whole envelope (not clipped) and the unread badge is a white ring with the number
    await p.evaluate(() => { closeSheet(); showPage('home'); }); await sleep(1500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} STATE.messages = [1, 2, 3, 4, 5].map(i => ({ id: 'm' + i, title: 't', text: 'x', read: false })); updateMessageBadge(); }); await sleep(300);
    ok(await p.evaluate(() => { const sv = document.querySelector('.sn-mail svg'), r = sv.getBoundingClientRect(), bt = document.querySelector('.sn-mail').getBoundingClientRect(); return Math.round(r.width) === 20 && Math.round(r.height) === 16 && r.top >= bt.top && r.bottom <= bt.bottom && !!sv.querySelector('rect'); }), 'the Home envelope is whole (20 x 16, inside its button)');
    ok(await p.evaluate(() => { const d = document.getElementById('msgDot'), cs = getComputedStyle(d); return d.textContent === '5' && Math.round(d.getBoundingClientRect().height) === 17 && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && parseFloat(cs.borderTopWidth) >= 1; }), 'the unread badge is a white ring with the number');
    // the message toast is the owner's size: one line, about 255 x 61 px, in the middle of the screen
    await p.evaluate(() => notify('Please fill in all required fields')); await sleep(600);
    ok(await p.evaluate(() => { const r = document.getElementById('snToast').getBoundingClientRect(); return Math.abs(r.width - 255) <= 4 && Math.round(r.height) === 61 && Math.abs(r.top + r.height / 2 - innerHeight * 0.55) < 40; }), 'the toast is one line, 255 x 61 px, mid-screen'); await sleep(2200);
    // Share, Income and Team: the contents appear one after another as the loader lifts; on Income the settlement card appears first, then the bar runs
    for (const pg of ['promo', 'assets', 'network']) {
      await p.evaluate(g => showPage(g), pg); await sleep(560);
      const hidden = await p.evaluate(() => { const r = document.querySelector('#pageHost > :nth-child(1)'); return [...r.children].slice(1, 4).map(k => +getComputedStyle(k).opacity); });
      await sleep(260); const mid = await p.evaluate(() => { const r = document.querySelector('#pageHost > :nth-child(1)'); return [...r.children].slice(1, 4).map(k => +getComputedStyle(k).opacity); });
      await sleep(1700); const done = await p.evaluate(() => { const r = document.querySelector('#pageHost > :nth-child(1)'); return [...r.children].slice(1, 4).map(k => +getComputedStyle(k).opacity); });
      ok(done.every(v => v === 1) && mid.some(v => v < 1), pg + ': the contents fade in one after another (' + mid.join('/') + ') and end fully visible');
    }
    await p.evaluate(() => navigatePage('assets')); await sleep(800); 
    ok(await p.evaluate(() => parseFloat(document.getElementById('snPfill').style.width) === 0), 'Income: the bar waits for the settlement card'); await sleep(1900);
    ok(await p.evaluate(() => parseFloat(document.getElementById('snPfill').style.width) > 0), 'Income: then the bar runs');
    await p.evaluate(() => showPage('home')); await sleep(1500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(300);
    // the header title never moves while a page opens (it used to slide down 6 px with the whole page)
    await p.evaluate(() => showPage('promo')); await sleep(300);
    { const ys = []; for (let i = 0; i < 12; i++) { ys.push(await p.evaluate(() => { const h = document.querySelector('#pageHost .sn-ph h2'); return h ? Math.round(h.getBoundingClientRect().top * 10) : null; })); await sleep(60); } const v = ys.filter(y => y !== null); ok(v.length > 3 && Math.max(...v) === Math.min(...v), 'the Share header title stays still while the page opens (' + [...new Set(v)].join(',') + ')'); }
    // bottom bar: pill 51 x 30, items 71.3 apart
    ok(await p.evaluate(() => { const b = getComputedStyle(document.querySelector('.navitem.active .nav-ic'), '::before'); const it = [...document.querySelectorAll('.navitem')].map(n => n.getBoundingClientRect()); return parseFloat(b.height) === 30 && parseFloat(b.width) === 51 && Math.abs((it[1].left + it[1].width / 2) - (it[0].left + it[0].width / 2) - 71.3) < 0.4; }), 'the bottom bar pill is 51 x 30 and the items are 71.3 apart');
    // welcome dialog: the owner's layout (title, 16:9 picture, checklist, Join group pill, red X on the corner)
    await p.evaluate(() => { showPage('home'); }); await sleep(1500); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} STATE.settings.telegramGroup = 'https://t.me/x'; STATE.settings.welcomeLines = 'Launch Date: December 6\nEarnings Time: 00:00'; maybeShowAnnouncement(); }); await sleep(600);
    ok(await p.evaluate(() => { const g = s => document.querySelector(s).getBoundingClientRect(); const c = g('.sn-pop'), t = g('.sn-pop-t'), im = g('.sn-pop-img'), x = g('.sn-popx'), j = g('.sn-pop-join'); return Math.abs(c.width - 318.6) < 1 && t.bottom <= im.top && Math.abs(im.height - 162.4) < 1 && Math.abs(x.width - 39.7) < 0.6 && x.right > c.right && x.top < c.top && Math.abs(j.height - 48.2) < 0.6 && Math.abs(j.width - 288.6) < 1 && Math.abs(getComputedStyle(document.querySelector('.sn-popx')).backgroundColor.replace(/\s/g, '').length - 'rgb(231,58,46)'.length) < 1; }), 'the welcome dialog follows the owner\'s screenshot (318.6 wide, title above a 16:9 picture, X on the corner, 48 px Join group)');
    await p.evaluate(() => closeAnnouncement()); await sleep(400);
    // the Home banner slides sideways by itself (3 slides uploaded) and the dots follow
    await p.evaluate(() => showPage('home')); await sleep(1800);
    ok(await p.evaluate(() => { const t = document.getElementById('mgTrack'); return !!t && t.querySelectorAll('img').length === 3 && getComputedStyle(t).display === 'flex' && t.getBoundingClientRect().width > 300; }), 'Home banner: three slides side by side in one track');
    await sleep(6500);
    ok(await p.evaluate(() => { const m = /translateX\(-(\d+)%\)/.exec(document.getElementById('mgTrack').style.transform); return !!m && +m[1] >= 100 && document.querySelectorAll('#mgDots i')[+m[1] / 100].classList.contains('on'); }), 'Home banner: slid sideways on its own and the dots followed');
    await p.evaluate(() => mgGoSlide(0)); await sleep(700);
    ok(await p.evaluate(() => Math.abs(document.querySelector('#mgTrack img').getBoundingClientRect().left - document.querySelector('.sn-ban').getBoundingClientRect().left) < 2), 'Home banner: back on the first slide, aligned in its frame');
    // Treasure Chest page: the owner's measurements (card 337 x 403 at 11.3 / 54.7, input 311 x 48.7, button 311 x 42.7)
    await p.evaluate(() => { document.querySelector('.sn-chest').click(); }); await sleep(1700);
    ok(await p.evaluate(() => { const g = s => document.querySelector(s).getBoundingClientRect(); const c = g('.sn-tc section'), i = g('.sn-tc input'), b = g('.sn-open'), gl = g('.sn-glow'); return Math.abs(c.left - 11.3) < 1 && Math.abs(c.top - 54.7) < 1.5 && Math.abs(c.width - 337) < 1.5 && Math.abs(c.height - 403) < 2 && Math.abs(i.height - 48.7) < 0.6 && Math.abs(b.height - 42.7) < 0.6 && Math.round(gl.width) === 169; }), 'the Treasure Chest page is the owner\'s size');
    await p.evaluate(() => { closeSheet(); showPage('home'); }); await sleep(1600); await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await sleep(300);
    // Santa hat on the first letter of the app name (Home title); the admin switch takes it off
    ok(await p.evaluate(() => { const h = document.querySelector('.sn-top h1'), l = h.querySelector('.sn-hl'); const r = h.querySelector('.sn-hat').getBoundingClientRect(), lr = l.getBoundingClientRect(); return h.textContent === brandName() && l.textContent === Array.from(brandName())[0] && r.width > 10 && r.bottom > lr.top && r.bottom < lr.top + lr.height * 0.6; }), 'the first letter of the app name wears a Santa hat');
    ok(await p.evaluate(() => { STATE.settings.santaHat = false; applyBrandName(); const off = !document.querySelector('.sn-top h1 .sn-hat'); STATE.settings.santaHat = true; applyBrandName(); return off && !!document.querySelector('.sn-top h1 .sn-hat'); }), 'the Santa hat switch takes it off and puts it back');
    // the same hat is worn on the My page profile circle: on its top-left edge, over the ring, tail to the left, never blocking a tap, and the same switch takes it off
    await p.evaluate(() => showPage('account')); await p.waitForSelector('.sn-avw', { timeout: 15000 }); await sleep(900);
    const av = () => p.evaluate(() => { const w = document.querySelector('.sn-avw'), c = w.querySelector('.sn-av').getBoundingClientRect(), h = w.querySelector('.sn-avhat'); if (!h) return { hat: false }; const r = h.getBoundingClientRect(), ox = Math.max(0, Math.min(r.right, c.right) - Math.max(r.left, c.left)), oy = Math.max(0, Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top));
      return { hat: true, w: Math.round(r.width), circle: Math.round(c.width), overlapW: Math.round(ox), overlapH: Math.round(oy), leftOfCentre: r.left + r.width / 2 < c.left + c.width / 2, above: r.top < c.top, inView: r.left >= 0 && r.top >= 0, pe: getComputedStyle(h).pointerEvents, one: document.querySelectorAll('.sn-avhat').length, centre: Math.round((c.left + c.width / 2) - innerWidth / 2) }; });
    let a1 = await av();
    ok(a1.hat && a1.one === 1 && a1.w > a1.circle * 0.7 && a1.overlapW > 8 && a1.overlapH > 6 && a1.above && a1.leftOfCentre && a1.inView && a1.pe === 'none' && Math.abs(a1.centre) <= 1, 'the My page profile circle wears the Santa hat on its top-left (over the ring), centred circle, taps pass through', a1);
    ok(await p.evaluate(() => { STATE.settings.santaHat = false; renderAccount(); const off = !document.querySelector('.sn-avhat'); STATE.settings.santaHat = true; renderAccount(); return off; }), 'the Santa hat switch takes the profile hat off');
    await sleep(900); ok((await av()).hat, 'and it is back when the switch is on again');
    // changing the language shows the loader (in the app, and on Login / Create Account)
    await p.evaluate(() => pickLang('fr')); await sleep(150);
    ok(await p.evaluate(() => document.getElementById('snCover').classList.contains('show') && /Loading|Chargement/.test(document.getElementById('snCover').textContent)), 'changing the language inside the app shows the loader');
    await sleep(1000); ok(await p.evaluate(() => document.querySelector('.navitem .lbl').textContent === 'Accueil'), 'the app switched to French'); await p.evaluate(() => setLang('en')); await sleep(1000);
  } finally { await b.close(); }
  ok(errs.length === 0, 'no page errors: ' + errs.slice(0, 2));
  child.kill('SIGKILL'); front.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? 'FAILED ' + fails : 'snack-pictures OK'); process.exit(fails ? 1 : 0);
})();
