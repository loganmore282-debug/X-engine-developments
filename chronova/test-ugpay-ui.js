/* CHRONOVA — UGANDA PAY, IN A REAL BROWSER (390 x 844 phone, the real server on a fresh VPS database, the real nginx)
   Opens the member app the way a phone does and proves, on screen, what the owner's screenshots show:
     - Recharge is a short sheet with the amount only (no phone number box, no network buttons) and its Continue opens a FULL page of its own,
     - the page opens on the Uganda Pay loader first (no server request while it shows), then the form,
     - the number field is checked live: a number of the other network is red with the words "This is not a valid ... Uganda number." and a
       "This number looks like ..." card whose Switch button changes the operator; a number on neither network shows the words only,
     - Pay -> Confirm dialog (operator, number, amount) -> loader -> the transfer page with the Merchant ID, the amount, the account name,
       the USSD steps ("How to transfer with USSD", Copy, Dial) and the 7 "How to transfer?" steps; I have paid never credits,
     - the owner's Approve in admin turns the page to "Deposit successfully" by itself and the wallet goes up once,
     - the phone's Back button closes only the Uganda Pay page; the Recharge sheet stays,
     - the old MarzPay / ObPay / ZengaPay recharge calls are never made from the app.
   Set UGP_SHOTS=/some/folder to also save screenshots.
   Skipped (exit 0) when nginx or Playwright is missing.     Run:  node test-ugpay-ui.js        (exits 0 = all green) */
