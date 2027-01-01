/* CHRONOVA ON THE VPS, IN A REAL BROWSER
   Starts the REAL nginx (config from deploy/make-nginx.js), the REAL server on a fresh VPS database, and opens the VPS builds (vps/ and vps-admin/) in
   Chromium through nginx, the way a member's phone and the owner's phone will. Only Google's two Firebase files are replaced by a fake sign-in
   (the sandbox has no internet and no real Firebase project); everything else is real. Proves:
     - the VPS build is not stopped by the domain lock (the EdgeOne page only runs on its own domains),
     - every API call goes to the SAME address under /k7x2/ (none to the old Render server),
     - a member can sign in and see the main screen, and a protected call (the account) works through nginx,
     - the admin panel loads from its secret path, signs in with the admin key, and its calls also go to /k7x2/,
     - neither page raises a script error.
   Skipped (exit 0) when nginx or Playwright is missing.     Run:  node test-vps-browser.js        (exits 0 = all green) */
'use strict';
const { spawn, spawnSync, execSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

if (process.argv[2] === 'server') { require('./server.js'); return; }   // the real server on the VPS database (its own sign-in; no Firebase)
const NGINX = (spawnSync('sh', ['-c', 'command -v nginx']).stdout || '').toString().trim();
let chromium = null; try { chromium = require(execSync('npm root -g').toString().trim() + '/playwright').chromium; } catch (_) { try { chromium = require('playwright').chromium; } catch (_) {} }
if (!NGINX || !chromium) { console.log('SKIPPED: nginx or Playwright is not installed on this machine.'); process.exit(0); }
for (const f of ['vps/index.html', 'vps-admin/index.html']) if (!fs.existsSync(path.join(__dirname, f))) { console.error('MISSING ' + f); process.exit(1); }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'chronova-browser-'));
const API_PORT = 3992, WEB_PORT = 18133, ADMIN_PATH = 'Hq3m8vz5';
const WEB = 'http://127.0.0.1:' + WEB_PORT;
// The browser reaches nginx under a made-up domain (mapped to 127.0.0.1 below): the EdgeOne build's domain lock lets localhost through, so only a
// foreign host name proves that the VPS build's lock is really off.
const SITE = 'http://chronova-vps.test:' + WEB_PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 300) : '')); } }
let server, nginx, browser;
const stop = async () => { try { browser && await browser.close(); } catch (_) {} try { nginx && spawnSync(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-s', 'stop']); } catch (_) {} try { server && server.kill('SIGTERM'); } catch (_) {} await sleep(800); fs.rmSync(TMP, { recursive: true, force: true }); };

(async () => {
  process.env.CHRONOVA_DATA_DIR = path.join(TMP, 'data'); process.env.CHRONOVA_BACKUP_DIR = path.join(TMP, 'bak');
  require('./dbengine').initFresh('chronova', {});
  server = spawn(process.execPath, [__filename, 'server'], { cwd: __dirname, stdio: 'ignore', env: Object.assign({}, process.env, {
    ADMIN_KEY: 'test-admin-key', PORT: String(API_PORT), BIND_HOST: '127.0.0.1',
    DEPLOY_WEBHOOK_SECRET: 'x', DEPLOY_GIT_DIR: path.join(TMP, 'nogit'), DEPLOY_APP_DIR: path.join(TMP, 'nogit') }) });
  const gen = spawnSync(process.execPath, [path.join(__dirname, 'deploy/make-nginx.js'), 'dev', ADMIN_PATH], { env: Object.assign({}, process.env, { CHRONOVA_ROOT: __dirname, CHRONOVA_API_PORT: String(API_PORT), CHRONOVA_DEV_PORT: String(WEB_PORT) }) });
  fs.writeFileSync(path.join(TMP, 'site.conf'), gen.stdout.toString().replace(/^\s*listen \[::\][^\n]*\n/gm, ''));
  fs.writeFileSync(path.join(TMP, 'nginx.conf'), `user root;\nworker_processes 1;\npid ${TMP}/nginx.pid;\nerror_log ${TMP}/error.log;\nevents { worker_connections 256; }\nhttp {\n  include /etc/nginx/mime.types;\n  access_log ${TMP}/access.log;\n  client_body_temp_path ${TMP}/body; proxy_temp_path ${TMP}/proxy; fastcgi_temp_path ${TMP}/fc; uwsgi_temp_path ${TMP}/uw; scgi_temp_path ${TMP}/sc;\n  include ${TMP}/site.conf;\n}\n`);
  nginx = spawn(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-g', 'daemon off;'], { stdio: 'ignore' });
  let up = false; for (let i = 0; i < 80 && !up; i++) { try { const r = await fetch(WEB + '/k7x2/health'); up = r.ok; } catch (_) {} if (!up) await sleep(250); }
  check('nginx and the server are up', up); if (!up) { await stop(); process.exit(1); }
  const adminCall = async (p, body) => (await fetch(WEB + '/k7x2' + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ adminKey: 'test-admin-key' }, body)) })).json();

  browser = await chromium.launch({ args: ['--host-resolver-rules=MAP chronova-vps.test 127.0.0.1'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const urls = [], errs = [];
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(SITE)) return route.continue();
    urls.push('OUTSIDE ' + u); return route.abort();   // nothing may be fetched from anywhere else (no Google, no Render)
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push('member: ' + String(e).slice(0, 200)));
  page.on('request', r => { const u = r.url(); if (u.startsWith(SITE) && /\/k7x2\//.test(u)) urls.push(new URL(u).pathname); });

  console.log('\n── The member app: a real sign-up, on this server\'s own sign-in');
  const mainShown = pg => pg.waitForFunction(() => !document.getElementById('mainView').classList.contains('hidden'), { timeout: 20000 }).then(() => true, () => false);
  await page.goto(SITE + '/');
  let shown = true; try { await page.waitForSelector('#liPhone', { timeout: 20000 }); } catch (_) { shown = false; }
  check('the sign-in page appears on a foreign domain name (the VPS build has no domain lock)', shown);
  // Sign-up needs an invitation code now: make a referrer first (through the API) and use its code.
  const apiPost = async (p, b, t) => (await fetch((typeof WEB !== 'undefined' ? WEB : SITE) + '/k7x2' + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: JSON.stringify(b) })).json();
  const refReg = await apiPost('/auth/register', { phone: '771000777', password: 'secret12' });
  const refProf = await apiPost('/account/create-profile', { phone: '0771000777' }, refReg.customToken);
  const INVITE = refProf.username;
  await page.click('#toRegister'); await sleep(500);
  await page.fill('#rgPhone', '771000001'); await page.fill('#rgPass', 'secret12'); await page.fill('#rgPass2', 'secret12'); await page.fill('#rgRef', INVITE); await page.click('#rgSubmit');
  check('a new member signs up through the form and reaches the main screen', await mainShown(page));
  await sleep(2500);
  const sess = await page.evaluate(() => JSON.parse(localStorage.getItem('chr_session_v1') || 'null'));
  check('the browser keeps Chronova\'s own session (a token that starts lt_)', !!sess && /^lt_/.test(sess.token || '') && !!sess.uid, sess && Object.keys(sess));
  check('the app called the API under /k7x2/ on the same address', urls.some(u => u.startsWith('/k7x2/')), urls.slice(0, 6));
  check('the sign-up and the account call worked through nginx', urls.some(u => /^\/k7x2\/auth\/register/.test(u)) && urls.some(u => /^\/k7x2\/account/.test(u)), urls.slice(0, 8));
  check('nothing was fetched from Google, the old Render server or any outside address', !urls.some(u => u.startsWith('OUTSIDE')), urls.filter(u => u.startsWith('OUTSIDE')).slice(0, 4));
  await adminCall('/admin/deposit', { userId: sess.uid, amount: 50000, note: 'seed' });
  await page.reload(); check('after a reload the member is still signed in (the session is kept)', await mainShown(page));
  await sleep(1500); await page.click('.tab-btn[data-tab="account"]'); await sleep(1800);
  const bal = await page.evaluate(() => document.body.innerText);
  check('the member\'s balance is on the Account tab (UGX 50,000 seeded + the 5,000 welcome bonus), read through nginx and the VPS database', /UGX 55,000/.test(bal), bal.slice(0, 200));

  console.log('\n── Sign in again from another phone, change the password, wrong password');
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx2.route('**/*', route => { const u = route.request().url(); if (u.startsWith(SITE)) return route.continue(); urls.push('OUTSIDE ' + u); return route.abort(); });
  const p2 = await ctx2.newPage(); p2.on('pageerror', e => errs.push('member2: ' + String(e).slice(0, 200)));
  await p2.goto(SITE + '/'); await p2.waitForSelector('#liPhone', { timeout: 20000 });
  await p2.fill('#liPhone', '771000001'); await p2.fill('#liPass', 'wrong-password'); await p2.click('#liSubmit'); await sleep(2500);
  const errTxt = await p2.evaluate(() => (document.getElementById('authErr') || {}).innerText || '');
  check('a wrong password shows "Incorrect phone or password"', /Incorrect phone or password/i.test(errTxt), errTxt);
  check('and the member is not let in', !(await p2.evaluate(() => !document.getElementById('mainView').classList.contains('hidden'))));
  await p2.fill('#liPass', 'secret12'); await p2.click('#liSubmit');
  check('the right password signs in on the second phone', await mainShown(p2));
  await sleep(2000); await p2.click('.tab-btn[data-tab="account"]'); await sleep(1500);
  await p2.click('#mnPassword'); await sleep(1200);
  await p2.fill('#pwCur', 'secret12'); await p2.fill('#pwNew', 'newsecret34'); await p2.fill('#pwNew2', 'newsecret34'); await p2.click('#mSubmit'); await sleep(2500);
  check('the member changes the password in the app', /Password updated/i.test(await p2.evaluate(() => document.body.innerText)));
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx3.route('**/*', route => { const u = route.request().url(); if (u.startsWith(SITE)) return route.continue(); urls.push('OUTSIDE ' + u); return route.abort(); });
  const p3 = await ctx3.newPage(); p3.on('pageerror', e => errs.push('member3: ' + String(e).slice(0, 200)));
  await p3.goto(SITE + '/'); await p3.waitForSelector('#liPhone', { timeout: 20000 });
  await p3.fill('#liPhone', '771000001'); await p3.fill('#liPass', 'secret12'); await p3.click('#liSubmit'); await sleep(2500);
  check('the OLD password no longer works', !(await p3.evaluate(() => !document.getElementById('mainView').classList.contains('hidden'))));
  await p3.fill('#liPass', 'newsecret34'); await p3.click('#liSubmit');
  check('the NEW password works', await mainShown(p3));
  await page.reload(); await sleep(3500);
  check('the first phone, signed in before the change, is signed out by it', await page.evaluate(() => !document.getElementById('authView') || !document.getElementById('authView').classList.contains('hidden')));

  console.log('\n── Pictures are downloaded once, then kept by the phone');
  // A real, valid 1x1 PNG followed by 300 kB of padding (decoders ignore bytes after the end of the image), so the browser really decodes it.
  const PIC = 'data:image/png;base64,' + Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'), Buffer.alloc(300 * 1024, 7)]).toString('base64');
  let rr = await adminCall('/admin/banners/set', { key: 'bannerHero', url: PIC });
  check('(set-up) a 300 kB home banner is saved', rr.status === 'success', rr);
  rr = await adminCall('/admin/products/save', { key: 'wa', label: 'Watch A', price: 30000, cycle: 8, image: PIC });
  check('(set-up) a product with a 300 kB picture is saved', rr.status === 'success', rr);
  // No request interception on this one: Playwright switches the browser's cache OFF whenever routes are set, which would hide what we want to see.
  const ctx4 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p4 = await ctx4.newPage(); p4.on('pageerror', e => errs.push('member4: ' + String(e).slice(0, 200)));
  const sizes = {}; p4.on('response', async r => { const u = new URL(r.url()); if (/^\/k7x2\/(products|settings\/public)$/.test(u.pathname)) { try { sizes[u.pathname] = Math.max(sizes[u.pathname] || 0, (await r.body()).length); } catch (_) {} } });
  const imgLog = () => { try { return fs.readFileSync(path.join(TMP, 'access.log'), 'utf8').split('\n').filter(l => /GET \/k7x2\/img\//.test(l)); } catch (_) { return []; } };
  await p4.goto(SITE + '/'); await p4.waitForSelector('#liPhone', { timeout: 20000 });
  await p4.fill('#liPhone', '771000001'); await p4.fill('#liPass', 'newsecret34'); await p4.click('#liSubmit');
  check('a member opens the app', await mainShown(p4));
  await sleep(2500); await p4.click('.tab-btn[data-tab="products"]'); await sleep(2500);
  const firstLoad = imgLog().length;
  check('the first visit downloads the banner and the product picture (at least two picture requests reached the server)', firstLoad >= 2, imgLog());
  check('the product picture on screen is really decoded (not a broken image)', await p4.evaluate(() => { const i = document.querySelector('img[src*="/k7x2/img/product/"]'); return !!i && i.complete && i.naturalWidth === 1; }));
  check('the home banner and product addresses carry a fingerprint (?v=) and sit under /k7x2/', imgLog().every(l => /GET \/k7x2\/img\/(banner|product)\/[A-Za-z0-9_.%-]+\?v=[0-9a-f]{12} /.test(l)), imgLog());
  check('/products and /settings/public are small now (each under 8 kB; they carried the pictures before: over 300 kB each)', (sizes['/k7x2/products'] || 0) > 0 && sizes['/k7x2/products'] < 8000 && sizes['/k7x2/settings/public'] < 8000, sizes);
  await p4.reload(); check('the member reopens the app', await mainShown(p4));
  await sleep(2500); await p4.click('.tab-btn[data-tab="products"]'); await sleep(2500);
  await sleep(5000);   // the app also re-reads its settings in the background every few seconds
  check('reopening the app and waiting through the background refreshes sends NO new picture request to the server (the phone kept them)', imgLog().length === firstLoad, [firstLoad, imgLog().length]);
  check('the product picture is still on screen after the reopen', await p4.evaluate(() => { const i = document.querySelector('img[src*="/k7x2/img/product/"]'); return !!i && i.complete && i.naturalWidth === 1; }));
  await ctx4.close();

  console.log('\n── The admin panel');
  const ap = await ctx.newPage();
  ap.on('pageerror', e => errs.push('admin: ' + String(e).slice(0, 200)));
  const adminUrls = []; ap.on('request', r => { const u = r.url(); if (u.startsWith(SITE) && /\/k7x2\//.test(u)) adminUrls.push(new URL(u).pathname); });
  await ap.goto(SITE + '/' + ADMIN_PATH + '/');
  let login = true; try { await ap.waitForSelector('#keyInput', { timeout: 15000 }); } catch (_) { login = false; }
  check('the admin sign-in appears at the secret path', login);
  await ap.fill('#keyInput', 'test-admin-key'); await ap.click('#loginBtn');
  let shell = true; try { await ap.waitForFunction(() => !document.getElementById('shell').classList.contains('hidden'), { timeout: 15000 }); } catch (_) { shell = false; }
  check('the admin key signs in and the panel opens', shell);
  await sleep(2000);
  check('the panel\'s calls go to /k7x2/admin/ on the same address', adminUrls.some(u => /^\/k7x2\/admin\//.test(u)), adminUrls.slice(0, 5));
  const apProject = await ap.evaluate(() => typeof FIREBASE_CONFIG === 'undefined' ? 'n/a' : FIREBASE_CONFIG.projectId).catch(() => 'n/a');
  check('the panel\'s push settings use the shared notification project (chnpetrol), not the old sign-in project', apProject === 'chnpetrol', apProject);
  check('no script error on any page', errs.length === 0, errs);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  await stop(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.error('SUITE CRASH:', e); await stop(); process.exit(1); });
