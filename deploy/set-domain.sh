#!/usr/bin/env bash
# Puts a bought domain on pawaTips: DNS check, nginx, the free HTTPS certificate (renews itself) and the push contact, in one command.
#   bash /srv/kicktips-src/deploy/set-domain.sh pawatips.site
# The site goes on  https://<domain>/  (www.<domain> forwards to it) and the admin panel on  https://<domain>/<secret path>/.
# DNS first: <domain> and www.<domain> must be "A" records pointing to this server. If the domain's DNS is at Hostinger and the Hostinger API token is
# already on this server (Snack uses it) the records are added for you; otherwise the command prints them, changes NOTHING and you run it again.
# The old address http://<ip>:8113 keeps working. Nothing here touches Snack or any other app.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SEC=${KT_SECRETS_DIR:-/srv/kicktips-secrets}; CONFDIR=${KT_NGINX_CONF_DIR:-/etc/nginx/conf.d}; SYS=${KT_SKIP_SYSTEM:-0}
RAW=${1:-}; [ -n "$RAW" ] || { printf 'Type the domain you bought (like pawatips.site): '; read -r RAW || RAW=""; }
DOM=$(printf '%s' "$RAW" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##; s#^www\.##')
printf '%s' "$DOM" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || { echo "Not understood: $RAW   (write it like  pawatips.site)"; exit 1; }
MYIP=${KT_MYIP:-$(curl -4 -s --max-time 8 https://ifconfig.me || true)}; [ -n "$MYIP" ] || MYIP=$(curl -4 -s --max-time 8 https://icanhazip.com | tr -d '[:space:]' || true)
[ -n "$MYIP" ] || { echo "Could not find this server's address. NOTHING was changed."; exit 1; }
echo "This server's address: $MYIP"
resolves() { local ip; ip=$(getent ahostsv4 "$1" 2>/dev/null | awk '{print $1; exit}'); [ "$ip" = "$MYIP" ]; }
if ! resolves "$DOM" || ! resolves "www.$DOM"; then
  if [ -s /srv/kicktips-secrets/hostinger.token ] || [ -s /srv/snack-secrets/hostinger.token ] || [ -n "${HOSTINGER_API_TOKEN:-}" ]; then
    if node "$HERE/hostinger-a.js" check "$DOM" >/dev/null 2>&1; then
      echo "The domain is on your Hostinger account: adding the two records for you..."
      node "$HERE/hostinger-a.js" set "$DOM" "$MYIP" 2>&1 | tail -1
      for i in $(seq 1 ${KT_DNS_WAIT:-12}); do resolves "$DOM" && resolves "www.$DOM" && break; sleep 10; done
    fi
  fi
fi
if ! resolves "$DOM" || ! resolves "www.$DOM"; then
  echo; echo "DNS records needed at the place your domain's DNS is managed (type A, pointing to $MYIP):"
  echo "    Name: @      (the bare domain, $DOM)       Value: $MYIP"
  echo "    Name: www    (www.$DOM)                    Value: $MYIP"
  echo "    Delete any OTHER A or AAAA record for @ or www (a parking page's address), or the site will not open."
  echo; echo "!! Not pointing to this server yet. Add the records, wait 5-15 minutes, then run this same command again. NOTHING was changed."
  exit 1
fi
[ "${KT_SET_DOMAIN_DRY:-}" = 1 ] && { echo; echo "(dry run: DNS is fine, stopping here)"; exit 0; }
FILE=$SEC/secrets.local.js; [ -f "$FILE" ] || [ "$SYS" = 1 ] || { echo "pawaTips is not set up yet. Run deploy/setup.sh first."; exit 1; }

if [ "$SYS" != 1 ] && ! command -v certbot >/dev/null 2>&1; then
  echo "Installing the certificate tool..."; apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot python3-certbot-nginx >/dev/null || { echo "Could not install certbot. NOTHING was changed."; exit 1; }
fi
mkdir -p "$CONFDIR"; CONF=$CONFDIR/kicktips-domain.conf; PREV=""; [ -f "$CONF" ] && PREV=$(cat "$CONF")
cat > "$CONF" <<NG
# pawaTips on $DOM (made by deploy/set-domain.sh; certbot adds the HTTPS parts)
server {
  listen 80; listen [::]:80; server_name $DOM www.$DOM; client_max_body_size 1m;
  if (\$host = www.$DOM) { return 301 https://$DOM\$request_uri; }
  add_header Strict-Transport-Security "max-age=15552000" always;
  location /api/stream { proxy_pass http://127.0.0.1:3013; proxy_http_version 1.1; proxy_set_header Connection ""; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; proxy_buffering off; proxy_cache off; proxy_read_timeout 1h; }
  location / { proxy_pass http://127.0.0.1:3013; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; proxy_read_timeout 30s; }
}
NG
if [ "$SYS" != 1 ]; then
  if ! nginx -t >/dev/null 2>&1; then echo "nginx refused the new file. Putting the old one back."; if [ -n "$PREV" ]; then printf '%s\n' "$PREV" > "$CONF"; else rm -f "$CONF"; fi; nginx -t 2>&1 | tail -3; exit 1; fi
  command -v ufw >/dev/null 2>&1 && { ufw allow 80/tcp >/dev/null 2>&1; ufw allow 443/tcp >/dev/null 2>&1; }
  systemctl reload nginx
  echo "Asking for the HTTPS certificate (free, renews itself)..."
  if ! certbot --nginx -d "$DOM" -d "www.$DOM" --redirect --non-interactive --agree-tos --register-unsafely-without-email 2>&1 | tail -4; then :; fi
  if ! curl -s -m 15 -o /dev/null "https://$DOM/health"; then
    echo; echo "!! https://$DOM did not answer. The plain address http://$DOM/ may already work. Send me the lines above."; exit 1
  fi
  (umask 077; printf '%s' "$DOM" > "$SEC/domain")
  # push services want a contact that is a mailto: or https: address
  TIPS_SECRET_VALUE="https://$DOM" node "$HERE/set-secret.js" PUSH_SUBJECT >/dev/null 2>&1
  (cd "$HERE" && pm2 startOrReload ecosystem.config.js --only kicktips-server --update-env 2>&1 | tail -1)
  sleep 3
fi
echo; echo "DONE."
echo "  Member site : https://$DOM/        (www.$DOM forwards to it)"
if [ -f "$FILE" ]; then AP=$(node -e "console.log(require('$FILE').ADMIN_PATH||'')" 2>/dev/null); [ -n "$AP" ] && echo "  Admin panel : https://$DOM/$AP/      (keep this address and the admin key private)"; fi
echo "  The old address http://$MYIP:8113 still works. Notifications, the install bar and the app icon now work on this https address."
