#!/usr/bin/env node
'use strict';
// Generates Snack's nginx site: ONE host serving the member app, the API under
// /k7x2 and the admin panel under a secret path.
//
//   node deploy/make-nginx.js dev  <admin-path>             plain HTTP on :8110, any host/IP (testing, no domain yet)
//   node deploy/make-nginx.js prod <host> <admin-path>      HTTP on :80 for <host>; then `certbot --nginx -d <host>` adds HTTPS
//   node deploy/make-nginx.js prod <host> <admin-path> <admin-host>
//        TWO hosts: the member app + API on <host>; the admin panel (and the API it needs) ONLY on
//        <admin-host>, e.g. admin.snack.example.com/Tq5m8zr . <host> then answers 404 for the admin
//        path and for /k7x2/admin/*, and <admin-host> shows nothing except the admin path.
//        Certbot: `certbot --nginx -d <host> -d <admin-host>`.
//   ... --also=mysnack,go     (prod only, any of the forms above)
//        EXTRA addresses of the member app: each word becomes <word>.<host> (mysnack.snack.example.com),
//        or give a full host name. They serve exactly the same app as <host>.
//        Re-run certbot with every name and --expand so ONE certificate covers them all.
//   ... --wild=yourdomain.com  (prod only)
//        EVERY address of the form <anything>.yourdomain.com serves the member app too (random invite-link addresses such as tg9s.yourdomain.com, see
//        deploy/set-wildcard.sh). They have their own HTTPS block using the wildcard certificate in /etc/letsencrypt/live/snack-wild/ (SNACK_WILD_CERT_DIR
//        to change). The admin address and the other named addresses keep answering as before: a named address always wins over the wildcard. The bare
//        domain is not served.
//
// <admin-path> is the secret URL segment of the admin panel (letters/digits,
// 6+ chars), e.g. "k7q2mx9p" -> https://<host>/k7q2mx9p/ . It is NOT written
// into the app or the panel (both use relative addresses), so it can be changed
// by regenerating this file; it is deliberately not listed in robots.txt.
//
// Why a generator and not a template with placeholders: nginx's add_header
// does not inherit into a location that sets its own add_header, so every
// location here repeats the full security header set -- written once, below.
const argv = process.argv.slice(2);
const alsoArg = argv.find(x => x.startsWith('--also='));
const wildArg = argv.find(x => x.startsWith('--wild='));
const [mode, a, b, c] = argv.filter(x => !x.startsWith('--'));
const usage = () => { console.error('usage: node deploy/make-nginx.js dev <admin-path> | prod <host> <admin-path> [admin-host]'); process.exit(1); };
if (mode !== 'dev' && mode !== 'prod') usage();
const host = mode === 'prod' ? a : '_';
const adminPath = mode === 'prod' ? b : a;
const adminHost = mode === 'prod' && c ? c : '';
if (mode === 'prod' && !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(host || '')) { console.error('Host must look like mysnack.example.com'); usage(); }
if (adminHost && (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(adminHost) || adminHost.toLowerCase() === String(host).toLowerCase())) { console.error('Admin host must be a different full host name, e.g. admin.example.com'); usage(); }
const WILD = wildArg ? wildArg.slice(7).trim().toLowerCase() : '';
if (WILD && (mode !== 'prod' || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(WILD))) { console.error('--wild needs prod mode and a domain like yourdomain.com'); usage(); }
const WILD_CERT_DIR = process.env.SNACK_WILD_CERT_DIR || '/etc/letsencrypt/live/snack-wild';
const extraHosts = [];
if (alsoArg) {
  if (mode !== 'prod') { console.error('--also only applies to prod'); usage(); }
  for (const raw of alsoArg.slice(7).split(',').map(x => x.trim().toLowerCase()).filter(Boolean)) {
    const h = raw.includes('.') ? raw : raw + '.' + String(host).toLowerCase();
    if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(h) || h.includes('..')) { console.error('Not a usable address: ' + raw); usage(); }
    if (h === String(host).toLowerCase() || h === adminHost.toLowerCase()) { console.error('"' + raw + '" is already the main or the admin address'); usage(); }
    if (!extraHosts.includes(h)) extraHosts.push(h);
  }
  if (extraHosts.length > 10) { console.error('At most 10 extra addresses'); usage(); }
}
if (!/^[A-Za-z0-9]{6,32}$/.test(adminPath || '')) { console.error('Admin path must be 6-32 letters/digits'); usage(); }
const PORT = process.env.SNACK_API_PORT || '3011';
// The API's URL prefix. It must equal API_BASE / SNACK_AUTH_API / SERVER / the service workers' API_ORIGIN / the icon links
// in the sources (test-single-host.js checks they all agree). Not /api: that is the first thing a scanner tries.
const API = 'k7x2';
// Optional SECRET address for the PesaJet webhook: set SNACK_HOOK_TOKEN (16-64 lowercase letters/digits) and PesaJet is told
// https://<host>/k7x2/h-<token>/pesajet instead of the guessable /k7x2/pesajet/webhook, which then answers 404. The signature check in
// Node stays the real protection; the secret address only hides the door. The token lives on the VPS (never in git).
const HOOK_TOKEN = String(process.env.SNACK_HOOK_TOKEN || '').trim();
if (HOOK_TOKEN && !/^[a-z0-9]{16,64}$/.test(HOOK_TOKEN)) { console.error('SNACK_HOOK_TOKEN must be 16-64 lowercase letters or digits'); process.exit(1); }
// Optional hook-only HOST (SNACK_HOOK_HOST, e.g. hook.snack.example.com): with it, PesaJet is told https://<hook host>/h-<token>/pesajet; that host
// serves nothing but the webhook (every other address 404), and the member host no longer carries the secret address at all.
const HOOK_HOST = String(process.env.SNACK_HOOK_HOST || '').trim().toLowerCase();
if (HOOK_HOST && (!HOOK_TOKEN || mode !== 'prod' || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(HOOK_HOST))) { console.error('SNACK_HOOK_HOST needs prod mode, SNACK_HOOK_TOKEN and a full host name'); process.exit(1); }
const ROOT = process.env.SNACK_ROOT || '/srv/snack-src/snack';
const PAGE_SLUGS = require(require('path').join(__dirname, '..', 'pagelinks.js')).SLUGS;   // the paths that open a page of the app directly
const prod = mode === 'prod';

