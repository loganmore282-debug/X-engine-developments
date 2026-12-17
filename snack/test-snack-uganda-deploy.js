'use strict';
// The deploy files of the UGANDA copy (Telegram Mini App): the nginx file it gets (Telegram may frame the member app and load its script; the admin panel is never framed; every global
// nginx name has its own prefix so it can sit beside the Cameroon file), the Cameroon file stays exactly as strict as before, pm2 only knows the Uganda process once its secrets exist,
// and the scripts are valid bash and keep their promises (ask for the domain, hidden secrets, own folders and port, back out if nginx refuses).
const { execFileSync, spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const gen = (env, args) => execFileSync(process.execPath, ['deploy/make-nginx.js'].concat(args), { cwd: __dirname, env: Object.assign({}, process.env, env), encoding: 'utf8' });
const cm = gen({}, ['prod', 'app.example.com', 'Aa1Bb2Cc3', 'adm.example.com']);
const ug = gen({ SNACK_TELEGRAM_MINIAPP: '1', SNACK_NGX_PREFIX: 'snackug', SNACK_API_PORT: '3012' }, ['prod', 'ug.example.com', 'Aa1Bb2Cc3']);
const names = t => ({ zones: [...t.matchAll(/zone=([a-z_]+):/g)].map(m => m[1]), ups: [...t.matchAll(/^upstream (\w+)/gm)].map(m => m[1]), maps: [...t.matchAll(/^map [^\n]*\$(\w+) \{/gm)].map(m => m[1]) });
// ---- Cameroon: as strict as before
ok(!/telegram\.org/.test(cm), 'Cameroon: Telegram is allowed nowhere'); ok(!/frame-ancestors (?!'none')/.test(cm), "Cameroon: frame-ancestors is only 'none'");
ok((cm.match(/X-Frame-Options "DENY"/g) || []).length === (cm.match(/frame-ancestors 'none'/g) || []).length && /X-Frame-Options/.test(cm), 'Cameroon: every block keeps X-Frame-Options DENY');
ok(/server 127\.0\.0\.1:3011;/.test(cm) && /upstream snack_node/.test(cm), 'Cameroon: port 3011 and the usual names');
// ---- Uganda
ok(/server 127\.0\.0\.1:3012;/.test(ug) && !/3011/.test(ug), 'Uganda: its own port 3012, never the Cameroon one');
ok(!/\bsnack_(node|api|hook|admin_login|member_login|conn|bad_ua|tg_bot|bot_html)\b/.test(ug), 'Uganda: no nginx name is shared with the Cameroon file');
const nc = names(cm), nu = names(ug); const all = [].concat(nc.zones, nc.ups, nc.maps), mine = [].concat(nu.zones, nu.ups, nu.maps);
ok(mine.length >= 9 && mine.every(x => /^snackug_/.test(x)), 'Uganda: every zone, upstream and map is snackug_*: ' + mine.join(','));
ok(!mine.some(x => all.includes(x)), 'Uganda + Cameroon files can be loaded together: no duplicate name');
const refs = [...ug.matchAll(/zone=(\w+)|\$(snackug_\w+)|proxy_pass http:\/\/(snackug_\w+)/g)].map(m => m[1] || m[2] || m[3]); ok(refs.every(r => mine.includes(r)), 'Uganda: every name it uses is one it defines: ' + refs.filter(r => !mine.includes(r)).join(','));
const csps = [...ug.matchAll(/add_header Content-Security-Policy "([^"]+)"/g)].map(m => m[1]);
const tg = csps.filter(c => /frame-ancestors https:\/\/web\.telegram\.org/.test(c)), strict = csps.filter(c => /frame-ancestors 'none'/.test(c));
ok(tg.length > 0 && strict.length > 0 && tg.length + strict.length === csps.length, 'Uganda: member blocks name Telegram, the admin block stays \'none\' (' + tg.length + '/' + strict.length + ')');
ok(tg.every(c => /script-src 'self' 'unsafe-inline' https:\/\/telegram\.org;/.test(c)), 'Uganda: the member app may load Telegram\'s script');
ok(tg.every(c => !/unsafe-eval/.test(c) && /object-src 'none'/.test(c) && /base-uri 'self'/.test(c) && /connect-src 'self';/.test(c)), 'Uganda: nothing else is loosened (no eval, own connections only)');
ok(strict.every(c => !/telegram\.org/.test(c)), 'Uganda: the admin panel never allows Telegram');
const adminBlock = ug.split('location ^~ /Aa1Bb2Cc3/')[1] || ''; ok(/X-Frame-Options "DENY"/.test(adminBlock.slice(0, 1200)) && /frame-ancestors 'none'/.test(adminBlock.slice(0, 1200)), 'Uganda: the admin location keeps X-Frame-Options DENY');
ok(!/\*\.telegram\.org|frame-ancestors \*|frame-ancestors https:;/.test(ug), 'Uganda: no wildcard framing');
// ---- an existing (wildcard) certificate instead of certbot
const ugTls = gen({ SNACK_MAIN_TLS_DIR: '/etc/letsencrypt/live/snack-wild', SNACK_TELEGRAM_MINIAPP: '1', SNACK_NGX_PREFIX: 'snackug', SNACK_API_PORT: '3012' }, ['prod', 'ug.example.com', 'Aa1Bb2Cc3']);
ok(/listen 443 ssl http2;/.test(ugTls) && /ssl_certificate \/etc\/letsencrypt\/live\/snack-wild\/fullchain\.pem;/.test(ugTls) && /ssl_certificate_key \/etc\/letsencrypt\/live\/snack-wild\/privkey\.pem;/.test(ugTls), 'with SNACK_MAIN_TLS_DIR the host is served over HTTPS with that certificate');
ok(/listen 80;[\s\S]{0,160}server_name ug\.example\.com;[\s\S]{0,260}return 308 https:\/\/\$host\$request_uri;/.test(ugTls), 'and port 80 only redirects (308 keeps a POST\'s body)');
ok(!/ssl_certificate/.test(ug) && !/ssl_certificate/.test(cm), 'without it the generated files hold no certificate lines (certbot adds them)');
ok(spawnSync(process.execPath, ['deploy/make-nginx.js', 'prod', 'ug.example.com', 'Aa1Bb2Cc3'], { cwd: __dirname, env: Object.assign({}, process.env, { SNACK_MAIN_TLS_DIR: '/etc/x;evil' }), encoding: 'utf8' }).status !== 0, 'a bad certificate folder is refused');
// a bad prefix is refused
const bad = spawnSync(process.execPath, ['deploy/make-nginx.js', 'prod', 'ug.example.com', 'Aa1Bb2Cc3'], { cwd: __dirname, env: Object.assign({}, process.env, { SNACK_NGX_PREFIX: 'x; evil' }), encoding: 'utf8' }); ok(bad.status !== 0, 'a bad nginx prefix is refused');
// ---- pm2
const eco = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(require("./deploy/ecosystem.config.js").apps.map(a=>a.name)))'], { cwd: __dirname, encoding: 'utf8' });
ok(!fs.existsSync('/srv/snack-ug-secrets/secrets.local.js') ? eco.stdout.trim() === '["snack-server"]' : /snack-ug-server/.test(eco.stdout), 'pm2 knows the Uganda process only once its secrets file exists: ' + eco.stdout.trim());
const ecoSrc = fs.readFileSync('deploy/ecosystem.config.js', 'utf8');
ok(/SNACK_REGION: 'ug'/.test(ecoSrc) && /PORT: '3012'/.test(ecoSrc) && /SNACK_DATA_DIR: '\/srv\/snack-ug-data'/.test(ecoSrc) && /SNACK_BACKUP_DIR: '\/srv\/snack-ug-backups'/.test(ecoSrc), 'the Uganda process: region ug, port 3012, its own data and backup folders');
ok(/instances: 1/.test(ecoSrc.split("name: 'snack-ug-server'")[0]) , 'one process only (the money locks are in-process)');
ok(!/snack-data|3011/.test(ecoSrc.slice(ecoSrc.indexOf("name: 'snack-ug-server'"), ecoSrc.indexOf("name: 'snack-server'"))), 'the Uganda process never touches the Cameroon data or port');
// ---- scripts
for (const f of ['setup-uganda.sh', 'ug-pesajet.sh', 'quick-update.sh', 'backup-now.sh']) { const r = spawnSync('bash', ['-n', 'deploy/' + f], { cwd: __dirname, encoding: 'utf8' }); ok(r.status === 0, f + ' is valid bash: ' + r.stderr.slice(0, 120)); }
const su = fs.readFileSync('deploy/setup-uganda.sh', 'utf8');
ok(/read -r RAW/.test(su) && /Type the domain you bought/.test(su), 'the script asks for the domain'); ok(/read -r -s -p/.test(su) && /set-secret\.js/.test(su), 'passwords and keys are typed hidden and saved by set-secret.js');
ok(/UGHOST="ug\.\$DOM"/.test(su), 'the host is ug.<domain>'); ok(/\/srv\/snack-ug-secrets/.test(su) && /\/srv\/snack-ug-data/.test(su) && /\/srv\/snack-ug-backups/.test(su) && /PORT_UG=3012/.test(su), 'own secrets, data, backups and port');
ok(/SNACK_TELEGRAM_MINIAPP=1 SNACK_NGX_PREFIX=snackug SNACK_API_PORT=\$PORT_UG/.test(su), 'the nginx file is made with the Mini App, prefix and port settings');
// ---- PesaJet (second Uganda gateway)
const up = fs.readFileSync('deploy/ug-pesajet.sh', 'utf8');
ok(/KEYS="PESAJET_API_KEY"; \[ "\$WEBHOOK" = 1 \] && KEYS="PESAJET_API_KEY PESAJET_WEBHOOK_SECRET"/.test(up) && /No webhook is needed/.test(up) && /set-secret\.js/.test(up) && !/PESAJET_API_KEY=|whsec_[a-f0-9]{8}/.test(up), 'ug-pesajet.sh saves both keys with set-secret.js (typed hidden) and holds no key');
ok(/\/srv\/snack-ug-secrets/.test(up) && !/snack-secrets\/secrets|\/srv\/snack-data|3011/.test(up), 'it only touches the Uganda secrets, never the Cameroon ones');
ok(/setup-uganda\.sh/.test(up) && /h-\$TOKEN\/pesajet/.test(up) && /\^\[a-z0-9\]\{16,64\}\$/.test(up), 'the address is secret (a 16-64 character token) and goes in through the Uganda setup');
ok(/hook-token/.test(su) && /SNACK_HOOK_TOKEN="\$HOOK_TOKEN"/.test(su), 'setup-uganda.sh keeps the secret address on every re-run');
{ const r = spawnSync('node', ['deploy/make-nginx.js', 'prod', 'ug.example.com', 'ADM12345'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { SNACK_HOOK_TOKEN: 'abcdef0123456789abcd', SNACK_TELEGRAM_MINIAPP: '1', SNACK_NGX_PREFIX: 'snackug', SNACK_API_PORT: '3012' }) });
  ok(r.status === 0 && /location = \/k7x2\/h-abcdef0123456789abcd\/pesajet \{/.test(r.stdout) && /rewrite \^ \/pesajet\/webhook break;/.test(r.stdout) && /location = \/k7x2\/pesajet\/webhook \{ return 404; \}/.test(r.stdout), 'nginx serves the secret PesaJet address of the Uganda copy and closes the plain one'); }
ok(/nginx -t/.test(su) && /cp "\$BAK" "\$CONF"/.test(su), 'a refused nginx file is backed out'); ok(/--cert-name snack-ug -d "\$UGHOST"/.test(su), 'its own HTTPS certificate');
ok(!/snack-server\b/.test(su.replace(/snack-ug-server/g, '')), 'the script never restarts or stops the Cameroon process'); ok(!/rm -rf|rm -f \/etc\/nginx\/conf\.d\/snack\.conf/.test(su) && /cp -p "\$WILD_BAK" "\$WILD_CONF"/.test(su), 'it never deletes the Cameroon nginx file, and the wildcard file is always put back after certbot');
ok(/snack-wild/.test(su) && /DNS:\\\*\\\.\$DOM/.test(su) && /SNACK_MAIN_TLS_DIR="\$TLS_DIR"/.test(su), 'the wildcard certificate is used when it covers ug.<domain> (no certbot run at all)');
ok(/grep -v -i "donat/.test(su) && /What certbot said/.test(su), 'a certbot failure shows certbot\'s real message, not just the donation lines');
ok(!/MARZPAY_KEY=|TELEGRAM_BOT_TOKEN=['"a-z0-9]/.test(su), 'no key or token is written in the script');
const qu = fs.readFileSync('deploy/quick-update.sh', 'utf8'); ok(/snack-ug-server/.test(qu) && /\/srv\/snack-ug-secrets\/secrets\.local\.js/.test(qu), 'quick-update also updates the Uganda copy, only when it exists');
console.log(fails ? 'FAILED (' + fails + ')' : 'snack uganda deploy OK (' + n + ' checks)'); process.exit(fails ? 1 : 0);
