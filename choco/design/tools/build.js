const L = require('./lib');
const main = require('./p-main');
const only = process.argv[2];
function build(lang) {
  L.CTX.lang = lang; const dir = lang === 'fr' ? 'fr' : 'pages';
  const W = (n, h) => L.write(dir, n, h);
  W('home', main.homePage()); W('announcement', main.announcementPage()); W('profile', main.profilePage());
  W('rewards', main.rewardsPage(0, 'rewards')); W('rewards-guide', main.rewardsPage(0, 'rewards-guide')); W('rewards-winners', main.rewardsPage(1, 'rewards-winners'));
  W('shop', main.shopPage('all', 'shop')); W('shop-active', main.shopPage('active', 'shop-active')); W('shop-featured', main.shopPage('featured', 'shop-featured'));
  try { require('./p-more').build(W, lang); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
}
build('en'); build('fr'); console.log('built');