// SNACK_TELEGRAM_MINIAPP=1 (the Uganda copy): the member app may be shown inside Telegram (web.telegram.org and the apps) and may load Telegram's own
// script (telegram.org). The admin panel is never framed. Everything else stays as strict as before.
const TG_MINI = process.env.SNACK_TELEGRAM_MINIAPP === '1';
const STRICT_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";
// The panel's push (Firebase Cloud Messaging, until Web Push replaces it) talks to Google.
const MEMBER_CSP = TG_MINI
  ? STRICT_CSP.replace("script-src 'self' 'unsafe-inline';", "script-src 'self' 'unsafe-inline' https://telegram.org;")
      .replace("frame-ancestors 'none';", "frame-ancestors https://web.telegram.org https://*.web.telegram.org https://telegram.org;")
  : STRICT_CSP;
const ADMIN_CSP = STRICT_CSP.replace("connect-src 'self'", "connect-src 'self' https://*.googleapis.com");
const PERMS = 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()';
const hdr = (csp, extra = []) => [
  ...(TG_MINI && csp === MEMBER_CSP ? [] : ['add_header X-Frame-Options "DENY" always;']),   // framing is allowed only where frame-ancestors names Telegram
  'add_header X-Content-Type-Options "nosniff" always;',
  'add_header Referrer-Policy "no-referrer" always;',
  `add_header Content-Security-Policy "${csp}" always;`,
  `add_header Permissions-Policy "${PERMS}" always;`,
  'add_header Cross-Origin-Resource-Policy "same-site" always;',
  ...(prod ? ['add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;'] : []),
  ...extra,
].map(l => '        ' + l).join('\n');
const proxy = (extra = '') => `        rewrite ^/${API}/(.*)$ /$1 break;
        proxy_pass http://snack_node;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;${extra}`;

// The webhook proxy lines: Node only ever sees /pesajet/webhook, body untouched (the signature is checked over the raw body).
const hookProxy = target => `        rewrite ^ ${target} break;
        proxy_pass http://snack_node;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;`;
