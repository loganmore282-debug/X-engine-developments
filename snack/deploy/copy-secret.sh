#!/usr/bin/env bash
# Run as root:  bash /srv/snack-src/snack/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT
# Copies that secret from Soda's secrets file (or a file you name second) into Snack's, then restarts ONLY Snack.
# For the Uganda copy (Telegram Mini App) run it as:  SNACK_APP=ug bash /srv/snack-src/snack/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT
set -u
SNACK=${SNACK_DIR:-/srv/snack-src/snack}
if [ "${SNACK_APP:-}" = "ug" ]; then
  export SNACK_SECRETS_FILE=/srv/snack-ug-secrets/secrets.local.js; PM2NAME=snack-ug-server; PORT=3012
else
  PM2NAME=snack-server; PORT=3011
fi
node "$SNACK/deploy/copy-secret.js" "$@" || exit $?
# the process re-reads its secrets file only through the ecosystem file (a bare pm2 reload keeps the old values)
cd "$SNACK/deploy" && pm2 startOrReload ecosystem.config.js --only "$PM2NAME" --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:$PORT/health; echo
if pm2 logs "$PM2NAME" --lines 40 --nostream 2>/dev/null | grep -q "Admin push (FCM) disabled"; then echo "!! Snack says admin push is still disabled: run  pm2 logs $PM2NAME --lines 40 --nostream  and read the line."; else echo "Snack restarted with the new value. Now open the admin panel once and turn on notifications."; fi