if (process.argv[2] === 'server') { require('./server.js'); return; }   // the real server on the VPS database (its own sign-in; no Firebase)
'use strict';
const { spawn, spawnSync, execSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

if (process.argv[2] === 'server') { require('./server.js'); return; }   // the real server on the VPS database (its own sign-in; no Firebase)
const NGINX = (spawnSync('sh', ['-c', 'command -v nginx']).stdout || '').toString().trim();
let chromium = null; try { chromium = require(execSync('npm root -g').toString().trim() + '/playwright').chromium; } catch (_) { try { chromium = require('playwright').chromium; } catch (_) {} }
if (!NGINX || !chromium) { console.log('SKIPPED: nginx or Playwright is not installed on this machine.'); process.exit(0); }
for (const f of ['vps/index.html', 'vps-admin/index.html']) if (!fs.existsSync(path.join(__dirname, f))) { console.error('MISSING ' + f); process.exit(1); }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'chronova-ugp-'));
const API_PORT = 3993, WEB_PORT = 18134, ADMIN_PATH = 'Hq3m8vz5';
const WEB = 'http://127.0.0.1:' + WEB_PORT;
// The browser reaches nginx under a made-up domain (mapped to 127.0.0.1 below): the EdgeOne build's domain lock lets localhost through, so only a
// foreign host name proves that the VPS build's lock is really off.
const SITE = 'http://chronova-vps.test:' + WEB_PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 300) : '')); } }
let server, nginx, browser;
const stop = async () => { try { browser && await browser.close(); } catch (_) {} try { nginx && spawnSync(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-s', 'stop']); } catch (_) {} try { server && server.kill('SIGTERM'); } catch (_) {} await sleep(800); fs.rmSync(TMP, { recursive: true, force: true }); };

(async () => {
  process.env.CHRONOVA_DATA_DIR = path.join(TMP, 'data'); process.env.CHRONOVA_BACKUP_DIR = path.join(TMP, 'bak');
  require('./dbengine').initFresh('chronova', {});
  server = spawn(process.execPath, [__filename, 'server'], { cwd: __dirname, stdio: 'ignore', env: Object.assign({}, process.env, {
    ADMIN_KEY: 'test-admin-key', PORT: String(API_PORT), BIND_HOST: '127.0.0.1',
    DEPLOY_WEBHOOK_SECRET: 'x', DEPLOY_GIT_DIR: path.join(TMP, 'nogit'), DEPLOY_APP_DIR: path.join(TMP, 'nogit') }) });
  const gen = spawnSync(process.execPath, [path.join(__dirname, 'deploy/make-nginx.js'), 'dev', ADMIN_PATH], { env: Object.assign({}, process.env, { CHRONOVA_ROOT: __dirname, CHRONOVA_API_PORT: String(API_PORT), CHRONOVA_DEV_PORT: String(WEB_PORT) }) });
  fs.writeFileSync(path.join(TMP, 'site.conf'), gen.stdout.toString().replace(/^\s*listen \[::\][^\n]*\n/gm, ''));
  fs.writeFileSync(path.join(TMP, 'nginx.conf'), `user root;\nworker_processes 1;\npid ${TMP}/nginx.pid;\nerror_log ${TMP}/error.log;\nevents { worker_connections 256; }\nhttp {\n  include /etc/nginx/mime.types;\n  access_log ${TMP}/access.log;\n  client_body_temp_path ${TMP}/body; proxy_temp_path ${TMP}/proxy; fastcgi_temp_path ${TMP}/fc; uwsgi_temp_path ${TMP}/uw; scgi_temp_path ${TMP}/sc;\n  include ${TMP}/site.conf;\n}\n`);
  nginx = spawn(NGINX, ['-p', TMP, '-c', path.join(TMP, 'nginx.conf'), '-g', 'daemon off;'], { stdio: 'ignore' });
  let up = false; for (let i = 0; i < 80 && !up; i++) { try { const r = await fetch(WEB + '/k7x2/health'); up = r.ok; } catch (_) {} if (!up) await sleep(250); }
  check('nginx and the server are up', up); if (!up) { await stop(); process.exit(1); }
  const adminCall = async (p, body) => (await fetch(WEB + '/k7x2' + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ adminKey: 'test-admin-key' }, body)) })).json();

  browser = await chromium.launch({ args: ['--host-resolver-rules=MAP chronova-vps.test 127.0.0.1'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const urls = [], errs = [];
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(SITE)) return route.continue();
    urls.push('OUTSIDE ' + u); return route.abort();   // nothing may be fetched from anywhere else (no Google, no Render)
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push('member: ' + String(e).slice(0, 200)));
  page.on('request', r => { const u = r.url(); if (u.startsWith(SITE) && /\/k7x2\//.test(u)) urls.push(new URL(u).pathname); });

  const SHOTS = process.env.UGP_SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false }); };
  const adm = async (p, b) => adminCall(p, b);
  let rr = await adm('/admin/ugpay/save', { kind: 'mtn', merchantCode: '8000111', accountName: 'CHRONOVA LTD' });
  check('(set-up) the MTN Merchant ID is saved', rr.status === 'success', rr);
  rr = await adm('/admin/ugpay/save', { kind: 'airtel', merchantCode: '7329749', accountName: 'FRED MINDREA' });
  check('(set-up) the Airtel Merchant ID is saved', rr.status === 'success', rr);
  await adm('/admin/products/save', { key: 'wa', label: 'Watch A', price: 30000, cycle: 8 });
  await adm('/admin/settings/update', { minDeposit: 10000 });

  const mainShown = pg => pg.waitForFunction(() => !document.getElementById('mainView').classList.contains('hidden'), { timeout: 20000 }).then(() => true, () => false);
  await page.goto(SITE + '/'); await page.waitForSelector('#liPhone', { timeout: 20000 });
  // Sign-up needs an invitation code now: make a referrer first (through the API) and use its code.
  const apiPost = async (p, b, t) => (await fetch(WEB + '/k7x2' + p, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, t ? { authorization: 'Bearer ' + t } : {}), body: JSON.stringify(b) })).json();
  const refReg = await apiPost('/auth/register', { phone: '771000777', password: 'secret12' });
  const refProf = await apiPost('/account/create-profile', { phone: '0771000777' }, refReg.customToken);
  const INVITE = refProf.username;
  await page.click('#toRegister'); await sleep(500);
  const ph = await page.getAttribute('#rgRef', 'placeholder');
  check('the invite box no longer says (optional)', ph === 'Invite code', ph);
  await page.fill('#rgPhone', '771000001'); await page.fill('#rgPass', 'secret12'); await page.fill('#rgPass2', 'secret12'); await page.fill('#rgRef', ''); await page.click('#rgSubmit');
  await sleep(500);
  const tst = await page.evaluate(() => ({ t: (document.querySelector('#toastRoot .toast') || {}).innerText, main: !document.getElementById('mainView').classList.contains('hidden') }));
  check('Register Now with no invitation code shows the toast "Invitation code is required" and does not sign up', tst.t === 'Invitation code is required' && !tst.main, tst);
  await page.fill('#rgRef', INVITE); await page.click('#rgSubmit');
  check('a new member signs up and reaches the main screen', await mainShown(page));
  await sleep(2500);
  const sess = await page.evaluate(() => JSON.parse(localStorage.getItem('chr_session_v1') || 'null'));
  const goHome = async () => { await page.evaluate(() => document.querySelector('.tab-btn[data-tab="home"]').click()); await sleep(700); };
  await goHome();
  const apiCalls = []; page.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/k7x2/deposit')) apiCalls.push(u.pathname + ' @' + Date.now()); });

  console.log('\n── 1. The Recharge sheet takes the amount only, then opens a full page');
  await goHome(); await page.click('#qaRecharge'); await sleep(900);
  const sheet = await page.evaluate(() => ({ phone: !!document.getElementById('rcPhone'), nets: !!document.getElementById('rcNets'), txt: document.getElementById('modalRoot').innerText, go: (document.getElementById('rcGo') || {}).innerText }));
  check('the sheet has no phone number box and no network buttons any more', !sheet.phone && !sheet.nets, sheet);
  check('the sheet says Uganda Pay and has a Continue button', /Uganda Pay/.test(sheet.txt) && sheet.go === 'Continue', sheet);
  await page.fill('#rcAmt', '30000'); await sleep(200);
  const hist0 = await page.evaluate(() => history.length);
  await page.click('#rcGo');
  await sleep(250);
  const opening = await page.evaluate(() => ({ ugp: !!document.getElementById('ugp'), splash: !!document.querySelector('.ugp-proc'), procText: (document.querySelector('.ugp-proc p') || {}).innerText, spokes: document.querySelectorAll('.ugp-proc line').length, dark: (document.querySelector('.ugp-proc') ? getComputedStyle(document.querySelector('.ugp-proc')).backgroundColor : ''), sheet: !document.getElementById('modalRoot').classList.contains('hidden'), form: !!document.getElementById('ugpPhone'), amt: !!document.querySelector('.ugp-amt') }));
  check('Continue shows the dark "Processing payment..." card first (12 spokes), over the dimmed Recharge sheet, and the form is not shown yet', opening.ugp && opening.splash && opening.procText === 'Processing payment...' && opening.spokes === 12 && opening.dark === 'rgb(26, 28, 30)' && opening.sheet && !opening.form, opening);
  check('while the loader shows, the page is still opening (no amount card, as in the screenshot)', !opening.amt, opening);
  await shot('0-processing');
  await sleep(1300);
  const form = await page.evaluate(() => { const r = document.getElementById('ugp').getBoundingClientRect(); const cs = getComputedStyle(document.getElementById('ugp')); return { w: r.width, h: r.height, x: r.x, y: r.y, pos: cs.position, title: (document.querySelector('.ugp-ttl') || {}).innerText, amount: (document.querySelector('.ugp-amt b') || {}).innerText, splash: !!document.querySelector('.ugp-splash'), field: !!document.getElementById('ugpPhone'), pay: (document.querySelector('.ugp-pay') || {}).innerText, ops: [...document.querySelectorAll('.ugp-op')].map(b => b.innerText.trim()) }; });
  check('the Uganda Pay page covers the whole phone screen (not a short sheet)', form.pos === 'fixed' && form.w === 390 && form.h === 844 && form.x === 0 && form.y === 0, form);
  check('it shows the title, the amount, MTN and Airtel, the number field and the Pay button', form.title === 'UGANDA PAY' && form.amount === '30,000' && form.ops.join() === 'MTN,Airtel' && form.field && /Pay 30,000 UGX/.test(form.pay) && !form.splash, form);
  check('no payment request was sent while the page opened', !apiCalls.some(c => /ugpay\/order/.test(c)), apiCalls);
  await shot('1-form');

  console.log('\n── 2. The number is checked while it is typed');
  await page.click('.ugp-op.airtel'); await sleep(200);
  await page.type('#ugpPhone', '0771234567', { delay: 15 }); await sleep(250);
  let fb = await page.evaluate(() => ({ err: (document.querySelector('.ugp-err') || {}).innerText, hint: (document.querySelector('.ugp-hint span') || {}).innerText, sw: (document.querySelector('.ugp-hint button') || {}).innerText, red: document.getElementById('ugpField').classList.contains('err'), border: getComputedStyle(document.getElementById('ugpField')).borderColor, bg: getComputedStyle(document.getElementById('ugpField')).backgroundColor }));
  check('Airtel with a 077 number: the red words say it is not a valid Airtel Uganda number', fb.err === 'This is not a valid Airtel Uganda number.' && fb.red, fb);
  check('and a card says "This number looks like MTN" with a Switch to MTN button', fb.hint === 'This number looks like MTN' && fb.sw === 'Switch to MTN', fb);
  check('the field is red (border) on a pink background', /^rgb\(2[0-9]{2}, [0-9]{2,3}, [0-9]{2,3}\)$/.test(fb.border) && fb.bg !== 'rgb(253, 254, 255)', fb);
  await shot('2-error-hint');
  await page.click('.ugp-hint button'); await sleep(250);
  fb = await page.evaluate(() => ({ err: (document.querySelector('.ugp-err') || {}).innerText || '', sel: (document.querySelector('.ugp-op.sel') || {}).innerText.trim(), val: document.getElementById('ugpPhone').value }));
  check('Switch to MTN selects MTN, keeps the number and clears the error', fb.sel === 'MTN' && fb.val === '0771234567' && fb.err === '', fb);
  await page.click('.ugp-op.mtn'); await page.fill('#ugpPhone', ''); await page.type('#ugpPhone', '0731234567', { delay: 15 }); await sleep(250);
  fb = await page.evaluate(() => ({ err: (document.querySelector('.ugp-err') || {}).innerText, hint: (document.querySelector('.ugp-hint span') || {}).innerText }));
  check('MTN with a 073 number: not valid MTN, looks like Airtel', fb.err === 'This is not a valid MTN Uganda number.' && fb.hint === 'This number looks like Airtel', fb);
  await page.fill('#ugpPhone', ''); await page.type('#ugpPhone', '0431234567', { delay: 15 }); await sleep(250);
  fb = await page.evaluate(() => ({ err: (document.querySelector('.ugp-err') || {}).innerText, hint: !!document.querySelector('.ugp-hint') }));
  check('a 043 number is on neither network: "not a valid Uganda phone number", no "looks like" card', fb.err === 'This is not a valid Uganda phone number.' && !fb.hint, fb);
  await page.click('.ugp-op.airtel'); await page.fill('#ugpPhone', ''); await page.type('#ugpPhone', '077123456', { delay: 5 }); await sleep(150);
  check('nothing is judged before the 10th digit: nine digits of a wrong-network number show no error and no card', await page.evaluate(() => !document.querySelector('.ugp-err') && !document.querySelector('.ugp-hint')));
  await page.type('#ugpPhone', '7', { delay: 5 }); await sleep(150);
  check('the moment the 10th digit is typed, the error and the "looks like MTN" card appear', await page.evaluate(() => /not a valid Airtel/.test((document.querySelector('.ugp-err') || {}).innerText || '') && /looks like MTN/.test((document.querySelector('.ugp-hint span') || {}).innerText || '')));
  await page.keyboard.press('Backspace'); await sleep(150);
  check('deleting the 10th digit clears it again', await page.evaluate(() => !document.querySelector('.ugp-err')));
  for (const [net, num, ok] of [['mtn', '0761234567', true], ['mtn', '0771234567', true], ['mtn', '0781234567', true], ['mtn', '0791234567', true], ['airtel', '0701234567', true], ['airtel', '0731234567', true], ['airtel', '0741234567', true], ['airtel', '0751234567', true], ['airtel', '0761234567', false], ['mtn', '0701234567', false]]) {
    await page.click('.ugp-op.' + net); await page.fill('#ugpPhone', ''); await page.type('#ugpPhone', num, { delay: 5 }); await sleep(120);
    const e = await page.evaluate(() => (document.querySelector('.ugp-err') || {}).innerText || '');
    check(net + ' with ' + num + (ok ? ' shows no error' : ' shows an error'), ok ? e === '' : /not a valid/.test(e), e);
  }
  await page.click('.ugp-op.mtn'); await page.fill('#ugpPhone', ''); await page.type('#ugpPhone', '+256', { delay: 5 }); await sleep(120);
  check('typing +256 first is not an error while it is being typed (the number so far is only the country code)', await page.evaluate(() => !document.querySelector('.ugp-err') && document.getElementById('ugpPhone').value === '+256'));
  await page.type('#ugpPhone', '771', { delay: 5 }); await sleep(120);
  check('+256771 is still no error (an MTN start)', await page.evaluate(() => !document.querySelector('.ugp-err')));
  await page.type('#ugpPhone', '234567', { delay: 5 }); await sleep(120);
  check('the whole +256771234567 is accepted too', await page.evaluate(() => !document.querySelector('.ugp-err')));
  await page.fill('#ugpPhone', ''); await page.type('#ugpPhone', '07712', { delay: 5 }); await sleep(120);
  check('a short number with a right start is not an error yet', await page.evaluate(() => !document.querySelector('.ugp-err')));
  await page.click('.ugp-pay'); await sleep(250);
  check('Pay with a short number shows the "valid phone number" words and no confirm dialog', await page.evaluate(() => /Enter a valid phone number/.test((document.querySelector('.ugp-err') || {}).innerText || '') && !document.querySelector('.ugp-cbg')));

  console.log('\n── 3. Pay -> Confirm -> loader -> the transfer page');
  await page.click('.ugp-op.airtel'); await page.fill('#ugpPhone', ''); await page.type('#ugpPhone', '0731880221', { delay: 5 }); await sleep(150);
  await page.fill('#ugpPhone', ''); await page.click('.ugp-pay'); await sleep(400);
  const warn = await page.evaluate(() => ({ t: (document.querySelector('.ugp-toast') || {}).innerText, shown: !!document.querySelector('.ugp-toast.show') }));
  check('Pay with an empty number shows the warning "Please enter your phone number." at the top, and no dialog opens', warn.shown && /Please enter your phone number\./.test(warn.t || '') && !(await page.evaluate(() => !!document.querySelector('.ugp-cbox'))), warn);
  await shot('3a-needphone');
  await page.type('#ugpPhone', '0731880221', { delay: 5 }); await sleep(150);
  await page.click('.ugp-pay'); await sleep(300);
  const cf = await page.evaluate(() => ({ t: document.querySelector('.ugp-cbox') && document.querySelector('.ugp-cbox').innerText.replace(/\s+/g, ' ') }));
  check('the confirm dialog shows the operator, the number and the amount', /Confirm payment/.test(cf.t) && /Airtel/.test(cf.t) && /0731880221/.test(cf.t) && /UGX 30,000/.test(cf.t), cf);
  await shot('3-confirm');
  await page.click('.ugp-cb .c'); await sleep(250);
  check('Cancel closes the dialog and sends nothing', await page.evaluate(() => !document.querySelector('.ugp-cbg')) && !apiCalls.some(c => /ugpay\/order/.test(c)), apiCalls);
  await page.click('.ugp-pay'); await sleep(250); await page.click('.ugp-cb .ok'); await sleep(250);
  const sub = await page.evaluate(() => ({ box: !!document.querySelector('.ugp-cbox'), ok: (document.querySelector('.ugp-cb .ok') || {}).innerText, okDis: (document.querySelector('.ugp-cb .ok') || {}).disabled, spin: !!document.querySelector('.ugp-cb .ok .ugp-sp'), canDis: (document.querySelector('.ugp-cb .c') || {}).disabled }));
  check('Confirm keeps the dialog and turns the button to a spinner with "Submitting…", Cancel goes pale and cannot be tapped', sub.box && /^Submitting/.test(sub.ok || '') && sub.okDis && sub.spin && sub.canDis, sub);
  await shot('3b-submitting');
  await sleep(1800);
  const tr = await page.evaluate(() => ({ txt: document.getElementById('ugp').innerText.replace(/[ \t]+/g, ' '), merchant: (document.getElementById('ugpMerchant') || {}).innerText, timer: (document.getElementById('ugpTimer') || {}).innerText, paid: (document.getElementById('ugpPaidBtn') || {}).innerText, steps: document.querySelectorAll('.ugp-steps li').length, st: document.querySelectorAll('.ugp-st').length, how: !!document.querySelector('.ugp-how.open'), doc: document.documentElement.scrollWidth }));
  check('the transfer page shows the Merchant ID, the account name, the amount and the number paid from', tr.merchant === '7329749' && /FRED MINDREA/.test(tr.txt) && /30,000/.test(tr.txt) && /0731880221/.test(tr.txt), tr);
  check('it shows the 30 minute clock', /^(29|30):\d\d$/.test(tr.timer || ''), tr.timer);
  check('Airtel shows "How to transfer with USSD" with its five steps and the dial code *185*9#', /How to transfer with USSD/.test(tr.txt) && tr.st === 5 && /\*185\*9#/.test(tr.txt) && /1\. Copy Merchant ID/.test(tr.txt) && /5\. Enter your PIN and tap Send/.test(tr.txt), tr);
  check('"How to transfer?" is open with the seven steps, and the red Dial and the Copy buttons are there', tr.how && tr.steps === 7 && /Dial/.test(tr.txt), tr);
  check('"I have paid" is in its own card and the page does not scroll sideways', /I have paid/.test(tr.paid || '') && tr.doc <= 390, tr);
  await shot('4-transfer-top');
  await page.evaluate(() => { document.getElementById('ugp').scrollTop = 99999; }); await sleep(250); await shot('5-transfer-bottom');
  await page.evaluate(() => { document.getElementById('ugp').scrollTop = 0; });

  console.log('\n── 4. "I have paid" never credits; the admin\'s Approve does, and the page turns by itself');
  const walletNow = async () => { const r = await fetch(WEB + '/k7x2/account', { headers: { Authorization: 'Bearer ' + sess.token } }).then(x => x.json()); return r.account.walletBalance; };
  const w0 = await walletNow();
  await page.evaluate(() => document.getElementById('ugp') && document.getElementById('ugpPaidBtn').click()); await sleep(1500);
  const afterPaid = await page.evaluate(() => ({ msg: (document.getElementById('ugpMsg') || {}).innerText, btn: (document.getElementById('ugpPaidBtn') || {}).innerText, dis: (document.getElementById('ugpPaidBtn') || {}).disabled }));
  check('the page says "Payment not received yet. Please try again later." and the button counts down', /Payment not received yet/.test(afterPaid.msg || '') && afterPaid.dis && /\(\d+s\)/.test(afterPaid.btn), afterPaid);
  check('the wallet did not change', (await walletNow()) === w0, [w0]);
  const list = await adm('/admin/deposits/list', {});
  const row = (list.deposits || []).find(d => d.ugpay);
  check('the order is in the admin Deposits list as a Uganda Pay order, claimed, waiting for Approve', !!row && row.status === 'claimed' && row.amount === 30000, row);
  await shot('6-claimed');
  const ap = await adm('/admin/deposit/approve', { orderId: row.id });
  check('the owner approves it', ap.status === 'success', ap);
  await page.waitForSelector('#ugp .ugp-done', { timeout: 20000 }).then(() => check('within a few seconds the page notices and turns to the success card by itself', true), () => check('within a few seconds the page notices and turns to the success card by itself', false));
  await sleep(600);
  const ok = await page.evaluate(() => ({ ugp: !!document.getElementById('ugp'), title: (document.querySelector('#ugp .ugp-done h2') || {}).innerText, amt: (document.querySelector('#ugp .ugp-da') || {}).innerText, head: !!document.querySelector('#ugp .ugp-hd'), tick: !!document.querySelector('#ugp .ugp-dc svg'), pay: !!document.getElementById('ugpPaidBtn') }));
  check('the card says "Your payment has arrived." and "Amount received: 30,000 UGX", under the Uganda Pay header, with a green tick and no Pay buttons', ok.ugp && ok.title === 'Your payment has arrived.' && ok.amt === 'Amount received: 30,000 UGX' && ok.head && ok.tick && !ok.pay, ok);
  await shot('8-success');
  await page.click('.ugp-x'); await sleep(1200);
  const after = await page.evaluate(() => ({ ugp: !!document.getElementById('ugp'), sheet: !document.getElementById('modalRoot').classList.contains('hidden') }));
  check('leaving the success page closes it and the Recharge sheet under it', !after.ugp && !after.sheet, after);
  check('the wallet went up by exactly UGX 30,000, once', (await walletNow()) === w0 + 30000, [w0, await walletNow()]);
  await page.evaluate(() => { try { localStorage.removeItem('chronova_ugp_order'); } catch (_) {} });

  console.log('\n── 5. The phone\'s Back button closes only the Uganda Pay page');
  await goHome(); await page.click('#qaRecharge'); await sleep(700); await page.fill('#rcAmt', '20000'); await page.click('#rcGo'); await sleep(1500);
  check('the page is open', await page.evaluate(() => !!document.getElementById('ugp')));
  await page.goBack(); await sleep(700);
  const back = await page.evaluate(() => ({ ugp: !!document.getElementById('ugp'), sheet: !document.getElementById('modalRoot').classList.contains('hidden'), amt: (document.getElementById('rcAmt') || {}).value }));
  check('Back closes the Uganda Pay page and leaves the Recharge sheet open with its amount', !back.ugp && back.sheet && back.amt === '20,000', back);
  await page.click('#rcGo'); await sleep(1500); await page.click('.ugp-x'); await sleep(700);
  const xx = await page.evaluate(() => ({ ugp: !!document.getElementById('ugp'), sheet: !document.getElementById('modalRoot').classList.contains('hidden') }));
  check('the X closes only the page too', !xx.ugp && xx.sheet, xx);
  await page.goBack(); await sleep(600);
  check('one more Back closes the sheet', await page.evaluate(() => document.getElementById('modalRoot').classList.contains('hidden')));

  console.log('\n── 6. An unpaid order is picked up again, and the old gateways are never called');
  await goHome(); await page.click('#qaRecharge'); await sleep(700); await page.fill('#rcAmt', '25000'); await page.click('#rcGo'); await sleep(1500);
  await page.click('.ugp-op.mtn'); await page.fill('#ugpPhone', '0771880221'); await page.click('.ugp-pay'); await sleep(250); await page.click('.ugp-cb .ok'); await sleep(2200);
  check('an MTN order shows the one-line code with the Merchant ID and the amount, and the short steps', await page.evaluate(() => /\*165\*3\*8000111\*25000\*1#/.test(document.getElementById('ugp').innerText) && !!document.querySelector('.ugp-dbtn')));
  await shot('7-mtn-transfer');
  await page.click('.ugp-x'); await sleep(600); await page.goBack().catch(() => {}); await sleep(600);
  await page.reload(); check('after a reload the member is still signed in', await mainShown(page)); await sleep(2500);
  await goHome(); await page.click('#qaRecharge'); await sleep(700); await page.fill('#rcAmt', '25000'); await page.click('#rcGo'); await sleep(1800);
  check('opening the same amount again carries on with the order that was not paid (the transfer page, not the form)', await page.evaluate(() => !!document.getElementById('ugpMerchant') && document.getElementById('ugpMerchant').innerText === '8000111'));
  check('the app never called the old MarzPay, ObPay or ZengaPay recharge routes', !apiCalls.some(c => /deposit\/(marzpay|obpay|zengapay)/.test(c)), apiCalls);
  check('Uganda Pay calls went to the new routes', apiCalls.some(c => /deposit\/ugpay\/order/.test(c)) && apiCalls.some(c => /deposit\/ugpay\/check/.test(c)), apiCalls.map(c => c.split(' ')[0]));
  console.log('\n── 7. The owner\'s panel: the Uganda Pay tab, and the order in Deposits');
  const apg = await ctx.newPage();
  apg.on('pageerror', e => errs.push('admin: ' + String(e).slice(0, 200)));
  await apg.goto(SITE + '/' + ADMIN_PATH + '/'); await apg.waitForSelector('#keyInput', { timeout: 15000 });
  await apg.fill('#keyInput', 'test-admin-key'); await apg.click('#loginBtn');
  await apg.waitForFunction(() => !document.getElementById('shell').classList.contains('hidden'), { timeout: 15000 }).catch(() => {});
  check('the owner signs in and sees the Uganda Pay tab', await apg.evaluate(() => { const t = document.getElementById('ugPayTab'); return !!t && !t.classList.contains('hidden') && /Uganda Pay/.test(t.innerText); }));
  await apg.click('#ugPayTab'); await sleep(1500);
  const tab = await apg.evaluate(() => ({ cards: [...document.querySelectorAll('.panel-card[data-kind]')].map(c => c.dataset.kind + ':' + c.querySelector('.ugpCode').value + ':' + c.querySelector('.ugpName').value), txt: document.getElementById('content').innerText }));
  check('it shows one card per network with the saved Merchant IDs and names', tab.cards.join() === 'mtn:8000111:CHRONOVA LTD,airtel:7329749:FRED MINDREA', tab.cards);
  check('it says members pay only by Uganda Pay, and shows the allowed number starts', /Uganda Pay only/.test(tab.txt) && /076, 077, 078, 079/.test(tab.txt) && /070, 073, 074, 075/.test(tab.txt), tab.txt.slice(0, 300));
  await apg.fill('.panel-card[data-kind="mtn"] .ugpCode', '8000999'); await apg.click('.panel-card[data-kind="mtn"] .ugpSave'); await sleep(1500);
  let lst = await adm('/admin/ugpay/list', {});
  check('Save in the panel changes the Merchant ID on the server', (lst.channels || []).find(c => c.kind === 'mtn').merchantCode === '8000999', lst);
  await apg.fill('.panel-card[data-kind="mtn"] .ugpCode', '80'); await apg.click('.panel-card[data-kind="mtn"] .ugpSave'); await sleep(1200);
  check('a bad Merchant ID is refused with words, and the saved one stays', /3 to 12 digits/.test(await apg.evaluate(() => (document.getElementById('adToast') || {}).innerText || '')) && (await adm('/admin/ugpay/list', {})).channels.find(c => c.kind === 'mtn').merchantCode === '8000999');
  await apg.click('[data-tab="deposits"]'); await sleep(1800);
  const dep = await apg.evaluate(() => document.getElementById('content').innerText);
  check('the Deposits tab lists the unpaid Uganda Pay order as Uganda Pay with its network and Merchant ID', /Uganda Pay/.test(dep) && /Merchant ID 8000111/.test(dep), dep.slice(0, 400));
  await apg.close();
  check('no script error on the page or the panel', errs.length === 0, errs);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  await stop(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.error('SUITE CRASH:', e); await stop(); process.exit(1); });
