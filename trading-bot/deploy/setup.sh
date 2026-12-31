#!/usr/bin/env bash
# Puts the Pip Pilot platform on your Contabo server, next to Shule Notes, WITHOUT touching it.
#
#   sudo bash setup.sh you@example.com        (your email, only for the HTTPS certificates)
#
# It only ADDS: its own user, its own folders (/opt/trading-bot, /etc/trading-bot, /var/www/pilot-*), its own database
# (tradingbot) inside the MongoDB that Shule Notes already runs, one systemd service (trading-bot, port 4100 or the next free one) and three nginx
# files. Safe to run again. After this, every push to GitHub that changes trading-bot/ goes live by itself within a minute.
# Needs: Shule Notes already installed (this reads its nginx file, its MongoDB login and its deploy settings).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run this as root:  sudo bash setup.sh you@example.com"; exit 1; }
EMAIL="${1:-}"
[ -n "$EMAIL" ] || { echo "Give your email (for the HTTPS certificates):  sudo bash setup.sh you@example.com"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
SHULE_NGINX=/etc/nginx/conf.d/shule-api.conf
SHULE_CONF=/etc/shule-notes/deploy.conf
MONGO_CRED=/root/shule-mongodb-credentials.txt
[ -f "$SHULE_NGINX" ] && [ -f "$SHULE_CONF" ] || { echo "Shule Notes is not installed here (no $SHULE_NGINX). Install it first."; exit 1; }

# ── addresses: pilot.<server>.sslip.io, pilot-api..., pilot-admin... (free names that point at this server)
BASE="$(grep -m1 server_name "$SHULE_NGINX" | awk '{print $2}' | tr -d ';' | sed 's/^[^.]*\.//')"
WEB=pilot.$BASE; API=pilot-api.$BASE; ADMIN=pilot-admin.$BASE
echo "==> Addresses:  https://$WEB   https://$API   https://$ADMIN"
. "$SHULE_CONF"   # REPO_URL BRANCH NODE_DIR
NODE_DIR="${NODE_DIR:-$(dirname "$(command -v node)")}"
[ -x "$NODE_DIR/node" ] || { echo "Cannot find node ($NODE_DIR)."; exit 1; }
# The service listens only on this machine (127.0.0.1); nginx is the only thing that reaches it. A re-run keeps the port it chose the first time.
used() { ss -ltnH "( sport = :$1 )" 2>/dev/null | grep -q .; }
if [ -f /etc/trading-bot/.env ] && grep -q '^PORT=' /etc/trading-bot/.env; then PORT="$(grep -m1 '^PORT=' /etc/trading-bot/.env | cut -d= -f2)"
else
  PORT="${TB_PORT:-4100}"
  if used "$PORT"; then for p in $(seq 4101 4199); do used "$p" || { echo "==> Port $PORT is taken by something else, using free port $p instead"; PORT=$p; break; }; done; fi
  used "$PORT" && { echo "No free port found between 4100 and 4199."; exit 1; }
fi
echo "==> Port: $PORT"

echo "==> Users and folders"
id tradingbot >/dev/null 2>&1 || useradd --system --home /opt/trading-bot --shell /usr/sbin/nologin tradingbot
id tbdeploy  >/dev/null 2>&1 || useradd --system --create-home --home /var/lib/tradingbot-deploy --shell /usr/sbin/nologin tbdeploy
mkdir -p /opt/trading-bot/backend /etc/trading-bot /var/www/pilot-web /var/www/pilot-admin /var/lib/tradingbot-deploy
chown -R tbdeploy:tbdeploy /var/lib/tradingbot-deploy
install -m 0755 "$HERE/update.sh" /opt/trading-bot/update.sh

echo "==> Database (inside the MongoDB Shule Notes already runs; its own database and its own login)"
if [ ! -f /etc/trading-bot/.env ] || ! grep -q '^MONGODB_URI=' /etc/trading-bot/.env; then
  [ -f "$MONGO_CRED" ] || { echo "No $MONGO_CRED. Put your own MONGODB_URI into /etc/trading-bot/.env and run again."; exit 1; }
  ROOT_URI="$(grep -m1 'mongodb://shule_root' "$MONGO_CRED" | sed 's/^ *//')"
  MPORT="$(echo "$ROOT_URI" | sed -E 's#.*@127\.0\.0\.1:([0-9]+)/.*#\1#')"
  ROOT_PASS="$(echo "$ROOT_URI" | sed -E 's#mongodb://shule_root:([^@]+)@.*#\1#')"
  APP_PASS="$(openssl rand -hex 20)"
  NODE_PATH=/opt/shule-notes/backend/node_modules "$NODE_DIR/node" -e "
    const {MongoClient}=require('mongodb');
    (async()=>{ const c=new MongoClient('mongodb://shule_root:'+process.argv[1]+'@127.0.0.1:'+process.argv[2]+'/?authSource=admin&directConnection=true'); await c.connect();
      try { await c.db('tradingbot').command({createUser:'tb_app',pwd:process.argv[3],roles:[{role:'readWrite',db:'tradingbot'}]}); console.log('database login created'); }
      catch(e){ if(e.code===51003){ await c.db('tradingbot').command({updateUser:'tb_app',pwd:process.argv[3]}); console.log('database login refreshed'); } else throw e; }
      await c.close(); })().catch(e=>{console.error(e.message);process.exit(1);});" "$ROOT_PASS" "$MPORT" "$APP_PASS"
  umask 077
  {
    echo "MONGODB_URI=mongodb://tb_app:$APP_PASS@127.0.0.1:$MPORT/tradingbot?authSource=tradingbot"
    echo "ADMIN_KEY=$(openssl rand -hex 24)"
    echo "CREDENTIAL_KEY=$(openssl rand -hex 32)"   # encrypts saved MT5 passwords (AES-256). BACK THIS UP: without it saved passwords cannot be read.
    echo "PORT=$PORT"; echo "HOST=127.0.0.1"; echo "TRUST_PROXY=1"
    echo "ALLOWED_ORIGINS=https://$WEB,https://$ADMIN"; echo "PUBLIC_URL=https://$API"
  } > /etc/trading-bot/.env
  FRESH_KEY=1
fi
# An older install made before encryption existed: add the key once (never replaced, because a new key makes saved passwords unreadable).
grep -q '^CREDENTIAL_KEY=' /etc/trading-bot/.env || echo "CREDENTIAL_KEY=$(openssl rand -hex 32)" >> /etc/trading-bot/.env
# The admin panel is a different address from the website, so the server must accept requests from BOTH (otherwise the admin sign-in says "Failed to fetch"). Fixes older installs too.
if grep -q '^ALLOWED_ORIGINS=' /etc/trading-bot/.env; then sed -i "s|^ALLOWED_ORIGINS=.*|ALLOWED_ORIGINS=https://$WEB,https://$ADMIN|" /etc/trading-bot/.env; else echo "ALLOWED_ORIGINS=https://$WEB,https://$ADMIN" >> /etc/trading-bot/.env; fi
chmod 640 /etc/trading-bot/.env; chgrp tradingbot /etc/trading-bot/.env
cat > /etc/trading-bot/deploy.conf <<CONF
REPO_URL='$REPO_URL'
BRANCH='$BRANCH'
NODE_DIR='$NODE_DIR'
API_DOMAIN='$API'
WEB_DOMAIN='$WEB'
ADMIN_DOMAIN='$ADMIN'
CONF

echo "==> The service"
sed -e "s|__NODE__|$NODE_DIR/node|" "$HERE/trading-bot.service" > /etc/systemd/system/trading-bot.service
systemctl daemon-reload
systemctl enable trading-bot >/dev/null 2>&1

echo "==> First build and start (this takes a minute or two)"
bash /opt/trading-bot/update.sh --first

[ -f /etc/nginx/pilot-hook-location.conf ] || echo "# GitHub deploy hook: filled in by deploy/webhook/setup-webhook.sh" > /etc/nginx/pilot-hook-location.conf
echo "==> nginx (new files only)"
install -m 644 "$HERE/nginx-web-headers.conf" /etc/nginx/pilot-web-headers.conf   # security headers, included by the website site
for part in api web admin; do
  sed -e "s|__API_DOMAIN__|$API|g" -e "s|__WEB_DOMAIN__|$WEB|g" -e "s|__ADMIN_DOMAIN__|$ADMIN|g" -e "s|__PORT__|$PORT|g" "$HERE/nginx-$part.conf" > "/etc/nginx/conf.d/pilot-$part.conf"
done
if ! nginx -t 2>/dev/null; then nginx -t || true; rm -f /etc/nginx/conf.d/pilot-api.conf /etc/nginx/conf.d/pilot-web.conf /etc/nginx/conf.d/pilot-admin.conf; echo "nginx rejected the new files; they were removed and nothing else was changed."; exit 1; fi
systemctl reload nginx
certbot --nginx --non-interactive --agree-tos -m "$EMAIL" --redirect -d "$API" -d "$WEB" -d "$ADMIN" || echo "certbot did not finish: check that the three addresses reach this server, then run this script again."

echo "==> Automatic updates (checks GitHub every minute, builds and tests, then switches over)"
echo "* * * * * root /opt/trading-bot/update.sh >> /var/lib/tradingbot-deploy/deploy.log 2>&1" > /etc/cron.d/trading-bot-update
chmod 644 /etc/cron.d/trading-bot-update

# Your own domain (deploy/domain.sh): this script writes the free addresses, so put the domain back afterwards.
if [ -f /etc/trading-bot/domain ]; then bash "$HERE/domain.sh" "$(cat /etc/trading-bot/domain)" || echo "Your domain was not put back: run  bash $HERE/domain.sh $(cat /etc/trading-bot/domain)"; fi

echo
echo "DONE."
echo "  Website : https://$WEB"
echo "  Admin   : https://$ADMIN"
echo "  API     : https://$API/health"
if [ "${FRESH_KEY:-}" = "1" ]; then
  echo "  Admin key (shown ONCE, keep it private):"; grep '^ADMIN_KEY=' /etc/trading-bot/.env | cut -d= -f2
  echo "  Also keep a private copy of CREDENTIAL_KEY from /etc/trading-bot/.env (it unlocks saved MT5 passwords; lose it and they must be re-entered)."
else
  echo "  Admin key: unchanged (it is in /etc/trading-bot/.env)"
fi
