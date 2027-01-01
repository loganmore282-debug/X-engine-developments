'use strict';
// Uganda Pay on the BUILT app against the real server (Uganda only): the Deposit page offers it once the owner saved a Merchant ID, the form, the confirm dialog, the transfer page, "I have paid" (never credits),
// the phone Back button, resuming the same order, and the credited screen once the owner approves it. A Cote d'Ivoire member never sees it.
// node test-choco-ugpay-ui.js
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js');
const ROOT = path.join(__dirname, 'user'), API = 'https://api.choco.example.com', PW = 'Test-pass-77!';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
async function run(rk) {
  const h = harness('ugpui' + rk); let br, web, fails = 0, n = 0; const ug = true, phone = '771234567';
  const ok = (c, m, x) => { n++; if (!c) { fails++; console.log('FAIL ' + rk + ' ' + m + (x === undefined ? '' : ' ' + JSON.stringify(x).slice(0, 300))); } };
  try {
    await h.start({ TZ: 'UTC' });
    web = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0] === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
    await new Promise(r => web.listen(0, '127.0.0.1', r)); br = await chromium.launch();
    const ctx = await br.newContext({ viewport: { width: 384, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'no-preference', locale: ug ? 'en-GB' : 'fr-FR', timezoneId: ug ? 'Africa/Kampala' : 'Africa/Abidjan' });
    await ctx.addInitScript("try{localStorage.setItem('choco_region','" + rk + "')}catch(e){}"); const p = await ctx.newPage(), errs = [], bad = []; let bump = 0, quiet = false;
    p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
    p.on('response', r => { if (!quiet && r.status() >= 400 && r.url().startsWith(API)) bad.push(r.status() + ' ' + r.url().slice(API.length)); });
    await p.route(API + '/**', async r => { const q = r.request(), u = q.url().slice(API.length); try { const hd = { ...q.headers() }; delete hd.host; delete hd['content-length']; const x = await fetch(h.base + u, { method: q.method(), headers: hd, body: q.postData() || undefined }); let b = Buffer.from(await x.arrayBuffer());
      if (bump && u.startsWith('/account') && x.status === 200) { try { const j = JSON.parse(b); if (j.account && j.account.walletBalance != null) { j.account.walletBalance += bump; b = Buffer.from(JSON.stringify(j)); } } catch (_) {} }   // "money arrived": only the figure of the real answer moves
      const o = {}; x.headers.forEach((v, k) => { if (!/encoding|length|transfer/.test(k)) o[k] = v; }); o['access-control-allow-origin'] = '*'; await r.fulfill({ status: x.status, headers: o, body: b }); } catch (_) { await r.abort().catch(() => {}); } });
    await p.route(/fonts\.g/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const go = async (nm, prm, ms) => { await p.evaluate(([a, b]) => { try { closeAnnouncement(); } catch (_) {} return uiGo(a, b, { fast: true }); }, [nm, prm || null]); await p.waitForTimeout(ms || 250); };
    await p.goto('http://127.0.0.1:' + web.address().port + '/index.html'); await p.waitForFunction(() => getComputedStyle(document.getElementById('authScreen')).display !== 'none' && typeof showAuthTab === 'function', null, { timeout: 20000 }); await p.waitForTimeout(600);
    // sign up through the form
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('.status-scrim')).display === 'none'), 'no light band over the dark sign-in page');
    await p.evaluate(() => showAuthTab('register')); await p.fill('#regUsername', 'user' + Math.random().toString(36).slice(2, 8)); await p.fill('#regPhone', phone); await p.fill('#regPassword', PW); await p.fill('#regPassword2', PW); if (await p.locator('#regTermsBox').getAttribute('aria-checked') !== 'true') await p.locator('#regTermsBox').click();
    await p.click('#regBtn'); await p.waitForFunction(() => STATE.user && STATE.page === 'home' && getComputedStyle(document.getElementById('app')).display !== 'none', null, { timeout: 15000 }); await p.waitForTimeout(1200);
    const uid = await p.evaluate(() => STATE.user.uid), tok = () => p.evaluate(() => JSON.parse(localStorage.getItem('choco_auth_session')).token), acc = async () => (await h.call('GET', '/account', null, await tok())).j.account;
    // ── nothing is offered until the owner saves a Merchant ID ──
    await h.admin('POST', '/admin/settings/update', { settings: { minDeposit: 10000, maxDeposit: 5000000, depositMethod: 'bankpay' } }, 'ug'); await p.waitForTimeout(300);
    await p.evaluate(() => loadSettings(0)); await go('deposit', null, 700);
    ok(await p.locator('.ugp-btn').count() === 0 && await p.locator('#depPhone').count() === 0, 'before a Merchant ID is saved the Deposit page offers no Uganda Pay (and no gateway either, even with BankPay chosen)');
    ok(/paused/i.test(await p.locator('#pageHost').innerText()), 'and says deposits are paused', await p.locator('#pageHost').innerText());
    const pubBefore = (await h.call('GET', '/public/settings?region=ug', null, null)).j.settings || {};
    ok(pubBefore.ugandaPay === false, 'the public settings say Uganda Pay is off', pubBefore.ugandaPay);
    let r = await h.admin('POST', '/admin/ugpay/save', { kind: 'mtn', accountName: 'JULIET NABIFO', merchantCode: '0772123456' }, 'ug'); ok(r.j.status === 'success', 'the owner saves the MTN Merchant ID', r.j);
    r = await h.admin('POST', '/admin/ugpay/save', { kind: 'airtel', accountName: 'JULIET NABIFO', merchantCode: '0751234567' }, 'ug'); ok(r.j.status === 'success', 'and the Airtel one', r.j);
    const pub = (await h.call('GET', '/public/settings?region=ug', null, null)).j.settings || {};
    ok(pub.ugandaPay === true && JSON.stringify(pub.ugandaPayKinds) === '["mtn","airtel"]', 'the public settings now offer MTN and Airtel', [pub.ugandaPay, pub.ugandaPayKinds]);
    ok(!/0772123456|0751234567/.test(JSON.stringify(pub)), 'and never carry a Merchant ID');
    await p.evaluate(() => loadSettings(0)); await go('home', null, 300); await go('deposit', null, 800);
    const dtxt = await p.locator('#pageHost').innerText();
    ok(/Uganda Pay/.test(dtxt) && !/BankPay|PesaJet|MarzPay/i.test(dtxt), 'once saved, the Deposit page shows Uganda Pay as the way to pay and names no gateway', dtxt.slice(0, 400));
    ok(await p.locator('#depPhone').count() === 0 && await p.locator('.ugp-btn').count() === 0, 'with no mobile-money number box and no second button: one way to pay');
    ok(await p.locator('[data-tab]').count() === 0, 'and no tabs (USDT and card are off)');
    ok((await h.call('GET', '/public/settings?region=ug')).j.settings.gatewayRecharge === false, 'the public settings say gateway recharges are off');
    await p.fill('#depAmount', ''); await p.click('#depSubmitBtn'); await p.waitForTimeout(400);
    ok(await p.locator('#ugp').count() === 0, 'with no amount typed the page does not open');
    await p.fill('#depAmount', '5000'); await p.click('#depSubmitBtn'); await p.waitForTimeout(400);
    ok(await p.locator('#ugp').count() === 0, 'an amount under the minimum does not open it');
    // ── the form ──
    const reqs = []; p.on('request', q => { if (/ugpay/.test(q.url())) reqs.push(q.method() + ' ' + q.url().replace(/^.*\/deposit/, '/deposit')); });
    await p.fill('#depAmount', '10000'); await p.click('#depSubmitBtn'); await p.waitForSelector('#ugpMain', { timeout: 8000 });
    // The owner's screenshot: tapping Continue shows the loader first (blurred page, ring, logo, "UGANDA PAY", "Loading"), and only then the form.
    const ld = await p.evaluate(() => { const sp = document.querySelector('#ugp .ugp-splash'); if (!sp) return null; const r = sp.getBoundingClientRect(), lg = sp.querySelector('.ugp-lg img'), card = document.querySelector('#ugpMain .ugp-spin'); return { t: sp.innerText.replace(/\s+/g, ' ').trim(), full: r.width >= innerWidth - 1 && r.height >= innerHeight - 1, img: !!lg, card: !!card, cardT: card ? card.innerText.trim() : '', form: !!document.querySelector('#ugp #ugpPhone') }; });
    ok(ld && /UGANDA PAY/.test(ld.t) && /Loading/.test(ld.t) && ld.full && ld.img, 'tapping Continue shows the Uganda Pay loader over the whole screen: logo, "UGANDA PAY", "Loading"', ld);
    ok(ld.card && /Loading/.test(ld.cardT) && !ld.form, 'with the page behind it still showing its own "Loading..." card and no form yet', ld);
    const og = await p.evaluate(() => { const c = document.querySelector('#ugpMain'), r = c.getBoundingClientRect(), sp = c.querySelector('.ugp-spin span').getBoundingClientRect(), em = c.querySelector('.ugp-spin em').getBoundingClientRect(); return { amt: !!document.querySelector('#ugp .ugp-amt'), h: r.height, ring: sp.top + sp.height / 2 - r.top, rw: sp.width, txt: em.top + em.height / 2 - r.top, op: getComputedStyle(document.querySelector('#ugp .ugp-wrap')).opacity, flag: getComputedStyle(document.querySelector('#ugp .ugp-flag')).visibility }; });
    // measured on the owner's loader screenshot: the page behind it is the header and ONE card (no amount card), 206 high, ring 81 down, "Loading..." 117 down, half faded, header picture not loaded yet
    ok(og.amt === false, 'behind the loader there is no amount card, only the header and one card', og);
    ok(Math.abs(og.h - 207) <= 3 && Math.abs(og.ring - 81) <= 2 && Math.abs(og.txt - 117) <= 3, 'the card is 206 high with the ring 81 and "Loading..." 117 px down, as on the screenshot', og);
    ok(og.op === '0.5' && og.flag === 'hidden', 'the page behind is half faded and its header picture is not shown yet', og);
    ok(reqs.length === 0, 'the loader asks the server nothing when there is no earlier order', reqs);
    await p.waitForSelector('#ugp .ugp-splash', { state: 'detached', timeout: 8000 }); await p.waitForTimeout(200);
    const fc = [await p.locator('#ugp #ugpPhone').count(), await p.locator('#ugpMain .ugp-spin').count()]; ok(fc[0] === 1 && fc[1] === 0, 'then the loader goes and the form is there', fc);
    ok(await p.evaluate(() => document.body.classList.contains('ugp-open')), 'the page is open over the Deposit page');
    const vw = await p.evaluate(() => innerWidth); const box = async q => p.evaluate(q => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(), sc = document.getElementById('ugp').scrollTop; return { x: r.left, y: r.top + sc, w: r.width, h: r.height }; }, q);
    const near = (a, b, t) => Math.abs(a - b) <= (t || 1);
    let b = await box('.ugp-hd'); ok(b && near(b.x, 13) && near(b.y, 12) && near(b.w, vw - 26, 1) && near(b.h, 52), 'the header card is 52 high, 13 from the sides', b);
    b = await box('.ugp-amt'); ok(b && near(b.y, 76) && near(b.h, 71), 'the Amount card sits at 76, 71 high', b);
    b = await box('#ugpMain'); ok(b && near(b.y, 159) && near(b.h, 296, 4), 'the main card starts at 159', b);
    b = await box('.ugp-seg'); ok(b && near(b.h, 48), 'the operator control is 48 high', b);
    b = await box('.ugp-phone'); ok(b && near(b.h, 48), 'the number box is 48 high', b);
    b = await box('.ugp-pay'); ok(b && near(b.h, 42.7), 'the Pay button is 42.7 high', b);
    ok(/10,000/.test(await p.textContent('.ugp-amt b')) && /Pay 10,000 UGX/.test(await p.textContent('.ugp-pay')), 'the amount from the Deposit page is carried over: ' + await p.textContent('.ugp-pay'));
    ok(await p.locator('.ugp-op.sel.mtn').count() === 1, 'MTN is selected first');
    await p.click('.ugp-op.airtel'); ok(await p.locator('.ugp-op.sel.airtel').count() === 1, 'tapping Airtel selects it'); await p.click('.ugp-op.mtn');
    await p.click('.ugp-lang'); ok(await p.locator('.ugp-menu').count() === 1, 'the EN pill opens the language menu'); await p.locator('.ugp-menu button').nth(1).click(); await p.waitForTimeout(300);
    ok(!/Select operator/.test(await p.textContent('#ugp')), 'Kiswahili changes the words'); await p.click('.ugp-lang'); await p.locator('.ugp-menu button').nth(0).click(); await p.waitForTimeout(300);
    ok(/Select operator/.test(await p.textContent('#ugp')), 'English brings them back');
    await p.fill('#ugpPhone', '12345'); await p.click('.ugp-pay'); await p.waitForTimeout(400);
    ok(await p.locator('.ugp-toast.show').count() === 1 && await p.locator('.ugp-cbg').count() === 0, 'a short number is refused with a message, no confirm dialog');
    await p.waitForTimeout(3500);
    await p.fill('#ugpPhone', '0769968158'); await p.click('.ugp-pay'); await p.waitForSelector('.ugp-cbg', { timeout: 4000 });
    const ct = await p.textContent('.ugp-cbox'); ok(/Confirm payment/.test(ct) && /0769968158/.test(ct) && /UGX 10,000/.test(ct) && /MTN/.test(ct), 'the confirm dialog shows operator, number and amount', ct);
    await p.click('.ugp-cb .c'); await p.waitForTimeout(300); ok(await p.locator('.ugp-cbg').count() === 0, 'Cancel closes it');
    await p.click('.ugp-pay'); await p.waitForSelector('.ugp-cbg'); await p.click('.ugp-cb .ok'); await p.waitForSelector('.ugp-c1', { timeout: 9000 }); await p.waitForTimeout(500);
    // ── the transfer page ──
    const tp = await p.textContent('#ugp'); ok(/0772123456/.test(tp) && /JULIET NABIFO/.test(tp) && /\*165\*1\*1#/.test(tp) && /0769968158/.test(tp), 'the transfer page shows the Merchant ID, account name, dial code and number');
    b = await box('.ugp-code'); ok(b && near(b.h, 51.4), 'the Merchant ID box is 51.4 high', b);
    b = await box('.ugp-dbtn'); ok(b && near(b.h, 43.3), 'Dial & Copy is 43.3 high', b);
    b = await box('#ugpPaidBtn'); ok(b && near(b.h, 43), 'I have paid is 43 high', b);
    ok(/\d\d:\d\d/.test(await p.textContent('.ugp-timer')), 'a countdown shows in the header');
    await p.click('.ugp-how'); ok(await p.locator('.ugp-steps').count() === 1, '"How to transfer?" opens its steps');
    const mtnSteps = await p.$$eval('.ugp-steps li', l => l.map(x => x.innerText)), mtnNote = await p.textContent('#ugp .ugp-c2 .ugp-note:last-of-type');
    ok(mtnSteps.length === 6 && /^Dial the code above on your MTN/.test(mtnSteps[0]) && /recipient's MTN number/.test(mtnSteps[1]) && /amount/.test(mtnSteps[2]) && /recipient's name/.test(mtnSteps[3]) && /PIN/.test(mtnSteps[4]) && /Confirm to complete/.test(mtnSteps[5]) && !mtnSteps.some(x => /reason/i.test(x)), 'MTN shows the 6 send-money steps, as the owner gave them', mtnSteps);
    ok(/SMS confirming the transfer/.test(mtnNote), 'and the SMS line under them', mtnNote);
    const airSteps = await p.evaluate(() => ugpSteps('airtel', 'Airtel Money', 'Airtel').replace(/<\/li>$/, '').split('</li>').map(x => x.replace('<li>', '')));
    ok(airSteps.length === 7 && /^Dial the code above on your Airtel/.test(airSteps[0]) && /recipient(&#39;|')s Airtel number/.test(airSteps[1]) && /reason for sending/.test(airSteps[3]) && /Airtel Money PIN/.test(airSteps[5]) && /Confirm to complete/.test(airSteps[6]), 'Airtel shows the 7 steps (it also asks for the reason for sending)', airSteps);
    await p.click('.ugp-how');
    const dep = await p.evaluate(() => _ugp.order.depositId); const bal0 = (await acc()).walletBalance;
    await p.click('#ugpPaidBtn'); await p.waitForTimeout(1200);
    ok(/Payment not received yet/.test(await p.textContent('#ugpMsg')), 'I have paid never credits: "Payment not received yet"');
    ok(await p.locator('#ugpPaidBtn.cool, #ugpPaidBtn:disabled').count() === 1 && /\d+s/.test(await p.textContent('#ugpPaidBtn')), 'the button waits ~10 seconds before it can be pressed again: ' + await p.textContent('#ugpPaidBtn'));
    ok((await acc()).walletBalance === bal0, 'and the wallet did not move');
    let li = await h.admin('POST', '/admin/deposits/list', {}, 'ug'); let row = ((li.j.deposits || li.j.rows || []).find(d => d.id === dep)) || {};
    ok(row.ugpay === true && row.status === 'review' && row.method === 'manual', 'the owner sees it under Recharges, waiting for review', [row.ugpay, row.status, row.method]);
    ok(/number 0772123456/.test(row.reviewReason || '') && /0769968158/.test(row.reviewReason || ''), 'with the Merchant ID and the payer number to check', row.reviewReason);
    // ── Back ──
    await p.goBack(); await p.waitForTimeout(600);
    ok(await p.locator('#ugp').count() === 0 && !(await p.evaluate(() => document.body.classList.contains('ugp-open'))), 'the phone Back button closes Uganda Pay');
    ok(await p.evaluate(() => UI.cur) === 'deposit' && await p.locator('#depAmount').count() === 1, 'and the member is back on the Deposit page, not outside it');
    // ── resume: the same payment again does not make a second order ──
    await p.fill('#depAmount', '10000'); await p.click('#depSubmitBtn'); await p.waitForSelector('.ugp-c1', { timeout: 8000 });
    ok(/0772123456/.test(await p.textContent('#ugp')) && await p.evaluate(() => _ugp.order.depositId) === dep, 'opening it again with the same amount resumes the same order (no second order)');
    li = await h.admin('POST', '/admin/deposits/list', {}, 'ug'); const rows = (li.j.deposits || li.j.rows || []).filter(d => d.ugpay); ok(rows.length === 1, 'the owner has exactly one order', rows.map(d => d.status));
    // ── the owner approves ──
    r = await h.admin('POST', '/admin/deposit/force-credit', { depositId: dep }, 'ug'); ok(r.j.status === 'success', 'the owner approves it: ' + (r.j.message || ''));
    ok((await acc()).walletBalance === bal0 + 10000, 'the 10,000 is in the wallet only now', [bal0, (await acc()).walletBalance]);
    await p.evaluate(() => { _ugp.cool = 0; }); await p.click('#ugpPaidBtn'); const seen = await p.waitForFunction(() => /Recharge successful/.test((document.getElementById('toast') || {}).textContent || ''), null, { timeout: 5000 }).then(() => true, () => false); await p.waitForTimeout(500);
    ok(await p.locator('#ugp').count() === 0 && !(await p.evaluate(() => document.body.classList.contains('ugp-open'))), 'after the owner approves, the next check closes the Uganda Pay page');
    ok(seen, 'and the member is told "Recharge successful"');
    ok(await p.evaluate(() => UI.cur) === 'home', 'and lands on Home');
    ok(await p.evaluate(() => STATE.account.walletBalance) === bal0 + 10000, 'with the new balance shown', await p.evaluate(() => STATE.account.walletBalance));
    // ── BankPay, PesaJet and MarzPay recharges are refused for Uganda unless the owner's switch is on ──
    r = await h.call('POST', '/deposit/marzpay', { amount: 20000, phone: '0769968158' }, await tok()); ok(r.s === 400 && r.j.code === 'UGPAY_ONLY', 'a gateway recharge is refused: Uganda Pay only', r.j);
    ok(/Uganda Pay only/.test(r.j.message), 'with words that point to Uganda Pay');
    ok(!(await h.admin('POST', '/admin/deposits/list', {}, 'ug')).j.deposits.some(d => d.method !== 'manual'), 'and nothing was written for it');
    // ── a Cote d'Ivoire member is never offered it (the page drawn for that region has no button, whatever the settings say) ──
    const drawn = rk2 => p.evaluate(k => { const was = REGION.key; REGION.key = k; try { const o = UI_PAGES.deposit.render(); return JSON.stringify(o).includes('Uganda Pay') + '/' + ugpKinds().length; } finally { REGION.key = was; } }, rk2);
    ok(await drawn('ug') === 'true/2', 'the page drawn for Uganda shows Uganda Pay and offers two operators', await drawn('ug'));
    ok(await drawn('ci') === 'false/0', 'the page drawn for Cote d\'Ivoire never mentions Uganda Pay and offers no operator', await drawn('ci'));
    ok(!errs.length, 'no script errors', errs);
  } catch (e) { fails++; console.log('FAIL ' + rk + ' ' + String(e.stack || e).slice(0, 600)); }
  finally { try { br && await br.close(); } catch (_) {} try { web && web.close(); } catch (_) {} try { await h.stop(); } catch (_) {} }
  return { n, fails };
}
(async () => { const r = await run('ug'); console.log(r.fails ? 'FAILED ' + r.fails : 'PASS Uganda Pay pages (' + r.n + ' checks)'); process.exit(r.fails ? 1 : 0); })();
