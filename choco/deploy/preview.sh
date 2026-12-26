#!/usr/bin/env bash
# TEMPORARY preview of Choco by IP address (no domain needed), for looking at the design and trying it out:
#   bash /srv/choco-src/choco/deploy/preview.sh on 161.97.98.107   (give the server's address yourself; without it the script looks it up)
#   bash /srv/choco-src/choco/deploy/preview.sh on       member app + admin panel at  http://<server ip>:8116
#   bash /srv/choco-src/choco/deploy/preview.sh off      remove it (do this when the real domain is set up)
#   bash /srv/choco-src/choco/deploy/preview.sh          show whether it is on, and the links
# It is plain HTTP (not encrypted): do not let real members, real money or a password you care about go through it.
# It uses TWO ports: 8116 for the pages and 8117 for Choco's server (the page finds it by itself: page port + 1).
# It adds ONE nginx file (choco-preview.conf), copies the two pages to /srv/choco-preview, opens the two ports and lets that one IP address
# call the server (the one-line file <data folder>/preview-host). The other apps are not touched. Run it again after an update to show the new build.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHOCO=${CHOCO_DIR:-$(dirname "$HERE")}
CONF=${CHOCO_PREVIEW_CONF:-/etc/nginx/conf.d/choco-preview.conf}
PROD=${CHOCO_NGINX_CONF:-/etc/nginx/conf.d/choco.conf}
DIR=${CHOCO_PREVIEW_DIR:-/srv/choco-preview}
DATA=${CHOCO_DATA_DIR:-/srv/choco-data}
GIVEN_IP=${2:-}
BPORT=${CHOCO_PORT:-3026}; APORT=${CHOCO_PREVIEW_PORT:-8116}; SPORT=$((APORT + 1)); ADMIN_PATH=${CHOCO_ADMIN_PATH:-cay43cfo}
ip() { local i; i=${CHOCO_PREVIEW_IP:-$GIVEN_IP}; [ -n "$i" ] || i=$(curl -4 -s --max-time 8 https://ifconfig.me || true); [ -n "$i" ] || i=$(hostname -I | awk '{print $1}'); printf '%s' "$i"; }
links() { local i; i=$(ip); echo "  Member app : http://$i:$APORT/"; echo "  Admin panel: http://$i:$APORT/$ADMIN_PATH/    (keep private; plain HTTP, so use it for design work only)"; }
case "${1:-status}" in
  on)
    if [ -f "$PROD" ]; then echo "A real domain is already set up for Choco (choco.conf exists). Use that address; the preview would clash with it."; exit 1; fi
    for p in $APORT $SPORT; do if ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":$p\$" && [ ! -f "$CONF" ]; then echo "Port $p is already used by something else on this server. Nothing was changed."; exit 1; fi; done
    curl -s -m 5 "http://127.0.0.1:$BPORT/health" | grep -q '"status":"ok"' || { echo "Choco's server is not answering on port $BPORT. Check:  pm2 logs choco-server --lines 30 --nostream"; exit 1; }
    IP=$(ip); echo "  Using server address: $IP"; case "$IP" in *[!0-9.]*|'') echo "That is not an IPv4 address."; exit 1;; esac; [ -n "$IP" ] || { echo "Could not find this server's address."; exit 1; }
    rm -rf "$DIR.new"; mkdir -p "$DIR.new/user" "$DIR.new/admin"
    cp -a "$CHOCO/user/." "$DIR.new/user/"; cp -a "$CHOCO/admin/." "$DIR.new/admin/"
    # the pages' own security rule must let them talk to this one address (the shim in each page points the server address at it)
    for f in "$DIR.new/user/index.html" "$DIR.new/admin/index.html"; do
      sed -i -e "s#connect-src 'self' https://api\.choco\.example\.com#connect-src 'self' https://api.choco.example.com http://$IP:$SPORT#" \
             -e "s#img-src 'self' data: blob: https:#img-src 'self' data: blob: https: http://$IP:$SPORT#" "$f"
      grep -q "http://$IP:$SPORT" "$f" || { echo "Could not prepare $f (its security rule has changed). Nothing was changed."; rm -rf "$DIR.new"; exit 1; }
    done
    rm -f "$DIR.new/user/sw.js" "$DIR.new/admin/sw.js"     # no service worker on plain HTTP: an old copy could hold a stale page
    rm -rf "$DIR"; mv "$DIR.new" "$DIR"
    [ -f "$CONF" ] && cp "$CONF" /root/choco-preview.conf.bak
    cat > "$CONF" <<NGX
