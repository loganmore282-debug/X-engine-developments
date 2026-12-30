'use strict';
// MATATU LEAGUE: THE TOURNAMENT SCREENS, on real phones (390 x 780) in a browser, on a real server (TAPDUEL_FAST=1).
//   1. the lobby has the League switch (2x Games | Tournaments); the Tournaments part lists all 10 tournaments with fee, players and the champion's prize
//   2. a tournament page: prize, fee, players, pool, "How it works" (the 7 lines), and the road to the final (Group Stage 4 players ... Grand Final)
//   3. joining asks first ("Join for UGX 1,000"), takes the fee, shows "You are in" with the share button; the share link carries the invite code and the tournament
//   4. leaving asks first and gives the fee back
//   5. when the last place is taken the page says registration is closed; then the group games open: a Play button, and the game is a real Matatu table with the tournament in the top bar (no pot)
//   6. quitting that game loses it; the result has no money line and a "Back to the tournament" button; the group table is shown
//   7. a link /reg?code=...&tour=rookie opened before signing in opens that tournament after signing in
//   8. the champion is paid by the server and the page says so
//   node test-matatu-tournament-ui.js [pictures-folder]      (needs Playwright: export NODE_PATH=$(npm root -g))
const assert = require('node:assert/strict');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
(async () => {
  const rig = await require('./test-helpers/mt-rig.js').start({ audio: false, shots: process.argv[2] || '' }), sleep = rig.sleep, shot = rig.shot, J = rig.J;
  const A = rig.A, B = rig.Bp;
  try {
    // the owner's page saves short timings so the test does not wait (a real tournament starts 3 minutes after it fills)
    { const cur = await J('GET', '/admin/tournaments', undefined, null, true); eq(cur.s, 200, 'the owner page answers');
      const sv = await J('POST', '/admin/tournaments/save', { enabled: true, champPct: 75, startDelaySecs: 0, playSecs: 120, breakSecs: 0, types: cur.j.types }, null, true); eq(sv.s, 200, 'timings saved', sv.j); }
    // two more players, joined through the server (A and B use the screens)
    const mk = async (phone) => { const su = await J('POST', '/auth/signup', { phone, password: 'secret12' }); await J('POST', '/register', { referralCode: '' }, su.j.token); await J('POST', '/admin/deposit', { userId: su.j.uid, amount: 900000, note: 'test' }, null, true); return su.j; };
    const C = await mk('+256773000003'), D = await mk('+256774000004');
    const bal = async p => Number(await p.evaluate(() => (S.acct || {}).walletBalance));
    const txt = (p, sel) => p.locator(sel).first().innerText().then(t => t.replace(/\s+/g, ' ').trim());
    // how far (in pixels) the words of a button are from the middle of the button
    const off = (p, sel) => p.evaluate(s => { const b = document.querySelector(s), r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), x = b.getBoundingClientRect(); return Math.abs((t.left + t.right) / 2 - (x.left + x.right) / 2); }, sel);
    // joining / leaving use the app's own prompt (the one that asks to allow notifications)
    const dlgUp = async p => { await p.waitForSelector('#dlg.show'); await sleep(150); };
    const dlgGone = p => p.waitForSelector('#dlg', { state: 'detached', timeout: 5000 });
    const joinVia = async p => { await p.click('.tr-state .tr-main'); await dlgUp(p); await p.click('#dlg [data-a="dlgOk"]'); await dlgGone(p); await p.waitForSelector('.tr-in'); };

    // ===== 1: the League switch and the list =====
    await A.waitForSelector('.tr-seg');
    eq(await A.locator('.tr-seg button').allInnerTexts(), ['2x Games', 'Tournaments'], 'the League switch has two parts');
    ok(await A.locator('.tr-seg button.on').innerText() === '2x Games', 'the 2x games part is the one open to begin with');
    ok(await A.locator('.home .td-stake').count() >= 1, 'the 2x stakes are there');
    { // the 2x lobby keeps ITS order: heading, entry fees, the button, the totals, the Live Games / My Games tabs, then the list of games (the tournaments' styles once pulled the list to the top)
      const o = await A.evaluate(() => { const g = s => { const e = document.querySelector('.home ' + s); return e ? { order: getComputedStyle(e).order, top: Math.round(e.getBoundingClientRect().top) } : null; }; return { h4: g('.td-lobby>.td-h4'), stakes: g('.td-stakes'), cta: g('.td-lobby>.td-cta'), sum: g('.td-sum'), tabs: g('.td-tabs2'), hist: g('.td-hist') }; });
      ok(o.h4 && o.stakes && o.cta && o.sum && o.tabs && o.hist, 'the 2x lobby has all its parts', o);
      eq([o.h4.order, o.stakes.order, o.cta.order, o.sum.order, o.tabs.order, o.hist.order], ['2', '3', '4', '5', '6', '7'], 'the 2x lobby order: heading, fees, button, totals, tabs, games');
      ok(o.h4.top < o.stakes.top && o.stakes.top < o.tabs.top && o.tabs.top < o.hist.top, 'the list of games is BELOW the entry fees and the tabs', o);
      ok(await off(A, '.td-lobby>.td-cta') < 3, 'the 2x button words are in the middle');
      eq(await A.evaluate(() => getComputedStyle(document.querySelector('.home .td-lobby>.td-cta')).position), 'relative', 'the Find player button sits in the page under the totals (it does not float over the entry fees)');
      const gap = await A.evaluate(() => { const c = document.querySelector('.home .td-lobby>.td-cta').getBoundingClientRect(), s = document.querySelector('.home .td-sum').getBoundingClientRect(); return Math.round(s.top - c.bottom); });
      ok(gap >= 0, 'the totals are below the button, not under it', gap);
    }
    await shot(A, 't1-lobby-2x');
    await A.click('.tr-seg button >> nth=1');
    await A.waitForSelector('.tr-card', { timeout: 8000 });
    { // while the tournaments load, the app's own loader (the twelve spokes) is shown, not words
      const l = await A.evaluate(() => { const b = document.getElementById('tdLobbyBox'), keep = _tr.list; _tr.list = null; trRenderList(b); const r = { spk: !!b.querySelector('.nomore .spk'), words: /Loading/i.test(b.innerText) }; _tr.list = keep; tdRenderLobby(b); return r; });
      ok(l.spk && !l.words, 'the list shows the spoke loader, not the words Loading', l); }
    eq(await A.locator('.tr-card').count(), 10, 'ten tournaments are listed');
    eq(await A.locator('.home .td-stake').count(), 0, 'the 2x stakes are not shown in the tournaments part');
    { const t = await A.evaluate(() => { const l = document.querySelector('.home .td-lobby'), top = e => Math.round(e.getBoundingClientRect().top); return { cls: l.className, lg: top(l.querySelector('.tr-lg')), intro: top(l.querySelector('.tr-intro')), list: top(l.querySelector('.tr-list')), h4: top(l.querySelector('.td-h4')) }; });
      ok(/tr-lob/.test(t.cls) && t.lg < t.intro && t.intro < t.h4 && t.h4 < t.list, 'the tournaments part: switch, intro, heading, list (in that order)', t); }
    const names = await A.locator('.tr-card .tr-mid b').allInnerTexts();
    eq(names, ['Rookie', 'Starter', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Champion', 'Legend'], 'in the owner\'s order');
    const first = await txt(A, '.tr-card');
    ok(/Rookie/.test(first) && /Joining fee UGX 1,000/.test(first) && /0 \/ 4 players/.test(first) && /Champion wins UGX 3,000/.test(first), 'Rookie: fee UGX 1,000, 4 players, the champion wins 75% of UGX 4,000 = UGX 3,000', first);
    const last = await txt(A, '.tr-card >> nth=9');
    ok(/Legend/.test(last) && /UGX 200,000/.test(last) && /0 \/ 2,048 players/.test(last), 'Legend: fee UGX 200,000, 2,048 players', last);
    ok(/Champion wins UGX 307,200,000/.test(last), 'Legend: 75% of UGX 409,600,000 pays the champion UGX 307,200,000', last);
    await shot(A, 't1-tournament-list');
    eq(await A.evaluate(() => localStorage.getItem('mt_league')), 'tour', 'the choice is remembered');

    // ===== 2: one tournament =====
    const bal0 = await bal(A);
    await A.click('.tr-card >> nth=0');
    await A.waitForSelector('.tr-hero', { timeout: 8000 });
    ok(/Rookie tournament/i.test(await txt(A, '#tdRoot .td-title')), 'the page is named Rookie tournament', await txt(A, '#tdRoot .td-title'));
    const hero = await txt(A, '.tr-hero');
    { const l = await A.evaluate(() => { const m = document.getElementById('tdMain'), keep = _tr.info; _tr.info = null; trRenderDetail(m); const r = { spk: !!m.querySelector('.nomore .spk'), words: /Loading/i.test(m.innerText) }; _tr.info = keep; _tr.sig = ''; trPaint(); return r; });
      ok(l.spk && !l.words, 'the tournament page shows the spoke loader while it loads, not the words Loading', l); await A.waitForSelector('.tr-hero'); }
    { // a real phone is 360 wide: the page keeps a side space, the title stays on one line, and the page SCROLLS
      await A.setViewportSize({ width: 360, height: 700 }); await sleep(400);
      const lay = await A.evaluate(() => { const m = document.getElementById('tdMain'), h = document.querySelector('.tr-hero').getBoundingClientRect(), c = document.querySelector('.tr-state .tr-main').getBoundingClientRect(), t = document.querySelector('#tdRoot .td-title').getBoundingClientRect(); return { left: Math.round(h.left), right: Math.round(innerWidth - h.right), cl: Math.round(c.left), cr: Math.round(innerWidth - c.right), sh: m.scrollHeight, ch: m.clientHeight, ov: getComputedStyle(m).overflowY, th: Math.round(t.height) }; });
      ok(lay.left >= 10 && lay.right >= 10 && lay.cl >= 10 && lay.cr >= 10, 'the cards and the Join button keep a side space (not edge to edge)', lay);
      ok(lay.sh > lay.ch + 100 && /auto|scroll/.test(lay.ov), 'the page is longer than the screen and is allowed to scroll', lay);
      ok(lay.th < 40, 'the title "Rookie tournament" stays on one line', lay);
      await A.mouse.move(180, 400); await A.mouse.wheel(0, 600); await sleep(400);
      ok(await A.evaluate(() => document.getElementById('tdMain').scrollTop) > 150, 'a swipe really moves the page (it does not freeze)');
      await A.evaluate(() => { document.getElementById('tdMain').scrollTop = 0; }); await sleep(200);
      ok(await off(A, '.tr-state .tr-main') < 3, 'the Join button words are in the middle');
      await shot(A, 't2-phone-360');
      await A.setViewportSize({ width: 390, height: 780 }); await sleep(300);
    }
    ok(/UGX 3,000/.test(hero) && /Joining fee UGX 1,000/.test(hero) && /0 \/ 4/.test(hero) && /Total pool UGX 4,000/.test(hero) && /Champion 75%/.test(hero) && /House fee 25%/.test(hero), 'prize, fee, players, pool, 75% / 25%', hero);
    const how = await A.locator('.tr-how li').allInnerTexts();
    eq(how, ['Player selects a tournament.', 'Player pays the joining fee.', 'Player gets assigned to a group.', 'Group competitions begin.', 'Top players advance through elimination rounds.', 'The final champion receives 75% of the total pool.', 'Platform house fee is 25%.'], 'How it works: the owner\'s seven lines');
    const flow = await A.locator('.tr-stage').allInnerTexts();
    eq(flow.map(x => x.replace(/\s+/g, ' ').trim()), ['GROUP STAGE 4 Players Top 2 qualify \u00b7 Bottom 2 eliminated', 'GRAND FINAL 2 finalists \u00b7 1 champion'], 'the road for 4 players: one group of 4, its top 2 go to the Grand Final');
    eq(await A.locator('.tr-stage.final').count(), 1, 'the Grand Final card is the green one');
    await shot(A, 't2-tournament-open');
    { // the road for a bigger tournament follows the owner's chart: group stage, then every knockout round down to the Grand Final
      await A.evaluate(() => { _tr.info = Object.assign({}, _tr.info, { cap: 64, stages: [{ id: 'group', name: 'Group Stage', players: 64, rounds: 3 }, { id: 'k32', name: 'Round of 32', players: 32, rounds: 1 }, { id: 'k16', name: 'Round of 16', players: 16, rounds: 1 }, { id: 'k8', name: 'Quarter-finals', players: 8, rounds: 1 }, { id: 'k4', name: 'Semi-finals', players: 4, rounds: 1 }, { id: 'k2', name: 'Grand Final', players: 2, rounds: 1 }] }); trPaint(); });
      const big = (await A.locator('.tr-stage').allInnerTexts()).map(x => x.replace(/\s+/g, ' ').trim());
      eq(big, ['GROUP STAGE 4 Players Top 2 qualify \u00b7 Bottom 2 eliminated', 'ROUND OF 32 32 qualified players', 'ROUND OF 16 16 players', 'QUARTER-FINALS 8 players', 'SEMI-FINALS 4 players', 'GRAND FINAL 2 finalists \u00b7 1 champion'], 'a 64-player tournament: the road down to the final');
      await shot(A, 't2-road-64');
      await A.evaluate(() => { _tr.sig = ''; return trFetch(); }); await A.waitForSelector('.tr-stage');
      eq(await A.locator('.tr-stage').count(), 2, 'and the page goes back to the real tournament\'s own road');
    }

    // ===== 3: joining asks first, then takes the fee =====
    await A.click('.tr-state .tr-main');
    await dlgUp(A);
    eq(await txt(A, '#dlg h4'), 'Join Rookie?', 'it asks with the app\'s own prompt (the one that asks to allow notifications)');
    ok((await A.locator('#dlg h4').boundingBox()).height < 30, 'the prompt title is on ONE line');
    ok(/Join the Rookie tournament for UGX 1,000/.test(await txt(A, '#dlg p')) && /leaves your wallet now/.test(await txt(A, '#dlg p')) && /get it back until every place is taken/.test(await txt(A, '#dlg p')), 'and says what happens', await txt(A, '#dlg p'));
    eq(await A.locator('#dlg button').allInnerTexts(), ['Cancel', 'Yes, join'], 'Cancel and Yes, join');
    ok(await off(A, '#dlg [data-a="dlgNo"]') < 3 && await off(A, '#dlg [data-a="dlgOk"]') < 3, 'the prompt buttons have their words in the middle');
    await shot(A, 't3-join-prompt');
    await A.click('#dlg [data-a="dlgNo"]'); await dlgGone(A);
    eq(await bal(A), bal0, 'Cancel takes nothing');
    await A.click('.tr-state .tr-main'); await dlgUp(A);
    eq(await bal(A), bal0, 'nothing is taken until Yes, join');
    // the bar of the page SLIDES to its new width after the join (it used to jump)
    await A.evaluate(() => { window.__bw = []; const t0 = performance.now(); (function f(){ const e = document.querySelector('.tr-hero .tr-bar i'); if (e) window.__bw.push(Math.round(e.getBoundingClientRect().width)); if (performance.now() - t0 < 2600) requestAnimationFrame(f); })(); });
    await A.click('#dlg [data-a="dlgOk"]'); await dlgGone(A);
    await A.waitForSelector('.tr-in');
    await sleep(1800);
    { const bw = await A.evaluate(() => window.__bw), track = await A.evaluate(() => document.querySelector('.tr-hero .tr-bar').getBoundingClientRect().width), top = Math.max.apply(null, bw);
      ok(Math.abs(top - track * 0.25) < 3, 'the bar ends at 1 of 4 (a quarter of the track)', [top, track]);
      const mid = bw.filter(w => w > 3 && w < top - 3); ok(mid.length >= 4, 'it passed through the widths in between (an animation, not a jump)', bw.slice(-50));
      let up = true; for (let k = 1; k < bw.length; k++) if (bw[k] < bw[k - 1] - 1) up = false; ok(up, 'and only ever grew'); }
    ok(/You are in/.test(await txt(A, '.tr-in')) && /Waiting for 3 more players/.test(await txt(A, '.tr-in')), 'You are in. Waiting for 3 more players', await txt(A, '.tr-in'));
    await sleep(500); eq(await bal(A), bal0 - 1000, 'UGX 1,000 left the wallet');
    ok(/0 \/ 4|1 \/ 4/.test(await txt(A, '.tr-hero')) && /1 \/ 4/.test(await txt(A, '.tr-hero')), 'the page shows 1 / 4', await txt(A, '.tr-hero'));
    { // a member who is NOT in a running tournament sees a Share button: its words are in the middle too
      const c = await A.evaluate(() => { const i = Object.assign({}, _tr.info, { state: 'running', mine: false, me: null, stage: 'Group Stage', round: 1, roundTotal: 2, roundDone: 0 }), h = document.createElement('div');
        h.id = 'tmpShare'; h.style.cssText = 'position:fixed;left:14px;right:14px;top:120px;z-index:900'; h.innerHTML = trState(i); document.body.appendChild(h);
        const b = h.querySelector('button.tr-btn'); if (!b) return { none: true }; const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), x = b.getBoundingClientRect(); const res = { off: Math.abs((t.left + t.right) / 2 - (x.left + x.right) / 2), words: b.innerText.trim() }; h.remove(); return res; });
      ok(!c.none && c.off < 3 && /Share this tournament/.test(c.words), 'the Share this tournament button (shown to a member who is not playing) has its words in the middle', c); }
    const url = await A.evaluate(() => trShareUrl('rookie')), code = await A.evaluate(() => String(S.acct.referralCode).toLowerCase());
    ok(url.endsWith('/reg?code=' + encodeURIComponent(code) + '&tour=rookie'), 'the share link carries the invite code and the tournament', url);
    ok(await A.locator('.tr-state button:has-text("Share and invite players")').count() === 1, 'there is a Share button');
    await shot(A, 't3-joined');

    // ===== 4: leaving asks first and gives the fee back =====
    ok(await off(A, '.tr-state .tr-btn') < 3 && await off(A, '.tr-state .tr-main') < 3, 'the Leave and Share buttons have their words in the middle');
    await A.click('.tr-state .tr-btn');
    await dlgUp(A);
    eq(await txt(A, '#dlg h4'), 'Leave tournament?', 'leaving asks first'); ok((await A.locator('#dlg h4').boundingBox()).height < 30, 'its title is on one line');
    ok(/comes back to your wallet/.test(await txt(A, '#dlg p')), 'and says the fee comes back', await txt(A, '#dlg p'));
    eq(await A.locator('#dlg button').allInnerTexts(), ['Stay', 'Leave'], 'Stay and Leave');
    await A.click('#dlg [data-a="dlgNo"]'); await dlgGone(A); eq(await bal(A), bal0 - 1000, 'Stay keeps the place and the fee is still paid');
    await A.click('.tr-state .tr-btn'); await dlgUp(A);
    await A.click('#dlg [data-a="dlgOk"]'); await dlgGone(A);
    await A.waitForSelector('.tr-state .tr-main:has-text("Join for UGX 1,000")');
    await sleep(500); eq(await bal(A), bal0, 'the fee is back');
    // join again, and B, C and D join
    await joinVia(A);
    await B.click('.tr-seg button >> nth=1'); await B.waitForSelector('.tr-card'); await B.click('.tr-card >> nth=0'); await B.waitForSelector('.tr-hero');
    await joinVia(B);
    const lid = await A.evaluate(() => _tr.id);
    await sleep(2600);
    ok(/Waiting for 2 more players/.test(await txt(A, '.tr-in')), 'A\'s page followed the server: 2 more players are needed', await txt(A, '.tr-in'));
    for (const u of [C, D]) { const r = await J('POST', '/tour/join', { id: lid }, u.token); eq(r.s, 200, 'player joins by the server'); }
    // ===== 5: full: registration closed, then the first games =====
    await A.waitForSelector('.tr-round, .tr-in:has-text("All the places are taken")', { timeout: 15000 });
    await A.waitForSelector('.tr-match', { timeout: 20000 });
    ok(/NOW PLAYING/.test(await txt(A, '.tr-round')) && /Group Stage/.test(await txt(A, '.tr-round')) && /Round 1 of 3/.test(await txt(A, '.tr-round')), 'now playing: Group Stage, round 1 of 3', await txt(A, '.tr-round'));
    ok(/You/.test(await txt(A, '.tr-vs')) && /Play/.test(await txt(A, '.tr-match .tr-main')), 'your game: you against a named player, with a Play button', await txt(A, '.tr-match'));
    ok(/^[0-9]/.test((await txt(A, '.tr-match .tr-cd')) || ''), 'the Play window counts down');
    ok(await A.locator('.tr-tr').count() >= 5, 'the group table is shown (4 players and the header)');
    await shot(A, 't5-group-game-ready');
    { const hd = await A.evaluate(() => { const r = document.querySelector('.tr-tr.th'), c = getComputedStyle(r); return { disp: c.display, cols: c.gridTemplateColumns.split(' ').length, w: Math.round(r.getBoundingClientRect().width) }; });
      ok(hd.disp === 'grid' && hd.cols === 5 && hd.w > 300, 'the group table header is laid out like its rows (5 columns, full width)', hd);
      await A.evaluate(() => document.querySelector('.tr-tbl').scrollIntoView({ block: 'center' })); await sleep(300); await shot(A, 't5-group-table');
      await A.evaluate(() => document.getElementById('tdMain').scrollTo(0, 0)); }
    // the other three press Play (through the server); A presses Play on the screen
    const doPlay = async () => { for (const t of [B._tok, C.token, D.token]) await J('POST', '/tour/play', { id: lid }, t); };
    await doPlay(); await A.click('.tr-match .tr-main');
    await A.waitForSelector('#mtTable', { timeout: 15000 });
    await sleep(1200);
    const bar = await txt(A, '#mtBar');
    ok(/Group Stage/.test(bar) && !/Pot/.test(bar), 'the table\'s top bar shows the tournament stage and no pot', bar);
    const feeNow = await bal(A);
    // ===== 6: quit the game: it is lost, the result has no money line =====
    await A.evaluate(() => mtQuitAsk()); await A.waitForSelector('#mtQuitSheet');
    ok(/lose this game/.test(await txt(A, '#mtQuitSheet')) && !/entry fee/.test(await txt(A, '#mtQuitSheet')), 'the quit sheet speaks of the game, not an entry fee', await txt(A, '#mtQuitSheet'));
    await A.click('#mtQleave');
    await A.waitForSelector('.td-res', { timeout: 15000 });
    await sleep(1200);
    ok(await A.locator('.td-res.tr').count() === 1, 'the result is a tournament result');
    const res = await txt(A, '.td-res');
    ok(/Back to the tournament/.test(res) && !/Play again/.test(res) && !/pot|entry fee/i.test(res), 'no money talk; a Back to the tournament button', res);
    await shot(A, 't6-result');
    await A.click('.td-res .td-cta');
    await A.waitForSelector('.tr-hero', { timeout: 8000 });
    ok(await A.locator('.tr-tr.you').count() === 1, 'back on the tournament page with the group table');
    eq(await bal(A), feeNow, 'the quit moved no money');
    await shot(A, 't6-back-on-page');

    // ===== 7: a link opened before signing in =====
    const ctx = await rig.browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
    const E = await ctx.newPage(); E.on('pageerror', e => rig.errs.push(String(e.message)));
    await E.addInitScript(() => { try { localStorage.setItem('td_np_at', String(Date.now())); localStorage.setItem('td_inst', String(Date.now())); } catch (e) {} });
    await E.goto('http://127.0.0.1:' + rig.WEB + '/reg?code=' + encodeURIComponent(code) + '&tour=starter', { waitUntil: 'load' });
    await E.waitForSelector('input:visible', { timeout: 20000 });
    ok(!/tour=/.test(E.url()), 'the tournament part of the link is taken out of the address bar', E.url());
    ok(/code=/.test(E.url()), 'the invite code stays in the address');
    const kept = await E.evaluate(() => sessionStorage.getItem('mt_tour')); eq(kept, 'starter', 'the tournament is remembered through the sign-up');
    await ctx.close();
    const F = await rig.open('771000001');   // signs in; then the link is opened
    await F.evaluate(() => { sessionStorage.setItem('mt_tour', 'starter'); return trDeepLink(); });
    await F.waitForSelector('.tr-hero', { timeout: 8000 });
    ok(/Starter tournament/i.test(await txt(F, '#tdRoot .td-title')) && /UGX 2,000/.test(await txt(F, '.tr-hero')), 'a shared link opens that tournament', await txt(F, '.tr-hero'));
    await F.context().close();

    ok(rig.errs.length === 0, 'no errors in either phone', rig.errs);
    console.log('all ' + n + ' checks pass');
  } catch (e) { console.error(e); try { console.error('PHONE A:', await A.evaluate(() => JSON.stringify({ phase: _td.phase, st: _tr.info && _tr.info.state, mine: _tr.info && _tr.info.mine, match: _tr.info && _tr.info.match, round: _tr.info && _tr.info.round, text: (document.getElementById('tdMain') || {}).innerText.slice(0, 300) }))); } catch (_) {} console.error(rig.log().slice(-1500)); process.exitCode = 1; } finally { await rig.stop(); }
})();
