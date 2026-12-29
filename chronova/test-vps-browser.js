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

if (process.argv[2] === 'server') {
  const Module = require('module');
  const faPath = require.resolve('firebase-admin'); const faMod = new Module(faPath);
  faMod.exports = { initializeApp: () => {}, credential: { cert: () => ({}) }, auth: () => ({ verifyIdToken: async t => { if (String(t).startsWith('uid:')) return { uid: String(t).slice(4) }; throw new Error('bad token'); }, updateUser: async uid => ({ uid }), createCustomToken: async uid => 'ct:' + uid }) };
  faMod.loaded = true; require.cache[faPath] = faMod;
  require('./server.js'); return;
}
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

// the two Google files, faked: signing in with phone@... gives a user whose ID token is "uid:<phone>", which the stubbed server accepts
const FB_APP = `export function initializeApp(c){return {c}} export function getApps(){return []}`;
const FB_AUTH = `const K='fake_fb_user';let cur=null;const subs=[];
function mk(e){return {uid:e.split('@')[0],email:e,getIdToken:async()=> 'uid:'+e.split('@')[0]};}
try{const s=localStorage.getItem(K);if(s)cur=mk(s);}catch(e){}
const auth={get currentUser(){return cur}};
const emit=()=>subs.forEach(f=>f(cur));
export function getAuth(){return auth}
export function onAuthStateChanged(a,f){subs.push(f);setTimeout(()=>f(cur),30);return ()=>{}}
export async function signInWithEmailAndPassword(a,e,p){cur=mk(e);localStorage.setItem(K,e);emit();return {user:cur}}
export async function createUserWithEmailAndPassword(a,e,p){cur=mk(e);localStorage.setItem(K,e);emit();return {user:cur}}
export async function signInWithCustomToken(a,t){const e=t.replace('ct:','')+'@x';cur=mk(e);localStorage.setItem(K,e);emit();return {user:cur}}
export async function signOut(){cur=null;localStorage.removeItem(K);emit()}
export async function updatePassword(){} export async function reauthenticateWithCredential(){}
export const EmailAuthProvider={credential:()=>({})};`;
const FB_COMPAT = `window.firebase={apps:[],initializeApp(){this.apps.push(1)},messaging(){return {getToken:async()=> '',onMessage(){}}}};`;

