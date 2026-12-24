const fs = require('fs'); const path = require('path'); const ROOT = path.join(__dirname, '..');
const groups = [
  ['Entry', ['boot', 'login', 'signup', 'signup-country', 'forgot', 'forgot-code', 'announcement']],
  ['Main tabs (reference-matched)', ['home', 'shop', 'shop-active', 'shop-featured', 'shop-empty', 'rewards', 'rewards-guide', 'rewards-winners', 'profile']],
  ['Products and orders', ['product', 'product-buy', 'product-buy-low', 'orders', 'orders-finished', 'order-detail']],
  ['Money', ['deposit', 'deposit-pay', 'withdraw', 'withdraw-pin', 'transactions', 'transaction-detail']],
  ['Growth and rewards', ['team', 'vip', 'checkin', 'giftcode', 'giftcode-success', 'points-exchange', 'redeem-points', 'salary-weekly', 'salary-monthly', 'salary-annual']],
  ['Messages and help', ['notifications', 'notification-detail', 'help']],
  ['Settings and legal', ['settings', 'confirm-dialog', 'change-password', 'withdrawal-pin', 'bank-account', 'about', 'rules', 'terms', 'privacy', 'app-download']],
  ['States', ['toasts', 'empty-states', 'skeletons']],
];
const have = (d, n) => fs.existsSync(path.join(ROOT, d, n + '.html'));
const all = groups.flatMap(g => g[1]); const missing = fs.readdirSync(path.join(ROOT, 'pages')).map(f => f.replace('.html', '')).filter(n => !all.includes(n));
if (missing.length) groups.push(['Other', missing]);
const card = (n) => `<figure><a href="pages/${n}.html"><img loading="lazy" src="shots/${n}.png" alt="${n}"></a><figcaption><b>${n}</b><span><a href="pages/${n}.html">EN</a>${have('fr', n) ? ` <a href="fr/${n}.html">FR</a> <a href="shots/fr/${n}.png">FR shot</a>` : ''} <a href="pages/${n}.html?skel=1">skeleton</a></span></figcaption></figure>`;
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Choco design prototypes</title><link rel="icon" href="art/app-icon-192.png">
<style>*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;background:#fdf3d9;color:#2b1709}header{background:linear-gradient(180deg,#241307,#170a03);color:#fff;padding:28px 24px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}header img{width:56px;height:56px;border-radius:14px}h1{margin:0;font-size:22px}header p{margin:2px 0 0;color:#d8c8b0;font-size:13px}header nav a{color:#f6d675;margin-right:14px;font-size:13px;font-weight:600}main{max-width:1280px;margin:0 auto;padding:8px 20px 60px}h2{font-size:16px;margin:30px 0 12px;border-left:4px solid #c0121f;padding-left:10px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:18px}figure{margin:0;background:#fdf9ee;border-radius:16px;padding:8px;box-shadow:0 10px 24px -12px rgba(120,80,20,.4)}figure img{width:100%;aspect-ratio:390/844;object-fit:cover;object-position:top;border-radius:10px;display:block;background:#eee}figcaption{padding:8px 4px 2px;display:flex;flex-direction:column;gap:3px;font-size:12px}figcaption span a{color:#c0121f;font-weight:600;margin-right:8px;text-decoration:none}</style></head><body>
<header><img src="art/app-icon-192.png" alt=""><div><h1>Choco - member app prototypes</h1><p>390 x 844 mobile prototypes, English in pages/, French in fr/. Tap through links inside any page.</p></div><nav><a href="SPEC.md">SPEC.md</a><a href="design-system.css">design-system.css</a><a href="icons.svg">icons.svg</a><a href="compare/home.png">compare: home</a><a href="compare/profile.png">profile</a><a href="compare/rewards.png">rewards</a><a href="compare/shop.png">shop</a></nav></header>
<main>${groups.map(g => `<h2>${g[0]}</h2><div class="grid">${g[1].filter(n => have('pages', n)).map(card).join('')}</div>`).join('')}</main></body></html>`;
fs.writeFileSync(path.join(ROOT, 'index.html'), html); console.log('index ok', all.length, 'missing', missing);
