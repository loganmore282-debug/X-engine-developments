'use strict';
// The Ship admin panel carries nothing of Potato: blue Ship palette (no Potato green), Ship's own app icon (not Potato's "P"), and none of the
// screens or settings Ship's member app has no use for (Messages, Payment Numbers, Trade Password, Google Authenticator, VIP, Reward tiers,
// red-to-green icon recolour, dead banner slots). Static checks on the source and the built panel, then a browser sign-in on the built panel.
const fs = require('node:fs'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const h0 = require('./test-helpers/harness.js');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const src = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
const css = src.replace(/@font-face\{[^}]*\}/g, '').replace(/url\(data:[^)]*\)/g, 'url(DATA)');
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(__dirname + '/' + f)).digest('hex');
const png = f => { const b = fs.readFileSync(__dirname + '/' + f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

// 1. palette
ok(/--brand:#43b0d6;/.test(css), 'brand colour is Ship blue #43b0d6');
ok(/--brand-tint:#e0f4ff;/.test(css), 'brand tint is the pale Ship blue');
for (const g of ['#34c77b', '#4fe39a', '#1f9d5c', '#e7faf0', '#0b3d24', '#17804a', '52,199,123']) {
  const left = css.split(g).length - 1;
  ok(g === '#17804a' ? left === 1 : left === 0, 'Potato green ' + g + ' is gone' + (g === '#17804a' ? ' (only the "ok" status green stays)' : ''));
}
ok(/<meta name="theme-color" content="#43b0d6">/.test(css), 'browser theme colour is Ship blue');
ok(/"theme_color": "#43b0d6"/.test(fs.readFileSync(__dirname + '/admin/manifest.json', 'utf8')), 'admin manifest theme colour is Ship blue');

// 2. icons: Ship's own mark, not Potato's P
for (const f of ['admin/icon-192.png', 'admin/icon-512.png', 'user/icon-192.png', 'user/icon-512.png'])
  ok(!['9a9eb945c644f6a1024ced6970761b45', '6183cd42452de3f2b061d027267b3740', '2dbf24bf7a859daaa50accb5e2db679c', '0347db61c1e1e069d5156dfb9840ab14'].includes(md5(f)), f + ' is not the Potato "P" icon');
ok(png('admin/icon-192.png').w === 192 && png('admin/icon-512.png').w === 512 && png('user/icon-192.png').h === 192 && png('user/icon-512.png').h === 512, 'icons keep their exact sizes');

// 3. nothing Ship has no use for
const gone = ['data-tab="messages"', 'data-tab="paynumbers"', 'renderMessages', 'renderPayNumbers', 'sReqTwofa', 'requireTwofaToWithdraw', 'reset2faBtn', 'resetPinBtn', 'pinNew', 'completeRegPin',
  'pVip', 'pGift', 'saveDepMethod', 'shareMsgInput', 'giftHintInput', 'appClaimInput', 'taskCard', '/admin/salary', 'iconRedGreen', 'iconsGreenNow', 'iconsRestore', 'shipRedToGreen', 'autoIconMigration',
  'promoBannerFile', 'teamBannerFile', 'myBannerFile', 'aboutBannerFile', 'aboutLogoFile', 'loaderBgFile', 'annImageFile', 'saveAboutHtml', 'saveMyBanner', '>Trade Password</h4>', 'Google Authenticator to withdraw', '>Google Authenticator</h4>', 'VIP level'];
for (const g of gone) ok(!css.includes(g), 'admin source no longer has: ' + g);
ok(!/land in your MTN or Airtel account/.test(css) && !/Send the money yourself from your own MTN or Airtel account/.test(css), 'deposit / withdrawal help no longer talks about checking an MTN or Airtel account by hand');
ok(/BankPay recharges credit themselves/.test(css) && /Through BankPay/.test(css), 'deposit / withdrawal help now explains BankPay and USDT');
// what stays (the admin\'s own login 2FA is a different thing)
for (const k of ['totpInput', 'id="authHeroFile"', 'id="authLogoFile"', 'id="profileLogoFile"', 'id="brandLogoFile"', 'id="homeSlide2File"', 'id="appIconFile"', 'sUsdtWalletBep', 'completeRegCode'])
  ok(css.includes(k), 'admin still has: ' + k);
const built = fs.readFileSync(__dirname + '/admin/index.html', 'utf8');
ok(/<script data-nx-core/.test(built) || built.length > 100000, 'built admin panel exists');

(async () => {
  const h = await h0.start({ env: {} }); const { chromium } = require('playwright'); const br = await chromium.launch();
  try {
    const pg = await (await br.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(h.front + '/admin/'); await pg.fill('#keyInput', h.key); await pg.click('#loginBtn');
    await pg.waitForSelector('#settingsTab', { state: 'visible', timeout: 15000 }); await pg.waitForTimeout(1200);
    const tabs = await pg.$$eval('.tab', els => els.map(e => e.dataset.tab));
    ok(tabs.join(',') === 'dashboard,analytics,users,deposits,withdrawals,products,promocodes,transactions,referrals,settings,texts,banners,admins,auditlog', 'tabs are exactly the ones Ship uses: ' + tabs.join(','));
    const btn = await pg.$eval('#loginBtn, .tab.active', e => getComputedStyle(e).backgroundColor).catch(() => '');
    const act = await pg.$eval('.tab.active', e => getComputedStyle(e).backgroundColor);
    ok(act === 'rgb(67, 176, 214)', 'active tab is Ship blue, got ' + act);
    const logo = await pg.$eval('#brandMarkTop img', e => e.getAttribute('src'));
    ok(logo === 'icon-192.png', 'top bar uses the app icon file');
    const logoOk = await pg.evaluate(() => fetch('icon-192.png').then(r => r.arrayBuffer()).then(b => b.byteLength > 1000));
    ok(logoOk, 'top bar icon loads');
    for (const t of ['settings', 'banners', 'products', 'users', 'deposits', 'withdrawals']) {
      await pg.evaluate(t => document.querySelector('.tab[data-tab="' + t + '"]').click(), t); await pg.waitForTimeout(900);
    }
    await pg.evaluate(() => document.querySelector('.tab[data-tab="settings"]').click()); await pg.waitForTimeout(900);
    const set = await pg.$eval('#content', e => e.innerText);
    ok(!/Authenticator|Reward tiers|Share message|Gift Code page hint/i.test(set), 'Settings has no Authenticator / Reward tiers / Payments-copy boxes');
    ok(/USDT recharge/i.test(set) && /Lucky wheel/i.test(set), 'Settings still has USDT and Lucky wheel');
    await pg.evaluate(() => document.querySelector('.tab[data-tab="banners"]').click()); await pg.waitForTimeout(900);
    const ban = await pg.$eval('#content', e => e.innerText);
    ok(!/Share page banner|Myteam page banner|My page banner|Loading screen box|Turn red/i.test(ban), 'Banners has none of the dead Potato slots');
    ok(/Login & Sign Up logo/.test(ban) && /Login & Sign Up banner/.test(ban) && /Profile logo/.test(ban) && /App icon/.test(ban), 'Banners keeps the slots Ship uses');
    ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  } finally { await br.close(); await h.stop(); }
  console.log('PASS test-ship-admin-clean.js ' + n + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
