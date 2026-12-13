'use strict';
// French: the member app in French (phone saved as French) -- the words, the EN/FR pill, the picker, the FCFA symbol, and back to English.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snack-ui-')), BACK = 3900 + Math.floor(Math.random() * 90), FRONT = 3990 + Math.floor(Math.random() * 90), KEY = 'ui-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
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
    const go = async fn => { await p.evaluate(fn => { (0, eval)(fn); }, fn); await sleep(1100); };
    const A = (pth, bd) => fetch(base + pth, { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(bd || {}) }).then(r => r.json()).catch(() => ({}));
    await A('/admin/products/save', { products: [{ key: 'vip1', name: 'vip-1', price: 780, cycle: 30, multiplier: 5.384615384615385, buyLimit: 3, order: 0, vip: 1 }] });
    await A('/admin/settings/update', { settings: { telegramGroup: 'https://t.me/snackgroup' } });
    await ctx.addInitScript(() => { try { localStorage.setItem('snack_lang', 'fr'); } catch (e) {} });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500);
    await has(/Connexion/i, 'login page in French'); ok(/Numéro de téléphone/.test(await p.evaluate(() => document.getElementById('loginPhone').placeholder)), 'phone placeholder in French'); await has(/\+225/, 'the Côte d\'Ivoire code +225 shows');
    ok(/FR/.test(await p.evaluate(() => document.querySelector('#langBtn b').textContent)), 'the pill says FR');
    await p.evaluate(() => showAuthTab('register')); await sleep(400); await has(/Créer un compte/, 'Create Account in French'); await has(/J'ai déjà un compte/, 'I already have an account in French');
    const ot = await (await fetch(base + '/auth/otp')).json();
    const su = await (await fetch(base + '/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '0711223344', password: 'secret12', otpId: ot.id, otp: ot.code }) })).json();
    await fetch(base + '/register', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + su.token }, body: JSON.stringify({ referralCode: '', pin: '123456', phone: '0711223344' }) });
    await p.evaluate(() => showAuthTab('login')); await p.fill('#loginPhone', '0711223344'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 25000 }); await sleep(2500);
    await has(/Rejoindre le groupe[\s\S]*|[\s\S]*Snack/, 'the welcome popup shows only the app name'); await has(/^(?![\s\S]*Bienvenue sur Snack)/, 'the welcome popup has no "Bienvenue sur" in its title'); await has(/Rejoindre le groupe/, 'Join group in French');
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} }); await sleep(500);
    await has(/Recharge[\s\S]*Retrait[\s\S]*Canal[\s\S]*Service/, 'Home: the four round actions in French'); await has(/Acheter/, 'Buy now in French'); await has(/Accueil[\s\S]*Revenus[\s\S]*Partager[\s\S]*Équipe[\s\S]*Moi/, 'the bottom bar in French');
    ok(/FCFA/.test(await p.evaluate(() => (document.querySelector('.sn-quick') || {}).innerText || '')), 'the Recharge circle says FCFA (not Br)');
    ok(!/\bBr\b/.test(await text()), 'no Br anywhere');
    ok(/FR/.test(await p.evaluate(() => document.querySelector('.sn-en b').textContent)), 'the Home pill says FR');
    await go('openWithdrawSheet()'); await has(/Montant[\s\S]*Solde[\s\S]*Mot de passe de retrait/, 'Withdraw in French'); await has(/Frais \(15 %\)/, 'the fee line in French'); await go('closeSheet()');
    await go('openDepositFormSheet()'); await has(/Disponible : FCFA/, 'Recharge: Available in French'); await has(/Payer/, 'Pay button in French'); await go('closeSheet()');
    await go("showPage('network')"); await has(/Équipe niv\. 1/, 'Team in French'); await go("showPage('home')");
    // a server message arrives in French too
    await p.evaluate(() => { try { notify('Insufficient balance, you have FCFA 0'); } catch (e) {} }); await sleep(500); await has(/Solde insuffisant, vous avez FCFA 0/, 'a server message is translated');
    // the picker: switch to English and back
    await go('openLangSheet()'); await has(/English[\s\S]*Français/, 'the picker lists English and Français'); await p.evaluate(() => setLang('en')); await sleep(800); await go('closeSheet()');
    await has(/Home[\s\S]*Income[\s\S]*Share[\s\S]*Team[\s\S]*My/, 'back to English'); ok(/EN/.test(await p.evaluate(() => document.querySelector('.sn-en b').textContent)), 'the pill says EN again');
    await p.evaluate(() => setLang('fr')); await sleep(800); await has(/Accueil/, 'and French again');
    ok(errs.length === 0, 'no page throws an error', errs.slice(0, 3));
  } finally { await b.close(); }
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'snack-french OK (' + checks + ' checks)');
})().catch(e => { console.log('ERROR', e.message.slice(0, 300), out.slice(-300)); fails++; }).finally(() => { try { child.kill('SIGKILL'); } catch (_) {} front.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0); });
