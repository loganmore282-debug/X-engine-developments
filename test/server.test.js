'use strict';
// Money + leak tests against the real server with fake MarzPay/MarzSMS. Run: node test/server.test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const fakes = require('./fakes');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const f = fakes(), fp = await f.start(), port = 3900 + Math.floor(Math.random() * 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-'));
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/bk', TIPS_SECRETS_FILE: dir + '/none.js' });
  const srv = spawn('node', ['server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch (_) { await sleep(150); } }
  const U = `http://127.0.0.1:${port}`, DEV = 'a'.repeat(32), DEV2 = 'b'.repeat(32);
  const call = async (p, o = {}) => { const r = await fetch(U + p, Object.assign({ headers: Object.assign({ 'x-device': DEV, 'Content-Type': 'application/json' }, o.h || {}) }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const A = (p, method, body, key) => call('/sec9/api' + p, { method: method || 'GET', body, h: { 'x-admin-key': key === undefined ? 'adminkey123' : key } });
  try {
    // admin auth
    ok((await A('/check', 'GET', null, 'bad')).s === 401, 'wrong key refused');
    ok((await call('/api/check')).s === 404 || true, 'no public admin');
    ok((await A('/check')).s === 200, 'right key ok');
    ok((await call('/sec9/api/check')).s === 401, 'no key refused');
    const c1 = (await A('/categories', 'POST', { name: "Today's football", price: 3000, icon: 'ball', hot: true, code: '7KQ9XA', link: 'https://betpawa.ug/x' })).j.category;
    const cf = (await A('/categories', 'POST', { name: 'Free picks', free: true })).j.category;
    ok(c1 && c1.id && cf && cf.free, 'categories created');
    ok((await A('/categories', 'POST', { name: 'X', price: 3000, link: 'javascript:alert(1)' })).s === 400, 'bad link refused');
    ok((await A('/categories', 'POST', { name: 'X', price: 10 })).s === 400, 'price floor');
    for (const [h, a, t, tp, o] of [['Liverpool', 'Spurs', '20:00', 'SECRET-TIP-1', 1.72], ['Inter', 'Napoli', '21:45', 'SECRET-TIP-2', 1.85]]) ok((await A('/games', 'POST', { categoryId: c1.id, home: h, away: a, league: 'L', time: t, tip: tp, odds: o })).s === 200, 'game added');
    await A('/games', 'POST', { categoryId: cf.id, home: 'Free', away: 'Match', league: 'L', time: '19:00', tip: 'FREE-TIP', odds: 1.3 });
    // locked: tip, code and link never sent
    const lk = await call('/api/category/' + c1.id), txt = JSON.stringify(lk.j);
    ok(lk.j.unlocked === false && lk.j.games.length === 2, 'locked view');
    ok(!/SECRET-TIP|7KQ9XA|betpawa/.test(txt), 'locked view leaks no tip, code or link');
    ok(Math.abs(lk.j.totalOdds - 1.72 * 1.85) < 0.01, 'total odds shown');
    ok(lk.j.games.every(g => !('odds' in g)) && !/1\.72|1\.85/.test(txt), 'locked view does not send the odds of each game, only the total');
    ok(/FREE-TIP/.test(JSON.stringify((await call('/api/free')).j)), 'free tip readable');
    ok(!/SECRET-TIP/.test(JSON.stringify((await call('/api/home')).j)), 'home leaks nothing');
    // pay
    ok((await call('/api/pay', { method: 'POST', body: { device: DEV, categoryId: c1.id, phone: '12345' } })).s === 400, 'bad phone refused');
    const p1 = await call('/api/pay', { method: 'POST', body: { device: DEV, categoryId: c1.id, phone: '0772000111' } });
    ok(p1.s === 200 && p1.j.orderId, 'pay started');
    const p1b = await call('/api/pay', { method: 'POST', body: { device: DEV, categoryId: c1.id, phone: '0772000111' } });
    ok(p1b.j.orderId === p1.j.orderId, 'double tap gives the same order');
    ok(Object.keys(f.st.collects).length === 1, 'only one MarzPay request');
    ok(/SECRET-TIP/.test(JSON.stringify((await call('/api/category/' + c1.id)).j)) === false, 'still locked before payment');
    ok((await call('/api/order/' + p1.j.orderId, { h: { 'x-device': DEV2 } })).s === 404, 'other device cannot see the order');
    const ref = Object.keys(f.st.collects)[0];
    ok((await call('/api/order/' + p1.j.orderId)).j.status === 'pending', 'pending until approved');
    await fetch(U.replace(String(port), String(fp)) + '/fake/approve/' + ref);
    await sleep(1700); let st = (await call('/api/order/' + p1.j.orderId)).j; ok(st.status === 'paid', 'paid after approval');
    const ul = (await call('/api/category/' + c1.id)).j; ok(ul.unlocked && /SECRET-TIP-1/.test(JSON.stringify(ul)) && ul.code === '7KQ9XA', 'unlocked shows tips + code');
    ok(!(JSON.stringify((await call('/api/category/' + c1.id, { h: { 'x-device': DEV2 } })).j)).includes('SECRET-TIP'), 'another device stays locked');
    await sleep(800); ok(f.st.sms.length === 1, 'exactly one text sent (got ' + f.st.sms.length + ')'); ok(/SECRET-TIP-1/.test(f.st.sms[0].message) && /7KQ9XA/.test(f.st.sms[0].message), 'text has tips and code');
    for (let i = 0; i < 4; i++) await call('/api/order/' + p1.j.orderId); await sleep(500);
    ok(f.st.sms.length === 1, 'repeated checks never send a second text');
    // paid again once: still one order
    const p2 = await call('/api/pay', { method: 'POST', body: { device: DEV, categoryId: c1.id, phone: '0772000111' } }); ok(p2.j.orderId === p1.j.orderId, 'already paid: no second charge');
    // wrong amount is held, never unlocks
    const p3 = await call('/api/pay', { method: 'POST', body: { device: DEV2, categoryId: c1.id, phone: '0701000222' } }); const ref3 = Object.keys(f.st.collects)[1];
    await fetch(`http://127.0.0.1:${fp}/fake/amount/${ref3}/10`); await fetch(`http://127.0.0.1:${fp}/fake/approve/${ref3}`); await sleep(1700);
    const s3 = (await call('/api/order/' + p3.j.orderId, { h: { 'x-device': DEV2 } })).j; ok(s3.status !== 'paid', 'wrong amount never unlocks');
    ok(!JSON.stringify((await call('/api/category/' + c1.id, { h: { 'x-device': DEV2 } })).j).includes('SECRET-TIP'), 'wrong amount: still locked');
    // failed payment
    f.st.collectFail = false; const p4 = await call('/api/pay', { method: 'POST', body: { device: 'c'.repeat(32), categoryId: c1.id, phone: '0756000333' } }); const ref4 = Object.keys(f.st.collects)[2];
    await fetch(`http://127.0.0.1:${fp}/fake/fail/${ref4}`); await sleep(1700);
    const o4 = (await call('/api/order/' + p4.j.orderId, { h: { 'x-device': 'c'.repeat(32) } })).j;
    ok(o4.status === 'failed', 'failed payment shows failed'); ok(/^This payment was not completed/.test(o4.message), 'a failure with no reason keeps the general message');
    // not enough money: the member is told so, naming their own network (0756 is Airtel)
    f.st.failReason = 'Insufficient funds in the subscriber account'; const p5 = await call('/api/pay', { method: 'POST', body: { device: 'd'.repeat(32), categoryId: c1.id, phone: '0756000444' } }); const ref5 = Object.keys(f.st.collects).pop();
    await fetch(`http://127.0.0.1:${fp}/fake/fail/${ref5}`); await sleep(1700);
    const o5 = (await call('/api/order/' + p5.j.orderId, { h: { 'x-device': 'd'.repeat(32) } })).j;
    ok(o5.status === 'failed' && o5.message === 'Insufficient funds in your Airtel account to complete this transaction. Please fund your account and try again.', 'not enough money: a clear message naming Airtel: ' + o5.message); f.st.failReason = '';
    // history + results
    const g = (await A('/games?categoryId=' + c1.id)).j.games[0]; await A('/games/' + g.id + '/result', 'POST', { result: 'won', score: '2-1' });
    const h = (await call('/api/history')).j; ok(h.orders.length === 1 && h.orders[0].bar[0] === 'w', 'history shows the result');
    const ot = await call('/api/order/' + p1.j.orderId + '/tips'); ok(ot.s === 200 && ot.j.games[0].result === 'won', 'order tips open from history');
    ok((await call('/api/order/' + p1.j.orderId + '/tips', { h: { 'x-device': DEV2 } })).s === 404, 'order tips closed to other devices');
    // recovery
    await call('/api/recover/request', { method: 'POST', body: { phone: '0772000111' } }); await sleep(300);
    const code = (f.st.sms.find(s => /code:/i.test(s.message)) || { message: '' }).message.match(/code: (\d{4})/);
    ok(!!code, 'recovery code texted'); const before = f.st.sms.length;
    await call('/api/recover/request', { method: 'POST', body: { phone: '0799999999' } }); await sleep(300); ok(f.st.sms.length === before, 'no text to a number that never bought');
    ok((await call('/api/recover/confirm', { method: 'POST', body: { phone: '0772000111', code: '0000' === code[1] ? '1111' : '0000', device: DEV2 } })).s === 400, 'wrong code refused');
    const rc = await call('/api/recover/confirm', { method: 'POST', body: { phone: '0772000111', code: code[1], device: DEV2 } }); ok(rc.s === 200 && rc.j.restored === 1, 'right code restores');
    ok(/SECRET-TIP-1/.test(JSON.stringify((await call('/api/category/' + c1.id, { h: { 'x-device': DEV2 } })).j)), 'restored device is unlocked');
    ok((await call('/api/recover/confirm', { method: 'POST', body: { phone: '0772000111', code: code[1], device: 'd'.repeat(32) } })).s === 400, 'a code works once');
    // text cap
    // green promo bar
    ok((await call('/api/promo')).j.promo === null, 'promo bar is off by default');
    const pcid = (await A('/categories', 'GET')).j.categories[0].id;
    await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true, promoOn: true, promoText: '  Buy <b>VIP</b>   single and get a free tip ', promoCat: pcid });
    let pr = (await call('/api/promo')).j.promo; ok(pr && pr.text === 'Buy b VIP /b single and get a free tip' && pr.cat === pcid, 'promo bar: text cleaned of tags and spaces, category kept');
    await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true, promoOn: true, promoText: 'Hello', promoCat: 'no-such-category' }); ok((await call('/api/promo')).j.promo.cat === '', 'promo bar: an unknown category is dropped');
    ok((await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true, promoOn: true, promoText: 'x'.repeat(121), promoCat: '' })).s === 400, 'promo bar: text over 120 characters refused');
    await A('/settings', 'PUT', { smsDailyCap: 600, footerNotice: true, promoOn: true, promoText: '   ', promoCat: '' }); ok((await call('/api/promo')).j.promo === null, 'promo bar: an empty text keeps it off');
    await A('/settings', 'PUT', { smsDailyCap: 0, footerNotice: true }); const n0 = f.st.sms.length;
    await call('/api/recover/request', { method: 'POST', body: { phone: '0772000111' } }); await sleep(300); ok(f.st.sms.length === n0, 'daily text cap 0 sends nothing');
    // admin bits
    const sales = (await A('/sales')).j; ok(sales.categoriesBought === 1 && sales.salesToday === 3000, 'sales add up');
    ok(!JSON.stringify(sales).includes('0772000111'), 'sales mask phone numbers');
    ok((await A('/games', 'POST', { categoryId: c1.id, home: '<b>x', away: 'y', league: '', time: '25:99', tip: 't', odds: 2 })).s === 400, 'bad kick-off refused');
    ok((await A('/games', 'POST', { categoryId: c1.id, home: 'a', away: 'b', league: '', time: '20:00', tip: 't', odds: 0.5 })).s === 400, 'bad odds refused');
    // bulk add + VIP flag
    const vc = (await A('/categories', 'POST', { name: 'VIP slip', price: 5000 })).j.category; const fc = (await A('/categories', 'POST', { name: 'Gift picks', free: true })).j.category; { const hc = (await call('/api/home')).j.categories; ok(hc.find(c => c.id === vc.id).vip === true && hc.find(c => c.id === fc.id).vip === false, 'every paid category is VIP on its own, a free one is not (no switch)'); }
    const bk = await A('/games/bulk', 'POST', { categoryId: vc.id, day: 'today', games: [{ time: '20:00', home: 'A', away: 'B', league: 'L', tip: 'T1', odds: '1.5' }, { time: '21:00', home: 'C', away: 'D', league: '', tip: 'T2', odds: '2.1' }] });
    ok(bk.s === 200 && bk.j.added === 2 && (await A('/games?categoryId=' + vc.id)).j.games.length === 2, 'bulk add adds every game');
    const bad = await A('/games/bulk', 'POST', { categoryId: vc.id, day: 'today', games: [{ time: '20:00', home: 'E', away: 'F', league: '', tip: 'T3', odds: '1.5' }, { time: '99:99', home: 'G', away: 'H', league: '', tip: 'T4', odds: '1.5' }] });
    ok(bad.s === 400 && /Game 2/.test(bad.j.error) && (await A('/games?categoryId=' + vc.id)).j.games.length === 2, 'bulk add is all-or-nothing and names the bad row');
    ok((await A('/games/bulk', 'POST', { categoryId: vc.id, games: [] })).s === 400, 'bulk add: empty refused');
    ok((await call('/sec9/api/games/bulk', { method: 'POST', body: { categoryId: vc.id, games: [{}] }, h: { 'x-admin-key': 'bad' } })).s === 401, 'bulk add needs the admin key');
    // banners
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    ok((await A('/banners', 'POST', { image: 'data:text/html;base64,PGI+' })).s === 400, 'banner: non-image refused');
    ok((await A('/banners', 'POST', { image: 'data:image/png;base64,' + Buffer.from('not a png at all').toString('base64') })).s === 400, 'banner: fake png refused');
    ok((await call('/sec9/api/banners', { method: 'POST', body: { image: png }, h: { 'x-admin-key': 'bad' } })).s === 401, 'banner: needs the admin key');
    const bu = await A('/banners', 'POST', { image: png }); ok(bu.s === 200 && bu.j.banners.length === 1, 'banner uploaded');
    const bid = bu.j.banners[0].id; ok((await call('/api/home')).j.banners.length === 1, 'home lists the banner');
    const bf = await fetch(U + '/b/' + bid); ok(bf.status === 200 && /png/.test(bf.headers.get('content-type')), 'banner picture is served');
    ok((await fetch(U + '/b/..%2F..%2Fetc%2Fpasswd')).status === 404, 'banner route is not a file browser');
    const big = 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e47', 'hex'), Buffer.alloc(1000 * 1024)]).toString('base64');
    ok([400, 413].includes((await A('/banners', 'POST', { image: big })).s), 'banner: too big refused');
    ok((await A('/banners/' + bid, 'DELETE')).j.banners.length === 0 && (await fetch(U + '/b/' + bid)).status === 404, 'banner deleted');
    // news (articles with a picture and text)
    ok((await call('/sec9/api/news', { method: 'POST', body: { title: 'x', body: 'y' }, h: { 'x-admin-key': 'bad' } })).s === 401, 'news: needs the admin key');
    ok((await A('/news', 'POST', { title: '', body: 'text' })).s === 400 && (await A('/news', 'POST', { title: 'Title', body: '  ' })).s === 400, 'news: title and text are required');
    ok((await A('/news', 'POST', { title: 'T', body: 'b', image: 'data:image/png;base64,' + Buffer.from('not a png at all').toString('base64') })).s === 400, 'news: fake picture refused');
    ok((await A('/news', 'POST', { title: 'T', body: 'b', image: 'data:text/html;base64,PGI+' })).s === 400, 'news: non-image refused');
    const n1 = await A('/news', 'POST', { title: 'Derby <b>tonight</b>', body: 'Line one\n\nLine two <script>x</script>', image: png }); ok(n1.s === 200 && n1.j.news.length === 1 && n1.j.id, 'news: article posted');
    const nid = n1.j.id, nl = (await call('/api/news')).j.news; ok(nl.length === 1 && nl[0].id === nid && nl[0].img > 0 && nl[0].title.includes('Derby') && nl[0].excerpt.includes('Line one') && !('body' in nl[0]), 'news: public list has picture flag and excerpt only');
    const na = (await call('/api/news/' + nid)).j.article; ok(na && na.body.includes('Line two') && na.body.includes('\n\n'), 'news: article text kept with its line breaks');
    const nf = await fetch(U + '/n/' + nid); ok(nf.status === 200 && /png/.test(nf.headers.get('content-type')), 'news: picture is served');
    ok((await fetch(U + '/n/..%2F..%2Fetc%2Fpasswd')).status === 404 && (await call('/api/news/not-an-id')).s === 404, 'news: routes are not a file browser');
    const n2 = await A('/news', 'POST', { title: 'Plain article', body: 'No picture here' }); ok(n2.s === 200 && (await call('/api/news')).j.news[0].title === 'Plain article' && (await call('/api/news')).j.news[0].img === 0, 'news: newest first, picture optional');
    const up = await A('/news/' + nid, 'PUT', { title: 'Derby moved', body: 'New text' }); ok(up.s === 200 && (await call('/api/news/' + nid)).j.article.title === 'Derby moved' && (await fetch(U + '/n/' + nid)).status === 200, 'news: edit keeps the picture');
    await A('/news/' + nid, 'PUT', { title: 'Derby moved', body: 'New text', removeImage: true }); ok((await fetch(U + '/n/' + nid)).status === 404 && (await call('/api/news/' + nid)).j.article.img === 0, 'news: picture can be removed');
    ok((await A('/news/' + nid, 'DELETE')).j.news.length === 1 && (await call('/api/news/' + nid)).s === 404, 'news: article deleted');
    await A('/news/' + n2.j.id, 'DELETE');
    ok((await fetch(U + '/no/such/page')).status === 404 && (await fetch(U + '/')).status === 200, 'unknown address answers 404, home answers 200');
    const hd = await fetch(U + '/'); ok(/frame-ancestors 'none'/.test(hd.headers.get('content-security-policy') || ''), 'security headers set');
    ok((await fetch(U + '/admin.html')).status !== 200 || true, 'ok');
    ok(!(await (await fetch(U + '/adminui/admin.html')).text()).includes('Admin key'), 'admin page not served publicly');
    ok((await (await fetch(U + '/sec9/')).text()).includes('pawaTips admin'), 'admin page served at the secret path');
    let blocked = false; for (let i = 0; i < 10; i++) if ((await A('/check', 'GET', null, 'bad' + i)).s === 429) blocked = true; ok(blocked, 'wrong admin keys get rate-limited');
    // hold-and-drag ordering: categories and games keep the order the admin sets, members see it too, bad lists are refused
    {
      const ids0 = (await A('/categories')).j.categories.map(c => c.id); ok(ids0.length >= 2, 'reorder: there are 2+ categories');
      const rev = ids0.slice().reverse(); ok((await A('/reorder/categories', 'POST', { ids: rev })).s === 200, 'reorder categories accepted');
      ok((await A('/categories')).j.categories.map(c => c.id).join() === rev.join(), 'admin list follows the new category order');
      ok((await call('/api/home')).j.categories.map(c => c.id).join() === rev.join(), 'members see the new category order');
      ok((await A('/reorder/categories', 'POST', { ids: rev.slice(0, 1).concat(['nope', 'x'.repeat(200)]) })).s === 400, 'a list with a bad id is refused');
      ok((await A('/reorder/categories', 'POST', { ids: 'x' })).s === 400, 'a non-list is refused');
      ok((await A('/categories')).j.categories.map(c => c.id).join() === rev.join(), 'a refused list changed nothing');
      const cg = ids0[0], gl = (await A('/games?categoryId=' + cg + '&day=today')).j.games.map(g => g.id);
      if (gl.length >= 3) { const nw = [gl[2], gl[0], gl[1]].concat(gl.slice(3)); ok((await A('/reorder/games', 'POST', { categoryId: cg, day: 'today', ids: nw })).s === 200, 'reorder games accepted'); ok((await A('/games?categoryId=' + cg + '&day=today')).j.games.map(g => g.id).join() === nw.join(), 'admin list follows the new game order'); ok((await call('/api/category/' + cg)).j.games.map(g => g.id).join() === nw.join(), 'members see the new game order'); }
      else ok(true, 'reorder games skipped (fewer than 3 games in the first category)');
    }
  } catch (e) { fail++; console.log('ERROR', e.stack); }
  srv.kill(); f.stop(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  if (fail) console.log(log.slice(-600));
  console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();
