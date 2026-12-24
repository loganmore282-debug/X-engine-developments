'use strict';
// SECURITY: sign-in, admin credentials, headers and the unsafe-input paths, against the REAL server (and the database code directly where noted).
//   - the server answers on the loopback address only (nothing can reach it around nginx and so spoof X-Forwarded-For)
//   - one stranger cannot lock the owner / a staff member out of the admin; guessing the master key on other routes is counted and locked
//   - parallel password guesses are limited; every way of typing one phone number is ONE account (and the two countries stay apart)
//   - a banned member's session cannot move money; a deleted member's session is dead at once
//   - __proto__ / operator keys at any depth never reach the database layer; unknown addresses answer JSON, errors never print a stack
//   - CORS and security headers; the deploy webhook's signature; forged gateway callbacks credit nothing
//   - backup files and the data folder are owner-only; a damaged backup is refused before anything is written
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), zlib = require('zlib'), { execFileSync } = require('child_process');
const { harness } = require('./test-choco-lib');
const h = harness('sec-auth');
let ipN = 0; const freshIp = () => '10.2.' + (++ipN >> 8 & 255) + '.' + (ipN & 255);
const fx = (method, p, { token, body, ip, headers } = {}) => { const hd = Object.assign({ 'x-forwarded-for': ip || freshIp() }, headers || {}); if (body) hd['content-type'] = 'application/json'; if (token) hd.authorization = 'Bearer ' + token;
  return fetch(h.base + p, { method, headers: hd, body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }).then(async r => { const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {} return { s: r.status, j, t, r }; }); };
