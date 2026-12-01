'use strict';
// A payment method the owner named: on the member's payment pages (pick it, number page, transaction ID, Refresh, Paid). Real server + the built app in a phone-sized browser.
//   node test-named-methods-ui.js
const path = require('path'), Module = require('module'), http = require('http'), fs = require('fs'), zlib = require('zlib');
process.chdir(__dirname);
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...a) { return req === 'mongodb' ? path.join(__dirname, 'test-helpers', 'fake-mongodb.js') : origResolve.call(this, req, ...a); };
const BACK = 4100 + Math.floor(Math.random() * 400), FRONT = 4600 + Math.floor(Math.random() * 400);
process.env.PORT = String(BACK); process.env.MONGODB_URI = 'mongodb://fake/app'; process.env.ADMIN_KEY = 'named-ui-admin-key-123456'; process.env.NODE_ENV = 'development';
process.env.POTATO_SECRETS_DIR = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sa-vip-'));
const realLog = console.log, serverErrors = [];
console.log = () => {}; console.warn = () => {}; console.error = (...a) => { serverErrors.push(a.map(x => (x && x.message) || String(x)).join(' ').slice(0, 300)); };
require(path.join(__dirname, 'server.js'));
let pass = 0, fail = 0;
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' (got ' + JSON.stringify(a) + ')'));
const ok = (c, m) => { if (c) { pass++; realLog('  ok   - ' + m); } else { fail++; realLog('  FAIL - ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const base = 'http://127.0.0.1:' + BACK;
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer named-ui-admin-key-123456' } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, c]); }
function pngBuf(r, g, b) {
  const w = 8, h = 8, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const pic = 'data:image/png;base64,' + pngBuf(220, 60, 60).toString('base64');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const staticServer = (dir, withProxy) => http.createServer((req, res) => {
  if (withProxy && req.url.startsWith('/k7x2/')) {
    const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return;
  }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(dir, path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});


(async () => {
  for (let i = 0; i < 60; i++) { try { const hh = await fetch(base + '/health'); if (hh.ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  const front = staticServer(path.join(__dirname, 'user'), true); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const phone = '0771234567', su = await J('POST', '/auth/signup', { phone, password: 'secret12' });
  await J('POST', '/register', { pin: '123456', referralCode: '' }, su.j.token);
  { const u = await J('POST', '/admin/settings/update', { settings: { minDeposit: 10, minWithdraw: 10, welcomeBonus: 500, withdrawFeePct: 10 } }, null, true); ok(u.s === 200, 'settings saved ' + JSON.stringify(u.j).slice(0, 120)); }
  const BSC = '0x' + 'ab12'.repeat(10);
  await J('POST', '/admin/pay-channels/save', { network: 'USDT BEP20', accountNumber: BSC }, null, true);
  await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Personal Care C', accountNumber: '0700 111 222', accountName: 'Care Ltd' }, null, true);
  await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'MTN', accountNumber: '0771 000 111', accountName: 'Smart AI MTN' }, null, true);
  await J('POST', '/admin/pay-channels/save', { kind: 'manual', name: 'Airtel', accountNumber: '0701 000 222', accountName: 'Smart AI Airtel' }, null, true);
  const ctx = await browser.newContext({ viewport: { width: 380, height: 900 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { window._smartaiLoaderMinMs = 0; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const until = async (fn, arg, ms) => { try { await p.waitForFunction(fn, arg, { timeout: ms || 8000 }); return true; } catch (_) { return false; } };
  await p.goto('http://127.0.0.1:' + FRONT + '/', { waitUntil: 'domcontentloaded' });
  await until(() => document.getElementById('authScreen').style.display === 'flex');
  await p.fill('#fPhone', phone.replace(/^0/, '')); await p.fill('#fPass', 'secret12'); await p.click('#authGo');
  await until(() => document.getElementById('app').style.display === 'block', null, 15000); await p.waitForTimeout(1200);
  await p.evaluate(() => { try { dismissAnnouncement(); } catch (e) {} try { dismissInstallSheet(); } catch (e) {} try { stopAccountPoll(); } catch (e) {} });
  await p.evaluate(() => { openOverlay('deposit'); }); await p.waitForTimeout(600);
  await p.evaluate(() => { document.getElementById('depAmt').value = '20'; continueDeposit(); }); await p.waitForTimeout(1500);
  const names = await p.evaluate(() => [...document.querySelectorAll('#ovGpPick .gp-m')].filter(b => b.style.display !== 'none').map(b => b.querySelector('.gp-ml').textContent.trim()));
  ok(names.includes('Personal Care C') && names.includes('MTN') && names.includes('Airtel') && names.includes('USDT BEP20') && !names.includes('USDT TRC20'), 'page 1 offers the coin and the method the owner named: ' + names.join(' | '));
  ok(await p.evaluate(() => [...document.querySelectorAll('#ovGpPick .gp-man')].filter(b => /^(MTN|Airtel)$/.test(b.dataset.name)).every(b => b.querySelector('img') && /logo/.test(b.querySelector('img').src))), 'MTN and Airtel show their own logos');
  ok(await p.evaluate(() => [...document.querySelectorAll('#ovGpPick .gp-man')].some(b => b.dataset.name === 'Personal Care C' && b.querySelector('.gp-mi').textContent === 'P')), 'a name of the owner\'s own shows a round badge with its first letter');
  await p.evaluate(() => document.querySelector('#ovGpPick .gp-man[data-name="MTN"]').click()); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.getElementById('gpNumBox').style.display !== 'none' && document.getElementById('gpWarn').style.display !== 'none' && document.getElementById('gpCNote').style.display === 'none'), 'MTN asks for the number the member pays from, with the warning');
  await p.evaluate(() => { document.getElementById('gpPhone').value = '12'; gpConfirm(); }); await p.waitForTimeout(500);
  ok(/format is incorrect/.test(await p.evaluate(() => document.getElementById('gpToast') ? document.getElementById('gpToast').textContent : document.body.innerText)), 'a wrong number is refused on the spot');
  await p.evaluate(() => document.querySelector('#ovGpPick .gp-man[data-name="MTN"]').click());
  await p.evaluate(() => document.querySelector('#ovGpPick .gp-man').click()); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector('#ovGpPick .gp-man').classList.contains('on') && !document.getElementById('gpM_BEP20').classList.contains('on')), 'tapping it selects it (and only it)');
  await p.evaluate(() => { document.querySelector('#ovGpPick .gp-man[data-name="Personal Care C"]').click(); document.getElementById('gpPhone').value = '0700 000 001'; });
  await p.evaluate(() => document.querySelector('#ovGpPick .gp-man[data-name="MTN"]').click()); await p.screenshot({ path: '/tmp/named_pick_mtn.png' }); await p.evaluate(() => document.querySelector('#ovGpPick .gp-man[data-name="Personal Care C"]').click());
  await p.screenshot({ path: '/tmp/named_pick.png' });
  await p.evaluate(() => gpConfirm()); await p.waitForTimeout(2200);
  const pg = await p.evaluate(() => ({ sub: document.getElementById('gpCopySub').textContent, lab: document.getElementById('gpAcctLab').textContent, acct: document.getElementById('gpAcct').textContent, amt: document.getElementById('gpAmt2').textContent, qr: document.getElementById('gpQr').style.display, how: document.getElementById('gpHow').textContent, steps: [...document.querySelectorAll('#gpSteps li')].map(l => l.textContent), ph: document.getElementById('gpSms').placeholder }));
  eq(pg.sub, 'Copy this Personal Care C account and make payment', 'page 2 says: copy this account');
  eq([pg.lab, pg.acct, pg.amt, pg.qr], ['Personal Care C Account:', '0700 111 222', '20', 'none'], 'it shows the method name, the account number, the $20, and no QR');
  eq(await p.evaluate(() => [document.getElementById('gpName').textContent, document.getElementById('gpNameRow').style.display, document.getElementById('gpMine').textContent, document.getElementById('gpMineSec').style.display]), ['Care Ltd', '', '0700000001', ''], 'it shows the account name and "Your payment account" (the number the member pays from)');
  ok(/Personal Care C/.test(pg.how) && /transaction ID/.test(pg.steps.join(' ')) && !/wallet|USDT/i.test(pg.steps.join(' ')), 'the reminder steps talk about a number and a transaction ID, not a wallet');
  ok(/^You have sent/.test(pg.ph), 'the box shows the payment SMS example');
  await p.screenshot({ path: '/tmp/named_pay.png', fullPage: true });
  await p.evaluate(() => gpRefresh()); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => document.getElementById('gpFaster').style.display !== 'none'), 'Refresh slides the ID box in');
  await p.evaluate(() => { document.getElementById('gpSms').value = 'MP26EE12345'; gpSend(); }); await p.waitForTimeout(1800);
  ok(await p.evaluate(() => document.getElementById('gpSentMsg').style.display !== 'none' && document.getElementById('gpSubmit').style.display === 'none'), 'Submit: the page says it was sent and keeps the member here');
  await p.evaluate(() => gpRefresh()); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => !document.getElementById('gpRefresh').classList.contains('paid')), 'before the admin approves, Refresh does not say Paid');
  const dep = (await J('POST', '/admin/deposits/list', {}, null, true)).j.deposits.find(d => d.network === 'Personal Care C');
  ok(dep && dep.status === 'review' && dep.pastedSmsTxId === 'MP26EE12345', 'the admin sees the claim');
  await J('POST', '/admin/deposit/force-credit', { depositId: dep.id }, null, true);
  await p.evaluate(() => gpRefresh()); await p.waitForTimeout(1500);
  const paid = await p.evaluate(() => ({ t: document.getElementById('gpRefresh').textContent, n: document.getElementById('gpPaidN').textContent, ok: document.getElementById('gpPaid').classList.contains('ok') }));
  eq([paid.t, paid.n, paid.ok], ['Paid', '20', true], 'once approved, Refresh shows $20 with the tick and the button turns into Paid');
  await p.screenshot({ path: '/tmp/named_paid.png' });
  ok(!errs.length, 'no script errors' + (errs.length ? ': ' + errs[0] : ''));
  await browser.close(); front.close();
  realLog('\nPASS: payment method named by the owner on the member pages (' + pass + ' ok)'); process.exit(fail ? 1 : 0);
})().catch(e => { realLog('ERR', e.stack); process.exit(1); });
