// iconsheet.js -> compare/icons-v2.png : reference crops (left) vs ours (right) at matched zoom, then every icon at 24 and 48 px
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'); const TMP = path.join(ROOT, 'compare', '_tmp'); fs.mkdirSync(TMP, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 3.6, reducedMotion: 'reduce' });
  const shots = [
    ['profile', '.qa-card', 'qa', 'Quick Access tiles (profile)'], ['profile', '.w-stats', 'stats', 'Wallet stat circles'],
    ['home', '.qa-home', 'hq', 'Home quick actions (circles)'], ['home', '.tiles', 'tiles', 'Home tile grid'],
    ['profile', '.bnav', 'nav', 'Bottom nav (filled glyphs)'],
  ];
  for (const [pg, sel, key] of shots) {
    const p = await ctx.newPage(); await p.goto(`file://${ROOT}/pages/${pg}.html`); await p.waitForTimeout(300);
    await p.addStyleTag({ content: key === 'nav' ? '.fab-wrap{display:none!important}' : '.bnav-wrap,.fab-wrap,.status-scrim{display:none!important}' });
    if (key === 'nav') await p.screenshot({ path: path.join(TMP, key + '.png'), clip: { x: 0, y: 900 - 98, width: 390, height: 98 } }); else { const el = await p.$(sel); await el.screenshot({ path: path.join(TMP, key + '.png') }); } await p.close();
  }
  // all-icon grid
  const sprite = fs.readFileSync(ROOT + '/icons.svg', 'utf8');
  const ids = [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map(m => m[1]);
  const html = `<body style="margin:0;background:#fdf9ee;font:10px Inter,sans-serif;color:#85796a">${sprite}<div style="display:grid;grid-template-columns:repeat(12,92px);gap:6px 0;padding:14px 14px 18px">` +
    ids.map(i => `<div style="text-align:center"><div style="display:flex;align-items:center;justify-content:center;gap:8px;height:52px;color:#2b1709"><svg width="48" height="48"><use href="#${i}"/></svg><svg width="24" height="24"><use href="#${i}"/></svg></div><div style="margin-top:2px">${i.replace('i-', '')}</div></div>`).join('') + '</div></body>';
  const q = await b.newPage({ viewport: { width: 1130, height: 600 }, deviceScaleFactor: 2 }); await q.setContent(html); await q.waitForTimeout(150);
  await q.screenshot({ path: path.join(TMP, 'grid.png'), fullPage: true });
  await b.close();
  execFileSync('python3', [path.join(__dirname, 'iconsheet.py')], { stdio: 'inherit' });
})();
