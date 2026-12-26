'use strict';
// The member app, page by page, against the owner's screenshots: the real server + the built app in a phone-sized browser. Checks the words, the structure
// (top bar, round actions, vip cards, bottom bar), the OTP sign-up, every page of My, and that no page throws.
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
    const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const text = () => p.evaluate(() => document.body.innerText);
    const has = async (re, m) => { const t = await text(); ok(re.test(t), m, t.slice(0, 160)); };
    const nothas = async (re, m) => { const t = await text(); ok(!re.test(t), m, t.slice(0, 160)); };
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
    // the welcome popup: white card, red X, the owner's lines, Join group
    ok((await p.evaluate(() => { const e = document.querySelector('#annSheet .sn-pop-t'); return e ? e.textContent.trim() : ''; })) === 'Snack', 'the welcome popup shows its title (the app name only)'); ok(await p.evaluate(() => !!document.querySelector('#annSheet .sn-pop-t .sn-hl img.sn-hat')), 'the welcome title wears the Santa hat on its first letter'); await has(/^(?![\s\S]*Welcome to Snack)/, 'the welcome popup has no "Welcome to" in its title'); await has(/Your earnings are credited to your balance every hour/, 'the welcome popup lists the owner\'s lines');
    ok(await p.$('.sn-popx') && await p.$('.sn-pop-img'), 'the welcome popup has the red X and a picture');
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} });
    // Home
    await has(/Recharge[\s\S]*Withdraw[\s\S]*Channel[\s\S]*Service/, 'Home: the four round actions');
    await has(/vip-1/, 'Home: vip-1'); await has(/Price[\s\S]*Hourly earnings[\s\S]*Period[\s\S]*Total profit/, 'Home: the four boxes');
    { const fit = await p.evaluate(() => { const bad = []; document.querySelectorAll('.sn-grid > div').forEach(d => { const i = d.querySelector('i'); if (i && (i.scrollWidth > d.clientWidth || i.getBoundingClientRect().height > 18)) bad.push(i.textContent); }); return bad; }); ok(fit.length === 0, 'Home: every box label fits on one line (' + fit.join(',') + ')'); }
    await has(/Buy now/, 'Home: Buy now'); await has(/Coming Soon/, 'Home: a locked product says Coming Soon');
    ok(await p.$('.sn-top .sn-mail') || await p.$('.sn-top'), 'Home: the top bar'); ok(await p.$('#ptFloats'), 'the floating chest is there');
    const nav = await p.evaluate(() => [...document.querySelectorAll('nav button, .bottom-nav button, #bottomNav button')].map(x => x.innerText.trim()).filter(Boolean));
    ok(['Home', 'Income', 'Share', 'Team', 'My'].every(w => nav.some(n => n.includes(w))), 'the bottom bar: Home, Income, Share, Team, My', nav);
    // each tab page appears ONCE: no second paint, and no entrance animation left over from the page before
    for (const pg of ['promo', 'assets', 'network']) {
      await p.evaluate(() => { try { showPage('home'); } catch (_) {} }); await sleep(900);
      await p.evaluate(() => { window.__an = []; if (!window.__anOn) { window.__anOn = 1; document.addEventListener('animationstart', e => { if (e.animationName === 'snUp') window.__an.push(e.target.className); }, true); } });
      await p.evaluate(pg2 => showPage(pg2), pg); await sleep(3200);
      const an = await p.evaluate(() => window.__an), cnt = {}; an.forEach(c => { cnt[c] = (cnt[c] || 0) + 1; });
      ok(an.length > 0 && Object.values(cnt).every(n => n === 1), pg + ': every part appears once, not twice', cnt);
    }
    // the tab pages
    await go("showPage('assets')"); await has(/Next settlement/, 'Income: Next settlement'); await has(/Other earnings: FCFA 0\.00/, 'Income: Other earnings'); await has(/Earnings added every hour/, 'Income: earnings added every hour (the default)'); await has(/Credited to your balance every hour/, 'Income: credited every hour'); await nothas(/Total locked earnings/, 'Income: no "locked earnings" line while earnings are hourly and none are locked'); await has(/No Orders/, 'Income: No Orders');
    await go("showPage('promo')"); await has(/Share/, 'Share page'); await has(/Copy/, 'Share: Copy'); await has(/25%/, 'Share: Level 1 is 25%'); await has(/3%/, 'Share: Level 2 is 3%'); await has(/2%/, 'Share: Level 3 is 2%');
    await go("showPage('network')"); await has(/Team LV\.1/, 'Team: Team LV.1'); await has(/Subordinates/, 'Team: Subordinates'); await has(/Total Commission/, 'Team: Total Commission'); await has(/No Members/, 'Team: No Members');
    await go("showPage('account')"); await has(/Messages[\s\S]*Wallet[\s\S]*Balance Record[\s\S]*Download APP[\s\S]*Change Login Password/, 'My: the menu rows'); ok(!/Trade Password/i.test(await p.evaluate(() => document.body.innerText)), 'My: no Trade Password row'); await has(/ID:/, 'My: the member ID'); await has(/Balance[\s\S]*Recharge/, 'My: Balance and Recharge boxes');
    // sheets
    await go('openMessagesSheet()'); await has(/Messages/, 'Messages page'); await go('closeSheet()');
    await go('openWalletSheet()'); await has(/Bind Bank Address/, 'Wallet: Bind Bank Address'); await has(/Add Wallet/, 'Wallet: Add Wallet'); await go('closeSheet()');
    await go("openBalanceRecordSheet('all')"); await has(/All[\s\S]*Recharge[\s\S]*Withdraw/, 'Balance Record: the three tabs'); await has(/No Records/, 'Balance Record: No Records');
    // every kind of money record shows in All (profit, commission, treasure, check-in, gift, purchase...), named and signed; Recharge only the real deposits
    await p.evaluate(() => { const t = (type, amount, o) => Object.assign({ type, amount, status: 'success', createdAt: { seconds: 1800000000 - (t.n = (t.n || 0) + 1) } }, o || {}); STATE.transactions = [t('cashback', 90000), t('commission', 6000), t('promocode', 250), t('checkin', 500), t('investment', -30000), t('admin_credit', 1000), t('deposit', 30000, { status: 'failed' }), t('withdraw', -20000, { status: 'pending' }), t('welcome_bonus', 5500), t('team_reward', 100), t('referral_target', 700), t('some_new_kind', 5)]; _snRecTab = 'all'; snPaintRec(); });
    const recAll = await p.evaluate(() => document.getElementById('snRec').innerText);
    for (const w of ['Profit', 'Commission', 'Treasure', 'Check-in', 'Purchase', 'Gift', 'Deposit', 'Withdraw', 'Bonus', 'Team reward', 'Reward', 'Some new kind']) ok(recAll.includes(w), 'Records All shows ' + w, recAll.slice(0, 200));
    ok(await p.evaluate(() => { const cards = [...document.querySelectorAll('#snRec .sn-rc')]; const pick = n => cards.find(c => c.querySelector('b').textContent === n); return pick('Profit').querySelector('em').textContent.startsWith('+') && pick('Purchase').querySelector('em').textContent.startsWith('-') && pick('Withdraw').querySelector('em').textContent.startsWith('-') && pick('Commission').querySelector('em').textContent.startsWith('+'); }), 'income is shown with + and purchases and withdrawals with -');
    await p.evaluate(() => { _snRecTab = 'recharge'; snPaintRec(); });
    ok(await p.evaluate(() => { const n = [...document.querySelectorAll('#snRec .sn-rc b')].map(b => b.textContent); return n.length === 1 && n[0] === 'Deposit'; }), 'Recharge lists only real deposits');
    await p.evaluate(() => { STATE.transactions = []; });
    await go('closeSheet()');
    await go('openWithdrawSheet()'); await has(/Amount[\s\S]*Balance/, 'Withdraw: Amount, Balance'); ok(!/Withdrawal Password/i.test(await p.evaluate(() => document.body.innerText)) && !(await p.$('#witPin')), 'Withdraw: no password box'); await has(/Fee \(15%\)/, 'Withdraw: Fee (15%)'); await has(/Bind Bank Card/, 'Withdraw: Bind Bank Card'); await has(/Minimum withdrawal amount is FCFA 140/, 'Withdraw: minimum FCFA 140'); await go('closeSheet()');
    await go('openChestSheet()'); await has(/Mystery Treasure/, 'Chest: Mystery Treasure'); await has(/Open Chest/, 'Chest: Open Chest');
    await p.click('.sn-open'); await sleep(800); ok(/treasure chest key/i.test(await p.evaluate(() => (document.getElementById('snToast') || {}).textContent || '')), 'Chest: an empty key says to enter the key'); await go('closeSheet()');
    await go('openChangeLoginPasswordSheet()'); await has(/Enter old password/, 'Change login password'); await go('closeSheet()');
    await go('openDownloadPage()'); await has(/Download Now/, 'Download APP: Download Now'); await go('closeSheet()');
    // The white page cover lifts with a fade (it does not vanish in one frame): some frames are between solid and gone.
    const fadeVals = await p.evaluate(async () => { snCover('list', false); await new Promise(r => setTimeout(r, 630)); const v = []; for (let i = 0; i < 40; i++) { await new Promise(r => requestAnimationFrame(r)); const c = document.getElementById('snCover'); v.push(!c || getComputedStyle(c).display === 'none' ? 0 : +getComputedStyle(c).opacity); } return v; });
    ok(fadeVals.some(v => v > 0.05 && v < 0.95) && fadeVals[fadeVals.length - 1] === 0, 'the page cover fades away smoothly and is gone at the end', fadeVals.map(v => v.toFixed(2)).join(' '));
    // English mode must never show a French word, and the phone message names the real rule (a leading 0 is dropped).
    const pe = await p.evaluate(() => (typeof phoneErrorText === 'function' ? phoneErrorText() : ''));
    ok(/^Enter 9 digits starting with 6$/.test(pe), 'phone error is English and names the rule', pe);
    const frWords = await p.evaluate(() => (document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').match(/Annuler|Confirmer|chiffres/g) || []));
    ok(frWords.length === 0, 'no French word in the English page markup', frWords.slice(0, 3));
    // The start-up loader must never restart: showLoadingScreen() while it is up resumes, it does not drop back to 0%.
    const ld = await p.evaluate(async () => {
      const ls = document.getElementById('loadingScreen'); const pct = () => parseInt((document.getElementById('ldPct') || {}).textContent) || 0;
      let restarts = 0; const orig = window._snackLoaderRestart; window._snackLoaderRestart = function () { restarts++; return orig && orig.apply(this, arguments); };
      ls.style.display = 'flex'; const before = pct(); showLoadingScreen(); const after = pct();
      window._snackLoaderRestart = orig; hideLoadingScreen && hideLoadingScreen();
      return { restarts, before, after };
    });
    ok(ld.restarts === 0, 'showLoadingScreen() while the loader is up does not restart it', ld);
    ok(!(await p.$('#regTradePin')), 'Create Account: no withdrawal password box');
    ok(errs.length === 0, 'no page throws an error', errs.slice(0, 3));
  } finally { await b.close(); }
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-ui OK (' + checks + ' checks)');
})().catch(e => { console.log('ERROR', e.message.slice(0, 300), out.slice(-300)); fails++; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} front.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0); });