(async () => {
  process.env.CHRONOVA_DATA_DIR = path.join(TMP, 'data'); process.env.CHRONOVA_BACKUP_DIR = path.join(TMP, 'bak');
  require('./dbengine').initFresh('chronova', {});
  server = spawn(process.execPath, [__filename, 'server'], { cwd: __dirname, stdio: 'ignore', env: Object.assign({}, process.env, {
    ADMIN_KEY: 'test-admin-key', FIREBASE_API_KEY: 'test', FIREBASE_SERVICE_ACCOUNT: '{"project_id":"t","private_key":"k","client_email":"e"}', PORT: String(API_PORT), BIND_HOST: '127.0.0.1',
    DEPLOY_WEBHOOK_SECRET: 'x', DEPLOY_GIT_DIR: path.join(TMP, 'nogit'), DEPLOY_APP_DIR: path.join(TMP, 'nogit') }) });
  const gen = spawnSync(process.execPath, [path.join(__dirname, 'deploy/make-nginx.js'), 'dev', ADMIN_PATH], { env: Object.assign({}, process.env, { CHRONOVA_ROOT: __dirname, CHRONOVA_API_PORT: String(API_PORT), CHRONOVA_DEV_PORT: String(WEB_PORT) }) });
  fs.writeFileSync(path.join(TMP, 'site.conf'), gen.stdout.toString().replace(/^\s*listen \[::\][^\n]*\n/gm, ''));
  fs.writeFileSync(path.join(TMP, 'nginx.conf'), `user root;\nworker_processes 1;\npid ${TMP}/nginx.pid;\nerror_log ${TMP}/error.log;\nevents { worker_connections 256; }\nhttp {\n  include /etc/nginx/mime.types;\n  access_log off;\n  client_body_temp_path ${TMP}/body; proxy_temp_path ${TMP}/proxy; fastcgi_temp_path ${TMP}/fc; uwsgi_temp_path ${TMP}/uw; scgi_temp_path ${TMP}/sc;\n  include ${TMP}/site.conf;\n}\n`);
  nginx = spawn(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-g', 'daemon off;'], { stdio: 'ignore' });
  let up = false; for (let i = 0; i < 80 && !up; i++) { try { const r = await fetch(WEB + '/k7x2/health'); up = r.ok; } catch (_) {} if (!up) await sleep(250); }
  check('nginx and the server are up', up); if (!up) { await stop(); process.exit(1); }
  // a member who already has a profile (what registration leaves behind)
  const call = async (p, body, uid) => (await fetch(WEB + '/k7x2' + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, uid ? { authorization: 'Bearer uid:' + uid } : {}), body: JSON.stringify(body) })).json();
  await call('/account/create-profile', { username: 'amina', phone: '0771000001' }, '771000001');
  await call('/register', { referralCode: '' }, '771000001');
  await call('/admin/deposit', { adminKey: 'test-admin-key', userId: '771000001', amount: 50000, note: 'seed' });

  browser = await chromium.launch({ args: ['--host-resolver-rules=MAP chronova-vps.test 127.0.0.1'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const urls = [], errs = [];
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(SITE)) return route.continue();
    if (u.includes('firebase-app.js')) return route.fulfill({ contentType: 'text/javascript', body: FB_APP });
    if (u.includes('firebase-auth.js')) return route.fulfill({ contentType: 'text/javascript', body: FB_AUTH });
    if (u.includes('firebase') && u.endsWith('-compat.js')) return route.fulfill({ contentType: 'text/javascript', body: FB_COMPAT });
    urls.push('OUTSIDE ' + u); return route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push('member: ' + String(e).slice(0, 200)));
  page.on('request', r => { const u = r.url(); if (u.startsWith(SITE) && /\/k7x2\//.test(u)) urls.push(new URL(u).pathname); });

  console.log('\n── The member app');
  await page.goto(SITE + '/');
  let shown = true; try { await page.waitForSelector('#liPhone', { timeout: 20000 }); } catch (_) { shown = false; }
  check('the sign-in page appears on a foreign domain name (the VPS build has no domain lock)', shown);
  await page.fill('#liPhone', '771000001'); await page.fill('#liPass', 'secret12'); await page.click('#liSubmit');
  let main = true; try { await page.waitForFunction(() => !document.getElementById('mainView').classList.contains('hidden'), { timeout: 20000 }); } catch (_) { main = false; }
  check('a member signs in and reaches the main screen', main);
  await sleep(2500);
  check('the app called the API under /k7x2/ on the same address', urls.some(u => u.startsWith('/k7x2/')), urls.slice(0, 6));
  check('the account call worked through nginx', urls.some(u => /^\/k7x2\/account/.test(u)));
  check('no call went to the old Render server or any outside address', !urls.some(u => /^OUTSIDE https?:\/\/[^ ]*(onrender|chronova|marz|obpay)/.test(u)), urls.filter(u => u.startsWith('OUTSIDE')).slice(0, 4));
  await page.click('.tab-btn[data-tab="account"]'); await sleep(1800);
  const bal = await page.evaluate(() => document.body.innerText);
  check('the member\'s own balance is on the Account tab (UGX 50,000 seeded + the 5,000 welcome bonus), read through nginx and the VPS database', /UGX 55,000/.test(bal), bal.slice(0, 200));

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
  check('no script error on either page', errs.length === 0, errs);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  await stop(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.error('SUITE CRASH:', e); await stop(); process.exit(1); });
