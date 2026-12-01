'use strict';
// A member of another country in the real app: their money and sign, the fourteen-country list, no MTN / Airtel, Manual Pay on the Deposit page and the Wallet page, a Manual Pay payout.
//   node test-fx-ui.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-fxui-')), BACK = 3600 + Math.floor(Math.random() * 90), FRONT = 3690 + Math.floor(Math.random() * 90), KEY = 'fxui-key-123456';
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
    await J('POST', '/admin/settings/update', { settings: { minDeposit: 30000, minWithdraw: 30000, withdrawMultiple: 5000, withdrawFeePct: 10, requireInvestToWithdraw: false, maxWithdrawalsPerMonth: 0, usdtRate: 3700 } }, null, true);
    await J('POST', '/admin/countries/save', { rates: { ng: 2.6 }, contacts: { ng: { group: 'https://t.me/ng_group', service: 'https://wa.me/2348000000000' }, ug: { group: 'https://t.me/ug_group', service: '' } } }, null, true);
    await J('POST', '/admin/settings/update', { settings: { supportTelegram: 'https://t.me/general_service', telegramGroup: 'https://t.me/general_group' } }, null, true);
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'UG MTN' }, null, true);
    await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'OPay', accountNumber: '8012345678', accountName: 'Care NG', countries: ['ng'] }, null, true);
    await J('POST', '/admin/pay-channels/save', { network: 'USDT TRC20', accountNumber: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }, null, true);
    const su = await J('POST', '/auth/signup', { phone: '+2348012345678', password: 'secret12' }); await J('POST', '/register', { referralCode: '', pin: '123456' }, su.j.token);
    const o = await J('POST', '/deposit/manual/order', { amount: 60000, network: 'OPay', phone: '8012345678' }, su.j.token);
    await J('POST', '/deposit/manual/submit', { depositId: o.j.depositId, sms: 'ID :30111222333.' }, su.j.token); await J('POST', '/admin/deposit/force-credit', { depositId: o.j.depositId }, null, true);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 860 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { try { localStorage.setItem('personalcare_country', 'NG'); } catch (e) {} });
    await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#loginPhone', { timeout: 15000 });
    const picker = await p.evaluate(() => { openCountryPicker(); filterCountryList(''); const names = [...document.querySelectorAll('#ckCountryList button span')].map(x => x.textContent); closeCountryPicker(); return names; });
    eq(picker.length, 14, 'the sign-up country list has the fourteen countries (' + picker.join(', ') + ')');
    ok(!picker.includes('Ghana') && !picker.includes('United Kingdom') && picker.includes('Uganda') && picker.includes('Burkina Faso') && picker.includes('Cameroon') && picker.includes('Benin'), 'no other country, Uganda stays, Burkina Faso / Cameroon / Benin are added');
    const ap = await p.evaluate(() => { const out = {}; for (const [iso, v] of [['CI', '07 12 34 56 78'], ['NG', '0803 123 4567'], ['BJ', '97 12 34 56'], ['TG', '90 12 34 56'], ['KE', '0112345678'], ['CM', '6 71 23 45 67'], ['NG', '5031234567']]) { AUTH_COUNTRY = iso; paintAuthCountry(); out[iso + ' ' + v] = authPhone(v); } AUTH_COUNTRY = 'CM'; paintAuthCountry(); const ph = document.getElementById('loginPhone').getAttribute('placeholder'); AUTH_COUNTRY = 'NG'; paintAuthCountry(); return { out, ph, phNG: document.getElementById('loginPhone').getAttribute('placeholder') }; });
    eq(ap.out, { 'CI 07 12 34 56 78': '+2250712345678', 'NG 0803 123 4567': '+2348031234567', 'BJ 97 12 34 56': '+2290197123456', 'TG 90 12 34 56': '+22890123456', 'KE 0112345678': '+254112345678', 'CM 6 71 23 45 67': '+237671234567', 'NG 5031234567': null }, 'the app builds the right number for each country (Cote d\'Ivoire keeps its 0, Benin gets its 01, a wrong start is refused)');
    ok(ap.ph === '6 71 23 45 67' && ap.phNG === '803 123 4567', 'the box shows an example number of the chosen country (' + ap.phNG + ')');
    await p.fill('#loginPhone', '8012345678'); await p.fill('#loginPassword', 'secret12'); await p.click('#loginBtn');
    await p.waitForFunction(() => window.STATE && STATE.account && STATE.account.phone && STATE.fx, null, { timeout: 25000 }); await sleep(2500);
    await p.evaluate(() => { try { closeAnnouncement(); } catch (e) {} try { dismissNotify(); } catch (e) {} }); await sleep(500);
    const st = await p.evaluate(() => ({ cur: cur(), country: STATE.country, bal: STATE.account.walletBalance, price: (STATE.products || [])[0] && STATE.products[0].price, minDep: STATE.settings.minDeposit }));
    eq([st.cur, st.country, st.bal, st.price, st.minDep], ['₦', 'ng', Math.round(161000 / 2.6), 11500, 11600], 'the app speaks naira: sign, balance (' + st.bal + '), product price 11,500, minimum 11,600 rounded up');
    const links = await p.evaluate(() => { let opened = []; const w = window.open; window.open = u => { opened.push(u); return null; }; openGroupLink(); openServiceLink(); window.open = w; return { group: STATE.settings.telegramGroup, service: STATE.settings.supportTelegram, opened }; });
    eq([links.group, links.service, links.opened], ['https://t.me/ng_group', 'https://wa.me/2348000000000', ['https://t.me/ng_group', 'https://wa.me/2348000000000']], 'the Nigerian\'s Group and Customer Service buttons open the Nigerian links');
    await p.screenshot({ path: '/tmp/pc_fx_home.png' });
    await p.evaluate(() => openDepositSheet()); await sleep(1800);
    const dep = await p.evaluate(() => ({ pays: [...document.querySelectorAll('#depPays button')].map(b => b.textContent.trim()), numcard: document.querySelector('.ck-numcard').style.display, html: document.getElementById('sheetBody').innerText }));
    eq(dep.pays, ['Manual Pay'], 'the Deposit page shows only Manual Pay');
    ok(dep.numcard === 'none' && !/MTN|Airtel/.test(dep.html), 'no MTN, no Airtel, no Payment Number box', dep.html.slice(0, 120));
    await p.screenshot({ path: '/tmp/pc_fx_deposit.png' });
    await p.evaluate(() => { document.getElementById('depAmount').value = '12000'; syncDepositQuickAmt(); submitDeposit(); }); await sleep(2500);
    const pick = await p.evaluate(() => ({ shown: document.getElementById('pcGpPick').classList.contains('show'), cards: [...document.querySelectorAll('#pcGpPick .gp-m .gp-ml')].map(b => b.textContent.trim()), amt: document.querySelector('#pcGpPick .gp-amt-line').textContent.replace(/\s+/g, ' ') }));
    ok(pick.shown && JSON.stringify(pick.cards) === JSON.stringify(['OPay', 'USDT TRC20']) && /₦/.test(pick.amt), 'Pay opens the selection page: OPay and USDT TRC20, amount in naira (' + JSON.stringify(pick) + ')');
    await p.screenshot({ path: '/tmp/pc_fx_pick.png' });
    await p.evaluate(() => { gpLeave(false); closeSheet(); }); await sleep(600);
    await p.evaluate(() => openWalletSheet()); await sleep(1800);
    const provs = await p.evaluate(() => [...document.querySelectorAll('#walProviderList .prov-opt')].map(b => b.textContent.trim()).sort());
    eq(provs, ['Manual Pay', 'USDT BEP20', 'USDT TRC20'], 'the wallet page offers Manual Pay and USDT only');
    await p.evaluate(() => pickProvider('Manual Pay')); await p.fill('#walHolder', 'Ann Member'); await p.fill('#walPhone', '8012 345 678');
    await p.evaluate(() => submitWallet()); await sleep(2200);
    const saved = (await J('GET', '/bank/list', null, su.j.token)).j.accounts; eq([saved.length, saved[0].network, saved[0].phone], [1, 'Manual Pay', '8012345678'], 'a Manual Pay account is saved');
    await p.evaluate(() => { try { dismissNotify(); } catch (e) {} closeSheet(); }); await sleep(500);
    await p.evaluate(() => openWithdrawSheet()); await sleep(2000);
    await p.evaluate(() => { document.getElementById('witAmount').value = '12000'; syncWithdrawReceiveAmt(); }); await sleep(400);
    ok(await p.evaluate(() => /₦/.test(document.getElementById('sheetBody').innerText) && /Manual Pay/.test(document.getElementById('witWallet').innerText)), 'the Withdraw page is in naira and shows the Manual Pay account');
    await p.screenshot({ path: '/tmp/pc_fx_withdraw.png' });
    await p.evaluate(() => submitWithdraw()); await sleep(2500);
    const w = (await J('POST', '/admin/withdrawals/list', {}, null, true)).j.withdrawals;
    ok(w.length === 1 && w[0].byHand === true && w[0].network === 'Manual Pay' && w[0].payCurrency === 'NGN', 'the owner sees a Manual Pay withdrawal to send in naira: ' + (w[0] && (w[0].payCurrency + ' ' + w[0].payLocalNet)));
    ok(!errs.length, 'no script errors' + (errs.length ? ': ' + errs[0] : ''));
  } finally { try { child.kill('SIGKILL'); } catch (_) {} await browser.close(); front.close(); }
  console.log('\n' + (fail ? 'FAIL' : 'PASS') + ': a member of another country in the app (' + pass + ' ok)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
