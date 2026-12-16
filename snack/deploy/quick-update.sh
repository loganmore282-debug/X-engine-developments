#!/usr/bin/env bash
# Brings Snack up to date from git and restarts ONLY Snack (never Soda). Use it until Snack has its own domain and nginx
# (after that, deploy/update-vps.sh does this and more). Run as root:   bash /srv/snack-src/snack/deploy/quick-update.sh
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
SRC=${SNACK_SRC:-/srv/snack-src}
cd "$SRC" || { echo "Cannot find $SRC"; exit 1; }
git pull --ff-only 2>&1 | tail -2
git log -1 --format='    now at: %h %s'
cd "$SRC/snack" && npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1
cd "$SRC/snack/deploy" && pm2 reload ecosystem.config.js --only snack-server --update-env 2>&1 | tail -2
sleep 4; curl -s -m 8 "http://127.0.0.1:${SNACK_PORT:-3011}/health"; echo
# The Uganda copy (Telegram Mini App) runs the same code as a second process. It exists only after deploy/setup-uganda.sh, and then it is updated in the same breath.
if [ -f /srv/snack-ug-secrets/secrets.local.js ]; then
  cd "$SRC/snack/deploy" && pm2 startOrReload ecosystem.config.js --only snack-ug-server --update-env 2>&1 | tail -2
  sleep 4; echo "Uganda:"; curl -s -m 8 "http://127.0.0.1:3012/health"; echo
fi
