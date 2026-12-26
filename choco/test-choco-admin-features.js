'use strict';
// ADMIN PANEL, new screens (BUILT panel, driven like a person, against the REAL server): Rewards (Points, Redeem Points, Lucky Draw, Token codes, Winners, VIP
// levels, Salary, Check-in rewards), App setup (launch date, withdrawal PIN, home layout, banner links, App Download), the asset form's new fields,
// Notifications, the Dashboard rewards figures, and that every setting belongs to the country in the switch.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const { harness } = require('./test-choco-lib'), h = harness('adminui');
const ROOT = path.join(__dirname, 'admin');
const SERVER = (fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8').match(/const SERVER = '([^']+)'/) || [])[1];
const T0 = Date.now(); const mark = n => { if (process.env.TRACE) console.log(((Date.now() - T0) / 1000).toFixed(1) + 's ' + n); };
(async () => {
  let b, srv;
  try {
    await h.start();
    const m1 = await h.signup(h.UG(1), { fund: 100000 });
    srv = http.createServer((q, r) => { let f = path.join(ROOT, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(d); }); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r)); const PORT = srv.address().port;
    b = await chromium.launch();
    const page = await (await b.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' })).newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept('https://example.com/x'));
    await page.route(SERVER + '/**', async route => {   // the panel's API origin is the real local server
      const u = new URL(route.request().url()); const resp = await route.fetch({ url: h.base + u.pathname + u.search });
      await route.fulfill({ response: resp });
    });
    await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const toast = async () => { const el = await page.$('#adToast'); return el ? ((await el.textContent().catch(() => '')) || '') : ''; };
    const waitToast = async re => { for (let i = 0; i < 40; i++) { if (re.test(await toast())) return true; await page.waitForTimeout(150); } return false; };
    const cfg = async rk => h.fullConfig(rk || 'ug');
    const tab = async (name, sel) => { await page.click('[data-tab=' + name + ']'); await page.waitForSelector(sel, { timeout: 8000 }); };
    const sub = async (attr, key, sel) => { await page.click('[' + attr + '=' + key + ']'); await page.waitForSelector(sel, { timeout: 8000 }); };
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await page.fill('#keyInput', h.KEY); await page.click('#loginBtn');
    await page.waitForSelector('#rewardsTab:not(.hidden)', { timeout: 10000 });
    h.ok(await page.$('#appsetupTab') && await page.$('#messagesTab'), 'the new tabs are there');

    mark('dashboard figures');
    // ── dashboard figures ──
    await page.waitForSelector('#rewardCards', { timeout: 8000 });
    h.ok(/Points issued/.test(await page.textContent('#rewardCards')) && /Lucky Draw tokens issued/.test(await page.textContent('#rewardCards')) && /Weekly salary paid/.test(await page.textContent('#rewardCards')), 'the dashboard shows points, tokens and salary figures');

    mark('points');
    // ── points ──
    await tab('rewards', '#ptSave');
    h.eq(await page.inputValue('#ptBuy'), '10', 'default points per purchase shown'); h.eq(await page.inputValue('#exCash'), '1000', 'default Uganda rate shown');
    await page.fill('#ptBuy', '12'); await page.fill('#exCash', '2500'); await page.fill('#exMin', '200'); await page.click('#ptSave');
    h.ok(await waitToast(/Saved/), 'points save toast'); let c = await cfg();
    h.ok(c.points.perPurchase === 12 && c.points.exchange.cashPer === 2500 && c.points.exchange.minPoints === 200, 'points saved on the server', c.points);
    await page.fill('#ptBuy', '-3'); await page.click('#ptSave'); h.ok(await waitToast(/Points per purchase/), 'a bad number is refused with the server\'s reason'); h.eq((await cfg()).points.perPurchase, 12, 'and nothing changed');
    // adjust a member's points
    await page.fill('#adjUid', m1.uid); await page.fill('#adjDelta', '40'); await page.click('#adjGo'); h.ok(await waitToast(/Points updated/), 'adjust points'); h.eq((await h.account(m1)).points, 40, 'the member now has 40 points');

    mark('redeem catalogue');
    // ── redeem catalogue ──
    await sub('data-rwsub', 'redeem', '#rdNew');
    await page.click('#rdNew'); await page.fill('#rdName', 'UGX 8,000 voucher'); await page.fill('#rdCost', '300'); await page.fill('#rdCash', '8000'); await page.fill('#rdStock', '5'); await page.fill('#rdLimit', '2'); await page.click('#rdSave');
    h.ok(await waitToast(/Saved/), 'reward saved'); await page.waitForSelector('text=UGX 8,000 voucher');
    let rl = (await h.admin('GET', '/admin/redeem/list', null, 'ug')).j.items; h.ok(rl.length === 1 && rl[0].pointsCost === 300 && rl[0].cashReward === 8000 && rl[0].stock === 5 && rl[0].perMemberLimit === 2, 'reward stored', rl);
    h.eq((await h.admin('GET', '/admin/redeem/list', null, 'ci')).j.items.length, 0, 'not in the other country');
    await page.click('[data-rdedit]'); await page.selectOption('#rdKind', 'tokens'); await page.fill('#rdTok', '3'); await page.fill('#rdName', 'Three tokens'); await page.fill('#rdStock', ''); await page.click('#rdSave'); await page.waitForSelector('text=Three tokens');
    rl = (await h.admin('GET', '/admin/redeem/list', null, 'ug')).j.items; h.ok(rl[0].kind === 'tokens' && rl[0].tokenReward === 3 && rl[0].stock === null && rl[0].cashReward === 0, 'edited into a token reward with unlimited stock', rl[0]);
    h.eq(await page.$$eval('[data-rdedit]', e => e.length), 1, 'one row');

    mark('lucky draw');
    // ── lucky draw ──
    await sub('data-rwsub', 'wheel', '#wSave');
    h.eq(await page.$$eval('[id^=wsA]', e => e.length), 10, 'ten sections'); h.eq(await page.inputValue('#wTime'), '19:00', 'default draw time 19:00');
    await page.fill('#wTime', '20:30'); await page.fill('#wCap', '10'); await page.selectOption('#wsT0', 'points'); await page.fill('#wsA0', '77'); await page.fill('#wsW0', '5'); await page.fill('#wRefEvery', '3'); await page.fill('#wRefTok', '2');
    const prodOpt = await page.$$eval('#wBuyProd option', o => o.map(x => x.value)); await page.selectOption('#wBuyProd', prodOpt[prodOpt.length - 1]); await page.fill('#wBuyTok', '2'); await page.fill('#wGuide', 'Win cash or points every evening.');
    await page.click('#wSave'); h.ok(await waitToast(/Lucky Draw saved/), 'wheel saved'); c = await cfg();
    h.ok(c.wheel.drawTime === '20:30' && c.wheel.dailyWinnersCap === 10 && c.wheel.sections[0].type === 'points' && c.wheel.sections[0].reward === 77 && c.wheel.sections[0].weight === 5 && c.wheel.referralTokens.every === 3 && c.wheel.referralTokens.tokens === 2 && c.wheel.purchaseTokens.tokens === 2 && c.wheel.purchaseTokens.minPrice > 0 && c.wheel.guide === 'Win cash or points every evening.', 'wheel settings stored', c.wheel);
    h.eq((await h.get(m1, '/wheel/status')).j.drawTime, '20:30', 'the app sees the new draw time');
    await page.fill('#wsW0', '0'); for (let i = 1; i < 10; i++) await page.fill('#wsW' + i, '0'); await page.click('#wSave'); h.ok(await waitToast(/at least one|Wheel sections|chance/i), 'no chance anywhere is refused');
    await page.fill('#gtUid', m1.uid); await page.fill('#gtN', '2'); await page.click('#gtGo'); h.ok(await waitToast(/Gave 2/), 'tokens given'); h.eq((await h.account(m1)).wheelTokens, 2, 'the member holds 2 tokens');

    mark('token codes');
    // ── token codes ──
    await sub('data-rwsub', 'codes', '#tcGo');
    await page.fill('#tcN', '4'); await page.click('#tcGo'); await page.waitForSelector('#tcText', { timeout: 8000 });
    const codes = (await page.inputValue('#tcText')).split('\n').filter(Boolean); h.ok(codes.length === 4 && codes.every(x => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(x)), 'four codes shown', codes);
    await page.waitForSelector('#tcTable tbody tr', { timeout: 8000 }); h.eq(await page.$$eval('#tcTable tbody tr', e => e.length), 4, 'the list shows the four');
    h.ok(/4 code\(s\) . 0 used/.test(await page.textContent('#tcTable')), 'counts: 4 made, 0 used');
    const act = await h.post(m1, '/wheel/activate', { code: codes[0] }); h.eq(act.s, 200, 'a member activates one');
    await page.click('#tcList'); await page.waitForTimeout(500); h.ok(/1 used/.test(await page.textContent('#tcTable')) && /Used/.test(await page.textContent('#tcTable')) && (await page.textContent('#tcTable')).includes('2567'), 'used status and who used it show', (await page.textContent('#tcTable')).slice(0, 200));
    await page.click('#tcDel'); await page.waitForTimeout(600); h.ok(/1 code\(s\)/.test(await page.textContent('#tcTable')), 'unused codes of the day can be deleted; the used one stays');

    mark('winners');
    // ── winners ──
    await sub('data-rwsub', 'winners', '#rwBody'); await page.waitForTimeout(400); h.ok(/No winners yet|Prize/.test(await page.textContent('#rwBody')), 'winners screen renders');

    mark('VIP');
    // ── VIP ──
    await sub('data-rwsub', 'vip', '#vSave');
    h.eq(await page.$$eval('[id^=vN]', e => e.length), 5, 'five default levels');
    await page.selectOption('#vMetric', 'team'); await page.fill('#vN1', 'Premium'); await page.fill('#vT1', '3'); await page.fill('#vC1', '4'); await page.fill('#vP1', 'Faster payouts\nGift box');
    await page.click('[data-vdel="4"]'); await page.click('[data-vdel="3"]'); await page.click('#vAdd');
    await page.fill('#vN3', 'Elite'); await page.fill('#vT2', '6'); await page.fill('#vT3', '12');
    await page.click('#vSave'); h.ok(await waitToast(/VIP levels saved/), 'vip saved'); c = await cfg();
    h.ok(c.vip.metric === 'team' && c.vip.levels.length === 4 && c.vip.levels[1].name === 'Premium' && c.vip.levels[1].threshold === 3 && c.vip.levels[1].extraCommissionPct === 4 && c.vip.levels[1].perks.join('|') === 'Faster payouts|Gift box' && c.vip.levels[3].name === 'Elite', 'vip stored', c.vip.levels);
    await page.fill('#vT3', '2'); await page.click('#vSave'); h.ok(await waitToast(/higher/), 'rising thresholds are enforced with the reason');

    mark('salary');
    // ── salary ──
    await sub('data-rwsub', 'salary', '#slSave');
    await page.check('#weeklyOn'); await page.fill('#weeklyAmt', '12345'); await page.fill('#weeklyMinT', '2'); await page.selectOption('#weeklyOpen', '5');
    await page.check('#monthlyOn'); await page.selectOption('#monthlyMode', 'percent'); await page.fill('#monthlyPct', '1.5'); await page.fill('#monthlyOpen', '10'); await page.fill('#annualOpen', '03-15');
    await page.click('#slSave'); h.ok(await waitToast(/Salary settings saved/), 'salary saved'); c = await cfg();
    h.ok(c.salary.weekly.enabled && c.salary.weekly.amount === 12345 && c.salary.weekly.minTeam === 2 && c.salary.weekly.opensOn === 5 && c.salary.monthly.mode === 'percent' && c.salary.monthly.pct === 1.5 && c.salary.monthly.opensOn === 10 && c.salary.annual.opensOn === '03-15' && !c.salary.annual.enabled, 'salary stored', c.salary);
    await page.fill('#monthlyOpen', '40'); await page.click('#slSave'); h.ok(await waitToast(/opening day/i), 'bad opening day refused');
    h.eq((await h.get(m1, '/salary/status')).j.periods.weekly.amount, 12345, 'the app sees the weekly amount');

    mark('check-in ladder');
    // ── check-in ladder ──
    await sub('data-rwsub', 'checkin', '#ciAdd');
    await page.click('#ciAdd'); await page.fill('#ciD0', '3'); await page.fill('#ciR0', '4000'); await page.click('#ciAdd'); await page.fill('#ciD1', '7'); await page.fill('#ciR1', '9000'); await page.click('#ciSave');
    h.ok(await waitToast(/Check-in rewards saved/), 'ladder saved'); h.eq((await cfg()).checkin.ladder, [{ day: 3, reward: 4000 }, { day: 7, reward: 9000 }], 'ladder stored');

    mark('app setup');
    // ── app setup ──
    await tab('appsetup', '#laSave');
    await page.fill('#laDate', '2026-10-05T09:30'); await page.fill('#laText', 'Live since October 2026'); await page.click('#laSave'); h.ok(await waitToast(/Launch date saved/), 'launch saved');
    let pub = (await h.call('GET', '/public/settings?region=ug')).j.settings; h.ok(pub.launchDate === '2026-10-05T09:30:00+03:00' && pub.liveSince === 'Live since October 2026', 'public launch date follows', [pub.launchDate, pub.liveSince]);
    h.eq((await h.call('GET', '/public/settings?region=ci')).j.settings.liveSince, '', 'the other country has its own');
    await page.check('#pinOn'); await page.click('#pinSave'); h.ok(await waitToast(/Saved/), 'pin switch saved'); h.eq((await h.call('GET', '/public/settings?region=ug')).j.settings.withdrawalPinRequired, true, 'the app is told a PIN is needed');
    await sub('data-assub', 'home', '#hmSave');
    h.eq(await page.$$eval('[data-ton]', e => e.length), 8, 'eight tiles');
    await page.click('[data-tdown="0"]'); await page.uncheck('[data-ton="3"]'); await page.uncheck('#fabOn'); await page.click('[data-qdel="0"]'); await page.click('#hmSave'); h.ok(await waitToast(/Home layout saved/), 'home saved');
    pub = (await h.call('GET', '/public/settings?region=ug')).j.settings.ui; h.ok(pub.tiles[0].key === 'redeem_points' && pub.tiles[1].key === 'shopping' && pub.fab.enabled === false && pub.tiles.find(t => t.enabled === false) && pub.quickActions.length >= 1, 'tile order, a hidden tile, the button off', pub.tiles.map(t => t.key + ':' + t.enabled));
    await sub('data-assub', 'links', '#lnSave');
    await page.click('#hAdd'); await page.selectOption('#hSlot0', 'banner2'); await page.selectOption('#hLink0', 'wheel'); await page.selectOption('#prLink', 'vip'); await page.click('#lnSave'); h.ok(await waitToast(/Banner links saved/), 'links saved');
    pub = (await h.call('GET', '/public/settings?region=ug')).j.settings.ui; h.ok(pub.banners.hero[0].slot === 'banner2' && pub.banners.hero[0].link === 'wheel' && pub.banners.promo.link === 'vip', 'banner links stored', pub.banners);
    await page.setInputFiles('#prFile', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAeklEQVR4nO3PUQkAIBTAwBfMiAYzliH8OITBAtzm7PV1wwUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWPHYBSbQBeLEG2mwAAAAASUVORK5CYII=', 'base64') }); h.ok(await waitToast(/Promo picture saved|Could not read/), 'promo picture upload answered');
    await page.waitForTimeout(300);
    await sub('data-assub', 'download', '#adSave');
    await page.fill('#adApk', 'https://example.com/choco.apk'); await page.fill('#adAnd', 'Download\nInstall'); await page.fill('#adIosS', 'Open Safari\nAdd to Home Screen'); await page.click('#adSave'); h.ok(await waitToast(/App Download saved/), 'download saved');
    pub = (await h.call('GET', '/public/settings?region=ug')).j.settings.ui.appDownload; h.ok(pub.apkUrl === 'https://example.com/choco.apk' && /Install/.test(pub.androidSteps) && /Safari/.test(pub.iosSteps), 'download page stored', pub);
    await page.fill('#adApk', 'javascript:alert(1)'); await page.click('#adSave'); h.ok(await waitToast(/Android download link/), 'an unsafe link is refused');

    mark('asset form');
    // ── asset form ──
    await tab('products', '#newProd'); await page.click('#newProd');
    await page.fill('#pLabel', 'Panel product'); await page.fill('#pKey', 'panelprod'); await page.fill('#pPrice', '100000'); await page.fill('#pRet', '150000'); await page.fill('#pCycle', '10');
    h.eq(await page.inputValue('#pDaily'), '15000', 'the daily profit is worked out live');
    await page.selectOption('#pStatus', 'active'); await page.check('#pFeat'); await page.fill('#pCash', '2000'); await page.fill('#pCashDelay', '60'); await page.fill('#pInvite', '1500'); await page.fill('#pPoints', '25'); await page.click('#pSave');
    h.ok(await waitToast(/Saved/), 'asset saved');
    const pp = (await h.call('GET', '/public/products?region=ug&key=panelprod')).j.products[0]; h.ok(pp && pp.cashback === 2000 && pp.cashbackDelayMinutes === 60 && pp.inviteBonus === 1500 && pp.points === 25 && pp.featured === true && pp.status === 'active' && pp.dailyProfit === 15000 && pp.durationDays === 10, 'asset fields stored and public', pp);
    await page.waitForSelector('[data-edit=panelprod]'); await page.click('[data-edit=panelprod]'); await page.selectOption('#pStatus', 'sold_out'); await page.click('#pSave'); h.ok(await waitToast(/Saved/), 'status changed');
    h.eq((await h.call('GET', '/public/products?region=ug&key=panelprod')).j.products[0].status, 'sold_out', 'now sold out');
    await page.waitForSelector('text=Sold out');

    mark('notifications');
    // ── notifications ──
    await tab('messages', '#mSave'); await page.fill('#mTitle', 'Panel notice'); await page.fill('#mBody', 'Hello from the panel'); await page.click('#mSave'); h.ok(await waitToast(/Message posted/), 'notification posted');
    await page.waitForSelector('text=Panel notice');

    mark('the other country has its own values; "All countries" refuses to edit');
    // ── Settings: the maximum withdrawal a VIP level adds to ──
    await tab('settings', '#sMaxWit'); h.eq(await page.inputValue('#sMaxWit'), '0', 'no maximum withdrawal at first'); await page.fill('#sMaxWit', '1000000'); await page.click('#saveRates'); await page.waitForTimeout(900);
    h.eq((await h.call('GET', '/public/settings?region=ug')).j.settings.maxWithdraw, 1000000, 'the maximum withdrawal is saved from the panel');
    // ── the other country has its own values; "All countries" refuses to edit ──
    await page.selectOption('#regionSwitch', 'ci'); await page.waitForTimeout(600);
    await tab('rewards', '#rwBody'); await sub('data-rwsub', 'points', '#ptSave'); h.eq(await page.inputValue('#ptBuy'), '10', 'Cote d Ivoire still has the default points'); h.eq(await page.inputValue('#exCash'), '150', "and its own rate (FCFA 150)");
    await sub('data-rwsub', 'wheel', '#wSave'); h.eq(await page.inputValue('#wTime'), '19:00', 'its own draw time');
    await page.selectOption('#regionSwitch', 'all'); await page.waitForTimeout(600); await tab('rewards', '#rwBody'); await page.click('[data-rwsub=points]'); await page.waitForTimeout(400);
    h.ok(/Choose a country first/.test(await page.textContent('#rwBody')) && !(await page.$('#ptSave')), 'All countries shows a note instead of a form');
    h.ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
    await b.close(); srv.close();
    await h.finish('admin panel features');
    process.exit(0);
  } catch (e) { try { if (b) await b.close(); if (srv) srv.close(); } catch (_) {} await h.fail(e); }
})();
