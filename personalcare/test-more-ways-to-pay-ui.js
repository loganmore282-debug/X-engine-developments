'use strict';
// MORE WAYS TO PAY on the member pages: the deposit page lists the owner's methods next to the gateway one, a USDT method hides the Payment Number box, Pay opens
// the payment page, the SMS / transaction ID goes in after the first Refresh, and once the owner approves, Refresh turns to Paid. Real server.js (child process) +
// the built app in a phone-sized browser.
//   node test-more-ways-to-pay-ui.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mwpui-')), BACK = 3700 + Math.floor(Math.random() * 90), FRONT = 3790 + Math.floor(Math.random() * 90), KEY = 'mwpui-admin-key-123456';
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
    await J('POST', '/admin/settings/update', { settings: { minDeposit: 10000, usdtRate: 3700, payNameC: '' } }, null, true);
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Wave', accountNumber: '77 100 01 11', accountName: 'PersonalCare Wave' }, null, true);
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Orange Money', accountNumber: '77 200 02 22', accountName: 'PersonalCare Orange' }, null, true);
    await J('POST', '/admin/pay-channels/save', { network: 'USDT TRC20', accountNumber: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'}, null, true);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 860 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { try { localStorage.setItem('personalcare_lang', 'en'); } catch (e) {} });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#loginPhone', { timeout: 15000 });
    await p.fill('#loginPhone', phone.replace(/^0/, '')); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone, null, { timeout: 20000 }); await sleep(1500);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} try { dismissNotify(); } catch (e) {} }); await sleep(500);
    await p.evaluate(() => { try { openDepositSheet(); } catch (e) {} }); await sleep(1500);
    const labels = await p.evaluate(() => [...document.querySelectorAll('#depPays button')].map(b => b.textContent.trim()));
    eq(labels, ['Manual Pay'], 'Senegal has no automatic gateway: the deposit page shows ONE method, Manual Pay (the owner can rename it)');
    ok(await p.evaluate(() => document.querySelector('.ck-numcard').style.display === 'none'), 'the Payment Number card is not shown: the number you pay from is asked on the next page');
    await p.evaluate(() => { document.getElementById('depAmount').value = '37000'; syncDepositQuickAmt(); });
    await p.evaluate(() => document.querySelector('#depPays button[data-g="manual"]').click()); await sleep(300);
    ok(await p.evaluate(() => document.querySelector('.ck-numcard').style.display === 'none' && !document.getElementById('depKinds') && !document.getElementById('depCoinNote')), 'Manual Pay keeps the Deposit page bare: no MTN / Airtel / USDT buttons under it, no Payment Number box');
    await p.screenshot({ path: '/tmp/pc_dep_mtn.png' });
    await p.evaluate(() => submitDeposit()); await sleep(2500);
    const pick = await p.evaluate(() => ({ shown: document.getElementById('pcGpPick').classList.contains('show'), cards: [...document.querySelectorAll('#pcGpPick .gp-m')].map(b => b.dataset.name), imgs: [...document.querySelectorAll('#pcGpPick .gp-m img')].length, amt: document.querySelector('#pcGpPick .gp-amt-line').textContent.replace(/\s+/g, ' ') }));
    ok(pick.shown, 'Pay opens the Smart AI style selection page');
    eq(pick.cards, ['Wave', 'Orange Money', 'USDT TRC20'], 'it lists Wave, Orange Money and USDT TRC20 (the owner names them)');
    ok(pick.imgs >= 1 && /FCFA\s*37,?000/.test(pick.amt), 'the coin shows its logo (a named method shows its first letter), and the amount is shown in FCFA (' + pick.amt + ')');
    await p.screenshot({ path: '/tmp/pc_pick.png' });
    await p.evaluate(() => [...document.querySelectorAll('#pcGpPick .gp-m')].find(b => b.dataset.name === 'USDT TRC20').click()); await sleep(300);
    ok(await p.evaluate(() => document.getElementById('gpNumBox').style.display === 'none' && /1 USDT = FCFA 3,700/.test(document.getElementById('gpCNote').textContent)), 'a USDT method hides the number box and shows the rate');
    await p.screenshot({ path: '/tmp/pc_pick_usdt.png' });
    await p.evaluate(() => [...document.querySelectorAll('#pcGpPick .gp-m')].find(b => b.dataset.name === 'Wave').click()); await sleep(300);
    await p.fill('#gpPhone', '772345678'); await p.screenshot({ path: '/tmp/pc_pick_mtn.png' });
    await p.evaluate(() => gpConfirm()); await sleep(2600);
    const pg = await p.evaluate(() => ({ shown: document.getElementById('pcGpPay').classList.contains('show'), acct: document.getElementById('gpAcct').textContent, name: document.getElementById('gpName').textContent, text: document.getElementById('pcGpPay').innerText }));
    ok(pg.shown && pg.acct === '77 100 01 11' && pg.name === 'PersonalCare Wave', 'Confirm opens the payment page with the owner\'s Wave number and account name');
    ok(/37,000/.test(pg.text) && /772345678/.test(pg.text), 'it shows the amount and the number the member pays from');
    await p.screenshot({ path: '/tmp/pc_pay_page.png' }); await p.evaluate(() => { document.getElementById('pcGpPay').scrollTop = 700; }); await p.screenshot({ path: '/tmp/pc_pay_page2.png' });
    await p.evaluate(() => gpRefresh()); await sleep(1500);
    ok(await p.evaluate(() => document.getElementById('gpFaster').style.display !== 'none'), 'Refresh slides the SMS / ID box in');
    await p.evaluate(() => { document.getElementById('gpSms').value = 'ID :30212345057.'; gpSend(); }); await sleep(1800);
    ok(await p.evaluate(() => document.getElementById('gpSentMsg').style.display !== 'none' && document.getElementById('gpSubmit').style.display === 'none'), 'Submit: it says it was sent');
    await p.evaluate(() => gpRefresh()); await sleep(1200);
    ok(await p.evaluate(() => !document.getElementById('gpRefresh').classList.contains('paid')), 'before the owner approves, Refresh does not say Paid');
    const dep = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.network === 'Wave');
    ok(dep && dep.status === 'review' && dep.pastedSmsTxId === '30212345057', 'the owner sees the claim in Deposits');
    await J('POST', '/admin/deposit/force-credit', { depositId: dep.id }, null, true);
    await p.evaluate(() => gpRefresh()); await sleep(1800);
    const paid = await p.evaluate(() => ({ t: document.getElementById('gpRefresh').textContent, n: document.getElementById('gpPaidN').textContent, ok: document.getElementById('gpPaid').classList.contains('ok') }));
    eq([paid.t, paid.n, paid.ok], ['Paid', '37,000', true], 'once approved, Refresh shows 37,000 with the tick and turns into Paid');
    await p.screenshot({ path: '/tmp/pc_pay_paid.png' });
    await p.evaluate(() => gpRefresh()); await p.evaluate(() => document.getElementById('gpRefresh').click()); await sleep(900);
    ok(await p.evaluate(() => !document.getElementById('pcGpPay').classList.contains('show') && !document.getElementById('sheetBg').classList.contains('show')), 'a tap on Paid goes back to the app (pages and Deposit closed)');
    ok(!errs.length, 'no script errors' + (errs.length ? ': ' + errs[0] : ''));
  } finally { try { child.kill('SIGKILL'); } catch (_) {} await browser.close(); front.close(); }
  console.log('\n' + (fail ? 'FAIL' : 'PASS') + ': more ways to pay on the member pages (' + pass + ' ok)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
