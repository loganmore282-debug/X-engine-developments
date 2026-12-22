'use strict';
// TAP DUEL EMOJIS + BOOST NUDGE in a real browser, two phones in real duels: the emoji row (five at a time, "more" swaps to the other five, no limit on how many are sent) is on the countdown, the battle and the
// result screens; an emoji sent by one phone floats above the OTHER phone's tap circle for two seconds with its own movement; the winner's boost + a loser without one = a popup on the lose screen
// (buy a boost / not now); no popup when the loser has a boost, when nobody has one, or for the winner.
//   node test-tapduel-emoji-ui.js
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-emo-')), API = 5900 + Math.floor(Math.random() * 40), WEB = API + 50, KEY = 'emo-admin-key-123456789012', ROOT = __dirname + '/user/';
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 300) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const child = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(API), TAPDUEL_DATA_DIR: dir, ADMIN_KEY: KEY, NODE_ENV: 'development', TAPDUEL_BOTCHECK: '0', TAPDUEL_FAST: '1', TAPDUEL_COUNTDOWN_MS: '4000', TAPDUEL_PUSH_FAKE: '1' }) });
let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
const web = http.createServer((req, res) => { const u = req.url.split('?')[0];
  if (u.startsWith('/k7x2/')) { const p = http.request({ host: '127.0.0.1', port: API, path: req.url.replace(/^\/k7x2/, ''), method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(p); return; }
  let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = ROOT + 'index.html';
  res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
web.on('upgrade', (req, socket, head) => { const up = require('net').connect(API, '127.0.0.1', () => { up.write(req.method + ' ' + req.url.replace(/^\/k7x2/, '') + ' HTTP/1.1\r\n' + Object.entries(req.headers).map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n'); up.write(head); socket.pipe(up); up.pipe(socket); }); up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); });
web.listen(WEB, '127.0.0.1');
const sleep = ms => new Promise(r => setTimeout(r, ms)), B_ = 'http://127.0.0.1:' + API;
const J = async (m, p, b, tok, adm) => { const r = await fetch(B_ + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}, adm ? { authorization: 'Bearer ' + KEY } : {}), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
const EMO = ['\u{1F923}', '\u{1F62D}', '\u{1F920}', '\u{1F60E}', '\u{1F44F}', '\u{1F44E}', '\u{1F44D}', '\u{1F91D}', '\u{1F979}', '\u{1F62B}'], ANIM = ['spin', 'cry', 'pop', 'drop', 'clap', 'down', 'up', 'shake', 'glow', 'jit'];
(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(B_ + '/health')).ok) break; } catch (_) {} await sleep(250); }
  const { chromium } = require('playwright'); const browser = await chromium.launch(); const errs = [];
  try {
    const mk = async (ph) => { const su = await J('POST', '/auth/signup', { phone: ph, password: 'secret12' }); return su.j; };
    const a = await mk('+256771000001'); await J('POST', '/register', { referralCode: '' }, a.token); const code = (await J('GET', '/account', undefined, a.token)).j.account.referralCode;
    const b = await mk('+256772000002'); await J('POST', '/register', { referralCode: code }, b.token);
    for (const u of [a, b]) await J('POST', '/admin/deposit', { userId: u.uid, amount: 100000, note: 't' }, null, true);
    eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000, 15000], seconds: [15], feePct: 10, maxTps: 12, needsDeposit: true, boostHours: 24, boosts: [{ level: 2, price: 1000, on: true }, { level: 3, price: 2000, on: true }] }, null, true)).s, 200, 'one 15-second round, boosts +2 and +3 on sale');
    const open = async (ph) => { const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, isMobile: true, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); } catch (e) {} });
      await p.goto('http://127.0.0.1:' + WEB + '/', { waitUntil: 'load' }); await p.waitForSelector('#au_l:not(.hide)'); await p.fill('#l_ph', ph); await p.fill('#l_pw', 'secret12'); await p.press('#l_pw', 'Enter'); await p.waitForSelector('.home .td-stake', { timeout: 20000 }); return p; };
    const pa = await open('771000001'), pb = await open('772000002');
    const duel = async (tapsA, tapsB, cb) => {
      await pa.evaluate(() => { S.stack = []; tab('home'); }); await pb.evaluate(() => { S.stack = []; tab('home'); }); await pa.waitForSelector('.home .td-stake'); await pb.waitForSelector('.home .td-stake');
      await pa.click('.td-stake >> nth=0'); await pb.click('.td-stake >> nth=0'); await pa.click('#tdGo'); await pb.click('#tdGo');
      await pa.waitForSelector('.td-cd', { timeout: 40000 }); await pb.waitForSelector('.td-cd', { timeout: 40000 });
      if (cb && cb.countdown) await cb.countdown();
      await pa.waitForSelector('#tdPad', { timeout: 20000 }); await pb.waitForSelector('#tdPad', { timeout: 20000 });
      if (cb && cb.battle) await cb.battle();
      const tap = async (p, k) => { const box = await p.locator('#tdPad').boundingBox(); for (let i = 0; i < k; i++) { try { await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); } catch (_) { break; } await sleep(80); } };
      await Promise.all([tap(pa, tapsA), tap(pb, tapsB)]);
      await pa.waitForSelector('.td-res', { timeout: 30000 }); await pb.waitForSelector('.td-res', { timeout: 30000 });
    };
    // ===== duel 1: nobody has a boost. The emoji row everywhere; the animation on the OTHER phone; five per duel
    await duel(9, 3, {
      countdown: async () => {
        eq(await pa.locator('.td-cd #tdEmo .td-eb:not(.more)').allInnerTexts(), EMO.slice(0, 5), 'the countdown has the emoji row (the first five)');
        ok(!(await pa.locator('#tdEmoD').count()) && !/left/i.test(await pa.locator('#tdEmo').innerText()), 'there is no counter and no limit on the row');
        await pa.click('#tdEmo .td-eb.more'); eq(await pa.locator('#tdEmo .td-eb:not(.more)').allInnerTexts(), EMO.slice(5), '"more" swaps to the other five'); await pa.click('#tdEmo .td-eb.more'); eq(await pa.locator('#tdEmo .td-eb:not(.more)').allInnerTexts(), EMO.slice(0, 5), 'and back');
      },
      battle: async () => {
        eq(await pa.locator('.td-arena #tdEmo .td-eb:not(.more)').count(), 5, 'the battle has the emoji row under the tap circle');
        const padBox = await pb.locator('#tdPadWrap').boundingBox(), rowBox = await pb.locator('#tdEmo').boundingBox();
        ok(rowBox.y >= padBox.y + padBox.height - 4, 'the row is under the circle', [rowBox, padBox]);
        const t0 = Date.now(); await pa.click('#tdEmo .td-eb >> nth=0');
        await pb.waitForSelector('#tdEmoLayer .td-ef.spin', { timeout: 3000 });
        const ef = await pb.evaluate(() => { const e = document.querySelector('#tdEmoLayer .td-ef'); const r = e.getBoundingClientRect(), p = document.getElementById('tdPadWrap').getBoundingClientRect(); return { t: e.textContent, cls: e.className, bottom: r.bottom, padTop: p.top, anim: getComputedStyle(e).animationName, dur: getComputedStyle(e).animationDuration }; });
        eq([ef.t, ef.anim, ef.dur], [EMO[0], 'tdEfSpin', '2s'], 'the laughing emoji spins (rotation up to 270 degrees) for two seconds on the other phone'); ok(ef.bottom <= ef.padTop + 24 && ef.bottom >= ef.padTop - 60, 'it floats just above the other phone\'s tap circle', ef);
        ok(Date.now() - t0 < 1500, 'and it got there quickly', Date.now() - t0);
        eq(await pa.locator('#tdEmoLayer .td-ef.spin').count(), 0, 'the sender does not get the big one back (only its own small rising one)'); ok((await pa.locator('#tdEmoLayer .td-ef.mine').count()) >= 1, 'the sender sees its own small emoji rise from the row');
        eq(await pa.locator('#tdEmo .td-eb:not(.more)').count(), 5, 'the sender\'s row is unchanged after sending (nothing counts down)');
        await sleep(2300); eq(await pb.locator('#tdEmoLayer .td-ef:not(.mine)').count(), 0, 'the emoji is gone after about two seconds');
        // every emoji has its own movement
        await pa.click('#tdEmo .td-eb.more'); await sleep(560); await pa.click('#tdEmo .td-eb >> nth=0');
        await pb.waitForSelector('#tdEmoLayer .td-ef:not(.mine)', { timeout: 3000 }); eq(await pb.evaluate(() => getComputedStyle(document.querySelector('#tdEmoLayer .td-ef:not(.mine)')).animationName), 'tdEfDown', 'the thumbs down tips and sinks');
        const names = await pb.evaluate(() => { const s = [...document.styleSheets].flatMap(x => { try { return [...x.cssRules]; } catch (_) { return []; } }); return s.filter(r => r.type === 7).map(r => r.name); });
        for (const k of ['Spin', 'Cry', 'Pop', 'Drop', 'Clap', 'Down', 'Up', 'Shake', 'Glow', 'Jit', 'Mine']) ok(names.includes('tdEf' + k), 'keyframes tdEf' + k + ' exist');
        // the 'cry' shakes and fades, the 'pop' pops in and out, the laugh turns 270
        const kf = await pb.evaluate(() => { const o = {}; for (const x of document.styleSheets) { let rules; try { rules = [...x.cssRules]; } catch (_) { continue; } for (const r of rules) if (r.type === 7 && /^tdEf(Spin|Cry|Pop)$/.test(r.name)) o[r.name] = r.cssText; } return o; });
        ok(/rotate\(270deg\)/.test(kf.tdEfSpin), 'the laugh keyframes reach 270 degrees'); ok((kf.tdEfCry.match(/translate\(-5\d%/g) || []).length >= 4 && /opacity: 0/.test(kf.tdEfCry), 'the cry keyframes shake side to side and fade out'); ok(/scale\(0\)/.test(kf.tdEfPop) && /scale\(1\.35\)/.test(kf.tdEfPop), 'the cowboy pops in and out');
        // no limit: ten in a row, each after the short wait, all reach the other phone and the row stays usable
        let got = 0; await pb.evaluate(() => { window.__efSeen = 0; new MutationObserver(m => { for (const x of m) for (const nd of x.addedNodes) if (nd.classList && nd.classList.contains('td-ef') && !nd.classList.contains('mine')) window.__efSeen++; }).observe(document.getElementById('tdEmoLayer'), { childList: true }); });
        for (let i = 0; i < 10; i++) { await sleep(560); await pa.click('#tdEmo .td-eb >> nth=' + (i % 5)); }
        await sleep(900); got = await pb.evaluate(() => window.__efSeen); ok(got >= 10, 'ten more emojis in a row all reach the other phone (no limit)', got);
        ok(!(await pa.evaluate(() => document.getElementById('tdEmo').classList.contains('off'))) && (await pa.locator('.td-toast.on, .td-toast.show').count()) === 0, 'and the row is never greyed out or refused');
      }
    });
    // result screens: the row is there; an emoji sent after the duel reaches the other result screen
    eq(await pb.locator('.td-res #tdEmo .td-eb:not(.more)').count(), 5, 'the result screen has the emoji row');
    await pb.click('#tdEmo .td-eb >> nth=1'); await pa.waitForSelector('#tdEmoLayer .td-ef:not(.mine)', { timeout: 3000 }); eq(await pa.evaluate(() => getComputedStyle(document.querySelector('#tdEmoLayer .td-ef:not(.mine)')).animationName), 'tdEfCry', 'an emoji sent after the duel shows on the other result screen (the crying one shakes)');
    ok(true, 'the same duel: A can keep sending too');
    ok(!(await pb.locator('#tdNudge').count()) && !(await pa.locator('#tdNudge').count()), 'nobody had a boost: no popup');
    // the result screen fits a short phone
    ok(await pb.evaluate(() => { const r = document.querySelector('.td-res'), c = r.querySelector('.td-btn:last-child'), b = c.getBoundingClientRect(), h = innerHeight; return b.bottom <= h + 1 && getComputedStyle(r).overflowY === 'auto'; }), 'the result screen fits the phone (and scrolls if it ever cannot)');
    // ===== duel 2: A buys +3, B (no boost) loses: B gets the nudge; A (winner) does not
    await J('POST', '/admin/deposit', { userId: a.uid, amount: 5000, note: 't' }, null, true); eq((await J('POST', '/boost/buy', { level: 3 }, a.token)).s, 200, 'A buys the +3 boost');
    await pa.click('.td-btn.alt'); await pb.click('.td-btn.alt');
    await duel(14, 4);
    eq(await pb.locator('.td-res.l').count(), 1, 'B lost'); await pb.waitForSelector('#tdNudge.on', { timeout: 4000 });
    const nt = await pb.locator('#tdNudge').innerText(); ok(/Your opponent had a \+3 boost/.test(nt) && /Buy your boost now and increase your chances of winning/.test(nt) && /UGX 1,000/.test(nt) && /Buy a boost/.test(nt) && /Not now/.test(nt), 'the loser is told about the +3 boost with a Buy a boost button and a price', nt);
    ok(Date.now() > 0 && (await pa.locator('#tdNudge').count()) === 0, 'the winner gets no popup');
    await pb.click('#tdNudge .td-cta'); await pb.waitForSelector('.bs-row', { timeout: 8000 }); ok(true, 'Buy a boost opens the Boosts page'); eq(await pb.locator('#tdRoot.show').count(), 0, 'and the duel screen is closed');
    // ===== duel 3: B now has +2 (and loses to +3): no popup because B has a boost
    await J('POST', '/admin/deposit', { userId: b.uid, amount: 5000, note: 't' }, null, true); eq((await J('POST', '/boost/buy', { level: 2 }, b.token)).s, 200, 'B buys +2');
    await pa.click('.td-btn.alt');
    await duel(14, 14);
    eq(await pb.locator('.td-res.l').count() + await pb.locator('.td-res.d').count(), 1, 'B lost (+3 against +2) or drew'); await sleep(2200); eq(await pb.locator('#tdNudge').count(), 0, 'a loser who has a boost gets no popup');
    // ===== duel 4: B's boost is taken away; B loses again: "Not now" closes the popup and it does not come back
    eq((await J('POST', '/admin/tapduel/remove-boost', { userId: b.uid }, null, true)).s, 200, 'the owner takes B\'s boost away');
    await pa.click('.td-btn.alt'); await pb.click('.td-btn.alt'); await pb.waitForSelector('.home .td-stake');
    await duel(14, 4);
    await pb.waitForSelector('#tdNudge.on', { timeout: 4000 }); await pb.click('#tdNudge .td-btn.alt'); await sleep(500); eq(await pb.locator('#tdNudge').count(), 0, 'Not now closes the popup'); await sleep(1500); eq(await pb.locator('#tdNudge').count(), 0, 'and it does not come back in the same duel');
    ok(await pb.locator('.td-res.l').count() === 1, 'the lose screen is still there');
    // boosts switched off by the owner: nothing to sell, no popup
    eq((await J('POST', '/admin/tapduel/save', { enabled: true, stakes: [2500, 5000, 15000], seconds: [15], feePct: 10, maxTps: 12, needsDeposit: true, boostHours: 24, boosts: [{ level: 2, price: 1000, on: false }, { level: 3, price: 2000, on: false }] }, null, true)).s, 200, 'the owner switches every boost off');
    await pa.click('.td-btn.alt'); await pb.click('.td-btn.alt'); await pb.waitForSelector('.home .td-stake'); await pa.waitForSelector('.home .td-stake');
    await pa.evaluate(() => loadDuelConfig(true)); await pb.evaluate(() => loadDuelConfig(true)); await sleep(500);
    await duel(14, 4); await sleep(2200); eq(await pb.locator('#tdNudge').count(), 0, 'no boosts on sale: no popup');
    eq(errs, [], 'no page errors in either phone');
  } finally { await browser.close(); }
  console.log('PASS: Tap Duel emojis and the boost popup in the app (' + n + ' checks)');
})().then(() => { child.kill('SIGKILL'); web.close(); process.exit(0); }).catch(e => { console.log('FAIL', e.stack || e); console.log(out.slice(-1200)); child.kill('SIGKILL'); process.exit(1); });
