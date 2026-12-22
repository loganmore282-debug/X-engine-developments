'use strict';
// The addresses of the member app's pages (shown in the browser bar). The web server must answer each with the app itself (index.html) so a reload or a shared
// link opens that page. user-src/original_module.js (ROUTES) has the same list: test-tapduel.js checks the two agree.
const PAGE_PATHS = ['messages', 'ranks', 'team', 'account', 'deposit', 'withdraw', 'deposit-records', 'withdrawal-records', 'balance-records', 'duel-history', 'team-records', 'change-password', 'fee-rates', 'boosts', 'customer-service', 'about', 'rules'];
const PAGE_PATH_RE = new RegExp('^/(' + PAGE_PATHS.join('|') + ')/?$');
module.exports = { PAGE_PATHS, PAGE_PATH_RE };
