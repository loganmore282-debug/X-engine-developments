'use strict';
// Wave and Orange Money: logo cards on the payment page (same card format as MTN/Airtel), and the two networks in the wallet (personal information).
// Real server: a Wave / Orange Money wallet saves as a +221 number, a bad number or another network is refused, an older Manual Pay wallet still saves, and the pickers in the app list the two with their logos.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-wave-')), PORT = 4400 + Math.floor(Math.random() * 90), KEY = 'wave-admin-key-1234567890';
const base = 'http://127.0.0.1:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  const su = await J('POST', '/auth/signup', { phone: '77' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'), password: 'secret12' }); ok(su.s === 200 && su.j.token, 'sign-up');
  const reg = await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); ok(reg.s === 200, 'registration');
  const T = su.j.token, list = async () => (await J('GET', '/bank/list', null, T)).j.accounts;
  let r = await J('POST', '/bank/save', { holder: 'Awa Diop', network: 'Wave', phone: '77 123 45 67' }, T); eq(r.s, 200, 'a Wave wallet saves');
  let a = await list(); eq([a.length, a[0].network, a[0].phone], [1, 'Wave', '+221771234567'], 'saved as Wave with the number in +221 form');
  r = await J('POST', '/bank/save', { holder: 'Awa Diop', network: 'Orange Money', phone: '0781234567' }, T); eq(r.s, 200, 'an Orange Money wallet edits it in place');
  a = await list(); eq([a.length, a[0].network, a[0].phone], [1, 'Orange Money', '+221781234567'], 'one wallet, now Orange Money');
  for (const bad of [{ network: 'Wave', phone: '12345' }, { network: 'Wave', phone: 'abc' }, { network: 'Orange Money', phone: '+256771234567' }, { network: 'MTN Mobile Money', phone: '771234567' }, { network: 'Moov', phone: '771234567' }]) {
    r = await J('POST', '/bank/save', Object.assign({ holder: 'Awa Diop' }, bad), T); eq(r.s, 400, 'refused: ' + JSON.stringify(bad));
  }
  r = await J('POST', '/bank/save', { holder: 'Awa Diop', network: 'Manual Pay', phone: 'AWA-2020' }, T); eq(r.s, 200, 'an older Manual Pay account still saves');
  a = await list(); eq([a.length, a[0].network, a[0].phone], [1, 'Manual Pay', 'AWA-2020'], 'and is kept as typed');
  // the app
  const mod = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8'), css = fs.readFileSync(path.join(__dirname, 'user-src/index.html'), 'utf8');
  ok(/wave: 'data:image\/webp;base64,/.test(mod) && /orange: 'data:image\/webp;base64,/.test(mod), 'the Wave and Orange logos are in the app');
  ok(/function mwpIsMobile\(n\)\{ return \/\^\(mtn\|airtel\|wave\|orange\( money\)\?\)\$\/i/.test(mod), 'Wave and Orange take a phone number with the country code, like MTN and Airtel');
  ok(/function gpLogoFor\(name\)/.test(mod) && /var logo = gpLogoFor\(c\.net\);/.test(mod), 'the payment page picks its logo by method name');
  ok(/return \['Wave', 'Orange Money'\];/.test(mod) && /class="prov-logo"/.test(mod), 'the wallet picker lists Wave and Orange Money with their logos');
  ok(/\.gp-m img\.gp-sq\{/.test(css) && /\.prov-opt \.prov-logo\{/.test(css), 'the logo styles are in place');
  console.log(`PASS: Wave and Orange Money (${n} checks)`); child.kill('SIGKILL'); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e, '\n--- server output ---\n', out.slice(-1500)); child.kill('SIGKILL'); process.exit(1); });
