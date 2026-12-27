'use strict';
// BROWSER TEST of the two ways Ship answers an empty or wrong box, measured from the owner's Deposit video (60 fps) and his screenshots:
//  * the Deposit page answers with the white notice card (orange "!" ring): it appears at once about 7.5 px above its place, drops, overshoots 4.7 px, rocks -1.55 / +1.45 degrees
//    and settles at 0.43 s at top 8 / left 32 / 318 px wide; it starts to fade 2.0 s after it appeared and is gone 85 ms later;
//  * every other page uses the BROWSER's own bubble "Please fill out this field." (required + reportValidity) and shows no card.
// Needs playwright (NODE_PATH=$(npm root -g)).
const assert = require('node:assert/strict'), h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
const near = (a, b, t) => Math.abs(a - b) <= t;
(async () => {
  const h = await h0.start();
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 0, signupCaptcha: true, minDeposit: 30000 } });
    const pg = await (await br.newContext({ viewport: { width: 360, height: 701 } })).newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { window.__bub = []; const o = HTMLInputElement.prototype.reportValidity; HTMLInputElement.prototype.reportValidity = function(){ window.__bub.push({ id: this.id, missing: this.validity.valueMissing, msg: this.validationMessage }); return o.call(this); }; });
    await pg.goto(h.front + '/');
    await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.waitForFunction(() => { const l = document.getElementById('loadingScreen'); return !l || getComputedStyle(l).display === 'none'; }, null, { timeout: 20000 });
    const bub = async () => pg.evaluate(() => { const b = window.__bub.slice(); window.__bub = []; return b; });
    const cardShown = () => pg.evaluate(() => { const b = document.getElementById('notifyBg'); return !!b && b.classList.contains('show'); });
    // ---- Login: an empty phone, then an empty password, get the browser bubble and no card
    await pg.evaluate(() => doLogin()); await pg.waitForTimeout(300);
    let b = await bub(); ok(b.length === 1 && b[0].id === 'loginPhone' && b[0].missing && /fill out this field/i.test(b[0].msg), 'Log in: an empty phone number gets the browser bubble', b);
    ok(!(await cardShown()), 'Log in: no notice card for an empty box');
    await pg.fill('#loginPhone', '0771190011'); await pg.evaluate(() => doLogin()); await pg.waitForTimeout(300);
    b = await bub(); ok(b.length === 1 && b[0].id === 'loginPassword' && b[0].missing, 'Log in: an empty password gets the browser bubble', b);
    // ---- Create account
    await pg.evaluate(() => showAuthTab('register')); await pg.waitForTimeout(600);
    await pg.evaluate(() => doRegister()); b = await bub(); ok(b.length === 1 && b[0].id === 'regPhone', 'Create account: empty phone -> bubble on the phone box', b);
    await pg.fill('#regPhone', '0771190011'); await pg.evaluate(() => doRegister()); b = await bub(); ok(b.length === 1 && b[0].id === 'regCaptcha', 'Create account: empty code -> bubble on the code box', b);
    await pg.fill('#regCaptcha', '0000'); await pg.evaluate(() => doRegister()); b = await bub(); ok(b.length === 1 && b[0].id === 'regPassword', 'Create account: empty password -> bubble on the password box', b);
    await pg.fill('#regPassword', 'secret12'); await pg.click('#regBtn'); await pg.waitForTimeout(4500);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await pg.waitForTimeout(900);
    await bub();
    // ---- Account information (no saved account yet): holder, then wallet, then number
    await pg.evaluate(() => openPayoutSheet()); await pg.waitForTimeout(700);
    await pg.evaluate(() => submitPayout()); b = await bub(); ok(b.length === 1 && b[0].id === 'payHolder' && b[0].missing, 'Account information: empty holder -> bubble', b);
    await pg.fill('#payHolder', 'Test Holder'); await pg.evaluate(() => submitPayout()); b = await bub(); ok(b.length === 1 && b[0].id === 'payNetV' && b[0].missing, 'Account information: no wallet chosen -> bubble on the wallet box', b);
    const sel = await pg.evaluate(() => { const v = document.getElementById('payNetV').getBoundingClientRect(), d = document.getElementById('payNet').getBoundingClientRect(); return { dx: v.x - d.x, dy: v.y - d.y, dw: v.width - d.width, dh: v.height - d.height }; });
    ok(near(sel.dx, 0, 1) && near(sel.dy, 0, 1) && near(sel.dw, 0, 1.5) && near(sel.dh, 0, 1.5), 'the bubble points at the wallet box itself', sel);
    await pg.evaluate(() => { _payNet = 'MTN Mobile Money'; document.getElementById('payNetV').value = 'MTN Mobile Money'; }); await pg.evaluate(() => submitPayout()); b = await bub(); ok(b.length === 1 && b[0].id === 'payPhone' && b[0].missing, 'Account information: empty number -> bubble', b);
    ok(!(await cardShown()), 'Account information: no notice card for an empty box');
    await pg.fill('#payPhone', '771234567'); await pg.evaluate(() => submitPayout()); await pg.waitForTimeout(1500); await bub();
    // ---- Withdraw
    await pg.evaluate(() => { closeSheet(); }); await pg.waitForTimeout(500);
    await pg.evaluate(() => openWithdrawSheet()); await pg.waitForTimeout(800);
    await pg.evaluate(() => submitWithdraw()); b = await bub(); ok(b.length === 1 && b[0].id === 'witAmount' && b[0].missing, 'Withdraw: empty amount -> bubble', b);
    ok(!(await cardShown()), 'Withdraw: no notice card for an empty amount');
    await pg.evaluate(() => { closeSheet(); }); await pg.waitForTimeout(500);
    // ---- Change password
    await pg.evaluate(() => openChangeLoginPasswordSheet()); await pg.waitForTimeout(700);
    await pg.evaluate(() => submitLoginPasswordChange()); b = await bub(); ok(b.length === 1 && b[0].id === 'lpOld', 'Change password: empty first box -> bubble', b);
    await pg.fill('#lpOld', 'x1x1x1'); await pg.evaluate(() => submitLoginPasswordChange()); b = await bub(); ok(b.length === 1 && b[0].id === 'lpNew', 'Change password: next empty box -> bubble', b);
    await pg.evaluate(() => { closeSheet(); }); await pg.waitForTimeout(500);
    // ---- Invest: the balance card has the pale-blue dot at its top left (owner's screenshot: 18.5 px across, 15 px in, 16.7 px down, #8ac8f9)
    await pg.evaluate(() => navigatePage('assets')); await pg.waitForTimeout(1500);
    const dot = await pg.evaluate(() => { const c = document.querySelector('.sp-wcard'); if (!c) return null; const cs = getComputedStyle(c, '::before'); return { content: cs.content, w: parseFloat(cs.width), h: parseFloat(cs.height), l: parseFloat(cs.left), t: parseFloat(cs.top), bg: cs.backgroundColor, r: cs.borderRadius, pos: cs.position, cpos: getComputedStyle(c).position }; });
    ok(dot && dot.content !== 'none' && near(dot.w, 18.5, .1) && near(dot.h, 18.5, .1) && near(dot.l, 15, .1) && near(dot.t, 16.7, .1) && dot.bg === 'rgb(138, 200, 249)' && dot.pos === 'absolute' && dot.cpos === 'relative' && /50%/.test(dot.r), 'the Invest balance card has its pale-blue dot top left', dot);
    await pg.evaluate(() => navigatePage('home')); await pg.waitForTimeout(800);
    // ---- Deposit: the white card, timed like the video
    await pg.waitForFunction(() => !document.getElementById('notifyBg').classList.contains('show'), null, { timeout: 5000 });
    await pg.evaluate(() => openDepositSheet && openDepositSheet()); await pg.waitForTimeout(900);
    await pg.evaluate(() => {
      window.__tr = []; const t0 = performance.now(); let seen = false;
      const card = () => document.querySelector('#notifyBg .notify-card');
      const tick = () => { const c = card(), bg = document.getElementById('notifyBg'); const cs = c && getComputedStyle(c); const r = c && c.getBoundingClientRect();
        const m = cs && cs.transform !== 'none' ? new DOMMatrix(cs.transform) : null;
        const ic = document.getElementById('notifyIc'), is = ic && getComputedStyle(ic);
        window.__tr.push({ t: performance.now() - t0, show: bg && bg.classList.contains('show'), vis: bg && getComputedStyle(bg).visibility, op: cs ? +cs.opacity : 0, ty: m ? m.f : 0, rot: m ? Math.atan2(m.b, m.a) * 180 / Math.PI : 0, x: r ? r.x : 0, y: r ? r.y : 0, w: r ? r.width : 0, h: r ? r.height : 0, iop: is ? +is.opacity : 0 });
        if (performance.now() - t0 < 3200) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    });
    await pg.waitForTimeout(40);
    await pg.evaluate(() => submitDeposit());
    await pg.waitForTimeout(3300);
    const tr = await pg.evaluate(() => window.__tr);
    const first = tr.find(f => f.show); ok(first, 'the card appears'); if (process.env.TRDBG) console.log(JSON.stringify(tr.filter(f => f.t >= first.t - 20 && f.t < first.t + 120).map(f => [Math.round(f.t - first.t), f.show, +f.op.toFixed(2), +f.ty.toFixed(2), +f.rot.toFixed(2), +f.iop.toFixed(2)])));
    const T0 = first.t; const at = t => tr.reduce((a, f) => Math.abs((f.t - T0) - t) < Math.abs((a.t - T0) - t) ? f : a);
    const msg = await pg.evaluate(() => document.getElementById('notifyMsg').textContent);
    ok(/^Minimum recharge is UGX\s?30,000/.test(msg), 'an empty amount on Deposit answers with the minimum', msg);
    ok(first.op > .95, 'it appears at once, fully white', first);
    const early = tr.filter(f => f.show && f.t - T0 < 70 && f.ty < -4);   // the first sampled frame can be taken before the animation has its first value
    ok(early.length && early.some(f => near(f.ty, -7.2, 1.5) && f.rot > .2 && f.rot < .9), 'it starts about 7.5 px above its place, tilted +0.6 degrees', early.slice(0, 3));
    // the first sampled frame can come a frame or two before the animation clock starts, so the swings are judged by their peaks inside a window
    const win = (a, b) => tr.filter(f => f.t - T0 >= a && f.t - T0 <= b);
    const minRot = Math.min(...win(90, 260).map(f => f.rot)); ok(minRot < -1.2 && minRot > -1.9, 'about 0.16 s in it is tilted about -1.55 degrees', minRot);
    const pk = win(230, 430), maxRot = Math.max(...pk.map(f => f.rot)), maxTy = Math.max(...pk.map(f => f.ty)); ok(maxRot > 1.1 && maxRot < 1.9 && maxTy > 3.9 && maxTy < 5.6, 'about 0.3 s in it has swung to +1.45 degrees and sunk 4.7 px past its place', { maxRot, maxTy });
    const f50 = at(600); ok(Math.abs(f50.rot) < .05 && Math.abs(f50.ty) < .05, 'it has settled by half a second', f50);
    ok(near(f50.x, 32, 1) && near(f50.y, 8, 1) && near(f50.w, 318, 1) && near(f50.h, 80.8, 3), 'settled: left 32, top 8, 318 wide, about 81 tall', f50);
    const hold = at(1850); ok(hold.op > .99, 'it is still fully there at 1.9 s', hold);
    const mid = tr.filter(f => f.t - T0 > 1950 && f.t - T0 < 2300 && f.op < .95 && f.op > .05); ok(mid.length >= 2, 'it is fading at about 2.0 s, not before', mid.length);
    const gone = at(2400); ok(gone.op < .02 || gone.vis === 'hidden', 'it is gone by 2.4 s', gone);
    const fa = tr.find(f => f.t - T0 > 1500 && f.op < .95), fb = tr.find(f => f.t - T0 > 1500 && f.op < .03);
    ok(fa && fb && fb.t - fa.t < 140 && fb.t - fa.t > 40, 'the fade takes about 85 ms, not longer', fa && fb ? fb.t - fa.t : null);
    // the ring: flat at first, full circle and full colour at the end
    const ring0 = at(60), ringM = at(200), ringE = at(600); ok(ring0.iop < .45 && ringM.iop > .4 && ringM.iop < .85 && ringE.iop > .97, 'the ring fills in colour while it flips up', { a: ring0.iop, b: ringM.iop, c: ringE.iop });
    // the swing belongs to the refusal card only: the green-tick card keeps its own look
    await pg.waitForTimeout(300);
    await pg.evaluate(() => notify('Copied Successfully!'));
    const good = await pg.evaluate(() => { const c = document.getElementById('notifyBg').classList; return { white: c.contains('n-white'), good: c.contains('n-good') }; });
    ok(good.good && !good.white, 'a good-news notice is not the swinging card', good);
    await pg.waitForTimeout(2700);
    // ... and neither is the black pill on Log in / Create account (an auth screen is on top)
    const pill = await pg.evaluate(() => { const a = document.getElementById('authScreen'); const was = a.style.display; a.style.display = 'block'; notify('Incorrect Credential.'); const c = document.getElementById('notifyBg').classList; const r = { white: c.contains('n-white'), pill: c.contains('n-pill') }; a.style.display = was; return r; });
    ok(pill.pill && !pill.white, 'the black pill on the sign-in pages is not the swinging card', pill);
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await br.close(); await h.stop(); }
  console.log('test-ship-notice: ' + n + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
