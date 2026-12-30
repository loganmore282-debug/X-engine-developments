// Mobile money on the website: choose it, wrong number, refused, waiting (also after a reload), declined, approved. Then with crypto closed.
const { chromium } = require('playwright');
const BASE = process.env.WEB_URL || 'http://localhost:4174'; const CTL = 'http://localhost:4012';
const ctl = (o) => fetch(CTL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
(async () => {
  const browser = await chromium.launch(); const problems = []; const ck = (ok, m) => { if (!ok) problems.push(m); };
  const join = async (n, extra = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...extra }); const p = await ctx.newPage(); p.setDefaultTimeout(9000); global.P = p;
    p.on('pageerror', (e) => problems.push('page error: ' + e.message));
    await p.goto(BASE + '/#/signup'); await p.waitForSelector('.auth'); ck(await p.waitForFunction(() => /UGX 450,000 per year/.test(document.querySelector('.auth .sub')?.textContent || ''), null, { timeout: 4000 }).catch(() => false), 'sign-up should say the price in shillings');
    await p.fill('input[autocomplete=name]', 'Momo Test'); await p.fill('input[type=email]', `momo${n}${Date.now()}@example.com`); await p.click('form button.primary');
    await p.fill('input[inputmode=tel]', '07' + String(Math.floor(10000000 + Math.random() * 89999999))); await p.fill('input[autocomplete=new-password]', 'study2026!'); await p.check('.risk-accept input'); await p.click('form button.primary'); await p.waitForSelector('.pay-panel');
    return p;
  };
  const shot = async (p, n) => { await p.waitForTimeout(700); await p.screenshot({ path: `e2e-shots/momo-${n}.png`, fullPage: true }); ck(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'sideways scroll: ' + n); };
  const p = await join(1);
  ck((await p.locator('.pay-way button').allInnerTexts()).join() === 'Mobile money,Crypto', 'both ways should be offered');
  ck(/^07\d\d \d{3} \d{3}$/.test(await p.inputValue('#momo-phone')), 'the number of the account should be filled in'); await shot(p, '1-form');
  await p.click('.pay-way button:has-text("Crypto")'); await p.waitForSelector('.coin-btn'); ck(/\$120/.test(await p.locator('.fee-row').innerText()), 'crypto shows dollars'); await p.click('.pay-way button:has-text("Mobile money")');
  await p.fill('#momo-phone', '0112345678'); await p.click('.pay-panel button.primary'); await p.waitForSelector('#momo-err');
  await p.fill('#momo-phone', '0772000000'); await p.click('.pay-panel button.primary'); await p.waitForSelector('.note.bad:has-text("cannot pay right now")');
  await p.fill('#momo-phone', '+256 772 123 456'); await p.click('.pay-panel button.primary'); await p.waitForSelector('.status-card.looking:has-text("0772 123 456")');
  await p.click('button:has-text("Check now")'); await p.waitForSelector('.note.warn'); await shot(p, '2-waiting');
  await p.reload(); await p.waitForSelector('.status-card.looking', { timeout: 6000 }).catch(() => problems.push('a waiting request should come back after a reload'));
  await ctl({ momo: 'failed' }); await p.waitForSelector('.pay-panel .note.bad', { timeout: 9000 }).catch(() => problems.push('a declined request should say so by itself')); await shot(p, '3-declined');
  await p.click('.pay-panel button.primary'); await p.waitForSelector('.status-card.looking'); await ctl({ momo: 'paid' });
  await p.waitForSelector('.tick', { timeout: 9000 }).catch(() => problems.push('the Confirmed screen should appear by itself')); ck(/UGX 450,000/.test(await p.locator('.receipt').innerText()), 'the receipt shows the amount'); await shot(p, '4-confirmed');
  await ctl({ crypto: false });
  const q = await join(2, { colorScheme: 'dark' }); ck((await q.locator('.pay-way').count()) === 0 && (await q.locator('#momo-phone').count()) === 1, 'with crypto closed, mobile money shows directly');
  await q.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await shot(q, '5-only-dark');
  await browser.close(); console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'momo smoke OK'); process.exit(problems.length ? 1 : 0);
})().catch(async (e) => { console.error(e.message, await (global.P ? global.P.locator('body').innerText().catch(() => '') : '')); process.exit(1); });