// A gateway delivers from ONE address and retries in bursts (PesaJet: 1 min, 5, 15 ...): the shared 20 requests/s zone with burst 40 answered 429 to the
// 42nd request of a burst and the retry came a minute later. Callbacks have their own, much wider, zone (the signature / live re-check protects them).
const hookLocation = (path, target = '/pesajet/webhook') => `    location = ${path} {
        limit_req zone=snack_hook burst=300 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${hookProxy(target)}
    }
`;
// On the member host: the secret address (unless a hook-only host carries it) and the plain, guessable one closed.
const memberHookLocations = `    # secret PesaJet webhook address (see HOOK_TOKEN in the generator); the plain one is closed${HOOK_HOST ? ' (the secret one is served on the hook host only)' : ''}
${HOOK_HOST ? '' : hookLocation('/' + API + '/h-' + HOOK_TOKEN + '/pesajet')}    location = /${API}/pesajet/webhook { return 404; }
    # TavuPay's secret webhook address, the same way (Node only sees /tavupay/webhook, body untouched: its signature is over the raw body)
${HOOK_HOST ? '' : hookLocation('/' + API + '/h-' + HOOK_TOKEN + '/tavupay', '/tavupay/webhook')}    location = /${API}/tavupay/webhook { return 404; }
    # LworxPay and ObPay, the same way (their signatures are over the raw body too)
${HOOK_HOST ? '' : hookLocation('/' + API + '/h-' + HOOK_TOKEN + '/lworxpay', '/lworxpay/webhook')}    location = /${API}/lworxpay/webhook { return 404; }
${HOOK_HOST ? '' : hookLocation('/' + API + '/h-' + HOOK_TOKEN + '/obpay', '/obpay/webhook')}    location = /${API}/obpay/webhook { return 404; }
`;
// Until a secret webhook address has been made (make-hook-url.sh) NO gateway sends anything here, so the guessable addresses are shut as well: nobody outside can
// reach a webhook route at all. (The payment companies are checked by the server itself, every few seconds, so nothing is lost.)
const closedHookLocations = `    # no secret webhook address exists yet: every gateway webhook address answers 404 from outside
    location = /${API}/pesajet/webhook { return 404; }
    location = /${API}/tavupay/webhook { return 404; }
    location = /${API}/lworxpay/webhook { return 404; }
    location = /${API}/obpay/webhook { return 404; }
`;
// A host that exists only for the webhook: one POST address, everything else 404, no app, no admin, no API.
const hookHostBlock = () => `server {
    listen 80;
    listen [::]:80;
    server_name ${HOOK_HOST};
    server_tokens off;
    # no user-agent wall here: this host serves one secret POST address only, a gateway's own User-Agent must never be shut out of it
    if ($request_method !~ ^(GET|HEAD|POST|OPTIONS)$) { return 405; }
    limit_conn snack_conn 150;
    limit_conn_status 429;
    limit_req_status 429;
    client_max_body_size 1m;
    client_header_timeout 15s;
    client_body_timeout 20s;
    send_timeout 30s;
${hookLocation('/h-' + HOOK_TOKEN + '/pesajet')}${hookLocation('/h-' + HOOK_TOKEN + '/tavupay', '/tavupay/webhook')}${hookLocation('/h-' + HOOK_TOKEN + '/lworxpay', '/lworxpay/webhook')}${hookLocation('/h-' + HOOK_TOKEN + '/obpay', '/obpay/webhook')}    location / { return 404; }
}
`;

const serverBlock = (name, role, tls) => `server {
${tls ? `    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    ssl_certificate ${tls}/fullchain.pem;
    ssl_certificate_key ${tls}/privkey.pem;
    ssl_session_cache shared:snack_wild_tls:10m;
    ssl_session_timeout 1d;` : prod ? '    listen 80;\n    listen [::]:80;' : '    listen 8110;\n    listen [::]:8110;'}
    server_name ${name};

    server_tokens off;   # inside this server only: a top-level copy clashes with other sites' files
    # Compress what compresses (the app page is ~350 KB of script; JSON replies shrink a lot too).
    # Inside this server only, so it never clashes with a gzip line in the main nginx.conf.
    gzip on;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_proxied any;
    gzip_vary on;
    gzip_types text/plain text/css text/javascript application/javascript application/json application/manifest+json image/svg+xml;
    client_max_body_size 8m;

    # ── walls against scanners and slow-connection attacks ──
    if ($snack_bad_ua) { return 444; }   # a hacking tool in the User-Agent: close the connection without any answer
    if ($request_method !~ ^(GET|HEAD|POST|OPTIONS)$) { return 405; }   # PUT, DELETE, TRACE, CONNECT... are never used here
    limit_conn snack_conn 150;           # at most 150 simultaneous connections from one address
    limit_conn_status 429;
    limit_req_status 429;
    client_header_timeout 15s;          # slow-connection attacks (slowloris) are cut off
    client_body_timeout 20s;
    send_timeout 30s;
    large_client_header_buffers 4 8k;
${prod ? `
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
` : ''}
    # ── API: /${API}/x -> Node /x ────────────────────────────────────────
${role === 'member' ? `    # two-host setup: the admin API is reachable only on the admin host\n    location ^~ /${API}/admin/ { return 404; }\n` : ''}    location ~ ^/${API}/admin/(login|check-key)/?$ {
        limit_req zone=snack_admin_login burst=5 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${proxy()}
    }
    location ~ ^/${API}/auth/(login|signup|password/change)/?$ {
        limit_req zone=snack_member_login burst=10 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${proxy()}
    }
