// Visual + layout review of the admin panel at 360 / 390 / 768 / 1440 px (real backend in memory, seeded with sample data).
// Saves screenshots to shots/r/<width>-<name>.png, and reports horizontal overflow, clipped elements and small touch targets.
// Run: cd admin/e2e && NODE_PATH=$(npm root -g) node responsive-shots.cjs
process.env.ADMIN_KEY = 'a-long-test-admin-key-with-lots-of-characters-123';
process.env.MONGODB_URI = 'mongodb://unused/unused';
process.env.PAY_RATE_MAX = '1000';
process.env.ALLOWED_ORIGINS = 'http://127.0.0.1:4176';
const fs = require('fs'); const http = require('http'); const path = require('path'); const nodeCrypto = require('crypto');
const backend = path.join(__dirname, '..', '..', 'backend');
const { makeDb, stubDb } = require(path.join(backend, 'fake-mongo.testlib'));
const db = makeDb(); stubDb(db);
const { app, setReadersForTests } = require(path.join(backend, 'server'));
const cryptoPay = require(path.join(backend, 'crypto-pay'));
const { chromium } = require('playwright');
setReadersForTests(cryptoPay.makeReaders({ fetchImpl: async () => ({ status: 200, json: async () => ({}), text: async () => '' }) }));
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (buf) => { let n = BigInt('0x' + buf.toString('hex')); let o = ''; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } return o; };
const tronAddr = (hex) => { const p = Buffer.concat([Buffer.from([0x41]), Buffer.from(hex, 'hex')]); const s = nodeCrypto.createHash('sha256').update(nodeCrypto.createHash('sha256').update(p).digest()).digest().subarray(0, 4); return b58(Buffer.concat([p, s])); };
const KEY = process.env.ADMIN_KEY; const API = 'http://127.0.0.1:4022';
const post = (url, body, token) => fetch(API + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) }).then((r) => r.json());

