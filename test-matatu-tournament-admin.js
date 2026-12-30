'use strict';
// MATATU LEAGUE: the owner's Tournaments tab in a real browser against the real server.
//   1. the tab is there, with the ten tournaments, their pool / champion / house amounts worked out, the 75 / 25 split, the timings
//   2. the champion's share changes the amounts and the house fee on the page at once
//   3. edit a name and a fee, add one, remove one, save: the members' list follows (the same link id for the one that was renamed)
//   4. bad input is refused in plain words and nothing is saved (empty name, same name twice, fee under UGX 500)
//   5. a tournament with a player in it is listed as running with the fee held; Cancel and refund asks first and gives the fee back
//   6. tournaments off: members cannot join; "Put back the original ten" restores the list
//   node test-matatu-tournament-admin.js [pictures-folder]      (needs Playwright: export NODE_PATH=$(npm root -g))
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-tadm-')), BACK = 5800 + Math.floor(Math.random() * 40), FRONT = BACK + 50, KEY = 'mttadm-admin-key-123456789', SHOTS = process.argv[2];
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const base = 'http://127.0.0.1:' + BACK; let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms)); let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(BACK), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.end()); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, f.startsWith('/admin/') ? '' : 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
    await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false }, null, true);
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 900000, note: 'test' }, null, true); return su.j; };
    const A = await mk('+256771000031');
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 1300 }, serviceWorkers: 'block' });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e.message))); p.on('dialog', d => { errs.push('native dialog: ' + d.message().slice(0, 60)); d.accept(); });
    await p.goto('http://127.0.0.1:' + FRONT + '/admin/index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#keyInput'); await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await p.waitForSelector('[data-tab="settings"]', { state: 'visible', timeout: 15000 });
    const shot = async name => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); };
    const toastTxt = async () => { await sleep(250); return (await p.locator('#toast, .toast').last().innerText().catch(() => '')).trim(); };
    const cell = (i, cls) => p.locator('.tn-row').nth(i).locator(cls).innerText().then(t => t.trim());
    const val = (i, cls) => p.locator('.tn-row').nth(i).locator(cls).inputValue();

    // ===== 1: the tab =====
    ok((await p.locator('.tab').allInnerTexts()).includes('Tournaments'), 'there is a Tournaments tab');
    await p.click('[data-tab="tournaments"]'); await p.waitForSelector('#saveTour', { timeout: 10000 });
    eq(await p.locator('.tn-row').count(), 10, 'ten tournaments are listed');
    eq(await p.locator('.tn-row .tn-name').evaluateAll(l => l.map(x => x.value)), ['Rookie', 'Starter', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Champion', 'Legend'], 'in the owner\'s order');
    eq(await p.locator('.tn-row .tn-fee').evaluateAll(l => l.map(x => x.value)), ['1000', '2000', '3000', '5000', '10000', '20000', '30000', '50000', '100000', '200000'], 'the owner\'s joining fees');
    eq(await p.locator('.tn-row .tn-cap').evaluateAll(l => l.map(x => x.value)), ['4', '8', '16', '32', '64', '128', '256', '512', '1024', '2048'], 'the owner\'s player numbers');
    eq([await cell(0, '.tn-pool'), await cell(0, '.tn-champ'), await cell(0, '.tn-house')], ['UGX 4,000', 'UGX 3,000', 'UGX 1,000'], 'Rookie: pool, champion 75%, house 25%');
    eq([await cell(9, '.tn-pool'), await cell(9, '.tn-champ'), await cell(9, '.tn-house')], ['UGX 409,600,000', 'UGX 307,200,000', 'UGX 102,400,000'], 'Legend: pool, champion 75%, house 25%');
    eq([await p.inputValue('#tourPct'), await p.locator('#tourHousePct').innerText()], ['75', '25'], 'champion 75%, house 25%');
    eq([await p.inputValue('#tourDelay'), await p.inputValue('#tourPlay'), await p.inputValue('#tourBreak')], ['180', '600', '45'], 'the timings');
    ok(await p.locator('#tourOn').isChecked(), 'tournaments are on');
    ok(/Running and open now/.test(await p.locator('#content').innerText()) && (await p.locator('#tourLive tbody tr').count()) === 10, 'ten tournaments are open for players', await p.locator('#tourLive').innerText());
    eq(await p.locator('[data-tcancel]').count(), 0, 'nobody has joined yet, so no tournament has a Cancel and refund button');
    await shot('ta1-tab');

    // ===== 2: the champion's share =====
    await p.fill('#tourPct', '80');
    eq([await cell(0, '.tn-champ'), await cell(0, '.tn-house'), await p.locator('#tourHousePct').innerText()], ['UGX 3,200', 'UGX 800', '20'], 'at 80%: the amounts and the house fee follow at once');
    // a share that does not divide the pool into whole shillings: the champion gets the whole shillings, the house the rest (the same as the server pays)
    await p.fill('#tourPct', '66'); await p.fill('.tn-row >> nth=0 >> .tn-fee', '1001');
    eq([await cell(0, '.tn-pool'), await cell(0, '.tn-champ'), await cell(0, '.tn-house')], ['UGX 4,004', 'UGX 2,642', 'UGX 1,362'], 'at 66% of UGX 4,004: UGX 2,642 (the shilling below), house UGX 1,362');
    await p.fill('#tourPct', '75');
    await p.fill('.tn-row >> nth=0 >> .tn-fee', '1500');
    eq([await cell(0, '.tn-pool'), await cell(0, '.tn-champ')], ['UGX 6,000', 'UGX 4,500'], 'a new fee updates its row');
    await p.fill('.tn-row >> nth=0 >> .tn-fee', '1000');

    // ===== 3: edit, add, remove, save =====
    await p.fill('.tn-row >> nth=0 >> .tn-name', 'Rookie Cup'); await p.fill('.tn-row >> nth=0 >> .tn-fee', '1200');
    await p.click('#tourAdd'); eq(await p.locator('.tn-row').count(), 11, 'a row was added');
    await p.fill('.tn-row >> nth=10 >> .tn-name', 'Quick Cup'); await p.fill('.tn-row >> nth=10 >> .tn-fee', '1500'); await p.selectOption('.tn-row >> nth=10 >> .tn-cap', '8');
    eq([await cell(10, '.tn-pool'), await cell(10, '.tn-champ'), await cell(10, '.tn-house')], ['UGX 12,000', 'UGX 9,000', 'UGX 3,000'], 'the new row works out its amounts');
    await p.locator('.tn-row').nth(6).locator('.tn-on').uncheck();   // Diamond is switched off
    await p.locator('.tn-row').nth(9).locator('.tn-del').click();   // Legend goes
    eq(await p.locator('.tn-row').count(), 10, 'a row was removed');
    await p.fill('#tourDelay', '30'); await p.fill('#tourPlay', '90'); await p.fill('#tourBreak', '10');
    await p.click('#saveTour'); await sleep(900);
    const list = await J('GET', '/tour/list', undefined, A.token);
    eq(list.j.tournaments.map(t => t.name), ['Rookie Cup', 'Starter', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Master', 'Champion', 'Quick Cup'], 'the members\' list follows the owner\'s list (Diamond is switched off, Legend is gone, Quick Cup is new)');
    const rc = list.j.tournaments[0], qc = list.j.tournaments[8];
    eq([rc.typeId, rc.fee, rc.cap, rc.prize], ['rookie', 1200, 4, 3600], 'the renamed one keeps its link id (rookie), and has the new fee and prize');
    eq([qc.typeId, qc.fee, qc.cap, qc.prize], ['quickcup', 1500, 8, 9000], 'the new one: id from its name, 8 players, prize 75% of UGX 12,000');
    ok(!list.j.tournaments.some(t => t.name === 'Legend' || t.name === 'Diamond'), 'Legend is gone and Diamond (switched off) is not offered');
    await p.click('[data-tab="dashboard"]'); await sleep(300); await p.click('[data-tab="tournaments"]'); await p.waitForSelector('#saveTour');
    eq([await p.inputValue('#tourDelay'), await p.inputValue('#tourPlay'), await p.inputValue('#tourBreak')], ['30', '90', '10'], 'the timings were saved');
    eq(await val(0, '.tn-name'), 'Rookie Cup', 'and the list is shown again as saved');
    ok(!(await p.locator('.tn-row').nth(6).locator('.tn-on').isChecked()), 'Diamond is still switched off after the page is opened again');
    ok((await p.locator('.tn-row').nth(5).locator('.tn-on').isChecked()), 'and Platinum is still on');
    await shot('ta3-saved');

    // ===== 4: bad input is refused =====
    const before = JSON.stringify((await J('GET', '/admin/tournaments', undefined, null, true)).j.types);
    await p.fill('.tn-row >> nth=1 >> .tn-name', ''); await p.click('#saveTour'); await sleep(300);
    ok(/name of 2 to 24/.test(await toastTxt()), 'an empty name is refused in words', await toastTxt());
    await p.fill('.tn-row >> nth=1 >> .tn-name', 'rookie cup'); await p.click('#saveTour'); await sleep(300);
    ok(/same name/.test(await toastTxt()), 'the same name twice is refused', await toastTxt());
    await p.fill('.tn-row >> nth=1 >> .tn-name', 'Starter'); await p.fill('.tn-row >> nth=1 >> .tn-fee', '100'); await p.click('#saveTour'); await sleep(300);
    ok(/UGX 500 or more/.test(await toastTxt()), 'a fee under UGX 500 is refused', await toastTxt());
    await p.fill('.tn-row >> nth=1 >> .tn-fee', '2000'); await p.fill('#tourPct', '30'); await p.click('#saveTour'); await sleep(500);
    ok(/50 to 100/.test(await toastTxt()), 'a champion share under 50% is refused by the server', await toastTxt());
    eq(JSON.stringify((await J('GET', '/admin/tournaments', undefined, null, true)).j.types), before, 'nothing was saved by any of them');
    await p.fill('#tourPct', '75');

    // ===== 5: a player joins; the owner sees it and cancels with a refund =====
    const lst = await J('GET', '/tour/list', undefined, A.token), rookie = lst.j.tournaments[0];
    const bal0 = (await J('GET', '/account', undefined, A.token)).j.account.walletBalance;
    eq((await J('POST', '/tour/join', { id: rookie.id }, A.token)).s, 200, 'a member joins Rookie Cup');
    await p.click('[data-tab="dashboard"]'); await sleep(300); await p.click('[data-tab="tournaments"]'); await p.waitForSelector('[data-tcancel]', { timeout: 10000 });
    const row = await p.locator('#tourLive tbody tr').filter({ hasText: 'Rookie Cup' }).first().innerText();
    ok(/1 \/ 4/.test(row) && /UGX 1,200/.test(row), 'the live list shows 1 / 4 and the fee held', row);
    ok(/UGX 1,200/.test(await p.locator('#tourHeld').innerText()) && (await p.locator('#tourPlayers').innerText()) === '1', 'the cards say 1 player and UGX 1,200 held', await p.locator('#tourHeld').innerText());
    await p.locator('#tourLive tbody tr').filter({ hasText: 'Rookie Cup' }).locator('[data-tcancel]').click();
    await p.waitForSelector('#askYes', { timeout: 5000 });
    ok(/Cancel the Rookie Cup tournament/.test(await p.locator('#askText').innerText()) && /1 player gets the joining fee back/.test(await p.locator('#askText').innerText()), 'the owner is asked first', await p.locator('#askText').innerText());
    await p.click('#askYes'); await sleep(1200);
    eq((await J('GET', '/account', undefined, A.token)).j.account.walletBalance, bal0, 'the joining fee is back in the member\'s wallet');
    const adm = await J('GET', '/admin/tournaments', undefined, null, true);
    ok(adm.j.past.some(x => x.name === 'Rookie Cup' && x.status === 'cancelled'), 'it is in the finished list as cancelled');
    ok(adm.j.live.filter(x => x.typeId === 'rookie' && x.status === 'open' && x.joined === 0).length === 1, 'a new empty Rookie Cup opened to replace it');
    await shot('ta5-after-cancel');

    // ===== 6: off, and the original ten back =====
    await p.click('[data-tab="dashboard"]'); await sleep(300); await p.click('[data-tab="tournaments"]'); await p.waitForSelector('#saveTour');
    await p.uncheck('#tourOn'); await p.click('#saveTour'); await sleep(900);
    const off = await J('GET', '/tour/list', undefined, A.token); eq(off.j.enabled, false, 'switched off: the members\' list says so');
    const refused = await J('POST', '/tour/join', { id: (adm.j.live.find(x => x.typeId === 'starter') || {}).id }, A.token); ok(refused.s !== 200, 'and nobody can join', refused);
    await p.click('[data-tab="dashboard"]'); await sleep(300); await p.click('[data-tab="tournaments"]'); await p.waitForSelector('#tourReset');
    ok(!(await p.locator('#tourOn').isChecked()), 'the page shows it is off');
    await p.check('#tourOn'); await p.click('#tourReset'); await p.waitForSelector('#askYes'); await p.click('#askYes'); await sleep(300);
    eq(await p.locator('.tn-row .tn-name').evaluateAll(l => l.map(x => x.value)), ['Rookie', 'Starter', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Champion', 'Legend'], 'the original ten are back in the list');
    await p.click('#saveTour'); await sleep(900);
    const back = await J('GET', '/tour/list', undefined, A.token); eq([back.j.enabled, back.j.tournaments.length, back.j.tournaments[0].fee], [true, 10, 1000], 'saved: on again, ten tournaments, Rookie UGX 1,000');
    // ===== a member of staff (not the owner) =====
    { const mkst = await J('POST', '/admin/admins/create', { username: 'helper1', password: 'staffpass123' }, null, true); eq(mkst.s, 200, 'a staff login was made', mkst.j);
      const lg = await J('POST', '/admin/login', { username: 'helper1', password: 'staffpass123' }); eq(lg.s, 200, 'staff can sign in', lg.j);
      for (const [m, path, body] of [['GET', '/admin/tournaments'], ['POST', '/admin/tournaments/save', { enabled: false, types: [] }], ['POST', '/admin/tournaments/cancel', { id: 'x' }]]) { const x = await J(m, path, body, lg.j.token); eq(x.s, 401, 'staff cannot use ' + path); }
      const p2 = await (await browser.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' })).newPage(); p2.on('pageerror', e => errs.push(String(e.message)));
      await p2.goto('http://127.0.0.1:' + FRONT + '/admin/index.html', { waitUntil: 'domcontentloaded' });
      await p2.waitForSelector('#userInput'); await p2.fill('#userInput', 'helper1'); await p2.fill('#keyInput', 'staffpass123'); await p2.click('#loginBtn'); await p2.waitForSelector('[data-tab="users"]', { state: 'visible', timeout: 15000 }).catch(async e => { throw new Error('staff sign-in did not open the panel; the sign-in page says: "' + (await p2.locator('#loginErr').innerText()) + '"; ' + e.message.split('\n')[0]); });
      await sleep(1500);   // long enough for every call the dashboard makes: the first version of this page signed staff out here (401 from the owner-only Matatu totals)
      const tabs = await p2.locator('.tab:visible').allInnerTexts();
      ok(tabs.includes('Users') && tabs.includes('Dashboard'), 'staff are still signed in a moment after signing in, and see their tabs', tabs);
      ok(!tabs.includes('Tournaments') && !tabs.includes('Settings') && !tabs.includes('Games'), 'staff do not see the Tournaments tab (or Settings, or Games)', tabs); }
    ok(errs.length === 0, 'no script errors and no browser pop-ups', errs);
    console.log(`all ${n} checks pass`);
  } catch (e) { console.error('FAIL', e.message); console.error(errs.slice(0, 6)); console.error(out.split('\n').slice(-12).join('\n')); process.exitCode = 1; }
  await browser.close(); child.kill(); front.close(); setTimeout(() => process.exit(process.exitCode || 0), 300);
})();
