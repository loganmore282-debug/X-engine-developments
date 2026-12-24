// Shared helpers for building Choco prototype pages (EN + FR)
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SPRITE = fs.readFileSync(path.join(ROOT, 'icons.svg'), 'utf8');
const CTX = { lang: 'en' };
const T = (en, fr) => (CTX.lang === 'fr' ? fr : en);
const FR = () => CTX.lang === 'fr';
const num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, FR() ? '\u00A0' : ',');
// money: Uganda "UGX 12,345", Cote d'Ivoire "12 345 FCFA". ci defaults to ~ ug/6 rounded to 50.
const M = (ug, ci) => (FR() ? `${num(ci !== undefined ? ci : Math.round(ug / 6 / 50) * 50)}\u00A0FCFA` : `UGX\u00A0${num(ug)}`);
const sign = (s, v) => `${s}${v}`;
const ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const fic = (id, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const L = () => CTX.lang;

const phoneNo = () => (FR() ? '07 48 31 92 56' : '0771 234 567');
const cc = () => (FR() ? { flag: 'flag-ci.svg', dial: '+225', name: T('Ivory Coast', "Côte d'Ivoire") } : { flag: 'flag-ug.svg', dial: '+256', name: 'Uganda' });

const PRODUCTS = [
  { id: 1, en: 'Cocoa Pod', fr: 'Cabosse dorée', days: 30, price: [30000, 5000], daily: [1800, 300], total: [54000, 9000], invite: [2400, 400], cash: [1500, 250], pts: 0, st: 'on', feat: 0 },
  { id: 2, en: 'Milk Bar', fr: 'Tablette au lait', days: 45, price: [90000, 15000], daily: [3500, 600], total: [157500, 27000], invite: [7200, 1200], cash: [2700, 450], pts: 0, st: 'on', feat: 1 },
  { id: 3, en: 'Praline Box', fr: 'Coffret pralinés', days: 55, price: [180000, 30000], daily: [6500, 1100], total: [357500, 60500], invite: [14400, 2400], cash: [5400, 900], pts: 20, st: 'on', feat: 1 },
  { id: 4, en: 'Truffle Tin', fr: 'Boîte de truffes', days: 60, price: [270000, 45000], daily: [9500, 1600], total: [570000, 96000], invite: [21600, 3600], cash: [8100, 1350], pts: 30, st: 'on', feat: 0 },
  { id: 5, en: 'Hazelnut Crunch', fr: 'Croquant noisette', days: 75, price: [500000, 85000], daily: [17000, 2900], total: [1275000, 217500], invite: [40000, 6800], cash: [15000, 2550], pts: 50, st: 'off', feat: 1 },
  { id: 6, en: 'Royal Reserve', fr: 'Réserve royale', days: 90, price: [1000000, 170000], daily: [36000, 6100], total: [3240000, 549000], invite: [80000, 13600], cash: [30000, 5100], pts: 100, st: 'soon', feat: 1 },
];
const pv = (p, k) => M(p[k][0], p[k][1]);
const pname = (p) => T(p.en, p.fr);

function head(title) { return title; }

// bottom navigation (tab pages only)
function bnav(active) {
  const it = (id, href, icon, label) => `<a href="${href}" class="${active === id ? 'on' : ''}"${active === id ? ' aria-current="page"' : ''}><svg class="ic" aria-hidden="true"><use href="#n-${icon}"/></svg><span>${label}</span></a>`;
  return `<div class="bnav-wrap"><nav class="bnav" aria-label="Main">
${it('home', 'home.html', 'home', T('Home', 'Accueil'))}${it('shop', 'shop.html', 'bag', T('Shop', 'Boutique'))}
<div class="mid"><a href="home.html" aria-label="Choco"><img src="../art/logo-nav.svg" alt=""></a></div>
${it('rewards', 'rewards.html', 'gift', T('Rewards', 'Cadeaux'))}${it('profile', 'profile.html', 'user', T('Profile', 'Profil'))}</nav></div>`;
}
const bell = (cls = 'cream', n = 1) => `<a class="icon-btn ${cls}" href="notifications.html" aria-label="${T('Notifications', 'Notifications')}">${ic('bell')}${n ? `<span class="badge-dot">${n}</span>` : ''}</a>`;
const brandImg = (light = false) => `<img src="../art/logo-lockup${light ? '-light' : ''}.svg" alt="Choco" height="30">`;
const topbar = (right) => `<header class="topbar"><a class="brand" href="home.html">${brandImg()}</a><div class="topbar-actions">${right}</div></header>`;
// inner-page header with back button
const innerHead = (title, right = '') => `<header class="head-light${right ? ' has-right' : ''}"><a class="icon-btn back" href="javascript:history.back()" data-back aria-label="${T('Back', 'Retour')}">${ic('arrow-left')}</a><h1 class="title">${title}</h1>${right}${right ? '' : ''}</header>`;

function doc({ name, title, body, nav = null, bodyClass = '', appClass = '', overlays = '', noSwirl = false, theme = '#fed892' }) {
  return `<!doctype html>
<html lang="${CTX.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="${theme}">
<title>Choco - ${title}</title>
<link rel="stylesheet" href="../design-system.css">
</head>
<body class="${bodyClass}${/^#[0-3]/.test(theme) ? ' dark-top' : ''}" data-page="${name}">
${SPRITE}
<div class="status-scrim" aria-hidden="true"></div>
<div class="nav-progress" aria-hidden="true"></div>
<div class="page-loader" aria-hidden="true"><div class="ring"><img src="../art/logo-mark.svg" alt=""></div></div>
<div class="app ${appClass}">
${noSwirl ? '' : '<div class="bg-top"></div>'}
${body}
</div>
${nav ? bnav(nav) : ''}
${overlays}
<script src="../choco.js"></script>
</body>
</html>
`;
}

// inner page scaffold: swirl backdrop + back header + screen
function inner({ name, title, content, right = '', cta = '', overlays = '', noNav = true, nav = null, screenCls = '', bodyClass = '' }) {
  return doc({
    name, title, nav, bodyClass, overlays,
    body: `${innerHead(title, right)}<main class="screen ${nav ? '' : 'no-nav'} ${screenCls}" ${cta ? 'style="padding-bottom:110px"' : ''}>${content}</main>${cta ? `<div class="sticky-cta">${cta}</div>` : ''}`,
  });
}

const seg = (items, on = 0, attr = 'data-tabs') => `<div class="seg" ${attr}>${items.map((t, i) => `<button class="${i === on ? 'on' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>`;
const kv = (a, b) => `<div class="kv"><span>${a}</span><b>${b}</b></div>`;
const tile = (color, icon, cls = '') => `<span class="tile-ic ${color} ${cls}">${ic(icon)}</span>`;
const pic = (p) => `<img src="../art/product-${p.id}.svg" alt="${pname(p)}">`;

function write(dir, name, html) {
  const d = path.join(ROOT, dir); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, name + '.html'), html);
}
module.exports = { CTX, T, FR, num, M, ic, fic, L, phoneNo, cc, PRODUCTS, pv, pname, bnav, bell, brandImg, topbar, innerHead, doc, inner, seg, kv, tile, pic, write, ROOT, SPRITE };
