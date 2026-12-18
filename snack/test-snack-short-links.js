'use strict';
// Uganda's rotating invite addresses: https://<2 characters>.<domain>/invitecode=CODE. The nginx generator lists the 1295 two-character names (not "ug") on the Uganda server block only,
// with the wildcard certificate; the Cameroon output (no env) and the Cameroon wildcard block never change.
const { spawnSync } = require('child_process');
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const gen = (env, args) => spawnSync(process.execPath, ['deploy/make-nginx.js', 'prod', 'ug.example.com', 'Abc12345'].concat(args || []), { encoding: 'utf8', env: Object.assign({}, process.env, { SNACK_SHORT_DOMAIN: '', SNACK_MAIN_TLS_DIR: '', SNACK_NO_HASH: '' }, env), maxBuffer: 1 << 26 });
const short = out => { const st = new Set((out.match(/(?<![A-Za-z0-9.-])[a-z0-9]{2}\.example\.com/g) || [])); st.delete('ug.example.com'); return st; };   // (ug.example.com is the app's own address, not a short invite address)
const base = gen({}), base2 = gen({});
ok(base.status === 0 && base.stdout === base2.stdout, 'the plain output is deterministic');
ok(short(base.stdout).size === 0 && !/server_names_hash/.test(base.stdout), 'without the setting there is no short address and no table change (Cameroon and the old Uganda file are unchanged)');
const UG = { SNACK_MAIN_TLS_DIR: '/etc/letsencrypt/live/snack-wild', SNACK_SHORT_DOMAIN: 'example.com', SNACK_NGX_PREFIX: 'snackug', SNACK_API_PORT: '3012', SNACK_TELEGRAM_MINIAPP: '1' };
const r = gen(UG), names = short(r.stdout);
ok(r.status === 0, 'the Uganda file is generated: ' + r.stderr.slice(0, 200));
ok(names.size === 1295, 'exactly 1295 two-character addresses are listed: ' + names.size);
ok(names.has('t4.example.com') && names.has('ge.example.com') && names.has('3f.example.com') && names.has('xc.example.com') && names.has('00.example.com') && names.has('zz.example.com'), 'the examples t4, ge, 3f, xc and the corners are there');
ok((r.stdout.match(/ug\.example\.com/g) || []).length === 2, 'and ug.example.com appears only as the app\'s own address, in the two server_name lines');
ok((r.stdout.match(/server_name [^;]*ug\.example\.com/g) || []).length === 2, 'ug.example.com itself is still served, once on port 80 and once on 443');
ok((r.stdout.match(/server_name /g) || []).length === 2 && !/server_name \*\./.test(r.stdout), 'two server blocks only (80 and 443) and no wildcard block: the Cameroon wildcard is not in this file');
ok(/server_names_hash_max_size 8192;/.test(r.stdout) && /server_names_hash_bucket_size 128;/.test(r.stdout), 'the table of names is made bigger');
ok(/ssl_certificate \/etc\/letsencrypt\/live\/snack-wild\/fullchain\.pem;/.test(r.stdout), 'they use the wildcard certificate');
ok(!/server_names_hash/.test(gen(Object.assign({}, UG, { SNACK_NO_HASH: '1' })).stdout), 'SNACK_NO_HASH=1 leaves the table to the server');
ok(gen({ SNACK_SHORT_DOMAIN: 'example.com' }).status !== 0, 'without the wildcard certificate folder the setting is refused');
ok(gen(Object.assign({}, UG, { SNACK_SHORT_DOMAIN: 'bad domain;' })).status !== 0, 'a bad domain is refused');
const w = gen(Object.assign({}, UG), ['--wild=example.com', '--wild-only']);
ok(w.status === 0 && short(w.stdout).size === 0 && /server_name \*\.example\.com;/.test(w.stdout), 'the Cameroon wildcard file is the same with or without the setting (no short names in it)');
console.log(fails ? 'FAILED ' + fails + ' of ' + n : 'snack short links: all ' + n + ' checks pass'); process.exit(fails ? 1 : 0);
