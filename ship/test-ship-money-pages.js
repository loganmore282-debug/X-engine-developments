'use strict';
// BROWSER TEST of what the owner asked for on 2026-12-27 (money pages, after his screenshots):
//  1. the balances on Home, Deposit, Withdraw, Invest, Team and every record show TWO decimals ("UGX 25,000.00"); the PRODUCT values (cards, Product details, owned cards) and Mine keep whole figures (the owner asked for them back as they were);
//  2. the receipt icon on the Deposit page opens the DEPOSIT records, on the Withdraw page the WITHDRAW records;
//  3. a product the admin marked Locked is a grey "Locked" button (not "Coming soon"); every card says "Quantity limit 0/3" (3 when no limit is set; the server holds the same limit);
//  4. Buy turns the button into "Processing..." and then opens Product details;
//  5. Withdraw: the amount box is a number box with the minimum and the maximum, so the BROWSER's own bubble ("Value must be greater than or equal to ...") answers a wrong amount;
//     the fee and what the member will receive show live; Confirm now says "Processing..." and then the "Withdrawal submitted successfully" notice comes;
//  6. Admin: the Locked switch and the Max withdraw box exist.
// Needs playwright (NODE_PATH=$(npm root -g)).
const assert = require('node:assert/strict'), h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
(async () => {
  const h = await h0.start({ env: { BANKPAY_MEMBER_ID: '10001', BANKPAY_KEY: 'test-key', BANKPAY_BASE: 'http://127.0.0.1:9' } });
  const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    await h.A('/admin/settings/update', { settings: { welcomeBonus: 0, signupCaptcha: true, minWithdraw: 20000, maxWithdraw: 500000, withdrawMultiple: 0, withdrawFeePct: 15, requireInvestToWithdraw: true } });
    const sv = await h.A('/admin/products/save', { products: [
      { key: 'p1', name: 'Volt Go', price: 30000, cycle: 8, multiplier: 3, buyLimit: 0, order: 0 },
      { key: 'p2', name: 'Home Cell', price: 90000, cycle: 8, multiplier: 3, buyLimit: 0, order: 1, comingSoon: true } ] });
    ok(sv.status === 'success', 'two products are saved (one with no limit set, one Locked)', sv);
    const pub = await (await fetch(h.base + '/public/products')).json();
    ok(pub.products.every(p => p.buyLimit === 3), 'a product with no limit set gets the limit 3 from the server', pub.products.map(p => p.buyLimit));
    const ps = await (await fetch(h.base + '/public/settings')).json(); ok(ps.settings.maxWithdraw === 500000 && ps.settings.minWithdraw === 20000, 'the minimum and the maximum withdrawal reach the app');

    const pg = await (await br.newContext({ viewport: { width: 360, height: 701 }, deviceScaleFactor: 2 })).newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(h.front + '/');
    await pg.waitForSelector('#authWordsT', { state: 'attached', timeout: 20000 });
    await pg.waitForFunction(() => { const l = document.getElementById('loadingScreen'); return !l || getComputedStyle(l).display === 'none'; }, null, { timeout: 20000 });
    await pg.evaluate(() => showAuthTab('register')); await pg.waitForTimeout(600);
    await pg.fill('#regPhone', '0771190055'); await pg.fill('#regCaptcha', '0000'); await pg.fill('#regPassword', 'secret12'); await pg.click('#regBtn'); await pg.waitForTimeout(4500);
    await pg.fill('#loginPassword', 'secret12'); await pg.click('#loginBtn'); await pg.waitForTimeout(5500);
    await pg.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await pg.waitForTimeout(900);
    const ul = await (await fetch(h.base + '/admin/users', { headers: { authorization: 'Bearer ' + h.key } })).json();
    const uu = (ul.users || []).find(u => /771190055/.test(String(u.phone || ''))); const uid = uu && uu.id;
    const dep = await h.A('/admin/deposit', { userId: uid, amount: 250000, note: 'test' }); ok(dep.status === 'success', 'the member is credited', dep);
    await pg.evaluate(async () => { const ac = await api('/account'); if (ac.account) STATE.account = ac.account; await refreshTransactionsCache(); try { navigatePage('home'); } catch (_) {} });
    await pg.waitForTimeout(1500);

    // ── 3. cards: quantity limit 0/3, Locked
    const home = await pg.evaluate(() => { const c = k => document.querySelector('.sh-card[data-key="' + k + '"]'); const dd = k => [...c(k).querySelectorAll('dd')].map(x => x.textContent.trim());
      const lk = c('p2').querySelector('.sh-buy'), cs = getComputedStyle(lk);
      return { d1: dd('p1'), d2: dd('p2'), lockText: lk.textContent.trim(), lockBg: cs.backgroundColor, lockColor: cs.color, lockW: lk.getBoundingClientRect().width, buy: c('p1').querySelector('.sh-buy').textContent.trim(),
        bal: document.getElementById('homeWalletBalance').textContent.trim(), today: document.getElementById('homeTodayIncome').textContent.trim() }; });
    ok(home.d1[0] === '0/3' && home.d2[0] === '0/3', 'every card says Quantity limit 0/3 (also the one saved with no limit)', home);
    ok(home.d1[3] === 'UGX 30,000' && home.d1[1] === 'UGX 11,250' && home.d1[2] === 'UGX 90,000', 'the product card figures are whole numbers (UGX 30,000 ...)', home.d1);
    ok(home.d1.slice(1).every(x => !/\.\d\d$/.test(x)) && home.d2.slice(1).every(x => !/\.\d\d$/.test(x)), 'daily income, total income and price carry no decimals', home);
    ok(home.bal === 'UGX 250,000.00' && /^UGX [\d,]+\.00$/.test(home.today), 'Home: total balance and today\'s income have two decimals', home);
    ok(home.lockText === 'Locked' && home.lockBg === 'rgb(136, 136, 136)' && home.lockColor === 'rgb(255, 255, 255)' && home.lockW > 290, 'a Locked product has a grey (#888) full-width "Locked" button', home);
    ok(!/Coming soon/i.test(await pg.evaluate(() => document.querySelector('#pageHost').textContent)), 'the word "Coming soon" is gone from Home');
    await pg.click('.sh-card[data-key="p2"] .sh-buy'); await pg.waitForTimeout(300);
    ok(/locked/i.test(await pg.textContent('#notifyMsg')), 'tapping Locked says the product is locked');
    await pg.evaluate(() => dismissNotify()); await pg.waitForTimeout(300);

    // ── 4. Buy: Processing... on the button, then Product details
    await pg.click('.sh-card[data-key="p1"] .sh-buy'); await pg.waitForTimeout(150);
    ok(await pg.evaluate(() => document.querySelector('.sh-card[data-key="p1"] .sh-buy').textContent.trim()) === 'Processing...', 'Buy turns into "Processing..."');
    await pg.waitForSelector('.pd-page', { timeout: 4000 });
    const pd = await pg.evaluate(() => [...document.querySelectorAll('.pd-stats b, .pd-price b')].map(x => x.textContent.trim()));
    ok(pd[0] === 'UGX 11,250' && pd[1] === 'UGX 90,000' && pd[3] === '0/3' && pd[4] === 'UGX 30,000', 'Product details: whole numbers and the purchase limit 0/3', pd);
    ok(await pg.evaluate(() => document.querySelector('.sh-card[data-key="p1"] .sh-buy').textContent.trim()) === 'Buy', 'the card button is back to "Buy" afterwards');
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(700);

    // a real purchase (so the member may withdraw), and the server limit of 3
    const buys = await pg.evaluate(async () => { const o = []; for (let i = 0; i < 4; i++) { const r = await post('/invest/create', { tierKey: 'p1', expectedPrice: 30000 }); o.push(r.status + (r.code ? ':' + r.code : '')); } const iv = await api('/investments'); STATE.investments = iv.investments; const ac = await api('/account'); STATE.account = ac.account; return o; });
    ok(buys.join() === 'success,success,success,error:PURCHASE_LIMIT', 'a product with no limit set can be bought 3 times, the 4th is refused', buys);
    await pg.evaluate(() => navigatePage('home')); await pg.waitForTimeout(1000);
    ok(await pg.evaluate(() => document.querySelector('.sh-card[data-key="p1"] dd').textContent.trim()) === '3/3' && await pg.evaluate(() => document.querySelector('.sh-card[data-key="p1"] .sh-buy').disabled), 'the card then says 3/3 and Buy is off');

    // ── 1. Invest / Team / Mine
    await pg.evaluate(() => navigatePage('assets')); await pg.waitForTimeout(1200);
    const inv = await pg.evaluate(() => ({ bal: document.getElementById('homeWalletBalance').textContent.trim(), tot: document.querySelector('.sp-tot b').textContent.trim(), dd: [...document.querySelectorAll('.sh-own dd')].map(x => x.textContent.trim()).slice(0, 4) }));
    ok(inv.bal === 'UGX 160,000.00' && /\.00$/.test(inv.tot) && inv.dd.slice(0, 3).every(x => /^UGX [\d,]+$/.test(x)), 'Invest: the balance and total income have two decimals, the owned card\'s product values are whole', inv);
    await pg.evaluate(() => navigatePage('team')); await pg.waitForTimeout(1500);
    const tm = await pg.evaluate(() => [...document.querySelectorAll('.sp-tcard b, .sp-lvb .r b')].map(x => x.textContent.trim()).filter(x => /UGX/.test(x)));
    ok(tm.length >= 4 && tm.every(x => /\.\d\d$/.test(x)), 'Team: investment, commission and every level rebate have two decimals', tm);
    await pg.evaluate(() => navigatePage('account')); await pg.waitForTimeout(1500);
    const my = await pg.evaluate(() => [document.getElementById('myBalance').textContent.trim(), document.getElementById('myIncome').textContent.trim()]);
    ok(my[0] === 'UGX 160,000' && /^UGX [\d,]+$/.test(my[1]), 'Mine keeps whole figures, as on the owner\'s screen', my);
    await pg.evaluate(() => { openSheet('x', '<p>x</p>'); }); await pg.waitForTimeout(300); await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(1600);
    ok(await pg.evaluate(() => document.getElementById('myBalance').textContent.trim()) === 'UGX 160,000', 'and still whole after coming back from another page');
    // the live refresh of the balances (it runs whenever the account is reloaded) keeps each page's own format: whole on Mine, two decimals on Home and Invest
    await pg.evaluate(() => patchHomeBalances()); await pg.waitForTimeout(200);
    ok(await pg.evaluate(() => document.getElementById('myBalance').textContent.trim() + '|' + document.getElementById('myIncome').textContent.trim().replace(/[\d,]+$/, '')) === 'UGX 160,000|UGX ', 'a balance refresh leaves Mine whole');
    await pg.evaluate(() => navigatePage('assets')); await pg.waitForTimeout(900); await pg.evaluate(() => patchHomeBalances()); await pg.waitForTimeout(200);
    ok(await pg.evaluate(() => document.getElementById('homeWalletBalance').textContent.trim()) === 'UGX 160,000.00', 'a balance refresh keeps two decimals on Invest');
    await pg.evaluate(() => navigatePage('home')); await pg.waitForTimeout(900); await pg.evaluate(() => patchHomeBalances()); await pg.waitForTimeout(200);
    ok(await pg.evaluate(() => document.getElementById('homeWalletBalance').textContent.trim()) === 'UGX 160,000.00', 'a balance refresh keeps two decimals on Home');
    ok(await pg.evaluate(() => [vBuyLimit({}), vBuyLimit({ buyLimit: 0 }), vBuyLimit({ buyLimit: '5' })].join()) === '3,3,5', 'the app too holds a product with no limit to 3');
    await pg.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await pg.waitForTimeout(500);

    // ── 2. the receipt icon -> the records of THAT page
    await pg.evaluate(() => { try { closeAnnouncement(); } catch (_) {} }); await pg.waitForTimeout(800);
    await pg.evaluate(() => openDepositSheet()); await pg.waitForTimeout(700);
    const dbal = await pg.evaluate(() => document.getElementById('spBal').textContent.trim()); ok(dbal === 'UGX 160,000.00', 'Deposit: the balance has two decimals', dbal);
    await pg.click('.sp-bal .sp-hbtn'); await pg.waitForTimeout(900);
    ok(await pg.evaluate(() => document.getElementById('sheetTitle').textContent) === 'Total history' && await pg.evaluate(() => document.querySelector('#spTabs .on').dataset.t) === 'deposit', 'the Deposit page\'s icon opens Total history on the Deposit tab');
    await pg.click('#spTabs button[data-t="all"]'); await pg.waitForTimeout(500);
    const amts = await pg.evaluate(() => [...document.querySelectorAll('#spTx .sp-tx b')].map(x => x.textContent.trim()));
    ok(amts.length >= 4 && amts.every(x => /^[+-] UGX [\d,]+\.\d\d$/.test(x)), 'every record in the history shows two decimals', amts);
    await pg.evaluate(() => closeSheet()); await pg.waitForTimeout(700);

    // ── 5. Withdraw
    ok((await pg.evaluate(async () => (await post('/bank/save', { holder: 'Jane Doe', network: 'MTN Mobile Money', phone: '771190055' })).status)) === 'success', 'a payout account is saved');
    await pg.evaluate(async () => { STATE.bankAccounts = null; await openWithdrawSheet(); }); await pg.waitForTimeout(900);
    const wd = await pg.evaluate(() => { const i = document.getElementById('witAmount'); return { type: i.type, min: i.min, max: i.max, bal: document.getElementById('spBal').textContent.trim(), rules: document.querySelector('.sp-rules li').textContent.trim() }; });
    ok(wd.type === 'number' && wd.min === '20000' && wd.max === '500000' && wd.bal === 'UGX 160,000.00', 'Withdraw: a number box with the minimum and the maximum; the balance has two decimals', wd);
    ok(/20,000 to 500,000/.test(wd.rules), 'the first rule lists the WITHDRAWAL limits', wd.rules);
    await pg.click('.sp-wd .sp-bal .sp-hbtn'); await pg.waitForTimeout(900);
    ok(await pg.evaluate(() => document.querySelector('#spTabs .on').dataset.t) === 'withdraw', 'the Withdraw page\'s icon opens the Withdraw records');
    await pg.evaluate(() => openWithdrawSheet()); await pg.waitForTimeout(900);
    let reqs = 0; await pg.route('**/withdraw/request', async r => { reqs++; await new Promise(x => setTimeout(x, 1800)); r.continue(); });
    const tryAmt = async v => { await pg.fill('#witAmount', String(v)); await pg.click('#witSubmitBtn'); await pg.waitForTimeout(400); return pg.evaluate(() => { const i = document.getElementById('witAmount'); return { msg: i.validationMessage, under: i.validity.rangeUnderflow, over: i.validity.rangeOverflow, focus: document.activeElement === i }; }); };
    let v = await tryAmt(20); ok(v.under && v.msg === 'Value must be greater than or equal to 20000.' && v.focus, 'below the minimum: the browser\'s own bubble "Value must be greater than or equal to 20000."', v);
    v = await tryAmt(2000000); ok(v.over && v.msg === 'Value must be less than or equal to 500000.', 'above the maximum: "Value must be less than or equal to 500000."', v);
    ok(reqs === 0, 'neither was sent to the server');
    await pg.fill('#witAmount', ''); await pg.click('#witSubmitBtn'); await pg.waitForTimeout(300);
    ok(await pg.evaluate(() => document.getElementById('witAmount').validationMessage) === 'Please fill out this field.', 'empty: "Please fill out this field."');
    await pg.fill('#witAmount', '40000');
    const fee = await pg.evaluate(() => [document.getElementById('witFee').textContent.trim(), document.getElementById('witNet').textContent.trim()]);
    ok(fee[0] === 'UGX 6,000.00' && fee[1] === 'UGX 34,000.00', 'the fee (15%) and what he will receive show live: UGX 6,000.00 and UGX 34,000.00', fee);
    await pg.fill('#witAmount', '33333');
    ok((await pg.evaluate(() => [document.getElementById('witFee').textContent.trim(), document.getElementById('witNet').textContent.trim()])).join() === 'UGX 5,000.00,UGX 28,333.00', 'the fee is rounded as the server rounds it');
    await pg.fill('#witAmount', '40000'); await pg.click('#witSubmitBtn'); await pg.waitForTimeout(500);
    const btn = await pg.evaluate(() => { const b = document.getElementById('witSubmitBtn'); return { t: b.textContent.trim(), d: b.disabled }; });
    ok(btn.t === 'Processing...' && btn.d, 'Confirm now turns into "Processing..." while the request runs', btn);
    await pg.waitForFunction(() => /submitted/i.test((document.getElementById('notifyMsg') || {}).textContent || ''), null, { timeout: 15000 });
    ok(/Withdrawal submitted successfully/.test(await pg.textContent('#notifyMsg')), 'then the "Withdrawal submitted successfully" notice comes');
    await pg.unroute('**/withdraw/request');
    await pg.waitForSelector('#spTabs', { timeout: 9000 }); await pg.waitForTimeout(1500);   // the notice closes by itself, then the Withdraw records open
    const row = await pg.evaluate(() => { const r = document.querySelector('#spTx .sp-tx'); return r ? r.textContent.replace(/\s+/g, ' ').trim() : ''; });
    ok(/Withdraw/.test(row) && /- UGX 40,000\.00/.test(row), 'the new withdrawal is in the records with two decimals', row);

    // ── 6. admin
    const ap = await (await br.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await ap.goto(h.front + '/admin/'); await ap.fill('#keyInput', h.key); await ap.click('#loginBtn');
    await ap.waitForSelector('#settingsTab', { state: 'visible', timeout: 15000 }); await ap.waitForTimeout(800);
    await ap.evaluate(() => document.querySelector('.tab[data-tab="settings"]').click()); await ap.waitForTimeout(1500);
    ok(await ap.evaluate(() => { const e = document.getElementById('sMaxWit'); return !!e && e.value === '500000'; }), 'Admin > Settings has "Max withdraw" (holding 500000)');
    await ap.evaluate(() => document.querySelector('.tab[data-tab="products"]').click()); await ap.waitForTimeout(1500);
    ok(await ap.evaluate(() => /Locked/.test(document.querySelector('.prod-grid').textContent) && !/Upcoming/.test(document.querySelector('.prod-grid').textContent)), 'Admin > Products tags the product "Locked" (not "Upcoming")');
    await ap.evaluate(() => document.querySelector('[data-edit="p2"]').click()); await ap.waitForTimeout(800);
    ok(await ap.evaluate(() => { const t = document.getElementById('pSoon').closest('.switch-row').textContent; return /Locked/.test(t) && !/Upcoming/.test(t) && document.getElementById('pSoon').checked; }), 'the product form has the "Locked" switch, on for this product');
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await br.close(); await h.stop(); }
  console.log('test-ship-money-pages: ' + n + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
