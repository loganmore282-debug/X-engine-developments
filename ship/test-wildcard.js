'use strict';
// One domain, no subdomains (owner, 2026-12-27): the invite link is https://www.<domain>/?ref=CODE, the same every time; <domain>/ref=CODE works too; nginx serves the bare
// domain and www as ONE site (admin panel under the secret path, no admin subdomain); the VPS scripts are wired.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), cp = require('node:child_process');
const acorn = require('acorn');
const src = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8'), server = fs.readFileSync(__dirname + '/server.js', 'utf8');
const tree = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
const fnSrc = n => { const x = tree.body.find(t => t.type === 'FunctionDeclaration' && t.id.name === n); assert(x, 'missing ' + n); return src.slice(x.start, x.end); };
const kit = (domain, host, protocol = 'https:') => {
  const copied = [], els = { '.pt-purl': { textContent: '' } };
  const c = vm.createContext({ STATE: { settings: { shareDomain: domain }, account: { referralCode: 'fre4g' }, teamStats: {} }, location: { hostname: host, protocol, origin: protocol + '//' + host },
    window: { crypto: globalThis.crypto }, Uint32Array, Math, String, encodeURIComponent, document: { querySelector: q => els[q] || null }, writeClipboard: t => copied.push(t),
    notify: () => {}, rapidTapGuardOk: () => true });
  vm.runInContext('var _promoLink = "x";\n' + ['shareOrigin', 'promoLink', 'refreshPromoLink'].map(fnSrc).join('\n') + '\n' + /window\.copyPromoLink = function[\s\S]*?\n\};/.exec(src)[0], c);
  return { c, copied, els };
};
// the link: the www address of the domain, the code in capitals, the same every time, whichever of the two addresses the member is on
for (const host of ['www.mydomain.vip', 'mydomain.vip']) {
  const { c, copied, els } = kit('mydomain.vip', host);
  for (let i = 0; i < 5; i++) assert.equal(c.promoLink(), 'https://www.mydomain.vip/?ref=FRE4G', 'link on ' + host);
  c.window.copyPromoLink(null); c.window.copyPromoLink(null);
  assert.equal(copied.length, 2); assert.equal(copied[0], 'https://www.mydomain.vip/?ref=FRE4G'); assert.equal(copied[1], copied[0], 'two copies, the same link'); assert.equal(els['.pt-purl'].textContent, copied[1], 'the page shows what was copied');
}
assert.ok(!/shareLabel|SHARE_LABEL_RESERVED/.test(src), 'no random subdomain labels are left in the app');
// without the setting, or on another address (the IP preview, http), the link keeps the address the app is open on
assert.equal(kit('', 'app.mydomain.com').c.shareOrigin(), 'https://app.mydomain.com');
assert.equal(kit('mydomain.vip', '161.97.98.107', 'http:').c.shareOrigin(), 'http://161.97.98.107');
assert.equal(kit('mydomain.vip', 'other.org').c.shareOrigin(), 'https://other.org');
assert.equal(kit('mydomain.vip', 'a1b2.mydomain.vip').c.shareOrigin(), 'https://a1b2.mydomain.vip', 'no subdomain is ever turned into the share address');
assert.equal(kit('', '161.97.98.107', 'http:').c.promoLink(), 'http://161.97.98.107/?ref=FRE4G');
// the app reads the code from the link: ?ref=, the short path /ref=, and every older form
{ const code = fnSrc('captureReferralFromUrl');
  const read = (search, hash, pathname = '/') => { const box = { v: '', tab: '' };
    const ctx = vm.createContext({ location: { search, hash, pathname }, URLSearchParams, STATE: {}, $: () => box, showAuthTab: t => { box.tab = t; }, decodeURIComponent, RegExp });
    vm.runInContext(code + '\ncaptureReferralFromUrl();', ctx); return { ref: ctx.STATE.refCode, tab: box.tab, field: box.value }; };
  assert.equal(read('?ref=FRE4G', '').ref, 'FRE4G'); assert.equal(read('?ref=FRE4G', '').tab, 'register'); assert.equal(read('?ref=FRE4G', '').field, 'FRE4G', 'the invitation box is filled');
  assert.equal(read('', '', '/ref=FRE4G').ref, 'FRE4G', 'mydomain.vip/ref=FRE4G'); assert.equal(read('', '', '/ref=FRE4G').tab, 'register');
  assert.equal(read('', '', '/refCode=FRE4G').ref, 'FRE4G');
  assert.equal(read('', '#/inviteRegister?invitecode=2K3CT').ref, '2K3CT'); assert.equal(read('', '#/inviteRegister?inviteCode=2K3CT').ref, '2K3CT');
  assert.equal(read('?v=1&code=ABCDE', '').ref, 'ABCDE'); assert.equal(read('', '').ref, undefined); assert.equal(read('', '', '/').ref, undefined); }