(async () => {
  const api = app.listen(4022);
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').split('http://localhost:4100').join(API);
  const web = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(html); }).listen(4176);
  const problems = []; fs.mkdirSync('shots/r', { recursive: true });

  // ---- seed ----
  const admin = (await post('/admin/login', { key: KEY })).token;
  const set = await post('/admin/settings/save', { brandName: 'Pip Pilot', supportPhone: '+256 700 000 000', supportEmail: 'help@example.com', supportHours: 'Mon to Sat, 8am to 6pm', cryptoEnabled: true, wallets: { tron: tronAddr('aa'.repeat(20)), bsc: '0x' + 'bb'.repeat(20), btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' } }, admin);
  if (set.status !== 'success') problems.push('seed settings: ' + JSON.stringify(set));
  const mk = async (name, phone) => post('/auth/register', { name, phone, password: 'secret1', acceptRisk: true });
  const names = [['Jon Okello', '0701000001'], ['Amina Nakato', '0701000002'], ['Peter Ssemwogerere Kasozi-Namugenyi', '0701000003'], ['Grace Atim', '0701000004'], ['Brian Mugisha', '0701000005'], ['Zed Live', '0701000006']];
  const regs = []; for (const [n, p] of names) regs.push(await mk(n, p));
  const startPay = async (reg, coin, network) => { const s = await post('/crypto/start', { planId: 'year', coin, network }, reg.token); if (s.status !== 'success') { console.error('start failed', JSON.stringify(s)); process.exit(1); } return s.payment.id; };
  const txOf = (c) => c.repeat(64);
  // 0: needs a look (wrong amount note)
  { const id = await startPay(regs[0], 'USDT', 'TRC20'); await post(`/crypto/${id}/txid`, { txid: txOf('f') }, regs[0].token); await db.collection('payments').updateOne({ txid: txOf('f') }, { $set: { verifyNote: 'The amount in this transaction (119.00 USDT) is not the amount asked for (120.37 USDT). Contact support with this transaction ID.', needsReview: true } }); }
  // 1: approved by hand -> paid
  { const id = await startPay(regs[1], 'USDC', 'BEP20'); await post(`/crypto/${id}/txid`, { txid: '0x' + txOf('a') }, regs[1].token); await post('/admin/payments/approve', { id }, admin); }
  // 2: rejected -> failed (long name)
  { const id = await startPay(regs[2], 'USDC', 'TRC20'); await post(`/crypto/${id}/txid`, { txid: txOf('c') }, regs[2].token); await post('/admin/payments/reject', { id }, admin); }
  // 3: waiting, no txid yet
  await startPay(regs[3], 'USDT', 'BEP20');
  // 4: suspended user
  { const list = await post('/admin/users/list', { q: '0701000005', pageSize: 5 }, admin); await post('/admin/users/status', { id: list.users[0].id, status: 'banned' }, admin); }

  const browser = await chromium.launch();
  const sizes = [[360, 740, 2], [390, 844, 2], [768, 1024, 1], [1440, 900, 1]];
  const report = [];
  for (const [W, H, dsf] of sizes) {
    const mobile = W < 1100;
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dsf, isMobile: W < 768, hasTouch: W < 768, colorScheme: 'dark' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(W + ' page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(W + ' console: ' + m.text()); });
    const shot = async (n, full) => { await page.waitForTimeout(450); await page.screenshot({ path: `shots/r/${W}-${n}.png`, fullPage: !!full }); };
    // layout audit: horizontal scroll, elements poking out of the viewport, small touch targets
    const audit = async (n) => {
      const res = await page.evaluate(({ W, mobile }) => {
        const out = { scroll: document.documentElement.scrollWidth - innerWidth, wide: [], small: [], tiny: [] };
        const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
        for (const e of document.querySelectorAll('#view *, .side *, .veil *')) {
          if (!vis(e)) continue; const r = e.getBoundingClientRect();
          if (r.right > innerWidth + 1 && !e.closest('.tabs, .jump')) out.wide.push((e.className || e.tagName).toString().slice(0, 40) + ' right=' + Math.round(r.right));
          if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === 'visible' && e.children.length === 0 && e.tagName !== 'svg' && e.tagName !== 'INPUT' && e.clientWidth > 0 && !e.closest('svg')) out.wide.push('clipped? ' + (e.className || e.tagName) + ' ' + e.scrollWidth + '>' + e.clientWidth);
          const fs = parseFloat(getComputedStyle(e).fontSize); if (e.childNodes.length && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && fs < 12) out.tiny.push((e.className || e.tagName) + ' ' + fs + 'px');
          const hit = e.type === 'checkbox' && e.closest('label') ? e.closest('label').getBoundingClientRect() : r;
          if (mobile && e.matches('button, a.btn, input:not([type=hidden]), select, textarea, .tab') && !e.closest('.sr') && !e.classList.contains('sr') && hit.height < 43.5) out.small.push((e.dataset.act || e.dataset.a || e.id || e.className || e.tagName) + ' h=' + Math.round(r.height));
        }
        return out;
      }, { W, mobile });
      if (res.scroll > 1) problems.push(`${W} ${n}: horizontal scroll ${res.scroll}px`);
      if (res.wide.length) problems.push(`${W} ${n}: overflowing: ${[...new Set(res.wide)].slice(0, 6).join(' | ')}`);
      if (res.tiny.length) problems.push(`${W} ${n}: text under 12px: ${[...new Set(res.tiny)].slice(0, 6).join(' | ')}`);
      if (res.small.length) problems.push(`${W} ${n}: touch targets under 44px: ${[...new Set(res.small)].slice(0, 8).join(' | ')}`);
    };
    await page.goto('http://127.0.0.1:4176/');
    await page.waitForSelector('#login:not(.hide)'); await shot('01-login'); await audit('login');
    await page.fill('#key', 'wrong-key'); await page.click('#loginBtn'); await page.waitForFunction(() => document.querySelector('#loginErr').textContent.length > 0); await shot('02-wrong-key');
    await page.fill('#key', KEY); await page.click('#loginBtn'); await page.waitForSelector('#app:not(.hide)'); await page.waitForSelector('.cards'); await page.waitForSelector('#liveBox.on'); await page.waitForTimeout(600);
    await shot('03-dashboard'); await audit('dashboard');
    await page.click('.tab[data-tab=pay]'); await page.waitForSelector('.row'); await shot('04-payments-review'); await audit('payments-review');
    await page.click('[data-f=all]'); await page.waitForSelector('.row'); await page.waitForTimeout(300); await shot('05-payments-all', false); await audit('payments-all');
    await page.click('[data-f=review]'); await page.waitForSelector('[data-act=approve]'); await page.click('[data-act=approve]'); await page.waitForSelector('.dlg'); await shot('06-approve-dialog'); await audit('approve-dialog'); await page.click('[data-n]');
    await page.click('.tab[data-tab=users]'); await page.waitForSelector('[data-u]'); await shot('07-users'); await audit('users');
    await page.click('[data-u] >> nth=0'); await page.waitForSelector('.dlg'); await shot('08-user'); await audit('user-detail'); await page.click('[data-a=close]');
    await page.click('.tab[data-tab=settings]'); await page.waitForSelector('#save'); await page.waitForSelector('#newsBox'); await page.waitForTimeout(500); await shot('09-settings-top'); await audit('settings-top');
    await page.locator('#runnerEnabled').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -140)); await shot('10-settings-engine'); await audit('settings-engine');
    await page.locator('#syms').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 200)); await shot('11-settings-symbols'); await audit('settings-symbols');
    await page.locator('#plans').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 140)); await shot('12-settings-plans'); await audit('settings-plans');
    await page.fill('#brandName', 'Pip Pilot Trading'); await page.evaluate(() => window.scrollTo(0, 0)); await shot('13-settings-dirty');
    await page.click('#discard'); await page.waitForSelector('#save:disabled');
    await page.click('.tab[data-tab=activity]'); await page.waitForSelector('.row'); await shot('14-activity'); await audit('activity');
    await page.click('.tab[data-tab=pay]'); await page.waitForSelector('[data-f=expired]'); await page.click('[data-f=expired]'); await page.waitForSelector('.empty'); await shot('15-empty-state'); await audit('empty-state');
    await page.route('**/admin/stats', async (route) => { await new Promise((r) => setTimeout(r, 1800)); route.continue(); });
    await page.click('.tab[data-tab=dash]'); await page.waitForSelector('.sk'); await page.waitForTimeout(250); await page.screenshot({ path: `shots/r/${W}-16-loading-skeleton.png` }); await audit('skeleton');
    await page.waitForSelector('.cards'); await page.unroute('**/admin/stats');
    await ctx.close();
    report.push(W);
  }
  await browser.close(); api.close(); web.close();
  console.log('widths reviewed: ' + report.join(', '));
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log('responsive review clean'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
