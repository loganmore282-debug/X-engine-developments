const { chromium } = require('playwright'); const fs = require('fs'); const path=require('path');
(async () => {
  const dir = path.join(__dirname, '..', 'art');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.svg'));
  const html = `<body style="margin:0;background:#cfc3a8;font:11px sans-serif"><div style="display:flex;flex-wrap:wrap;gap:12px;padding:12px">` +
    files.map(f => `<div style="background:#fdf9ee;padding:6px;border-radius:8px"><img src="file://${dir}/${f}" style="max-width:260px;max-height:200px;display:block"><div>${f}</div></div>`).join('') + '</div></body>';
  fs.writeFileSync('/tmp/claude-0/s/928644339500/scratchpad/_artsheet.html', html);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 800 } });
  await p.goto('file:///tmp/claude-0/s/928644339500/scratchpad/_artsheet.html'); await p.waitForTimeout(500);
  await p.screenshot({ path: __dirname + '/../compare/_art.png', fullPage: true }); await b.close();
})();
