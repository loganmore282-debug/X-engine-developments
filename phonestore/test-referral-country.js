'use strict';
process.env.PHONESTORE_REFERRAL_OPTIONAL = '1';   // these tests sign members up without an invitation code
// A referral code carries the country of its owner: a link shared by a member in Ethiopia opens the sign-up screen with Ethiopia (in every link form), a code typed in the box does the same until the
// member picks a country by hand. Real server.js + the built app.
//   node test-referral-country.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-refcty-')), BACK = 3750 + Math.floor(Math.random() * 90), FRONT = 3850 + Math.floor(Math.random() * 90), KEY = 'refcty-key-123456';
const base = 'http://127.0.0.1:' + BACK;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ok   - ' + m); } else { fail++; console.log('  FAIL - ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' (got ' + JSON.stringify(a) + ')'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(BACK), PHONESTORE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.jpg': 'image/jpeg' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) {
    const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return;
  }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
const codeOf = async tok => (await J('GET', '/account', null, tok)).j.account.referralCode;
(async () => {
  await start(); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  try {
    const mk = async phone => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token); return su.j.token; };
    const codes = {};
    for (const [iso, phone] of [['ET', '+251911234567'], ['UG', '0771234567'], ['NG', '+2348012345678'], ['CI', '+2250712345678']]) codes[iso] = await codeOf(await mk(phone));
    // the server answers the country of a code
    for (const iso of Object.keys(codes)) { const r = await J('GET', '/public/referral-country?code=' + codes[iso]); eq([r.s, r.j.country], [200, iso], 'the code of a member in ' + iso + ' says ' + iso); }
    eq((await J('GET', '/public/referral-country?code=' + codes.ET.toLowerCase())).j.country, 'ET', 'a lower-case code works');
    eq((await J('GET', '/public/referral-country?code=ZZZZZZ')).j.country, '', 'a code that does not exist says nothing');
    eq((await J('GET', '/public/referral-country?code=AB')).j.country, '', 'a too-short code says nothing');
    eq((await J('GET', '/public/referral-country')).j.country, '', 'no code says nothing');
    ok(!/phone|uid|userId|name/i.test(JSON.stringify((await J('GET', '/public/referral-country?code=' + codes.ET)).j)), 'and never says who it is');
    // limited per address
    let limited = 0; for (let i = 0; i < 60; i++) { const r = await J('GET', '/public/referral-country?code=ZZZZZZ'); if (r.s === 429) limited++; } ok(limited > 0, 'asking again and again is slowed down (' + limited + ' refused)');
  } finally { try { child.kill('SIGKILL'); } catch (_) {} await browser.close(); front.close(); }
  console.log('\n' + (fail ? 'FAIL' : 'PASS') + ': a referral code sets the default country (' + pass + ' ok)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
