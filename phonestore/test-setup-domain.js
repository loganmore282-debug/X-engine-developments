'use strict';
// deploy/setup-domain.sh: asks for the domain (and remembers it), calls set-domain.sh with the cleaned domain and NO sub-name for the app (the app is on the domain itself), and stops with a clear message when the DNS is not ready.
// set-domain.sh: bare domain by default (DNS record Name @), a sub-name only when one is given; only the admin panel has a sub-address.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process'), assert = require('node:assert/strict');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const real = fs.readFileSync(__dirname + '/deploy/setup-domain.sh', 'utf8');
ok(/Type your domain/.test(real) && !/\[ug\]/.test(real) && !/Name for the app address/.test(real), 'the command asks "Type your domain" and does NOT ask for a sub-name');
const run = (input, setDomainExit) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-')), sec = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-sec-'));
  fs.writeFileSync(dir + '/setup-domain.sh', real); fs.writeFileSync(dir + '/quick-update.sh', 'echo "(quick update ran)"\n');
  fs.writeFileSync(dir + '/set-domain.sh', 'echo "SET-DOMAIN ARGS: $1 $2"\nexit ' + setDomainExit + '\n');
  fs.writeFileSync(dir + '/show-links.sh', 'echo "LINKS $1"\n');
  const r = cp.spawnSync('bash', [dir + '/setup-domain.sh'], { input, encoding: 'utf8', env: Object.assign({}, process.env, { PHONESTORE_SECRETS_DIR: sec }) });
  return { out: r.stdout + r.stderr, code: r.status, sec };
};
if (process.getuid && process.getuid() === 0) {
  let r = run('My-Domain.COM\n\nn\n', 0);
  ok(/SET-DOMAIN ARGS: my-domain\.com -/.test(r.out) && /quick update ran/.test(r.out) && /All done\./.test(r.out) && r.code === 0, 'a typed domain is cleaned (lower case) and passed with no sub-name (-)');
  ok(fs.readFileSync(r.sec + '/last-domain', 'utf8') === 'my-domain.com', 'the domain is remembered');
  ok(!/LINKS/.test(r.out), 'the private webhook details are shown only when asked for');
  r = run('https://www.shop.co.ug/\n\ny\n', 0);
  ok(/SET-DOMAIN ARGS: shop\.co\.ug -/.test(r.out) && /LINKS pesajet/.test(r.out) && /LINKS github/.test(r.out), 'a pasted address (https, www, slash) is reduced to the domain; y shows the webhook details');
  r = run('shop.com\n\n', 1);
  ok(r.code === 1 && /Nothing is finished yet/.test(r.out) && /run this same command again/.test(r.out) && !/All done/.test(r.out), 'when set-domain stops (DNS not ready) it says so and how to run it again');
  // second run: the remembered domain is offered, Enter accepts it
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-')); fs.writeFileSync(dir2 + '/setup-domain.sh', real); fs.writeFileSync(dir2 + '/quick-update.sh', 'echo q\n'); fs.writeFileSync(dir2 + '/set-domain.sh', 'echo "ARGS: $1 $2"\n'); fs.writeFileSync(dir2 + '/show-links.sh', 'echo L\n');
  const sec2 = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-sec-')); fs.writeFileSync(sec2 + '/last-domain', 'kept.com');
  const r3 = cp.spawnSync('bash', [dir2 + '/setup-domain.sh'], { input: '\n\nn\n', encoding: 'utf8', env: Object.assign({}, process.env, { PHONESTORE_SECRETS_DIR: sec2 }) });
  ok(/Type your domain \[\$LAST\]/.test(real) && /ARGS: kept\.com -/.test(r3.stdout), 'run again: it offers the remembered domain and Enter accepts it');
  // set-domain.sh itself (no DNS exists for the test domain, so it stops after printing what to add and changes nothing)
  const sd = (args) => { const sec = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-sec-')); const r = cp.spawnSync('bash', [__dirname + '/deploy/set-domain.sh', ...args], { encoding: 'utf8', env: Object.assign({}, process.env, { PHONESTORE_APP_HOST_FILE: sec + '/app-host', PHONESTORE_ADMIN_HOST_FILE: sec + '/admin-host', PATH: process.env.PATH }) }); return { out: r.stdout + r.stderr, code: r.status, sec }; };
  let q = sd(['no-such-domain-xyz.test']);
  ok(q.code === 1 && /Name: @ +\(that is no-such-domain-xyz\.test itself, the member app\)/.test(q.out), 'bare domain: the DNS record to add for the app is Name @');
  ok(/Name: [0-9a-f]{6} +\(that is [0-9a-f]{6}\.no-such-domain-xyz\.test, the hidden admin address\)/.test(q.out), 'and the admin panel has its own hidden sub-address');
  ok(/Optional: Name www/.test(q.out) && /NOTHING was changed/.test(q.out) && !fs.existsSync(q.sec + '/app-host'), 'www is offered as optional; with no DNS yet nothing is changed');
  q = sd(['https://www.No-Such-Domain-XYZ.test/', 'app']); ok(/Name: app +\(that is app\.no-such-domain-xyz\.test\)/.test(q.out) && !/Name: @/.test(q.out), 'a sub-name is still possible when asked for');
  q = sd(['no-such-domain-xyz.test', '-']); ok(/Name: @/.test(q.out), '"-" also means the bare domain');
  q = sd(['no-such-domain-xyz.test', 'bad name!']); ok(q.code === 1 && /letters\/digits/.test(q.out), 'a bad sub-name is refused');
} else console.log('(not root: the behavioural part is skipped)');
console.log(`PASS: setup-domain command (${n} checks)`);
