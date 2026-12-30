// Makes the standard link-preview picture (public/og.jpg, 1200 x 630) from the logo. Run: NODE_PATH=$(npm root -g) node scripts/og.cjs
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..'); const logo = fs.readFileSync(path.join(root, 'public/favicon.svg'), 'utf8');
const font = (w) => `data:font/woff2;base64,${fs.readFileSync(path.join(root, `node_modules/@fontsource/roboto/files/roboto-latin-${w}-normal.woff2`)).toString('base64')}`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(`<style>@font-face{font-family:R;font-weight:400;src:url(${font(400)})}@font-face{font-family:R;font-weight:700;src:url(${font(700)})}
  *{margin:0}body{width:1200px;height:630px;background:#000;color:#fff;font-family:R;display:flex;flex-direction:column;justify-content:center;padding:0 100px;box-sizing:border-box}
  .top{display:flex;align-items:center;gap:36px}.top svg{width:150px;height:150px}h1{font-size:108px;letter-spacing:-2px}p{font-size:46px;margin-top:44px;color:#e8e8ea}small{font-size:30px;margin-top:22px;color:#8d8f94}</style>
  <div class="top">${logo}<h1>Pip Pilot</h1></div><p>Automated forex trading bot for MT5</p><small>Trading carries a high risk of loss.</small>`);
  await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(root, 'public/og.jpg'), type: 'jpeg', quality: 88 }); await b.close();
})();
