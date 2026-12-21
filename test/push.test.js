'use strict';
// Push notifications: the address check, news pushed with a picture, won-ticket alerts (once, only for a win, only to the phone that bought it), dead subscriptions removed.
// A fake browser push service (https, self-signed) receives the real encrypted messages and this test decrypts them with the phone's own key. Run: node test/push.test.js
const { spawn, execSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), https = require('https'), crypto = require('crypto');
const fakes = require('./fakes'); const push = require('../push');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const raw = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));
// RFC 8291 (aes128gcm) receive side, so the test can read what the server really sent
function decrypt(body, ecdh, auth) {
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const secret = ecdh.computeSecret(asPub), ua = ecdh.getPublicKey();
  const ikm = hkdf(auth, secret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32);
  const key = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', key, nonce); d.setAuthTag(ct.slice(ct.length - 16)); const pt = Buffer.concat([d.update(ct.slice(0, ct.length - 16)), d.final()]);
  let end = pt.length - 1; while (end > 0 && pt[end] === 0) end--; return JSON.parse(pt.slice(0, end).toString());
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-')); execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${dir}/k.pem -out ${dir}/c.pem -days 2 -subj /CN=127.0.0.1 2>/dev/null`);
  // the fake push service: remembers every message, answers 201, or 410 for the path /gone/...
  const got = []; const ps = https.createServer({ key: fs.readFileSync(dir + '/k.pem'), cert: fs.readFileSync(dir + '/c.pem') }, (req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => { got.push({ url: req.url, h: req.headers, body: Buffer.concat(chunks) }); res.writeHead(/^\/gone\//.test(req.url) ? 410 : 201); res.end(); });
  }); await new Promise(r => ps.listen(0, '127.0.0.1', r)); const pp = ps.address().port;
  const f = fakes(), fp = await f.start(), port = 3600 + Math.floor(Math.random() * 90);
  const env = Object.assign({}, process.env, { PORT: String(port), ADMIN_KEY: 'adminkey123', ADMIN_PATH: 'sec9', MARZPAY_KEY: 'k', MARZSMS_KEY: 'k', MARZPAY_BASE: 'http://127.0.0.1:' + fp, MARZSMS_BASE: 'http://127.0.0.1:' + fp, TIPS_DATA_DIR: dir + '/data', TIPS_BACKUP_DIR: dir + '/bk', TIPS_SECRETS_FILE: dir + '/none.js', KT_PUSH_ALLOW_LOCAL: '1', KT_PUSH_INSECURE_TEST: '1', KT_WIN_SCAN_MS: '300', KT_ORDER_TTL_MS: '600000' });
  const srv = spawn('node', ['server.js'], { env, stdio: 'ignore' }); const U = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 40; i++) { try { await fetch(U + '/health'); break; } catch (_) { await sleep(150); } }
  const call = async (p, o = {}, dev) => { const r = await fetch(U + p, Object.assign({ headers: { 'x-device': dev || 'a'.repeat(32), 'Content-Type': 'application/json', 'x-admin-key': 'adminkey123' } }, o, { body: o.body ? JSON.stringify(o.body) : undefined })); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
  const phone = path => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, sub: { endpoint: `https://127.0.0.1:${pp}${path}`, keys: { p256dh: b64u(e.getPublicKey()), auth: b64u(auth) } } }; };
  try {
    // 1. the address check
    ok(push.okEndpoint('https://fcm.googleapis.com/fcm/send/abc') && push.okEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x') && push.okEndpoint('https://web.push.apple.com/Q1') && push.okEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x'), 'real browser push services are accepted');
    ok(!push.okEndpoint('http://fcm.googleapis.com/x') && !push.okEndpoint('https://evil.example.com/x') && !push.okEndpoint('https://fcm.googleapis.com.evil.com/x') && !push.okEndpoint('https://user:pw@fcm.googleapis.com/x') && !push.okEndpoint('https://fcm.googleapis.com:8443/x') && !push.okEndpoint('https://127.0.0.1/x') && !push.okEndpoint('https://169.254.169.254/latest'), 'plain http, other hosts, look-alikes, ports, passwords and internal addresses are refused');
    const key = (await call('/api/push/key')).j.key; ok(/^[A-Za-z0-9_-]{80,90}$/.test(key), 'the public key is served');
    // 2. subscribing
    const A = phone('/ok/a'), B = phone('/ok/b'), G = phone('/gone/g'), DA = 'a'.repeat(32), DB = 'b'.repeat(32), DG = 'c'.repeat(32);
    ok((await call('/api/push/subscribe', { method: 'POST', body: { subscription: A.sub } }, DA)).j.ok, 'a phone can subscribe');
    ok((await call('/api/push/subscribe', { method: 'POST', body: { subscription: B.sub } }, DB)).j.ok && (await call('/api/push/subscribe', { method: 'POST', body: { subscription: G.sub } }, DG)).j.ok, 'two more phones subscribe');
    ok((await call('/api/push/subscribe', { method: 'POST', body: { subscription: A.sub } }, DA)).j.ok, 'subscribing twice with the same address is fine');
    const bad = [{ endpoint: 'https://evil.example.com/x', keys: A.sub.keys }, { endpoint: A.sub.endpoint, keys: { p256dh: 'AAAA', auth: A.sub.keys.auth } }, { endpoint: A.sub.endpoint, keys: { p256dh: A.sub.keys.p256dh, auth: 'x' } }, { endpoint: 5, keys: {} }, null, 'x'];
    let allBad = true; for (const s of bad) allBad = allBad && (await call('/api/push/subscribe', { method: 'POST', body: { subscription: s } }, DA)).s === 400; ok(allBad, 'wrong addresses and wrong keys are refused');
    ok((await call('/api/push/subscribe', { method: 'POST', body: { subscription: A.sub }, headers: { 'Content-Type': 'application/json' } }, 'zz')).s === 400, 'a device id is required');
    const st = (await call('/sec9/api/settings')).j; ok(st.pushSubs === 3 && st.pushWon === true, 'admin settings show 3 subscribers and won-ticket alerts on (' + st.pushSubs + ')');
    // 3. news with a picture is pushed to everyone
    const png = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'public', 'favicon-48.png')).toString('base64');
    got.length = 0; const na = (await call('/sec9/api/news', { method: 'POST', body: { title: 'Big weekend: Arsenal at home', body: 'Our team has the full list of picks.\n\nSecond paragraph.', image: png } })).j; ok(na.id, 'an article is posted');
    for (let i = 0; i < 40 && got.length < 3; i++) await sleep(100);
    ok(got.length === 3, 'the article was pushed to all 3 phones (' + got.length + ')');
    const ga = got.find(x => x.url === '/ok/a'); ok(ga && /^vapid /i.test(ga.h.authorization || '') && ga.h['content-encoding'] === 'aes128gcm' && Number(ga.h.ttl) > 0, 'it is a signed (VAPID), encrypted web push');
    const pa = ga ? decrypt(ga.body, A.e, A.auth) : {}; ok(pa.title === 'Big weekend: Arsenal at home' && /Our team has the full list/.test(pa.body) && pa.image === '/n/' + na.id + '?v=' + (await call('/api/news/' + na.id)).j.article.img && pa.url === '/#/n/' + na.id && pa.kind === 'news', 'the message carries the title, the start of the text, the picture and the article link: ' + JSON.stringify(pa).slice(0, 160));
    await sleep(300); ok((await call('/sec9/api/settings')).j.pushSubs === 2, 'the phone whose subscription the push service says is gone (410) is removed');
    got.length = 0; await call('/sec9/api/news', { method: 'POST', body: { title: 'Quiet one', body: 'No alert for this one.', notify: false } }); await sleep(700); ok(got.length === 0, 'an article posted with "notify" off sends nothing');
    got.length = 0; await call('/sec9/api/news/' + na.id, { method: 'PUT', body: { title: 'Big weekend (edited)', body: 'Edited text.' } }); await sleep(700); ok(got.length === 0, 'editing an article does not push it again');
    const nt = (await call('/sec9/api/news', { method: 'POST', body: { title: 'No picture here', body: 'Text only.' } })).j; await sleep(900);
    const gb = got.find(x => x.url === '/ok/b'), pb = gb ? decrypt(gb.body, B.e, B.auth) : {}; ok(pb.title === 'No picture here' && pb.image === '', 'an article without a picture pushes with no picture');
    // 4. unread count
    const un = (await call('/api/news/unread?since=0')).j; ok(un.count === 3 && un.latest > 0, 'unread count (3 articles) is ' + un.count);
    ok((await call('/api/news/unread?since=' + un.latest)).j.count === 0 && (await call('/api/news/unread?since=abc')).j.count === 3, 'nothing unread after the newest one; a junk value counts all');
    // 5. won tickets
    const mkCat = async name => (await call('/sec9/api/categories', { method: 'POST', body: { name, price: 2000 } })).j.category;
    const addG = async (c, i) => (await call('/sec9/api/games', { method: 'POST', body: { categoryId: c.id, day: 'today', home: 'H' + i, away: 'A' + i, league: 'L', time: '20:00', tip: 'Home win', odds: 1.5 } })).j.game;
    const buy = async (c, dev, ph) => { const p = await call('/api/pay', { method: 'POST', body: { device: dev, categoryId: c.id, phone: ph } }, dev); await fetch(`http://127.0.0.1:${fp}/fake/approve/${Object.keys(f.st.collects).pop()}`); let s = ''; for (let i = 0; i < 40 && s !== 'paid'; i++) { await sleep(300); s = (await call('/api/order/' + p.j.orderId, {}, dev)).j.status; } return { id: p.j.orderId, s }; };
    const c1 = await mkCat('VVIP'), g1 = [await addG(c1, 1), await addG(c1, 2), await addG(c1, 3)];
    const oa = await buy(c1, DA, '0772000111'); ok(oa.s === 'paid', 'phone A buys the VVIP category');
    const res = (g, r) => call('/sec9/api/games/' + g.id + '/result', { method: 'POST', body: { result: r } });
    got.length = 0; await res(g1[0], 'won'); await res(g1[1], 'won'); await sleep(1000); ok(got.filter(x => x.url === '/ok/a').length === 0, 'no alert while a game is still waiting for a result');
    await res(g1[2], 'lost'); for (let i = 0; i < 40 && !got.find(x => x.url === '/ok/a'); i++) await sleep(100);
    const gw = got.find(x => x.url === '/ok/a'), pw = gw ? decrypt(gw.body, A.e, A.auth) : {}; ok(pw.kind === 'win' && pw.title === 'Your tips won!' && pw.body === 'VVIP: 2 of 3 tips won. Tap to see the results.' && pw.url === '/#/o/' + oa.id && pw.image === '', 'when the results are in and most won, the buyer gets "Your tips won!" with the score: ' + JSON.stringify(pw));
    ok(!got.find(x => x.url === '/ok/b'), 'a phone that did not buy it gets nothing');
    got.length = 0; await res(g1[2], 'won'); await res(g1[2], 'lost'); await sleep(1200); ok(got.length === 0, 'changing a result later does not send the alert again');
    // a lost ticket sends nothing
    const c2 = await mkCat('LOSERS'), g2 = [await addG(c2, 4), await addG(c2, 5)]; const ob = await buy(c2, DA, '0772000111'); ok(ob.s === 'paid', 'a second category is bought');
    got.length = 0; await res(g2[0], 'lost'); await res(g2[1], 'won'); await sleep(1200); ok(got.length === 0, 'a ticket where half or fewer won sends no alert');
    // switching won-ticket alerts off
    const set = (await call('/sec9/api/settings')).j; const put = b => call('/sec9/api/settings', { method: 'PUT', body: Object.assign({ smsDailyCap: set.smsDailyCap, footerNotice: true, promoOn: false, promoText: '', promoCat: '', liveEveryMin: 5 }, b) });
    ok((await put({ pushWon: false })).j.ok && (await call('/sec9/api/settings')).j.pushWon === false, 'the admin can switch won-ticket alerts off');
    const c3 = await mkCat('OFF'), g3 = [await addG(c3, 6)]; await buy(c3, DA, '0772000111'); got.length = 0; await res(g3[0], 'won'); await sleep(1200); ok(got.length === 0, 'with the switch off, nothing is sent');
    // 6. unsubscribe: only from the same device
    ok((await call('/api/push/unsubscribe', { method: 'POST', body: { endpoint: A.sub.endpoint } }, DB)).j.ok && (await call('/sec9/api/settings')).j.pushSubs === 2, 'another device cannot remove a subscription');
    await call('/api/push/unsubscribe', { method: 'POST', body: { endpoint: A.sub.endpoint } }, DA); ok((await call('/sec9/api/settings')).j.pushSubs === 1, 'the phone itself can unsubscribe');
    // 7. flood guard
    let lim = 0; for (let i = 0; i < 40; i++) if ((await call('/api/push/subscribe', { method: 'POST', body: { subscription: { endpoint: 'https://evil.example.com/' + i, keys: A.sub.keys } } }, DA)).s === 429) lim++; ok(lim > 0, 'a flood of subscribe requests is limited');
  } catch (e) { ok(false, 'crashed: ' + e.stack.split('\n').slice(0, 5).join(' | ')); }
  srv.kill(); ps.close(); console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);
})();
