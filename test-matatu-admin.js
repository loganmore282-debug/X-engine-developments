'use strict';
// MATATU admin panel in a real browser against the real server: the Games tab (live games with both phones and a Void button, the settings, finished games with their record),
// then the pages that stayed from Tap Duel (Users has no boost, the Dashboard says games).   node test-matatu-admin.js [pictures-folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-adm-')), BACK = 5700 + Math.floor(Math.random() * 40), FRONT = BACK + 50, KEY = 'mtadm-admin-key-123456789', SHOTS = process.argv[2];
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const base = 'http://127.0.0.1:' + BACK; let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const sleep = ms => new Promise(r => setTimeout(r, ms)); let out = '';
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(BACK), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1' }) });
child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const J = async (m, p, b, tok, adm) => { const r = await fetch(base + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
const front = http.createServer((req, res) => {
  if (req.url.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: BACK, path: req.url.slice(5), method: req.method, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + BACK }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = req.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html';
  fs.readFile(path.join(__dirname, f.startsWith('/admin/') ? '' : 'user', path.normalize(f).replace(/^(\.\.[\/\\])+/, '')), (e, buf) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(buf); });
});
(async () => {
  for (let i = 0; i < 100; i++) { try { const h = await fetch(base + '/health'); if (h.ok && (await h.json()).db === true) break; } catch (_) {} await sleep(250); }
  await new Promise(r => front.listen(FRONT, '127.0.0.1', r));
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    await J('POST', '/admin/settings/update', { settings: { requireReferralCode: false } }, null, true);
    const sv = await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2000, 5000, 20000], feePct: 0, needsDeposit: false }, null, true); eq(sv.s, 200, 'the server accepts the settings');
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 50000, note: 'test' }, null, true); return su.j; };
    const A = await mk('+256771000011'), B = await mk('+256772000022');
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 1100 }, serviceWorkers: 'block' });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e.message))); p.on('dialog', d => { errs.push('native dialog: ' + d.message().slice(0, 60)); d.accept(); });
    await p.goto('http://127.0.0.1:' + FRONT + '/admin/index.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#keyInput'); await p.fill('#keyInput', KEY); await p.click('#loginBtn'); await p.waitForSelector('[data-tab="settings"]', { state: 'visible', timeout: 15000 });
    const tabs = await p.locator('.tab').allInnerTexts(); ok(tabs.includes('Games') && !tabs.includes('Duels'), 'the tab is called Games', tabs);
    await p.waitForSelector('#dashFees', { timeout: 10000 }); ok(/House fees \(last 40 games\)/.test(await p.locator('#content').innerText()), 'the Dashboard says games, not duels');
    await p.click('[data-tab="duels"]'); await p.waitForSelector('#saveDuel', { timeout: 10000 });
    const page = await p.locator('#content').innerText();
    ok(/Matatu is on/.test(page) && /Live now/.test(page) && /Latest games/.test(page) && /No game is being played right now/.test(page), 'the Games tab: settings, live now, latest games');
    ok(!/boost|tap|auto-tapper|flagged|per second/i.test(page), 'no boost / tapping / auto-tapper settings left', page.match(/boost|tap\w*|auto-tapper|flagged|per second/i));
    eq(await p.inputValue('#duelStakes'), '2000, 5000, 20000', 'the entry fees are shown'); eq(await p.inputValue('#duelTurn'), '20', 'seconds per turn shown'); eq(await p.inputValue('#duelCut'), '25', 'cut total shown');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'a1-games-settings.png'), fullPage: true });
    // the card rules (new games only): defaults on screen, a change saved from the screen, a bad value refused
    eq([await p.inputValue('#duelHand'), await p.inputValue('#duelVol'), await p.inputValue('#duelLast'), await p.inputValue('#duelTwo'), await p.inputValue('#duelAce'), await p.inputValue('#duelCutMatch')], ['5', '1', 'none', 'silence', 'asked-suit-only', 'no'], 'the card rules show their defaults');
    ok(await p.isChecked('#duelFree') && /Start with an empty table \(the first player plays any card\)/.test(await p.locator('#duelCard').innerText()), 'the Card rules block has the checkbox "Start with an empty table (the first player plays any card)", ticked by default');
    ok(/new games only|NEW games only/i.test(await p.locator('#duelCard').innerText()), 'the page says card rules apply to new games only');
    await p.fill('#duelHand', '7'); await p.fill('#duelVol', '2'); await p.selectOption('#duelLast', 'strict'); await p.selectOption('#duelTwo', 'bounce'); await p.selectOption('#duelAce', 'any'); await p.selectOption('#duelCutMatch', 'yes'); await p.fill('#duelCut', '30'); await p.click('#saveDuel'); await sleep(600);
    { const r2 = (await J('GET', '/admin/tapduel', undefined, null, true)).j.rules; eq([r2.handSize, r2.maxVoluntaryPicks, r2.lastCardRule, r2.twoAnswer, r2.aceUnderAsk, r2.cutNeedsMatch, r2.cutLimit], [7, 2, 'strict', 'bounce', 'any', true, 30], 'Save Matatu stores the card rules'); }
    await p.uncheck('#duelFree'); await p.click('#saveDuel'); await sleep(600); eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.rules.freeOpening, false, 'unticking the box and saving stores freeOpening false');
    await p.click('[data-tab="dashboard"]'); await sleep(300); await p.click('[data-tab="duels"]'); await p.waitForSelector('#saveDuel', { timeout: 10000 });
    ok(!(await p.isChecked('#duelFree')), 'after leaving the tab and coming back the box shows unticked (the saved value)');
    await p.check('#duelFree'); await p.click('#saveDuel'); await sleep(600); eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.rules.freeOpening, true, 'ticking it again and saving stores freeOpening true');
    await p.fill('#duelHand', '9'); await p.click('#saveDuel'); await sleep(500); eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.rules.handSize, 7, 'a hand of 9 cards is refused and nothing changes');
    await p.fill('#duelHand', '5'); await p.fill('#duelVol', '1'); await p.selectOption('#duelLast', 'none'); await p.selectOption('#duelTwo', 'silence'); await p.selectOption('#duelAce', 'asked-suit-only'); await p.selectOption('#duelCutMatch', 'no'); await p.fill('#duelCut', '25'); await p.click('#saveDuel'); await sleep(600);
    eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.rules.handSize, 5, 'and the defaults can be put back');
    // save from the screen: change the turn seconds and the fee, then read them back from the server
    await p.fill('#duelTurn', '30'); await p.fill('#duelFee', '5'); await p.click('#saveDuel'); await sleep(600);
    const back = await J('GET', '/admin/tapduel', undefined, null, true); eq([back.j.rules.turnSecs, back.j.feePct], [30, 5], 'Save Matatu stores the new values');
    await p.fill('#duelTurn', '100'); await p.click('#saveDuel'); await sleep(500); eq((await J('GET', '/admin/tapduel', undefined, null, true)).j.rules.turnSecs, 30, 'a bad value (100 seconds) is refused and nothing changes');
    await p.fill('#duelTurn', '20'); await p.fill('#duelFee', '0'); await p.click('#saveDuel'); await sleep(500);
    // two members are matched: the game shows up live with both phones
    const cfg = (await J('GET', '/duel/config', undefined, A.token)).j;
    const beat = setInterval(() => { J('GET', '/duel/sync', undefined, A.token); J('GET', '/duel/sync', undefined, B.token); }, 250);
    await J('POST', '/duel/join', { tier: 1, v: cfg.v }, A.token); await J('POST', '/duel/join', { tier: 1, v: cfg.v }, B.token); await sleep(1300);
    await p.click('[data-tab="dashboard"]'); await sleep(300); await p.click('[data-tab="duels"]'); await p.waitForSelector('[data-void]', { timeout: 12000 });
    const live = await p.locator('#duelLive').innerText(); ok(/771000011/.test(live) && /772000022/.test(live) && /5,000/.test(live), 'the live game shows both phones and the entry fee', live.slice(0, 200));
    ok(/^1\b|^[1-9]/.test(await p.locator('#duelOnline').innerText()), 'players in the arena counts them');
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'a2-games-live.png'), fullPage: true });
    const wA = (await J('GET', '/account', undefined, A.token)).j.account.walletBalance; eq(wA, 45000, 'the entry fee is held while the game runs');
    clearInterval(beat); await p.click('[data-void]'); await p.waitForSelector('#askYes', { timeout: 5000 }); ok(/Void this game/.test(await p.locator('#askText').innerText()), 'the owner is asked first, in a box on the page'); await p.click('#askYes'); await sleep(900);
    eq([(await J('GET', '/account', undefined, A.token)).j.account.walletBalance, (await J('GET', '/account', undefined, B.token)).j.account.walletBalance], [50000, 50000], 'Void gives both entry fees back');
    await p.waitForSelector('#duelList [data-rec]', { timeout: 10000 }); ok(/Cancelled/.test(await p.locator('#duelList').innerText()), 'the voided game is in Latest games as Cancelled');
    ok(/No game is being played right now/.test(await p.locator('#duelLive').innerText()), 'nothing is live any more');
    await p.click('#duelList [data-rec]'); await p.waitForSelector('#askText', { timeout: 8000 }); const rec = await p.locator('#askText').innerText();
    ok(/Fingerprint: [0-9a-f]{64}/.test(rec) && /Seed: [0-9a-f]{64}/.test(rec) && /matches the fingerprint/.test(rec), 'the record shows the fingerprint, the seed and that they match', rec.slice(0, 300));
    ok(/Rules this game was played under: 5 cards each; empty table at the start \(the first player plays any card\); cut under 25; last card any valid card; a 2 on a 2 cancels the penalty/.test(rec), 'the record states the rules the game was played under', rec.slice(-400));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'a3-game-record.png') });
    await p.click('#askYes'); await sleep(200);
    // the owner switches the opening off: the next game's record says a start card was turned up
    await p.uncheck('#duelFree'); await p.click('#saveDuel'); await sleep(600);
    { const beat2 = setInterval(() => { J('GET', '/duel/sync', undefined, A.token); J('GET', '/duel/sync', undefined, B.token); }, 250), cfg2 = (await J('GET', '/duel/config', undefined, A.token)).j;
      await J('POST', '/duel/join', { tier: 1, v: cfg2.v }, A.token); await J('POST', '/duel/join', { tier: 1, v: cfg2.v }, B.token); await sleep(1300);
      await p.click('[data-tab="dashboard"]'); await sleep(300); await p.click('[data-tab="duels"]'); await p.waitForSelector('[data-void]', { timeout: 12000 }); clearInterval(beat2); await p.click('[data-void]'); await p.waitForSelector('#askYes', { timeout: 5000 }); await p.click('#askYes'); await sleep(900);
      await p.waitForSelector('#duelList [data-rec]', { timeout: 10000 }); await p.click('#duelList [data-rec]'); await p.waitForSelector('#askText', { timeout: 8000 }); const rec2 = await p.locator('#askText').innerText();
      ok(/Rules this game was played under: 5 cards each; a start card is turned up; cut under 25;/.test(rec2), 'a game made with the opening off shows "a start card is turned up" in its record', rec2.slice(-420)); await p.click('#askYes'); await sleep(200); }
    // the pages that stayed
    await p.click('[data-tab="users"]'); await p.waitForSelector('#userRows tr[data-uid]', { timeout: 10000 }); await p.click('#userRows tr[data-uid="' + A.uid + '"]'); await p.waitForSelector('#delBtn', { timeout: 10000 });
    const um = await p.locator('#modalRoot').innerText(); ok(/Games played/.test(um) && !/boost/i.test(um), 'a member\'s page says Games played and has no boost', um.slice(0, 200));
    eq(errs, [], 'no script errors and no browser pop-ups');
    console.log(`all ${n} checks pass`);
  } catch (e) { console.error('FAIL', e.message); console.error(errs.slice(0, 6)); console.error(out.split('\n').slice(-12).join('\n')); process.exitCode = 1; }
  await browser.close(); child.kill(); front.close(); setTimeout(() => process.exit(process.exitCode || 0), 300);
})();
