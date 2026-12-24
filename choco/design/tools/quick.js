// quick.js  <pagefile...>   -> shots/_q-<name>.png (390x844 @2x) and compare/<name>.png when a ref exists
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
const ROOT = path.join(__dirname, '..');
(async () => {
  const names = process.argv.slice(2); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  for (const n of names) {
    const p = await ctx.newPage(); const [dir, name] = n.includes('/') ? n.split('/') : ['pages', n];
    await p.goto(`file://${ROOT}/${dir}/${name}.html`); await p.waitForTimeout(500);
    await p.screenshot({ path: `${ROOT}/shots/_q-${dir}-${name}.png` });
    await p.close();
  }
  await b.close();
})();
