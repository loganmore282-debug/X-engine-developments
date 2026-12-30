// Drives the admin panel in a browser against the REAL backend (in-memory database, pretend blockchain):
// sign in, set up crypto in Settings, watch a user's payment arrive, approve it, give days, reset a password.
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PAY_RATE_MAX = '1000';
process.env.ALLOWED_ORIGINS = 'http://127.0.0.1:4175';
const fs = require('fs'); const http = require('http'); const path = require('path'); const nodeCrypto = require('crypto');
const backend = path.join(__dirname, '..', '..', 'backend');
const { makeDb, stubDb } = require(path.join(backend, 'fake-mongo.testlib'));
const db = makeDb(); stubDb(db);
const { app, setReadersForTests } = require(path.join(backend, 'server'));
const cryptoPay = require(path.join(backend, 'crypto-pay'));
const { chromium } = require('playwright');

// a chain that knows no transaction (so the user's payment stays "waiting" and the admin has to look)
setReadersForTests(cryptoPay.makeReaders({ fetchImpl: async () => ({ status: 200, json: async () => ({}), text: async () => '' }) }));
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (buf) => { let n = BigInt('0x' + buf.toString('hex')); let o = ''; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } return o; };
const tronAddr = (hex) => { const p = Buffer.concat([Buffer.from([0x41]), Buffer.from(hex, 'hex')]); const s = nodeCrypto.createHash('sha256').update(nodeCrypto.createHash('sha256').update(p).digest()).digest().subarray(0, 4); return b58(Buffer.concat([p, s])); };

