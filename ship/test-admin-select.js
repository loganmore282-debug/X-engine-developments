// The admin panel lets the owner select and copy text; the member app stays locked. Real browser, built files, no server needed.
// Needs NODE_PATH=$(npm root -g).
const path = require('path'), { pathToFileURL } = require('url');
const D = process.env.APPDIR || __dirname;
const results = []; const check = (n, ok, x) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  -- ' + x : '')); };
(async () => {
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errs = [];
  const probe = async (file) => {
    const ctx = await br.newContext({ viewport: { width: 390, height: 780 }, serviceWorkers: 'block' }); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(file + ': ' + e.message));
    await p.goto(pathToFileURL(path.join(D, file, 'index.html')).href); await p.waitForTimeout(1500);
    const r = await p.evaluate(() => {
      const el = [...document.querySelectorAll('body *')].find(e => e.children.length === 0 && (e.textContent || '').trim().length > 6 && e.offsetParent !== null && getComputedStyle(e).userSelect !== 'none') || document.body;
      const mk = t => { const ev = new Event(t, { cancelable: true, bubbles: true }); el.dispatchEvent(ev); return ev.defaultPrevented; };
      const rg = document.createRange(); rg.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
      return { selectstartBlocked: mk('selectstart'), copyBlocked: mk('copy'), menuBlocked: mk('contextmenu'), selected: s.toString().length, allow: document.documentElement.getAttribute('data-allow-select') };
    });
    await ctx.close(); return r;
  };
  const a = await probe('admin'); const u = await probe('user');
  check('admin: marked data-allow-select', a.allow === '1');
  check('admin: text can be selected', a.selected > 0 && !a.selectstartBlocked, JSON.stringify(a));
  check('admin: copy is not blocked', !a.copyBlocked);
  check('admin: the context menu is not blocked', !a.menuBlocked);
  check('member app: selection stays blocked', u.selectstartBlocked, JSON.stringify(u));
  check('member app: copy stays blocked', u.copyBlocked);
  check('member app: context menu stays blocked', u.menuBlocked);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await br.close(); const bad = results.filter(x => !x).length; console.log(bad ? 'FAILED ' + bad : 'all ' + results.length + ' checks pass'); process.exit(bad ? 1 : 0);
})();
