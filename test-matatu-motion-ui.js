'use strict';
// MATATU: how the table MOVES and SOUNDS, checked on two real phones in a browser (390 x 780), cards of each game written by the test (test-helpers/mt-rig.js).
//   1. a played card: pops 1.2x, flies in a straight line with a counter-clockwise spin, settles; the other phone's card arrives FACE UP; each landing has its own angle and offset
//   2. the pile of 12 plays does not all lie the same way (angles in -170..90, offsets within a quarter card), and both phones draw the same heap
//   3. the pile spread: a tap gathers and fans the last cards over the felt, another tap shuffles them, a move closes it and is never blocked
//   4. a picked card flies straight (no spin), face up, about 430 ms; the stock has no count badge
//   5. the Ace: a translucent 2x2 panel after ~230 ms, the chosen suit grows to 1.6x and stays on both phones until that suit is played
//   6. the cut: the hands flip face up, two total circles, about 2 seconds, then the result zooms in; sounds: sword on both phones, lose only for the loser, win only for the winner,
//      nothing at all with the sound switched off, never the same sound twice at once
//   7. speed: with the processor slowed 4 times the cards keep moving (frame gaps are measured)
//   node test-matatu-motion-ui.js [pictures-folder]      (needs Playwright: export NODE_PATH=$(npm root -g))
const assert = require('node:assert/strict');
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x !== undefined ? ' ' + JSON.stringify(x).slice(0, 400) : '')); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
(async () => {
  const rig = await require('./test-helpers/mt-rig.js').start({ audio: true, shots: process.argv[2] || '' }), sleep = rig.sleep, shot = rig.shot, tap = rig.tap;
  let S;
  const flyInfo = p => p.evaluate(() => { const a = document.getAnimations().filter(x => x.effect && x.effect.target && x.effect.target.classList && x.effect.target.classList.contains('mt-fly'))[0]; if (!a) return null;
    const kf = a.effect.getKeyframes().map(k => ({ o: k.offset, e: k.easing, t: k.transform })), rot = kf.map(k => { const m = /rotate\((-?[\d.]+)deg\)/.exec(k.t); return m ? +m[1] : 0; }), sc = kf.map(k => { const m = /scale\(([\d.]+)\)/.exec(k.t); return m ? +m[1] : 1; });
    return { dur: a.effect.getTiming().duration, kf, rot, sc, img: ((a.effect.target.querySelector('img') || {}).src || '').split('/').pop() }; });
  const topLook = p => p.evaluate(() => { const t = document.querySelector('.mt-pile .top'), g = _td.view.g; return t ? { c: t.dataset.c, hr: parseFloat(t.style.getPropertyValue('--hr')), hx: parseFloat(t.style.getPropertyValue('--hx')), hy: parseFloat(t.style.getPropertyValue('--hy')), top: g.top } : null; });
  const quiet = async (k, c) => { await S[1 - k].waitForFunction(c => _td.view.g.top === c, c, { timeout: 8000 }); await S[k].waitForFunction(c => _td.view.g.top === c && !document.querySelector('.mt-fly'), c, { timeout: 8000 }); await S[1 - k].waitForFunction(() => !document.querySelector('.mt-fly'), null, { timeout: 8000 }); await sleep(80); };
  const snd = p => p.evaluate(() => window.__snd.map(x => x.name));
  try {
    // ===== 1 + 2. flights and landings =====
    S = await rig.startGame({ hands: [['9H', '3D', '10H', 'KH', '4D', '6C', '5S', '3C'], ['9D', '10D', 'QH', 'KD', '4C', '6S', 'QC', '5C']], top: '9S', stock: ['3H', '4H', '5D', '6D', '7D'], cutCard: '5H', turn: 0 });
    const chain = [[0, '9H'], [1, '9D'], [0, '3D'], [1, '10D'], [0, '10H'], [1, 'QH'], [0, 'KH'], [1, 'KD'], [0, '4D'], [1, '4C'], [0, '6C'], [1, '6S']];
    const looks = [], first = {};
    for (let i = 0; i < chain.length; i++) {
      const [k, c] = chain[i];
      await shot(S[k], 'm00-before-' + i).catch(() => {});
      await tap(S[k], c); await sleep(40);
      if (i === 0) { first.mine = await flyInfo(S[k]); first.theirs = await flyInfo(S[1 - k]); await sleep(300); await shot(S[k], 'm01-mid-flight-mine'); await shot(S[1 - k], 'm01-mid-flight-theirs'); }
      if (i === 1) { first.mine2 = await flyInfo(S[k]); first.theirs2 = await flyInfo(S[1 - k]); }
      await quiet(k, c);
      looks.push({ a: await topLook(S[0]), b: await topLook(S[1]) });
    }
    ok(first.mine && Math.abs(first.mine.dur - 870) <= 12, 'my card: pop 100 ms + flight 500 ms + settle 270 ms in one smooth move', first.mine && first.mine.dur);
    ok(first.mine.kf.length === 4 && first.mine.kf[1].e === 'linear' && /^cubic/.test(first.mine.kf[2].e), 'the flight itself is a straight, linear line (no arc, no lift); only the settle eases out', first.mine.kf.map(k => k.e));
    ok(Math.abs(first.mine.sc[1] / first.mine.sc[0] - 1.2) < .02, 'my card pops to 1.2 times its size before it flies', first.mine.sc);
    ok(Math.abs(first.mine.kf[1].o * first.mine.dur - 100) < 5 && Math.abs(first.mine.kf[2].o * first.mine.dur - 600) < 5, 'the pop lasts 100 ms and the flight ends at 600 ms', first.mine.kf.map(k => k.o));
    const th = first.mine.rot[first.mine.rot.length - 1], th2 = first.mine2.rot[first.mine2.rot.length - 1];
    ok(th <= 0 && th >= -360 && first.mine.rot.every((r, i, a) => i === 0 || r <= a[i - 1] + 1e-6), 'it spins counter-clockwise only (the angle only ever goes down), no flip', first.mine.rot);
    ok(first.mine.kf.every(k => !/rotate[XY]|perspective|matrix3d/.test(k.t)), 'there is no 3D flip');
    ok(first.theirs && Math.abs(first.theirs.dur - 770) <= 12 && first.theirs.img === '9H.webp' && first.theirs.sc[0] < 1, 'the other phone sees the card arrive FACE UP (the real card, not a back), 500 ms + 270 ms', [first.theirs && first.theirs.dur, first.theirs && first.theirs.img]);
    ok(first.theirs.kf[1].e === 'linear' || first.theirs.kf[0].e === 'linear', 'and it also flies in a straight line', first.theirs.kf.map(k => k.e));
    ok(first.theirs2 && first.theirs2.img === '9D.webp' && first.theirs2.rot.every((r, i, a) => i === 0 || r <= a[i - 1] + 1e-6), 'the answer of the other player flies face up too, with the same spin direction', first.theirs2 && first.theirs2.rot);
    const hrs = looks.map(l => l.a.hr), xs = looks.map(l => l.a.hx), ys = looks.map(l => l.a.hy);
    ok(new Set(hrs).size >= 10, 'the 12 plays each landed at their own angle', hrs);
    ok(hrs.every(h => h >= -170 && h <= 90), 'all angles are within -170 and +90 degrees', hrs);
    ok(hrs.filter(h => h >= -90 && h <= 90).length >= 8, 'most of them within a quarter turn either side (the real app\'s spread)', hrs);
    ok(xs.concat(ys).every(v => Math.abs(v) <= .25 + 1e-9) && new Set(xs).size >= 10, 'each landing also drifts by up to a quarter card width, differently every time', [xs, ys]);
    ok(looks.every(l => l.a.hr === l.b.hr && l.a.hx === l.b.hx && l.a.hy === l.b.hy && l.a.c === l.b.c), 'both phones draw exactly the same heap');
    const heap = await S[0].evaluate(() => document.querySelectorAll('.mt-pile .mt-c').length); ok(heap <= 6, 'only the last 6 cards are drawn in the heap (the phone stays light)', heap);
    await shot(S[0], 'm02-messy-pile'); await shot(S[1], 'm02-messy-pile-other');

    // ===== 3. the spread =====
    { const t0 = await topLook(S[0]); let moves = 0; await S[0].route('**/duel/move', r => { moves++; r.continue(); });
      await S[0].click('.mt-pile'); await S[0].waitForSelector('#mtSpread'); await sleep(250); await shot(S[0], 'm03-spread-gathering'); await sleep(700); await shot(S[0], 'm03-spread');
      const o1 = await S[0].evaluate(() => [].map.call(document.querySelectorAll('#mtSpread .mt-c'), e => e.getBoundingClientRect().left | 0));
      eq(o1.length, 10, 'the last 10 played cards fan out'); eq(moves, 0, 'a tap on the pile sends nothing to the server');
      await sleep(500); const fp = await S[0].evaluate(() => { const f = document.querySelector('.mt-mid').getBoundingClientRect(); for (const [x, y] of [[f.left + 12, f.top + 12], [f.right - 12, f.top + 12], [f.left + 12, f.bottom - 12], [f.right - 12, f.bottom - 12], [f.left + f.width / 2, f.top + 14]]) { const e = document.elementFromPoint(x, y); if (e && !e.closest('.mt-scat .mt-c, .mt-pile, .mt-stock') && e.closest('#tdPadWrap')) return [x, y]; } return null; });
      ok(!!fp, 'there is bare felt to tap'); await S[0].mouse.click(fp[0], fp[1]); await sleep(900);
      const o2 = await S[0].evaluate(() => [].map.call(document.querySelectorAll('#mtSpread .mt-c'), e => e.getBoundingClientRect().left | 0));
      ok(o2.length === 10 && o2.some((v, i) => Math.abs(v - o1[i]) > 3), 'another tap shuffles them into new places', [o1, o2]); await shot(S[0], 'm03-spread-shuffled');
      // while it is open the next move still goes through at once (it closes first)
      const tm = Date.now(); await tap(S[0], '5S');
      await S[1].waitForFunction(() => _td.view.g.top === '5S', null, { timeout: 5000 }); ok(Date.now() - tm < 2500, 'a move made while the spread is open goes straight through', Date.now() - tm);
      await S[0].waitForSelector('#mtSpread', { state: 'detached', timeout: 2000 }); eq(await S[0].locator('.mt-pile.away').count(), 0, 'the spread closed and the cards are back on the pile'); await S[0].unroute('**/duel/move');
      await quiet(0, '5S'); const t1 = await topLook(S[0]); ok(t1.c === '5S' && t1.c !== t0.c, 'the new card is on top of a normal pile'); }
    await rig.endGame(S);

    // ===== 4. picking a card =====
    S = await rig.startGame({ hands: [['4H', '5D', 'KC'], ['9D', '10D', 'QH']], top: '9S', stock: ['3C', '4S', '5S', '6S'], cutCard: '5H', turn: 0 });
    ok(await S[0].evaluate(() => getComputedStyle(document.querySelector('.mt-stock b')).display === 'none') && await S[0].evaluate(() => !document.querySelector('.mt-cut')), 'the stock shows no count badge');
    { await S[0].click('.mt-stock'); await sleep(60);
      const pk = await S[0].evaluate(() => document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.mt-hand')).map(a => ({ dur: a.effect.getTiming().duration, tf: a.effect.getKeyframes().map(k => k.transform || ''), easing: a.effect.getTiming().easing })));
      ok(pk.length >= 1 && pk.some(a => Math.abs(a.dur - 430) <= 25), 'a picked card flies for about 430 ms', pk.map(a => a.dur));
      ok(pk.every(a => a.tf.every(t => !/rotate\((?!0deg)/.test(t))), 'with no rotation', pk.map(a => a.tf));
      await sleep(900); await shot(S[0], 'm04-after-pick'); }
    await rig.endGame(S);

    // ===== 5. the Ace =====
    S = await rig.startGame({ hands: [['AD', '5C', 'KC', '3H', '6H'], ['3C', 'KH', 'QH', 'JH', '10H']], top: '9S', stock: ['2D', '4S'], cutCard: '5H', turn: 0 });
    { const t0 = Date.now(); await tap(S[0], 'AD');
      await S[0].waitForSelector('#mtAsk.pick', { timeout: 3000 }); const dt = Date.now() - t0; ok(dt >= 180 && dt <= 600, 'the suit panel pops in about 230 ms after the Ace takes off', dt);
      await sleep(350); await shot(S[0], 'm05-ace-panel');
      const pn = await S[0].evaluate(() => { const e = document.querySelector('#mtAsk'), r = e.getBoundingClientRect(), f = document.querySelector('.mt-mid').getBoundingClientRect(), bs = [].map.call(e.querySelectorAll('button'), b => { const q = b.getBoundingClientRect(); return [(q.left + q.width / 2 - r.left) / r.width, (q.top + q.height / 2 - r.top) / r.height]; });
        return { w: r.width, h: r.height, cols: new Set(bs.map(b => b[0].toFixed(1))).size, rows: new Set(bs.map(b => b[1].toFixed(1))).size, inside: r.left >= f.left && r.top >= f.top && r.right <= f.right, bg: getComputedStyle(e).backgroundColor }; });
      ok(pn.cols === 2 && pn.rows === 2, 'the four glyphs sit in a 2 x 2 grid', pn); ok(pn.w >= 100 && pn.w < 190 && pn.inside, 'the panel is big enough to hit and sits on the table', pn); ok(/rgba/.test(pn.bg) && /,\s*0?\.\d+\)$/.test(pn.bg), 'it is translucent', pn.bg);
      await S[0].click('#mtAsk button[data-s="C"]'); await sleep(900);
      const big = await S[0].evaluate(() => { const b = document.querySelector('#mtAsk button.sel'); const m = new DOMMatrixReadOnly(getComputedStyle(b).transform); const o = [].filter.call(document.querySelectorAll('#mtAsk button:not(.sel)'), x => +getComputedStyle(x).opacity > .05 && new DOMMatrixReadOnly(getComputedStyle(x).transform).a > .2).length; return { sc: Math.hypot(m.a, m.b), others: o, r: document.querySelector('#mtAsk').getBoundingClientRect().toJSON(), br: b.getBoundingClientRect().toJSON() }; });
      ok(big.sc > 1.45 && big.sc < 1.75, 'the chosen suit grows to about 1.6 times', big.sc); eq(big.others, 0, 'and the other three have collapsed into it');
      ok(big.br.left >= big.r.left - 2 && big.br.right <= big.r.right + 2 && big.br.top >= big.r.top - 2 && big.br.bottom <= big.r.bottom + 2, 'the big glyph stays inside its panel', [big.br, big.r]);
      await S[1].waitForFunction(() => _td.view.g.ask === 'C' && _td.view.yourTurn, null, { timeout: 8000 }); await sleep(1700);
      for (const [nm, p] of [['asker', S[0]], ['asked', S[1]]]) { const a = await p.evaluate(() => { const e = document.querySelector('#mtAsk'); return e ? { suit: e.dataset.suit, label: e.querySelector('.mt-vh') ? e.querySelector('.mt-vh').textContent : '' } : null; }); ok(a && a.suit === 'C' && /Clubs/.test(a.label), 'the ' + nm + ' phone still shows the asked suit 2 seconds later', a); }
      await shot(S[0], 'm05-ace-persisted-asker'); await shot(S[1], 'm05-ace-persisted-asked');
      eq(await S[1].locator('#mtAsk button').count(), 0, 'the other phone shows a single glyph, no buttons');
      eq(await snd(S[1]).then(a => a.filter(x => x === 'mt_ask').length), 1, 'the ask tone plays once on the other phone');
      await tap(S[1], '3C'); await S[0].waitForFunction(() => !document.querySelector('#mtAsk'), null, { timeout: 4000 }); await S[1].waitForFunction(() => !document.querySelector('#mtAsk'), null, { timeout: 4000 }); ok(true, 'the suit panel goes away on both phones once a club is played'); }
    await rig.endGame(S);

    // ===== 6. the cut and the sounds =====
    for (const off of [false, true]) {
      S = await rig.startGame({ hands: [['7H', '4C', '3D', 'KC', '2S'], ['KD', 'QD', 'JD', '10D', '9D']], top: '9S', stock: ['5D', '6C'], cutCard: '5H', turn: 0 });
      for (const p of S) await p.evaluate(off => { localStorage.setItem('td_snd', off ? '0' : '1'); window.__snd.length = 0; }, off);
      const t0 = Date.now(); await tap(S[0], '7H');
      const seen = {}; let resAt = 0;
      for (let i = 0; i < 120 && !resAt; i++) { await sleep(50); const r = await S[1].evaluate(() => ({ tots: !!document.querySelector('#mtTots'), rev: document.querySelectorAll('.mt-fan.rev .mt-c').length, res: !!document.querySelector('.td-res') })); if (r.tots && !seen.tots) seen.tots = Date.now() - t0; if (r.rev === 4 && !seen.rev) seen.rev = Date.now() - t0; if (r.res) resAt = Date.now() - t0; if (i === 14 && !off) { await shot(S[1], 'm06-cut-reveal-loser'); await shot(S[0], 'm06-cut-reveal-winner'); } }
      ok(seen.rev && seen.tots && seen.rev < 1500, 'the hand flips up and the two circles appear right after the 7 lands' + (off ? ' (sound off)' : ''), seen);
      ok(resAt - Math.min(seen.rev, seen.tots) >= 1900 && resAt < 4800, 'the result waits about 2.1 seconds after that', [seen, resAt]);
      await sleep(80); const z = await S[1].evaluate(() => { const e = document.querySelector('.td-res'); return { zin: e.classList.contains('zin'), anim: getComputedStyle(e).animationName, dur: getComputedStyle(e).animationDuration }; }); ok(z.zin && /Zoom/i.test(z.anim) && parseFloat(z.dur) >= .4 && parseFloat(z.dur) <= .5, 'the result zooms in over about 450 ms', z);
      if (!off) { await sleep(500); await shot(S[1], 'm07-result-loser'); }
      await S[0].waitForSelector('.td-res'); await sleep(1000); if (!off) await shot(S[0], 'm07-result-winner');
      const a = (await snd(S[0])).filter(x => /^mt_/.test(x)), b = (await snd(S[1])).filter(x => /^mt_/.test(x));
      if (off) { eq(a.concat(b), [], 'with the sound switched off no game sound is played'); }
      else {
        ok(a.includes('mt_sword') && b.includes('mt_sword'), 'the sword sound plays on both phones when the 7 cuts', [a, b]); eq(a.filter(x => x === 'mt_sword').length + b.filter(x => x === 'mt_sword').length, 2, 'once on each');
        ok(b.includes('mt_lose') && !a.includes('mt_lose'), 'the loser hears the lose sound, the winner does not', [a, b]); ok(a.includes('mt_win') && !b.includes('mt_win'), 'the winner hears the cheer, the loser does not', [a, b]);
        ok(b.indexOf('mt_sword') < b.indexOf('mt_lose') && a.indexOf('mt_sword') < a.indexOf('mt_win'), 'the sword comes first, then the result sound');
        ok(!a.includes('mt_play') || a.indexOf('mt_play') < a.indexOf('mt_sword'), 'the cutter 7 does not play the ordinary card sound on top of the sword', a);
        for (const [nm, p] of [['A', S[0]], ['B', S[1]]]) { const dup = await p.evaluate(() => { const s = window.__snd.filter(x => /^mt_/.test(x.name)), bad = []; for (let i = 1; i < s.length; i++) for (let j = 0; j < i; j++) if (s[j].name === s[i].name && Math.abs(s[i].at - s[j].at) < 90) bad.push(s[i].name); return bad; }); eq(dup, [], nm + ': the same sound is never started twice within 90 ms'); }
        const lv = await S[1].evaluate(() => window.__snd.filter(x => /^mt_(sword|lose)$/.test(x.name)).map(x => [x.name, +x.gain.toFixed(2), +x.dur.toFixed(2)])); ok(lv.every(([nm, g, d]) => g > .3 && g <= 1 && d > .5), 'the sword and lose sounds play at sensible volume and length', lv);
      }
      await rig.endGame(S);
    }
    await S[0].evaluate(() => localStorage.setItem('td_snd', '1')); await S[1].evaluate(() => localStorage.setItem('td_snd', '1'));

    // ===== 6b. losing by quitting, and by the count, also sounds like a loss =====
    S = await rig.startGame({ hands: [['9H', '3D', '10H'], ['9D', '10D', 'QH']], top: '9S', stock: ['5D', '6D'], cutCard: '5H', turn: 0 });
    for (const p of S) await p.evaluate(() => { window.__snd.length = 0; });
    { const seat = await S[1].evaluate(() => _td.seat); const r = await rig.J('POST', '/duel/quit', { seat }, S[1]._tok); ok(r.s === 200, 'the quit was accepted');
      await S[1].waitForSelector('.td-res', { timeout: 10000 }); await S[0].waitForSelector('.td-res', { timeout: 10000 }); await sleep(900);
      const a = (await snd(S[0])).filter(x => /^mt_/.test(x)), b = (await snd(S[1])).filter(x => /^mt_/.test(x));
      ok(b.includes('mt_lose') && !b.includes('mt_win') && a.includes('mt_win') && !a.includes('mt_lose'), 'the player who quit hears the lose sound, the other hears the cheer', [a, b]); }
    await rig.toLobby();

    // ===== 7. speed with a slow processor =====
    S = await rig.startGame({ hands: [['9H', '3D', '10H', 'KH', '4D', '6C', '5S', '3C'], ['9D', '10D', 'QH', 'KD', '4C', '6S', 'QC', '5C']], top: '9S', stock: ['3H', '4H', '5D', '6D', '7D'], cutCard: '5H', turn: 0 });
    { const cdp = await S[0].context().newCDPSession(S[0]); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await S[0].evaluate(() => { window.__fr = []; let l = performance.now(); const f = t => { window.__fr.push(t - l); l = t; if (window.__frOn) requestAnimationFrame(f); }; window.__frOn = true; requestAnimationFrame(f); });
      for (const [k, c] of chain.slice(0, 6)) { await tap(S[k], c); await S[1 - k].waitForFunction(c => _td.view.g.top === c, c, { timeout: 12000 }); await sleep(1100); }
      await S[0].click('.mt-pile'); await S[0].waitForSelector('#mtSpread'); await sleep(1100); await S[0].evaluate(() => mtSpreadClose()); await sleep(500);
      const fr = await S[0].evaluate(() => { window.__frOn = false; return window.__fr.slice(3); }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      fr.sort((a, b) => a - b); const p50 = fr[Math.floor(fr.length * .5)], p95 = fr[Math.floor(fr.length * .95)], mx = fr[fr.length - 1];
      console.log('  4x slower processor: ' + fr.length + ' frames, median ' + p50.toFixed(1) + ' ms, 95th percentile ' + p95.toFixed(1) + ' ms, worst ' + mx.toFixed(1) + ' ms');
      ok(fr.length > 60 && p50 < 20 && p95 < 50 && mx < 200, 'with the processor 4 times slower the cards still move smoothly', { p50, p95, mx, n: fr.length }); }
    // transform / opacity only: no layout (width, height, left, top, margin) is ever animated by the card motion
    { const bad = await S[0].evaluate(() => { const props = []; document.getAnimations().forEach(a => { try { const t = a.effect.target; if (!t || !t.closest || !t.closest('.mt-mid, .mt-hand, .mt-fan, .mt-fly-ov')) return; a.effect.getKeyframes().forEach(k => Object.keys(k).forEach(p => { if (/^(width|height|left|top|right|bottom|margin|padding|fontSize)/.test(p)) props.push(p + ' on ' + t.className); })); } catch (_) {} }); return props; }); eq(bad, [], 'no layout property is animated (only transform and opacity)'); }
    ok(rig.errs.length === 0, 'no script errors on either phone', rig.errs.slice(0, 3));
    console.log('all ' + n + ' checks pass');
  } catch (e) { console.error('FAIL', e.message); console.error(rig.errs.slice(0, 6)); console.error(rig.log().split('\n').slice(-12).join('\n')); process.exitCode = 1; }
  await rig.stop(); setTimeout(() => process.exit(process.exitCode || 0), 300);
})();
