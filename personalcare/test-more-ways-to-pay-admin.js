'use strict';
// MORE WAYS TO PAY in the admin panel: the Payment tab (names, MTN / Airtel numbers), then Reject in Deposits. Real server.js + built admin.
// (old header:
// the payment page, the SMS / transaction ID goes in after the first Refresh, and once the owner approves, Refresh turns to Paid. Real server.js (child process) +
// the built app in a phone-sized browser.
//   node test-more-ways-to-pay-admin.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mwpadm-')), BACK = 3500 + Math.floor(Math.random() * 90), FRONT = 3900 + Math.floor(Math.random() * 90), KEY = 'mwpui-admin-key-123456';
const base = 'http://127.0.0.1:' + BACK;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ok   - ' + m); } else { fail++; console.log('  FAIL - ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' (got ' + JSON.stringify(a) + ')'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(BACK), PERSONALCARE_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development' }) });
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
  fs.readFile(path.join(__dirname, f.startsWith('/admin/') ? '' : 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  await start(); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  try {
    const phone = '0771234567'; const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.goto('http://127.0.0.1:' + FRONT + '/admin/index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#keyInput'); await p.fill('#keyInput', KEY); await p.click('#loginBtn');
    await p.waitForSelector('[data-tab="paymethods"]', { state: 'visible', timeout: 15000 });
    await p.click('[data-tab="paymethods"]'); await p.waitForSelector('#pmSaveNames', { timeout: 10000 });
    ok(await p.evaluate(() => /Payment/.test(document.querySelector('[data-tab="paymethods"]').textContent)), 'the admin has a Payment tab');
    await p.fill('#pmNameC', 'Care Pay C'); await p.fill('#pmNameMan', 'Quick Pay'); await p.click('#pmSaveNames'); await sleep(800);
    const adm = (await J('GET', '/admin/settings', null, null, true)).j || {};
    const sett = (adm.settings) || {};
    eq([sett.payNameC, sett.payNameManual, sett.usdtRate], ['Care Pay C', 'Quick Pay', undefined], 'the two method names are saved (and there is no USDT rate any more)');
    // add MTN
    await p.click('#pcAddMan'); await p.fill('#pcName', 'MTN'); await p.fill('#pcAccNo', '0771 000 111'); await p.fill('#pcAccName', 'PersonalCare MTN'); await p.click('#pcSave'); await sleep(900);
    await p.click('#pcAddMan'); await p.fill('#pcName', 'Airtel'); await p.fill('#pcAccNo', '0701 000 222'); await p.click('#pcSave'); await sleep(900);
    const rows = await p.evaluate(() => [...document.querySelectorAll('[data-pcid]')].map(r => r.querySelector('b').textContent.trim()));
    eq(rows, ['MTN', 'Airtel'], 'MTN and Airtel are listed');
    await p.screenshot({ path: '/tmp/pc_admin_pay.png' });
    // the member sees them under the one method
    const ch = (await J('GET', '/public/pay-channels')).j;
    eq([(ch.manual || []).map(m => m.name), ch.crypto, ch.rate], [['MTN', 'Airtel'], undefined, undefined], 'members get these methods and nothing about USDT');
    // a claim comes in: reject it and check the chain check button shows for USDT
    const o = await J('POST', '/deposit/manual/order', { amount: 37000, network: 'MTN', phone: '0772345678' }, su.j.token);
    ok(o.j.status === 'success', 'a member opens an MTN order');
    await J('POST', '/deposit/manual/submit', { depositId: o.j.depositId, sms: 'You have sent UGX 37,000 to PersonalCare MTN, 256771000111 on 2026-12-01 10:00:00. ID :302123456789.' }, su.j.token);
    const o2 = await J('POST', '/deposit/manual/order', { amount: 37000, network: 'Airtel', phone: '0752345678' }, su.j.token);
    ok(o2.j.status === 'success', 'a member opens an Airtel order');
    await J('POST', '/deposit/manual/submit', { depositId: o2.j.depositId, txnId: 'AB12345678' }, su.j.token);
    await p.click('[data-tab="deposits"]'); await p.waitForSelector('#depRows', { timeout: 10000 }); await sleep(800);
    const btns = await p.evaluate(() => ({ reject: document.querySelectorAll('[data-dep-reject]').length, chain: document.querySelectorAll('[data-chain]').length, force: document.querySelectorAll('[data-force]').length, text: document.getElementById('depRows').innerText }));
    ok(btns.reject >= 1 && btns.force >= 1, 'Deposits shows Force-credit and Reject on the manual claims');
    ok(btns.chain === 0 && !/USDT|blockchain/i.test(btns.text), 'there is no blockchain check and no USDT text in Deposits');
    await p.screenshot({ path: '/tmp/pc_admin_dep.png' });
    await p.click('[data-dep-reject]'); await sleep(1200);
    const left = await p.evaluate(() => document.querySelectorAll('[data-dep-reject]').length);
    ok(left < btns.reject || btns.reject === 1, 'Reject works');
    const sts = [(await J('POST', '/deposit/manual/status', { depositId: o.j.depositId }, su.j.token)).j.state, (await J('POST', '/deposit/manual/status', { depositId: o2.j.depositId }, su.j.token)).j.state];
    ok(sts.includes('failed'), 'the rejected claim now shows the member as failed (' + sts.join(', ') + ')');
    ok(!(await p.$('[data-tab="countries"]')), 'there is no Countries tab: the app is Senegal only');
    eq(errs, [], 'no script errors in the admin panel');
  } catch (e) { fail++; console.log('  FAIL - ' + (e && e.stack || e)); }
  finally { await browser.close(); front.close(); if (child) child.kill(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
  console.log((fail ? 'FAIL' : 'PASS') + ': more ways to pay in the admin panel (' + pass + ' ok' + (fail ? ', ' + fail + ' failed' : '') + ')'); process.exit(fail ? 1 : 0);
})();
