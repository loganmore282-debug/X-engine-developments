#!/usr/bin/env bash
# Saves one secret (typed hidden) and restarts KickTips so it is used at once:   bash /srv/kicktips-src/deploy/set-secret.sh MARZPAY_KEY
# Names used: MARZPAY_KEY, MARZSMS_KEY (each is the single long key from the MarzPay / MarzSMS dashboard), API_FOOTBALL_KEY (from dashboard.api-football.com, for live scores), ADMIN_KEY.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; NAME=${1:-}
[ -n "$NAME" ] || { echo "Say which one, e.g.:  bash $0 MARZPAY_KEY"; exit 1; }
node "$HERE/set-secret.js" "$NAME" || exit $?
cd "$HERE" && pm2 startOrReload ecosystem.config.js --only kicktips-server --update-env 2>&1 | tail -1 && echo "KickTips restarted with the new value."