// on a phone the bar holds five sections and the rest are in the "More" sheet
async function goTab(pg, t) { const b = pg.locator(`.side .tab[data-tab=${t}]`); if (!(await b.evaluate((e) => getComputedStyle(e).display === 'none'))) return b.click(); await pg.click('#moreBtn'); await pg.waitForSelector('.dlg .mitem'); await pg.click(`.dlg .mitem[data-go=${t}]`); }
(async () => {
  const api = app.listen(4021);
  // the panel page with its API address pointed at the test server
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').split('http://localhost:4100').join('http://127.0.0.1:4021');
  const web = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(html); }).listen(4175);
  const problems = []; fs.mkdirSync('shots', { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  const shot = async (n) => { await page.waitForTimeout(350); await page.screenshot({ path: `shots/${n}.png` }); };
  const post = (url, body, token) => fetch('http://127.0.0.1:4021' + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) }).then((r) => r.json());

  await page.goto('http://127.0.0.1:4175/');
  await page.waitForSelector('#login:not(.hide)'); await shot('01-login');
  await page.fill('#key', 'wrong-key'); await page.click('#loginBtn'); await page.waitForFunction(() => document.querySelector('#loginErr').textContent.length > 0); await shot('02-wrong-key');
  await page.fill('#key', process.env.ADMIN_KEY); await page.click('#loginBtn'); await page.waitForSelector('#app:not(.hide)'); await page.waitForSelector('.cards'); await shot('03-dashboard');

  // Real time: the panel goes "Live", and a sign-up that happens elsewhere pops up by itself and updates the open page.
  await page.waitForSelector('#liveBox.on', { timeout: 8000 });
  await post('/auth/register', { name: 'Zed Live', phone: '0709999999', password: 'secret1', acceptRisk: true });
  await page.waitForSelector('.toast:has-text("New sign-up: Zed Live")', { timeout: 8000 });
  await page.waitForFunction(() => /1/.test(document.querySelector('.cards .card b')?.textContent || ''), { timeout: 8000 }); // the Users card went from 0 to 1 without a reload
  await page.waitForTimeout(2800);

  // Settings: wallets, a test plan, a symbol
  if (await page.evaluate(() => document.documentElement.classList.contains('nav-icons'))) problems.push('at 390px the bottom bar has room for its labels, they must show');
  await goTab(page, 'settings'); await page.waitForSelector('#save');
  if (!(await page.isDisabled('#save'))) problems.push('Save should be disabled while nothing has changed');
  await page.fill('#brandName', 'Pip Pilot'); await page.check('#cryptoEnabled');
  { // mobile money: the page says in words why customers cannot see it yet, and what it will look like
    const st = () => page.locator('#momoState').innerText(); const price = page.locator('#plans [data-k=price]').first(); const was = await price.inputValue();
    if (!/cannot see mobile money yet.*Shillings.*switch it on/.test(await st())) problems.push('settings should say what mobile money is missing: ' + await st());
    await page.check('#paymentsEnabled'); await page.fill('#marzpayKey', 'test:test'); await page.waitForTimeout(100); if (!/type a price in Shillings/.test(await st()) || /paste the|switch it on/.test(await st())) problems.push('only the shilling price should be missing: ' + await st());
    await price.fill('450000'); await page.waitForTimeout(100); if (!/Customers see mobile money: UGX 450,000\. Save/.test(await st())) problems.push('with a price it should say customers see it: ' + await st());
    await page.locator('#momoState').scrollIntoViewIfNeeded(); await page.screenshot({ path: 'shots/04d-momo.png' });
    await price.fill(was); await page.fill('#marzpayKey', ''); await page.uncheck('#paymentsEnabled');   // last, so no text box keeps the cursor (the phone bar hides while typing)
  }
  if (!/Unsaved changes/.test(await page.locator('#dirtyTxt').innerText()) || (await page.isDisabled('#save'))) problems.push('editing a setting should show "Unsaved changes" and enable Save');
  await page.click('.tab[data-tab=dash]'); await page.waitForSelector('.dlg:has-text("Leave without saving")'); await page.keyboard.press('Escape'); await page.waitForSelector('.dlg', { state: 'detached' });
  if (!(await page.isVisible('#save'))) problems.push('Escape on the leave-without-saving dialog should keep you on the settings page');
  await page.fill('#w_tron', 'T-not-an-address'); await page.click('#save'); await page.waitForSelector('.toast'); 
  if (!/valid TRON/.test(await page.locator('.toast').first().innerText())) problems.push('a bad TRON address should be refused with a clear message');
  await page.waitForTimeout(2800);
  await page.fill('#w_tron', tronAddr('aa'.repeat(20))); await page.fill('#w_bsc', '0x' + 'bb'.repeat(20)); await page.fill('#w_btc', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
  await page.fill('#legalOperator', 'Pilot Works Ltd'); await page.fill('#legalCountry', 'Uganda'); await page.fill('#legalAbout', 'We trade too.\nSo we built this.');
  await page.route('**/admin/settings/save', async (r) => { await new Promise((x) => setTimeout(x, 900)); r.continue(); });
  const size0 = await page.locator('#save').boundingBox(); await page.click('#save'); await page.waitForSelector('#save[aria-busy=true]'); const size1 = await page.locator('#save').boundingBox(); await page.locator('#savebar').screenshot({ path: 'shots/04b-saving.png' });
  if (Math.abs(size0.width - size1.width) > 0.5 || Math.abs(size0.height - size1.height) > 0.5) problems.push('Save changed size while saving: ' + JSON.stringify([size0, size1]));
  await page.unroute('**/admin/settings/save'); await page.waitForSelector('.toast:has-text("Saved")'); await page.waitForTimeout(500);
  { const c = await (await fetch('http://127.0.0.1:4021/config')).json(); const lg = (c.config || c).legal || {}; if (lg.operator !== 'Pilot Works Ltd' || lg.country !== 'Uganda' || lg.about !== 'We trade too.\nSo we built this.') problems.push('the legal name and country should reach the website: ' + JSON.stringify(lg)); }
  await goTab(page, 'settings'); await page.waitForSelector('#save'); await shot('04-settings');
  if ((await page.locator('#plans .edrow').count()) < 1 || (await page.locator('#syms .edrow').count()) !== 10) problems.push('settings should show the plan and the ten pairs');
  const spill = await page.locator('.edrow .rm').evaluateAll((l) => l.filter((b) => b.scrollWidth > b.clientWidth + 1 || b.clientHeight < 44 || b.clientWidth < 44).length); if (spill) problems.push(spill + ' Remove buttons do not hold their text');
  await page.locator('#syms .edrow').first().scrollIntoViewIfNeeded(); await shot('04c-remove');
  { // the link preview: a title, a text and a picture (a square one is placed on the wide shape), saved and still there afterwards
    await page.fill('#lpTitle', 'Pip Pilot on MT5'); await page.fill('#lpDesc', 'Set it up in minutes. Trading carries a high risk of loss.');
    await page.setInputFiles('#lpFile', path.join(__dirname, '../../web/public/apple-touch-icon.png'));
    await page.waitForFunction(() => /^data:image\/jpeg/.test(document.querySelector('#lpImg').src) && document.querySelector('#lpImg').naturalWidth === 1200);
    if ((await page.locator('#lpT').innerText()) !== 'Pip Pilot on MT5') problems.push('the preview card should show what is typed');
    await page.click('#save'); await page.waitForSelector('.toast:has-text("Saved")');
    const h = await (await fetch('http://127.0.0.1:4021/share')).text(); if (!h.includes('Pip Pilot on MT5') || !h.includes('/share/image?v=')) problems.push('the saved preview should be what a preview reader gets');
    await page.waitForFunction(() => /share\/image/.test(document.querySelector('#lpImg')?.src || '') && document.querySelector('#lpImg').naturalHeight === 630);
    await page.locator('#lp').scrollIntoViewIfNeeded(); await page.locator('#lp').screenshot({ path: 'shots/04e-preview.png' });
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) problems.push('the preview section makes the page wider than the screen');
    await page.waitForTimeout(2800);
  }
  await page.click('#addSym'); await page.locator('#syms .edrow').last().locator('[data-k=name]').fill('EURGBP'); await page.click('#save'); await page.waitForSelector('.toast:has-text("Saved")');

  // A user signs up and starts a crypto payment through the real API and pastes a transaction that the chain does not know.
  const reg = await post('/auth/register', { name: 'Jon Okello', phone: '0701000001', password: 'secret1', acceptRisk: true });
  const started = await post('/crypto/start', { planId: 'year', coin: 'USDT', network: 'TRC20' }, reg.token);
  if (started.status !== 'success') problems.push('could not start a payment: ' + JSON.stringify(started));
  const txid = 'f'.repeat(64);
  await post(`/crypto/${started.payment.id}/txid`, { txid }, reg.token);
  await db.collection('payments').updateOne({ txid }, { $set: { verifyNote: 'The amount in this transaction (119.00 USDT) is not the amount asked for (120.37 USDT). Contact support with this transaction ID.', needsReview: true } });

  await page.click('.tab[data-tab=pay]'); await page.waitForSelector('.row'); await shot('05-payments');
  if (!(await page.locator('.row:has-text("Jon Okello"):has-text("needs a look")').count())) problems.push('the payment should show as needing a look');
  if (!(await page.locator('.row small:has-text("not the amount asked for")').count())) problems.push('the review note should be visible');
  await page.click('[data-act=approve]'); await page.waitForSelector('.dlg'); await shot('06-approve-dialog'); await page.click('[data-y]'); await page.waitForSelector('.toast:has-text("Approved")');
  const u = await db.collection('users').findOne({ phone: '+256701000001' });
  const days = (new Date(u.subscriptionUntil).getTime() - Date.now()) / 86400000;
  if (!(days > 364 && days < 366)) problems.push('approving should give the annual 365 days, got ' + days);

  await page.click('.tab[data-tab=users]'); await page.waitForSelector('[data-u]'); await shot('07-users');
  await page.click('[data-u]'); await page.waitForSelector('.dlg'); await shot('08-user');
  await page.click('[data-a=give]'); await page.waitForSelector('#gd'); await page.fill('#gd', '30'); await page.click('#go'); await page.waitForSelector('.toast:has-text("Days added")');
  await page.click('[data-u]'); await page.waitForSelector('.dlg'); await page.click('[data-a=reset]'); await page.waitForSelector('[data-y]'); await page.click('[data-y]'); await page.waitForSelector('#cp'); await shot('09-new-password');
  await page.click('#cl');
  await page.click('.tab[data-tab=dash]'); await page.waitForSelector('.cards'); await shot('10-dashboard-after');
  await goTab(page, 'activity'); await page.waitForSelector('.row'); await shot('11-activity');
  await ctx.close();
  const d = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const dp = await d.newPage();
  await dp.goto('http://127.0.0.1:4175/'); await dp.fill('#key', process.env.ADMIN_KEY); await dp.click('#loginBtn'); await dp.waitForSelector('.cards'); await goTab(dp, 'settings'); await dp.waitForSelector('#save'); await dp.waitForTimeout(400); await dp.screenshot({ path: 'shots/12-desktop-settings.png' });
  // the trading engine switches: OFF by default, can be switched on from the page, and the choice survives a reload
  if (await dp.isChecked('#runnerEnabled')) problems.push('the trading engine must be OFF by default');
  if (await dp.isChecked('#runnerAllowReal')) problems.push('real accounts must be NOT allowed by default');
  await dp.waitForFunction(() => /Engine is OFF/.test(document.querySelector('#runnerStatus').textContent), null, { timeout: 5000 }).catch(() => problems.push('the engine status line should load ("Engine is OFF ...")'));
  await dp.locator('#runnerEnabled').scrollIntoViewIfNeeded(); await dp.screenshot({ path: 'shots/13-engine-panel.png' });
  if (!(await dp.isChecked('#swingEnabled'))) problems.push('Swing Trading should be on at first'); await dp.uncheck('#swingEnabled'); if (!(await dp.isChecked('#followEnabled')) || !(await dp.isChecked('#scalpEnabled'))) problems.push('Trend Following and Scalping should be on at first'); await dp.uncheck('#scalpEnabled'); if (!(await dp.isChecked('#learningEnabled'))) problems.push('learning should be on at first'); await dp.uncheck('#learningEnabled'); if (!(await dp.isChecked('#smartCare'))) problems.push('the care of open trades should be on at first'); await dp.uncheck('#smartCare'); if (!(await dp.isChecked('#secondLook'))) problems.push('the second look should be on at first'); await dp.uncheck('#secondLook'); if (!(await dp.isChecked('#growthPlan'))) problems.push('the growth plan should be on at first'); await dp.uncheck('#growthPlan');
  await dp.check('#runnerEnabled'); await dp.fill('#riskMaxPercent', '0.8'); await dp.click('#save'); await dp.waitForTimeout(700);
  await dp.reload(); await dp.waitForSelector('.cards'); await goTab(dp, 'settings'); await dp.waitForSelector('#runnerEnabled');
  if (!(await dp.isChecked('#runnerEnabled')) || (await dp.inputValue('#riskMaxPercent')) !== '0.8') problems.push('the engine switch and the risk cap should be saved');
  if (await dp.isChecked('#swingEnabled')) problems.push('switching Swing Trading off should be saved'); if ((await dp.isChecked('#scalpEnabled')) || !(await dp.isChecked('#followEnabled'))) problems.push('switching only Scalping off should be saved'); if (await dp.isChecked('#learningEnabled')) problems.push('switching learning off should be saved'); if (await dp.isChecked('#smartCare')) problems.push('switching the care off should be saved'); if (await dp.isChecked('#growthPlan')) problems.push('switching the growth plan off should be saved'); if (await dp.isChecked('#secondLook')) problems.push('switching the second look off should be saved');
  await dp.waitForFunction(() => /Engine is ON/.test(document.querySelector('#runnerStatus').textContent), null, { timeout: 5000 }).catch(() => problems.push('the status line should say the engine is ON after saving'));
  await browser.close(); api.close(); web.close();
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('the admin panel works end to end'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
