#!/usr/bin/env node
// Choco's deploy scripts: every one parses, uses Choco's own names (never another app's), and set-domain refuses the placeholder domain.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const dir = path.join(__dirname, 'deploy');
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sh'))) {
  const r = cp.spawnSync('bash', ['-n', path.join(dir, f)], { encoding: 'utf8' });
  assert.equal(r.status, 0, f + ' has a syntax error: ' + r.stderr);
}
const all = fs.readdirSync(dir).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
for (const [f, s] of all) {
  assert.doesNotMatch(s, /petro|chnpetrol|chocolate|\bmint\b|\bsoda\b|\bcookie\b|\bpotato\b/i, f + ' mentions another app');
  assert.doesNotMatch(s, /\b300[0-5]\b|\b809[0-9]\b/, f + ' uses another app\'s port');
}
const eco = fs.readFileSync(path.join(dir, 'ecosystem.config.js'), 'utf8');
assert.match(eco, /name: 'choco-server'/); assert.match(eco, /instances: 1/); assert.match(eco, /\/srv\/choco-secrets\/secrets\.local\.js/);
const first = fs.readFileSync(path.join(dir, 'first-setup.sh'), 'utf8');
assert.match(first, /3026/); assert.match(first, /\/choco\b/);
// set-domain refuses the placeholder and changes nothing
for (const d of ['choco.example.com', 'example.com', 'x.example.com']) {
  const r = cp.spawnSync('bash', [path.join(dir, 'set-domain.sh'), d], { encoding: 'utf8' });
  if (process.getuid && process.getuid() === 0) { assert.notEqual(r.status, 0, d + ' must be refused'); assert.match(r.stdout, /only the placeholder/); }
}
// nginx template: Choco's zones only
const tpl = fs.readFileSync(path.join(dir, 'nginx-choco.conf.template'), 'utf8');
for (const z of tpl.match(/zone=([a-z_]+)/g)) assert.match(z, /zone=choco_/, 'zone ' + z);
assert.match(tpl, /127\.0\.0\.1:3026/);
// hostinger-dns.js "a": makes exactly one A record per call (api, app, the hidden admin name), replace-by-name, ttl 300, with the bearer token; bad names / addresses never reach the API
const set = fs.readFileSync(path.join(dir, 'set-domain.sh'), 'utf8');
assert.match(set, /hostinger-dns\.js/); assert.match(set, /for L in api app \$ADMIN_LABEL; do \$HDNS a "\$DOM" "\$L" "\$MYIP"/, 'set-domain.sh makes the three records through the Hostinger API');
// free-stock-tls.sh: the stock ssl_protocols / ssl_prefer_server_ciphers lines of nginx.conf are commented out once (copy kept), nothing else changes, a second run is a no-op
{
  const os = require('node:os'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'choco-ngx-')), f = path.join(tmp, 'nginx.conf');
  const stock = 'http {\n\tsendfile on;\n\tssl_protocols TLSv1 TLSv1.1 TLSv1.2 TLSv1.3; # Dropping SSLv3\n\tssl_prefer_server_ciphers on;\n\tinclude /etc/nginx/conf.d/*.conf;\n}\n';
  fs.writeFileSync(f, stock);
  let r = cp.spawnSync('bash', [path.join(dir, 'free-stock-tls.sh'), f], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
  const after = fs.readFileSync(f, 'utf8');
  assert.doesNotMatch(after, /^\s*ssl_protocols/m); assert.doesNotMatch(after, /^\s*ssl_prefer_server_ciphers/m);
  assert.match(after, /sendfile on;/); assert.match(after, /include \/etc\/nginx\/conf\.d\/\*\.conf;/);
  assert.equal(fs.readFileSync(f + '.before-choco-domain', 'utf8'), stock, 'the original is kept');
  r = cp.spawnSync('bash', [path.join(dir, 'free-stock-tls.sh'), f], { encoding: 'utf8' }); assert.equal(fs.readFileSync(f, 'utf8'), after, 'a second run changes nothing'); assert.equal(r.stdout.trim(), '');
  assert.match(set, /free-stock-tls\.sh/, 'set-domain.sh calls it before nginx is tested');
  assert.match(set, /cp "\$NGXMAIN\.before-choco-domain" "\$NGXMAIN"/, 'and puts nginx.conf back if nginx refuses the new file');
}
// set-domain.sh order: the plain port-80 block first, THEN the certificate (webroot), THEN the full file with the certificate lines (nginx refuses a "listen 443 ssl" block that has none)
{
  const iBoot = set.indexOf("awk '/^server"), iCert = set.indexOf('certbot certonly --webroot'), iFull = set.indexOf('ssl_certificate $CERTDIR/fullchain.pem');
  assert.ok(iBoot > 0 && iCert > iBoot && iFull > iCert, 'set-domain.sh: port-80 block, then certificate, then the full nginx file');
  assert.doesNotMatch(set, /certbot --nginx/, 'no certbot installer (it cannot edit a file nginx already refuses)');
  assert.match(set, /put_back/); assert.match(set, /ssl_certificate_key \$CERTDIR\/privkey\.pem/);
}
(async () => {
  const http = require('node:http'), calls = [];
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { calls.push({ m: q.method, u: q.url, auth: q.headers.authorization, b: b ? JSON.parse(b) : null }); r.setHeader('content-type', 'application/json'); r.end('[]'); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const env = Object.assign({}, process.env, { HOSTINGER_API: 'http://127.0.0.1:' + srv.address().port, HOSTINGER_API_TOKEN: 'tok123', CHOCO_HOSTINGER_TOKEN_FILE: '/nonexistent/none' });
  const run = args => new Promise(res => cp.execFile('node', [path.join(dir, 'hostinger-dns.js'), ...args], { env }, (e, so, se) => res({ code: e ? e.code : 0, so, se })));
  for (const name of ['api', 'app', 'cay43cfo']) { const r = await run(['a', 'choco-mcc.com', name, '161.97.98.107']); assert.equal(r.code, 0, r.se); assert.match(r.so, new RegExp(name + '\\.choco-mcc\\.com -> 161\\.97\\.98\\.107')); }
  assert.equal(calls.length, 3, 'one call per record');
  calls.forEach((c, i) => { const name = ['api', 'app', 'cay43cfo'][i]; assert.equal(c.m, 'PUT'); assert.equal(c.u, '/api/dns/v1/zones/choco-mcc.com'); assert.equal(c.auth, 'Bearer tok123');
    assert.deepEqual(c.b, { overwrite: true, zone: [{ name, type: 'A', ttl: 300, records: [{ content: '161.97.98.107' }] }] }); });
  for (const bad of [['a', 'choco-mcc.com', '*', '1.2.3.4'], ['a', 'choco-mcc.com', 'api', '999x'], ['a', 'choco-mcc.com', '-x', '1.2.3.4'], ['a', 'choco-mcc.com', 'a.b', '1.2.3.4'], ['a', '', 'api', '1.2.3.4']]) { const r = await run(bad); assert.notEqual(r.code, 0, bad.join(' ') + ' must be refused'); }
  assert.equal(calls.length, 3, 'a refused record never reaches the API');
  srv.close();
  console.log('Choco deploy scripts (syntax, own names and ports, placeholder domain refused, nginx zones choco_*, Hostinger makes the three records): pass');
})().catch(e => { console.error(e); process.exit(1); });
