'use strict';
// MATATU: WHO STARTS alternates between the same two members, on two real phones in a browser (390 x 780), with the REAL random deal (no scripted cards).
//   game 1: random; game 2: the OTHER phone starts (hint "You start. Play any card." on that phone, "Waiting for <name> to start..." on the first); game 3: back to the first; game 4 (the other phone clicks Find first): the other again.
//   node test-matatu-starter-ui.js [pictures-folder]      (needs Playwright: export NODE_PATH=$(npm root -g))
const assert = require('node:assert/strict');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
(async () => {
  const rig = await require('./test-helpers/mt-rig.js').start({ audio: false, shots: process.argv[2] || '' }), sleep = rig.sleep, shot = rig.shot;
  const { A, Bp } = rig, note = p => p.locator('#mtNote').innerText().then(t => t.trim());
  async function game(label, firstClicker) {
    const [X, Y] = firstClicker === 0 ? [A, Bp] : [Bp, A];
    for (const p of [A, Bp]) { await p.evaluate(() => { if (_td.phase !== 'lobby' && window.tdLobby) tdLobby(); }); await p.waitForSelector('.home .td-stake', { timeout: 10000 }); await p.evaluate(() => loadDuelConfig(true)); }
    await sleep(300);
    await X.click('.td-stake >> nth=1'); await X.click('#tdGo'); await X.waitForSelector('.td-find', { timeout: 8000 }); await Y.click('.td-stake >> nth=1'); await Y.click('#tdGo');
    for (const p of [A, Bp]) { await p.waitForSelector('#mtTable', { timeout: 10000 }); await p.waitForFunction(() => _td.view && _td.view.phase === 'playing' && !(_td.view.dealIn > 0), null, { timeout: 10000 }); }
    await sleep(900);
    const my = await Promise.all([A, Bp].map(p => p.evaluate(() => _td.view.yourTurn))), notes = await Promise.all([A, Bp].map(note));
    const tags = await Promise.all([A, Bp].map(p => p.evaluate(() => _td.view.opp.tag)));
    ok(my[0] !== my[1], label + ': exactly one phone starts', my);
    const s = my[0] ? 0 : 1, o = 1 - s;
    eq(notes[s], 'You start. Play any card.', label + ': the hint "You start. Play any card." is on the phone that starts (' + (s ? 'second' : 'first') + ' phone)');
    eq(notes[o], 'Waiting for ' + tags[o] + ' to start...', label + ': the other phone waits');
    await shot(A, label + '-phone1'); await shot(Bp, label + '-phone2');
    await rig.endGame([A, Bp]);
    return s;
  }
  try {
    const s1 = await game('g1', 0);
    const s2 = await game('g2', 1); eq(s2, 1 - s1, 'game 2: the OTHER phone starts');
    const s3 = await game('g3', 0); eq(s3, s1, 'game 3: the first one starts again');
    const s4 = await game('g4', 1); eq(s4, 1 - s1, 'game 4 (the other phone clicked Find first): the other one starts');
    ok(rig.errs.length === 0, 'no page errors', rig.errs);
    console.log(`all ${n} checks pass`); await rig.stop(); process.exit(0);
  } catch (e) { console.error('FAIL', e.message, (e.stack || '').split('\n').slice(1, 3).join(' | ')); console.error(rig.log().split('\n').slice(-15).join('\n')); try { await rig.stop(); } catch (_) {} process.exit(1); }
})();
