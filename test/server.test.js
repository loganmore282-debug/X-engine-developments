'use strict';
const T = require('./lib'); const dir = T.env(); const fs = require('fs');
const { genKeyPair } = require('../lib/keys');
const srv = require('../server'); const { ok, done, wgState } = T;
(async () => {
  const L = await new Promise(r => { const s = srv.app.listen(0, '127.0.0.1', () => r(s)); }); const U = 'http://127.0.0.1:' + L.address().port;
  const KEY = 'test-admin-key-123';
  const call = async (m, p, b, h) => { const r = await fetch(U + p, { method: m, headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch (_) {} return { s: r.status, j, h: r.headers }; };
  const adm = (m, p, b) => call(m, '/api/admin' + p, b, { 'x-admin-key': KEY });
  const app = (m, p, b, tok) => call(m, '/api/app' + p, b, tok ? { authorization: 'Bearer ' + tok } : {});
  const peers = () => Object.keys(wgState().peers);

  // ---- settings and the Uganda list
  let r = await adm('PUT', '/settings', { endpoint: 'bad host!' }); ok(r.s === 400, 'bad server address refused');
  r = await adm('PUT', '/settings', { port: 80 }); ok(r.s === 400, 'low port refused');
  r = await adm('PUT', '/settings', { dns: '1.1.1.1 nonsense' }); ok(r.s === 400, 'bad dns refused');
  r = await adm('PUT', '/settings', { ugOnly: true }); ok(r.s === 400 && /Uganda list/.test(r.j.error), 'Uganda-only cannot be switched on with an empty list');
  const SAMPLE = 'afrinic|UG|ipv4|41.75.192.0|8192|2009|allocated\n' + Array.from({ length: 30 }, (_, i) => `afrinic|UG|ipv4|102.${i}.0.0|65536|2020|allocated`).join('\n') + '\nafrinic|KE|ipv4|41.1.0.0|256|x|allocated\n';
  const gr = await srv.refreshGeo(async () => ({ ok: true, status: 200, text: async () => SAMPLE }));
  ok(gr.ranges.length === 31 && gr.source === 'AFRINIC', 'Uganda list loaded (' + gr.ranges.length + ')');
  ok(!gr.ranges.some(x => x.startsWith('41.1.')), 'other countries left out');
  const bad = await require('../lib/geo').fetchUganda(async () => ({ ok: true, status: 200, text: async () => 'afrinic|UG|ipv4|41.0.0.0|256|x|allocated' })).catch(e => e);
  ok(bad instanceof Error && /Could not load/.test(bad.message), 'a tiny list is rejected as a bad download');
  r = await adm('PUT', '/settings', { endpoint: 'vpn.example.com', port: 51820, ugOnly: true, allow: '196.0.0.1, 41.202.0.0/16', appName: '<b>UG</b> VPN', notice: 'Hello' });
  ok(r.s === 200 && !r.j.firewallError, 'settings saved');
  let nft = fs.readFileSync(process.env.VPN_FAKE_NFT, 'utf8');
  ok(/udp dport 51820 ip saddr != @ug4 ip saddr != @allow4 drop/.test(nft), 'Uganda-only rule is in the firewall');
  ok(/41\.75\.192\.0\/19/.test(nft) && /196\.0\.0\.1\/32/.test(nft) && /41\.202\.0\.0\/16/.test(nft), 'Uganda ranges and the always-allowed addresses are in the firewall');
  ok(/masquerade/.test(nft) && /tcp dport \{ 25, 465, 587 \} drop/.test(nft) && /iifname "wg0" oifname "wg0" drop/.test(nft), 'NAT, mail-port block and client isolation present');
  ok((await app('GET', '/info')).j.appName === 'bUG/b VPN', 'app name is cleaned of tags');
  r = await adm('PUT', '/settings', { ugOnly: false }); nft = fs.readFileSync(process.env.VPN_FAKE_NFT, 'utf8');
  ok(!/udp dport 51820 ip saddr/.test(nft) && /OFF/.test(nft), 'switching Uganda-only off removes the rule');
  await adm('PUT', '/settings', { ugOnly: true });

  // ---- users
  r = await adm('POST', '/users', { name: 'x' }); ok(r.s === 400, 'short name refused');
  r = await adm('POST', '/users', { name: ' Asha  <i>K</i> ', days: 30, deviceLimit: 1 });
  ok(r.s === 200 && r.j.user.name === 'Asha iK/i' && r.j.password.length === 10, 'user made, name cleaned, one-time password given');
  const pw = r.j.password, uid = r.j.user.id;
  ok(!JSON.stringify((await adm('GET', '/users')).j).includes(pw), 'the password is never listed again');
  ok(!fs.readFileSync(dir + '/data/vpn.json', 'utf8').includes(pw), 'the password is stored hashed only');
  r = await adm('POST', '/users', { name: 'asha iK/i' }); ok(r.s === 409, 'same name (any case) refused');

  // ---- app login
  r = await app('POST', '/login', { username: 'Asha iK/i', password: 'wrong' }); ok(r.s === 401, 'wrong password refused');
  r = await app('POST', '/login', { username: 'Nobody', password: 'x' }); ok(r.s === 401 && r.j.error === 'Wrong name or password.', 'unknown name gets the same message');
  r = await app('POST', '/login', { username: 'asha ik/i', password: pw }); ok(r.s === 200 && /^[a-f0-9]{64}$/.test(r.j.token), 'login works (name not case-sensitive)');
  const tok = r.j.token;
  ok(!fs.readFileSync(dir + '/data/vpn.json', 'utf8').includes(tok), 'the sign-in token is stored hashed only');
  ok((await app('GET', '/me')).s === 401 && (await app('GET', '/me', null, 'a'.repeat(64))).s === 401, 'no token / wrong token refused');
  r = await app('GET', '/me', null, tok); ok(r.j.status === 'active' && r.j.daysLeft === 30, 'me: active, 30 days left');

  // ---- connect
  const k1 = genKeyPair(), k2 = genKeyPair();
  r = await app('POST', '/connect', { publicKey: 'not-a-key' }, tok); ok(r.s === 400, 'bad key refused');
  r = await app('POST', '/connect', { publicKey: k1.pub, deviceName: 'Tecno' }, tok);
  ok(r.s === 200 && r.j.tunnel.address === '10.66.0.2/32' && r.j.tunnel.endpoint === 'vpn.example.com:51820' && r.j.tunnel.allowedIps.includes('0.0.0.0/0') && r.j.tunnel.presharedKey.length === 44, 'connect gives the tunnel details');
  ok(peers().includes(k1.pub) && wgState().peers[k1.pub].allowed === '10.66.0.2/32', 'the peer is now on the WireGuard interface');
  ok(!JSON.stringify(r.j).includes(k1.priv), 'the server never sees the private key');
  r = await app('POST', '/connect', { publicKey: k1.pub }, tok); ok(r.s === 200 && r.j.tunnel.address === '10.66.0.2/32' && peers().length === 1, 'connecting again with the same key keeps the same address');
  r = await app('POST', '/connect', { publicKey: k2.pub }, tok); ok(r.s === 409 && r.j.deviceLimit === true, 'second device refused at the limit');
  r = await app('POST', '/connect', { publicKey: k2.pub, replaceOldest: true }, tok);
  ok(r.s === 200 && !peers().includes(k1.pub) && peers().includes(k2.pub), 'replace-oldest swaps the device and removes the old peer');

  // ---- pause, expiry, extend, delete
  r = await adm('PUT', '/users/' + uid, { paused: true }); ok(r.s === 200 && r.j.user.status === 'paused', 'paused');
  ok(peers().length === 0, 'paused user is removed from WireGuard at once');
  r = await app('POST', '/connect', { publicKey: k2.pub }, tok); ok(r.s === 403 && /paused/.test(r.j.error), 'paused user cannot connect');
  await adm('PUT', '/users/' + uid, { paused: false }); ok(peers().includes(k2.pub), 'resumed user is back on WireGuard');
  await adm('PUT', '/users/' + uid, { expiresAt: Date.now() - 1000 }); ok(peers().length === 0, 'expired user is removed from WireGuard');
  r = await app('POST', '/connect', { publicKey: k2.pub }, tok); ok(r.s === 403 && /ended/.test(r.j.error), 'expired user cannot connect');
  r = await adm('PUT', '/users/' + uid, { addDays: 10 }); ok(r.j.user.status === 'active' && peers().includes(k2.pub), 'adding days to an expired user starts from today and reconnects them');
  ok(Math.round((r.j.user.expiresAt - Date.now()) / 86400000) === 10, 'extended by exactly 10 days from now');
  r = await adm('PUT', '/users/' + uid, { addDays: 'abc' }); ok(r.s === 400, 'bad day count refused');

  // ---- reset password, logout, delete
  r = await adm('POST', '/users/' + uid + '/reset-password'); ok(r.s === 200 && r.j.password !== pw, 'password reset');
  ok((await app('GET', '/me', null, tok)).s === 401, 'old sign-ins end when the password is reset');
  ok((await app('POST', '/login', { username: 'Asha iK/i', password: pw })).s === 401, 'old password no longer works');
  const dev = (await adm('GET', '/users')).j.users[0].devices[0];
  r = await adm('DELETE', '/users/' + uid + '/devices/' + dev.id); ok(r.s === 200 && peers().length === 0, 'one device removed');
  ok((await adm('POST', '/users/' + uid + '/config', {})).s === 404, 'there is no config-file route: sign-in with a name and password only');
  r = await adm('DELETE', '/users/' + uid); ok(r.s === 200 && peers().length === 0 && (await adm('GET', '/users')).j.users.length === 0, 'deleting the user removes everything');

  // ---- addresses are not reused while in use and run out cleanly
  const a = (await adm('POST', '/users', { name: 'Addr A', deviceLimit: 5 })).j.user.id, b = (await adm('POST', '/users', { name: 'Addr B' })).j.user.id;
  const ka = [genKeyPair(), genKeyPair()];
  const la = (await app('POST', '/login', { username: 'Addr A', password: (await adm('POST', '/users/' + a + '/reset-password')).j.password })).j.token;
  const ips = []; for (const k of ka) ips.push((await app('POST', '/connect', { publicKey: k.pub }, la)).j.tunnel.address);
  ok(new Set(ips).size === 2, 'each device gets its own tunnel address (' + ips.join(',') + ')');
  const lb = (await app('POST', '/login', { username: 'Addr B', password: (await adm('POST', '/users/' + b + '/reset-password')).j.password })).j.token;
  r = await app('POST', '/connect', { publicKey: ka[0].pub }, lb); ok(r.s === 409, 'a key already used by someone else is refused');

  // ---- sign-in lockout
  for (let i = 0; i < 5; i++) await app('POST', '/login', { username: 'Addr B', password: 'bad' + i });
  r = await app('POST', '/login', { username: 'Addr B', password: 'bad' }); ok(r.s === 429, 'five wrong passwords lock that name for a while');

  // ---- admin page and misc
  r = await fetch(U + '/adm/'); ok(r.status === 200 && /no-store/.test(r.headers.get('cache-control')) && /script-src 'self'/.test(r.headers.get('content-security-policy')), 'admin page served with no-store and a strict CSP');
  ok((await fetch(U + '/wrong/')).status === 404, 'other paths are 404');
  ok((await fetch(U + '/health')).status === 200, 'health ok');

  // ---- admin key limiter last (it blocks this address for a minute)
  let s429 = 0; for (let i = 0; i < 12; i++) if ((await call('GET', '/api/admin/users', null, { 'x-admin-key': 'bad' + i })).s === 429) s429++;
  ok(s429 >= 4, 'repeated wrong admin keys are rate-limited (' + s429 + ' blocked)');
  r = await adm('GET', '/users'); ok(r.s === 429, 'even the right key waits during the lock');
  L.close(); require('../lib/store'); done();
})().catch(e => { console.log('CRASH', e); process.exit(1); });
