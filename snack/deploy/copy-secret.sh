#!/usr/bin/env bash
# Run as root:  bash /srv/snack-src/snack/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT
# Copies that secret from Soda's secrets file (or a file you name second) into Snack's, then restarts ONLY Snack.
set -u
SNACK=${SNACK_DIR:-/srv/snack-src/snack}
node "$SNACK/deploy/copy-secret.js" "$@" || exit $?
cd "$SNACK/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3011/health; echo
if pm2 logs snack-server --lines 40 --nostream 2>/dev/null | grep -q "Admin push (FCM) disabled"; then echo "!! Snack says admin push is still disabled: run  pm2 logs snack-server --lines 40 --nostream  and read the line."; else echo "Snack restarted with the new value. Now open the admin panel once and turn on notifications."; fi
