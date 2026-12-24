// shoot.js [--only a,b] [--skel] [--fr] [--full]
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const only = (args.find(a => a.startsWith('--only=')) || '').replace('--only=', '').split(',').filter(Boolean);
const flag = (f) => args.includes(f);
const list = (d) => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.html')).map(f => f.replace('.html', '')).filter(n => !only.length || only.includes(n));
(async () => {
  const b = await chromium.launch();
  const mk = async () => (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }));
  const ctx = await mk();
  const jobs = [];
  for (const n of list('pages')) jobs.push(['pages', n]);
  if (!flag('--noFr')) for (const n of list('fr')) jobs.push(['fr', n]);
  for (const [dir, n] of jobs) {
    const p = await ctx.newPage();
    const out = dir === 'fr' ? 'shots/fr' : 'shots';
    fs.mkdirSync(path.join(ROOT, out), { recursive: true }); fs.mkdirSync(path.join(ROOT, 'shots/full'), { recursive: true }); fs.mkdirSync(path.join(ROOT, 'shots/skel'), { recursive: true }); fs.mkdirSync(path.join(ROOT, 'shots/fr/full'), { recursive: true });
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(`file://${ROOT}/${dir}/${n}.html`); await p.waitForTimeout(350);
    await p.evaluate(() => { document.querySelectorAll('[data-since]').forEach(e => { }); });
    await p.screenshot({ path: path.join(ROOT, out, n + '.png') });
    if (!flag('--noFull')) {
      const h = await p.evaluate(() => Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)));
      if (h > 860) { await p.setViewportSize({ width: 390, height: Math.min(h, 3400) }); await p.waitForTimeout(150); await p.screenshot({ path: path.join(ROOT, dir === 'fr' ? 'shots/fr/full' : 'shots/full', n + '.png') }); }
    }
    if (dir === 'pages' && !flag('--noSkel')) {
      await p.setViewportSize({ width: 390, height: 844 });
      await p.goto(`file://${ROOT}/${dir}/${n}.html?skel=1`); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(ROOT, 'shots/skel', n + '.png') });
    }
    await p.close();
  }
  await b.close(); console.log('shots done', jobs.length);
})();
