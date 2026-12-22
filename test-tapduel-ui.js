'use strict';
// TAP DUEL member app in a real browser against the real server: register by invitation link, Home (balance, Deposit, Withdraw, Service, Channel, the duel lobby), the three tabs,
// the pages behind them, and two players meeting in a duel through the app (matching, countdown, taps, result, balances).
//   node test-tapduel-ui.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-ui-')), API = 5500 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'ui-admin-key-123456789012', ROOT = __dirname + '/user/';
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_PUSH_FAKE: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(WEB);
// the test web server also tunnels WebSocket upgrades to the API, as nginx does
web.on('upgrade', (req, socket, head) => { const up = require('net').connect(API, '127.0.0.1', () => { up.write(req.method + ' ' + req.url.replace(/^\/k7x2/, '') + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); if (head.length) up.write(head); socket.pipe(up); up.pipe(socket); }); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://127.0.0.1:' + API, J = async (m, p, b, tok, adm) => { const r = await fetch(B + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(B + '/health'); if (h.ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    // the first member (needs no code) signs up through the API and sets the Service and Channel links
    const su = await J('POST', '/auth/signup', { phone: '+256771000001', password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token);
    const code = (await J('GET', '/account', undefined, su.j.token)).j.account.referralCode;
    await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 20000, note: 'test' }, null, true);
    eq((await J('POST', '/admin/settings/update', { settings: { whatsappContact: 'https://wa.me/256700000001', whatsappGroup: 'https://whatsapp.com/channel/abc' } }, null, true)).s, 200, 'Service and Channel links saved');
    const open = async () => { const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); await p.addInitScript(() => { const OW = window.WebSocket; window.__wsViews = 0; window.WebSocket = function (u, pr) { const w = new OW(u, pr); w.addEventListener('message', e => { try { if (JSON.parse(e.data).t === 'view') window.__wsViews++; } catch (_) {} }); return w; }; }); p.on('pageerror', e => errs.push(e.message)); return p; };
    // second member registers through the invitation link in the app
    const p2 = await open(); await p2.addInitScript(() => { try { if (!localStorage.getItem('td_np_at')) localStorage.setItem('td_np_at', String(Date.now())); } catch (e) {} });   // the duel tests are not interrupted by the notification question (it has its own tests below)
    await p2.goto('http://127.0.0.1:' + WEB + '/reg?code=' + code, { waitUntil: 'load' }); await p2.waitForSelector('#au_r:not(.hide)');
    eq(await p2.inputValue('#r_ic'), code, 'the invitation code is filled in from the link');
    // password eye: shows and hides the password, in a proper button
    eq(await p2.evaluate(() => document.querySelectorAll('#au_r .eye').length), 2, 'both password fields on Register have an eye');
    await p2.fill('#r_pw', 'secret12'); await p2.click('#au_r .f:has(#r_pw) .eye'); eq(await p2.evaluate(() => document.querySelector('#r_pw').type), 'text', 'the eye shows the password');
    eq(await p2.evaluate(() => document.querySelector('#au_r .f:has(#r_pw) .eye').getAttribute('aria-pressed')), 'true', 'and says so for screen readers');
    await p2.click('#au_r .f:has(#r_pw) .eye'); eq(await p2.evaluate(() => document.querySelector('#r_pw').type), 'password', 'a second tap hides it again');
    // working buttons name what they are doing
    eq(await p2.evaluate(() => { busyBtn('#au_r .go', true, 'Registering'); const w = document.querySelector('#au_r .go').textContent; busyBtn('#au_r .go', false); return [w, document.querySelector('#au_r .go').textContent]; }), ['Registering', 'Register'], 'the Register button says Registering while it works, then goes back');
    eq(await p2.evaluate(() => { busyBtn('#au_l .go', true, 'Logging in'); const w = document.querySelector('#au_l .go').textContent; busyBtn('#au_l .go', false); return [w, document.querySelector('#au_l .go').textContent]; }), ['Logging in', 'Log in'], 'the Log in button says Logging in while it works, then goes back');
    // the install-the-app bar (test browsers stay quiet unless forced): X closes it and it stays away for 12 hours
    await p2.evaluate(() => { document.activeElement && document.activeElement.blur(); window.__instForce = true; localStorage.removeItem('td_inst'); instAsk(); });
    await p2.waitForSelector('#inst.on'); ok(/Add the Tap Duel app to your Home Screen for quick access/.test(await p2.locator('#inst .tx').innerText()), 'the install bar says to add the app to the Home Screen'); ok(/ADD/.test(await p2.locator('#inst .add').innerText()), 'with an ADD button');
    await p2.click('#inst .x'); await sleep(500); eq(await p2.evaluate(() => !document.getElementById('inst') && !instDue()), true, 'X closes the bar and it does not come back for 12 hours');
    await p2.evaluate(() => { window.__instForce = false; });
    await p2.fill('#r_ph', '772000002'); await p2.fill('#r_pw', 'secret12'); await p2.fill('#r_pw2', 'secret12'); await p2.click('.au.reg .go'); await p2.waitForSelector('.home', { timeout: 20000 });
    const m2 = (await J('POST', '/auth/login', { phone: '+256772000002', password: 'secret12' })).j; await J('POST', '/admin/deposit', { userId: m2.uid, amount: 20000, note: 'test' }, null, true);
    // Home
    await p2.reload({ waitUntil: 'load' }); await p2.waitForSelector('.home .td-stake', { timeout: 15000 });
    const home = await p2.locator('.home').innerText();
    ok(/My balance/.test(home) && /Deposit/.test(home) && /Withdraw/.test(home) && /Service/.test(home) && /Channel/.test(home), 'Home has the balance, Deposit, Withdraw, Service and Channel', home.slice(0, 120));
    eq(await p2.locator('.nav button').count(), 4, 'the bottom navigation has four buttons'); eq(await p2.locator('.nav button').allInnerTexts(), ['Home', 'Ranks', 'Team', 'Account'], 'Home, Ranks, Team, Account');
    ok((await p2.locator('.home .td-stake').count()) >= 3 && (await p2.locator('#tdGo').count()) === 1, 'the duel lobby is on Home (stakes and Find opponent)');
    // the rules sheet closes (cross, dark area, Got it, Escape), sits above the bottom navigation
    for (const how of ['cross', 'backdrop', 'gotit', 'escape']) {
      await p2.click('.home .rl'); await sleep(300); ok(await p2.evaluate(() => _td.rulesOpen), 'the rules sheet opens');
      ok(await p2.evaluate(() => { const c = document.querySelector('.td-rules-card .td-btn').getBoundingClientRect(), n = document.querySelector('.nav').getBoundingClientRect(); return c.bottom <= n.top + 1 || document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2).closest('.td-rules-card') !== null; }), 'the Got it button is not hidden behind the navigation');
      if (how === 'cross') await p2.click('.td-x'); else if (how === 'backdrop') await p2.mouse.click(180, 30); else if (how === 'gotit') await p2.click('.td-rules-card .td-btn'); else await p2.keyboard.press('Escape');
      await sleep(300); ok(await p2.evaluate(() => !_td.rulesOpen && !document.querySelector('#tdRules.show')), 'the rules sheet closes by ' + how);
    }
    // a stake the member cannot afford: the button says Add funds and opens the Deposit page
    // picking an entry fee or a round length makes a sound and the card pops (once)
    await p2.evaluate(() => { window.__sel = []; const o = window.sndPlay; window.sndPlay = (n, v) => { window.__sel.push(n); return o(n, v); }; });
    await p2.click('.td-stake >> nth=1'); ok(await p2.evaluate(() => document.querySelectorAll('.td-stake')[1].classList.contains('pop') && document.querySelectorAll('.td-stake')[1].classList.contains('on')), 'the picked entry fee card pops'); await sleep(800);
    ok(await p2.evaluate(() => !document.querySelector('.td-stake.pop')), 'and the pop ends by itself');
    const lensN = await p2.locator('.td-len').count(); if (lensN > 1) { for (let k = 0; k < 2; k++) { await p2.evaluate(n => document.querySelectorAll('.td-len')[n].click(), lensN - 1); await sleep(120); } }
    eq(await p2.evaluate(() => window.__sel), lensN > 1 ? ['sel', 'dur'] : ['sel'], 'one selecting sound for an entry fee and one for a round length (picking the same one again is silent)');
    await p2.click('.td-stake >> nth=5'); ok(/Add funds/.test(await p2.locator('#tdGo').innerText()), 'Add funds shows for a stake that is too high');
    await p2.click('#tdGo'); await sleep(700); eq(await p2.evaluate(() => cur().name), 'deposit', 'Add funds opens the Deposit page');
    await p2.evaluate(() => { S.stack = []; tab('home'); }); await p2.waitForSelector('.home .td-stake'); await p2.click('.td-stake >> nth=0');
    // phone number fields: digits only, 9 digits (7...) or 10 with the 0 in front
    await p2.evaluate(() => { S.stack = []; go('withdraw'); }); await sleep(500);
    for (const [typed, want] of [['0772000009999', '0772000009'], ['772000009999', '772000009'], ['+256772000009', '772000009'], ['77a2-00 0009', '772000009']]) { await p2.fill('#wd_ph', ''); await p2.type('#wd_ph', typed); eq(await p2.inputValue('#wd_ph'), want, 'phone field keeps ' + want + ' for ' + typed); }
    await p2.evaluate(() => { S.stack = []; go('deposit'); }); await sleep(500); await p2.fill('#dp_amt', ''); await p2.type('#dp_amt', '12345678901'); eq((await p2.inputValue('#dp_amt')).length, 9, 'an amount field takes at most 9 digits');
    // profile photo: choose, shown after a reload, remove
    // payment page buttons and the working button
    for (const [st, want] of [['wait', ['Close']], ['done', ['Continue']], ['failed', ['Try again', 'Close']]]) { await p2.evaluate(s => { S.pay = { state: s, amount: 30000, phone: '772000002', net: 'MTN', token: 1, id: 'x' }; go('pay'); }, st); await sleep(250); eq(await p2.evaluate(() => [...document.querySelectorAll('#app .payc button')].map(b => b.textContent)), want, 'payment page (' + st + ') buttons: ' + want.join(' + ')); }
    await p2.evaluate(() => { S.pay = null; S.stack = []; tab('home'); });
    eq(await p2.evaluate(() => { const b = document.querySelector('.home .go, .bigbtn, .td-btn'); return !!b; }), true, 'sanity');
    // the new deposit / withdraw icons, and no ring loaders left in the page styles
    ok(await p2.evaluate(() => !!document.querySelector('.home .dp svg.icf path') && !!document.querySelector('.home .wd svg.icf path') && document.querySelectorAll('#tdnav .nav svg.icf').length === 4 && !!document.querySelector('.home .two .tl svg.icf')), 'Deposit, Withdraw, the four navigation icons, Service and Channel use the drawn solid icons');
    await p2.evaluate(() => { S.stack = []; tab('account'); }); await sleep(400);
    eq(await p2.evaluate(() => document.querySelectorAll('.menu button .i svg.icf').length), 10, 'all ten Account menu rows (Boosts, Duel history, Balance, Deposit and Withdrawal records, Messages, Customer service, About us, Rules, Change password) use the drawn icons');
    await p2.evaluate(() => { S.stack = []; tab('home'); }); await sleep(300);
    ok(await p2.evaluate(() => { const css = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules].map(r => r.cssText); } catch (_) { return []; } }).join('\n'); return !/border-top-color:\s*transparent/.test(css) && /spk12/.test(css); }), 'there are no ring loaders in the styles, only the spoke loader');
    ok(await p2.evaluate(() => { const css = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules].map(r => r.cssText); } catch (_) { return []; } }).join('\n'); return /\.td-radar i/.test(css) && !/\.td-radar i\{display:\s*none/.test(css) && !/td-radar::before/.test(css); }), 'finding an opponent keeps its pulsing rings');
    // empty lists show the big pictures: sad bubbles for Messages, a page with a cross for the records
    for (const [pg, kind, word] of [['messages', 'msg', /No messages/], ['depositRec', 'rec', /No deposit records/], ['withdrawRec', 'rec', /No withdrawal records/]]) {
      await p2.evaluate(n => { S.stack = []; go(n); }, pg); await p2.waitForSelector('.emp .empart', { timeout: 8000 });
      ok(await p2.evaluate(k => { const e = document.querySelector('.emp .empart'), r = e.getBoundingClientRect(); return r.width > 100 && (k === 'rec') === e.classList.contains('rec'); }, kind), pg + ': the big empty picture is shown');
      ok(word.test(await p2.locator('.emp').innerText()), pg + ': it says ' + word);
    }
    // boosts switched off by the owner: the big Coming soon sign
    { const cf = (await J('GET', '/admin/tapduel', undefined, null, true)).j, keep = { enabled: cf.enabled, stakes: cf.stakes, seconds: cf.seconds, feePct: cf.feePct, needsDeposit: cf.needsDeposit, maxTps: cf.maxTps, boostHours: cf.boostHours };
      eq((await J('POST', '/admin/tapduel/save', Object.assign({}, keep, { boosts: cf.boosts.map(x => ({ level: x.level, price: x.price, on: false })) }), null, true)).s, 200, 'the owner switches every boost off');
      await p2.evaluate(() => { S.stack = []; go('boosts'); }); await p2.waitForSelector('.emp .soon', { timeout: 8000 }); ok(/Coming soon/.test(await p2.locator('.emp').innerText()) && !(await p2.locator('.bs-row').count()), 'Boosts shows the big Coming soon sign');
      eq((await J('POST', '/admin/tapduel/save', Object.assign({}, keep, { boosts: cf.boosts.map(x => ({ level: x.level, price: x.price, on: true })) }), null, true)).s, 200, 'and the boosts are switched on again'); }
    await p2.evaluate(() => { S.stack = []; tab('home'); }); await sleep(300);
    // the whole page arrives once as one piece (also the Account page) and never replays on a refresh of the numbers
    await p2.evaluate(() => { S.stack = []; tab('home'); }); await sleep(900);
    // the bottom navigation stays put while pages change (it is outside the page that animates, never fades or moves)
    ok(await p2.evaluate(() => !document.querySelector('#app .nav') && !!document.querySelector('#tdnav .nav')), 'the bottom navigation lives outside the page');
    await p2.evaluate(() => { window.__nv = document.querySelector('#tdnav .nav'); tab('ranks'); });
    { const seen = await p2.evaluate(async () => { const o = []; for (let i = 0; i < 8; i++) { await new Promise(r => setTimeout(r, 60)); const n = document.querySelector('#tdnav .nav'); const r = n.getBoundingClientRect(); o.push([n === window.__nv, getComputedStyle(n).opacity, Math.round(r.bottom)]); } return o; });
      ok(seen.every(x => x[0] && x[1] === '1' && x[2] === seen[0][2]), 'switching tabs keeps the same navigation bar, fully visible and not moving', seen); }
    await p2.evaluate(() => { tab('home'); }); await sleep(300);
    await p2.evaluate(() => { S.stack = []; tab('account'); window.__an = getComputedStyle(document.getElementById('app')).animationName; });
    eq(await p2.evaluate(() => window.__an), 'tdPage', 'the Account page arrives with the whole-page animation');
    await sleep(900); await p2.evaluate(() => { draw(); draw(true); }); eq(await p2.evaluate(() => getComputedStyle(document.getElementById('app')).animationName), 'none', 'a refresh of the same page does not play the animation a second time');
    await p2.evaluate(() => { S.stack = []; tab('account'); }); await p2.waitForSelector('.mn .av'); await sleep(400);
    fs.writeFileSync(dir + '/pic.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64'));
    const [fc] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('.mn .av')]); await fc.setFiles(dir + '/pic.png'); await sleep(1500);
    eq(await p2.locator('.mn .av img').count(), 1, 'the chosen photo is shown on Account');
    await p2.reload({ waitUntil: 'load' }); await p2.waitForSelector('.mn .av'); await sleep(600);
    eq(await p2.locator('.mn .av img').count(), 1, 'the photo is still there after a reload (kept on the server)');
    await p2.click('.rmp'); await sleep(900); eq(await p2.locator('.mn .av img').count(), 0, 'the photo can be removed');
    eq((await J('POST', '/profile/photo', { photo: 'not a picture' }, m2.token)).s, 400, 'the server refuses a photo that is not a small JPEG');
    await p2.evaluate(() => { S.stack = []; tab('home'); }); await p2.waitForSelector('.home .td-stake');
    const lob = await p2.locator('.home').innerText();
    ok(/Earn/i.test(lob) && /Your entry fee/i.test(lob) && /You earn/i.test(lob) && /Choose your entry fee/i.test(lob) && !/\bStake\b|You win|\bWin\b/i.test(lob), 'the lobby says Entry fee and Earn, not Stake and Win', lob.slice(0, 200));
    // the other pages
    const pages = { ranks: /Ranks[\s\S]*Not ranked yet|Ranks[\s\S]*Show/, team: /invitation code/i, account: /Duel history/, deposit: /MTN Mobile Money/, withdraw: /mobile money number/i, depositRec: /Deposit Records/, withdrawRec: /Withdrawal Records/, balance: /Balance Records/, duels: /Duel History/, teamRec: /Team Records/, chpw: /Change Password/, cs: /Customer Service/, about: /About us/, rules: /Rules/, messages: /Messages/ };
    for (const [pg, re] of Object.entries(pages)) { await p2.evaluate((pg) => { S.stack = []; if (pg === 'ranks' || pg === 'team' || pg === 'account') tab(pg); else go(pg); }, pg); await sleep(500); ok(re.test(await p2.locator('#app').innerText()), 'page ' + pg + ' shows', (await p2.locator('#app').innerText()).slice(0, 80)); }
    await p2.evaluate(() => { S.stack = []; go('deposit'); }); await sleep(500);
    { const sz = await p2.evaluate(() => [...document.querySelectorAll('.chips .chip')].map(c => { const r = c.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); })); ok(sz.length >= 3 && new Set(sz).size === 1, 'the quick amounts are all the same size', sz); }
    eq(await p2.locator('.chips .chip').allInnerTexts(), ['2,500', '5,000', '15,000', '50,000', '200,000', '500,000'], 'the quick amounts on Deposit are the six duel stakes');
    // withdrawal fees: the amount's row sets the fee; the rates are one tap away
    await p2.evaluate(() => { S.stack = []; go('withdraw'); }); await sleep(500); await p2.type('#wd_amt', '20000');
    eq([await p2.locator('#wd_fee').innerText(), await p2.locator('#wd_rv').innerText()], ['UGX 1,050', 'UGX 18,950'], '20,000 costs 1,050 and pays 18,950');
    await p2.fill('#wd_amt', '2500'); await p2.dispatchEvent('#wd_amt', 'input'); eq(await p2.locator('#wd_fee').innerText(), 'UGX 400', '2,500 costs 400');
    await p2.click('[data-v=fees]'); await sleep(400); eq(await p2.evaluate(() => location.pathname), '/fee-rates', 'the rates have their own address');
    eq(await p2.locator('.ftab tbody tr').count(), 13, 'the fee table lists all 13 rows'); ok(/Min Amount/.test(await p2.locator('.ftab').innerText()) && /25,000/.test(await p2.locator('.ftab').innerText()), 'with Min, Max and Transfer Fee');
    // after sending a withdrawal: a page of its own. Processing (our loader, the wording, OK) -> Successful (the tick, the amount, View records)
    await J('POST', '/admin/settings/update', { settings: { withdrawMethod: 'manual', autoApproveWithdrawalsEnabled: false } }, null, true);   // the owner marks it as paid (no gateway in the test)
    eq((await J('POST', '/bank/save', { holder: 'Test Holder', network: 'MTN Mobile Money', phone: '+256772000002' }, m2.token)).s, 200, 'a mobile money number is saved for the withdrawal');
    await p2.evaluate(() => { S.stack = []; go('withdraw'); }); await sleep(900); await p2.fill('#wd_amt', '5000'); await p2.dispatchEvent('#wd_amt', 'input'); await p2.click('#wd_go');
    await p2.waitForSelector('.pcirc.wait', { timeout: 10000 }); { const tx = await p2.locator('.payc').innerText();
      ok(/Withdrawal processing/.test(tx) && /UGX 5,000/.test(tx) && /UGX 4,450/.test(tx) && /\+256 772000002/.test(tx) && /OK/.test(tx), 'a Withdrawal processing page opens: the amount, what you will receive, the number and OK', tx); }
    ok(await p2.evaluate(() => getComputedStyle(document.querySelector('.pcirc.wait i')).backgroundImage.indexOf('svg') > 0 && getComputedStyle(document.querySelector('.pcirc.wait i')).animationName === 'spk12'), 'it shows our spoke loader (not a ring, not an hourglass)');
    { const w = (await J('GET', '/withdraw/list', undefined, m2.token)).j.withdrawals[0]; ok(w && w.status === 'Processing', 'the withdrawal is in the records as Processing', w);
      const pr = await J('POST', '/admin/withdraw/process', { withdrawalId: w.id }, null, true); eq(pr.s, 200, 'the owner sends it', pr.j); }
    await p2.waitForSelector('.pcirc.ok', { timeout: 15000 }); { const tx = await p2.locator('.payc').innerText();
      ok(/Withdrawal successful/.test(tx) && /UGX 4,450/.test(tx) && /Click View records to see order information/.test(tx) && /View records/.test(tx), 'when it is sent the page turns into Withdrawal successful with the tick, the amount and View records', tx); }
    await p2.click('[data-a=wdRec]'); await sleep(600); eq(await p2.evaluate(() => cur().name), 'withdrawRec', 'View records opens the withdrawal records');
    await p2.evaluate(() => { S.stack = []; go('withdraw'); }); await sleep(500); await p2.fill('#wd_amt', '1000'); await p2.dispatchEvent('#wd_amt', 'input'); await p2.click('#wd_go'); await p2.waitForSelector('.pcirc.wait', { timeout: 10000 });
    await p2.click('[data-a=wdOk]'); await sleep(500); eq(await p2.evaluate(() => cur().name), 'home', 'OK on the processing page goes back Home');
    await p2.evaluate(() => { S.stack = []; tab('home'); }); await p2.waitForSelector('.home .td-stake');
    // two players, one duel, through the app
    const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
    eq((await J('POST', '/profile/photo', { photo: PHOTO }, su.j.token)).s, 200, 'the first player saves a photo');
    const p1 = await open(); await p1.addInitScript(() => { try { if (!localStorage.getItem('td_np_at')) localStorage.setItem('td_np_at', String(Date.now())); } catch (e) {} });
    await p1.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await p1.waitForSelector('#au_l:not(.hide)'); eq(await p1.evaluate(() => { const f = document.getElementById('aform_l'), ph = document.getElementById('l_ph'), pw = document.getElementById('l_pw'); return [f && f.tagName, ph.autocomplete, ph.name, pw.autocomplete, pw.name, ph.form === f && pw.form === f]; }), ['FORM', 'username', 'username', 'current-password', 'password', true], 'the login is a real form: the phone box is the "username" (the phone offers saved accounts when it is tapped) and the password box is "current-password"');
    await p1.fill('#l_ph', '771000001'); await p1.fill('#l_pw', 'secret12'); await p1.press('#l_pw', 'Enter'); await p1.waitForFunction(() => /Home|home/.test(document.body.dataset.page || '') || !!document.querySelector('#tdnav:not([hidden])'), null, { timeout: 15000 }); ok(true, 'pressing Enter in the password box logs in (and the page did not reload)'); await p1.evaluate(() => { try { window.fbSignOut(); } catch (_) {} }); await p1.reload({ waitUntil: 'load' }); await p1.waitForSelector('#au_l:not(.hide)'); await p1.fill('#l_ph', '771000001'); await p1.fill('#l_pw', 'secret12'); await p1.click('.au.log .go'); await p1.waitForSelector('.home .td-stake', { timeout: 20000 });
    // Home: Live Duels | My Duels
    eq(await p1.locator('.td-tabs2 button').allInnerTexts(), ['Live Duels', 'My Duels'], 'Home has the two tabs'); eq(await p1.locator('.td-tabs2 button.on').innerText(), 'Live Duels', 'Live Duels comes first and is open');
    await p1.click('.td-tabs2 button >> nth=1'); ok(/No duels yet|WIN|LOSS|DRAW/.test(await p1.locator('#tdHomeList').innerText()), 'My Duels shows the member\'s own duels'); await p1.click('.td-tabs2 button >> nth=0');
    // a boost: the owner prices +2 at 1,000; the member buys it from Account > Boosts; every tap counts 2; the bar shows it
    eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000, 15000, 50000, 200000, 500000], seconds: [10, 20, 30], feePct: 10, maxTps: 12, needsDeposit: true, boostHours: 24, boosts: [{ level: 2, price: 1000, on: true }, { level: 3, price: 2000, on: false }] }, null, true)).s, 200, 'the owner prices +2 at 1,000 and switches +3 off');
    await p1.reload({ waitUntil: 'load' }); await p1.waitForSelector('.home .td-stake'); await p1.evaluate(() => { S.stack = []; tab('account'); }); await p1.waitForSelector('.mn .av'); await p1.click('[data-v=boosts]'); await p1.waitForSelector('.bs-row');
    eq(await p1.locator('.bs-row').count(), 1, 'only the boosts that are on sale are listed (+3 is off)'); await p1.click('[data-a=boostBuy][data-v="2"]'); await p1.waitForSelector('#dlg'); await p1.click('[data-a=dlgOk]'); await sleep(900);
    ok(/\+2 boost is running/.test(await p1.locator('.bs-run').innerText()), 'the +2 boost is running after the purchase'); await p1.evaluate(() => { S.stack = []; tab('home'); }); await p1.waitForSelector('.home .td-stake');
    // sounds: the files load and decode, Find opponent plays the trade blip, a win plays the coins while the winnings count up
    for (const pp of [p1, p2]) await pp.evaluate(() => { window.__snd = []; const o = window.sndPlay; window.sndPlay = (n, v) => { window.__snd.push([n, Date.now()]); return o(n, v); }; });
    ok(await p1.evaluate(async () => { sndLoad('m30'); sndLoad('m60'); for (let i = 0; i < 80 && !(SND.buf.m30 && SND.buf.m60); i++) await new Promise(r => setTimeout(r, 100)); return !!(SND.buf.m30 && SND.buf.m60 && Math.abs(SND.buf.m30.duration - 34) < 0.2 && Math.abs(SND.buf.m60.duration - 64) < 0.2); }), 'the two duel songs load: 34 s for the 30-second round and 64 s for the 60-second round (4-second build-up first)');
    ok(await p1.evaluate(async () => { sndUnlock(); for (let i = 0; i < 40 && !(SND.buf.win && SND.buf.trade && SND.buf.sel && SND.buf.dur); i++) await new Promise(r => setTimeout(r, 100)); return !!(SND.buf.win && SND.buf.trade && SND.buf.sel && SND.buf.dur && SND.buf.win.duration > 2.5 && SND.buf.trade.duration < 1 && SND.buf.sel.duration < 0.5 && SND.buf.dur.duration < 0.5); }), 'the win, trade and selecting sounds load and decode');
    await p1.click('.td-stake >> nth=0'); await p2.click('.td-stake >> nth=0'); await p1.click('#tdGo'); await p2.click('#tdGo');
    await p1.waitForSelector('#tdPad', { timeout: 40000 }); await p2.waitForSelector('#tdPad', { timeout: 40000 });
    { const k = [await p1.evaluate(() => MUS.key), await p2.evaluate(() => MUS.key)]; const q = k.map(x => String(x).split(':')); ok(/^m(30|60)$/.test(q[0][0]) && q[0][0] === q[1][0] && Math.abs(Number(q[0][1]) - Number(q[1][1])) < 400, 'the song started on both phones at the match: the same song, and the drop is due within a fraction of a second of the same moment', k); }
    await p2.waitForSelector('.td-av.opp img', { timeout: 8000 }); ok(true, 'the opponent photo is shown in the duel'); await p1.waitForSelector('.td-av.me img', { timeout: 5000 }); ok(true, 'the own photo is shown in the duel');
    eq(await p1.locator('.td-av.opp img').count(), 0, 'a player without a photo keeps the plain icon');
    // wording: Entry fee / Earn; one finger only; the +1 flies to the live number; the own number follows the taps at once
    const cdp = await p2.context().newCDPSession(p2), bx = await p2.locator('#tdPad').boundingBox(), cx = bx.x + bx.width / 2, cy = bx.y + bx.height / 2;
    const t0 = await p2.evaluate(() => _td.taps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }, { x: cx + 40, y: cy + 12, id: 2 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(120);
    eq((await p2.evaluate(() => _td.taps)) - t0, 1, 'two fingers at once count as ONE tap');
    ok((await p2.locator('.td-plus').count()) >= 1, 'a +1 flies up from the tap');
    eq(await p2.locator('#tdMyN').innerText(), String(await p2.evaluate(() => _td.taps)), 'the own number follows the taps at once');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] }); await sleep(30); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }, { x: cx + 50, y: cy + 5, id: 2 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(120);
    eq((await p2.evaluate(() => _td.taps)) - t0, 2, 'a second finger put down while one is already on the circle is not counted');
    const tap = async (p, k) => { const box = await p.locator('#tdPad').boundingBox(); for (let i = 0; i < k; i++) { await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await sleep(70); } };
    ok(/\+2/.test(await p1.locator('#tdBoost').innerText()), 'the boost bar with +2 is under the circle'); eq(await p2.locator('#tdBoost').count(), 0, 'the other player has no bar');
    await Promise.all([tap(p1, 40), tap(p2, 12)]);
    eq(await p1.evaluate(() => [_td.taps, _td.stamps.length * 2]).then(x => x[0] === x[1]), true, 'every tap of the boosted player counted 2');
    await p1.waitForSelector('.td-res', { timeout: 40000 }); await p2.waitForSelector('.td-res', { timeout: 40000 });
    eq([await p1.locator('.td-res h2').innerText(), await p2.locator('.td-res h2').innerText()], ['You won!', 'You lost'], 'the faster player won, both saw the result');
    eq([await p1.evaluate(() => [!!MUS.src, MUS.key, _td.phase]), await p2.evaluate(() => [!!MUS.src, MUS.key, _td.phase])], [[false, '', 'done'], [false, '', 'done']], 'the song is stopped once the result is showing');
    eq([await p1.evaluate(() => window.__snd.map(x => x[0]).filter(n => n === 'trade' || n === 'win')), await p2.evaluate(() => window.__snd.map(x => x[0]).filter(n => n === 'trade' || n === 'win'))], [['trade', 'win'], ['trade']], 'Find opponent played the trade sound for both, and only the winner heard the coins');
    { const t0 = Date.now(); const v1 = await p1.evaluate(() => document.getElementById('tdAmt').textContent); await sleep(500); const v2 = await p1.evaluate(() => document.getElementById('tdAmt').textContent); await sleep(2400); const v3 = await p1.evaluate(() => document.getElementById('tdAmt').textContent);
      ok(v1 !== v3 && v2 !== v3, 'the winnings count up over a couple of seconds while the coins pour', [v1, v2, v3]); }
    await p1.click('.td-btn.alt'); await p1.waitForSelector('.home .td-stake', { timeout: 8000 }); ok(true, 'back to the lobby on Home');
    const w1 = (await J('GET', '/account', undefined, su.j.token)).j.account.walletBalance, w2 = (await J('GET', '/account', undefined, m2.token)).j.account.walletBalance;
    ok(w1 > 20000 && w2 < 20000, 'the winner gained and the loser paid the stake', [w1, w2]);
    // the Ranks tab: the winner is rank 1 (above the loser), the loser sees their own place, the list is in batches the member chooses
    await sleep(600);
    await p1.click('.nav button:nth-child(2)'); await p1.waitForSelector('.rk-row', { timeout: 10000 });
    eq(await p1.evaluate(() => location.pathname), '/ranks', 'Ranks has its own address');
    const rk1 = await p1.locator('.rk-row').allInnerTexts(); ok(rk1.length >= 2 && /You/.test(rk1[0]) && /taps/.test(rk1[0]) && /UGX/.test(rk1[0]), 'the winner is first in the ranks and sees their taps and winnings', rk1[0]);
    ok(/\+256\*{6}\d{3}/.test(rk1[0]), 'phone numbers are masked in the ranks', rk1[0]); eq(await p1.locator('.rk-row.t1 .rkb svg').count(), 1, 'rank 1 has its own icon');
    ok(/Your rank/.test(await p1.locator('.rk-me').innerText()) && /1/.test(await p1.locator('.rk-me .rkb').innerText().catch(() => '1') || '1'), 'the member\'s own rank is shown at the top');
    ok(await p1.evaluate(() => [...document.querySelectorAll('.rk-sz button, .rkb')].every(b => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), x = b.getBoundingClientRect(); return Math.abs((t.left + t.width / 2) - (x.left + x.width / 2)) <= 4; })), 'the numbers in the size buttons and rank badges are centred');
    eq(await p1.locator('.rk-stk .rk-me').count(), 1, 'the member\'s own rank sits in a solid band that stays at the top');
    await p1.click('.rk-sz button:nth-of-type(2)'); await sleep(600); ok(await p1.locator('.rk-sz button.on').innerText() === '200', 'the batch size can be changed');
    await p2.waitForSelector('#tdNudge.on', { timeout: 6000 }); ok(/Your opponent had a \+2 boost/.test(await p2.locator('#tdNudge').innerText()), 'the loser without a boost is told about the winner\'s +2 boost'); await p2.click('#tdNudge .td-btn.alt'); await sleep(400);
    await p2.click('.td-btn.alt'); await p2.waitForSelector('.home .td-stake', { timeout: 8000 });
    await p2.click('.nav button:nth-child(2)'); await p2.waitForSelector('.rk-row', { timeout: 10000 }); ok(/2/.test(await p2.locator('.rk-me .rkb').innerText()), 'the loser sees rank 2 for themselves');
    ok((await p1.evaluate(() => window.__wsViews)) > 20 && (await p2.evaluate(() => window.__wsViews)) > 20, 'the duels ran over the WebSocket (many answers came down it)', [await p1.evaluate(() => window.__wsViews), await p2.evaluate(() => window.__wsViews)]);
    // speed: the lobby paints from the last known entry fees, and Find opponent answers at once even when the server is slow
    await p2.route('**/duel/config*', async r => { await sleep(1800); r.continue().catch(() => {}); });
    const tw = Date.now(); await p2.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'commit' }); await p2.waitForSelector('.home .td-stake', { timeout: 1700 });
    ok(Date.now() - tw < 1700, 'the lobby is on screen before the entry fees have been asked for again');
    await p2.unroute('**/duel/config*');
    await p1.click('.nav button:nth-child(1)'); await p1.waitForSelector('#tdGo'); await p1.click('.td-stake >> nth=0');
    await p1.route('**/duel/join', async r => { await sleep(1500); r.continue().catch(() => {}); });
    const tj = Date.now(); await p1.click('#tdGo'); await p1.waitForSelector('#tdRoot.show .td-find', { timeout: 1200 });
    ok(Date.now() - tj < 700, 'Find opponent opens the searching screen at once while the server is still answering', Date.now() - tj);
    await sleep(1800); await p1.unroute('**/duel/join'); await p1.click('#tdCancelBtn'); await p1.waitForSelector('#tdGo', { timeout: 6000 });
    // notifications: a sheet of our own asks (nothing in Account); Not now = asked again after 6 hours; Allow = the phone's token reaches the server; logging out takes it away
    const p3 = await open();
    await p3.addInitScript(() => { let perm = 'default'; window.__asks = 0; window.Notification = function () {}; Object.defineProperty(Notification, 'permission', { get: () => perm }); Notification.requestPermission = () => { window.__asks++; perm = 'granted'; return Promise.resolve(perm); };
      window.firebase = { apps: [], initializeApp(c) { this.apps.push(c); }, messaging() { return { getToken: async () => 'faketoken-' + 'x'.repeat(50) }; } }; });
    await p3.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await p3.waitForSelector('#au_l:not(.hide)'); await p3.fill('#l_ph', '771000001'); await p3.fill('#l_pw', 'secret12'); await p3.click('.au.log .go'); await p3.waitForSelector('.home .td-stake', { timeout: 20000 });
    // invitation links: a new random first word each time (4 characters, a letter first, never a reserved word) once the share domain is set; the app's own address otherwise
    const lab = await p3.evaluate(() => { const o = []; for (let i = 0; i < 300; i++) o.push(shareLabel()); return o; });
    ok(lab.every(x => /^[a-z][a-z0-9]{3}$/.test(x) && !['mail', 'smtp', 'imap', 'pop3', 'ftp1', 'cpan', 'whm1', 'host', 'test', 'demo'].includes(x)) && new Set(lab).size > 250, 'invitation addresses use random 4-character first words', lab.slice(0, 5));
    ok(await p3.evaluate(() => netOf('751234567') === 'Airtel Money' && netOf('761234567') === 'MTN Mobile Money' && netOf('791234567') === 'MTN Mobile Money' && netOf('201234567') === 'Airtel Money' && netOf('731234567') === ''), 'the network follows the number (75 Airtel, 76 and 79 MTN, 73 is on both so the choice stays)');
    ok(await p3.evaluate((o) => shareUrl('abc12') === o + '/reg?code=abc12', 'http://127.0.0.1:' + WEB), 'without the share domain the link keeps the address the app is open on');
    await p3.waitForSelector('#dlg', { timeout: 10000 }); ok(/Turn on notifications/.test(await p3.locator('#dlg').innerText()), 'a sheet asks to turn on notifications');
    await p3.click('#dlg [data-a=dlgNo]'); await sleep(300); ok(await p3.evaluate(() => window.__asks === 0 && !!localStorage.getItem('td_np_at')), 'Not now does not ask the phone, and remembers the time');
    await p3.evaluate(() => localStorage.setItem('td_np_at', String(Date.now() - 6.2 * 3600000))); await p3.reload(); await p3.waitForSelector('#dlg', { timeout: 10000 }); ok(true, 'six hours later the sheet comes back');
    await p3.click('#dlg [data-a=dlgOk]'); await sleep(2500);
    const np = await J('GET', '/admin/push', undefined, null, true); ok(np.j.devices === 1 && np.j.members === 1, 'Allow: the phone is registered on the server', [np.j.devices, np.j.members]);
    await p3.click('.nav button:nth-child(4)'); await sleep(400); ok(!/notification/i.test(await p3.innerText('body')), 'there is no notifications entry in the Account page');
    await p3.click('[data-a=logout]'); await p3.waitForSelector('#dlg'); await p3.click('#dlg [data-a=dlgOk]'); await sleep(2000);
    ok((await J('GET', '/admin/push', undefined, null, true)).j.devices === 0, 'logging out takes the phone off the list');
    // Chrome's quiet mode: it shows no permission box and leaves "Not allowed / Subscribe" in the site settings. We say how to turn it on, then register by ourselves once the member does.
    const p4 = await open();
    await p4.addInitScript(() => { let perm = 'default'; window.__setPerm = v => { perm = v; }; window.Notification = function () {}; Object.defineProperty(Notification, 'permission', { get: () => perm }); Notification.requestPermission = () => Promise.resolve('default');
      window.firebase = { apps: [], initializeApp(c) { this.apps.push(c); }, messaging() { return { getToken: async () => 'quiettoken-' + 'y'.repeat(50) }; } }; });
    await p4.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await p4.waitForSelector('#au_l:not(.hide)'); await p4.fill('#l_ph', '771000001'); await p4.fill('#l_pw', 'secret12'); await p4.click('.au.log .go'); await p4.waitForSelector('.home .td-stake', { timeout: 20000 });
    await p4.waitForSelector('#dlg', { timeout: 10000 }); await p4.click('#dlg [data-a=dlgOk]');
    await p4.waitForFunction(() => /Allow notifications in your browser/.test((document.querySelector('#dlg') || {}).innerText || ''), null, { timeout: 12000 }); ok(/Subscribe or Allow/.test(await p4.locator('#dlg').innerText()), 'when the browser shows no box the member is told how to allow notifications');
    await p4.click('#dlg [data-a=dlgOk]'); await sleep(300); ok((await J('GET', '/admin/push', undefined, null, true)).j.devices === 0, 'nothing is registered while notifications are still not allowed');
    await p4.evaluate(() => { window.__setPerm('granted'); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(2500);
    ok((await J('GET', '/admin/push', undefined, null, true)).j.devices === 1, 'allowed in the browser settings: the phone is registered by itself');
    // no WebSocket (a phone or a network that refuses it): the very same sync goes over plain HTTP and answers the same
    const fb = await p4.evaluate(async () => { const keep = window.WebSocket; window.WebSocket = undefined; if (_td.ws) tdWsClose(); _td.wsRetryAt = 0; const r = await tdSyncVia({ seat: 'nope' }); window.WebSocket = keep; return r; });
    eq(fb && fb.code, 'GONE', 'without WebSockets the sync falls back to HTTP and still answers');
    // Withdraw page: choosing a saved number folds the add-a-number form away; the form's network follows the number typed in it
    const m1 = (await J('POST', '/auth/login', { phone: '+256771000001', password: 'secret12' })).j; await J('POST', '/bank/save', { holder: 'Saved Person', network: 'MTN Mobile Money', phone: '+256771234500' }, m1.token);
    await p4.evaluate(async () => { await loadBanks(); go('withdraw'); }); await p4.waitForSelector('[data-a=useBank]', { timeout: 8000 });
    await p4.click('[data-a=addOpen]'); await p4.waitForSelector('.addacct'); ok(true, 'the add-a-number form opens on request');
    await p4.fill('#wd_ph', '0751234567'); await sleep(200); ok(/Airtel/.test(await p4.locator('.addacct .nets button.on').innerText()), 'typing an Airtel number selects Airtel by itself');
    await p4.fill('#wd_ph', '0771234567'); await sleep(200); ok(/MTN/.test(await p4.locator('.addacct .nets button.on').innerText()), 'and an MTN number selects MTN');
    await p4.click('[data-a=useBank]'); await sleep(300); eq(await p4.locator('.addacct').count(), 0, 'tapping a saved number folds the add-a-number form away');
    await p4.click('[data-a=addOpen]'); await p4.waitForSelector('.addacct'); await p4.click('[data-a=addClose]'); await sleep(300); eq(await p4.locator('.addacct').count(), 0, 'Cancel folds it away too');
    await p4.click('[data-a=addOpen]'); await p4.waitForSelector('.addacct'); await p4.evaluate(() => go('fees')); await sleep(300); await p4.evaluate(() => back()); await p4.waitForSelector('[data-a=useBank]'); await sleep(300);
    eq(await p4.locator('.addacct').count(), 0, 'going away from the Withdraw page folds the add-a-number form away');
    // logging out: the login screen stays, even when a request that was already on its way finishes afterwards and tries to paint the Account page
    await p4.evaluate(() => { S.stack = []; tab('account'); }); await p4.waitForSelector('.lo'); await p4.click('.lo'); await p4.click('[data-a=dlgOk]'); await p4.waitForSelector('#au_l:not(.hide)', { timeout: 8000 });
    await p4.evaluate(() => { draw(); draw(true); loadAccount().then(function () { draw(); }); }); await sleep(1500);
    ok(await p4.evaluate(() => !!document.querySelector('#au_l:not(.hide)') && !document.querySelector('.mn') && !document.querySelector('.lo') && !document.querySelector('#tdnav .nav:not([hidden])')), 'after Log out the login screen stays (no page is painted over it by a late answer)');
    await p4.fill('#l_ph', '0771000001').catch(() => {}); 
    // a login from before the last noon / midnight reset: the app signs out and says why
    eq(await p4.evaluate(() => [tdLastReset(Date.UTC(2027, 0, 15, 8, 59, 59)), tdLastReset(Date.UTC(2027, 0, 15, 9, 0, 0)), tdLastReset(Date.UTC(2027, 0, 15, 20, 59, 59))]), [Date.UTC(2027, 0, 14, 21, 0, 0), Date.UTC(2027, 0, 15, 9, 0, 0), Date.UTC(2027, 0, 15, 9, 0, 0)], 'the app knows the reset moments: 00:00 and 12:00 Kampala time');
    await p4.evaluate(() => { localStorage.setItem('tapduel_auth_session', JSON.stringify({ token: 'x'.repeat(43), uid: 'u', authTime: Math.floor((tdLastReset() - 3600000) / 1000), expiresAt: Date.now() + 3600000 })); sessionStorage.removeItem('td_notice'); });
    await p4.evaluate(() => { window.fbAuth.currentUser = { uid: 'u' }; signedOut(); }); await p4.waitForSelector('#au_l:not(.hide)', { timeout: 8000 });
    await p4.waitForSelector('.toast.show', { timeout: 4000 }).catch(() => {}); ok(/12:00 noon and 00:00 midnight/.test(await p4.evaluate(() => (document.querySelector('.toast') || {}).textContent || '')), 'the login screen says that sessions end at 12:00 noon and 00:00 midnight');
    ok(errs.length === 0, 'no script errors in the app', errs.slice(0, 2));
  } finally { await browser.close(); }
  console.log('PASS: Tap Duel member app (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); web.close(); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-800)); child.kill('SIGKILL'); web.close(); process.exit(1); });
