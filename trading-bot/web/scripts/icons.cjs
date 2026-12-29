// Makes the app icons from public/favicon.svg:  NODE_PATH=$(npm root -g) node scripts/icons.cjs   (needs Playwright; run it again when the logo changes)
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const pub = path.join(__dirname, '../public'); const svg = fs.readFileSync(path.join(pub, 'favicon.svg'), 'utf8'); const tile = svg.match(/<rect[^>]*fill="(#\w+)"/)[1];
const art = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, ''); const square = art.replace(/ rx="\d+"/, '');
const page1 = (inner, box) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="100%" height="100%" style="display:block"><rect x="-20" y="-20" width="110" height="110" fill="none"/>${inner}</svg>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const shot = async (file, size, inner, box, bg) => { await p.setViewportSize({ width: size, height: size }); await p.setContent(`<body style="margin:0;background:${bg || 'transparent'}">${page1(inner, box)}</body>`); await p.screenshot({ path: path.join(pub, file), omitBackground: !bg }); };
  await shot('icon-192.png', 192, art, '0 0 64 64'); await shot('icon-512.png', 512, art, '0 0 64 64');
  // Android may cut a maskable icon to a circle: the drawing stays inside the middle 80 percent
  await shot('icon-maskable-192.png', 192, square, '-9 -9 82 82', tile); await shot('icon-maskable-512.png', 512, square, '-9 -9 82 82', tile);
  // Android draws the small sign of a push notification in one colour from the shape alone: the white plane and its line, nothing else
  await shot('badge-96.png', 96, art.replace(/<rect[^>]*\/>/, '').replace(/stroke="#A9CCFF"/, 'stroke="#fff"').replace(/ stroke="#1F62E0" stroke-width="4" stroke-linejoin="round" paint-order="stroke"/, ''), '0 0 64 64');
  await shot('apple-touch-icon.png', 180, square, '-2 -2 68 68', tile); await b.close();
})();