(async () => { try {
  const WH = 'deploy-hook-secret-for-the-test';
  await h.start({ DEPLOY_WEBHOOK_SECRET: WH });

  // ── 1. loopback only ──
  h.ok(/listening on 127\.0\.0\.1:/.test(h.out()), 'the server says it listens on 127.0.0.1', h.out().slice(-300));
  const port = new URL(h.base).port;
  const ext = Object.values(os.networkInterfaces()).flat().filter(i => i && !i.internal && i.family === 'IPv4').map(i => i.address);
  for (const a of ext) { let reached = true; try { await fetch('http://' + a + ':' + port + '/health', { signal: AbortSignal.timeout(2500) }); } catch (_) { reached = false; } h.ok(!reached, 'port ' + port + ' is not reachable on ' + a); }

  // ── 2. admin lockouts cannot be used to lock the owner out ──
  for (let i = 0; i < 7; i++) await fx('POST', '/admin/check-key', { body: { key: 'wrong-key-' + i }, ip: '203.0.113.7' });
  let r = await fx('POST', '/admin/check-key', { body: { key: h.KEY }, ip: '203.0.113.7' });
  h.eq(r.s, 429, 'the guessing address is locked');
  r = await fx('POST', '/admin/check-key', { body: { key: h.KEY }, ip: '203.0.113.8' });
  h.eq(r.s, 200, 'a different address (the real owner) still gets in');
  r = await fx('POST', '/admin/check-key', { body: {}, ip: freshIp() }); h.eq(r.s, 401, 'an empty key is refused');
  // staff: same idea
  r = await h.admin('POST', '/admin/admins/create', { username: 'clerk2', password: 'Clerk-password-2' }); h.eq(r.s, 200, 'staff made');
  for (let i = 0; i < 7; i++) await fx('POST', '/admin/login', { body: { username: 'clerk2', password: 'nope-nope-' + i }, ip: '203.0.113.9' });
  r = await fx('POST', '/admin/login', { body: { username: 'clerk2', password: 'Clerk-password-2' }, ip: '203.0.113.9' }); h.eq(r.s, 429, 'the guessing address is locked out of that account');
  r = await fx('POST', '/admin/login', { body: { username: 'clerk2', password: 'Clerk-password-2' }, ip: freshIp() }); h.eq(r.s, 200, 'the real staff member, from another address, still signs in');
  // guessing the master key on a route that is not the login
  const bad = '203.0.113.50'; let last;
  for (let i = 0; i < 32; i++) last = await fx('GET', '/admin/stats?region=ug', { token: 'guess-' + i + '-xxxxxxxxxxxxxxxxx', ip: bad });
  h.eq(last.s, 429, 'thirty wrong keys on any admin route lock that address');
  r = await fx('GET', '/admin/stats?region=ug', { token: h.KEY, ip: bad }); h.eq(r.s, 429, '... even for the right key from there (the answer must not tell a right guess from a wrong one)');
  r = await fx('GET', '/admin/stats?region=ug', { token: h.KEY, ip: freshIp() }); h.eq(r.s, 200, 'the owner elsewhere is not affected');
  r = await fx('GET', '/admin/stats?region=ug', { token: 'e'.repeat(64), ip: freshIp() }); h.eq(r.s, 401, 'an expired-looking session is a plain 401 (and is not counted as a key guess)');

  // ── 3. member login: parallel guesses, collisions ──
  const m = await h.signup(h.UG(1), { fund: 20000 });
  const name = m.email.split('@')[0];   // 256770100001
  const ip = '198.51.100.1';
  const guesses = await Promise.all(Array.from({ length: 30 }, (_, i) => fx('POST', '/auth/login', { body: { phone: name, password: 'Guess-' + i + '-pw' }, ip })));
  h.ok(guesses.every(g => g.s === 401 || g.s === 429), 'thirty parallel guesses: only refusals', guesses.map(g => g.s));
  h.ok(guesses.filter(g => g.s === 401).length <= 5, 'no more than 5 are even checked from one address (the rest are locked)', guesses.filter(g => g.s === 401).length);
  r = await fx('POST', '/auth/login', { body: { phone: name, password: m.password }, ip }); h.eq(r.s, 429, 'the right password is refused from the locked address');
  // all ways of writing the one number are the one account
  const base9 = '770100001';
  for (const v of ['256' + base9, '+256' + base9, base9, '+256 770 100 001', '+256-770-100-001', '00256770100001', ' +256770100001 ', '256770100001abc']) {
    const x = await fx('POST', '/auth/signup', { body: { phone: v, password: 'Another-pass-12', region: 'ug' } });
    h.ok(x.s === 409 || x.s === 400, 'signing up again as "' + v + '" does not make a second account', [x.s, x.j && x.j.code]);
    h.ok(!(x.s === 200), 'never 200 for "' + v + '"');
  }
  // the other country's digits are another account, not a collision
  const ci = await fx('POST', '/auth/signup', { body: { phone: '0770100001', password: 'Another-pass-12', region: 'ci' } }); h.eq(ci.s, 200, 'the same digits in Cote d Ivoire are a separate account');
  r = await fx('POST', '/auth/login', { body: { phone: '0770100001', password: 'Another-pass-12', region: 'ci' } }); h.ok(r.s === 200 && r.j.uid === ci.j.uid, 'and log in to their own');
  // a password that is an object / array / number is refused, not hashed
  for (const pw of [{ $ne: 1 }, ['a'], 123456, null, true]) { const x = await fx('POST', '/auth/login', { body: { phone: name, password: pw }, ip: freshIp() }); h.ok(x.s === 401, 'non-string password refused', [x.s, pw]); }

  // ── 4. banned member: session alive but no money moves; deleted member: session dead ──
  const b = await h.signup(h.UG(2), { fund: 200000 });
  await h.admin('POST', '/admin/ban', { userId: b.uid, action: 'ban', reason: 'test' }, 'ug');
  await h.post(b, '/bank/save', { holder: 'T H', network: 'MTN Mobile Money', phone: b.phone });
  const prods = (await h.call('GET', '/public/products?region=ug')).j.products, p0 = prods.find(p => p.status === 'active' && p.price > 0);
  const bal = async () => { const d = (await h.admin('POST', '/admin/user/detail', { userId: b.uid }, 'ug')).j; return (d.user || d.profile || d).walletBalance; };
  const before = await bal(); h.ok(before >= 200000, 'balance readable by the admin', before);
  const tries = [['/withdraw/request', { amount: 10000, network: 'MTN Mobile Money', phone: b.phone }], ['/invest/create', { tierKey: p0.key }], ['/checkin', {}], ['/points/exchange', { points: 100 }],
    ['/wheel/spin', { requestId: 'banned-spin-0001' }], ['/salary/claim', { period: 'weekly' }], ['/redeem', { code: 'ABCD' }], ['/turntable/spin', {}], ['/team/milestone/claim', { level: 1 }]];
  for (const [rt, body] of tries) { const x = await h.post(b, rt, body); h.ok(x.s >= 400 && x.s !== 500, 'banned member refused on ' + rt, [x.s, x.j]); h.ok(x.j && x.j.code !== 'SUCCESS', 'no success'); }
  h.eq(await bal(), before, 'the banned member\'s wallet did not move');
  const d = await h.signup(h.UG(3));
  let x = await h.get(d, '/account'); h.eq(x.s, 200, 'live session');
  await h.admin('POST', '/admin/user/delete', { userId: d.uid }, 'ug');
  x = await fx('GET', '/account', { token: d.token }); h.eq(x.s, 401, 'a deleted member\'s session is dead at once');
  x = await fx('POST', '/auth/login', { body: { phone: d.email.split('@')[0], password: d.password } }); h.eq(x.s, 401, 'and so is the login');

  // ── 5. odd bodies ──
  const mm = await h.signup(h.UG(4));
  x = await fx('POST', '/account/profile', { token: mm.token, body: '{"name":"Okay Name","__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted2":"yes"}},"a":{"b":{"c":{"$ne":1}}}}' });
  h.ok(x.s === 200 || x.s === 400, 'prototype keys in a body do not crash it', x.s);
  x = await fx('GET', '/health'); h.ok(x.s === 200, 'server still healthy');
  let deep = '{"$ne":1}'; for (let i = 0; i < 40; i++) deep = '{"a":' + deep + '}';
  x = await fx('POST', '/account/profile', { token: mm.token, body: '{"name":"Okay Name","x":' + deep + '}' }); h.ok(x.s < 500, 'a body nested 40 deep is handled', x.s);
  x = await fx('GET', '/nope/not/here'); h.ok(x.s === 404 && x.j && x.j.status === 'error' && !/Cannot GET|express/i.test(x.t), 'unknown address answers JSON, not the framework page', x.t.slice(0, 120));
  x = await fx('POST', '/auth/login', { body: '{"phone":', headers: { 'content-type': 'application/json' } }); h.ok(x.s === 400 && !/at \S+\.js|node_modules|SyntaxError/.test(x.t), 'a malformed body leaks no stack or path', x.t);
  x = await fx('GET', '/orders/detail?id[$ne]=1&id[$gt]=', { token: mm.token }); h.ok(x.s === 404 || x.s === 400, 'operator in a query string is just text', x.s);

  // ── 6. CORS and headers ──
  x = await fx('GET', '/public/settings?region=ug', { headers: { origin: 'https://evil.example' } }); h.ok(!x.r.headers.get('access-control-allow-origin'), 'an unknown origin gets no CORS permission');
  x = await fx('GET', '/public/settings?region=ug', { headers: { origin: 'http://127.0.0.1:8100' } }); h.eq(x.r.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8100', 'the dev origin does');
  x = await fx('GET', '/public/settings?region=ug', { headers: { origin: 'https://choco-platform.com.evil.example' } }); h.ok(!x.r.headers.get('access-control-allow-origin'), 'a look-alike suffix gets none');
  x = await fx('GET', '/public/settings?region=ug', { headers: { origin: 'null' } }); h.ok(!x.r.headers.get('access-control-allow-origin'), 'origin "null" gets none');
  x = await fx('GET', '/account', { token: mm.token });
  for (const [k, v] of [['x-content-type-options', 'nosniff'], ['x-frame-options', 'DENY'], ['referrer-policy', 'no-referrer'], ['cache-control', 'no-store']]) h.eq(x.r.headers.get(k), v, 'header ' + k);
  h.ok(/max-age=\d{7,}/.test(x.r.headers.get('strict-transport-security') || ''), 'HSTS'); h.ok(/camera=\(\)/.test(x.r.headers.get('permissions-policy') || ''), 'Permissions-Policy'); h.ok(!x.r.headers.get('x-powered-by'), 'no x-powered-by');
  x = await fx('GET', '/deposit/callback'); h.ok(/default-src 'none'/.test(x.r.headers.get('content-security-policy') || ''), 'the one HTML page has a locked-down CSP');

  // ── 7. deploy webhook signature ──
  const sign = (b, s) => 'sha256=' + crypto.createHmac('sha256', s).update(b).digest('hex');
  const ping = JSON.stringify({ zen: 'x' });
  x = await fx('POST', '/deploy/webhook', { body: ping, headers: { 'content-type': 'application/json', 'x-github-event': 'ping' } }); h.eq(x.s, 401, 'no signature');
  x = await fx('POST', '/deploy/webhook', { body: ping, headers: { 'content-type': 'application/json', 'x-github-event': 'ping', 'x-hub-signature-256': sign(ping, 'wrong') } }); h.eq(x.s, 401, 'wrong secret');
  x = await fx('POST', '/deploy/webhook', { body: ping, headers: { 'content-type': 'application/json', 'x-github-event': 'ping', 'x-hub-signature-256': 'sha256=' } }); h.eq(x.s, 401, 'empty digest');
  x = await fx('POST', '/deploy/webhook', { body: ping, headers: { 'content-type': 'application/json', 'x-github-event': 'ping', 'x-hub-signature-256': sign(ping, WH) } }); h.ok(x.s === 200 && x.j.message === 'pong', 'right secret answers pong', x.t);
  const other = JSON.stringify({ ref: 'refs/heads/some-other-branch' });
  x = await fx('POST', '/deploy/webhook', { body: other, headers: { 'content-type': 'application/json', 'x-github-event': 'push', 'x-hub-signature-256': sign(other, WH) } }); h.ok(x.j && x.j.status === 'ignored', 'a signed push to another branch deploys nothing', x.t);
  x = await fx('POST', '/deploy/webhook', { body: other, headers: { 'content-type': 'application/json', 'x-github-event': 'push', 'x-hub-signature-256': sign(other + ' ', WH) } }); h.eq(x.s, 401, 'a signature over different bytes is refused');

  // ── 8. forged gateway callbacks credit nothing ──
  const f = await h.signup(h.UG(5)); const fb = await h.balance(f);
  await h.withDb(async st => { await h.addDeposit(st, 'dep-forged-1', f.uid, 'ug', 50000); });
  for (const bodyObj of [{ reference: 'm-dep-forged-1', status: 'success' }, { data: { reference: 'm-dep-forged-1', transaction: { status: 'completed', uuid: 'u-1' } } }, { event_type: 'collection.completed', data: { reference: 'm-dep-forged-1' } }]) {
    x = await fx('POST', '/deposit/callback', { body: bodyObj }); h.eq(x.s, 200, 'callback answers ok');
  }
  await h.sleep(800);
  h.eq(await h.balance(f), fb, 'three forged "success" callbacks credited nothing (the server re-checks with the provider, which cannot confirm)');
  x = await fx('POST', '/pesajet/webhook', { body: { event: 'payment.success', reference: 'dep-forged-1', status: 'success' } }); await h.sleep(300);
  h.eq(await h.balance(f), fb, 'a forged PesaJet webhook credited nothing');
  x = await fx('POST', '/withdraw/callback', { body: { reference: 'nothing', status: 'failed' } }); h.eq(x.s, 200, 'withdraw callback for an unknown reference is a no-op');

  // ── 9. files: owner-only, damaged backup refused, set-secret atomic and 600 ──
  const { openStore, LocalStore } = require('./localstore');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'choco-sec-files-')), data = path.join(dir, 'data'), bk = path.join(dir, 'backups');
  const st = openStore({ dir: data, backupDir: bk, log: { log() {}, warn() {}, error() {} } });
  await st.collection('c').insertOne({ _id: 'a', n: 1 });
  const mode = f2 => (fs.statSync(f2).mode & 0o777).toString(8);
  h.eq(mode(data), '700', 'data folder is 700');
  for (const f2 of fs.readdirSync(data).filter(n => /^(snapshot|journal)-/.test(n))) h.eq(mode(path.join(data, f2)), '600', f2 + ' is 600');
  const bf = (await st.backup()).file; h.eq(mode(bk), '700', 'backup folder is 700'); h.eq(mode(bf), '600', 'backup file is 600');
  // prototype keys cannot be written through an update path or an inserted document
  let threw = false; try { await st.collection('c').updateOne({ _id: 'a' }, { $set: { '__proto__.polluted': 1 } }); } catch (_) { threw = true; }
  h.ok(threw && ({}).polluted === undefined, 'an update path through __proto__ is refused and pollutes nothing');
  await st.collection('c').insertOne(JSON.parse('{"_id":"p","__proto__":{"admin":true},"ok":1}'));
  const got = await st.collection('c').findOne({ _id: 'p' }); h.ok(got.admin === undefined && Object.getPrototypeOf(got) === Object.prototype, 'a stored __proto__ key does not rebuild the document\'s prototype');
  await st.close();
  const text = zlib.gunzipSync(fs.readFileSync(bf)).toString('utf8').split('\n').filter(Boolean);
  const broken = text.slice(0, -1).concat(['{"c":"c","d":{"nope":true}}']).concat([JSON.stringify({ end: true, n: text.length })]);
  const bad1 = path.join(dir, 'bad.jsonl.gz'); fs.writeFileSync(bad1, zlib.gzipSync(broken.join('\n') + '\n'));
  const target = path.join(dir, 'restore-target'); let refused = false; try { LocalStore.restoreFromBackup(bad1, target); } catch (e) { refused = /damaged/.test(e.message); }
  h.ok(refused && !fs.readdirSync(target).some(n => /^snapshot-/.test(n)), 'a damaged backup is refused and nothing is written');
  LocalStore.restoreFromBackup(bf, target); h.ok(fs.readdirSync(target).some(n => /^snapshot-1\.jsonl$/.test(n)), 'a good backup restores');
  const sf = path.join(dir, 'secrets.local.js'); fs.writeFileSync(sf, 'module.exports.A = "1";\n', { mode: 0o644 });
  execFileSync(process.execPath, [path.join(__dirname, 'deploy', 'set-secret.js'), 'NEW_SECRET'], { env: Object.assign({}, process.env, { CHOCO_SECRETS_FILE: sf, CHOCO_SECRET_VALUE: 'v-1' }) });
  h.eq(mode(sf), '600', 'the secrets file is 600 after a save (it was 644)'); h.eq(mode(sf + '.prev'), '600', 'the .prev copy is 600'); h.ok(!fs.existsSync(sf + '.tmp'), 'no temp file left');
  h.ok(/NEW_SECRET = "v-1"/.test(fs.readFileSync(sf, 'utf8')) && /A = "1"/.test(fs.readFileSync(sf, 'utf8')), 'both values are in the file');

  // ── 10. push allow-list ──
  const push = require('./push');
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/Q', 'https://wns2-par02p.notify.windows.com/w/?token=x']) h.ok(push.okEndpoint(ok), 'allowed ' + ok);
  for (const no of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilfcm.googleapis.com/x', 'https://fcmXgoogleapis.com/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com:8443/x', 'https://user:pw@fcm.googleapis.com/x', 'https://push.apple.com.evil.example/', 'https://evilpush.apple.com/', 'file:///etc/passwd', 'https://localhost/x', 'https://[::1]/x', 42, null]) h.ok(!push.okEndpoint(no), 'refused ' + no);
  // ── 11. nginx template: rate-limit zones, 429, headers, compression, dotfiles ──
  const tpl = fs.readFileSync(path.join(__dirname, 'deploy', 'nginx-choco.conf.template'), 'utf8');
  for (const re of [/limit_req_zone \$binary_remote_addr zone=choco_api:/, /limit_req_zone \$binary_remote_addr zone=choco_admin_login:/, /limit_conn_zone \$binary_remote_addr zone=choco_conn:/, /limit_req_status 429;/,
    /location ~ \^\/admin\/\(login\|check-key\)\$ \{\s+limit_req zone=choco_admin_login/, /proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;/, /gzip on;/, /location ~ \/\\\.\(\?!well-known\)/,
    /Strict-Transport-Security/, /X-Content-Type-Options/, /Content-Security-Policy/, /frame-ancestors 'none'/, /Referrer-Policy/, /Permissions-Policy/, /ssl_protocols TLSv1\.2 TLSv1\.3;/, /server_tokens off;/]) h.ok(re.test(tpl), 'nginx template has ' + re);
  h.ok(!/ssl_protocols[^;]*(SSLv|TLSv1 |TLSv1\.1)/.test(tpl), 'no old TLS');
  fs.rmSync(dir, { recursive: true, force: true });
  await h.finish('security: sign-in, admin credentials, headers, unsafe input, webhooks, files');
} catch (e) { await h.fail(e); } })();