// nginx: ONE host for the bare domain and www; the admin panel under the secret path on it; /ref=CODE serves the app
const gen1 = args => cp.execFileSync('node', [__dirname + '/deploy/make-nginx.js', ...args], { encoding: 'utf8' });
{ const one = gen1(['prod', 'mydomain.vip', 'Wd4k7pn2', '', '--also=www.mydomain.vip']);
  assert.equal((one.match(/server_name /g) || []).length, 1, 'ONE server block'); assert.ok(/server_name mydomain\.vip www\.mydomain\.vip;/.test(one), 'the bare domain and www share it');
  assert.ok(/location \^~ \/Wd4k7pn2\/ \{\s*alias [^;]*admin\/;/.test(one), 'the admin panel is on the same address, under the secret path');
  assert.ok(/location \^~ \/ref= \{ rewrite \^ \/index\.html break; \}/.test(one), 'mydomain.vip/ref=CODE serves the app'); assert.ok(!/admin\.mydomain|app\.mydomain/.test(one), 'no subdomain anywhere'); }
// the server publishes the domain, from the secret SHARE_DOMAIN, and lets its random addresses reach the API
assert.ok(/shareDomain: SHARE_DOMAIN/.test(server) && /process\.env\.SHARE_DOMAIN/.test(server) && /SHARE_DOMAIN \? \[SHARE_DOMAIN\]/.test(server), 'the server publishes shareDomain and allows its subdomains');
// nginx: a wildcard block with its own certificate; named addresses are untouched; no wildcard without the flag
const gen = args => cp.execFileSync('node', [__dirname + '/deploy/make-nginx.js', ...args], { encoding: 'utf8' });
const w = gen(['prod', 'app.mydomain.com', 'Wd4k7pn2', 'a1b2c3.mydomain.com', '--wild=mydomain.com']);
assert.ok(/server_name \*\.mydomain\.com;[\s\S]*?return 308 https:\/\/\$host\$request_uri/.test(w), 'http goes to https');
assert.ok(/listen 443 ssl http2;[\s\S]*?ssl_certificate \/etc\/letsencrypt\/live\/ship-wild\/fullchain\.pem;[\s\S]*?server_name \*\.mydomain\.com;/.test(w), 'https block with the wildcard certificate');
assert.ok(/server_name app\.mydomain\.com;/.test(w) && /server_name a1b2c3\.mydomain\.com;/.test(w), 'named hosts stay');
const wildOnly = gen(['prod', 'app.mydomain.com', 'Wd4k7pn2', 'a1b2c3.mydomain.com', '--wild=mydomain.com', '--wild-only']);
assert.ok(!/server_name app\.mydomain\.com;/.test(wildOnly) && /server_name \*\.mydomain\.com;/.test(wildOnly) && /^# Generated/.test(wildOnly), '--wild-only prints the random-address blocks alone');
assert.ok(/location = \/ \{[\s\S]*?try_files \$ship_bot_html \/index\.html/.test(wildOnly), 'the app page is served on a random address');
assert.ok(!/\*\.mydomain/.test(gen(['prod', 'app.mydomain.com', 'Wd4k7pn2', 'a1b2c3.mydomain.com'])), 'no wildcard unless asked');
assert.throws(() => gen(['dev', 'Wd4k7pn2', '--wild=mydomain.com']), 'wildcard is for prod only');
// the VPS scripts: valid shell, wired together
for (const f of ['set-wildcard.sh', 'update-vps.sh', 'quick-update.sh', 'show-links.sh', 'set-domain.sh']) cp.execFileSync('bash', ['-n', __dirname + '/deploy/' + f]);
// set-domain.sh: ONE domain (the bare domain + www), no subdomains; it saves SHARE_DOMAIN (the invite-link address) and PUBLIC_URL = https://<domain>/k7x2 (the API only answers under
// /k7x2/): BankPay's notify/callback address is built from it. Both are saved BEFORE the server is reloaded.
const sd = fs.readFileSync(__dirname + '/deploy/set-domain.sh', 'utf8');
assert.ok(/SHIP_SECRET_VALUE="https:\/\/\$DOM\/k7x2" node "\$SHIP\/deploy\/set-secret\.js" PUBLIC_URL/.test(sd), 'set-domain.sh saves PUBLIC_URL as https://$DOM/k7x2');
assert.ok(/SHIP_SECRET_VALUE="\$DOM" node "\$SHIP\/deploy\/set-secret\.js" SHARE_DOMAIN/.test(sd), 'set-domain.sh saves SHARE_DOMAIN');
const reloadAt = sd.indexOf('pm2 reload ecosystem.config.js');   // the COMMANDS, not the words in the comments above them
assert.ok(reloadAt > 0 && sd.indexOf('set-secret.js" PUBLIC_URL') > 0 && sd.indexOf('set-secret.js" PUBLIC_URL') < reloadAt && sd.indexOf('set-secret.js" SHARE_DOMAIN') > 0 && sd.indexOf('set-secret.js" SHARE_DOMAIN') < reloadAt, 'both are saved BEFORE the server is reloaded (so the reload picks them up)');
assert.ok(/Name: @/.test(sd) && /Name: www/.test(sd) && /WWW="www\.\$DOM"/.test(sd) && /rm -f "\$ADMIN_HOST_FILE"/.test(sd) && /printf '%s' "\$WWW" > "\$ALSO_FILE"/.test(sd), 'DNS: only @ and www; www is the second address of the one site; no admin host');
assert.ok(!/LABEL|RANDOM|urandom/.test(sd.replace(/\/dev\/urandom/g, '')) , 'no random admin or app label any more');
assert.ok(/ADMIN_HOST=\$\{SHIP_ADMIN_HOST:-\}/.test(fs.readFileSync(__dirname + '/deploy/update-vps.sh', 'utf8')), 'update-vps.sh: no admin host unless one was saved (one host)');
assert.ok(/\/bankpay\/notify/.test(fs.readFileSync(__dirname + '/server.js', 'utf8')) && /if \(PUBLIC_URL\) return PUBLIC_URL;/.test(fs.readFileSync(__dirname + '/server.js', 'utf8')), 'the server builds the BankPay address from PUBLIC_URL when it is set');
const upd = fs.readFileSync(__dirname + '/deploy/update-vps.sh', 'utf8'), sw = fs.readFileSync(__dirname + '/deploy/set-wildcard.sh', 'utf8');
assert.ok(/--wild="\$WILD_DOMAIN" --wild-only/.test(upd) && /rm -f "\$WILD_CONF"/.test(upd), 'the wildcard file is taken away before certbot runs and written after');
assert.ok(/WILD_CERT_DIR\/fullchain\.pem/.test(upd), 'update-vps.sh adds the wildcard only when its certificate exists');
assert.ok(/--cert-name ship-wild/.test(sw) && /hostinger-dns\.js/.test(sw) && /--manual-auth-hook/.test(sw) && /SHARE_DOMAIN/.test(sw) && /set-domain\.sh/.test(sw) && /\*\.\$DOM/.test(sw), 'set-wildcard.sh: DNS record, wildcard certificate, SHARE_DOMAIN, nginx');
console.log('PASS: one domain, no subdomains (invite link, /ref= path, one nginx host, set-domain.sh)');

// Hostinger DNS helper, against a fake of Hostinger's API: it changes ONE name+type per call and sends the token as a Bearer header
(async () => {
  const http = require('node:http'), seenReq = [];
  const api = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d).on('end', () => { seenReq.push({ m: req.method, u: req.url, auth: req.headers.authorization, body: b ? JSON.parse(b) : null }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.method === 'GET' ? '[{"name":"@"}]' : '{}'); }); });
  await new Promise(r => api.listen(0, r));
  const env = { ...process.env, HOSTINGER_API: 'http://127.0.0.1:' + api.address().port, HOSTINGER_API_TOKEN: 'tok123', SHIP_HOSTINGER_TOKEN_FILE: '/nonexistent' };
  const run = (args, extra = {}) => new Promise(res => cp.execFile('node', [__dirname + '/deploy/hostinger-dns.js', ...args], { env: { ...env, ...extra }, encoding: 'utf8' }, (err, stdout, stderr) => res({ status: err ? (err.code || 1) : 0, stdout, stderr })));
  assert.match((await run(['check', 'mydomain.com'])).stdout, /^ok: 1 records/);
  assert.equal((await run(['wild-a', 'mydomain.com', '203.0.113.7'])).status, 0);
  assert.equal((await run(['cleanup'], { CERTBOT_DOMAIN: 'mydomain.com' })).status, 0);
  assert.notEqual((await run(['wild-a', 'mydomain.com', 'not-an-ip'])).status, 0, 'a bad address is refused');
  assert.deepEqual(seenReq.map(r => r.m + ' ' + r.u), ['GET /api/dns/v1/zones/mydomain.com', 'PUT /api/dns/v1/zones/mydomain.com', 'DELETE /api/dns/v1/zones/mydomain.com']);
  assert.ok(seenReq.every(r => r.auth === 'Bearer tok123'), 'token sent as Bearer');
  assert.deepEqual(seenReq[1].body, { overwrite: true, zone: [{ name: '*', type: 'A', ttl: 300, records: [{ content: '203.0.113.7' }] }] }, 'the wildcard record, nothing else');
  assert.deepEqual(seenReq[2].body, { filters: [{ name: '_acme-challenge', type: 'TXT' }] }, 'cleanup removes only the challenge record');
  api.close();
  console.log('PASS: Hostinger DNS helper (one record per call, Bearer token)');
})().catch(e => { console.error(e); process.exit(1); });
