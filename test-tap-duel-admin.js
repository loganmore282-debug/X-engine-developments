'use strict';
// MORE WAYS TO PAY in the admin panel: the Payment tab (names, USDT rate, MTN / Airtel / USDT wallets), then Reject and the blockchain check in Deposits. Real server.js + built admin.
// (old header:
// the payment page, the SMS / transaction ID goes in after the first Refresh, and once the owner approves, Refresh turns to Paid. Real server.js (child process) +
// the built app in a phone-sized browser.
//   node test-more-ways-to-pay-admin.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-duelrm-')), BACK = 3500 + Math.floor(Math.random() * 90), FRONT = 4000 + Math.floor(Math.random() * 40), KEY = 'duelrm-admin-key-123456';
const base = 'http://127.0.0.1:' + BACK;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ok   - ' + m); } else { fail++; console.log('  FAIL - ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' (got ' + JSON.stringify(a) + ')'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child = null;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(BACK), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0' }) });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  for (let i = 0; i < 80; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) return; } catch (_) {} await sleep(250); }
  throw new Error('server did not start');
}
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.jpg': 'image/jpeg' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) {
    const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return;
  }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, f.startsWith('/admin/') ? '' : 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  await start(); await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 1000 }, serviceWorkers: 'block' });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); const natives = []; p.on('dialog', d => { natives.push(d.type() + ': ' + d.message().slice(0, 60)); d.accept(); });
    await p.goto('http://127.0.0.1:' + FRONT + '/admin/index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#keyInput'); await p.fill('#keyInput', KEY); await p.click('#loginBtn');
    await p.waitForSelector('[data-tab="settings"]', { state: 'visible', timeout: 15000 });
    // the owner removes a boost from a member (Users > the member > Remove boost)
    { const su = await J('POST', '/auth/signup', { phone: '+256771000123', password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token);
      await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 2000000, note: 'test' }, null, true);
      eq((await J('POST', '/boost/buy', { level: 2 }, su.j.token)).s, 200, 'a member buys a boost');
      await p.click('[data-tab="users"]'); await p.waitForSelector('#userRows tr[data-uid]', { timeout: 10000 });
      await p.waitForSelector('#userRows tr[data-uid="' + su.j.uid + '"]', { timeout: 10000 }); await p.click('#userRows tr[data-uid="' + su.j.uid + '"]');
      await p.waitForSelector('#rmBoostBtn', { timeout: 10000 }); ok(/Remove boost \(\+2\)/.test(await p.locator('#rmBoostBtn').innerText()) && /Duel boost/.test(await p.locator('#modalRoot').innerText()), 'the member\'s page shows the boost and a Remove boost (+2) button');
      await p.click('#rmBoostBtn'); await p.waitForSelector('#askYes', { timeout: 5000 }); ok(/boost away/.test(await p.locator('#askText').innerText()), 'the owner is asked first, in a box on the page (not a browser pop-up)'); await p.click('#askNo'); await sleep(300); eq((await J('GET', '/account', undefined, su.j.token)).j.account.boost !== null, true, 'Cancel keeps the boost'); await p.click('#rmBoostBtn'); await p.click('#askYes'); await sleep(900);
      eq((await J('GET', '/account', undefined, su.j.token)).j.account.boost, null, 'after Remove boost the member has no boost');
      // the owner resets the member's password from the same window: asked in a box on the page, then the NEW password logs in and the old one does not
      await sleep(700); if (!(await p.locator('.modal-bg').count())) { await p.click('#userRows tr[data-uid="' + su.j.uid + '"]'); }
      await p.waitForSelector('#pwNew', { timeout: 10000 }); await p.fill('#pwNew', 'FAHAD8800'); await p.click('#pwBtn');
      await p.waitForSelector('#askYes', { timeout: 5000 }); ok(/Reset password for \+256771000123/.test(await p.locator('#askText').innerText()), 'Reset password asks first, in a box on the page'); await p.click('#askYes'); await p.waitForFunction(() => /Password reset and checked/.test((document.getElementById('askText') || {}).textContent || ''), null, { timeout: 8000 }); { const t = await p.locator('#askText').innerText(); ok(/\+256771000123/.test(t) && /FAHAD8800/.test(t) && /9 characters/.test(t), 'the owner is told the exact number and password to log in with', t); } await p.click('#askYes'); await sleep(300);
      eq((await J('POST', '/auth/login', { phone: '+256771000123', password: 'FAHAD8800' })).s === 200, true, 'the new password logs the member in'); eq((await J('POST', '/auth/login', { phone: '+256771000123', password: 'secret12' })).s, 401, 'and the old one no longer does');
      await p.click('#chkBtn'); await p.waitForSelector('#askInput'); await p.fill('#askInput', 'FAHAD8800'); await p.click('#askYes'); await p.waitForFunction(() => /Logins found/.test((document.getElementById('askText') || {}).textContent || ''), null, { timeout: 8000 }); { const t = await p.locator('#askText').innerText(); ok(/OPENS this login/.test(t) && /\+256771000123/.test(t) && /Logins found: 1/.test(t), 'Check login says the typed password opens the login', t); } await p.click('#askYes'); await sleep(200);
      await p.click('#chkBtn'); await p.waitForSelector('#askInput'); await p.fill('#askInput', 'wrongpass1'); await p.click('#askYes'); await p.waitForFunction(() => /Logins found/.test((document.getElementById('askText') || {}).textContent || ''), null, { timeout: 8000 }); ok(/does NOT open/.test(await p.locator('#askText').innerText()), 'and says so when it does not'); await p.click('#askYes'); await sleep(200);
      if (await p.locator('.modal-bg').count()) { await p.mouse.click(5, 5); await sleep(400); } }
    // the text box that replaces the browser's own prompt(): Delete account asks you to type DELETE, in a box on the page
    { const dm = await J('POST', '/auth/signup', { phone: '+256771000456', password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, dm.j.token);
      await p.click('[data-tab="users"]'); await p.waitForSelector('#userRows tr[data-uid="' + dm.j.uid + '"]', { timeout: 10000 }); await p.click('#userRows tr[data-uid="' + dm.j.uid + '"]');
      await p.waitForSelector('#delBtn'); await p.click('#delBtn'); await p.waitForSelector('#askInput'); ok(/PERMANENTLY/.test(await p.locator('#askText').innerText()) && (await p.getAttribute('#askInput', 'placeholder')) === 'DELETE', 'Delete account asks for the word DELETE in a box on the page'); eq(await p.locator('#askYes').innerText(), 'Delete', 'and the button says what it does');
      await p.click('#askNo'); await sleep(500); eq((await J('POST', '/auth/login', { phone: '+256771000456', password: 'secret12' })).s, 200, 'Cancel deletes nothing');
      await p.click('#delBtn'); await p.fill('#askInput', 'nope'); await p.keyboard.press('Enter'); await sleep(700); eq((await J('POST', '/auth/login', { phone: '+256771000456', password: 'secret12' })).s, 200, 'a wrong word deletes nothing');
      await p.click('#delBtn'); await p.fill('#askInput', 'DELETE'); await p.click('#askYes'); await sleep(1500); eq((await J('POST', '/auth/login', { phone: '+256771000456', password: 'secret12' })).s, 401, 'typing DELETE deletes the login');
      if (await p.locator('.modal-bg').count()) { await p.mouse.click(5, 5); await sleep(400); } }
    // the Telegram tab: shows that the token is missing, saves the switches, makes a link code
    { await p.click('[data-tab="bot"]'); await p.waitForSelector('#botCard', { timeout: 10000 }); ok(/token is not set/.test(await p.locator('#content').innerText()), 'the Telegram tab says the bot token is not set on the server');
      await p.check('#botOn'); await p.selectOption('#botReset', 'auto'); await p.check('#botRew'); await p.fill('#botAmt', '75'); await p.check('#modOn'); await p.fill('#bannedWords', 'spamword\nbad phrase'); await p.fill('#welText', 'Welcome {name}'); await p.check('#welOn'); await p.click('#botSave'); await sleep(900);
      { const md = (await J('GET', '/admin/bot/status', undefined, null, true)).j.config.mod; eq([md.modEnabled, md.bannedWords, md.welcomeEnabled, md.welcomeText], [true, 'spamword\nbad phrase', true, 'Welcome {name}'], 'the moderation switches, banned words and welcome message are saved from the Telegram tab'); }
      const bs = (await J('GET', '/admin/bot/status', undefined, null, true)).j.config; eq([bs.enabled, bs.resetMode, bs.rewardEnabled, bs.rewardAmount], [true, 'auto', true, 75], 'Save stores the bot switches');
      { const ok1 = await p.evaluate(() => !!document.getElementById('welImg') && document.querySelectorAll('.welBtnT').length === 4 && !!document.getElementById('welTest')); ok(ok1, 'the Telegram tab has the welcome picture upload and four button rows'); await p.fill('.welBtnT', 'Register now'); await p.locator('.welBtnU').first().fill('https://tapduel.example/reg'); await p.click('#botSave'); await sleep(900); const wb = (await J('GET', '/admin/bot/status', undefined, null, true)).j.config.mod.welcomeButtons; eq(wb, [{ text: 'Register now', url: 'https://tapduel.example/reg' }], 'a welcome button is saved from the tab'); }
      await p.click('[data-pair="staff"]'); await p.waitForFunction(() => /\/link [0-9A-F]{8}/.test((document.getElementById('content') || {}).innerText || ''), null, { timeout: 8000 }); ok(/\/link [0-9A-F]{8}/.test(await p.locator('#content').innerText()), 'Link group shows the code to send in the group'); }
    await p.click('[data-tab="duels"]'); await p.waitForSelector('#duelCard', { timeout: 10000 }); await sleep(900);
    eq(await p.evaluate(() => [document.getElementById('duelOn').checked, document.getElementById('duelStakes').value, document.getElementById('duelSeconds').value, document.getElementById('duelFee').value, document.getElementById('duelTps').value, document.getElementById('duelDep').checked]), [true, '2500, 5000, 15000, 50000, 200000, 500000', '10, 20, 30', '10', '12', true], 'the Tap Duel card shows the stakes, lengths, fee and limits in force');
    await p.fill('#duelStakes', '2500, abc'); await p.click('#saveDuel'); await sleep(500);
    eq((await J('GET', '/admin/tapduel', null, null, true)).j.stakes.length, 6, 'a bad stake list is refused and nothing is saved');
    await p.fill('#duelStakes', '1000, 3000, 9000'); await p.fill('#duelSeconds', '15, 45'); await p.fill('#duelFee', '5'); await p.fill('#duelTps', '10'); await p.uncheck('#duelDep'); await p.click('#saveDuel'); await sleep(900);
    const d = (await J('GET', '/admin/tapduel', null, null, true)).j;
    eq([d.stakes, d.seconds, d.feePct, d.maxTps, d.needsDeposit, d.enabled], [[1000, 3000, 9000], [15, 45], 5, 10, false, true], 'the owner\'s changes are saved');
    await p.uncheck('#duelOn'); await p.click('#saveDuel'); await sleep(700);
    eq((await J('GET', '/admin/tapduel', null, null, true)).j.enabled, false, 'and the switch turns Tap Duel off');
    await p.screenshot({ path: '/tmp/pc_duel_admin.png', fullPage: false });
    eq(natives, [], 'the admin never shows a browser pop-up (confirm, prompt or alert)');
    ok(!errs.length, 'no script errors' + (errs[0] || ''));
  } finally { try { child.kill('SIGKILL'); } catch (_) {} await browser.close(); front.close(); }
  console.log('\n' + (fail ? 'FAIL' : 'PASS') + ': Tap Duel in the admin panel (' + pass + ' ok)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); try { child.kill('SIGKILL'); } catch (_) {} process.exit(1); });
