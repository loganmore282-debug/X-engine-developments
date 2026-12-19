#!/usr/bin/env bash
# First-time set-up of KickTips on the VPS (run once, as root):   bash <(curl -s ...)  OR after cloning:   bash /srv/kicktips-src/deploy/setup.sh
# It makes the folders, a random admin key and secret admin path, starts the server (pm2, port 3013) and opens ONE public address by IP (port 8113, plain HTTP, for testing).
# It never touches Snack, Soda or any other app. The MarzPay and MarzSMS keys are entered afterwards with set-secret.sh (typed hidden).
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; APP="$(dirname "$HERE")"
SEC=/srv/kicktips-secrets; FILE=$SEC/secrets.local.js
mkdir -p "$SEC" /srv/kicktips-data /srv/kicktips-backups; chmod 700 "$SEC" /srv/kicktips-data /srv/kicktips-backups
cd "$APP" && npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1
if [ ! -f "$FILE" ]; then
  KEY=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20); PATHX=$(head -c 12 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 8)
  printf "module.exports.ADMIN_KEY = %s;\nmodule.exports.ADMIN_PATH = %s;\n" "\"$KEY\"" "\"$PATHX\"" > "$FILE"; chmod 600 "$FILE"
  echo "Made the admin key and the secret admin path (shown by show-links.sh)."
fi
cd "$HERE" && pm2 startOrReload ecosystem.config.js --only kicktips-server --update-env 2>&1 | tail -2; pm2 save >/dev/null 2>&1
sleep 3; curl -s -m 6 http://127.0.0.1:3013/health; echo
CONF=/etc/nginx/conf.d/kicktips-preview.conf
if command -v nginx >/dev/null 2>&1; then
  cat > "$CONF" <<NG
server { listen 8113; server_name _; client_max_body_size 1m; location / { proxy_pass http://127.0.0.1:3013; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; proxy_read_timeout 30s; } }
NG
  if nginx -t >/dev/null 2>&1; then command -v ufw >/dev/null 2>&1 && ufw allow 8113/tcp >/dev/null 2>&1; systemctl reload nginx; else echo "nginx refused the new file, removing it."; rm -f "$CONF"; fi
fi
bash "$HERE/show-links.sh"
