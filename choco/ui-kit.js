// Shared test kit for the Choco member app (Playwright, real Chromium, API + Firebase stubbed).
//   const kit = require('./ui-kit'); const env = await kit.start({ region: 'ug' }); const page = await env.open({ signed: true }); ... await env.close();
// The mock API answers every endpoint the app calls with design-sample data (the same numbers the design's mock pages show), so a screenshot of a real page
// can be compared with the design's own screenshot. Override or extend with env.routes['/path'] = body | (req) => body; env.posts collects every POST.
'use strict';
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, 'user');
const API = (fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8').match(/API_BASE\s*=\s*'([^']+)'/) || [])[1];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.css': 'text/css' };
const REGIONS = {
  ug: { key: 'ug', name: 'Uganda', currency: 'UGX', dialCode: '256', localLength: 9, prefixes: ['7'], utcOffsetMin: 180, isDefault: false, languages: ['en'], defaultLang: 'en', usesBareLocal: false, payoutProviders: ['MTN Mobile Money', 'Airtel Money'] },
  ci: { key: 'ci', name: "Côte d'Ivoire", currency: 'XOF', dialCode: '225', localLength: 10, prefixes: ['01', '05', '07'], utcOffsetMin: 0, isDefault: true, languages: ['fr'], defaultLang: 'fr', usesBareLocal: true, payoutProviders: ['Wave'] },
};
const FB_APP = "export const initializeApp=()=>({});export const getApps=()=>[];";
const fbAuth = (u, email) => "const user=" + (u ? "{uid:'u1',email:'" + email + "',getIdToken:async()=>'tok',getIdTokenResult:async()=>({claims:{auth_time:Math.floor(Date.now()/1000)}})}" : "null") +
  ";export const getAuth=()=>({currentUser:user});export const createUserWithEmailAndPassword=async()=>{throw {code:'auth/network-request-failed'}};export const signInWithEmailAndPassword=async()=>{throw {code:'auth/invalid-credential'}};export const signOut=async()=>{};export const updatePassword=async()=>{};export const reauthenticateWithCredential=async()=>{};export const EmailAuthProvider={credential:()=>({})};export const setPersistence=async()=>{};export const browserSessionPersistence={};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(user),0);};";
const ago = (ms) => new Date(Date.now() - ms).toISOString();

function fixtures(rk) {
  const ug = rk === 'ug', R = REGIONS[rk], k = ug ? 1 : 1 / 6;
  const m = (n) => ug ? n : Math.round(n / 6 / 50) * 50;
  const settings = {
    minDeposit: m(30000), minWithdraw: m(20000), withdrawFeePct: 15, withdrawMultiple: m(5000), commL1: 20, commL2: 5, commL3: 1, annEnabled: false, annTitle: 'Welcome', annBody: 'Our daily lucky draw is live at 07:00 PM. Check in every day to collect tokens and win cash or points.',
    depositPayAEnabled: true, openingCountdownEnabled: false, maintenanceMode: false, referralRequired: false, brandName: 'Choco', checkinBonus: m(500), welcomeBonus: m(5500),
    whatsappGroup: 'https://whatsapp.com/channel/choco', supportEmail: 'support@choco.example.com', supportHours: '08:00 - 20:00',
    manualPay: !ug, turntableEnabled: false,
  };
  const acct = { phone: ug ? '771234567' : '0748319256', walletBalance: m(125000), totalDeposited: m(300000), totalEarned: m(48500), totalWithdrawn: m(120000), totalInvested: m(180000), checkinStreak: 3, lastCheckinAt: null, referralCode: 'CHOC4K9', publicId: '20481736', registrationDone: true, spins: 0, team: { l1: 8, l2: 3, l3: 1, commission: m(9200) }, name: ug ? 'Amina Nakato' : 'Kouassi Adjoua', createdAt: '2026-08-31T09:00:00Z' };
  const names = ['Cocoa Pod', 'Milk Bar', 'Praline Box', 'Truffle Tin', 'Hazelnut Crunch', 'Royal Reserve'];
  const prices = [30000, 90000, 180000, 270000, 500000, 1000000], days = [30, 45, 55, 60, 75, 90], daily = [1800, 3500, 6500, 9500, 17000, 36000];
  const products = names.map((n, i) => ({ key: 'p' + (i + 1), name: n, price: m(prices[i]), cycle: days[i], expectedReturn: m(daily[i] * days[i]), dailyPayout: m(daily[i]), image: '', active: true, open: i < 4, status: i < 4 ? 'active' : i === 4 ? 'soldout' : 'soon', featured: [1, 2, 4, 5].includes(i),
    cashback: m([1500, 2700, 5400, 8100, 15000, 30000][i]), inviteBonus: m([2400, 7200, 14400, 21600, 40000, 80000][i]), points: [0, 0, 20, 30, 50, 100][i], comingSoon: i === 5 }));
  const inv = [{ id: 'i1', tierKey: 'p1', tierName: 'Cocoa Pod', assetKey: 'p1', assetName: 'Cocoa Pod', amount: m(30000), expectedReturn: m(54000), payoutsMade: 12, payoutsTotal: 30, paidOut: m(21600), status: 'running', createdAt: ago(12 * 864e5), dailyPayout: m(1800), cycle: 30 }];
  const tx = [
    { id: 't1', type: 'deposit', amount: m(50000), status: 'completed', description: 'Wallet recharge', date: '12/09/2026', time: '14:02', createdAt: ago(2 * 864e5), balanceAfter: m(125000) },
    { id: 't2', type: 'withdraw', amount: -m(20000), status: 'pending', description: 'Withdrawal', date: '13/09/2026', time: '09:41', createdAt: ago(864e5), balanceAfter: m(75000) },
    { id: 't3', type: 'cashback', amount: m(1800), status: 'completed', description: 'Daily profit', date: '14/09/2026', time: '00:05', createdAt: ago(3600e3), balanceAfter: m(126800) },
  ];
  const msg = [{ id: 'm1', title: 'Welcome to Choco', body: 'Thanks for joining. Pick a product and watch your balance grow.', createdAt: ago(5 * 3600e3), read: false }];
  const wallet = [{ id: 'w1', provider: ug ? 'MTN Mobile Money' : 'Wave', accountNumber: ug ? '771234567' : '0748319256', accountName: acct.name, isDefault: true }];
  const R0 = {
    '/public/settings': { status: 'success', region: R, settings },
    '/public/products': { status: 'success', products },
    '/public/activity-feed': { status: 'success', feed: [{ kind: 'deposit', phone: '256****4417', amount: m(30000) }, { kind: 'withdraw', phone: '256****2210', amount: m(20000) }] },
    '/public/banner': { status: 'success' },
    '/public/pay-channels': { status: 'success', channels: ug ? [] : [{ id: 'c1', name: 'Wave', kind: 'wave', logo: '' }] },
    '/account': { status: 'success', account: acct, region: R },
    '/investments': { status: 'success', investments: inv },
    '/transactions': { status: 'success', transactions: tx, truncated: false },
    '/messages': { status: 'success', messages: msg },
    '/bank/list': { status: 'success', accounts: wallet },
    '/team/members': { status: 'success', members: [{ phone: '0711****44', invested: m(30000), createdAt: ago(9 * 864e5), name: 'Brian K.' }, { phone: '0782****10', invested: m(90000), createdAt: ago(4 * 864e5), name: 'Sarah M.' }] },
    '/team/stats': { status: 'success', referralCode: 'CHOC4K9', commRates: { l1: 20, l2: 5, l3: 1 }, team: { l1: 8, l2: 3, l3: 1 }, totalTeam: 12, teamCommission: m(9200), teamDeposits: m(420000) },
    '/deposit/config': { status: 'success' },
  };
  return { settings, acct, products, inv, tx, msg, wallet, R0, region: R };
}

function serve(root, port) {
  const s = http.createServer((q, r) => {
    let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/') || !path.extname(f)) f = path.join(f, 'index.html');
    fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); r.end(d); });
  });
  return new Promise(res => s.listen(port, '127.0.0.1', () => res(s)));
}

