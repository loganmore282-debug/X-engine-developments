// Visual check: every member page at 390x844 @2x, with route-mocked API data, against the design's own screenshots (design/shots).
// Writes <page>-vs-design.png (left: the app, middle: the design, right: where they differ) and prints a difference score per page
// (mean absolute pixel difference, 0 = identical, 1 = opposite). The score is a tripwire for broken layouts, not a pass mark for taste:
// the fixtures differ from the mock's sample data in names and numbers, so text pixels always differ a little.
//   node test-ui-visual.js            all pages, both countries' English page set (UG), score table
//   node test-ui-visual.js home,shop  only these
//   OUT=/some/dir node test-ui-visual.js   where the images go
const fs = require('fs'), path = require('path');
const kit = require('./ui-kit.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/928644339500/scratchpad/choco/ui';
const SHOTS = process.env.SHOTS || [path.join(__dirname, 'design/shots'), '/tmp/claude-0/s/928644339500/scratchpad/choco-design/shots'].find(d => fs.existsSync(d)) || path.join(__dirname, 'design/shots');
if (!fs.existsSync(SHOTS)) { console.log('SKIP: the design screenshots are not on this machine (' + SHOTS + '). Make them with design/tools/shoot.js, or set SHOTS=<folder>.'); process.exit(0); }
const LIMIT = Number(process.env.LIMIT || 0.16);
// Home was laid out again on purpose (the gear moved into the top bar, one 12 px gap, lower banners: design/pages/home.html), so screenshots of the old mock page differ more there.
const LIMIT_OF = { home: 0.24 };
// name -> [shot file, steps run after the app is up]
const PAGES = {
  home: ['home', "uiGo('home',null,{fast:true})"],
  shop: ['shop', "uiGo('shop',null,{fast:true})"],
  'shop-active': ['shop-active', "uiGo('shop',null,{fast:true});await new Promise(r=>setTimeout(r,300));shopFilter('active')"],
  'shop-featured': ['shop-featured', "uiGo('shop',null,{fast:true});await new Promise(r=>setTimeout(r,300));shopFilter('featured')"],
  product: ['product', "uiGo('product',{key:'p1'},{fast:true})"],
  'product-buy': ['product-buy', "uiGo('product',{key:'p1'},{fast:true});await new Promise(r=>setTimeout(r,400));openInvestConfirm('p1')"],
  orders: ['orders', "uiGo('orders',null,{fast:true})"],
  'order-detail': ['order-detail', "uiGo('order',{id:'o1'},{fast:true})"],
  rewards: ['rewards', "uiGo('spin',null,{fast:true})"],
  referral: ['referral', "uiGo('rewards',null,{fast:true})"],
  'rewards-winners': ['rewards-winners', "WHEEL.tab='winners';uiGo('spin',null,{fast:true})"],
  profile: ['profile', "uiGo('profile',null,{fast:true})"],
  deposit: ['deposit', "uiGo('deposit',null,{fast:true})"],
  'deposit-pay': ['deposit-pay', "openDepositStatusModal(50000,'771234567')"],
  withdraw: ['withdraw', "uiGo('withdraw',null,{fast:true})"],
  'withdraw-pin': ['withdraw-pin', "uiGo('withdraw',null,{fast:true});await new Promise(r=>setTimeout(r,400));document.getElementById('witAmount').value='50,000';wdSync();wdStart();await new Promise(r=>setTimeout(r,300));pinKey('1');pinKey('2')"],
  transactions: ['transactions', "uiGo('transactions',null,{fast:true})"],
  'transaction-detail': ['transaction-detail', "uiGo('transaction',{id:'t1'},{fast:true})"],
  'bank-account': ['bank-account', "uiGo('bank',null,{fast:true})"],
  team: ['team', "uiGo('team',null,{fast:true})"],
  vip: ['vip', "uiGo('vip',null,{fast:true})"],
  checkin: ['checkin', "uiGo('checkin',null,{fast:true})"],
  giftcode: ['giftcode', "uiGo('giftcode',null,{fast:true})"],
  'points-exchange': ['points-exchange', "uiGo('points',null,{fast:true})"],
  'redeem-points': ['redeem-points', "uiGo('redeem',null,{fast:true})"],
  'salary-weekly': ['salary-weekly', "uiGo('salary',{period:'weekly'},{fast:true})"],
  'salary-monthly': ['salary-monthly', "uiGo('salary',{period:'monthly'},{fast:true})"],
  'salary-annual': ['salary-annual', "uiGo('salary',{period:'annual'},{fast:true})"],
  notifications: ['notifications', "uiGo('notifications',null,{fast:true})"],
  'notification-detail': ['notification-detail', "uiGo('notification',{id:'n0'},{fast:true})"],
  help: ['help', "uiGo('help',null,{fast:true})"],
  settings: ['settings', "uiGo('settings',null,{fast:true})"],
  'confirm-dialog': ['confirm-dialog', "uiGo('settings',null,{fast:true});await new Promise(r=>setTimeout(r,400));confirmLogout()"],
  'change-password': ['change-password', "uiGo('changepw',null,{fast:true})"],
  'withdrawal-pin': ['withdrawal-pin', "uiGo('pinset',null,{fast:true})"],
  about: ['about', "uiGo('about',null,{fast:true})"],
  rules: ['rules', "uiGo('rules',null,{fast:true})"],
  terms: ['terms', "uiGo('terms',null,{fast:true})"],
  privacy: ['privacy', "uiGo('privacy',null,{fast:true})"],
  'app-download': ['app-download', "uiGo('appdownload',null,{fast:true})"],
  announcement: ['announcement', "STATE.settings.annEnabled=true;uiGo('home',null,{fast:true});await new Promise(r=>setTimeout(r,500));maybeShowAnnouncement()"],
};

async function diffImages(browser, a, b) {
  const pg = await browser.newPage();
  const r = await pg.evaluate(async ([A, B]) => {
    const load = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
    const [x, y] = await Promise.all([load(A), load(B)]);
    const w = Math.max(x.width, y.width), h = Math.max(x.height, y.height), cv = document.createElement('canvas'); cv.width = w * 3; cv.height = h; const c = cv.getContext('2d');
    c.fillStyle = '#888'; c.fillRect(0, 0, cv.width, h); c.drawImage(x, 0, 0); c.drawImage(y, w, 0);
    const mk = (img) => { const t = document.createElement('canvas'); t.width = w; t.height = h; const g = t.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h); };
    const d1 = mk(x), d2 = mk(y), out = c.createImageData(w, h); let sum = 0;
    for (let i = 0; i < d1.data.length; i += 4) {
      const dr = Math.abs(d1.data[i] - d2.data[i]), dg = Math.abs(d1.data[i + 1] - d2.data[i + 1]), db = Math.abs(d1.data[i + 2] - d2.data[i + 2]); const m = (dr + dg + db) / 3; sum += m;
      out.data[i] = 255 - m * 2 > 0 ? 255 - Math.min(255, m * 2) : 0; out.data[i + 1] = out.data[i]; out.data[i + 2] = out.data[i]; out.data[i + 3] = 255;
    }
    c.putImageData(out, w * 2, 0);
    return { score: sum / (d1.data.length / 4) / 255, url: cv.toDataURL('image/png') };
  }, [a, b]);
  await pg.close();
  return r;
}

