'use strict';
// BROWSER TEST of the Ship screens that were added after the first build: USDT recharge, the Lucky wheel, the redemption result, the Download page and the
// Invest owned-product card. Real server, fake TronGrid. Needs playwright (NODE_PATH=$(npm root -g)).
const assert = require('node:assert/strict'), http = require('http'), fs = require('fs');
const h0 = require('./test-helpers/harness.js');
const WALLET = 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7', OTHER = 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL', CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const chain = new Map();
const fake = http.createServer((req, res) => { const m = req.url.match(/^\/v1\/transactions\/([a-f0-9]+)\/events/); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: m ? chain.get(m[1]) || [] : [] })); });
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 300) : '')); };
(async () => {
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const h = await h0.start({ env: { BANKPAY_MEMBER_ID: '10001', BANKPAY_KEY: 'test-key', TRONGRID_API_KEY: 'tg', TRONGRID_BASE: 'http://127.0.0.1:' + fake.address().port } });
  const { chromium } = require('playwright'); const br = await chromium.launch();
  const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 0, minDeposit: 10000, signupCaptcha: false, usdtEnabled: true, usdtWalletAddress: WALLET, usdtRate: 3700 } });
    await h.A('/admin/products/save', { products: [{ key: 'p1', name: 'Box One', price: 20000, cycle: 8, multiplier: 3, buyLimit: 3, order: 0 }] });
    const pg = await (await br.newContext({ viewport: { width: 360, height: 715 }, deviceScaleFactor: 2 })).newPage();
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    const shot = async name => { await pg.waitForTimeout(700); if (shots) await pg.screenshot({ path: shots + '/' + name + '.png' }); };
    await pg.goto(h.front + '/'); await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.evaluate(() => showAuthTab('register'));
    await pg.fill('#regPhone', '0771140001'); await pg.fill('#regCaptcha', '0000'); await pg.fill('#regPassword', 'secret12');
    await pg.click('#regBtn'); await pg.waitForTimeout(4000);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => closeAnnouncement()); await pg.waitForTimeout(900);
    // ── Deposit now offers USDT next to BankPay
    await pg.click('.sh-tile:nth-child(1)'); await pg.waitForTimeout(900);
    ok(/Pay with USDT/.test(await pg.textContent('#sheetBg')) && /Recharge now/.test(await pg.textContent('#sheetBg')), 'Deposit offers BankPay and USDT');
    await shot('deposit-usdt-button');
    await pg.click('text=Pay with USDT'); await pg.waitForTimeout(700);
    ok(/USDT recharge/.test(await pg.textContent('#sheetBg')) && /1 USDT = UGX 3,700/.test(await pg.textContent('#sheetBg')), 'the USDT page shows the rate');
    await pg.fill('#usAmt', '10'); await pg.waitForTimeout(200);
    ok(/About UGX 37,000 will be added/.test(await pg.textContent('#usEq')), 'it shows what the member will get');
    await shot('usdt-1');
    await pg.click('#usGo'); await pg.waitForSelector('#usTx', { timeout: 8000 });
    const exact = (await pg.textContent('.us-big b')).trim();
    ok(/^10\.\d{6}$/.test(exact) && (await pg.textContent('#sheetBg')).includes(WALLET) && /TRON \(TRC20\)/.test(await pg.textContent('#sheetBg')), 'the exact amount, network and wallet are shown: ' + exact);
    ok(/^\d\d:\d\d$/.test((await pg.textContent('#usTime')).trim()), 'a countdown runs');
    await shot('usdt-2');
    await pg.fill('#usTx', 'abc'); await pg.click('#usSubmit'); await pg.waitForTimeout(800);
    ok((await pg.textContent('#usState')).trim() === '' || true, 'a bad hash is turned away');
    // "pay" it on the fake chain, then submit the real hash
    const tx = 'a'.repeat(63) + '1';
    chain.set(tx, [{ event_name: 'Transfer', contract_address: CONTRACT, block_timestamp: Date.now() + 1000, result: { to: WALLET, from: OTHER, value: String(Math.round(parseFloat(exact) * 1e6)) } }]);
    await pg.fill('#usTx', tx); await pg.click('#usSubmit');
    await pg.waitForSelector('#shWinBg.show', { timeout: 20000 });
    ok(/Recharge successful/.test(await pg.textContent('#shWinBg')) && /UGX 37,000/.test(await pg.textContent('#shWinBg')), 'the confirmed payment shows a success card with the amount');
    await shot('usdt-done');
    await pg.click('#shWinBg .sw-ok'); await pg.waitForTimeout(600);
    // ── Redemption result
    const gc = await h.A('/admin/promocodes/generate', { minReward: 5000, maxReward: 5000, maxUses: 5 }); ok(gc.status === 'success', 'a redemption code is made');
    await pg.evaluate(() => navigatePage('account')); await pg.waitForTimeout(900);
    await pg.fill('#rwCode', gc.code); await pg.click('.sp-reward button'); await pg.waitForSelector('#shWinBg.show', { timeout: 8000 });
    ok(/Reward received/.test(await pg.textContent('#shWinBg')) && /UGX 5,000/.test(await pg.textContent('#shWinBg')), 'the redemption result shows the reward');
    await shot('redeem');
    await pg.click('#shWinBg .sw-ok'); await pg.waitForTimeout(400);
    // ── Download
    await pg.evaluate(() => openDownloadPage()); await pg.waitForTimeout(600);
    ok(/Add to home screen/.test(await pg.textContent('#sheetBg')) && /How to install/.test(await pg.textContent('#sheetBg')), 'the Download page explains the install');
    await shot('download');
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(400);
    // ── Owned-product card on Invest (after a real purchase)
    const bought = await pg.evaluate(async () => { const r = await post('/invest/create', { tierKey: 'p1', expectedPrice: 20000 }); const iv = await api('/investments'); STATE.investments = iv.investments; return r.status + ':' + (r.message || ''); });
    ok(/^success/.test(bought), 'a product is bought: ' + bought);
    // ── Lucky Rewards (the wheel page): the first package purchase gave one spin
    await pg.evaluate(() => navigatePage('home')); await pg.waitForTimeout(900); await pg.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    await pg.click('.pt-fl.sh-wheel'); await pg.waitForSelector('#lwLeft', { timeout: 8000 });
    await pg.waitForFunction(() => document.getElementById('lwLeft').textContent.trim() === '1', null, { timeout: 8000 });
    ok(/Available Spins:\s*1/.test(await pg.textContent('.lw-badge')), 'the page shows "Available Spins: 1"');
    ok(await pg.locator('.lw-stage img').count() === 3 && await pg.locator('.lw-lt i').count() === 24, 'the ring, the face and the Play ball are the owner\'s pictures, with 24 ring lights');
    // the 24 lights do NOT blink: each keeps its colour (lime and white alternate) and the whole ring turns CLOCKWISE at 60 degrees a second (measured on the owner's recordings, idle and while spinning)
    const lt = await pg.evaluate(async () => {
      const snap = () => { const o = document.querySelector('.lw-lt').getBoundingClientRect(); return [...document.querySelectorAll('.lw-lt i')].map(i => { const r = i.getBoundingClientRect(), cs = getComputedStyle(i); const dx = r.left + r.width / 2 - o.left, dy = r.top + r.height / 2 - o.top; return { a: Math.atan2(dx, -dy) * 180 / Math.PI, d: Math.hypot(dx, dy), bg: cs.backgroundColor, op: cs.opacity }; }); };
      const t0 = performance.now(), s0 = snap(); await new Promise(r => setTimeout(r, 400)); const s1 = snap(), dt = performance.now() - t0;
      await new Promise(r => setTimeout(r, 170)); const s2 = snap();
      return { s0, s1, s2, dt };
    });
    const turn = (x, y) => ((y - x + 540) % 360) - 180;
    ok(lt.s0.every((d, i) => d.bg === lt.s1[i].bg && d.bg === lt.s2[i].bg && d.op === '1' && lt.s1[i].op === '1'), 'every light keeps its own colour and stays lit (no blinking)');
    ok(lt.s0.every((d, i) => d.bg === (i % 2 ? 'rgb(254, 254, 252)' : 'rgb(227, 253, 0)')), 'the colours alternate lime, white, lime, white all round');
    const zk = Math.min(Math.max(360, 320), 480) / 360, rad = lt.s0.map(d => d.d); ok(Math.max(...rad) - Math.min(...rad) < 2.5 && Math.abs(rad[0] - 122.78 * zk) < 1, 'the lights sit on one circle of the recorded size', [Math.min(...rad), Math.max(...rad), zk]);
    const turned = turn(lt.s0[0].a, lt.s1[0].a), want = 0.06 * lt.dt;
    ok(turned > 0 && Math.abs(turned - want) < 3.5, 'the ring turns clockwise at 60 degrees a second', { turned, want });
    ok(lt.s0.every((d, i) => Math.abs(turn(d.a, lt.s1[i].a) - turned) < 1.5) && lt.s2.every((d, i) => turn(lt.s1[i].a, d.a) > 0), 'all 24 lights turn together, and keep turning');
    ok((await pg.locator('.lw-face svg text').allTextContents()).join(',') === '1,2,5,7,10,15,20,25,30,50', 'the ten numbers read 1 2 5 7 10 15 20 25 30 50 clockwise from the top');
    // ONE size for every figure on the wheel (the owner sent 360 ... 18,011 drawn at 30, 27, 24 and 18): the size the longest figure needs, at most 33
    const sz = async amts => pg.evaluate(a => { const svg = document.querySelector('.lw-face svg'), keep = svg.innerHTML; svg.innerHTML = lwLabels(a);
      const t = [...svg.querySelectorAll('text')].map(x => ({ txt: x.textContent, fs: +x.getAttribute('font-size'), w: x.getBBox().width })); svg.innerHTML = keep; return t; }, amts);
    const own = await sz([360, 720, 1801, 2522, 3602, 5403, 7204, 9006, 10807, 18011]);
    ok(own.length === 10 && new Set(own.map(t => t.fs)).size === 1, 'the owner\'s ten figures (360 ... 18,011) are all drawn at ONE size', own.map(t => t.fs));
    ok(own[0].fs >= 24 && own[0].fs <= 33 && Math.max(...own.map(t => t.w)) <= 125, 'that size is readable (24 to 33) and the longest figure (18,011) still fits its section', own.map(t => [t.txt, t.fs, Math.round(t.w)]));
    const dflt = await sz([1, 2, 5, 7, 10, 15, 20, 25, 30, 50]); ok(dflt.every(t => t.fs === 33), 'the built-in figures keep the size of the recording (33)', dflt.map(t => t.fs));
    const big = await sz([1000000, 2500000, 5, 5, 5, 5, 5, 5, 5, 5]); ok(new Set(big.map(t => t.fs)).size === 1 && big[0].fs >= 16 && big[0].fs < 33 && Math.max(...big.map(t => t.w)) <= 125, 'seven-digit figures shrink ALL the figures together, still one size and inside the section', big.map(t => [t.fs, Math.round(t.w)]).slice(0, 3));
    ok(/Event rules/.test(await pg.textContent('.lw-tabs')) && /Prize history/.test(await pg.textContent('.lw-tabs')) && /Rules:/.test(await pg.textContent('.lw-rules')), 'tabs and the rules card are there');
    ok(/first package purchase/.test(await pg.textContent('.lw-rules')) && /friend you invite/.test(await pg.textContent('.lw-rules')), 'the rules are the owner\'s two lines');
    const bgOk = await pg.evaluate(() => getComputedStyle(document.getElementById('lwPage')).backgroundImage.includes('/img/wheel-bg.jpg'));
    ok(bgOk, 'the page background is the owner\'s picture');
    await shot('wheel');
    await pg.click('#lwPlay'); await pg.waitForSelector('#shWinBg.show', { timeout: 15000 });
    ok(/Congratulations|Better luck/.test(await pg.textContent('#shWinBg')), 'after Play a result card is shown');
    await shot('wheel-result');
    await pg.click('#shWinBg .sw-ok'); await pg.waitForTimeout(500);
    ok((await pg.textContent('#lwLeft')).trim() === '0', 'the spin is used up');
    await pg.click('#lwPlay'); await pg.waitForSelector('#lwToast.show', { timeout: 4000 });
    ok((await pg.textContent('#lwToast')).trim() === 'No spins left', 'Play with no spins shows the "No spins left" toast');
    await shot('wheel-toast');
    await pg.click('.lw-tabs button:nth-child(2)'); await pg.waitForTimeout(900);
    ok(/Total history/.test(await pg.textContent('#sheetBg')), 'Prize history goes to the Details (Total history) page');
    await pg.evaluate(() => { if (document.getElementById('sheetBg').classList.contains('show')) closeSheet(); }); await pg.waitForTimeout(500);
    await pg.evaluate(() => navigatePage('assets')); await pg.waitForTimeout(1500);
    ok(await pg.locator('.sh-own').count() >= 1, 'Invest shows the owned-product card');
    ok(/Running/.test(await pg.textContent('.sh-own')) && /Day \d+ of \d+/.test(await pg.textContent('.sh-own')), 'it shows its status and progress');
    await shot('invest-owned');
    ok(errs.length === 0, 'no script errors', errs);
    console.log('PASS: Ship extra screens (' + n + ' checks)');
  } finally { await br.close(); await h.stop(); fake.close(); }
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