${role !== 'admin' ? (HOOK_TOKEN ? memberHookLocations : closedHookLocations) : ''}${role !== 'admin' ? `    # MarzPay payment callbacks: their own wide rate zone (see hookLocation)
    location = /${API}/deposit/callback {
        limit_req zone=snack_hook burst=300 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${proxy()}
    }
    location = /${API}/withdraw/callback {
        limit_req zone=snack_hook burst=300 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${proxy()}
    }
` : ''}    # live updates: a held-open stream (see realtime.js), so nginx must not buffer it nor close it after the usual minute
    location = /${API}/events {
        limit_req zone=snack_api burst=40 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${proxy(`
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
        proxy_cache off;
        gzip off;`)}
    }
${role !== 'member' ? `    location = /${API}/admin/events {
        limit_req zone=snack_api burst=40 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${proxy(`
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
        proxy_cache off;
        gzip off;`)}
    }
` : ''}    location /${API}/ {
        limit_req zone=snack_api burst=200 nodelay;
${hdr(MEMBER_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;'])}
${proxy()}
    }
    location = /health { proxy_pass http://127.0.0.1:${PORT}/health; access_log off; }
    # Nothing on this site is a hidden file, a server-side script or a backup/config file. Scanners that look for them get a plain 404 (fail2ban bans
    # an address that keeps asking: see deploy/fail2ban). The admin panel path above and the certificate check path are not touched by these.
    location ~ /\\.(?!well-known/) { return 404; }
    location ~* \\.(php|phtml|asp|aspx|jsp|jspx|cgi|pl|sh|bash|py|rb|bak|old|orig|save|swp|sql|sqlite|db|env|ini|log|conf|cfg|yml|yaml|toml|git|svn|htaccess|htpasswd)$ { return 404; }

${role !== 'member' ? `    # ── admin panel: a secret path, same files as always ──────────────
    location = /${adminPath} { return 301 /${adminPath}/; }
    location ^~ /${adminPath}/ {
        alias ${ROOT}/admin/;
        index index.html;
        try_files $uri $uri/ =404;
${hdr(ADMIN_CSP, ['add_header X-Robots-Tag "noindex, nofollow" always;', 'add_header Cache-Control "no-cache" always;'])}
    }

` : ''}${role === 'admin' ? `    # ── admin host: nothing here except the secret path and the API behind it ──
    location = /robots.txt {
        default_type text/plain;
        return 200 "User-agent: *\\nDisallow: /\\n";
    }
    location / { return 404; }
}
` : `    # ── member app ────────────────────────────────────────────────────
    root ${ROOT}/user;
    index index.html;
    location = /robots.txt {
        default_type text/plain;
        return 200 "User-agent: *\\nDisallow:\\n";
    }
    # Old-style referral links (<origin>/refCode=<code>) are a real path.
    location ^~ /refCode= { rewrite ^ /index.html break; }
    # The short invite link is https://<random>.<domain>/invitecode=<code> (any capital letters): the app reads the code from the path.
    location ~* ^/invitecode= {
        if ($snack_tg_bot) { rewrite ^ /${API}/public/link-preview-page last; }
        rewrite ^ /index.html break;
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    # A link straight to a page of the app (https://<host>/share, /team, /income ...): the app opens that page after sign-in. The list is pagelinks.js.
    location ~* ^/(${PAGE_SLUGS.join('|')})/?$ {
        if ($snack_tg_bot) { rewrite ^ /${API}/public/link-preview-page last; }
        rewrite ^ /index.html break;
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    location = / {
        if ($snack_tg_bot) { rewrite ^ /${API}/public/link-preview-page last; }
        try_files $snack_bot_html /index.html =404;
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    location = /index.html {
        if ($snack_tg_bot) { rewrite ^ /${API}/public/link-preview-page last; }
        try_files $snack_bot_html /index.html =404;
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    location = /share.html {
        if ($snack_tg_bot) { rewrite ^ /${API}/public/link-preview-page last; }
        try_files $snack_bot_html /share.html =404;
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    location = /sw.js {
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    location = /manifest.json {
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    location = /lang-en.json {
${hdr(MEMBER_CSP, ['add_header Cache-Control "no-cache" always;'])}
    }
    location / {
        try_files $uri $uri/ =404;
${hdr(MEMBER_CSP)}
    }
}
`}`;

// The random-address blocks. With --wild-only they are printed ALONE, to be saved as their own file (snack.wild.conf) AFTER certbot has run: certbot's
// nginx installer treats a wildcard server block that already has HTTPS as the home of any name it matches (app.<domain> matches *.<domain>) and
// overwrites its wildcard certificate with the app's, so every random address then fails the certificate check. A file certbot has not seen cannot be touched.
const wildBlocks = () => `# Every random address of ${WILD}: http goes to https, https serves the same app with the wildcard certificate.
server {
    listen 80;
    listen [::]:80;
    server_name *.${WILD};
    server_tokens off;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 308 https://$host$request_uri; }
}

` + serverBlock('*.' + WILD, 'member', WILD_CERT_DIR);
if (argv.includes('--wild-only')) {
  if (!WILD) { console.error('--wild-only needs --wild=<domain>'); process.exit(1); }
  process.stdout.write('# Generated by deploy/make-nginx.js (random addresses of ' + WILD + ') -- do not edit by hand; regenerate. Loaded after snack.conf, which defines the zones and maps used here.\n' + wildBlocks());
  process.exit(0);
}

// SNACK_NGX_PREFIX (default "snack"): the zone, upstream and map names are global in nginx, so a second Snack on the same server (the Uganda copy)
// needs its own, or the two files would collide ("duplicate zone"). The Cameroon file is untouched (prefix snack).
// SNACK_MAIN_TLS_DIR: serve the main host(s) over HTTPS with an EXISTING certificate (a folder holding fullchain.pem + privkey.pem, e.g. the wildcard one of
// deploy/set-wildcard.sh, which already covers ug.<domain>) instead of asking certbot to edit this file. The Uganda set-up uses it, so no certbot run can touch the
// Cameroon or wildcard files. Port 80 only redirects to https (308 keeps a POST's method and body).
const MAIN_TLS = String(process.env.SNACK_MAIN_TLS_DIR || '').trim();
if (MAIN_TLS && (!prod || !/^\/[A-Za-z0-9._\/-]+$/.test(MAIN_TLS) || MAIN_TLS.includes('..'))) { console.error('SNACK_MAIN_TLS_DIR needs prod mode and a plain folder path'); process.exit(1); }
// SNACK_SHORT_DOMAIN=<domain> (the Uganda copy, with SNACK_MAIN_TLS_DIR = the wildcard certificate of that domain): every TWO-character address <xx>.<domain> (aa..zz, 00..99, a0..9z: 1295 names, "ug" left out
// because it is the app's own address) also serves the Uganda app, so a rotating invite link such as https://t4.<domain>/invitecode=CODE opens it. They are listed by name on purpose: an exact name beats
// the Cameroon wildcard block (*.<domain>, whose own random addresses are 4 characters), so that block is never touched and no Cameroon address changes. The long name list needs a bigger names table,
// set once at the top of this file unless SNACK_NO_HASH=1 (the table is already set elsewhere on the server).
const SHORT = String(process.env.SNACK_SHORT_DOMAIN || '').trim().toLowerCase();
if (SHORT && (!MAIN_TLS || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(SHORT))) { console.error('SNACK_SHORT_DOMAIN needs SNACK_MAIN_TLS_DIR (the wildcard certificate) and a plain domain'); process.exit(1); }
const shortNames = () => {
  if (!SHORT) return [];
  const al = 'abcdefghijklmnopqrstuvwxyz0123456789', out = [], taken = new Set([host].concat(extraHosts).concat(adminHost ? [adminHost] : []));
  for (const x of al) for (const y of al) { const n = x + y + '.' + SHORT; if (x + y !== 'ug' && !taken.has(n)) out.push(n); }
  return out;
};
const wrapNames = list => list.map((n, i) => (i && i % 8 === 0 ? '\n        ' : '') + n).join(' ');
const mainBlocks = () => {
  const hosts = wrapNames([host].concat(extraHosts, shortNames())), role = adminHost ? 'member' : 'both';
  if (!MAIN_TLS) return serverBlock(hosts, role);
  return `server {
    listen 80;
    listen [::]:80;
    server_name ${hosts};
    server_tokens off;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 308 https://$host$request_uri; }
}

` + serverBlock(hosts, role, MAIN_TLS);
};
const NGX_PFX = String(process.env.SNACK_NGX_PREFIX || 'snack').trim();
if (!/^[a-z][a-z0-9]{1,15}$/.test(NGX_PFX)) { console.error('SNACK_NGX_PREFIX must be 2-16 lowercase letters/digits'); process.exit(1); }
const _write = process.stdout.write.bind(process.stdout);
process.stdout.write = chunk => _write(NGX_PFX === 'snack' ? chunk : String(chunk).replace(/\bsnack_(node|api|hook|admin_login|member_login|conn|bad_ua|tg_bot|bot_html)\b/g, NGX_PFX + '_$1'));
process.stdout.write(`# Generated by deploy/make-nginx.js (${mode}) -- do not edit by hand; regenerate.
# One host: member app at /, API at /${API}/ (prefix stripped before it reaches
# Node on 127.0.0.1:${PORT}), admin panel at /${adminPath}/ .
${SHORT && process.env.SNACK_NO_HASH !== '1' ? '\n# 1295 short addresses are listed by name below: nginx needs a bigger table of names for that.\nserver_names_hash_max_size 8192;\nserver_names_hash_bucket_size 128;\n' : ''}
# Node stays reachable over a few kept-open connections (no new TCP handshake per API call).
upstream snack_node {
    server 127.0.0.1:${PORT};
    keepalive 32;
}

limit_req_zone $binary_remote_addr zone=snack_api:10m rate=100r/s;
limit_req_zone $binary_remote_addr zone=snack_hook:10m rate=50r/s;
limit_req_zone $binary_remote_addr zone=snack_admin_login:10m rate=1r/s;
limit_req_zone $binary_remote_addr zone=snack_member_login:10m rate=3r/s;
limit_conn_zone $binary_remote_addr zone=snack_conn:10m;

# Hacking and scanning tools announce themselves in the User-Agent (the names below are those of the common Kali Linux tools). They get no answer at all:
# nginx closes the connection (444). Ordinary tools that real services use (curl, node, axios, Go, Postman...) are NOT listed, so payment
# and GitHub webhooks are never affected.
map $http_user_agent $snack_bad_ua {
    default 0;
    ~*(sqlmap|nikto|nmap|masscan|zgrab|zmap|hydra|medusa|ncrack|patator|gobuster|dirbuster|dirb/|wfuzz|ffuf|feroxbuster|nuclei|acunetix|nessus|openvas|netsparker|havij|w3af|wpscan|joomscan|whatweb|metasploit|msfconsole|appscan|skipfish|arachni|paros|grabber|httprint|webshag|nessus|burpcollaborator|zaproxy|owasp) 1;
}

# Link-preview crawlers (WhatsApp, Telegram, ...) get an empty page, every real
# browser gets the real one (see no-preview.html and snack/CLAUDE.md).
# EVERY link-preview crawler (Telegram, WhatsApp, Facebook, X/Twitter, Slack, LinkedIn, Discord, Skype, Reddit, Pinterest, VK, Viber, LINE) is shown the same link
# preview (site name, text and a wide picture, all set in Admin > Banners > Link preview). It is sent to the app's own server, which builds the page from those
# settings. (The empty page below is now only a fallback and is no longer reached by these crawlers.)
map $http_user_agent $snack_tg_bot {
    default 0;
    ~*(WhatsApp|facebookexternalhit|Facebot|TelegramBot|Twitterbot|Slackbot|LinkedInBot|Discordbot|SkypeUriPreview|redditbot|Pinterest|vkShare|Viber|line-poker) 1;
}
map $http_user_agent $snack_bot_html {
    default '';
    ~*(WhatsApp|facebookexternalhit|Facebot|TelegramBot|Twitterbot|Slackbot|LinkedInBot|Discordbot|SkypeUriPreview|redditbot|Pinterest|vkShare|Viber|line-poker) '/no-preview.html';
}
# TLS protocols/ciphers/session settings are NOT written here: certbot adds its own
# (options-ssl-nginx.conf) inside each server block, and other sites on this box
# (Petro) already set them at the top level -- a second copy of any of them in this
# file makes nginx -t fail with "directive is duplicate" (seen live).
${mainBlocks()}${adminHost ? '\n' + serverBlock(adminHost, 'admin') : ''}${HOOK_HOST ? '\n' + hookHostBlock() : ''}${WILD ? '\n' + wildBlocks() : ''}`);