async function main() {
  const only = process.argv[2] ? process.argv[2].split(',') : null;
  fs.mkdirSync(OUT, { recursive: true });
  const env = await kit.start({ region: 'ug' });
  const browser = env.browser;
  const rows = []; let bad = 0;
  for (const name of Object.keys(PAGES)) {
    if (only && !only.includes(name)) continue;
    const [shot, steps] = PAGES[name], designFile = path.join(SHOTS, shot + '.png');
    if (!fs.existsSync(designFile)) { console.log(name.padEnd(22), 'no design shot'); continue; }
    const page = await env.open({ signed: true, ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } });
    try { await page.evaluate('closeAnnouncement()'); } catch (e) {}
    await page.evaluate('(async()=>{' + steps + '})()');
    await page.waitForTimeout(1300);
    const mine = await page.screenshot();
    const d = await diffImages(browser, 'data:image/png;base64,' + mine.toString('base64'), 'data:image/png;base64,' + fs.readFileSync(designFile).toString('base64'));
    fs.writeFileSync(path.join(OUT, name + '-vs-design.png'), Buffer.from(d.url.split(',')[1], 'base64'));
    rows.push([name, d.score]); const lim = LIMIT_OF[name] || LIMIT; if (d.score > lim) bad++;
    console.log(name.padEnd(22), d.score.toFixed(4), d.score > lim ? '  <-- above ' + lim : '');
    await page._ctx.close();
  }
  const errs = env.errors.concat(env.consoleErrors);
  if (errs.length) { console.log('console errors:', errs.slice(0, 5)); bad++; }
  await env.close();
  console.log(bad ? 'FAIL: ' + bad : 'PASS: ' + rows.length + ' pages compared, images in ' + OUT);
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
