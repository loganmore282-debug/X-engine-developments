'use strict';
// USDT wallet addresses as the payout account on the member pages: the Wallet page offers USDT TRC20 / USDT BEP20 (once the owner set a USDT rate), a wrong address is refused,
// the Withdraw page shows how many USDT will be paid. Real server.js + the built app in a phone-sized browser.
//   node test-usdt-withdrawal-ui.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-usdtwdui-')), BACK = 3400 + Math.floor(Math.random() * 90), FRONT = 3480 + Math.floor(Math.random() * 90), KEY = 'usdtwdui-key-123456';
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
  fs.readFile(path.join(__dirname, 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  await start(); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  try {
    const phone = '771234567'; const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
    await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000, minWithdraw: 10000, withdrawMultiple: 0, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, usdtRate: 3700 } }, null, true);
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Wave', accountNumber: '77 100 01 11', accountName: 'PersonalCare Wave' }, null, true);
    const o = await J('POST', '/deposit/manual/order', { amount: 100000, network: 'Wave', phone: '772345678' }, su.j.token);
    await J('POST', '/deposit/manual/submit', { depositId: o.j.depositId, sms: 'ID :30111222333.' }, su.j.token);
    await J('POST', '/admin/deposit/force-credit', { depositId: o.j.depositId }, null, true);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 860 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { try { localStorage.setItem('personalcare_lang', 'en'); } catch (e) {} });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#loginPhone', { timeout: 15000 });
    await p.fill('#loginPhone', phone.replace(/^0/, '')); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 20000 }); await sleep(1500);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} try { dismissNotify(); } catch (e) {} }); await sleep(500);
    await p.evaluate(() => openWalletSheet()); await sleep(1500);
    const provs = await p.evaluate(() => [...document.querySelectorAll('#walProviderList .prov-opt')].map(b => b.textContent.trim()));
    ok(provs.includes('USDT TRC20') && provs.includes('USDT BEP20') && provs.includes('Manual Pay') && !provs.includes('MTN') && !provs.includes('Airtel'), 'the Wallet page offers Manual Pay, USDT TRC20 and USDT BEP20 (no MTN or Airtel) (' + provs.slice(0, 6).join(', ') + ')');
    await p.evaluate(() => pickProvider('USDT TRC20')); await sleep(200);
    ok(await p.evaluate(() => document.getElementById('walPhone').placeholder === 'Wallet address' && document.getElementById('walPhone').type === 'text'), 'picking USDT turns the number box into a wallet address box');
    await p.fill('#walHolder', 'Ann Member'); await p.fill('#walPhone', 'TXbadaddress');
    await p.evaluate(() => submitWallet()); await sleep(900);
    ok(await p.evaluate(() => /valid Tron wallet address/.test(document.body.innerText)), 'a wrong address is refused on the page');
    await p.evaluate(() => { try { dismissNotify(); } catch (e) {} });
    await p.fill('#walPhone', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'); await p.screenshot({ path: '/tmp/pc_wallet_usdt.png' });
    ok(await p.evaluate(() => { const c = document.querySelector('#walCardBox .ck-bcard'), a = document.querySelector('#walCardBox .ck-bcard-a'); const cr = c.getBoundingClientRect(), ar = a.getBoundingClientRect(); return ar.right <= cr.right - 8 && a.scrollWidth <= a.clientWidth + 1; }), 'while typing, a long address stays inside the card');
    await p.evaluate(() => submitWallet()); await sleep(2000);
    const saved = (await J('GET', '/bank/list', null, su.j.token)).j.accounts;
    eq([saved.length, saved[0].network, saved[0].phone], [1, 'USDT TRC20', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'], 'the address is saved as the payout account');
    await p.evaluate(() => { try { dismissNotify(); } catch (e) {} closeSheet(); }); await sleep(500);
    await p.evaluate(() => openWithdrawSheet()); await sleep(2000);
    await p.evaluate(() => { document.getElementById('witAmount').value = '37000'; syncWithdrawReceiveAmt(); }); await sleep(500);
    const note = await p.evaluate(() => ({ t: document.getElementById('witUsdt').textContent, shown: document.getElementById('witUsdt').style.display !== 'none', wallet: document.getElementById('witWallet').innerText.replace(/\s+/g, ' ') }));
    ok(note.shown && /9 USDT/.test(note.t) && /TRC20/.test(note.t), 'the Withdraw page says how many USDT will be paid (' + note.t + ')');
    ok(/USDT TRC20/.test(note.wallet) && /TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t/.test(note.wallet), 'and shows the wallet and the full address');
    await p.screenshot({ path: '/tmp/pc_withdraw_usdt.png' });
    await p.evaluate(() => submitWithdraw()); await sleep(2500);
    ok(await p.evaluate(() => /9 USDT/.test(document.body.innerText)), 'after requesting, the card says the amount in USDT');
    const w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals;
    ok(w.length === 1 && w[0].crypto === true && w[0].usdtAmount === 9, 'the owner sees a USDT withdrawal of 9 USDT');
    ok(!errs.length, 'no script errors' + (errs.length ? ': ' + errs[0] : ''));
  } finally { try { child.kill('SIGKILL'); } catch (_) {} await browser.close(); front.close(); }
  console.log('\n' + (fail ? 'FAIL' : 'PASS') + ': USDT payout accounts on the member pages (' + pass + ' ok)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
