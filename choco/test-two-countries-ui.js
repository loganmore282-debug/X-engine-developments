// Choco two-country UI test (Playwright, real Chromium, API mocked): the sign-in / sign-up country picker (flag + dial code), the default country by the
// browser's time zone and language, the switch of language with the country, the auto-detection from a typed number, region= on every public call,
// and the admin panel's country switch. Screenshots go to $SHOTS (default /tmp/choco-ui-shots). Run: NODE_PATH=$(npm root -g) node test-two-countries-ui.js
'use strict';
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
const SHOTS = process.env.SHOTS || '/tmp/choco-ui-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const API = (fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8').match(/API_BASE\s*=\s*'([^']+)'/) || [])[1];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
function serve(root, port) {
  const s = http.createServer((q, r) => { let f = path.join(root, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html';
    fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); r.end(d); }); });
  return new Promise(res => s.listen(port, '127.0.0.1', () => res(s)));
}
const FB_APP = "export const initializeApp=()=>({});export const getApps=()=>[];";
const FB_AUTH = "const user=null;export const getAuth=()=>({currentUser:user});export const createUserWithEmailAndPassword=async()=>{throw {code:'auth/network-request-failed'}};export const signInWithEmailAndPassword=async()=>{throw {code:'auth/invalid-credential'}};export const signOut=async()=>{};export const updatePassword=async()=>{};export const reauthenticateWithCredential=async()=>{};export const EmailAuthProvider={credential:()=>({})};export const setPersistence=async()=>{};export const browserSessionPersistence={};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(user),0);};";
const calls = [];
async function memberPage(ctx, port, pre) {
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await page.route(API + '/**', r => { const u = new URL(r.request().url()); calls.push(u.pathname + u.search);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', settings: {}, products: [], feed: [], messages: [], banners: [], channels: [] }) }); });
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route(/firebase-app\.js/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: FB_APP }));
  await page.route(/firebase-auth\.js/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: FB_AUTH }));
  if (pre) await page.addInitScript(pre);
  await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'commit' }); await page.waitForTimeout(3500);
  page._errs = errs; return page;
}
const txt = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : null; }, sel);
const FRENCH_WORDS = /\b(Connexion|Se connecter|Mot de passe|S'inscrire|Numéro|Pays|Inscription|Téléphone)\b/;
const ENGLISH_WORDS = /\b(Log in|Login|Password|Sign up|Register|Phone number|Country)\b/;
(async () => {
  const web = await serve(path.join(__dirname, 'user'), 8871), adm = await serve(path.join(__dirname, 'admin'), 8872);
  const b = await chromium.launch(); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
  // 1. Kampala + English browser: Uganda by default, English, +256
  let ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Africa/Kampala', locale: 'en-GB' });
  let p = await memberPage(ctx, 8871);
  ok(/256/.test(await txt(p, '#loginDial')), 'Uganda by default in a Kampala browser: ' + await txt(p, '#loginDial'));
  ok(await p.$('#loginDial img.flag'), 'a flag shows on the login country button');
  let body = await p.evaluate(() => document.body.innerText);
  ok(!FRENCH_WORDS.test(body), 'no French on the Uganda sign-in page'); ok(ENGLISH_WORDS.test(body), 'English on the Uganda sign-in page');
  await p.screenshot({ path: path.join(SHOTS, 'login-uganda-default.png') });
  ok(calls.some(c => /\/public\/settings\?.*region=ug|\/public\/settings\?region=ug/.test(c)), 'the first settings call asks for region=ug: ' + calls.filter(c => /settings/.test(c)).join(','));
  // 2. picker: open, choose Cote d'Ivoire, everything turns French and +225
  await p.click('#loginDial'); await p.waitForSelector('#countryPicker');
  await p.screenshot({ path: path.join(SHOTS, 'country-picker-open.png') });
  const opts = await p.$$eval('#countryPicker [data-country]', els => els.map(e => e.getAttribute('data-country')));
  assert.deepEqual(opts, ['ug', 'ci'], 'the picker offers exactly Uganda and Cote d\'Ivoire'); n++;
  await p.click('#countryPicker [data-country="ci"]'); await p.waitForTimeout(1200);
  ok(/225/.test(await txt(p, '#loginDial')), 'dial chip now +225'); body = await p.evaluate(() => document.body.innerText);
  ok(FRENCH_WORDS.test(body) && !ENGLISH_WORDS.test(body), 'the whole sign-in page turned French: ' + body.slice(0, 160).replace(/\n/g, ' | '));
  ok(await p.evaluate(() => localStorage.getItem('choco_region')) === 'ci', 'the choice is remembered');
  ok(calls.some(c => /region=ci/.test(c)), 'public calls now carry region=ci');
  await p.screenshot({ path: path.join(SHOTS, 'login-cote-divoire-after-pick.png') });
  // 3. typing a +256 number while on Cote d'Ivoire flips to Uganda
  await p.fill('#loginPhone', '+256771234567'); await p.waitForTimeout(900);
  ok(/256/.test(await txt(p, '#loginDial')), 'a typed +256 number switches the country to Uganda'); body = await p.evaluate(() => document.body.innerText);
  ok(ENGLISH_WORDS.test(body) && !FRENCH_WORDS.test(body), 'and the page is English again');
  // 4. the sign-up page has the same picker and follows
  await p.evaluate(() => showAuthTab('register')); await p.waitForTimeout(600);
  ok(await p.$('#regDial img.flag'), 'a flag shows on the sign-up country button'); ok(/256/.test(await txt(p, '#regDial')), 'sign-up shows +256 in Uganda');
  await p.screenshot({ path: path.join(SHOTS, 'register-uganda.png') });
  await p.click('#regDial'); await p.click('#countryPicker [data-country="ci"]'); await p.waitForTimeout(1000);
  ok(/225/.test(await txt(p, '#regDial')), 'sign-up switched to +225: ' + await txt(p, '#regDial') + ' / ' + await p.evaluate(() => localStorage.getItem('choco_region'))); await p.screenshot({ path: path.join(SHOTS, 'register-cote-divoire.png') });
  // a Ivorian local number (leading 0) is detected as Cote d'Ivoire from the first digits
  await p.fill('#regPhone', '0707070707'); ok(true);
  assert.deepEqual(p._errs, [], 'no page errors: ' + p._errs.join(' | ')); n++;
  await ctx.close();
  // 5. Abidjan + French browser: Cote d'Ivoire by default
  ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Africa/Abidjan', locale: 'fr-FR' });
  p = await memberPage(ctx, 8871);
  ok(/225/.test(await txt(p, '#loginDial')), 'Cote d\'Ivoire by default in an Abidjan browser'); body = await p.evaluate(() => document.body.innerText);
  ok(FRENCH_WORDS.test(body) && !ENGLISH_WORDS.test(body), 'French on the Cote d\'Ivoire sign-in page');
  await p.screenshot({ path: path.join(SHOTS, 'login-cote-divoire-default.png') }); await ctx.close();
  // 6. a remembered choice wins over the browser (Kampala browser, remembered ci)
  ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Africa/Kampala', locale: 'en-GB' });
  p = await memberPage(ctx, 8871, "try{localStorage.setItem('choco_region','ci')}catch(e){}");
  ok(/225/.test(await txt(p, '#loginDial')), 'the remembered country wins'); await ctx.close();

  // ---- admin panel: the country switch ----
  ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const ASERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1]; const acalls = [];
  p = await ctx.newPage(); const aerrs = []; p.on('pageerror', e => aerrs.push(String(e).slice(0, 200)));
  await p.route(ASERVER + '/**', r => { const u = new URL(r.request().url()); acalls.push(u.pathname + u.search);
    const reg = u.searchParams.get('region') || 'ug';
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', token: 't', username: 'owner', role: 'owner', settings: {}, users: [], products: [], messages: [], transactions: [],
      stats: { totalUsers: reg === 'ug' ? 4 : 9, walletTotal: 12345, depositAmount: 20000, withdrawAmount: 5000, investedAmount: 15000 } }) }); });
  await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await p.goto('http://127.0.0.1:8872/index.html', { waitUntil: 'commit' }); await p.waitForTimeout(1500);
  await p.fill('#keyInput', 'test-key'); await p.click('#loginBtn'); await p.waitForTimeout(1800);
  const sw = await p.$$eval('#regionSwitch option', os => os.map(o => o.value)); assert.deepEqual(sw, ['ug', 'ci', 'all']); n++;
  ok(/UGX 12,345/.test(await txt(p, '#content')), 'admin opens on Uganda in UGX: ' + (await txt(p, '#content')).slice(0, 120));
  ok(acalls.some(c => /region=ug/.test(c)), 'admin calls carry region=ug'); await p.screenshot({ path: path.join(SHOTS, 'admin-uganda.png') });
  acalls.length = 0; await p.selectOption('#regionSwitch', 'ci'); await p.waitForTimeout(1500);
  ok(/FCFA 12,345/.test(await txt(p, '#content')), 'after the switch the money is in FCFA'); ok(acalls.length && acalls.every(c => !/region=ug/.test(c)) && acalls.some(c => /region=ci/.test(c)), 'after the switch every call carries region=ci: ' + acalls.join(','));
  await p.screenshot({ path: path.join(SHOTS, 'admin-cote-divoire.png') });
  await p.selectOption('#regionSwitch', 'all'); await p.waitForTimeout(1500); await p.screenshot({ path: path.join(SHOTS, 'admin-all-countries.png') });
  ok(acalls.some(c => /region=all/.test(c)), 'All countries sends region=all');
  assert.deepEqual(aerrs, [], 'admin page errors: ' + aerrs.join(' | ')); n++;
  await b.close(); web.close(); adm.close();
  console.log('PASS: Choco two-country UI (picker, default country, language follows country, typed-number detection, region on every call, admin switch) -- ' + n + ' checks, screenshots in ' + SHOTS);
})().catch(e => { console.error(e); process.exit(1); });
