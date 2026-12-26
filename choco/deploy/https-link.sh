#!/usr/bin/env bash
# A SECURE (https) address for Choco before it has its own domain, so phones can INSTALL the app and use their own share menu.
#   bash /srv/choco-src/choco/deploy/https-link.sh                      free address made from the server's IP: https://choco.<ip with dashes>.sslip.io
#   bash /srv/choco-src/choco/deploy/https-link.sh choco.mydomain.com   the same on a name you own (needs two A records: choco and choco-api)
#   bash /srv/choco-src/choco/deploy/https-link.sh refresh              copy the freshly pulled pages again (quick-update and the webhook do this)
#   bash /srv/choco-src/choco/deploy/https-link.sh off                  remove it
# It adds one nginx file (choco-https.conf) and a free Let's Encrypt certificate, and sends http://<ip>:8116 to the new address. Port 8117 (the GitHub webhook)
# stays as it is and no other app is touched. When Choco gets its real domain, use set-domain.sh and turn this off.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; CHOCO=${CHOCO_DIR:-$(dirname "$HERE")}
NGX=${CHOCO_NGINX_DIR:-/etc/nginx}; CONF=$NGX/conf.d/choco-https.conf; REDIR=$NGX/choco-preview-redirect.inc
DIR=${CHOCO_HTTPS_DIR:-/srv/choco-https}; DATA=${CHOCO_DATA_DIR:-/srv/choco-data}; LE=${CHOCO_LE_DIR:-/etc/letsencrypt/live}
BPORT=${CHOCO_PORT:-3026}; ADMIN_PATH=${CHOCO_ADMIN_PATH:-cay43cfo}; HTTP=${CHOCO_HTTP_PORT:-80}; TLS=${CHOCO_TLS_PORT:-443}
api_of() { printf '%s-api.%s' "${1%%.*}" "${1#*.}"; }
addr() { getent ahostsv4 "$1" 2>/dev/null | awk '{print $1; exit}'; }
pages() {   # $1 = host. The copies talk to the secure server address instead of the placeholder one.
  local api; api=$(api_of "$1"); rm -rf "$DIR.new"; mkdir -p "$DIR.new/user" "$DIR.new/admin" "$DIR/acme"
  cp -a "$CHOCO/user/." "$DIR.new/user/" && cp -a "$CHOCO/admin/." "$DIR.new/admin/" || return 1
  sed -i "s#https://api\.choco\.example\.com#https://$api#g" "$DIR.new/user/index.html" "$DIR.new/user/sw.js" "$DIR.new/admin/index.html" "$DIR.new/admin/sw.js" || return 1
  grep -q "live='https://$api'" "$DIR.new/user/index.html" && grep -q "live='https://$api'" "$DIR.new/admin/index.html" || { rm -rf "$DIR.new"; echo "Could not prepare the pages."; return 1; }
  for d in user admin; do rm -rf "$DIR/$d.old"; [ -d "$DIR/$d" ] && mv "$DIR/$d" "$DIR/$d.old"; mv "$DIR.new/$d" "$DIR/$d"; rm -rf "$DIR/$d.old"; done
  rm -rf "$DIR.new"
}
put_back() { if [ -f "$CONF.before" ]; then mv "$CONF.before" "$CONF"; else rm -f "$CONF"; fi; nginx -t >/dev/null 2>&1 && systemctl reload nginx; }
http_block() { cat <<X
# Choco's secure address (deploy/https-link.sh)
server {
    listen $HTTP;
    server_name $H $API;
    location ^~ /.well-known/acme-challenge/ { root $DIR/acme; default_type text/plain; }
    location / { return 301 https://\$host\$request_uri; }
}
X
}
https_blocks() { cat <<X
server {
    listen $TLS ssl http2;
    server_name $H;
    ssl_certificate $LE/$H/fullchain.pem;
    ssl_certificate_key $LE/$H/privkey.pem;
    root $DIR/user;
    index index.html;
    server_tokens off;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Cache-Control "no-cache" always;
    gzip on; gzip_vary on; gzip_comp_level 6; gzip_min_length 1024; gzip_types text/css text/plain application/javascript application/json application/manifest+json image/svg+xml;
    location ~ /\.(?!well-known) { return 404; }
    location = /$ADMIN_PATH { return 301 /$ADMIN_PATH/; }
    location ^~ /$ADMIN_PATH/ { alias $DIR/admin/; index index.html; }
    location = /sw.js { try_files \$uri =404; }
    location = /manifest.json { try_files \$uri =404; }
    location / { try_files \$uri /index.html; }
}
server {
    listen $TLS ssl http2;
    server_name $API;
    ssl_certificate $LE/$H/fullchain.pem;
    ssl_certificate_key $LE/$H/privkey.pem;
    server_tokens off;
    client_max_body_size 8m;
    location / {
        proxy_pass http://127.0.0.1:$BPORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;
        proxy_read_timeout 120s;
    }
}
X
}
CUR=$(cat "$DATA/https-host" 2>/dev/null || true)
case "${1:-}" in
  refresh) [ -f "$CONF" ] && [ -n "$CUR" ] || exit 0; pages "$CUR" && echo "  Secure address refreshed: https://$CUR/"; exit $? ;;
  off) rm -f "$CONF" "$CONF.before" "$REDIR" "$DATA/https-host"; rm -rf "$DIR"; nginx -t >/dev/null 2>&1 && systemctl reload nginx; echo "The secure address is OFF. http://<server ip>:8116 works as before."; exit 0 ;;
