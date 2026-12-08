'use strict';
// The app is Ethiopia only: ETB (birr), +251 numbers, the Addis Ababa clock (UTC+3), English, the flag on the sign-in number box, the wallet networks
// (Telebirr, M-Pesa, Commercial Bank of Ethiopia), and the Deposit page wired to BankPay. Real server (own database, child process).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-et-')), PORT = 4600 + Math.floor(Math.random() * 90), KEY = 'et-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const su = await J('POST', '/auth/signup', { phone: '9' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'), password: 'secret12' }); ok(su.s === 200 && su.j.token, 'an Ethiopian number signs up');
  const T = su.j.token; ok((await J('POST', '/register', { referralCode: '', pin: '123456' }, T)).s === 200, 'registration');
  const acct = (await J('GET', '/account', null, T)).j.account; ok(/^\+251[97]\d{8}$/.test(acct.phone), 'stored as +251 and nine digits: ' + acct.phone);
  const R = (await J('GET', '/account', null, T)).j.region;
  eq([R.name, R.currency, R.dialCode, R.utcOffsetMin, R.languages, R.defaultLang], ['Ethiopia', 'ETB', '251', 180, ['en', 'fr', 'am'], 'en'], 'the region is Ethiopia: ETB, +251, UTC+3, English, French and Amharic');
  // wallet networks
  const save = (network, phone) => J('POST', '/bank/save', { holder: 'Abebe Bekele', network, phone }, T), list = async () => (await J('GET', '/bank/list', null, T)).j.accounts;
  // M-Pesa and CBE are Unavailable by default (the owner's switch in Admin > Payment); this test checks their number formats, so it makes them available first
  eq((await fetch(base + '/admin/settings/update', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ settings: { unavailableWallets: [] } }) })).status, 200, 'the owner makes every payout wallet available for this check');
  eq((await save('Telebirr', '91 234 56 78')).s, 200, 'Telebirr saves'); let a = await list(); eq([a[0].network, a[0].phone], ['Telebirr', '+251912345678'], 'as a +251 number');
  eq((await save('M-Pesa', '0712345678')).s, 200, 'M-Pesa saves'); a = await list(); eq([a[0].network, a[0].phone], ['M-Pesa', '+251712345678'], 'as a +251 number');
  eq((await save('Commercial Bank of Ethiopia', '1000123456789')).s, 200, 'a Commercial Bank of Ethiopia account saves'); a = await list(); eq([a.length, a[0].network, a[0].phone], [1, 'Commercial Bank of Ethiopia', '1000123456789'], 'one wallet, the account number as typed');
  for (const [net, ph] of [['Telebirr', '12345'], ['Telebirr', '812345678'], ['M-Pesa', 'abc'], ['Wave', '771234567'], ['Orange Money', '771234567'], ['MTN Mobile Money', '771234567'], ['Commercial Bank of Ethiopia', '12']]) eq((await save(net, ph)).s, 400, 'refused: ' + net + ' ' + ph);
  // the app
  const mod = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8'), html = fs.readFileSync(path.join(__dirname, 'user-src/index.html'), 'utf8'), adm = fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8');
  { const ad = fs.readFileSync(path.join(__dirname, 'admin-src', 'index.html'), 'utf8'); // the admin's "Ethiopia time" is really Addis Ababa (UTC+3), not UTC (it once ran 3 hours behind)
    ok(/function ethDate\(ms\)[^\n]*ETH_OFF_MS/.test(ad) && /function refreshWitNow\(\)\{[\s\S]{0,400}ethDate\(\)/.test(ad) && /function pdfStamp\(\)\{ const d = ethDate\(\)/.test(ad) && /timeZone:'Africa\/Addis_Ababa'/.test(ad), 'the admin shows Ethiopia time as UTC+3 everywhere'); }
  ok(/var REGION = \{ key: 'et', name: 'Ethiopia', currency: 'ETB', dialCode: '251'/.test(mod) && /var LANG = 'en';/.test(mod), 'the app starts as Ethiopia, ETB, English');
  ok(/\\uD83C\\uDDEA\\uD83C\\uDDF9/.test(mod) && html.includes('\u{1F1EA}\u{1F1F9} +251'), 'the number box shows the Ethiopian flag and +251');
  ok(/return \['Telebirr', 'M-Pesa', 'Commercial Bank of Ethiopia'\];/.test(mod), 'the wallet picker lists the three Ethiopian networks');
  ok(/if \(STATE\.settings && STATE\.settings\.bankpayOn\) return bpStart\(\);/.test(mod) && /\/deposit\/bankpay\/order/.test(mod) && /\/deposit\/bankpay\/status/.test(mod), 'the Deposit page pays through BankPay when it is on');
  ok(/\.bp-ov\{position:fixed;inset:0;z-index:410;/.test(html), 'the BankPay card sits below the loading box and the notices (they show in front of it)');
  ok(/\.bp-ov\.show\{visibility:visible;opacity:1;/.test(html) && /\.bp-ov \.bp-card\{transform-origin:50% 100%;transform:translateY\(64px\) scale\(\.5\)/.test(html) && /\.bp-ov\.show \.bp-card\{transform:none;opacity:1;transition:transform \.55s cubic-bezier\(\.18,1\.2,\.34,1\)/.test(html), 'the Pay now / Refresh card springs up and shrinks away exactly like the welcome announcement');
  ok(/\.bp-card\{[^}]*max-width:304px;[^}]*border-radius:6px/.test(html) && /\.bp-btns\{display:block;/.test(html) && /\.bp-b\{[^}]*border-radius:4\.3px/.test(html) && /\.bp-b\.bp-go\{background:var\(--v-blue\);color:#fff;\}/.test(html) && !/\.bp-btn\{/.test(html), 'the Pay card looks like the purchase prompt: small corners, grey message, a flat two-button bar (no rounded pills)');
  ok(/\{ depositId: id, wait: true \}/.test(mod) && /visibilitychange/.test(mod) && /function bpFailed\(/.test(mod), 'the payment screen is real time: a held status request, a check on coming back, and a failed state');
  ok(/const ADMIN_REGIONS = \[\{ key: 'et', name: 'Ethiopia', currency: 'ETB' \}\];/.test(adm) && /id="bpSave"/.test(adm), 'the admin is Ethiopia / ETB and has the BankPay card');
  ok(!/Senegal|FCFA|\+221/.test(mod) && !/Senegal|FCFA|\+221/.test(adm.replace(/font-face[\s\S]*?\}/g, '')), 'no Senegal, FCFA or +221 left in the member app or the admin');
  console.log(`PASS: Ethiopia (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