# Choco preview by IP address (deploy/preview.sh). Plain HTTP, design work only.
server {
    listen $APORT;
    server_name _;
    include ${CHOCO_NGINX_DIR:-/etc/nginx}/choco-preview-redirect*.inc;     # written by https-link.sh: sends this address to the secure one
    root $DIR/user;
    index index.html;
    server_tokens off;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header X-Robots-Tag "noindex, nofollow" always;
    gzip on; gzip_vary on; gzip_comp_level 6; gzip_min_length 1024; gzip_types text/css text/plain application/javascript application/json image/svg+xml;
    location ~ /\.(?!well-known) { return 404; }
    location = /robots.txt { add_header Content-Type text/plain; return 200 "User-agent: *\nDisallow: /\n"; }
    location = /$ADMIN_PATH { return 301 /$ADMIN_PATH/; }
    location ^~ /$ADMIN_PATH/ { alias $DIR/admin/; index index.html; add_header Cache-Control "no-cache" always; }
    location = / { add_header Cache-Control "no-cache" always; try_files /index.html =404; }
    location = /index.html { add_header Cache-Control "no-cache" always; }
    location = /manifest.json { add_header Cache-Control "no-cache" always; try_files \$uri =404; }
    # invite links (/code=...) and every other path open the app itself
    location / { add_header Cache-Control "no-cache" always; try_files \$uri /index.html; }
}
server {
    listen $SPORT;
    server_name _;
    server_tokens off;
    client_max_body_size 8m;
    location / {
        # The pages (port $APORT) call this port, which a browser treats as another site. nginx itself says yes to that one page address, so this
        # preview works whatever the server knows about it (the server's own answer for that header is replaced by this one).
        if (\$request_method = OPTIONS) {
            add_header Access-Control-Allow-Origin "http://$IP:$APORT" always;
            add_header Access-Control-Allow-Methods "GET, POST, PUT, PATCH, DELETE, OPTIONS" always;
            add_header Access-Control-Allow-Headers \$http_access_control_request_headers always;
            add_header Access-Control-Max-Age 600 always;
            add_header Content-Length 0;
            return 204;
        }
        proxy_hide_header Access-Control-Allow-Origin;
        proxy_hide_header Access-Control-Allow-Credentials;
        add_header Access-Control-Allow-Origin "http://$IP:$APORT" always;
        add_header Access-Control-Expose-Headers "ETag, Content-Length, Content-Type, Retry-After" always;
        proxy_pass http://127.0.0.1:$BPORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto http;
        proxy_buffering off;
        proxy_read_timeout 120s;
    }
}
NGX
    if ! nginx -t >/tmp/choco-preview.nginxtest 2>&1; then
      echo "nginx refused the file. Putting things back."; tail -4 /tmp/choco-preview.nginxtest
      if [ -f /root/choco-preview.conf.bak ]; then cp /root/choco-preview.conf.bak "$CONF"; else rm -f "$CONF"; fi
      exit 1
    fi
    printf '%s' "$IP" > "$DATA/preview-host" || { echo "Could not write $DATA/preview-host."; exit 1; }   # the server reads this file; no restart needed
    if command -v ufw >/dev/null 2>&1; then ufw allow "$APORT/tcp" >/dev/null 2>&1; ufw allow "$SPORT/tcp" >/dev/null 2>&1; fi
    systemctl reload nginx
    # Prove the pages will be let through (a browser asks first with an OPTIONS call, then makes the real one).
    accepts() { { curl -s -m 8 -i -X OPTIONS -H "Origin: http://$IP:$APORT" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: authorization,content-type" "http://127.0.0.1:$SPORT/admin/check-key"; curl -s -m 8 -i -H "Origin: http://$IP:$APORT" "http://127.0.0.1:$SPORT/public/settings?region=ug"; } 2>/dev/null | tr -d '\r' | grep -ci "^access-control-allow-origin: http://$IP:$APORT\$" | grep -qx 2; }
    sleep 3
    if ! accepts; then sleep 4; fi
    if accepts; then echo "  Check: the pages are let through to the server: OK"
    else echo "  Check FAILED: the pages are not let through. Send me the output of:  nginx -t   and   cat /etc/nginx/conf.d/choco-preview.conf"; fi
    echo "Preview is ON."; links
    echo "  (If a link does not open: your host's own firewall panel must also allow ports $APORT and $SPORT.)"
    ;;
  off)
    rm -f "$CONF"; rm -rf "$DIR"
    if command -v ufw >/dev/null 2>&1; then for p in $APORT $SPORT; do ufw delete allow "$p/tcp" >/dev/null 2>&1; ufw delete allow "$p" >/dev/null 2>&1; done; fi
    rm -f "$DATA/preview-host"
    nginx -t >/dev/null 2>&1 && systemctl reload nginx; echo "Preview is OFF (ports $APORT and $SPORT closed)." ;;
  *)
    if [ -f "$CONF" ]; then echo "Preview is ON."; links; else echo "Preview is OFF. Turn it on with:  bash $0 on"; fi ;;
esac