async function start(opts) {
  opts = opts || {};
  const rk = opts.region || 'ug', port = opts.port || 8870 + Math.floor(Math.random() * 100);
  const web = await serve(ROOT, port), browser = await chromium.launch();
  const fx = fixtures(rk);
  const env = { rk, port, fx, routes: Object.assign({}, fx.R0), posts: [], calls: [], errors: [], consoleErrors: [], browser, web };
  env.url = 'http://127.0.0.1:' + port + '/index.html';
  env.ctxOpts = Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', timezoneId: rk === 'ug' ? 'Africa/Kampala' : 'Africa/Abidjan', locale: rk === 'ug' ? 'en-GB' : 'fr-FR', reducedMotion: 'reduce' }, opts.ctx || {});
  env.open = async function (o) {
    o = o || {};
    const ctx = await browser.newContext(Object.assign({}, env.ctxOpts, o.ctx || {}));
    await ctx.addInitScript("try{localStorage.setItem('choco_region','" + rk + "');" + (o.noSkel === false ? '' : '') + "}catch(e){}" + (o.init || ''));
    const page = await ctx.newPage(); page._ctx = ctx;
    page.on('pageerror', e => env.errors.push(String(e).slice(0, 300) + ' @' + (page.__step || '')));
    page.on('console', m => { if (m.type() === 'error' && !/Content Security Policy|Function\('return this'\)|net::ERR|Failed to load resource|favicon/i.test(m.text())) env.consoleErrors.push(m.text().slice(0, 300)); });
    await page.route(API + '/**', async r => {
      const u = new URL(r.request().url()); const p = u.pathname; env.calls.push(r.request().method() + ' ' + p + u.search);
      let body = null; try { body = JSON.parse(r.request().postData() || 'null'); } catch (_) {}
      if (r.request().method() === 'POST') env.posts.push([p, body]);
      const key = Object.keys(env.routes).filter(k => p === k || p.endsWith(k)).sort((a, b) => b.length - a.length)[0];
      let res = key ? env.routes[key] : { status: 'success' };
      if (typeof res === 'function') res = await res({ path: p, query: Object.fromEntries(u.searchParams), body, method: r.request().method() });
      let status = 200; if (res && res.__status) { status = res.__status; res = res.body; }
      if (res === null) return r.abort();
      await r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(res) });
    });
    await page.route(/fonts\.googleapis|fonts\.gstatic/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const email = rk === 'ug' ? '256771234567@choco-platform.com' : '0748319256@choco-platform.com';
    await page.route(/firebase-app\.js/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: FB_APP }));
    await page.route(/firebase-auth\.js/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: fbAuth(o.signed !== false && o.signed !== undefined ? !!o.signed : false, email) }));
    await page.goto(env.url, { waitUntil: 'commit' });
    await page.waitForTimeout(o.wait || (o.signed ? 2600 : 1500));
    return page;
  };
  env.close = async function () { try { await browser.close(); } catch (_) {} try { web.close(); } catch (_) {} };
  return env;
}
module.exports = { start, fixtures, REGIONS, API, ROOT };
