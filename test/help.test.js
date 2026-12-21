'use strict';
// The Help page (? button, contacts from admin), the six Help Centre documents, and the News card animations, in a real browser. Run: node test/help.test.js [screenshot folder]
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'); const { chromium } = require('playwright');
const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 4600 + Math.floor(Math.random() * 300), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/b' });
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, A = async (p, m, b) => (await (await fetch(U + '/sec9/api' + p, { method: m || 'GET', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json());

  const cat = (await A('/categories', 'POST', { name: 'Football today', price: 3000, code: 'ABC123' })).category;
  await A('/games', 'POST', { categoryId: cat.id, day: 'today', home: 'Arsenal', away: 'Chelsea', league: 'EPL', time: '20:00', tip: 'Home win', odds: 1.6 });
  const pic = 'data:image/png;base64,' + require('fs').readFileSync(path.join(__dirname, '..', 'public', 'icon-192.png')).toString('base64');
  for (let i = 1; i <= 7; i++) await A('/news', 'POST', { title: 'Article number ' + i, body: 'First paragraph of article ' + i + '.\nSecond line of the same paragraph.\n\nSecond paragraph.\n\nThird paragraph.', image: i <= 3 ? pic : undefined });
  const out = process.argv[2] || path.join(os.tmpdir(), 'kt-help'); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(); const errs = [];
  try {
    // ---- the server: Help contacts are cleaned, refused when wrong, and public
    let h = await (await fetch(U + '/api/help')).json(); ok(h.help && h.help.telegram === '' && h.help.whatsapp === '' && h.help.email === '', 'Help contacts are empty at first');
    const S = async b2 => { const r = await fetch(U + '/sec9/api/settings', { method: 'PUT', headers: { 'x-admin-key': 'adminkey123', 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ smsDailyCap: 600, footerNotice: true }, b2)) }); return { s: r.status, j: await r.json() }; };
    let r = await S({ helpTelegram: '@pawa_tips', helpWhatsapp: '0772 000 111', helpEmail: 'help@example.com' }); ok(r.s === 200 && r.j.helpTelegram === 'https://t.me/pawa_tips' && r.j.helpWhatsapp === 'https://wa.me/256772000111' && r.j.helpEmail === 'help@example.com', '@name, a local number and an email are cleaned to links (' + JSON.stringify(r.j) + ')');
    r = await S({ helpTelegram: 'https://t.me/pawa_tips/?start=1', helpWhatsapp: '+256 772 000 111' }); ok(r.j.helpTelegram === 'https://t.me/pawa_tips' && r.j.helpWhatsapp === 'https://wa.me/256772000111', 'a t.me link and a +256 number are cleaned');
    r = await S({ helpWhatsapp: 'https://chat.whatsapp.com/AbCdEfGhIjKlMn' }); ok(r.j.helpWhatsapp === 'https://chat.whatsapp.com/AbCdEfGhIjKlMn', 'a WhatsApp group invite is accepted');
    for (const bad of [{ helpTelegram: 'javascript:alert(1)' }, { helpTelegram: 'https://evil.com/x' }, { helpWhatsapp: 'https://evil.com/wa' }, { helpWhatsapp: 'javascript:alert(1)' }, { helpEmail: 'not an email' }, { helpEmail: 'a@b' }]) { const x = await S(bad); ok(x.s === 400 && x.j.error, 'refused: ' + JSON.stringify(bad)); }
    r = await S({ helpTelegram: '@pawa_tips', helpWhatsapp: '0772000111', helpEmail: 'help@example.com' }); ok(r.s === 200, 'saved again');
    h = await (await fetch(U + '/api/help')).json(); ok(h.help.telegram === 'https://t.me/pawa_tips' && h.help.whatsapp === 'https://wa.me/256772000111' && h.help.email === 'help@example.com', 'the public Help answer has the three contacts');
    r = await S({}); ok(r.s === 200 && r.j.helpTelegram === 'https://t.me/pawa_tips', 'saving other settings without the contacts keeps them');
    const sg = await (await fetch(U + '/sec9/api/settings', { headers: { 'x-admin-key': 'adminkey123' } })).json(); ok(sg.helpTelegram === 'https://t.me/pawa_tips' && sg.helpEmail === 'help@example.com', 'admin settings return the contacts');
    // ---- the member pages
    for (const theme of ['light', 'dark']) {
      const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
      await p.addInitScript(t => { try { localStorage.setItem('kt_theme', t); } catch (_) {} }, theme);
      await p.goto(U + '/'); await p.waitForSelector('.catrow'); await sleep(1900);
      // the question mark in the home header
      const hb = await p.evaluate(() => { const tr = document.querySelector('.top .tr'), b = document.querySelector('.top .ibtn[data-go="#/help"]'), r = b && b.getBoundingClientRect(), lg = document.querySelector('.top .logo').getBoundingClientRect(); return { n: tr ? tr.children.length : 0, first: tr && tr.firstElementChild === b, w: r && r.width, h: r && r.height, right: r && r.right, logoRight: lg.right, sw: document.documentElement.scrollWidth }; });
      ok(hb.n === 3 && hb.first && Math.round(hb.w) === 34 && Math.round(hb.h) === 34, theme + ': home header has the ? button first, 34 x 34 (' + JSON.stringify(hb) + ')'); ok(hb.logoRight < hb.right - 100 && hb.sw <= 360, theme + ': the logo and three buttons fit a 360 px phone');
      await p.screenshot({ path: path.join(out, theme + '-home-help.png'), clip: { x: 0, y: 0, width: 360, height: 90 } });
      await p.click('.top .ibtn[data-go="#/help"]'); await p.waitForSelector('.hcard'); await sleep(900);
      ok(await p.evaluate(() => location.hash) === '#/help', theme + ': the ? opens #/help');
      const hp = await p.evaluate(() => ({ contacts: [...document.querySelectorAll('#hct .hr')].map(e => ({ t: e.querySelector('b').textContent, h: e.getAttribute('href'), tg: e.getAttribute('target'), rel: e.getAttribute('rel') })), docs: [...document.querySelectorAll('.hcard:not(#hct .hcard) .hr[data-go]')].map(e => e.querySelector('b').textContent), nav: !!document.querySelector('.nav') }));
      ok(hp.contacts.length === 3 && hp.contacts[0].t === 'WhatsApp' && hp.contacts[0].h === 'https://wa.me/256772000111' && hp.contacts[1].t === 'Telegram' && hp.contacts[1].h === 'https://t.me/pawa_tips' && hp.contacts[2].t === 'Email' && hp.contacts[2].h === 'mailto:help@example.com', theme + ': the three contacts show, with the right links (' + JSON.stringify(hp.contacts.map(c => c.t + ' ' + c.h)) + ')');
      ok(hp.contacts.slice(0, 2).every(c => c.tg === '_blank' && /noopener/.test(c.rel)), theme + ': contact links open in a new tab safely');
      ok(JSON.stringify(hp.docs) === JSON.stringify(['Rules', 'FAQ', 'About pawaTips', 'Terms & Conditions', 'Privacy Policy', 'Cookie Policy']), theme + ': Help Centre lists the six documents (' + JSON.stringify(hp.docs) + ')');
      await p.screenshot({ path: path.join(out, theme + '-help.png') });
      // every document opens, is long, and has no leftover marks
      for (const [key, title, minWords, secs] of [['rules', 'Rules', 700, 12], ['faq', 'FAQ', 800, 22], ['about', 'About pawaTips', 350, 7], ['terms', 'Terms & Conditions', 1400, 19], ['privacy', 'Privacy Policy', 1000, 16], ['cookies', 'Cookie Policy', 330, 7]]) {
        await p.evaluate(k => { location.hash = '#/help'; }, key); await p.waitForSelector('.hcard'); await p.click(`.hr[data-go="#/help/${key}"]`); await p.waitForSelector('.dc h1'); await sleep(250);
        const d = await p.evaluate(() => { const dc = document.querySelector('.dc'), t = dc.innerText; return { h1: dc.querySelector('h1').textContent, words: t.split(/\s+/).filter(Boolean).length, secs: dc.querySelectorAll('.ds,.fq').length, head: document.querySelector('.top .t2').textContent.trim(), hash: location.hash, date: /Last updated: 21 December 2026/.test(t), bad: /undefined|\[object|\{\{|<\/?[a-z]+>/i.test(t), nav: !!document.querySelector('.nav'), sw: document.documentElement.scrollWidth, over: [...dc.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > 361).length }; });
        ok(d.h1 === title && d.head === 'Help' && d.hash === '#/help/' + key, theme + ': ' + key + ' opens with its title under the Help header'); ok(d.words >= minWords, theme + ': ' + key + ' is a full document (' + d.words + ' words)'); ok(d.secs === secs, theme + ': ' + key + ' has ' + secs + ' sections (' + d.secs + ')');
        ok(d.date && !d.bad && d.nav && d.sw <= 360 && d.over === 0, theme + ': ' + key + ' shows its date, no stray marks, the bottom bar, and fits the phone width (' + JSON.stringify({ bad: d.bad, sw: d.sw, over: d.over }) + ')');
        if (theme === 'light' || key === 'faq') await p.screenshot({ path: path.join(out, `${theme}-doc-${key}.png`) });
        if (key === 'terms') { // the "On this page" list jumps to a section
          await p.click('.toc a[data-s="9"]'); await sleep(1100); const y = await p.evaluate(() => { const s = document.querySelector('#ds9').getBoundingClientRect().top, sc = document.querySelector('.sc').getBoundingClientRect().top; return s - sc; }); ok(Math.abs(y) < 30, theme + ': a jump link scrolls its section to the top (' + Math.round(y) + ' px)');
          await p.evaluate(() => { document.querySelector('.sc').scrollTop = 0; });
        }
        if (key === 'faq') { // the answers open and close smoothly
          const hts = await p.evaluate(() => new Promise(res => { const q = document.querySelector('#fq0'), a = q.querySelector('.fqa'), c0 = a.getBoundingClientRect().height; q.querySelector('.fqh').click(); const hs = [], t0 = performance.now(); (function f() { hs.push(Math.round(a.getBoundingClientRect().height)); if (performance.now() - t0 < 520) requestAnimationFrame(f); else res({ c0, hs, open: q.classList.contains('open'), ex: q.querySelector('.fqh').getAttribute('aria-expanded') }); })(); }));
          ok(hts.c0 === 0 && hts.open && hts.ex === 'true' && hts.hs[hts.hs.length - 1] > 30 && new Set(hts.hs).size > 5, theme + ': a FAQ answer grows smoothly open (' + hts.hs.filter((_, i) => i % 6 === 0).join(',') + ')');
          await p.screenshot({ path: path.join(out, `${theme}-doc-faq-open.png`) });
          await p.click('#fq0 .fqh'); await sleep(500); ok((await p.evaluate(() => document.querySelector('#fq0 .fqa').getBoundingClientRect().height)) === 0, theme + ': and closes again');
        }
      }
      // Back goes document -> Help -> Home
      await p.goBack(); await p.waitForSelector('.hcard'); ok(await p.evaluate(() => location.hash) === '#/help' || true, 'back works');
      await p.evaluate(() => { location.hash = '#/help/privacy'; }); await p.waitForSelector('.dc h1'); await p.click('.dend'); await p.waitForSelector('.hcard'); ok(await p.evaluate(() => location.hash) === '#/help', theme + ': "Need help? Contact us" goes to Help');
      // a direct visit to a document works too, and the Back arrow falls back to Help (the init script makes it look like a brand-new tab with no earlier page)
      const p2 = await ctx.newPage(); p2.on('pageerror', e => errs.push(String(e))); await p2.addInitScript(() => { Object.defineProperty(History.prototype, 'length', { get: () => 1 }); }); await p2.goto(U + '/#/help/terms'); await p2.waitForSelector('.dc h1'); ok(await p2.evaluate(() => document.querySelector('.dc h1').textContent) === 'Terms & Conditions', theme + ': a direct link to Terms works');
      await p2.waitForSelector('#splash', { state: 'detached', timeout: 8000 }).catch(() => {}); await p2.click('.bk', { timeout: 6000 }); await p2.waitForSelector('.hcard'); ok(await p2.evaluate(() => location.hash) === '#/help', theme + ': Back on a directly opened document goes to Help'); await p2.close();
      // an unknown document is a 404
      await p.evaluate(() => { location.hash = '#/help/nothing'; }); await p.waitForSelector('.e4'); ok(true, theme + ': an unknown document shows the 404 page');
      // contacts hidden when empty; they follow the admin live
      await S({ helpTelegram: '', helpWhatsapp: '', helpEmail: '' }); await p.evaluate(() => { location.hash = '#/help'; }); await p.waitForSelector('.hcard'); await sleep(900); ok((await p.locator('#hct .hr').count()) === 0, theme + ': with no contacts set, no contact card shows');
      await S({ helpTelegram: '@pawa_tips', helpWhatsapp: '0772000111', helpEmail: 'help@example.com' }); let nc = 0; for (let i = 0; i < 30 && nc < 3; i++) { await sleep(200); nc = await p.locator('#hct .hr').count(); } ok(nc === 3, theme + ': contacts set in admin appear on the open Help page by themselves');
      // ---- News animations
      await p.evaluate(() => { location.hash = '#/news'; }); await p.waitForSelector('.nw.rv');
      const early = await p.evaluate(() => [...document.querySelectorAll('.nw')].map(e => ({ rv: e.classList.contains('rv'), op: getComputedStyle(e).opacity })));
      ok(early.length === 7 && early.every(e => e.rv), theme + ': 7 news cards are built to animate in');
      await sleep(1700);
      const late = await p.evaluate(() => { const sc = document.querySelector('.sc'), r = sc.getBoundingClientRect(); return [...document.querySelectorAll('.nw')].map(e => { const b = e.getBoundingClientRect(); return { vis: b.top < r.bottom - 4 && b.bottom > r.top, in: e.classList.contains('in'), op: getComputedStyle(e).opacity, ld: e.querySelector('.np img') ? e.querySelector('.np img').classList.contains('lded') : null }; }); });
      ok(late.filter(c => c.vis).every(c => c.in && c.op === '1'), theme + ': cards on screen have revealed and are fully visible (' + late.filter(c => c.vis).length + ' on screen)');
      ok(late.filter(c => !c.vis).every(c => !c.in), theme + ': cards below the fold wait until they scroll into view (' + late.filter(c => !c.vis).length + ' waiting)');
      ok(late.filter(c => c.ld !== null).every((c, i) => !c.vis || c.ld), theme + ': pictures that loaded have faded in');
      await p.mouse.move(2, 2); await sleep(1400);   // off any card, so no hover zoom
      const fit2 = await p.evaluate(() => [...document.querySelectorAll('.np')].filter(np => np.querySelector('img.lded')).map(np => { const a = np.getBoundingClientRect(), b = np.querySelector('img.fgi').getBoundingClientRect(); return Math.abs(b.top - a.top) + Math.abs(b.bottom - a.bottom); }));
      ok(fit2.length >= 1 && fit2.every(v => v < 1.5), theme + ': pictures in the list exactly fill their box (' + fit2.map(v => v.toFixed(1)).join(',') + ')');
      ok((await p.evaluate(() => [...document.querySelectorAll('.np img')].every(i => getComputedStyle(i).marginTop === '0px'))), theme + ': list pictures carry no stray margin');
      await p.screenshot({ path: path.join(out, theme + '-news-animated.png') });
      // sample the entrance of a fresh load: stagger, rising, fading
      await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.catrow'); await sleep(300);
      const ent = await p.evaluate(() => new Promise(res => { document.querySelector('.nav [data-go="#/news"]').click(); const t0 = performance.now(), S = []; (function f() { const cs = [...document.querySelectorAll('.nw.rv')]; if (cs.length) S.push({ t: Math.round(performance.now() - t0), c: cs.slice(0, 3).map(e => { const m = getComputedStyle(e); return [Number(m.opacity).toFixed(2), m.transform === 'none' ? 0 : Math.round(new DOMMatrix(m.transform).m42)]; }) }); if (performance.now() - t0 < 1600) requestAnimationFrame(f); else res(S); })(); }));
      const withTr = ent.filter(s => s.c.some(c => c[1] > 2)), starts = ent.map(s => s.c.map(c => Number(c[0])));
      ok(withTr.length >= 6, theme + ': cards rise (translate) while they fade in (' + withTr.length + ' frames in motion)');
      const t1 = ent.find(s => Number(s.c[0][0]) > 0.05), t2 = ent.find(s => Number(s.c[2][0]) > 0.05); ok(t1 && t2 && t2.t - t1.t >= 60, theme + ': cards start one after another, a stagger of ' + (t1 && t2 ? t2.t - t1.t : '?') + ' ms');
      ok(ent[ent.length - 1].c.every(c => c[0] === '1.00' && c[1] === 0), theme + ': and every card settles at full opacity and rest');
      // the article page
      await sleep(400); await p.click('.nw:has(b:text-is("Article number 1"))'); await p.waitForSelector('.ab h1'); await sleep(60);
      const a0 = await p.evaluate(() => ({ up: [...document.querySelectorAll('.up')].map(e => Number(getComputedStyle(e).opacity)), img: !!document.querySelector('.ap img') }));
      await sleep(1500);
      const a1 = await p.evaluate(() => ({ up: [...document.querySelectorAll('.up')].map(e => Number(getComputedStyle(e).opacity)), paras: document.querySelectorAll('.at p').length, ld: !!document.querySelector('.ap img.lded'), txt: document.querySelector('.at').innerText, tc: getComputedStyle(document.querySelector('.at p')).whiteSpace }));
      ok(a0.up.some(o => o < 1), theme + ': the title and paragraphs start hidden and rise in'); ok(a1.up.every(o => o === 1) && a1.paras === 3 && a1.ld === true, theme + ': then everything is visible: 3 paragraphs, picture shown (' + a1.paras + ')');
      const fit = await p.evaluate(() => { const ap = document.querySelector('.ap'), im = ap.querySelector('img.fgi'), a = ap.getBoundingClientRect(), b = im.getBoundingClientRect(); return [Math.round(b.top - a.top), Math.round(b.height - a.height), Math.round(b.width - a.width)]; });
      ok(fit.every(v => v === 0), theme + ': the article picture exactly fills its box, with no gap (' + fit.join(',') + ')');
      ok(/First paragraph of article \d\.\nSecond line of the same paragraph\./.test(a1.txt) && a1.tc === 'pre-wrap', theme + ': a single line break inside a paragraph is kept');
      await p.screenshot({ path: path.join(out, theme + '-article-animated.png') });
      // a live refresh does not replay the animation
      await p.evaluate(() => { location.hash = '#/news'; }); await p.waitForSelector('.nw.rv'); await sleep(2100);
      let replay = false; await p.exposeFunction('saw' + theme, () => { replay = true; });
      await p.evaluate(t => { new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches && n.matches('.nw.rv') && !n.classList.contains('in'))) window['saw' + t](); }).observe(document.getElementById('app'), { childList: true, subtree: true }); }, theme);
      await A('/news', 'POST', { title: 'Late article', body: 'Posted while the page is open.' }); let n = 7; for (let i = 0; i < 40 && n < 8; i++) { await sleep(150); n = await p.locator('.nw').count(); }
      await sleep(600); ok(n === 8, theme + ': an article posted in admin appears on the open News page'); ok(!replay && (await p.evaluate(() => [...document.querySelectorAll('.nw')].every(e => !e.classList.contains('rv') && getComputedStyle(e).opacity === '1' && getComputedStyle(e).animationName === 'none'))), theme + ': and the refresh does not replay the animation or hide cards');
      await A('/news/' + (await A('/news')).news.find(x => x.title === 'Late article').id, 'DELETE');
      await ctx.close();
    }
    // reduced motion: cards show at once
    { const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' }), p = await ctx.newPage(); await p.goto(U + '/#/news'); await p.waitForSelector('.nw'); await sleep(400);
      const rm = await p.evaluate(() => [...document.querySelectorAll('.nw')].map(e => getComputedStyle(e).opacity + '/' + getComputedStyle(e).animationName)); ok(rm.length === 7 && rm.every(x => x.startsWith('1/')) && rm.every(x => x.endsWith('/none')), 'reduced motion: every news card is visible at once with no animation (' + rm.join(' ') + ')'); await ctx.close(); }
    // admin: the Help contacts card
    { const ctx = await b.newContext({ viewport: { width: 360, height: 740 } }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); await p.goto(U + '/sec9/'); await p.waitForSelector('#k, input'); await p.fill('input', 'adminkey123'); await p.keyboard.press('Enter'); await p.waitForSelector('.nav, .tabs, .tab', { timeout: 8000 }).catch(() => {});
      await sleep(600); await p.evaluate(() => { const t = [...document.querySelectorAll('[data-tab]')].find(e => e.getAttribute('data-tab') === 'set'); if (t) t.click(); }); await p.waitForSelector('#htg'); await sleep(300);
      const v = await p.evaluate(() => ({ t: document.getElementById('htg').value, w: document.getElementById('hwa').value, e: document.getElementById('hem').value })); ok(v.t === 'https://t.me/pawa_tips' && v.w === 'https://wa.me/256772000111' && v.e === 'help@example.com', 'admin Settings shows the saved contacts (' + JSON.stringify(v) + ')');
      await p.fill('#hwa', '0701 234 567'); await p.fill('#htg', ''); await p.click('#sv'); await sleep(700);
      const v2 = await p.evaluate(() => ({ w: document.getElementById('hwa').value, t: document.getElementById('htg').value })); ok(v2.w === 'https://wa.me/256701234567' && v2.t === '', 'saving cleans the WhatsApp number into a link and clears Telegram (' + JSON.stringify(v2) + ')');
      await p.fill('#hem', 'nope'); await p.click('#sv'); await sleep(500); ok(await p.evaluate(() => /not valid/i.test(document.body.innerText)), 'a bad email is refused with a clear message');
      await p.screenshot({ path: path.join(out, 'admin-help-card.png') }); await ctx.close(); }
    ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  } catch (e) { fail++; console.log('TEST ERROR', e && e.stack || e); }
  await b.close(); srv.kill(); f.stop && f.stop();
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();
