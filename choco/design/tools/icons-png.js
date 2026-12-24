const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
const ROOT = path.join(__dirname, '..');
(async () => {
  const b = await chromium.launch();
  for (const [svg, base] of [['app-icon', 'app-icon'], ['app-icon-rounded', 'app-icon-rounded'], ['logo-nav', 'logo-nav']]) {
    for (const s of [192, 512]) {
      const ctx = await b.newContext({ viewport: { width: s, height: s }, deviceScaleFactor: 1 }); const p = await ctx.newPage();
      const data = fs.readFileSync(path.join(ROOT, 'art', svg + '.svg'), 'utf8');
      await p.setContent(`<html><body style="margin:0;background:transparent"><div style="width:${s}px;height:${s}px">${data.replace('<svg', `<svg style="width:${s}px;height:${s}px;display:block"`)}</div></body></html>`);
      await p.waitForTimeout(150);
      await p.screenshot({ path: path.join(ROOT, 'art', `${base}-${s}.png`), omitBackground: true }); await ctx.close();
    }
  }
  await b.close();
})();
