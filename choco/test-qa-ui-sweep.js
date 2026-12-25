'use strict';
// QA sweep: every member page, both countries, at 320 / 390 / 430 px and a short 360x640 phone, on the REAL server with a seeded member.
// Reports overflow, clipped text, tap targets < 40 px, missing names/labels/alt, blurry images (DPR 2), wrong-language text, contrast, console errors, failed / slow requests.
// Usage: NODE_PATH=$(npm root -g) node test-qa-ui-sweep.js [ug|ci] [out.json]
const fs = require('fs'), L = require('./test-qa-lib'), { AUDIT } = require('./test-qa-audit');
const only = process.argv[2], OUT = process.argv[3] || '/tmp/claude-0/s/928644339500/scratchpad/qa/sweep-' + (only || 'all') + '.json';
const SIZES = [[320, 640, 2], [390, 844, 2], [430, 932, 3], [360, 640, 2]];
(async () => {
  const qa = await L.start(), res = {}; const h = qa.h;
  try {
    for (const rk of ['ug', 'ci']) {
      if (only && only !== rk) continue;
      const main = await qa.seed(rk, rk === 'ug' ? 1 : 2);
      const orders = (await h.get(main, '/orders')).j.orders, notes = (await h.get(main, '/notifications')).j.notifications, tx = (await h.get(main, '/transactions')).j.transactions;
      const PAGES = [['home'], ['shop'], ['product', { key: main.prods[0].key }], ['product', { key: main.prods[1].key }], ['orders'], ['order', { id: orders[0].id }], ['profile'], ['spin'], ['rewards'], ['deposit'], ['withdraw'], ['transactions'], ['transaction', { id: tx[0].id }], ['bank'], ['team'], ['vip'], ['checkin'], ['giftcode'], ['points'], ['redeem'],
        ['salary', { period: 'weekly' }], ['salary', { period: 'monthly' }], ['salary', { period: 'annual' }], ['notifications'], ['notification', { id: notes[0].id }], ['help'], ['settings'], ['profileedit'], ['changepw'], ['pinset'], ['about'], ['rules'], ['terms'], ['privacy'], ['appdownload']];
      for (const [w, hh, dpr] of SIZES) {
        const p = await qa.page({ member: main, width: w, height: hh, dpr, wait: 3200 });
        await p.evaluate(() => { try { closeAnnouncement && closeAnnouncement(); } catch (_) {} try { uiDialogClose(false); } catch (_) {} });
        for (const [name, params] of PAGES) {
          const key = rk + ' ' + w + 'x' + hh + ' ' + name + (params && params.period ? ':' + params.period : params && params.key ? ':' + params.key : '');
          try {
            await p.evaluate(([n, pr]) => { uiGo(n, pr, { fast: true }); }, [name, params || null]); await p.waitForTimeout(1100);
            const cur = await p.evaluate(() => UI.cur); const a = await p.evaluate(AUDIT, { lang: rk === 'ci' ? 'fr' : 'en', dpr });
            a.cur = cur; res[key] = a;
            if (w === 390 || (w === 320 && ['home', 'withdraw', 'deposit', 'product'].includes(name))) await qa.shot(p, 'sweep-' + rk + '-' + w + '-' + name + (params && params.period ? '-' + params.period : ''));
          } catch (e) { res[key] = { error: String(e).slice(0, 200) }; }
        }
        res[rk + ' ' + w + 'x' + hh + ' LOG'] = { errors: p.qa.errors, consoleErr: p.qa.consoleErr, warns: p.qa.warns.slice(0, 10), bad: p.qa.bad, slow: p.qa.slow.slice(0, 30), failed: p.qa.failed };
        await p._ctx.close();
      }
    }
  } catch (e) { console.error(e); } finally { fs.writeFileSync(OUT, JSON.stringify(res, null, 1)); await qa.stop(); console.log('wrote', OUT, Object.keys(res).length); }
})();
