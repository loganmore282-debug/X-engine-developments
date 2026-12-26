"use strict";
// Côte d'Ivoire's figures (Uganda's divided by 10) go in ONCE; what the owner already changed, or changes later, stays.
process.env.CHOCO_OWNER_SEED = '1';
const { chromium } = require('playwright'); const { harness } = require('./test-choco-lib.js'); const h = harness('civalues');
const S = async rk => { const r = (await h.call('GET', '/public/settings?region=' + rk)).j; return r.settings || r; };
const F = async rk => { const c = await h.fullConfig(rk); return c.config || c; };
const P = async rk => (await h.call('GET', '/public/products?region=' + rk)).j.products;
const items = async () => (await h.admin('GET', '/admin/redeem/list', null, 'ci')).j.items;
const again = async fn => { await h.withDb(async st => { await st.collection('meta').deleteOne({ _id: 'ciValues20261226' }); await fn(st); }); await h.sleep(1000); };
(async () => {
  await h.start({ TZ: 'UTC' }); await h.sleep(1000);
  const ug = JSON.stringify([await S('ug'), await F('ug'), await P('ug')].map(x => { x = JSON.parse(JSON.stringify(x)); return x; }));
  let s = await S('ci'); h.eq([s.minWithdraw, s.minDeposit, s.welcomeBonus, s.dailyCheckin], [500, 1500, 200, 10], 'minimums, welcome bonus, check-in');
  h.eq(s.withdrawFeeBands.map(r => [r.min, r.max, r.fee]), [[500, 750, 200], [751, 1500, 400], [1501, 3000, 525], [3001, 4500, 700], [4501, 6000, 900], [6001, 12500, 1300], [12501, 25000, 2250], [25001, 50000, 4250], [50001, 100000, 7500], [100001, 200000, 9500], [200001, 400000, 11500], [400001, 500000, 14000]], 'withdrawal fees');
  let f = await F('ci'); h.eq(f.vip.levels.map(l => [l.name, l.threshold, l.extraCommissionPct, l.extraWithdrawLimit]), [['Bronze', 0, 0, 0], ['Silver', 25000, 1, 20000], ['Gold', 70000, 2, 50000], ['Platinum', 150000, 3, 100000], ['Diamond', 400000, 5, 200000]], 'VIP levels');
  const e = f.points.exchange; h.eq([e.pointsPer, e.cashPer, e.minPoints, e.dailyCapPoints, e.enabled], [100, 100, 100, 1000, true], 'points rate');
  h.eq(['weekly', 'monthly', 'annual'].map(k => { const x = f.salary[k]; return [x.enabled, x.amount, x.minActivePrice, x.minTeam, x.minVip, x.opensOn]; }), [[false, 500, 15000, 5, 0, 1], [false, 2500, 25000, 15, 2, 28], [false, 30000, 45000, 50, 4, '12-20']], 'salaries filled in, switched off');
  h.eq(f.wheel.sections.map(x => x.reward), [120, 150, 180, 240, 300, 360, 420, 480, 540, 600], 'wheel prizes');
  h.ok((await P('ci')).every(p => p.points === p.price / 100), 'one point per FCFA 100'); h.eq((await items()).length, 5, 'five rewards');
  // the owner can save the same salaries and VIP back from the admin panel
  h.ok((await h.admin('POST', '/admin/features/config', { section: 'salary', value: f.salary }, 'ci')).s === 200, 'salary values pass the admin check'); h.ok((await h.admin('POST', '/admin/settings/update', { settings: { withdrawFeeBands: s.withdrawFeeBands } }, 'ci')).s === 200, 'fee table passes the admin check');
  // a real member
  const m = await h.signup(h.CI(1), { fund: 60000 }); h.eq(await h.balance(m), 60200, 'welcome bonus FCFA 200');
  let r = await h.post(m, '/invest/create', { tierKey: 'product-5' }); h.ok(r.s === 200, 'buys the 15,000 product', r.j); await h.sleep(500);
  const it = (await h.get(m, '/points/redeem/items')).j, b0 = await h.balance(m); h.ok(it.points === 150 && it.items.length === 5, '150 points, five rewards', it.points);
  r = await h.post(m, '/points/redeem', { itemId: it.items[0].id, requestId: h.uniq() }); h.ok(r.s === 200 && await h.balance(m) === b0 + 110, '100 points become FCFA 110', r.j);
  const b = await chromium.launch(), errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
    const API = 'https://api.choco.example.com', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    await ctx.route(API + '/**', async rt => { const q = rt.request(); if (q.method() === 'OPTIONS') return rt.fulfill({ status: 204, headers: cors }); try { const hd = Object.assign({}, q.headers()); delete hd.host; delete hd['content-length']; const o = await fetch(h.base + q.url().slice(API.length), { method: q.method(), headers: hd, body: q.method() === 'GET' ? undefined : q.postData() }); await rt.fulfill({ status: o.status, headers: Object.assign({ 'content-type': o.headers.get('content-type') || 'application/json' }, cors), body: Buffer.from(await o.arrayBuffer()) }); } catch (_) { await rt.abort().catch(() => {}); } });
    const srv = require('http').createServer((q, s) => { const f = require('path').join(__dirname, 'user', decodeURIComponent(new URL(q.url, 'http://x').pathname)); let p = f; if (!require('fs').existsSync(p) || require('fs').statSync(p).isDirectory()) p = require('path').join(__dirname, 'user/index.html'); const t = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2' }; s.writeHead(200, { 'content-type': t[p.split('.').pop()] || 'application/octet-stream' }); s.end(require('fs').readFileSync(p)); });
    await new Promise(f => srv.listen(0, '127.0.0.1', f)); const app = 'http://127.0.0.1:' + srv.address().port;
    await ctx.addInitScript("try{localStorage.setItem('choco_region','ci')}catch(e){}"); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(x.message)); await p.goto(app); await p.waitForSelector('#loginPane', { state: 'visible', timeout: 20000 });
    await p.fill('#loginPhone', m.phone); await p.fill('#loginPassword', m.password); await p.click('#loginBtn'); await p.waitForFunction(() => STATE.account && STATE.account.referralCode, null, { timeout: 20000 }); await p.waitForTimeout(800); await p.evaluate(() => uiCloseSheets(true));
    for (const pg of ['home', 'withdraw', 'deposit', 'vip', 'points', 'redeem', 'salary']) { await p.evaluate(n => uiGo(n, n === 'salary' ? { period: 'monthly' } : undefined), pg); await p.waitForTimeout(700); await p.evaluate(() => { const x = document.getElementById('npop'); if (x) x.style.display = 'none'; });
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/ci-' + pg + '.png' });
      const t = await p.evaluate(() => ({ t: document.getElementById('pageHost').innerText, w: document.documentElement.scrollWidth - innerWidth })); h.ok(!/undefined|NaN|\[object|UGX/.test(t.t) && t.w <= 1, pg + ' reads well and fits', t.t.slice(0, 200));
      if (pg === 'withdraw') h.ok(!/(^|\n)Add(\n|$)/.test(t.t), 'no English Add'); if (pg === 'points') h.ok(/100 P =\sFCFA\s100/.test(t.t), 'rate has its spaces', JSON.stringify(t.t.slice(0, 160)));
      if (pg === 'withdraw') h.ok(/500(?![\d\s.,]*\d{3})/.test(t.t), 'withdraw starts at 500'); }
    h.eq(errs, [], 'no page errors');
    srv.close();
  } finally { await b.close(); }
  // an older database: old catalogue and built-ins saved, some figures the owner chose
  await again(async st => {
    await st.collection('settings').updateOne({ _id: 'main' }, { $set: { minWithdraw: 8000, minDeposit: 2000, welcomeBonus: 5000, withdrawFeeBands: [], vipCfg: { metric: 'team', levels: [{ level: 1, name: 'Mine', threshold: 7 }] }, salaryCfg: { weekly: { enabled: true, mode: 'fixed', amount: 5000 }, monthly: { enabled: false, mode: 'fixed', amount: 20000 } } } });
    const row = (n, price, x) => ({ _id: 'product-' + n, key: 'product-' + n, regionKey: 'ci', name: 'N' + n, order: n, ...{ price, cycle: 150, expectedReturn: price * 30, points: 10 }, ...x });
    await st.collection('products').insertOne(row(1, 30000)); await st.collection('products').insertOne(row(2, 95000)); await st.collection('products').insertOne(row(3, 6000, { cycle: 365, expectedReturn: 438000, points: 77 }));
  });
  s = await S('ci'); f = await F('ci'); h.eq([s.minWithdraw, s.minDeposit, s.welcomeBonus, (s.withdrawFeeBands || []).length], [500, 2000, 200, 0], 'old built-ins change; the owner\'s 2,000 and emptied table stay');
  h.eq([f.vip.levels.length, f.vip.levels[0].name, f.salary.weekly.amount, f.salary.weekly.enabled, f.salary.monthly.amount], [1, 'Mine', 5000, true, 2500], 'the owner\'s VIP and running salary stay');
  const q = k => p => p.key === 'product-' + k; let ps = await P('ci'); h.eq([1, 2, 3].map(k => { const x = ps.find(q(k)); return [x.price, x.expectedReturn, x.points]; }), [[1500, 109500, 15], [95000, 2850000, 950], [6000, 438000, 77]], 'an old product gets the table; a price or points the owner chose stay');
  h.eq((await items()).length, 5, 'rewards are not doubled');
  await h.admin('POST', '/admin/settings/update', { settings: { minWithdraw: 8000 } }, 'ci'); await h.withDb(async () => {}); await h.sleep(1000); h.eq((await S('ci')).minWithdraw, 8000, 'runs only once: a later edit survives a restart');
  h.eq((await S('ug')).minWithdraw, 5000, 'Uganda untouched'); h.ok(ug.length > 100, 'read');
  await h.finish("Côte d'Ivoire values");
})().catch(h.fail);
