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
    minDeposit: m(30000), minWithdraw: ug ? 20000 : 3500, withdrawFeePct: 15, withdrawMultiple: ug ? 5000 : 1000, commL1: 20, commL2: 5, commL3: 1, annEnabled: false, annTitle: 'Welcome', annBody: 'Our daily lucky draw is live at 07:00 PM. Check in every day to collect tokens and win cash or points.',
    depositPayAEnabled: true, openingCountdownEnabled: false, maintenanceMode: false, referralRequired: false, brandName: 'Choco', checkinBonus: m(500), welcomeBonus: m(5500),
    whatsappGroup: 'https://whatsapp.com/channel/choco', supportEmail: 'support@choco.example.com', supportHours: '08:00 - 20:00',
    manualPay: !ug, turntableEnabled: false, launchAt: Date.now() - 118 * 864e5, launchDate: '2026-08-27', withdrawalPinRequired: true, pointsEnabled: true, wheelEnabled: true, wheelDrawTime: '19:00',
    ui: { fab: { enabled: true, target: 'support' }, tiles: ['shopping', 'redeem_points', 'app_download', 'team', 'lucky_draw', 'vip_level', 'gift_code', 'settings'].map(key => ({ key, enabled: true })), quickActions: [{ key: 'checkin' }, { key: 'team' }, { key: 'orders' }, { key: 'transactions' }, { key: 'support' }], banners: { hero: [], promo: null, checkin: null }, appDownload: { apkUrl: '', iosUrl: '', androidSteps: '', iosSteps: '', note: '' } },
  };
  const acct = { phone: ug ? '771234567' : '0748319256', walletBalance: m(125000), totalDeposited: m(300000), totalEarned: m(48500), totalWithdrawn: m(120000), totalInvested: m(180000), checkinStreak: 3, lastCheckinAt: null, referralCode: 'CHOC4K9', publicId: '20481736', registrationDone: true, spins: 0, team: { l1: 8, l2: 3, l3: 1, commission: m(9200) }, name: ug ? 'Amina Nakato' : 'Kouassi Adjoua', points: 340, wheelTokens: 2, vip: { level: 1, name: 'Starter' }, withdrawalPinSet: true, joinedAt: Date.now() - 118 * 864e5, createdAt: '2026-08-31T09:00:00Z' };
  const names = ['Cocoa Pod', 'Milk Bar', 'Praline Box', 'Truffle Tin', 'Hazelnut Crunch', 'Royal Reserve'];
  const prices = [30000, 90000, 180000, 270000, 500000, 1000000], days = [30, 45, 55, 60, 75, 90], daily = [1800, 3500, 6500, 9500, 17000, 36000];
  const stt = ['active', 'active', 'active', 'active', 'sold_out', 'coming_soon'];
  const products = names.map((n, i) => ({ key: 'p' + (i + 1), name: n, image: '', price: m(prices[i]), durationDays: days[i], totalReturn: m(daily[i] * days[i]), dailyProfit: m(daily[i]), cashback: m([1500, 2700, 5400, 8100, 15000, 30000][i]), cashbackDelayMinutes: 0,
    inviteBonus: m([2400, 7200, 14400, 21600, 40000, 80000][i]), points: [0, 0, 20, 30, 50, 100][i], featured: [1, 2, 4, 5].includes(i), status: stt[i], isOpen: i < 4, openMode: 'open', opensAt: null, closesAt: null, cycle: days[i], expectedReturn: m(daily[i] * days[i]), dailyPayout: m(daily[i]), order: i }));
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
    '/orders': (q) => { const f = q.query.filter || 'all'; const mk = (i, fin) => ({ id: 'o' + i + (fin ? 'f' : ''), productKey: 'p' + (i + 1), productName: names[i], image: '', price: m(prices[i]), status: fin ? 'finished' : 'active', dailyProfit: m(daily[i]), totalReturn: m(daily[i] * days[i]), paidOut: fin ? m(daily[i] * days[i]) : m(daily[i] * 12), remaining: fin ? 0 : m(daily[i] * (days[i] - 12)), durationDays: days[i], payoutsMade: fin ? days[i] : 12, payoutsTotal: days[i], daysLeft: fin ? 0 : days[i] - 12, progress: fin ? 1 : 12 / days[i], startedAt: Date.now() - 12 * 864e5, endsAt: Date.now() + (days[i] - 12) * 864e5, nextPayoutAt: fin ? null : Date.now() + 3600e3, date: '2026-09-01', time: '14:35', cashback: null });
      const act = [mk(0), mk(1), mk(2)], fin = [mk(0, 1), mk(3, 1)]; return { status: 'success', counts: { all: 5, active: 3, finished: 2 }, totals: { invested: m(120000), earned: m(48500), expectedRemaining: m(90000) }, orders: f === 'active' ? act : f === 'finished' ? fin : act.concat(fin) }; },
    '/orders/detail': (q) => ({ status: 'success', order: { id: q.query.id, productKey: 'p2', productName: 'Milk Bar', image: '', price: m(90000), status: 'active', dailyProfit: m(3500), totalReturn: m(157500), paidOut: m(42000), remaining: m(115500), durationDays: 45, payoutsMade: 12, payoutsTotal: 45, daysLeft: 33, progress: 12 / 45, startedAt: Date.now() - 12 * 864e5, endsAt: Date.now() + 33 * 864e5, nextPayoutAt: Date.now() + 3600e3, cashback: { amount: m(2700), paid: true, dueAt: null } }, payouts: [12, 11, 10].map(d => ({ amount: m(3500), date: '2026-09-0' + (d - 9), time: '06:00', createdAt: Date.now() - (13 - d) * 864e5 })) }),
    '/public/choco-images': { status: 'success', logo: null, authhero: null, banner2: null, banner3: null, checkinbanner: null, promo: null, home: null },
    '/notifications/unread': { status: 'success', unread: 2 },
    '/notifications': { status: 'success', unread: 2, notifications: [['announcement', 'Daily draw at ' + (ug ? '07:00 PM' : '19:00'), 'Collect your tokens and spin the wheel today for a chance to win cash.', 2 * 3600e3, false], ['money', 'Deposit successful', m(100000).toLocaleString('en-US') + ' has been added to your wallet.', 5 * 3600e3, false], ['reward', 'Daily earnings credited', 'You earned ' + m(3500).toLocaleString('en-US') + ' from Milk Bar.', 8 * 3600e3, true], ['account', 'New team member', 'Sarah M. joined with your invite code.', 30 * 3600e3, true]].map((n, i) => ({ id: 'n' + i, kind: 'personal', category: n[0], title: n[1], body: n[2], createdAt: Date.now() - n[3], date: '2026-09-14', time: '12:00', read: n[4] })) },
    '/notifications/detail': (q) => ({ status: 'success', notification: { id: q.query.id, kind: 'broadcast', category: 'announcement', title: 'Daily draw at ' + (ug ? '07:00 PM' : '19:00'), body: 'Our daily lucky draw starts every day.\nTen members win cash or points.', createdAt: Date.now() - 7200e3, read: true } }),
    '/points': { status: 'success', enabled: true, points: 340, exchange: { enabled: true, pointsPer: 100, cashPer: m(1000), minPoints: 100, dailyCapPoints: 0, exchangedToday: 0, remainingToday: null }, earn: { purchase: 10, checkin: 2, referralPurchase: 5, wheel: 1 } },
    '/points/ledger': { status: 'success', entries: [{ id: 'l1', delta: -100, type: 'exchange', label: 'Exchange', createdAt: Date.now() - 3 * 864e5 }, { id: 'l2', delta: 20, type: 'checkin', label: 'Check-in bonus', createdAt: Date.now() - 4 * 864e5 }], nextBefore: null },
    '/points/redeem/items': { status: 'success', items: [{ id: 'r1', name: 'Lucky draw token', description: '', image: '', pointsCost: 50, kind: 'tokens', cashReward: 0, tokenReward: 1, stock: null, perMemberLimit: 0, redeemedByMe: 0, canRedeem: true, reason: '' }, { id: 'r2', name: 'Cash voucher ' + m(5000).toLocaleString('en-US'), description: '', image: '', pointsCost: 500, kind: 'cash', cashReward: m(5000), tokenReward: 0, stock: null, perMemberLimit: 0, redeemedByMe: 0, canRedeem: false, reason: 'Need more points' }] },
    '/wheel/status': { status: 'success', enabled: true, tokens: 2, tokensExpiringToday: 0, drawTime: '19:00', drawAt: Date.now() - 3600e3, drawOpen: true, secondsToDraw: 0, nextDrawAt: Date.now() + 23 * 3600e3, dailyWinnersCap: 10, winnersToday: 3, drawFull: false,
      sections: [[m(12000), 'cash'], [m(6000), 'cash'], [m(3000), 'cash'], [0, 'cash'], [5, 'points'], [2, 'points'], [0, 'points'], [20, 'points'], [m(1000), 'cash'], [10, 'points']].map((x, i) => ({ index: i, type: x[1], amount: x[0], label: '' })), guide: 'Top prizes are limited to a few winners every day.', earn: { purchase: { minPrice: m(90000), tokens: 1 }, referral: { every: 5, tokens: 1 }, codes: true }, mySpinsToday: 0 },
    '/wheel/winners': { status: 'success', winners: [['Am***a', 'cash', m(12000), 3600e3], ['Br***n', 'cash', m(6000), 7200e3], ['Sa***h', 'points', 20, 30 * 3600e3]].map(w => ({ name: w[0], type: w[1], amount: w[2], at: Date.now() - w[3] })) },
    '/wheel/spin': (q) => ({ status: 'success', replay: false, spinId: 's1', sectionIndex: 2, prize: { type: 'cash', amount: m(3000) }, balance: m(128000), points: 340, tokens: 1, message: 'ok' }),
    '/wheel/activate': { status: 'success', tokens: 3, message: 'Token activated' },
    '/vip/status': { status: 'success', metric: 'investment', value: m(180000), unit: 'money', level: { level: 1, name: 'Starter', threshold: 0, extraCommissionPct: 0, extraWithdrawLimit: 0, salaryEligible: false, perks: [] }, next: { level: 2, name: 'Silver', threshold: m(300000) }, progress: { current: m(180000), target: m(300000), remaining: m(120000), pct: 0.6 },
      levels: [[1, 'Starter', 0, 0], [2, 'Silver', 300000, 2], [3, 'Gold', 1000000, 5], [4, 'Platinum', 3000000, 8], [5, 'Diamond', 10000000, 12]].map((l, i) => ({ level: l[0], name: l[1], threshold: m(l[2]), extraCommissionPct: l[3], extraWithdrawLimit: 0, salaryEligible: i > 0, perks: [], unlocked: i === 0 })) },
    '/salary/status': (q) => { const mk = (per, amt) => ({ period: per, enabled: true, amount: m(amt), mode: 'fixed', pct: 0, periodKey: '2026-W37', periodStart: Date.now() - 864e5, periodEnd: Date.now() + 6 * 864e5, requirements: [{ key: 'activeProduct', met: true, text: 'Own an active product worth at least ' + m(90000).toLocaleString('en-US') }, { key: 'team', met: true, text: 'Have at least 5 team members who bought a product (you have 12)' }, { key: 'vip', met: false, text: 'Reach VIP level 2' }], eligible: false, claimed: false, opensAt: Date.now() - 1000, open: true, claimable: false, nextClaimAt: Date.now() + 5 * 3600e3, secondsLeft: 5 * 3600, lastClaimedAt: null, lastAmount: 0 });
      return q.query.period ? { status: 'success', period: mk(q.query.period, { weekly: 15000, monthly: 80000, annual: 1000000 }[q.query.period]) } : { status: 'success', periods: { weekly: mk('weekly', 15000), monthly: mk('monthly', 80000), annual: mk('annual', 1000000) } }; },
    '/salary/history': { status: 'success', claims: [] },
    '/checkin/status': { status: 'success', today: '2026-09-14', claimedToday: false, streak: 6, month: '2026-09', daysInMonth: 30, firstWeekday: 1, claimedDays: [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13], rewardToday: m(700), baseReward: m(500), points: 2, ladder: [{ day: 3, reward: m(800) }, { day: 7, reward: m(1500) }], nextCheckinAt: Date.now() + 6 * 3600e3 },
    '/checkin': { status: 'success', bonus: m(700), points: 2, streak: 7, nextCheckinAt: Date.now() + 86400e3 },
    '/account/withdrawal-pin': { status: 'success', set: true, required: true, locked: false, lockedUntil: null },
    '/redeem': { status: 'success', reward: m(1500), walletBalance: m(126500) },
    '/withdraw/request': { status: 'success', net: m(42500) },
    '/deposit/marzpay': { status: 'success', depositId: 'd1' },
    '/deposit/manual/order': () => ({ status: 'success', depositId: 'd1', reference: 'M1', amount: m(550), expiresAt: Date.now() + (29 * 60 + 47) * 1000, channel: { id: 'c1', name: 'Wave', kind: 'wave', logo: '' }, payLink: 'https://pay.wave.com/m/test/', qrImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' }),
    '/deposit/marzpay/status': { status: 'success', state: 'pending' },
    '/invest/create': { status: 'success' },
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
  // Replace keys of /public/settings (null deletes a key) before a page is opened.
  env.setSettings = function (o) { const cur = env.routes['/public/settings']; const st = Object.assign({}, cur.settings, o); for (const k of Object.keys(st)) if (st[k] === null) delete st[k]; env.routes['/public/settings'] = Object.assign({}, cur, { settings: st }); };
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
    // Choco signs members in itself (no Firebase): a signed-in test starts with a session in the tab's storage, exactly what the app writes after /auth/login.
    if (o.signed) await ctx.addInitScript("try{localStorage.setItem('choco_auth_session',JSON.stringify({token:'tok',uid:'u1',email:'" + email + "',authTime:Math.floor(Date.now()/1000),expiresAt:Date.now()+3600000}));}catch(e){}");
    await page.goto(env.url, { waitUntil: 'commit' });
    await page.waitForTimeout(o.wait || (o.signed ? 2600 : 1500));
    return page;
  };
  env.close = async function () { try { await browser.close(); } catch (_) {} try { web.close(); } catch (_) {} };
  return env;
}
module.exports = { start, fixtures, REGIONS, API, ROOT };
