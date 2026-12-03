'use strict';
// The addresses of the member app's pages (shown in the browser bar). The web server must answer each with the app itself (index.html) so a reload or a shared
// link opens that page. user-src/original_module.js (ROUTES) has the same list: test-phonestore.js checks the two agree.
const PAGE_PATHS = ['customer-service', 'deposit', 'payment', 'deposit-records', 'task-center', 'check-in', 'withdraw', 'bank-accounts', 'bind-bank-card', 'products', 'my-products', 'teams', 'team-records', 'mine', 'balance-records', 'withdrawal-records', 'change-password', 'redeem-gift', 'about-us', 'regulation', 'download'];
const PAGE_PATH_RE = new RegExp('^/(' + PAGE_PATHS.join('|') + ')/?$');
module.exports = { PAGE_PATHS, PAGE_PATH_RE };