esac
[ -f "$NGX/conf.d/choco.conf" ] && { echo "Choco already has its real domain. This is not needed."; exit 1; }
curl -s -m 5 "http://127.0.0.1:$BPORT/health" | grep -q '"status":"ok"' || { echo "Choco's server is not answering. Check:  pm2 logs choco-server --lines 30 --nostream"; exit 1; }
command -v certbot >/dev/null 2>&1 || { echo "certbot is not installed. Run:  apt-get install -y certbot   and then this command again."; exit 1; }
IP=${CHOCO_PREVIEW_IP:-}; [ -n "$IP" ] || IP=$(curl -4 -s --max-time 8 https://ifconfig.me || true)
printf '%s' "$IP" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || { echo "Could not find this server's address. Nothing was changed."; exit 1; }
H=$(printf '%s' "${1:-}" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##')
if [ -z "$H" ]; then
  if [ -n "$CUR" ]; then H=$CUR; else for z in sslip.io nip.io; do H=choco.${IP//./-}.$z; [ "$(addr "$H")" = "$IP" ] && break; done; fi
fi
printf '%s' "$H" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?){2,}$' || { echo "Not understood: $H   (write it like  choco.mydomain.com)"; exit 1; }
API=$(api_of "$H")
for n in "$H" "$API"; do a=$(addr "$n"); [ "$a" = "$IP" ] || { echo "$n must point to $IP (now: ${a:-nothing}). Add an A record for it, wait a few minutes and run this again. Nothing was changed."; exit 1; }; done
echo "1/3  Pages for https://$H/"; pages "$H" || exit 1
rm -f "$CONF.before"; [ -f "$CONF" ] && cp "$CONF" "$CONF.before"
if [ ! -s "$LE/$H/fullchain.pem" ]; then
  http_block > "$CONF"; nginx -t >/tmp/choco-https.test 2>&1 || { tail -4 /tmp/choco-https.test; put_back; echo "nginx refused the file; put back as it was."; exit 1; }
  systemctl reload nginx; sleep 1
fi
echo "2/3  HTTPS certificate"
[ -s "$LE/$H/fullchain.pem" ] || certbot certonly --webroot -w "$DIR/acme" --cert-name "$H" -d "$H" -d "$API" --non-interactive --agree-tos --register-unsafely-without-email --deploy-hook "systemctl reload nginx" 2>&1 | tail -4
[ -s "$LE/$H/fullchain.pem" ] || { put_back; echo "No certificate was given. Everything is back as it was; http://$IP:8116 still works. Send me the lines above."; exit 1; }
{ http_block; https_blocks; } > "$CONF"
nginx -t >/tmp/choco-https.test 2>&1 || { tail -4 /tmp/choco-https.test; put_back; echo "nginx refused the file; put back as it was."; exit 1; }
printf '%s' "$H" > "$DATA/https-host"; systemctl reload nginx; sleep 3
echo "3/3  Checking"
P=$(curl -sk -m 15 -o /dev/null -w '%{http_code}' --resolve "$H:$TLS:127.0.0.1" "https://$H:$TLS/")
S=$(curl -sk -m 15 -i --resolve "$API:$TLS:127.0.0.1" -H "Origin: https://$H" "https://$API:$TLS/public/settings?region=ug" | tr -d '\r')
if [ "$P" = 200 ] && printf '%s' "$S" | grep -qi "^access-control-allow-origin: https://$H$" && printf '%s' "$S" | grep -q '"status":"success"'; then
  echo "return 302 https://$H\$request_uri;" > "$REDIR"      # the old IP address now leads here
  bash "$HERE/refresh-preview.sh" >/dev/null 2>&1 || true
  rm -f "$CONF.before"; echo "    Working."
else rm -f "$DATA/https-host"; put_back; echo "    The new address did not answer correctly (page $P). Put back as it was. Send me this line."; exit 1; fi
echo; echo "  Member app : https://$H/"; echo "  Admin panel: https://$H/$ADMIN_PATH/    (keep private)"
